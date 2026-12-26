import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  onAuthStateChanged,
  getIdToken,
  User as FirebaseUser,
  Unsubscribe,
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import {
  auth,
  firestoreDb,
  handleFirestoreError,
  OperationType,
} from "./firebase.js";
import type { Role, User } from "../types.js";

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export type FirestoreRole = "user" | "admin" | "super_admin";

export const ALLOWED_FIRESTORE_ROLES: { value: FirestoreRole; label: string }[] = [
  { value: "user", label: "User" },
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super Admin" },
];

export interface AuthActionResult {
  ok: boolean;
  user?: User;
  firebaseUser?: FirebaseUser;
  error?: string;
  needsProviderEnable?: boolean;
}

export function roleToFirestoreValue(role?: Role | string | null): FirestoreRole {
  const normalized = String(role || "user").toLowerCase();
  if (normalized === "super_admin") return "super_admin";
  if (normalized === "admin") return "admin";
  return "user";
}

export function firestoreValueToRole(value?: string | null): Role {
  const normalized = String(value || "user").toLowerCase();
  if (normalized === "super_admin") return "SUPER_ADMIN";
  if (normalized === "admin") return "ADMIN";
  return "USER";
}

export function formatRoleLabel(role?: Role | string | null): string {
  const v = roleToFirestoreValue(role);
  if (v === "super_admin") return "Super Admin";
  if (v === "admin") return "Admin";
  return "User";
}

export function isRoleAdmin(role?: Role | string | null): boolean {
  const v = roleToFirestoreValue(role);
  return v === "admin" || v === "super_admin";
}

export function isRoleSuperAdmin(role?: Role | string | null): boolean {
  return roleToFirestoreValue(role) === "super_admin";
}

export function isRoleStaff(role?: Role | string | null): boolean {
  return isRoleAdmin(role);
}

function normalizeAuthError(err: any): { message: string; needsProviderEnable: boolean } {
  const code = err?.code || "";
  switch (code) {
    case "auth/popup-closed-by-user":
      return { message: "Login Google dibatalkan.", needsProviderEnable: false };
    case "auth/popup-blocked":
      return {
        message: "Popup login diblokir browser. Izinkan popup untuk situs ini.",
        needsProviderEnable: false,
      };
    case "auth/operation-not-allowed":
    case "auth/configuration-not-found":
      return {
        message:
          "Provider Email/Password belum diaktifkan di Firebase Console. Buka Authentication → Sign-in method → aktifkan Email/Password.",
        needsProviderEnable: true,
      };
    case "auth/email-already-in-use":
      return {
        message: "Email ini sudah terdaftar. Silakan langsung login.",
        needsProviderEnable: false,
      };
    case "auth/invalid-email":
      return {
        message: "Format alamat email tidak valid.",
        needsProviderEnable: false,
      };
    case "auth/weak-password":
      return {
        message: "Kata sandi minimal 6 karakter.",
        needsProviderEnable: false,
      };
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return {
        message: "Email atau kata sandi tidak sesuai.",
        needsProviderEnable: false,
      };
    case "auth/too-many-requests":
      return {
        message: "Terlalu banyak percobaan. Silakan tunggu beberapa saat lalu coba lagi.",
        needsProviderEnable: false,
      };
    default:
      return {
        message: err?.message || "Terjadi kesalahan autentikasi Firebase.",
        needsProviderEnable: false,
      };
  }
}

function sanitizeUsername(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return cleaned.slice(0, 32) || "night_creator";
}

function toIsoStringSafe(value: any, fallback: string): string {
  if (!value) return fallback;
  if (typeof value === "string") return value;
  if (typeof value?.toDate === "function") {
    try {
      return value.toDate().toISOString();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await getIdToken(auth.currentUser, forceRefresh);
  } catch {
    return null;
  }
}

/**
 * Updates a user's `role` field directly in Cloud Firestore (`users/{targetUid}`).
 * Strictly enforced by Firestore Security Rules: only `super_admin` may execute this update.
 */
export async function updateUserRoleInFirestore(
  targetUid: string,
  nextRole: FirestoreRole
): Promise<{ ok: boolean; role?: FirestoreRole; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: "Silakan login terlebih dahulu." };
  }
  if (!["user", "admin", "super_admin"].includes(nextRole)) {
    return { ok: false, error: "Role tidak valid. Pilih user, admin, atau super_admin." };
  }

  const userRef = doc(firestoreDb, "users", targetUid);
  try {
    await updateDoc(userRef, {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, role: nextRole };
  } catch (err: any) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
    const message =
      err?.code === "permission-denied"
        ? "Akses ditolak: hanya Super Admin yang dapat mengubah role pengguna di Firestore."
        : err?.message || "Gagal memperbarui role pengguna di Firestore.";
    return { ok: false, error: message };
  }
}

/**
 * Subscribes in real time to the authenticated user's Firestore document `users/{uid}`
 * so role or suspension changes made from Firebase Console or Super Admin dashboard apply instantly.
 */
export function subscribeToCurrentUserDoc(
  uid: string,
  onUpdate: (data: {
    role: Role;
    firestoreRole: FirestoreRole;
    isSuspended: boolean;
    accountStatus: "active" | "suspended";
    raw: Record<string, any>;
  }) => void
): Unsubscribe {
  const userRef = doc(firestoreDb, "users", uid);
  return onSnapshot(
    userRef,
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() || {};
      const firestoreRole = roleToFirestoreValue(d.role);
      const isSuspended = Boolean(
        d.isSuspended || String(d.accountStatus || "").toLowerCase() === "suspended"
      );
      onUpdate({
        role: firestoreValueToRole(firestoreRole),
        firestoreRole,
        isSuspended,
        accountStatus: isSuspended ? "suspended" : "active",
        raw: d,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }
  );
}

const inFlightProfileSyncs = new Map<
  string,
  Promise<{ user: User; isNewUser: boolean }>
>();

/**
 * Synchronizes Firebase Auth user into Firestore `users/{uid}` and `public_profiles/{uid}`.
 * - Deduplicated per UID and backed by a Firestore transaction to prevent concurrent
 *   onAuthStateChanged + signInWithGoogle() calls from racing on initial user creation.
 * - New users ALWAYS receive `role: "user"` and `accountStatus: "active"`.
 * - Existing users ALWAYS keep their stored Firestore `role`, `accountStatus`, `isSuspended`, & `createdAt`.
 * - Role is read EXCLUSIVELY from Firestore `users/{uid}.role` (never from Custom Claims or email).
 */
export async function syncFirebaseUserProfile(
  fbUser: FirebaseUser,
  overrides?: { fullName?: string; username?: string }
): Promise<{ user: User; isNewUser: boolean }> {
  const uid = fbUser.uid;
  const existingPromise = inFlightProfileSyncs.get(uid);
  if (existingPromise && !overrides?.fullName && !overrides?.username) {
    return existingPromise;
  }

  const syncPromise = performSyncFirebaseUserProfile(fbUser, overrides).finally(() => {
    if (inFlightProfileSyncs.get(uid) === syncPromise) {
      inFlightProfileSyncs.delete(uid);
    }
  });

  if (!overrides?.fullName && !overrides?.username) {
    inFlightProfileSyncs.set(uid, syncPromise);
  }
  return syncPromise;
}

async function performSyncFirebaseUserProfile(
  fbUser: FirebaseUser,
  overrides?: { fullName?: string; username?: string }
): Promise<{ user: User; isNewUser: boolean }> {
  const uid = fbUser.uid;
  const userRef = doc(firestoreDb, "users", uid);
  const publicRef = doc(firestoreDb, "public_profiles", uid);
  const settingsRef = doc(firestoreDb, "user_settings", uid);

  let existingData: Record<string, any> | null = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingData = snap.data();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  const isNewUser = !existingData;
  const nowIso = new Date().toISOString();
  const baseEmail = fbUser.email || existingData?.email || "";
  const emailPrefix = baseEmail.includes("@") ? baseEmail.split("@")[0] : "creator";
  const resolvedUsername =
    overrides?.username?.trim() ||
    existingData?.username ||
    sanitizeUsername(fbUser.displayName || emailPrefix);
  const resolvedFullName =
    overrides?.fullName?.trim() ||
    existingData?.displayName ||
    existingData?.profile?.fullName ||
    fbUser.displayName ||
    resolvedUsername;
  const resolvedAvatar =
    existingData?.photoURL ||
    existingData?.profile?.avatarUrl ||
    fbUser.photoURL ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(resolvedUsername)}`;

  const existingBadges: string[] = Array.isArray(existingData?.profile?.badges)
    ? existingData.profile.badges
    : ["User"];
  const activeBadge = existingData?.profile?.activeBadge || "User";

  // Read role strictly from Firestore `users/{uid}.role` (new users always start as "user")
  let finalFirestoreRole: FirestoreRole = isNewUser
    ? "user"
    : roleToFirestoreValue(existingData?.role);
  let isSuspended = Boolean(
    existingData?.isSuspended ||
      String(existingData?.accountStatus || "").toLowerCase() === "suspended"
  );

  const userProfileData = {
    ...(existingData?.profile || {}),
    fullName: resolvedFullName,
    bio: existingData?.profile?.bio || "NightVerse Creator",
    avatarUrl: resolvedAvatar,
    badges: existingBadges,
    activeBadge,
  };

  // Always sync authenticated profile documents (Google Sign-In or backend Custom Token — no email verification gate)
  const canSyncDoc = true;
  if (canSyncDoc) {
    try {
      await runTransaction(firestoreDb, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) {
          // New Google/Email/Username user ALWAYS gets role: "user"
          finalFirestoreRole = "user";
          isSuspended = false;
          tx.set(userRef, {
            uid,
            id: uid,
            displayName: resolvedFullName,
            email: baseEmail,
            hasEmail: Boolean(baseEmail),
            photoURL: resolvedAvatar,
            username: resolvedUsername,
            bio: userProfileData.bio,
            role: "user",
            accountStatus: "active",
            isSuspended: false,
            emailVerified: Boolean(fbUser.emailVerified),
            profile: userProfileData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          // Preserve existing Firestore role, accountStatus, isSuspended, & createdAt
          const currentDoc = snap.data() || {};
          finalFirestoreRole = roleToFirestoreValue(currentDoc.role);
          isSuspended = Boolean(
            currentDoc.isSuspended ||
              String(currentDoc.accountStatus || "").toLowerCase() === "suspended"
          );
          tx.update(userRef, {
            displayName: resolvedFullName,
            photoURL: resolvedAvatar,
            username: resolvedUsername,
            bio: userProfileData.bio,
            emailVerified: Boolean(fbUser.emailVerified),
            profile: userProfileData,
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(
        err,
        isNewUser ? OperationType.CREATE : OperationType.UPDATE,
        `users/${uid}`
      );
    }

    const publicProfilePayload: Record<string, any> = {
      uid,
      username: resolvedUsername,
      displayName: resolvedFullName,
      photoURL: resolvedAvatar,
      bannerUrl: userProfileData.bannerUrl || "",
      bio: userProfileData.bio || "",
      location: userProfileData.location || "",
      website: userProfileData.website || "",
      occupation: userProfileData.occupation || "",
      activeBadge,
      badges: existingBadges,
      interests: Array.isArray(userProfileData.interests)
        ? userProfileData.interests.slice(0, 25)
        : [],
      socialLinks: {
        instagram: userProfileData.instagram || "",
        twitter: userProfileData.twitter || "",
        linkedin: userProfileData.linkedin || "",
        tiktok: userProfileData.tiktok || "",
        facebook: userProfileData.facebook || "",
        youtube: userProfileData.youtube || "",
        discord: userProfileData.discord || "",
        github: userProfileData.github || "",
      },
      isSuspended,
      createdAt: toIsoStringSafe(existingData?.createdAt, nowIso),
      updatedAt: nowIso,
    };

    try {
      await setDoc(publicRef, publicProfilePayload, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `public_profiles/${uid}`);
    }

    try {
      await setDoc(
        settingsRef,
        {
          uid,
          themePref: userProfileData.themePref === "light" ? "light" : "dark",
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch {
      // Optional settings doc
    }
  }

  return {
    user: {
      id: uid,
      email: baseEmail,
      username: resolvedUsername,
      role: firestoreValueToRole(finalFirestoreRole),
      isSuspended,
      emailVerified: Boolean(fbUser.emailVerified),
      createdAt: toIsoStringSafe(existingData?.createdAt, nowIso),
      updatedAt: nowIso,
      profile: userProfileData,
    },
    isNewUser,
  };
}

export async function signInWithGoogle(): Promise<AuthActionResult> {
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    const { user: appUser } = await syncFirebaseUserProfile(credential.user);
    if (appUser.isSuspended) {
      await signOut(auth);
      return { ok: false, error: "Akun ini telah ditangguhkan oleh administrator." };
    }
    return { ok: true, user: appUser, firebaseUser: credential.user };
  } catch (err) {
    const normalized = normalizeAuthError(err);
    return {
      ok: false,
      error: normalized.message,
      needsProviderEnable: normalized.needsProviderEnable,
    };
  }
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthActionResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: "Masukkan email dan kata sandi Anda." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      error: "Masukkan alamat email yang terdaftar untuk login dengan password.",
    };
  }

  try {
    const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
    const { user: appUser } = await syncFirebaseUserProfile(credential.user);
    if (appUser.isSuspended) {
      await signOut(auth);
      return { ok: false, error: "Akun ini telah ditangguhkan oleh administrator." };
    }
    return { ok: true, user: appUser, firebaseUser: credential.user };
  } catch (err) {
    const normalized = normalizeAuthError(err);
    return {
      ok: false,
      error: normalized.message,
      needsProviderEnable: normalized.needsProviderEnable,
    };
  }
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  confirmPassword: string;
  fullName?: string;
  username: string;
}): Promise<AuthActionResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanUsername = sanitizeUsername(params.username);

  if (cleanUsername.length < 3) {
    return {
      ok: false,
      error: "Username minimal 3 karakter (hanya huruf, angka, dan underscore).",
    };
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: "Masukkan alamat email yang valid." };
  }
  if (params.password.length < 6) {
    return { ok: false, error: "Kata sandi minimal 6 karakter." };
  }
  if (params.password !== params.confirmPassword) {
    return { ok: false, error: "Konfirmasi password tidak cocok." };
  }

  // Check username uniqueness before creating Firebase Auth account
  try {
    const existingUsername = await getDoc(doc(firestoreDb, "usernames", cleanUsername));
    if (existingUsername.exists()) {
      return {
        ok: false,
        error: `Username @${cleanUsername} sudah digunakan oleh akun lain.`,
      };
    }
  } catch {
    // Proceed cleanly; reservation attempt below also enforces uniqueness via firestore.rules
  }

  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
    const displayName = (params.fullName || "").trim() || cleanUsername;
    await updateProfile(credential.user, { displayName });

    // Reserve non-PII username registry entry (uid + hasEmail + createdAt)
    try {
      await setDoc(doc(firestoreDb, "usernames", cleanUsername), {
        uid: credential.user.uid,
        hasEmail: true,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking if already reserved
    }

    const { user: appUser } = await syncFirebaseUserProfile(credential.user, {
      fullName: displayName,
      username: cleanUsername,
    });
    return { ok: true, user: appUser, firebaseUser: credential.user };
  } catch (err) {
    const normalized = normalizeAuthError(err);
    return {
      ok: false,
      error: normalized.message,
      needsProviderEnable: normalized.needsProviderEnable,
    };
  }
}

export async function resetPasswordByEmail(
  email: string
): Promise<{ ok: boolean; error?: string; needsProviderEnable?: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: "Masukkan alamat email yang valid." };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { ok: true };
  } catch (err) {
    const normalized = normalizeAuthError(err);
    return {
      ok: false,
      error: normalized.message,
      needsProviderEnable: normalized.needsProviderEnable,
    };
  }
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuthState(
  callback: (firebaseUser: FirebaseUser | null) => void
): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}
