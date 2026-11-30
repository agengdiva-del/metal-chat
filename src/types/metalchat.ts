import type { Timestamp } from 'firebase/firestore';

export type PlatformUI = 'android' | 'ios';
export type ThemeMode = 'dark' | 'light';

export interface UserPrivate {
  uid: string;
  displayName: string;
  handle: string;
  email: string;
  photoURL: string;
  bio: string;
  publicKeyX: string;
  publicKeyY: string;
  keyFingerprint: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserProfilePublic {
  uid: string;
  displayName: string;
  handle: string;
  photoURL: string;
  bio: string;
  publicKeyX: string;
  publicKeyY: string;
  keyFingerprint: string;
  isOnline: boolean;
  lastSeen: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Contact {
  contactUid: string;
  displayName: string;
  handle: string;
  photoURL: string;
  publicKeyX: string;
  publicKeyY: string;
  keyFingerprint: string;
  verified: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Chat {
  chatId: string;
  participantA: string;
  participantB: string;
  participantAName: string;
  participantBName: string;
  participantAPhoto: string;
  participantBPhoto: string;
  lastCiphertext: string;
  lastIv: string;
  lastSenderId: string;
  lastMessageType: 'text' | 'voice' | 'call' | 'system';
  lastMessageAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface EncryptedMessage {
  messageId: string;
  chatId: string;
  senderId: string;
  participantA: string;
  participantB: string;
  ciphertext: string;
  iv: string;
  messageType: 'text' | 'voice' | 'call';
  durationSec: number;
  senderKeyFingerprint: string;
  status: 'sent' | 'delivered' | 'read';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DecryptedMessageContent {
  text: string;
  audioBase64?: string;
  mimeType?: string;
  decryptionError?: boolean;
}

export interface VoiceCall {
  callId: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  calleeName: string;
  callerPhoto: string;
  calleePhoto: string;
  status: 'ringing' | 'connected' | 'ended' | 'declined' | 'missed';
  offerSdp: string;
  answerSdp: string;
  durationSec: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface IceCandidateDoc {
  senderId: string;
  callerId: string;
  calleeId: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
  createdAt: Timestamp;
}
