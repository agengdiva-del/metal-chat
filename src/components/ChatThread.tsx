import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Lock,
  Mic,
  Phone,
  Play,
  Send,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { decryptPayload, deriveSharedAesKey, type LocalKeyPairInfo } from '../lib/crypto';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { markMessagesRead, sendEncryptedChatMessage } from '../lib/metalchatService';
import { playMessageReceivedTone, playMessageSentTone } from '../lib/sound';
import type {
  Chat,
  DecryptedMessageContent,
  EncryptedMessage,
  PlatformUI,
  UserPrivate,
  UserProfilePublic,
} from '../types/metalchat';
import { Avatar } from './Avatar';

interface ChatThreadProps {
  chat: Chat;
  me: UserPrivate;
  peer: UserProfilePublic;
  myKeyInfo: LocalKeyPairInfo;
  isVerified: boolean;
  platformUI: PlatformUI;
  onBack: () => void;
  onStartVoiceCall: () => void;
  onOpenSecurity: () => void;
}

interface RenderedMessage {
  raw: EncryptedMessage;
  decrypted: DecryptedMessageContent;
}

function formatTime(msg: EncryptedMessage): string {
  if (!msg.createdAt?.toDate) return '';
  return msg.createdAt.toDate().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRecTime(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  chat,
  me,
  peer,
  myKeyInfo,
  isVerified,
  platformUI,
  onBack,
  onStartVoiceCall,
  onOpenSecurity,
}) => {
  const [messages, setMessages] = useState<RenderedMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Voice Note recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const initialLoadRef = useRef(true);
  const prevCountRef = useRef(0);

  const isSelfVault = chat.participantA === chat.participantB;

  useEffect(() => {
    setLoading(true);
    initialLoadRef.current = true;
    prevCountRef.current = 0;

    const field = chat.participantA === me.uid ? 'participantA' : 'participantB';
    const msgQuery = query(
      collection(db, 'chats', chat.chatId, 'messages'),
      where(field, '==', me.uid)
    );

    const unsubscribe = onSnapshot(
      msgQuery,
      async (snap) => {
        const docs = snap.docs
          .map((d) => d.data() as EncryptedMessage)
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis?.() ?? Date.now();
            const tb = b.createdAt?.toMillis?.() ?? Date.now();
            return ta - tb;
          });

        const aesKey = await deriveSharedAesKey(
          myKeyInfo.privateKey,
          peer.publicKeyX,
          peer.publicKeyY
        );

        const decryptedList = await Promise.all(
          docs.map(async (raw) => ({
            raw,
            decrypted: await decryptPayload(aesKey, raw.ciphertext, raw.iv),
          }))
        );

        if (!initialLoadRef.current && decryptedList.length > prevCountRef.current) {
          const last = decryptedList[decryptedList.length - 1];
          if (last && last.raw.senderId !== me.uid) {
            playMessageReceivedTone();
          }
        }
        initialLoadRef.current = false;
        prevCountRef.current = decryptedList.length;

        setMessages(decryptedList);
        setLoading(false);

        void markMessagesRead(chat.chatId, docs, me.uid);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `chats/${chat.chatId}/messages`);
      }
    );

    return () => unsubscribe();
  }, [chat.chatId, chat.participantA, me.uid, peer.publicKeyX, peer.publicKeyY, myKeyInfo.privateKey]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setSendError(null);
    setDraft('');
    try {
      await sendEncryptedChatMessage({
        chat,
        me,
        peerPublicKey: { x: peer.publicKeyX, y: peer.publicKeyY },
        myKeyInfo,
        text,
        messageType: 'text',
      });
      playMessageSentTone();
    } catch (err) {
      setDraft(text);
      setSendError(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  };

  const startVoiceRecording = async () => {
    setSendError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 12000 })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordSeconds(0);
      setIsRecording(true);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        setIsRecording(false);

        const blob = new Blob(recordChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 200) return;

        const reader = new FileReader();
        reader.onloadend = async () => {
          const result = reader.result as string;
          const base64 = result.split(',')[1] || '';
          if (!base64) return;
          setSending(true);
          try {
            await sendEncryptedChatMessage({
              chat,
              me,
              peerPublicKey: { x: peer.publicKeyX, y: peer.publicKeyY },
              myKeyInfo,
              text: `Pesan suara (${elapsedSec} dtk)`,
              messageType: 'voice',
              audioBase64: base64,
              mimeType: recorder.mimeType || 'audio/webm',
              durationSec: elapsedSec,
            });
            playMessageSentTone();
          } catch (err) {
            setSendError(err instanceof Error ? err.message : 'Gagal mengirim pesan suara.');
          } finally {
            setSending(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordSeconds(sec);
        if (sec >= 9) {
          recorder.stop();
        }
      }, 250);
    } catch {
      setSendError('Izinkan akses mikrofon untuk merekam pesan suara terenkripsi.');
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const bubbleRadiusOutgoing =
    platformUI === 'ios' ? 'rounded-2xl rounded-br-sm' : 'rounded-2xl rounded-tr-xs';
  const bubbleRadiusIncoming =
    platformUI === 'ios' ? 'rounded-2xl rounded-bl-sm' : 'rounded-2xl rounded-tl-xs';

  return (
    <div className="flex flex-col h-full bg-zinc-100 dark:bg-zinc-950 relative overflow-hidden">
      {/* Subtle Architectural Backdrop in Dark Mode */}
      <img
        src="/src/assets/images/metalchat_backdrop_1795961879983.jpg"
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="hidden dark:block absolute inset-0 w-full h-full object-cover opacity-[0.14] pointer-events-none select-none"
      />

      {/* Thread Header */}
      <header
        className={`relative z-10 h-16 px-3 sm:px-5 flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 ${
          platformUI === 'ios'
            ? 'bg-white/85 dark:bg-zinc-900/80 backdrop-blur-md'
            : 'bg-white dark:bg-zinc-900'
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke daftar chat"
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onOpenSecurity}
            className="flex items-center gap-3 min-w-0 text-left hover:opacity-85 transition-opacity cursor-pointer"
          >
            <Avatar
              src={peer.photoURL}
              name={isSelfVault ? `${me.displayName} (Catatan)` : peer.displayName}
              isOnline={peer.isOnline}
              isSelfVault={isSelfVault}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-sm sm:text-base font-semibold truncate text-zinc-900 dark:text-zinc-100">
                  {isSelfVault ? 'Catatan Terenkripsi (Saya)' : peer.displayName}
                </h2>
                {isVerified && (
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {isSelfVault
                  ? 'Brankas pribadi · AES-256-GCM'
                  : peer.isOnline
                  ? 'Aktif sekarang · Terenkripsi'
                  : `@${peer.handle} · Terenkripsi`}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onStartVoiceCall}
            aria-label={isSelfVault ? 'Uji Audio Panggilan' : 'Panggilan Suara'}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <Phone className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden sm:inline">
              {isSelfVault ? 'Uji Audio' : 'Panggil'}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenSecurity}
            aria-label="Info Enkripsi Ujung-ke-Ujung"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Message List */}
      <div className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5">
        <button
          type="button"
          onClick={onOpenSecurity}
          className="w-full max-w-md mx-auto mb-4 block text-center rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400 hover:border-emerald-500/40 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
            <Lock className="w-3.5 h-3.5" />
            Enkripsi Ujung-ke-Ujung Aktif
          </span>
          <span className="block mt-0.5">
            Hanya Anda dan {isSelfVault ? 'perangkat Anda' : peer.displayName} yang dapat membaca atau mendengar pesan di sini. Ketuk untuk verifikasi.
          </span>
        </button>

        {loading ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            Mendekripsi riwayat pesan...
          </div>
        ) : (
          messages.map(({ raw, decrypted }) => {
            const isMine = raw.senderId === me.uid;
            const audioUrl =
              raw.messageType === 'voice' && decrypted.audioBase64
                ? `data:${decrypted.mimeType || 'audio/webm'};base64,${decrypted.audioBase64}`
                : null;

            return (
              <div
                key={raw.messageId}
                className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[82%] sm:max-w-[70%] px-3.5 py-2.5 shadow-xs ${
                    isMine
                      ? `bg-emerald-700 text-white ${bubbleRadiusOutgoing}`
                      : `bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/80 dark:border-zinc-800 ${bubbleRadiusIncoming}`
                  }`}
                >
                  {raw.messageType === 'call' ? (
                    <div className="flex items-center gap-2 text-xs font-medium">
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      <span>{decrypted.text}</span>
                    </div>
                  ) : audioUrl ? (
                    <div className="space-y-1.5 min-w-[210px]">
                      <div className="flex items-center gap-1.5 text-xs opacity-90">
                        <Play className="w-3.5 h-3.5 shrink-0" />
                        <span>Pesan Suara ({raw.durationSec} dtk)</span>
                      </div>
                      <audio controls src={audioUrl} className="w-full h-8 max-w-[240px]" />
                    </div>
                  ) : (
                    <p
                      className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        decrypted.decryptionError ? 'italic opacity-75' : ''
                      }`}
                    >
                      {decrypted.text}
                    </p>
                  )}

                  <div
                    className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] font-mono ${
                      isMine ? 'text-emerald-100/85' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    <span>{formatTime(raw)}</span>
                    {isMine && (
                      raw.status === 'read' ? (
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-200" aria-label="Dibaca" />
                      ) : (
                        <Check className="w-3.5 h-3.5 opacity-80" aria-label="Terkirim" />
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Composer Bar */}
      <div
        className={`relative z-10 px-3 sm:px-5 py-2.5 border-t border-zinc-200 dark:border-zinc-800 pb-safe ${
          platformUI === 'ios'
            ? 'bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md'
            : 'bg-white dark:bg-zinc-900'
        }`}
      >
        {sendError && (
          <p className="mb-2 text-xs text-red-600 dark:text-red-400">{sendError}</p>
        )}

        {isRecording ? (
          <div className="flex items-center justify-between gap-3 min-h-[48px] px-4 rounded-2xl bg-red-500/10 border border-red-500/30">
            <div className="flex items-center gap-2.5 text-sm text-red-600 dark:text-red-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <span>Merekam suara terenkripsi...</span>
              <span className="font-mono text-xs">{formatRecTime(recordSeconds)} / 00:09</span>
            </div>
            <button
              type="button"
              onClick={stopVoiceRecording}
              className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Kirim Suara
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSendText(e)} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ketik pesan terenkripsi..."
              className="flex-1 min-h-[44px] px-4 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            />

            {draft.trim() ? (
              <button
                type="submit"
                disabled={sending}
                aria-label="Kirim Pesan"
                className="min-h-[44px] min-w-[44px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={sending}
                onClick={() => void startVoiceRecording()}
                aria-label="Rekam Pesan Suara"
                className="min-h-[44px] min-w-[44px] rounded-2xl bg-zinc-100 dark:bg-zinc-800 hover:bg-emerald-600 hover:text-white text-zinc-700 dark:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
