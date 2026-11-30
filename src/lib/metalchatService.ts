import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deriveSharedAesKey,
  encryptPayload,
  sha256Hex,
  type LocalKeyPairInfo,
} from './crypto';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  Chat,
  EncryptedMessage,
  UserPrivate,
  UserProfilePublic,
} from '../types/metalchat';

function sanitizeHandle(raw: string, uid: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const trimmed = (base.length >= 3 ? base : `mc_${base || 'user'}`).slice(0, 22);
  const suffix = uid.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || '001';
  return `${trimmed}_${suffix}`.slice(0, 32);
}

export function getDeterministicChatId(uid1: string, uid2: string): string {
  return [uid1, uid2].sort().join('_');
}

export async function bootstrapUserAccount(
  user: FirebaseUser,
  keyInfo: LocalKeyPairInfo
): Promise<UserPrivate> {
  const userPath = `users/${user.uid}`;
  const profilePath = `profiles/${user.uid}`;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Pengguna MetalChat').slice(0, 80);
  const photoURL = (user.photoURL || '').slice(0, 500);
  const email = (user.email || '').slice(0, 254);

  let existingUser: UserPrivate | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      existingUser = snap.data() as UserPrivate;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  let handle = existingUser?.handle || sanitizeHandle(user.email?.split('@')[0] || displayName, user.uid);

  if (!existingUser) {
    // Ensure handle isn't claimed by another UID
    try {
      const handleSnap = await getDoc(doc(db, 'handles', handle));
      if (handleSnap.exists() && handleSnap.data()?.uid !== user.uid) {
        handle = sanitizeHandle(handle, `${user.uid}_${Date.now().toString(36)}`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `handles/${handle}`);
    }

    const userPayload = {
      uid: user.uid,
      displayName,
      handle,
      email,
      photoURL,
      bio: 'Terenkripsi ujung-ke-ujung dengan MetalChat',
      publicKeyX: keyInfo.publicKeyX,
      publicKeyY: keyInfo.publicKeyY,
      keyFingerprint: keyInfo.fingerprint,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'users', user.uid), userPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    try {
      await setDoc(doc(db, 'profiles', user.uid), {
        uid: user.uid,
        displayName,
        handle,
        photoURL,
        bio: 'Terenkripsi ujung-ke-ujung dengan MetalChat',
        publicKeyX: keyInfo.publicKeyX,
        publicKeyY: keyInfo.publicKeyY,
        keyFingerprint: keyInfo.fingerprint,
        isOnline: true,
        lastSeen: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, profilePath);
    }

    try {
      await setDoc(doc(db, 'handles', handle), {
        uid: user.uid,
        handle,
        displayName,
        photoURL,
        publicKeyX: keyInfo.publicKeyX,
        publicKeyY: keyInfo.publicKeyY,
        keyFingerprint: keyInfo.fingerprint,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `handles/${handle}`);
    }

    if (email) {
      const emailHash = await sha256Hex(email.trim().toLowerCase());
      try {
        await setDoc(doc(db, 'emailIndex', emailHash), {
          uid: user.uid,
          handle,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `emailIndex/${emailHash}`);
      }
    }

    // Create Saved Messages self-vault chat so user can test E2EE immediately
    const selfChatId = getDeterministicChatId(user.uid, user.uid);
    const selfAesKey = await deriveSharedAesKey(
      keyInfo.privateKey,
      keyInfo.publicKeyX,
      keyInfo.publicKeyY
    );
    const welcomeText =
      'Selamat datang di MetalChat. Ruang ini adalah Catatan Terenkripsi pribadi Anda (AES-256-GCM + ECDH P-256). Pesan teks dan catatan suara di sini dienkripsi langsung di perangkat Anda.';
    const enc = await encryptPayload(selfAesKey, { text: welcomeText });

    try {
      await setDoc(doc(db, 'chats', selfChatId), {
        chatId: selfChatId,
        participantA: user.uid,
        participantB: user.uid,
        participantAName: `${displayName} (Catatan Saya)`,
        participantBName: `${displayName} (Catatan Saya)`,
        participantAPhoto: photoURL,
        participantBPhoto: photoURL,
        lastCiphertext: enc.ciphertext.slice(0, 4096),
        lastIv: enc.iv,
        lastSenderId: user.uid,
        lastMessageType: 'text',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const welcomeMsgId = crypto.randomUUID();
      await setDoc(doc(db, 'chats', selfChatId, 'messages', welcomeMsgId), {
        messageId: welcomeMsgId,
        chatId: selfChatId,
        senderId: user.uid,
        participantA: user.uid,
        participantB: user.uid,
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        messageType: 'text',
        durationSec: 0,
        senderKeyFingerprint: keyInfo.fingerprint,
        status: 'sent',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `chats/${selfChatId}`);
    }

    const fresh = await getDoc(doc(db, 'users', user.uid));
    return fresh.data() as UserPrivate;
  }

  // Sync keypair/online presence if device key rotated or logged in
  const keyChanged =
    existingUser.publicKeyX !== keyInfo.publicKeyX ||
    existingUser.publicKeyY !== keyInfo.publicKeyY;

  if (keyChanged) {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        publicKeyX: keyInfo.publicKeyX,
        publicKeyY: keyInfo.publicKeyY,
        keyFingerprint: keyInfo.fingerprint,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  }

  try {
    await updateDoc(doc(db, 'profiles', user.uid), {
      publicKeyX: keyInfo.publicKeyX,
      publicKeyY: keyInfo.publicKeyY,
      keyFingerprint: keyInfo.fingerprint,
      isOnline: true,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }

  if (keyChanged) {
    try {
      await updateDoc(doc(db, 'handles', existingUser.handle), {
        publicKeyX: keyInfo.publicKeyX,
        publicKeyY: keyInfo.publicKeyY,
        keyFingerprint: keyInfo.fingerprint,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `handles/${existingUser.handle}`);
    }
  }

  return {
    ...existingUser,
    publicKeyX: keyInfo.publicKeyX,
    publicKeyY: keyInfo.publicKeyY,
    keyFingerprint: keyInfo.fingerprint,
  };
}

export async function updateUserPresence(uid: string, isOnline: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'profiles', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical presence update on unload
  }
}

export async function updateUserProfile(
  uid: string,
  currentHandle: string,
  displayName: string,
  bio: string,
  newHandle?: string
): Promise<void> {
  const cleanName = displayName.trim().slice(0, 80) || 'Pengguna MetalChat';
  const cleanBio = bio.trim().slice(0, 160);
  const targetHandle = (newHandle || currentHandle).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32);

  if (targetHandle.length < 3) {
    throw new Error('Username minimal 3 karakter huruf kecil, angka, atau underscore.');
  }

  if (targetHandle !== currentHandle) {
    const existingHandleSnap = await getDoc(doc(db, 'handles', targetHandle));
    if (existingHandleSnap.exists() && existingHandleSnap.data()?.uid !== uid) {
      throw new Error('Username tersebut sudah digunakan pengguna lain.');
    }
    const profileSnap = await getDoc(doc(db, 'profiles', uid));
    const profileData = profileSnap.data() as UserProfilePublic;

    await setDoc(doc(db, 'handles', targetHandle), {
      uid,
      handle: targetHandle,
      displayName: cleanName,
      photoURL: profileData.photoURL || '',
      publicKeyX: profileData.publicKeyX,
      publicKeyY: profileData.publicKeyY,
      keyFingerprint: profileData.keyFingerprint,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await deleteDoc(doc(db, 'handles', currentHandle)).catch(() => {});
  } else {
    await updateDoc(doc(db, 'handles', currentHandle), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  }

  await updateDoc(doc(db, 'users', uid), {
    displayName: cleanName,
    bio: cleanBio,
    handle: targetHandle,
    updatedAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'profiles', uid), {
    displayName: cleanName,
    bio: cleanBio,
    handle: targetHandle,
    updatedAt: serverTimestamp(),
  });
}

export async function lookupUserProfile(queryRaw: string): Promise<UserProfilePublic | null> {
  const cleaned = queryRaw.trim();
  if (!cleaned) return null;

  // 1. Check if email
  if (cleaned.includes('@') && cleaned.includes('.') && !cleaned.startsWith('@')) {
    const emailHash = await sha256Hex(cleaned.toLowerCase());
    const idxSnap = await getDoc(doc(db, 'emailIndex', emailHash));
    if (!idxSnap.exists()) return null;
    const uid = idxSnap.data()?.uid as string;
    const profileSnap = await getDoc(doc(db, 'profiles', uid));
    return profileSnap.exists() ? (profileSnap.data() as UserProfilePublic) : null;
  }

  // 2. Check handle (with or without leading @)
  const handleCandidate = cleaned.replace(/^@/, '').toLowerCase();
  if (/^[a-z0-9_]{3,32}$/.test(handleCandidate)) {
    const handleSnap = await getDoc(doc(db, 'handles', handleCandidate));
    if (handleSnap.exists()) {
      const uid = handleSnap.data()?.uid as string;
      const profileSnap = await getDoc(doc(db, 'profiles', uid));
      if (profileSnap.exists()) return profileSnap.data() as UserProfilePublic;
    }
  }

  // 3. Fallback: direct UID lookup
  if (/^[a-zA-Z0-9_\-]{6,128}$/.test(cleaned)) {
    const profileSnap = await getDoc(doc(db, 'profiles', cleaned));
    if (profileSnap.exists()) return profileSnap.data() as UserProfilePublic;
  }

  return null;
}

export async function startOrOpenChat(
  me: UserPrivate,
  peer: UserProfilePublic,
  myKeyInfo: LocalKeyPairInfo
): Promise<string> {
  const chatId = getDeterministicChatId(me.uid, peer.uid);
  const [participantA, participantB] = [me.uid, peer.uid].sort();

  const isMeA = participantA === me.uid;
  const participantAName = isMeA ? me.displayName : peer.displayName;
  const participantBName = isMeA ? peer.displayName : me.displayName;
  const participantAPhoto = isMeA ? me.photoURL : peer.photoURL;
  const participantBPhoto = isMeA ? peer.photoURL : me.photoURL;

  if (peer.uid !== me.uid) {
    try {
      const contactRef = doc(db, 'users', me.uid, 'contacts', peer.uid);
      const contactSnap = await getDoc(contactRef);
      if (!contactSnap.exists()) {
        await setDoc(contactRef, {
          contactUid: peer.uid,
          displayName: peer.displayName,
          handle: peer.handle,
          photoURL: peer.photoURL || '',
          publicKeyX: peer.publicKeyX,
          publicKeyY: peer.publicKeyY,
          keyFingerprint: peer.keyFingerprint,
          verified: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${me.uid}/contacts/${peer.uid}`);
    }
  }

  try {
    const chatRef = doc(db, 'chats', chatId);
    const chatSnap = await getDoc(chatRef);
    if (!chatSnap.exists()) {
      const aesKey = await deriveSharedAesKey(myKeyInfo.privateKey, peer.publicKeyX, peer.publicKeyY);
      const initEnc = await encryptPayload(aesKey, {
        text: 'Percakapan terenkripsi ujung-ke-ujung dimulai.',
      });

      await setDoc(chatRef, {
        chatId,
        participantA,
        participantB,
        participantAName: peer.uid === me.uid ? `${me.displayName} (Catatan Saya)` : participantAName,
        participantBName: peer.uid === me.uid ? `${me.displayName} (Catatan Saya)` : participantBName,
        participantAPhoto,
        participantBPhoto,
        lastCiphertext: initEnc.ciphertext.slice(0, 4096),
        lastIv: initEnc.iv,
        lastSenderId: me.uid,
        lastMessageType: 'system',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }

  return chatId;
}

export async function sendEncryptedChatMessage(params: {
  chat: Chat;
  me: UserPrivate;
  peerPublicKey: { x: string; y: string };
  myKeyInfo: LocalKeyPairInfo;
  text: string;
  messageType: 'text' | 'voice' | 'call';
  audioBase64?: string;
  mimeType?: string;
  durationSec?: number;
}): Promise<void> {
  const { chat, me, peerPublicKey, myKeyInfo, text, messageType, audioBase64, mimeType, durationSec = 0 } = params;
  const aesKey = await deriveSharedAesKey(myKeyInfo.privateKey, peerPublicKey.x, peerPublicKey.y);

  const encryptedFull = await encryptPayload(aesKey, {
    text,
    ...(audioBase64 ? { audioBase64, mimeType } : {}),
  });

  if (encryptedFull.ciphertext.length > 16384) {
    throw new Error('Ukuran pesan suara melebihi batas enkripsi (maks ~10 detik).');
  }

  const previewText =
    messageType === 'voice'
      ? `Pesan suara (${Math.round(durationSec)} dtk)`
      : messageType === 'call'
      ? text
      : text.slice(0, 120);
  const encryptedPreview = await encryptPayload(aesKey, { text: previewText });

  const messageId = crypto.randomUUID();
  const msgPath = `chats/${chat.chatId}/messages/${messageId}`;
  const cleanDuration = Math.min(600, Math.max(0, Math.round(durationSec)));

  try {
    await setDoc(doc(db, 'chats', chat.chatId, 'messages', messageId), {
      messageId,
      chatId: chat.chatId,
      senderId: me.uid,
      participantA: chat.participantA,
      participantB: chat.participantB,
      ciphertext: encryptedFull.ciphertext,
      iv: encryptedFull.iv,
      messageType,
      durationSec: cleanDuration,
      senderKeyFingerprint: myKeyInfo.fingerprint,
      status: 'sent',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, msgPath);
  }

  try {
    await updateDoc(doc(db, 'chats', chat.chatId), {
      lastCiphertext: encryptedPreview.ciphertext.slice(0, 4096),
      lastIv: encryptedPreview.iv,
      lastSenderId: me.uid,
      lastMessageType: messageType,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chats/${chat.chatId}`);
  }
}

export async function markMessagesRead(
  chatId: string,
  messages: EncryptedMessage[],
  myUid: string
): Promise<void> {
  const unread = messages.filter(
    (m) => m.status !== 'read' && (m.senderId !== myUid || m.participantA === m.participantB)
  );
  await Promise.all(
    unread.slice(-15).map((m) =>
      updateDoc(doc(db, 'chats', chatId, 'messages', m.messageId), {
        status: 'read',
        updatedAt: serverTimestamp(),
      }).catch(() => {})
    )
  );
}

export async function toggleContactVerification(
  myUid: string,
  peer: UserProfilePublic,
  verified: boolean
): Promise<void> {
  const ref = doc(db, 'users', myUid, 'contacts', peer.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, {
      verified,
      publicKeyX: peer.publicKeyX,
      publicKeyY: peer.publicKeyY,
      keyFingerprint: peer.keyFingerprint,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      contactUid: peer.uid,
      displayName: peer.displayName,
      handle: peer.handle,
      photoURL: peer.photoURL || '',
      publicKeyX: peer.publicKeyX,
      publicKeyY: peer.publicKeyY,
      keyFingerprint: peer.keyFingerprint,
      verified,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function createVoiceCallOffer(params: {
  callId: string;
  chatId: string;
  caller: UserPrivate;
  callee: UserProfilePublic;
  offerSdp: string;
}): Promise<void> {
  const { callId, chatId, caller, callee, offerSdp } = params;
  try {
    await setDoc(doc(db, 'calls', callId), {
      callId,
      chatId,
      callerId: caller.uid,
      calleeId: callee.uid,
      callerName: caller.displayName,
      calleeName: callee.displayName,
      callerPhoto: caller.photoURL || '',
      calleePhoto: callee.photoURL || '',
      status: 'ringing',
      offerSdp: offerSdp.slice(0, 16384),
      answerSdp: '',
      durationSec: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${callId}`);
  }
}

export async function sendCallAnswer(callId: string, answerSdp: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status: 'connected',
      answerSdp: answerSdp.slice(0, 16384),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${callId}`);
  }
}

export async function finalizeCallStatus(
  callId: string,
  status: 'ended' | 'declined' | 'missed',
  durationSec: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status,
      durationSec: Math.max(0, Math.round(durationSec)),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if call already terminated by peer
  }
}

export async function pushIceCandidate(params: {
  callId: string;
  senderId: string;
  callerId: string;
  calleeId: string;
  candidate: RTCIceCandidate;
}): Promise<void> {
  const { callId, senderId, callerId, calleeId, candidate } = params;
  const candidateId = crypto.randomUUID();
  try {
    await setDoc(doc(collection(db, 'calls', callId, 'candidates'), candidateId), {
      senderId,
      callerId,
      calleeId,
      candidate: candidate.candidate.slice(0, 2048),
      sdpMid: (candidate.sdpMid || '').slice(0, 64),
      sdpMLineIndex: Math.min(32, Math.max(0, candidate.sdpMLineIndex ?? 0)),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Ignore late ICE candidates after call end
  }
}
