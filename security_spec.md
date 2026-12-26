# NightVerse Firestore Security Specification

## 1. Domain & Access Model
- **Firestore Role Management (Zero Custom Claims)**: Authorization roles (`user`, `admin`, `super_admin`) are stored and validated **exclusively** from the authenticated user's Cloud Firestore document `users/{request.auth.uid}.role`. Firebase Custom Claims are completely removed.
- **Automatic Standard Role on Login**: Every new Google Sign-In or Email/Password user is automatically created in `users/{uid}` with `role: "user"`, `accountStatus: "active"`, and `isSuspended: false`. Returning users keep their stored Firestore `role` and `createdAt`.
- **First Super Admin Bootstrap**: Never granted automatically to the first user who logs in. Set manually in **Firebase Console → Firestore → `users/{FIREBASE_AUTH_UID}` → `role: "super_admin"`**.
- **PII Isolation**: Private fields (`email`, `phoneNumber`) reside exclusively in `users/{uid}` readable only by `isOwner(uid)` or `isAdmin()`. Public creator directory uses `public_profiles/{uid}` with zero private PII.

## 2. Core Invariants
1. **Default Deny**: Catch-all `match /{document=**} { allow read, write: if false; }`.
2. **Self-Elevation Prevention**:
   - On `/users/{uid}` create: `role == 'user'`, `accountStatus == 'active'`, `isSuspended == false` are strictly enforced.
   - On `/users/{uid}` update:
     - `user` (owner) cannot change `uid`, `role`, `isSuspended`, `accountStatus`, or `createdAt`.
     - `admin` (non-super-admin) cannot change anyone's `role` (including self) or promote to `super_admin`.
     - Only `super_admin` may update `users/{uid}.role` (restricted to `'user'`, `'admin'`, `'super_admin'`).
3. **Real-Time Role Sync**: App subscribes to `users/{uid}` via `onSnapshot` so changes made from Firebase Console or Super Admin dropdown immediately update menus, routes, and permissions (demoted users are removed from admin views immediately).
4. **Approval Toggle Integrity**: Only `isSuperAdmin()` may mutate `site_settings/global.mediaApproval`. Regular users cannot self-approve content when the toggle is `false`.
5. **Visibility & Engagement Separation**: `visibility` (`public`/`private`) is separate from `engagement` (`open`/`muted`).
6. **Comment & Notification Isolation**: Verified owners only; notifications scoped to `recipientId`.
7. **Support Tickets Privacy**: Accessible only to ticket owner and `admin`/`super_admin`.

## 3. Dirty Dozen Attack Vectors (Must Be Denied)
1. Unauthenticated read of `/users/{uid}` or `/notifications/{id}` -> DENIED.
2. Unauthenticated write to `/posts/{id}`, `/works/{id}`, `/videos/{id}` -> DENIED.
3. User A updating User B's `/users/{uidB}` or `/posts/{postB}` -> DENIED.
4. New Google user creating `/users/{uid}` with `role: "admin"` or `"super_admin"` -> DENIED.
5. Ordinary `user` or `admin` modifying `/users/{uid}.role` (self-elevation or promoting others) -> DENIED.
6. User forcing `approvalStatus: "APPROVED"` on a video when `mediaApproval.video == false` -> DENIED.
7. Non-Super-Admin mutating `/site_settings/global` `mediaApproval` -> DENIED.
8. Any client writing to `/admins/{uid}` directly -> DENIED.
9. User spoofing `userId` on a `/comments/{id}` or `/reports/{id}` create -> DENIED.
10. User reading another user's `/support_tickets/{id}` or `/notifications/{id}` -> DENIED.
11. Unbounded oversized string (> limit) or oversized array (> max items) write -> DENIED.
12. Invalid `isValidId` path segments or non-staff reading `/activity_logs/{id}` -> DENIED.
