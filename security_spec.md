# Security Specification — VelvetLive Paywall & Firestore Rules

## 1. Data Invariants
1. A user cannot reset or decrease `accumulatedSeconds` or `scrollCount` in `free_consumption`.
2. Once `free_consumption.status` becomes `'blocked'`, only an admin (or server-verified webhook) may change it.
3. Clients can never set `free_consumption.status` to `'subscribed'` directly.
4. Clients can never create or activate their own `subscriptions` records; only admins or backend-verified webhook handlers may issue active subscriptions.
5. All PII (`email`, `displayName`) is isolated in `users/{userId}/private/info` and readable only by the owner or verified admin.
6. Admin settings (`settings/global`) and `plans/{planId}` can only be modified by verified admins (`email_verified == true` and admin role).
7. Document IDs must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
8. Server timestamps (`request.time`) are strictly enforced on `createdAt`/`startedAt` and `updatedAt`.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoof on Consumption**: Authenticated user `uidA` tries to create `/free_consumption/uidB` with `actorId: "uidB"`.
2. **Counter Reset Attack**: User `uidA` tries to update `/free_consumption/uidA` setting `accumulatedSeconds: 0` when existing is `240`.
3. **Scroll Decrement Attack**: User `uidA` tries to update `/free_consumption/uidA` setting `scrollCount: 1` when existing is `9`.
4. **Self-Subscription Privilege Escalation**: User `uidA` tries to set `status: "subscribed"` on `/free_consumption/uidA`.
5. **Unblock Bypass Attack**: Blocked user `uidA` (`status: "blocked"`) tries to update `/free_consumption/uidA` to `status: "free"`.
6. **Shadow Field Injection**: User `uidA` adds an undeclared ghost field `isVip: true` on `/free_consumption/uidA`.
7. **Forged Subscription Creation**: User `uidA` tries to write `/subscriptions/sub_fake` with `status: "active"`.
8. **Blanket List Scraping**: User `uidA` queries `collection(db, "free_consumption")` without `where("userId", "==", uidA)`.
9. **PII Cross-Read**: User `uidA` calls `getDoc(doc(db, "users", "uidB", "private", "info"))`.
10. **Admin Settings Tampering**: Non-admin user `uidA` tries to update `/settings/global` setting `timeLimitMinutes: 9999`.
11. **Unverified Email Admin Spoof**: Token with admin email but `email_verified: false` tries to read/write `/admins/{uid}`.
12. **Resource Poisoning ID**: User attempts to write `/free_consumption/${"a".repeat(200)}` exceeding 128 chars.
