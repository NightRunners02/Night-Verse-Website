/**
 * NightVerse Firestore Seed Utility (Idempotent & Guarded)
 *
 * Hanya dijalankan oleh Admin/Super Admin atau skrip lokal tepercaya.
 * Tidak menimpa dokumen yang sudah ada di Firestore.
 */
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { firestoreDb } from "./src/lib/firebase.js";
import { COLLECTIONS } from "./src/lib/firestore.js";

export async function seedSiteSettingsIfMissing(): Promise<boolean> {
  const ref = doc(firestoreDb, COLLECTIONS.SITE_SETTINGS, "global");
  const snap = await getDoc(ref);
  if (snap.exists()) return false;

  await setDoc(ref, {
    websiteName: "NightVerse",
    logoText: "NIGHTVERSE",
    faviconEmoji: "🌌",
    faviconUrl: "/favicon.svg",
    faviconUpdatedAt: 0,
    primaryColor: "purple-600",
    secondaryColor: "cyan-400",
    homepageBanner: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&q=80&w=1500",
    heroTitle: "Universal Hub for Modern Masters",
    heroSubtitle: "Welcome to the future of creative collaboration. Empowering neon creators, visual designers, and sound artists worldwide.",
    footerText: "© 2026 NightVerse Enterprise. All Rights Reserved.",
    seoDescription: "NightVerse - The premier creative portfolio platform.",
    seoKeywords: "cyberpunk, designer portfolio, neon artistry",
    ogImage: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&q=80&w=1200",
    maxImageSizeMB: 10,
    maxVideoSizeMB: 100,
    allowedFormats: ["jpg", "jpeg", "png", "gif", "mp4", "mov"],
    enableEmailVerification: true,
    enablePushNotifications: false,
    enableRealtimeStream: true,
    enableFloatingToasts: true,
    creatorMasterpiecesBlur: false,
    exploreItemsPerPage: 12,
    mediaApproval: {
      photo: true,
      video: false,
      blog: true,
    },
    updatedAt: serverTimestamp(),
  });
  return true;
}
