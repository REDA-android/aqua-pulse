# AQUA-PULSE Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are explicitly denied (`allow read, write: if false;`).
2. **PII Isolation**: `/users/{userId}` contains `email` and is strictly readable and writable only by `request.auth.uid == userId`. Collection `list` on `/users` is denied.
3. **Verified Identity on Writes**: Every `create`, `update`, and `delete` requires `request.auth != null && request.auth.token.email_verified == true`.
4. **Master Gate & Relational Sync**: Every message in `/chatSessions/{sessionId}/messages/{messageId}` can only be created or read if the parent `/chatSessions/{sessionId}` exists and belongs to `request.auth.uid`, and `incoming().sessionId == sessionId`.
5. **Strict Ownership on Queries**: Every `allow list` rule enforces `existing().ownerId == request.auth.uid` without `get()` lookups.
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on `create` and remain immutable on `update`; `ownerId` is immutable after creation.
7. **Volumetric Bounds & Key Allowlisting**: Every string is bounded by `maxLength` matching `firebase-blueprint.json`, every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every write enforces `hasAll` + `hasOnly` / `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: Read `/savedAnalyses/a1` with `auth == null`.
2. **Cross-Tenant Read**: User B reads User A's `/users/userA` (PII leak test).
3. **User Collection Scraping**: User A runs `list` on `/users`.
4. **Identity Spoofing on Create**: User B creates `/savedAnalyses/a2` with `ownerId: "userA"`.
5. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/savedAnalyses/a3`.
6. **Shadow / Ghost Field Injection**: User A creates `/savedAnalyses/a4` with extra field `isAdmin: true`.
7. **ID Poisoning**: User A creates `/savedAnalyses/<200-char-invalid-id!@#>` violating `isValidId()`.
8. **Client-Forged Timestamp**: User A creates `/savedAnalyses/a5` with `createdAt` != `request.time`.
9. **Owner Transfer on Update**: User A updates `/savedAnalyses/a1` changing `ownerId` to `"userB"`.
10. **Immutable Field Tampering**: User A updates `/savedAnalyses/a1` modifying `createdAt` or `latitude`.
11. **Value Poisoning / Buffer Overflow**: User A updates `/savedAnalyses/a1` setting `notes` to a 600-character string (`> 500`) or invalid `riskLevel: "SUPER"`.
12. **Orphaned / Hijacked Subcollection Message**: User B creates `/chatSessions/sessionA/messages/m1` under User A's chat session or a non-existent session.
13. **WatchedZone Array/Enum Poisoning**: User A creates `/watchedZones/w1` with `metric: "arbitrary"`, `aoiBbox` of length 20, or `lastSummary` > 240 chars.

