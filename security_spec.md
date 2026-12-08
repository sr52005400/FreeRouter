# FreeRouter Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. User profile PII (`email`, `displayName`) is never readable by any user other than the owner (`isOwner(userId)`).
3. A `PlaygroundPreset` under `/users/{userId}/presets/{presetId}` cannot be created unless the parent `/users/{userId}` document exists (Master Gate).
4. Immutable identity and creation timestamp fields (`uid`, `userId`, `id`, `createdAt`) cannot be altered on updates.
5. `createdAt` and `updatedAt` are strictly validated against `request.time` (server timestamps).
6. All string fields enforce bounded `.size()` limits, and all path/entity IDs match `^[a-zA-Z0-9_\-]+$`.
7. No shadow/ghost fields are accepted (`data.keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update).

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/u1` -> `PERMISSION_DENIED`
2. Cross-user read of `/users/u2` while signed in as `u1` -> `PERMISSION_DENIED`
3. Unverified email user (`email_verified: false`) attempting create on `/users/u1` -> `PERMISSION_DENIED`
4. Identity spoofing: `u1` creating `/users/u1` with `uid: "u2"` -> `PERMISSION_DENIED`
5. Shadow field injection: `u1` creating `/users/u1` with extra `isAdmin: true` -> `PERMISSION_DENIED`
6. Forged timestamp: `u1` creating `/users/u1` with client-supplied `createdAt` != `request.time` -> `PERMISSION_DENIED`
7. Oversized string DoS: `u1` creating `/users/u1` with 2000-char `displayName` -> `PERMISSION_DENIED`
8. Invalid path ID poisoning: `u1` creating `/users/u1/presets/bad$id` -> `PERMISSION_DENIED`
9. Orphaned subcollection write: `u1` creating `/users/u1/presets/p1` when `/users/u1` does not exist -> `PERMISSION_DENIED`
10. Immutable field tampering: `u1` updating `/users/u1/presets/p1` to change `userId` or `createdAt` -> `PERMISSION_DENIED`
11. Value poisoning on update: `u1` updating `/users/u1/presets/p1` `temperature` to `99` or `model` to a non-string -> `PERMISSION_DENIED`
12. Unauthorized collection list scraping on `/users` -> `PERMISSION_DENIED`
