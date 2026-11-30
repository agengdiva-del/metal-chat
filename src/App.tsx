import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  MessageSquare,
  Mic,
  Moon,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { AddContactModal } from './components/AddContactModal';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { ChatThread } from './components/ChatThread';
import { ProfileSecurityPanel } from './components/ProfileSecurityPanel';
import { SafetyNumberSheet } from './components/SafetyNumberSheet';
import { VoiceCallModal, type ActiveCallSession } from './components/VoiceCallModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  decryptPayload,
  deriveSharedAesKey,
  getOrCreateUserKeyPair,
  type LocalKeyPairInfo,
} from './lib/crypto';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  bootstrapUserAccount,
  getDeterministicChatId,
  lookupUserProfile,
  sendEncryptedChatMessage,
  startOrOpenChat,
  toggleContactVerification,
  updateUserPresence,
} from './lib/metalchatService';
import type {
  Chat,
  Contact,
  PlatformUI,
  ThemeMode,
  UserPrivate,
  UserProfilePublic,
  VoiceCall,
} from './types/metalchat';

type MainTab = 'chats' | 'calls' | 'settings';

function formatListTime(ts?: { toDate?: () => Date }): string {
  if (!ts?.toDate) return '';
  const date = ts.toDate();
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

function detectDefaultPlatform(): PlatformUI {
  if (typeof navigator !== 'undefined' && /iphone|ipad|ipod|mac/i.test(navigator.userAgent)) {
    return 'ios';
  }
  return 'android';
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [me, setMe] = useState<UserPrivate | null>(null);
  const [myKeyInfo, setMyKeyInfo] = useState<LocalKeyPairInfo | null>(null);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('metalchat_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [platformUI, setPlatformUI] = useState<PlatformUI>(() => {
    const saved = localStorage.getItem('metalchat_platform_ui');
    return saved === 'ios' || saved === 'android' ? saved : detectDefaultPlatform();
  });

  const [activeTab, setActiveTab] = useState<MainTab>('chats');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);

  const [chatsA, setChatsA] = useState<Chat[]>([]);
  const [chatsB, setChatsB] = useState<Chat[]>([]);
  const [peersMap, setPeersMap] = useState<Record<string, UserProfilePublic>>({});
  const [decryptedPreviews, setDecryptedPreviews] = useState<Record<string, string>>({});
  const [contactsMap, setContactsMap] = useState<Record<string, Contact>>({});

  const [callsCaller, setCallsCaller] = useState<VoiceCall[]>([]);
  const [callsCallee, setCallsCallee] = useState<VoiceCall[]>([]);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const dismissedCallsRef = useRef<Set<string>>(new Set());

  const [showAddContact, setShowAddContact] = useState(false);
  const [safetyPeer, setSafetyPeer] = useState<UserProfilePublic | null>(null);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('metalchat_theme', themeMode);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMode === 'dark' ? '#09090b' : '#fafafa');
    }
  }, [themeMode]);

  useEffect(() => {
    localStorage.setItem('metalchat_platform_ui', platformUI);
  }, [platformUI]);

  // Auth listener & bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setMe(null);
        setMyKeyInfo(null);
        setSelectedChatId(null);
        setAuthReady(true);
        return;
      }

      try {
        const keyInfo = await getOrCreateUserKeyPair(firebaseUser.uid);
        const profile = await bootstrapUserAccount(firebaseUser, keyInfo);
        setMyKeyInfo(keyInfo);
        setMe(profile);

        // Handle invite link ?add=UID
        const params = new URLSearchParams(window.location.search);
        const inviteUid = params.get('add');
        if (inviteUid && inviteUid !== firebaseUser.uid) {
          const peer = await lookupUserProfile(inviteUid);
          if (peer) {
            const chatId = await startOrOpenChat(profile, peer, keyInfo);
            setSelectedChatId(chatId);
            setActiveTab('chats');
          }
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Gagal menyiapkan akun MetalChat.'
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  // Presence lifecycle
  useEffect(() => {
    if (!me) return;
    const handleVisibility = () => {
      void updateUserPresence(me.uid, document.visibilityState === 'visible');
    };
    const handleUnload = () => {
      void updateUserPresence(me.uid, false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [me?.uid]);

  // Real-time Firestore listeners once signed in
  useEffect(() => {
    if (!me) return;

    const qA = query(collection(db, 'chats'), where('participantA', '==', me.uid));
    const qB = query(collection(db, 'chats'), where('participantB', '==', me.uid));

    const unsubA = onSnapshot(
      qA,
      (snap) => setChatsA(snap.docs.map((d) => d.data() as Chat)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );
    const unsubB = onSnapshot(
      qB,
      (snap) => setChatsB(snap.docs.map((d) => d.data() as Chat)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );

    const unsubContacts = onSnapshot(
      collection(db, 'users', me.uid, 'contacts'),
      (snap) => {
        const map: Record<string, Contact> = {};
        snap.docs.forEach((d) => {
          const c = d.data() as Contact;
          map[c.contactUid] = c;
        });
        setContactsMap(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${me.uid}/contacts`)
    );

    const qCaller = query(collection(db, 'calls'), where('callerId', '==', me.uid));
    const qCallee = query(collection(db, 'calls'), where('calleeId', '==', me.uid));

    const unsubCaller = onSnapshot(
      qCaller,
      (snap) => setCallsCaller(snap.docs.map((d) => d.data() as VoiceCall)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'calls')
    );
    const unsubCallee = onSnapshot(
      qCallee,
      (snap) => setCallsCallee(snap.docs.map((d) => d.data() as VoiceCall)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'calls')
    );

    return () => {
      unsubA();
      unsubB();
      unsubContacts();
      unsubCaller();
      unsubCallee();
    };
  }, [me?.uid]);

  const chats = useMemo(() => {
    const map = new Map<string, Chat>();
    [...chatsA, ...chatsB].forEach((c) => map.set(c.chatId, c));
    return Array.from(map.values()).sort((a, b) => {
      const ta = a.lastMessageAt?.toMillis?.() ?? 0;
      const tb = b.lastMessageAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  }, [chatsA, chatsB]);

  const callsHistory = useMemo(() => {
    const map = new Map<string, VoiceCall>();
    [...callsCaller, ...callsCallee].forEach((c) => map.set(c.callId, c));
    return Array.from(map.values()).sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  }, [callsCaller, callsCallee]);

  // Fetch & subscribe to peer profiles for active chats
  useEffect(() => {
    if (!me) return;
    const neededUids = new Set<string>([me.uid]);
    chats.forEach((c) => {
      neededUids.add(c.participantA);
      neededUids.add(c.participantB);
    });

    const unsubs: Array<() => void> = [];
    neededUids.forEach((uid) => {
      const unsub = onSnapshot(doc(db, 'profiles', uid), (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserProfilePublic;
          setPeersMap((prev) => ({ ...prev, [uid]: data }));
        }
      });
      unsubs.push(unsub);
    });

    return () => unsubs.forEach((u) => u());
  }, [me?.uid, chats.map((c) => c.chatId).join(',')]);

  // Decrypt chat list last message previews
  useEffect(() => {
    if (!me || !myKeyInfo) return;
    let active = true;

    const decryptAll = async () => {
      const next: Record<string, string> = {};
      await Promise.all(
        chats.map(async (chat) => {
          const peerUid = chat.participantA === me.uid ? chat.participantB : chat.participantA;
          const peer = peersMap[peerUid];
          if (!peer || !chat.lastCiphertext || !chat.lastIv) {
            next[chat.chatId] = 'Pesan terenkripsi';
            return;
          }
          try {
            const aesKey = await deriveSharedAesKey(
              myKeyInfo.privateKey,
              peer.publicKeyX,
              peer.publicKeyY
            );
            const res = await decryptPayload(aesKey, chat.lastCiphertext, chat.lastIv);
            next[chat.chatId] = res.decryptionError ? 'Pesan terenkripsi' : res.text;
          } catch {
            next[chat.chatId] = 'Pesan terenkripsi';
          }
        })
      );
      if (active) setDecryptedPreviews(next);
    };

    void decryptAll();
    return () => {
      active = false;
    };
  }, [chats, peersMap, me?.uid, myKeyInfo]);

  // Detect incoming ringing WebRTC call
  useEffect(() => {
    if (!me || activeCall) return;
    const nowMs = Date.now();
    const ringing = callsCallee.find((c) => {
      if (c.status !== 'ringing') return false;
      if (dismissedCallsRef.current.has(c.callId)) return false;
      const createdMs = c.createdAt?.toMillis?.() ?? nowMs;
      return nowMs - createdMs < 90000;
    });

    if (!ringing) return;

    const openIncoming = async () => {
      let callerProfile = peersMap[ringing.callerId];
      if (!callerProfile) {
        const snap = await getDoc(doc(db, 'profiles', ringing.callerId));
        if (snap.exists()) callerProfile = snap.data() as UserProfilePublic;
      }
      if (!callerProfile) {
        callerProfile = {
          uid: ringing.callerId,
          displayName: ringing.callerName,
          handle: 'pengguna',
          photoURL: ringing.callerPhoto,
          bio: '',
          publicKeyX: me.publicKeyX,
          publicKeyY: me.publicKeyY,
          keyFingerprint: '',
          isOnline: true,
          lastSeen: ringing.createdAt,
          createdAt: ringing.createdAt,
          updatedAt: ringing.updatedAt,
        };
      }
      setActiveCall({
        mode: 'incoming',
        callId: ringing.callId,
        chatId: ringing.chatId,
        peer: callerProfile,
        incomingCallDoc: ringing,
      });
    };

    void openIncoming();
  }, [callsCallee, activeCall, me?.uid, peersMap]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Login gagal. Pastikan pop-up diizinkan browser Anda.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (me) {
      await updateUserPresence(me.uid, false);
    }
    await signOut(auth);
  };

  const handleStartChatWithPeer = useCallback(
    async (peer: UserProfilePublic) => {
      if (!me || !myKeyInfo) return;
      setPeersMap((prev) => ({ ...prev, [peer.uid]: peer }));
      const chatId = await startOrOpenChat(me, peer, myKeyInfo);
      setSelectedChatId(chatId);
      setActiveTab('chats');
    },
    [me, myKeyInfo]
  );

  const selectedChat = useMemo(
    () => chats.find((c) => c.chatId === selectedChatId) || null,
    [chats, selectedChatId]
  );

  const selectedPeer = useMemo(() => {
    if (!selectedChat || !me) return null;
    const peerUid =
      selectedChat.participantA === me.uid
        ? selectedChat.participantB
        : selectedChat.participantA;
    return peersMap[peerUid] || null;
  }, [selectedChat, me, peersMap]);

  const filteredChats = useMemo(() => {
    if (!me) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => {
      const peerUid = c.participantA === me.uid ? c.participantB : c.participantA;
      const peerName =
        c.participantA === c.participantB
          ? 'Catatan Terenkripsi (Saya)'
          : peersMap[peerUid]?.displayName ||
            (c.participantA === me.uid ? c.participantBName : c.participantAName);
      const preview = decryptedPreviews[c.chatId] || '';
      return peerName.toLowerCase().includes(q) || preview.toLowerCase().includes(q);
    });
  }, [chats, searchQuery, me, peersMap, decryptedPreviews]);

  const launchVoiceCall = (peer: UserProfilePublic, chatId: string) => {
    if (!me) return;
    const isSelf = peer.uid === me.uid;
    setActiveCall({
      mode: isSelf ? 'loopback' : 'outgoing',
      callId: crypto.randomUUID(),
      chatId,
      peer,
    });
  };

  if (!authReady) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400">
        <div className="flex flex-col items-center gap-4">
          <img
            src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
            alt="MetalChat"
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-zinc-200 dark:border-zinc-800"
          />
          <p className="text-sm font-medium">Menyiapkan ruang terenkripsi MetalChat...</p>
        </div>
      </div>
    );
  }

  if (!me || !myKeyInfo) {
    return (
      <AuthScreen
        onSignIn={handleGoogleSignIn}
        isLoading={signingIn}
        error={authError}
      />
    );
  }

  const isMobileThreadOpen = activeTab === 'chats' && selectedChat !== null;

  return (
    <div className="h-dvh w-full overflow-hidden bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col lg:flex-row">
      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-medium shadow-lg flex items-center gap-2">
          <WifiOff className="w-4 h-4" />
          <span>Mode Offline · Menunggu koneksi internet</span>
        </div>
      )}

      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex w-[72px] shrink-0 flex-col items-center justify-between py-5 border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="flex flex-col items-center gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            title="MetalChat"
            className="w-11 h-11 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 cursor-pointer"
          >
            <img
              src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
              alt="MetalChat"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </button>

          <nav className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              aria-label="Pesan"
              title="Pesan"
              className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTab === 'chats'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('calls')}
              aria-label="Panggilan Suara"
              title="Panggilan Suara"
              className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTab === 'calls'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Phone className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              aria-label="Keamanan & Profil"
              title="Keamanan & Profil"
              className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-emerald-600 text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Settings className="w-5 h-5" />
            </button>
          </nav>
        </div>

        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
            aria-label="Ganti Tema"
            title={themeMode === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
            className="w-11 h-11 rounded-xl text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
          >
            {themeMode === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            aria-label="Profil Saya"
            className="cursor-pointer"
          >
            <Avatar src={me.photoURL} name={me.displayName} size="sm" isOnline />
          </button>
        </div>
      </aside>

      {/* Left/Main List Column (Chats / Calls list) */}
      <section
        className={`${
          isMobileThreadOpen ? 'hidden lg:flex' : 'flex'
        } ${
          activeTab === 'settings' ? 'hidden lg:flex' : ''
        } w-full lg:w-[360px] xl:w-[390px] shrink-0 flex-col h-full border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900`}
      >
        {/* Top App Bar (56px mobile / 64px desktop) */}
        <header
          className={`h-14 lg:h-16 px-4 flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0 ${
            platformUI === 'ios'
              ? 'bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md'
              : 'bg-white dark:bg-zinc-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
              alt="MetalChat"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover lg:hidden"
            />
            <h1 className="font-display text-lg font-bold tracking-tight truncate">
              {activeTab === 'calls' ? 'Panggilan' : 'MetalChat'}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              aria-label="Ganti Tema"
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {themeMode === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => setShowAddContact(true)}
              aria-label="Percakapan Baru"
              className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Chat Baru</span>
            </button>
          </div>
        </header>

        {/* Search Input */}
        {activeTab !== 'calls' && (
          <div className="p-3 border-b border-zinc-100 dark:border-zinc-800/80 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pesan atau kontak..."
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-transparent focus:border-emerald-500/40 text-sm focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Scrollable Chats or Calls List */}
        <div className="flex-1 overflow-y-auto pb-20 lg:pb-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
          {activeTab === 'calls' ? (
            <div className="p-3 space-y-3">
              {/* Self Audio / Microphone Diagnostic Action */}
              <button
                type="button"
                onClick={() => {
                  const selfPeer = peersMap[me.uid];
                  if (selfPeer) {
                    launchVoiceCall(selfPeer, getDeterministicChatId(me.uid, me.uid));
                  }
                }}
                className="w-full p-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/10 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Mic className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Uji Audio & Enkripsi Suara
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      Tes mikrofon dan WebRTC DTLS-SRTP perangkat Anda
                    </p>
                  </div>
                </div>
                <PhoneCall className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              </button>

              {callsHistory.length === 0 ? (
                <div className="py-12 text-center px-6 space-y-2">
                  <Phone className="w-8 h-8 mx-auto text-zinc-400" />
                  <p className="text-sm font-medium">Belum ada riwayat panggilan</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Buka percakapan lalu ketuk ikon telepon untuk memulai panggilan suara HD terenkripsi.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {callsHistory.map((call) => {
                    const isOutgoing = call.callerId === me.uid;
                    const peerUid = isOutgoing ? call.calleeId : call.callerId;
                    const peerName = isOutgoing ? call.calleeName : call.callerName;
                    const peerPhoto = isOutgoing ? call.calleePhoto : call.callerPhoto;
                    const isMissed = call.status === 'missed' || call.status === 'declined';

                    return (
                      <div
                        key={call.callId}
                        className="py-3 px-2 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={peerPhoto} name={peerName} size="md" />
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-semibold truncate ${
                                isMissed ? 'text-red-600 dark:text-red-400' : ''
                              }`}
                            >
                              {peerName}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                              {isMissed ? (
                                <PhoneMissed className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              ) : isOutgoing ? (
                                <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              ) : (
                                <PhoneIncoming className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              )}
                              <span>
                                {isMissed
                                  ? 'Tak terjawab'
                                  : isOutgoing
                                  ? 'Keluar'
                                  : 'Masuk'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">
                                {call.durationSec > 0 ? `${call.durationSec} dtk` : formatListTime(call.createdAt)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            const p = peersMap[peerUid] || (await lookupUserProfile(peerUid));
                            if (p) launchVoiceCall(p, call.chatId);
                          }}
                          aria-label={`Panggil ${peerName}`}
                          className="min-h-[44px] min-w-[44px] rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 flex items-center justify-center cursor-pointer"
                        >
                          <Phone className="w-5 h-5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : filteredChats.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-3">
              <p className="text-sm font-medium">Tidak ada percakapan ditemukan</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Ketuk tombol Chat Baru untuk mencari teman lewat username atau email.
              </p>
              <button
                type="button"
                onClick={() => setShowAddContact(true)}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Tambah Kontak
              </button>
            </div>
          ) : (
            filteredChats.map((chat) => {
              const isSelfVault = chat.participantA === chat.participantB;
              const peerUid = chat.participantA === me.uid ? chat.participantB : chat.participantA;
              const peer = peersMap[peerUid];
              const displayName = isSelfVault
                ? 'Catatan Terenkripsi (Saya)'
                : peer?.displayName ||
                  (chat.participantA === me.uid ? chat.participantBName : chat.participantAName);
              const photo = isSelfVault
                ? me.photoURL
                : peer?.photoURL ||
                  (chat.participantA === me.uid ? chat.participantBPhoto : chat.participantAPhoto);
              const isSelected = selectedChatId === chat.chatId;
              const isVerified = !!contactsMap[peerUid]?.verified;

              return (
                <button
                  key={chat.chatId}
                  type="button"
                  onClick={() => {
                    setSelectedChatId(chat.chatId);
                    setActiveTab('chats');
                  }}
                  className={`w-full min-h-[72px] px-4 py-3 flex items-center gap-3.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-600/10 dark:bg-emerald-500/10'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                  }`}
                >
                  <Avatar
                    src={photo}
                    name={displayName}
                    size="md"
                    isOnline={peer?.isOnline}
                    isSelfVault={isSelfVault}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display text-sm font-semibold truncate text-zinc-900 dark:text-zinc-100">
                          {displayName}
                        </span>
                        {isVerified && (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                        {formatListTime(chat.lastMessageAt)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                      <Lock className="w-3 h-3 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" />
                      <span className="truncate">
                        {decryptedPreviews[chat.chatId] || 'Memuat pesan...'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Main Content Workspace (Desktop Right Pane / Mobile Active View) */}
      <main
        className={`flex-1 h-full min-w-0 ${
          activeTab === 'settings'
            ? 'block'
            : isMobileThreadOpen
            ? 'block'
            : 'hidden lg:block'
        }`}
      >
        {activeTab === 'settings' ? (
          <div className="h-full flex flex-col">
            <header className="lg:hidden h-14 px-4 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0">
              <h1 className="font-display text-lg font-bold">Keamanan & Profil</h1>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                {myKeyInfo.fingerprint.slice(0, 8)}
              </span>
            </header>
            <div className="flex-1 min-h-0">
              <ProfileSecurityPanel
                me={me}
                myKeyInfo={myKeyInfo}
                themeMode={themeMode}
                platformUI={platformUI}
                onChangeTheme={setThemeMode}
                onChangePlatformUI={setPlatformUI}
                onKeyUpdated={async (newKey) => {
                  setMyKeyInfo(newKey);
                  if (auth.currentUser) {
                    const updated = await bootstrapUserAccount(auth.currentUser, newKey);
                    setMe(updated);
                  }
                }}
                onProfileUpdated={(displayName, bio, handle) => {
                  setMe((prev) => (prev ? { ...prev, displayName, bio, handle } : prev));
                }}
                onSignOut={handleSignOut}
              />
            </div>
          </div>
        ) : selectedChat && selectedPeer ? (
          <ChatThread
            chat={selectedChat}
            me={me}
            peer={selectedPeer}
            myKeyInfo={myKeyInfo}
            isVerified={!!contactsMap[selectedPeer.uid]?.verified}
            platformUI={platformUI}
            onBack={() => setSelectedChatId(null)}
            onStartVoiceCall={() => launchVoiceCall(selectedPeer, selectedChat.chatId)}
            onOpenSecurity={() => setSafetyPeer(selectedPeer)}
          />
        ) : (
          /* Desktop Empty State */
          <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-zinc-50 dark:bg-zinc-950 relative overflow-hidden">
            <img
              src="/src/assets/images/metalchat_backdrop_1795961879983.jpg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="hidden dark:block absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
            />
            <div className="relative z-10 max-w-md space-y-5">
              <img
                src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
                alt="MetalChat"
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-2xl mx-auto object-cover border border-zinc-200 dark:border-zinc-800 shadow-md"
              />
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight [text-wrap:balance]">
                  MetalChat untuk Android, iOS & Web
                </h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Pilih percakapan di sebelah kiri atau mulai obrolan terenkripsi baru. Semua pesan teks, catatan suara, dan panggilan WebRTC terlindungi ujung-ke-ujung.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddContact(true)}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Mulai Percakapan Baru
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const selfChat = getDeterministicChatId(me.uid, me.uid);
                    setSelectedChatId(selfChat);
                  }}
                  className="min-h-[44px] px-5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-sm font-medium cursor-pointer"
                >
                  Buka Catatan Terenkripsi
                </button>
              </div>
              <p className="text-xs text-zinc-500 font-mono">
                Sidik Jari Kunci Anda · {myKeyInfo.fingerprint}
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb-Zone Navigation, <= 15% mobile sticky cap) */}
      {!isMobileThreadOpen && (
        <nav
          aria-label="Navigasi Utama"
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-zinc-200 dark:border-zinc-800 pb-safe ${
            platformUI === 'ios'
              ? 'bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md'
              : 'bg-white dark:bg-zinc-900'
          }`}
        >
          <div className="grid grid-cols-3 h-16 items-center">
            <button
              type="button"
              onClick={() => setActiveTab('chats')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                activeTab === 'chats'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
              <span>Pesan</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('calls')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                activeTab === 'calls'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Phone className="w-5 h-5" />
              <span>Panggilan</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                activeTab === 'settings'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
              <span>Keamanan</span>
            </button>
          </div>
        </nav>
      )}

      {/* Modals & Sheets */}
      {showAddContact && (
        <AddContactModal
          me={me}
          onStartChat={handleStartChatWithPeer}
          onClose={() => setShowAddContact(false)}
        />
      )}

      {safetyPeer && (
        <SafetyNumberSheet
          me={me}
          peer={safetyPeer}
          isVerified={!!contactsMap[safetyPeer.uid]?.verified}
          onToggleVerify={async (verified) => {
            await toggleContactVerification(me.uid, safetyPeer, verified);
          }}
          onClose={() => setSafetyPeer(null)}
        />
      )}

      {activeCall && (
        <VoiceCallModal
          session={activeCall}
          me={me}
          onCallEnded={async ({ chatId, durationSec, status }) => {
            dismissedCallsRef.current.add(activeCall.callId);
            const peer = activeCall.peer;
            const mode = activeCall.mode;
            setActiveCall(null);

            const targetChat = chats.find((c) => c.chatId === chatId);
            if (targetChat && mode !== 'loopback' && me && myKeyInfo) {
              const label =
                status === 'declined' || status === 'missed'
                  ? 'Panggilan suara tak terjawab'
                  : `Panggilan suara selesai (${durationSec} dtk)`;
              await sendEncryptedChatMessage({
                chat: targetChat,
                me,
                peerPublicKey: { x: peer.publicKeyX, y: peer.publicKeyY },
                myKeyInfo,
                text: label,
                messageType: 'call',
                durationSec,
              }).catch(() => {});
            }
          }}
        />
      )}
    </div>
  );
}
