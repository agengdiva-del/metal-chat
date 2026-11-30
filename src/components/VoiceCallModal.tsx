import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  createVoiceCallOffer,
  finalizeCallStatus,
  pushIceCandidate,
  sendCallAnswer,
} from '../lib/metalchatService';
import { startRingtone, stopRingtone } from '../lib/sound';
import type { UserPrivate, UserProfilePublic, VoiceCall } from '../types/metalchat';
import { Avatar } from './Avatar';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export interface ActiveCallSession {
  mode: 'outgoing' | 'incoming' | 'loopback';
  callId: string;
  chatId: string;
  peer: UserProfilePublic;
  incomingCallDoc?: VoiceCall;
}

interface VoiceCallModalProps {
  session: ActiveCallSession;
  me: UserPrivate;
  onCallEnded: (summary: { chatId: string; durationSec: number; status: string }) => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export const VoiceCallModal: React.FC<VoiceCallModalProps> = ({
  session,
  me,
  onCallEnded,
}) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected' | 'ended'>(
    session.mode === 'loopback' ? 'connecting' : 'ringing'
  );
  const [muted, setMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(session.mode !== 'loopback');
  const [elapsed, setElapsed] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [audioLevels, setAudioLevels] = useState<number[]>([14, 18, 24, 16, 22, 14]);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pcLoopbackPeerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const seenCandidatesRef = useRef<Set<string>>(new Set());
  const elapsedRef = useRef(0);
  const closedRef = useRef(false);

  const cleanupMedia = () => {
    stopRingtone();
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (analyserCtxRef.current) {
      void analyserCtxRef.current.close().catch(() => {});
      analyserCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (pcLoopbackPeerRef.current) {
      pcLoopbackPeerRef.current.close();
      pcLoopbackPeerRef.current = null;
    }
  };

  const startAnalyser = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      analyserCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const bars = [1, 3, 5, 7, 9, 11].map((idx) => {
          const val = data[idx] || 0;
          return Math.max(10, Math.min(56, Math.round((val / 255) * 56)));
        });
        setAudioLevels(bars);
        animFrameRef.current = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Non-critical visualizer
    }
  };

  const startCallTimer = () => {
    if (timerRef.current !== null) return;
    timerRef.current = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
  };

  // Setup Outgoing or Loopback call immediately on mount
  useEffect(() => {
    let active = true;

    const initOutgoing = async () => {
      startRingtone('outgoing');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        startAnalyser(stream);

        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.ontrack = (event) => {
          if (remoteAudioRef.current && event.streams[0]) {
            remoteAudioRef.current.srcObject = event.streams[0];
          }
        };

        const pendingCandidates: RTCIceCandidate[] = [];
        let callCreated = false;

        pc.onicecandidate = (event) => {
          if (!event.candidate) return;
          if (!callCreated) {
            pendingCandidates.push(event.candidate);
          } else {
            void pushIceCandidate({
              callId: session.callId,
              senderId: me.uid,
              callerId: me.uid,
              calleeId: session.peer.uid,
              candidate: event.candidate,
            });
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await createVoiceCallOffer({
          callId: session.callId,
          chatId: session.chatId,
          caller: me,
          callee: session.peer,
          offerSdp: offer.sdp || '',
        });
        callCreated = true;

        for (const c of pendingCandidates) {
          await pushIceCandidate({
            callId: session.callId,
            senderId: me.uid,
            callerId: me.uid,
            calleeId: session.peer.uid,
            candidate: c,
          });
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `Gagal mengakses mikrofon: ${err.message}`
            : 'Gagal memulai panggilan suara.'
        );
        stopRingtone();
      }
    };

    const initLoopback = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        startAnalyser(stream);

        const pc1 = new RTCPeerConnection(RTC_CONFIG);
        const pc2 = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc1;
        pcLoopbackPeerRef.current = pc2;

        stream.getTracks().forEach((track) => pc1.addTrack(track, stream));

        pc2.ontrack = (event) => {
          if (remoteAudioRef.current && event.streams[0]) {
            remoteAudioRef.current.srcObject = event.streams[0];
            remoteAudioRef.current.muted = !speakerEnabled;
          }
        };

        pc1.onicecandidate = (e) => {
          if (e.candidate) void pc2.addIceCandidate(e.candidate).catch(() => {});
        };
        pc2.onicecandidate = (e) => {
          if (e.candidate) void pc1.addIceCandidate(e.candidate).catch(() => {});
        };

        const offer = await pc1.createOffer();
        await pc1.setLocalDescription(offer);
        await pc2.setRemoteDescription(offer);
        const answer = await pc2.createAnswer();
        await pc2.setLocalDescription(answer);
        await pc1.setRemoteDescription(answer);

        if (active) {
          setStatus('connected');
          startCallTimer();
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `Izin mikrofon diperlukan untuk uji suara: ${err.message}`
            : 'Gagal mengakses mikrofon perangkat.'
        );
      }
    };

    if (session.mode === 'outgoing') {
      void initOutgoing();
    } else if (session.mode === 'loopback') {
      void initLoopback();
    } else if (session.mode === 'incoming') {
      startRingtone('incoming');
    }

    return () => {
      active = false;
      cleanupMedia();
    };
  }, [session.callId, session.mode]);

  // Listen to Firestore call document updates & ICE candidates for real calls
  useEffect(() => {
    if (session.mode === 'loopback') return;

    const callDocRef = doc(db, 'calls', session.callId);
    const unsubCall = onSnapshot(callDocRef, (snap) => {
      if (!snap.exists()) return;
      const call = snap.data() as VoiceCall;

      if (
        call.status === 'connected' &&
        call.answerSdp &&
        session.mode === 'outgoing' &&
        pcRef.current &&
        !pcRef.current.currentRemoteDescription
      ) {
        stopRingtone();
        void pcRef.current
          .setRemoteDescription({ type: 'answer', sdp: call.answerSdp })
          .then(() => {
            setStatus('connected');
            startCallTimer();
          })
          .catch(() => {});
      }

      if (
        (call.status === 'ended' || call.status === 'declined' || call.status === 'missed') &&
        !closedRef.current
      ) {
        closedRef.current = true;
        cleanupMedia();
        setStatus('ended');
        onCallEnded({
          chatId: session.chatId,
          durationSec: call.durationSec || elapsedRef.current,
          status: call.status,
        });
      }
    });

    const roleField = session.mode === 'outgoing' ? 'callerId' : 'calleeId';
    const candQuery = query(
      collection(db, 'calls', session.callId, 'candidates'),
      where(roleField, '==', me.uid)
    );
    const unsubCandidates = onSnapshot(candQuery, (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        if (seenCandidatesRef.current.has(change.doc.id)) return;
        const data = change.doc.data() as {
          senderId: string;
          candidate: string;
          sdpMid: string;
          sdpMLineIndex: number;
        };
        if (data.senderId === me.uid) return;
        seenCandidatesRef.current.add(change.doc.id);

        if (pcRef.current && pcRef.current.remoteDescription) {
          void pcRef.current
            .addIceCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid,
              sdpMLineIndex: data.sdpMLineIndex,
            })
            .catch(() => {});
        }
      });
    });

    return () => {
      unsubCall();
      unsubCandidates();
    };
  }, [session.callId, session.mode, me.uid]);

  // Callee answers incoming call
  const handleAnswerIncoming = async () => {
    if (!session.incomingCallDoc) return;
    stopRingtone();
    setStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      startAnalyser(stream);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current && event.streams[0]) {
          remoteAudioRef.current.srcObject = event.streams[0];
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void pushIceCandidate({
          callId: session.callId,
          senderId: me.uid,
          callerId: session.incomingCallDoc!.callerId,
          calleeId: me.uid,
          candidate: event.candidate,
        });
      };

      await pc.setRemoteDescription({
        type: 'offer',
        sdp: session.incomingCallDoc.offerSdp,
      });

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendCallAnswer(session.callId, answer.sdp || '');

      setStatus('connected');
      startCallTimer();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Gagal mengakses mikrofon: ${err.message}`
          : 'Gagal menjawab panggilan.'
      );
    }
  };

  const handleHangup = async (isDecline = false) => {
    if (closedRef.current) return;
    closedRef.current = true;
    const duration = elapsedRef.current;
    cleanupMedia();

    if (session.mode !== 'loopback') {
      const finalStatus = isDecline
        ? 'declined'
        : status === 'ringing' && session.mode === 'outgoing'
        ? 'missed'
        : 'ended';
      await finalizeCallStatus(session.callId, finalStatus, duration);
      onCallEnded({ chatId: session.chatId, durationSec: duration, status: finalStatus });
    } else {
      onCallEnded({ chatId: session.chatId, durationSec: duration, status: 'loopback' });
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleSpeaker = () => {
    const next = !speakerEnabled;
    setSpeakerEnabled(next);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = !next;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/95 backdrop-blur-xl text-white p-6">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <div className="w-full max-w-sm flex flex-col items-center justify-between min-h-[520px] py-6">
        {/* Top Security Banner */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <Lock className="w-3.5 h-3.5" />
            <span>Panggilan Suara Terenkripsi Ujung-ke-Ujung</span>
          </div>
          <p className="text-xs text-zinc-400">
            {session.mode === 'loopback'
              ? 'Uji Mikrofon & Enkripsi DTLS-SRTP Lokal'
              : 'WebRTC Peer-to-Peer · DTLS-SRTP'}
          </p>
        </div>

        {/* Center Identity & Live Audio Bars */}
        <div className="flex flex-col items-center text-center my-8">
          <div className="relative">
            <Avatar
              src={session.peer.photoURL}
              name={session.peer.displayName}
              size="xl"
              isSelfVault={session.mode === 'loopback'}
            />
            {status === 'connected' && (
              <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center ring-4 ring-zinc-950">
                <ShieldCheck className="w-4 h-4" />
              </div>
            )}
          </div>

          <h2 className="mt-5 font-display text-2xl font-bold tracking-tight">
            {session.mode === 'loopback' ? 'Uji Audio Perangkat' : session.peer.displayName}
          </h2>

          <p className="mt-1.5 text-sm text-zinc-400 font-mono">
            {errorMsg ? (
              <span className="text-red-400 font-sans text-xs">{errorMsg}</span>
            ) : status === 'ringing' ? (
              session.mode === 'incoming' ? 'Panggilan suara masuk...' : 'Memanggil...'
            ) : status === 'connecting' ? (
              'Menghubungkan enkripsi...'
            ) : (
              formatDuration(elapsed)
            )}
          </p>

          {/* Live Microphone Spectrum Bars */}
          <div className="mt-6 h-14 flex items-center justify-center gap-1.5" aria-hidden="true">
            {audioLevels.map((lvl, idx) => (
              <span
                key={idx}
                style={{ height: `${muted ? 8 : lvl}px` }}
                className="w-1.5 rounded-full bg-emerald-400/90 transition-[height] duration-75"
              />
            ))}
          </div>
        </div>

        {/* Bottom Controls (Thumb-Friendly >= 56px targets) */}
        {session.mode === 'incoming' && status === 'ringing' ? (
          <div className="w-full flex items-center justify-around gap-6 pt-4 pb-safe">
            <button
              type="button"
              onClick={() => void handleHangup(true)}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg transition-transform active:scale-95">
                <PhoneOff className="w-7 h-7" />
              </span>
              <span className="text-xs text-zinc-300">Tolak</span>
            </button>

            <button
              type="button"
              onClick={() => void handleAnswerIncoming()}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center shadow-lg transition-transform active:scale-95">
                <Phone className="w-7 h-7" />
              </span>
              <span className="text-xs text-zinc-300">Angkat</span>
            </button>
          </div>
        ) : (
          <div className="w-full flex items-center justify-center gap-6 pt-4 pb-safe">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Nyalakan Mikrofon' : 'Bisukan Mikrofon'}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span
                className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors ${
                  muted
                    ? 'bg-white text-zinc-950'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-white'
                }`}
              >
                {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
              </span>
              <span className="text-xs text-zinc-400">{muted ? 'Dibisukan' : 'Mikrofon'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleHangup(false)}
              aria-label="Akhiri Panggilan"
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg transition-transform active:scale-95">
                <PhoneOff className="w-7 h-7" />
              </span>
              <span className="text-xs text-zinc-400">Akhiri</span>
            </button>

            <button
              type="button"
              onClick={toggleSpeaker}
              aria-label={speakerEnabled ? 'Matikan Speaker' : 'Nyalakan Speaker'}
              className="flex flex-col items-center gap-2 cursor-pointer"
            >
              <span
                className={`w-14 h-14 rounded-full flex items-center justify-center transition-colors ${
                  speakerEnabled
                    ? 'bg-emerald-600/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400'
                }`}
              >
                {speakerEnabled ? <Volume2 className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
              </span>
              <span className="text-xs text-zinc-400">
                {session.mode === 'loopback' ? 'Monitor' : 'Speaker'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
