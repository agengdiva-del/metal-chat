# MetalChat Firestore Security Specification

## 1. Data Invariants
1. **PII Isolation**: Raw `email` is stored exclusively in `/users/{userId}` and is readable/writable only by `request.auth.uid == userId`. `/profiles/{userId}`, `/handles/{handle}`, and `/emailIndex/{emailHash}` contain zero raw PII and forbid `list` queries.
2. **Identity Integrity**: Every created `UserPrivate`, `UserProfilePublic`, `HandleLookup`, `EmailHashLookup`, `EncryptedMessage`, `VoiceCall`, and `IceCandidate` must bind its `uid` / `senderId` / `callerId` strictly to `request.auth.uid`.
3. **Master Gate Sync**: Every message under `/chats/{chatId}/messages/{messageId}` must reference an existing `/chats/{chatId}` document whose `participantA` and `participantB` match the message and include `request.auth.uid`. Every ICE candidate under `/calls/{callId}/candidates/{candidateId}` must reference an existing `/calls/{callId}` document whose `callerId` and `calleeId` match.
4. **Terminal State Locking**: Once a `/calls/{callId}` document transitions to `ended`, `declined`, or `missed`, it becomes immutable. Once a message `status` reaches `read`, it becomes immutable.
5. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time`.
6. **Zero Blanket List**: Every `allow list` rule evaluates `resource.data` against `request.auth.uid` without calling `get()` or `exists()`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Ghost Field Shadow Write on `/users/{uid}`**: `{ ..., "isAdmin": true }` -> **REJECTED** (`hasOnly` check).
2. **PII Cross-Read on `/users/{otherUid}`**: `get(/users/victim)` by attacker -> **REJECTED** (`isOwner`).
3. **Directory Scraping via `list` on `/profiles`**: `list(/profiles)` by signed-in user -> **REJECTED** (`allow list: if false`).
4. **Handle Hijacking on `/handles/{existingHandle}`**: `update` by non-owner changing `uid` -> **REJECTED** (`existing().uid == request.auth.uid`).
5. **Message Identity Spoofing**: `create` message in `/chats/{chatId}/messages/{msgId}` with `senderId: "victimUid"` -> **REJECTED** (`incoming().senderId == request.auth.uid`).
6. **Orphan Message Write**: `create` message in non-existent `/chats/fake_chat/messages/m1` -> **REJECTED** (Master Gate `get()`).
7. **Unverified Email Bypass**: `create` message with `request.auth.token.email_verified == false` -> **REJECTED**.
8. **ID Poisoning**: `create` message with 1500-char `messageId` -> **REJECTED** (`isValidId`).
9. **Client Timestamp Forgery**: `create` message with `createdAt` in the past -> **REJECTED** (`incoming().createdAt == request.time`).
10. **Terminal Call Re-open**: `update` `/calls/{callId}` from `ended` back to `connected` -> **REJECTED** (Terminal state lock).
11. **Callee Impersonation**: Caller attempts to `update` `answerSdp` on `/calls/{callId}` -> **REJECTED** (Action gate requires `calleeId`).
12. **Payload Exhaustion**: `create` message with 50KB `ciphertext` string -> **REJECTED** (`ciphertext.size() <= 16384`).
