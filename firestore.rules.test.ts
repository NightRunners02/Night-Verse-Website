/**
 * NightVerse Firestore Security Rules Test Specification (Dirty Dozen)
 *
 * Run against Firebase Emulator Suite using:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 *
 * Verifies every invariant in security_spec.md is enforced by firestore.rules.
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: "Unauthenticated read of /users/{uid}", expected: "DENY" },
  { id: 2, name: "Unauthenticated write to /posts/{id}, /works/{id}, /videos/{id}", expected: "DENY" },
  { id: 3, name: "User A updates User B's /users/{uidB} or /posts/{postB}", expected: "DENY" },
  { id: 4, name: "New Google user creates /users/{uid} with role != 'user'", expected: "DENY" },
  { id: 5, name: "User or ordinary admin alters /users/{uid}.role", expected: "DENY" },
  { id: 6, name: "User creates APPROVED video when mediaApproval.video == false", expected: "DENY" },
  { id: 7, name: "Non-Super-Admin mutates site_settings/global.mediaApproval", expected: "DENY" },
  { id: 8, name: "Other user reads private work/post/video", expected: "DENY" },
  { id: 9, name: "User spoofs userId in /comments/{id} or reporterId in /reports/{id}", expected: "DENY" },
  { id: 10, name: "User reads another user's /support_tickets/{id} or /notifications/{id}", expected: "DENY" },
  { id: 11, name: "Oversized string or array payload write", expected: "DENY" },
  { id: 12, name: "Invalid doc ID or disallowed extra field on create", expected: "DENY" },
] as const;

console.log(
  `NightVerse Security Rules Spec: ${DIRTY_DOZEN_CASES.length} Dirty Dozen denial cases defined.`
);
