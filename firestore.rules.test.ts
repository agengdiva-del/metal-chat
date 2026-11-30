/**
 * Adversarial Security Rules Test Suite for MetalChat ("Dirty Dozen" Verification)
 * Verifies identity, integrity, PII isolation, Master Gate, and terminal state invariants.
 */

export interface DirtyDozenCase {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload?: Record<string, unknown>;
  expectedStatus: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 'DD-01-Shadow-Field-Users',
    collection: '/users/attackerUid',
    operation: 'create',
    payload: { uid: 'attackerUid', isAdmin: true },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'isValidUserPrivate keys().hasOnly(...)'
  },
  {
    id: 'DD-02-PII-Cross-Read',
    collection: '/users/victimUid',
    operation: 'get',
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId)'
  },
  {
    id: 'DD-03-Profile-List-Scrape',
    collection: '/profiles',
    operation: 'list',
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'allow list: if false'
  },
  {
    id: 'DD-04-Handle-Hijack',
    collection: '/handles/victim_handle',
    operation: 'update',
    payload: { uid: 'attackerUid', handle: 'victim_handle' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'existing().uid == request.auth.uid'
  },
  {
    id: 'DD-05-Message-Sender-Spoof',
    collection: '/chats/a_b/messages/m1',
    operation: 'create',
    payload: { senderId: 'victimUid', ciphertext: 'abc', iv: '123456789012' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().senderId == request.auth.uid'
  },
  {
    id: 'DD-06-Orphan-Message-Write',
    collection: '/chats/nonexistent_chat/messages/m1',
    operation: 'create',
    payload: { chatId: 'nonexistent_chat', senderId: 'attackerUid' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'Master Gate get(/chats/$(chatId))'
  },
  {
    id: 'DD-07-Unverified-Email-Write',
    collection: '/chats/a_b/messages/m2',
    operation: 'create',
    payload: { email_verified: false },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser()'
  },
  {
    id: 'DD-08-ID-Poisoning',
    collection: '/chats/a_b/messages/' + 'x'.repeat(300),
    operation: 'create',
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'isValidId(messageId)'
  },
  {
    id: 'DD-09-Timestamp-Forgery',
    collection: '/chats/a_b/messages/m3',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == request.time'
  },
  {
    id: 'DD-10-Terminal-Call-Reopen',
    collection: '/calls/call1',
    operation: 'update',
    payload: { status: 'connected' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'existing().status in [ringing, connected]'
  },
  {
    id: 'DD-11-Caller-Answer-Impersonation',
    collection: '/calls/call1',
    operation: 'update',
    payload: { status: 'connected', answerSdp: 'fake-sdp' },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'request.auth.uid == existing().calleeId'
  },
  {
    id: 'DD-12-Ciphertext-Exhaustion',
    collection: '/chats/a_b/messages/m4',
    operation: 'create',
    payload: { ciphertext: 'A'.repeat(32768) },
    expectedStatus: 'PERMISSION_DENIED',
    enforcedBy: 'data.ciphertext.size() <= 16384'
  }
];
