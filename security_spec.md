# Firestore Security Specification

## 1. Data Invariants

1. **Identity Isolation (PII Guard)**: A user document at `/users/{userId}` may only be read, created, updated, or deleted by the authenticated, email-verified user whose `request.auth.uid == userId`. Blanket `list` on `/users` is forbidden.
2. **Master Gate Ownership**: Every subcollection document under `/users/{userId}/workspaces/{workspaceId}` and `/users/{userId}/activity/{activityId}` requires the parent `/users/{userId}` document to exist (`exists(/databases/$(database)/documents/users/$(userId))`) and binds `ownerId == request.auth.uid == userId`.
3. **Self-Assigned Role Prevention**: On user profile creation, `role` MUST equal `'operator'` and cannot be changed on update.
4. **Terminal State Locking**: Once a `WorkspaceProfile` reaches `status == 'archived'`, no further updates are permitted.
5. **Immutable & Server-Timestamp Integrity**: `uid`, `id`, `ownerId`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on update.
6. **Immutable Audit Logs**: `ActivityLog` documents are append-only (`create` and `delete` by owner; no client `update`).
7. **Volumetric Bounds & Regex Guards**: Every ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/integer field is strictly bounded (`name <= 80`, `notes <= 500`, `email <= 254`, `displayName <= 100`, `cpuCores` in `1..64`, `memoryGb` in `1..256`).

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Shadow / Ghost Field Injection**: `POST /users/{uid}` with extra field `isAdmin: true` -> MUST fail `keys().hasOnly(...)`.
2. **Privilege Escalation on Create**: `POST /users/{uid}` with `role: "admin"` -> MUST fail `role == 'operator'`.
3. **Unverified Email Bypass**: Authenticated user with `email_verified: false` writing `/users/{uid}` -> MUST fail `isVerifiedUser()`.
4. **Identity Spoofing**: User A creates `/users/userB/workspaces/ws1` with `ownerId: "userA"` -> MUST fail `isOwner(userId)` and `ownerId == userId`.
5. **Cross-Tenant PII Read**: User A reads `/users/userB` -> MUST fail `isOwner(userId)`.
6. **Blanket Collection Scrape**: User A lists `/users` -> MUST fail (no `list` allowed on `/users`).
7. **Orphaned Subcollection Write**: Create `/users/{uid}/workspaces/ws1` before `/users/{uid}` exists -> MUST fail Master Gate `exists(...)`.
8. **ID Poisoning (1.5KB Document ID)**: Create workspace with 1500-char ID or invalid characters (`../evil`) -> MUST fail `isValidId()`.
9. **Client Timestamp Forgery**: Create workspace with `createdAt` backdated to `2020-01-01` -> MUST fail `incoming().createdAt == request.time`.
10. **Immutable Field Mutation**: Update workspace `ownerId` or `createdAt` -> MUST fail `affectedKeys().hasOnly(...)` and immutability checks.
11. **Terminal State Bypass**: Update a workspace whose `existing().status == 'archived'` -> MUST fail terminal state gate.
12. **Type / Volumetric Poisoning**: Update workspace `notes` with a 2000-character string or `cpuCores: 9999` -> MUST fail `isValidWorkspaceProfile()`.
