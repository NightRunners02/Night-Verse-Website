import React, { createContext, useContext, useState, useEffect } from "react";
import { 
  User, Blog, Photo, Video, Tag, Notification, Comment, SystemSettings, ToastAlert, Role, ContentStatus, SourceType 
} from "../types.js";
import { db, initDB, refreshDB, applyRealtimeCollectionUpdate } from "../lib/db.js";
import { isFirebaseConfigured, testConnection, auth, isFirestoreQuotaExceeded } from "../lib/firebase.js";
import {
  subscribeToAuthState,
  syncFirebaseUserProfile,
  subscribeToCurrentUserDoc,
  signOutFirebase,
  signInWithGoogle,
  getCurrentIdToken,
  isRoleAdmin,
  isRoleSuperAdmin,
} from "../lib/firebaseAuth.js";
import {
  STORAGE_KEYS,
  subscribeToFirestoreRealtime,
  setFirestoreRoleHint,
} from "../lib/firestoreService.js";
import { updateBrowserFavicon, validateFaviconFile, DEFAULT_FAVICON_URL } from "../lib/favicon.js";
import { validateLogoFile, validateLogoUrl, prepareLogoUploadDataUrl, MAX_INLINE_LOGO_DATA_URI_CHARS } from "../lib/logo.js";
import {
  DEFAULT_MAX_PHOTO_SIZE_MB,
  DEFAULT_MAX_VIDEO_SIZE_MB,
  ADMIN_MAX_CONFIGURABLE_PHOTO_MB,
  ADMIN_MAX_CONFIGURABLE_VIDEO_MB,
  formatUploadLimitMB,
} from "../lib/firestoreMedia.js";

// Initialize local database handled inside AppStateProvider
// initDB(); 

interface AppContextType {
  theme: "dark" | "light";
  toggleTheme: () => void;
  user: User | null;
  token: string | null;
  login: (userData: any, sessionToken: string) => void;
  googleLogin: () => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void> | void;
  authReady: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  updateLocalProfile: (updatedProfile: any, updatedUsername?: string) => void;
  setActiveBadge: (badgeId: string | null) => Promise<void>;
  activePath: string; 
  activeTab: string; 
  targetUserId: string | null;
  navigateTo: (path: string, tab?: string) => void;
  editUserContent?: (item: any) => void;
  viewProfile: (userId: string) => void;
  dbLoaded: boolean;
  
  // Real-time notifications and alerts
  notifications: Notification[];
  unreadNotificationsCount: number;
  toastAlerts: ToastAlert[];
  triggerToast: (title: string, message: string, type?: "success" | "error" | "info") => void;
  dismissToast: (id: string) => void;
  refreshNotifications: () => Promise<void>;
  markNotificationsAsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  createNotification: (notification: Omit<Notification, "id" | "createdAt" | "isRead">) => void;
  
  // Content Lightbox
  focusedContent: { type: "blog" | "photo" | "video"; item: any } | null;
  setFocusedContent: (content: { type: "blog" | "photo" | "video"; item: any } | null) => void;

  // Search Results State
  globalSearchQuery: string;
  setGlobalSearchQuery: (q: string) => void;
  searchResults: { users: any[]; blogs: any[]; photos: any[]; videos: any[]; tags: any[] };
  triggerSearch: (q: string) => Promise<void>;

  // Follow Synchronization
  followActionCount: number;
  toggleFollow: (followingId: string) => Promise<boolean>;

  // Global DB Sync Trigger (Real-time updates)
  dbActionCount: number;
  triggerDBSync: () => void;
  takeModerationAction: (notificationId: string, targetId: string, targetType: "blog" | "photo" | "video", approved: boolean, reason?: string, isRevision?: boolean) => Promise<boolean>;

  // Real-time custom settings
  systemSettings: SystemSettings;
  saveSystemSettings: (settings: Partial<SystemSettings>) => Promise<boolean>;
  uploadFavicon: (file: File) => Promise<{ success: boolean; error?: string }>;
  resetFavicon: () => Promise<boolean>;
  uploadLogo: (file: File) => Promise<{ success: boolean; logoUrl?: string; error?: string }>;
  resetLogo: () => Promise<boolean>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dbLoaded, setDbLoaded] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [firestoreRole, setFirestoreRole] = useState<Role>("USER");
  const [activePath, setActivePath] = useState<string>("landing");
  const [activeTab, setActiveTab] = useState<string>("explore");
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [toastAlerts, setToastAlerts] = useState<ToastAlert[]>([]);
  const [focusedContent, setFocusedContent] = useState<{ type: "blog" | "photo" | "video"; item: any } | null>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [followActionCount, setFollowActionCount] = useState(0);
  const [dbActionCount, setDbActionCount] = useState(0);
  const [searchResults, setSearchResults] = useState<{ users: any[]; blogs: any[]; photos: any[]; videos: any[]; tags: any[] }>({
    users: [], blogs: [], photos: [], videos: [], tags: []
  });

  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
    websiteName: "NightVerse",
    logoText: "NIGHTVERSE",
    faviconEmoji: "🌌",
    primaryColor: "purple-600",
    secondaryColor: "cyan-400",
    homepageBanner: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&q=80&w=1500",
    heroTitle: "Universal Hub for Modern Masters",
    heroSubtitle: "Welcome to the future of creative collaboration. Empowering neon creators, visual designers, and sound artists worldwide.",
    footerText: "© 2026 NightVerse Enterprise. All Rights Reserved. Empowered by Google AI Studio.",
    seoDescription: "NightVerse - The premier creative portfolio platform for dark mode enthusiasts, cyberpunk artists, and innovative modern developers.",
    seoKeywords: "cyberpunk, designer portfolio, neon artistry, soundscapes, dark design",
    ogImage: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&q=80&w=1200",
    maxImageSizeMB: DEFAULT_MAX_PHOTO_SIZE_MB,
    maxVideoSizeMB: DEFAULT_MAX_VIDEO_SIZE_MB,
    allowedFormats: ["jpg", "jpeg", "png", "webp", "gif", "mp4", "webm", "mov", "m4v"],
    smtpHost: "smtp.nightverse.com",
    smtpPort: 587,
    enableEmailVerification: true,
    enablePushNotifications: false,
    enableRealtimeStream: true,
    enableFloatingToasts: true,
    mediaApproval: {
      photo: true,
      video: false,
      blog: true,
    },
  });

  // Firebase Auth & Firestore Database Initialization Logic
  useEffect(() => {
    let active = true;
    let unsubscribeRealtime: (() => void) | null = null;
    let unsubscribeUserDoc: (() => void) | null = null;
    let lastFocusRefreshAt = Date.now();
    const FOCUS_REFRESH_COOLDOWN_MS = 10 * 60 * 1000;

    const attachRealtime = (uid: string | null, role: Role | null) => {
      if (unsubscribeRealtime) {
        unsubscribeRealtime();
        unsubscribeRealtime = null;
      }
      if (isFirestoreQuotaExceeded()) return;
      unsubscribeRealtime = subscribeToFirestoreRealtime(
        (key, data) => {
          if (!active || data === undefined) return;
          applyRealtimeCollectionUpdate(key, data, { uid, role });
        },
        { uid, role }
      );
    };

    const detachUserDoc = () => {
      if (unsubscribeUserDoc) {
        unsubscribeUserDoc();
        unsubscribeUserDoc = null;
      }
    };

    const syncFaviconMetadata = async () => {
      try {
        const initialSettings = db.settings.get();
        if (initialSettings) {
          setSystemSettings(initialSettings);
          if (initialSettings.faviconUrl) {
            updateBrowserFavicon(initialSettings.faviconUrl, initialSettings.faviconUpdatedAt);
          }
        }
        const favRes = await fetch("/api/settings/favicon");
        if (favRes.ok) {
          const favData = await favRes.json();
          if (
            favData.isCustom &&
            initialSettings &&
            favData.updatedAt > (initialSettings.faviconUpdatedAt || 0)
          ) {
            db.settings.save({
              faviconUrl: favData.faviconUrl,
              faviconUpdatedAt: favData.updatedAt,
            });
            const updated = db.settings.get();
            if (updated) {
              setSystemSettings(updated);
              updateBrowserFavicon(updated.faviconUrl, updated.faviconUpdatedAt);
            }
            db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]).catch(() => undefined);
          }
        }
      } catch {
        // Non-blocking if backend favicon route unreachable
      }
    };

    testConnection().catch(() => undefined);

    const unsubscribeAuth = subscribeToAuthState(async (fbUser) => {
      detachUserDoc();
      try {
        if (fbUser) {
          const { user: syncedUser } = await syncFirebaseUserProfile(fbUser);
          if (!active) return;

          if (syncedUser.isSuspended) {
            await signOutFirebase();
            setUser(null);
            setToken(null);
            setFirestoreRole("USER");
            setFirestoreRoleHint("USER");
            await initDB({ uid: null, role: "USER" });
            attachRealtime(null, "USER");
          } else {
            let currentRole: Role = syncedUser.role;
            setFirestoreRole(currentRole);
            setFirestoreRoleHint(currentRole);
            await initDB({ uid: syncedUser.id, role: currentRole });
            if (!active) return;
            const latest = db.users.getById(syncedUser.id) || syncedUser;
            setUser({ ...latest, role: currentRole });
            setToken(syncedUser.id);
            attachRealtime(syncedUser.id, currentRole);

            // Real-time role & suspension listener directly from Firestore users/{uid}
            unsubscribeUserDoc = subscribeToCurrentUserDoc(syncedUser.id, async (docState) => {
              if (!active) return;
              if (docState.isSuspended) {
                await signOutFirebase();
                setUser(null);
                setToken(null);
                setFirestoreRole("USER");
                setFirestoreRoleHint("USER");
                setActivePath("landing");
                setActiveTab("explore");
                triggerToast(
                  "Akun Ditangguhkan",
                  "Sesi Anda diakhiri karena akun sedang dinonaktifkan oleh administrator.",
                  "error"
                );
                return;
              }

              if (docState.role !== currentRole) {
                const prevRole = currentRole;
                currentRole = docState.role;
                setFirestoreRole(currentRole);
                setFirestoreRoleHint(currentRole);
                setUser((prev) => (prev ? { ...prev, role: currentRole } : prev));
                attachRealtime(syncedUser.id, currentRole);
                refreshDB({ uid: syncedUser.id, role: currentRole }).catch(() => undefined);

                if (!isRoleAdmin(currentRole)) {
                  setActiveTab((prevTab) => (prevTab.startsWith("admin-") ? "explore" : prevTab));
                } else if (prevRole === "ADMIN" && currentRole === "ADMIN") {
                  // no-op
                } else if (!isRoleSuperAdmin(currentRole)) {
                  setActiveTab((prevTab) => (prevTab === "admin-super" ? "admin-dashboard" : prevTab));
                }

                triggerToast(
                  "Hak Akses Diperbarui",
                  `Role akun Anda sekarang: ${docState.firestoreRole}.`,
                  "info"
                );
              }
            });

            setActivePath((prev) =>
              prev === "landing" || prev === "auth" || prev === "admin-login"
                ? "dashboard"
                : prev
            );
          }
        } else {
          setFirestoreRoleHint("USER");
          setFirestoreRole("USER");
          setUser(null);
          setToken(null);
          setActivePath((prev) => (prev === "dashboard" ? "landing" : prev));
          await initDB({ uid: null, role: "USER" });
          if (!active) return;
          attachRealtime(null, "USER");
        }

        await syncFaviconMetadata();
      } catch (err) {
        console.error("NightVerse Firebase Init Error:", err);
      } finally {
        if (active) {
          setAuthReady(true);
          setDbLoaded(true);
        }
      }
    });

    const handleCustomDbUpdate = () => {
      setDbActionCount((prev) => prev + 1);
      setSystemSettings(db.settings.get());
      setUser((prevUser) => {
        if (!prevUser) return prevUser;
        const latestUser = db.users.getById(prevUser.id);
        if (!latestUser) return prevUser;
        // Preserve Firestore-synced live role on runtime user object
        const merged = { ...latestUser, role: prevUser.role };
        if (JSON.stringify(prevUser) === JSON.stringify(merged)) return prevUser;
        return merged;
      });
    };

    const handleWindowFocus = () => {
      if (isFirestoreQuotaExceeded()) return;
      const now = Date.now();
      if (now - lastFocusRefreshAt < FOCUS_REFRESH_COOLDOWN_MS) return;
      lastFocusRefreshAt = now;
      refreshDB().catch(() => undefined);
    };

    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("nightverse_tags_updated", handleCustomDbUpdate);
    window.addEventListener("nightverse_db_updated", handleCustomDbUpdate);

    return () => {
      active = false;
      if (unsubscribeRealtime) unsubscribeRealtime();
      detachUserDoc();
      unsubscribeAuth();
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("nightverse_tags_updated", handleCustomDbUpdate);
      window.removeEventListener("nightverse_db_updated", handleCustomDbUpdate);
    };
  }, []);

  // Update browser favicon whenever systemSettings favicon changes
  useEffect(() => {
    if (systemSettings?.faviconUrl) {
      updateBrowserFavicon(systemSettings.faviconUrl, systemSettings.faviconUpdatedAt);
    }
  }, [systemSettings?.faviconUrl, systemSettings?.faviconUpdatedAt]);

  // Toggle CSS Theme Class (persisted in Firestore user profile, no localStorage/sessionStorage)
  const toggleTheme = () => {
    const newTheme = theme === "dark" ? "light" : "dark";
    setTheme(newTheme);
    const html = document.documentElement;
    if (newTheme === "light") {
      html.classList.remove("dark");
    } else {
      html.classList.add("dark");
    }
    if (user) {
      db.users.update(user.id, { profile: { ...user.profile, themePref: newTheme } });
      db.syncNow([STORAGE_KEYS.USERS]).catch(() => undefined);
    }
  };

  // Sync System Settings from local db
  useEffect(() => {
    if (dbLoaded) {
      setSystemSettings(db.settings.get());
    }
  }, [dbLoaded]);

  const createNotification = (notification: Omit<Notification, "id" | "createdAt" | "isRead">) => {
    // Check user preferences before adding
    const targetUser = db.users.getById(notification.userId);
    if (targetUser?.profile?.notificationPreferences) {
      const prefs = targetUser.profile.notificationPreferences;
      const category = notification.category?.toLowerCase() as keyof typeof prefs;
      if (category && prefs[category] === false) return;
    }

    db.notifications.add(notification);
    refreshNotifications();
  };

  const markAsRead = async (id: string) => {
    db.notifications.markAsRead(id);
    refreshNotifications();
  };

  const groupNotifications = (raw: Notification[]): Notification[] => {
    const unread = raw.filter(n => !n.isRead);
    const read = raw.filter(n => n.isRead);

    const grouped: { [key: string]: Notification } = {};
    const finalUnread: Notification[] = [];

    unread.forEach(n => {
      if (n.type === 'LIKE' || n.type === 'FOLLOW' || n.type === 'COMMENT') {
        const groupKey = `${n.type}-${n.link || n.userId}`;
        if (grouped[groupKey]) {
          grouped[groupKey].groupCount = (grouped[groupKey].groupCount || 1) + 1;
          // Update title/message for group
          if (n.type === 'LIKE') {
            grouped[groupKey].title = "New Likes";
            grouped[groupKey].message = `${grouped[groupKey].groupCount} users liked your content.`;
          } else if (n.type === 'FOLLOW') {
            grouped[groupKey].title = "New Followers";
            grouped[groupKey].message = `${grouped[groupKey].groupCount} users started following you.`;
          }
        } else {
          grouped[groupKey] = { ...n, groupCount: 1 };
          finalUnread.push(grouped[groupKey]);
        }
      } else {
        finalUnread.push({ ...n });
      }
    });

    return [...finalUnread, ...read].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  };

  // Sync User Notifications (Polling local db)
  useEffect(() => {
    if (!token || !user) {
      setNotifications([]);
      return;
    }

    const fetchNotifications = () => {
      const rawNotes = db.notifications.getByUserId(user.id, user.role);
      setNotifications(groupNotifications(rawNotes));
    };

    fetchNotifications();
    const interval = setInterval(fetchNotifications, 5000);
    return () => clearInterval(interval);
  }, [token, user, dbActionCount]);

  useEffect(() => {
    // Restore theme from Firestore user profile
    const profileTheme = user?.profile?.themePref as "dark" | "light" | undefined;
    if (profileTheme === "dark" || profileTheme === "light") {
      setTheme(profileTheme);
      const html = document.documentElement;
      if (profileTheme === "light") {
        html.classList.remove("dark");
      } else {
        html.classList.add("dark");
      }
    }
  }, [user?.profile?.themePref]);

  const triggerToast = (title: string, message: string, type: "success" | "error" | "info" = "info") => {
    const latestSettings = db.settings.get();
    if (systemSettings?.enableFloatingToasts === false || latestSettings?.enableFloatingToasts === false) {
      return;
    }
    const id = Date.now().toString();
    // Only one notification at a time: replace previous ones
    setToastAlerts([{ id, title, message, type }]);
    setTimeout(() => {
      dismissToast(id);
    }, 4000);
  };

  const dismissToast = (id: string) => {
    setToastAlerts((prev) => prev.filter((t) => t.id !== id));
  };

  const isSuperAdmin = isRoleSuperAdmin(firestoreRole);
  const isAdmin = isRoleAdmin(firestoreRole);

  const login = (userData: any, sessionToken: string) => {
    const resolvedRole: Role =
      userData?.role === "SUPER_ADMIN" || userData?.role === "ADMIN" ? userData.role : "USER";
    setFirestoreRole(resolvedRole);
    setFirestoreRoleHint(resolvedRole);
    setToken(sessionToken);
    setUser({ ...userData, role: resolvedRole });
    refreshDB({ uid: sessionToken, role: resolvedRole }).catch(() => undefined);
    triggerToast("Authentication Succeeded", `Welcome back, ${userData.username}!`, "success");
    setActivePath("dashboard");
    if (!isRoleAdmin(resolvedRole)) {
      setActiveTab("explore");
    }
  };

  const googleLogin = async (): Promise<{ ok: boolean; error?: string }> => {
    const res = await signInWithGoogle();
    if (res.ok && res.user) {
      login(res.user, res.user.id);
      return { ok: true };
    }
    triggerToast("Login Google Gagal", res.error || "Tidak dapat masuk menggunakan Google.", "error");
    return { ok: false, error: res.error };
  };

  const logout = async () => {
    try {
      await signOutFirebase();
    } catch (err) {
      console.warn("Firebase sign-out warning:", err);
    }
    setFirestoreRoleHint("USER");
    setFirestoreRole("USER");
    setToken(null);
    setUser(null);
    setNotifications([]);
    setActivePath("landing");
    setActiveTab("explore");
    triggerToast("Logged Out Successfully", "Your Firebase session was securely cleared.", "info");
  };

  const updateLocalProfile = (updatedProfile: any, updatedUsername?: string) => {
    setUser(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(updatedUsername ? { username: updatedUsername } : {}),
        profile: updatedProfile,
      };
    });
  };

  const setActiveBadge = async (badgeId: string | null) => {
    if (!user) return;
    try {
      const updatedProfile = {
        ...(user.profile || {}),
        activeBadge: badgeId || undefined
      };

      db.users.update(user.id, { profile: updatedProfile });
      updateLocalProfile(updatedProfile);
      const syncRes = await db.syncNow([STORAGE_KEYS.USERS]);
      if (!syncRes.ok) {
        triggerToast("Gagal Menyimpan Badge", syncRes.error || "Perubahan badge gagal disinkronkan ke database.", "error");
        return;
      }
      triggerDBSync();
      triggerToast("Badge Diperbarui ✨", badgeId ? `Badge "${badgeId}" sekarang aktif di profil Anda.` : "Badge aktif dilepas.", "success");
    } catch (error: any) {
      console.error("Set active badge error:", error);
      triggerToast("Update Failed", error?.message || "Could not save your badge preference.", "error");
    }
  };

  const navigateTo = (path: string, tab: string = "explore") => {
    if (path === "dashboard" && tab.startsWith("admin-") && !isAdmin) {
      triggerToast(
        "Akses Admin Ditolak",
        "Halaman ini hanya dapat diakses oleh akun dengan role admin atau super_admin di Firestore.",
        "error"
      );
      setActivePath("dashboard");
      setActiveTab("explore");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setActivePath(path);
    if (tab) {
      setActiveTab(tab);
    }
    // Clear target user if not explicitly navigating to profile-overview
    if (tab !== "profile-overview") {
      setTargetUserId(null);
    }
    // Autoscroll to top
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const viewProfile = (userId: string) => {
    if (user && userId === user.id) {
      navigateTo("dashboard", "profile-settings");
      return;
    }
    setTargetUserId(userId);
    navigateTo("dashboard", "profile-overview");
  };

  const editUserContent = (item: any) => {
    if (!user) return;
    if (item.userId !== user.id && !isAdmin) {
      triggerToast("Akses Ditolak", "Anda hanya dapat mengedit karya milik Anda sendiri.", "error");
      return;
    }
    // Navigate to Creator Dashboard and dispatch custom event for pre-filling edit form
    navigateTo("dashboard", "creator");
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent("nightverse_edit_content", { detail: item }));
    }, 150);
  };

  const refreshNotifications = async () => {
     if (!user) return;
     const notes = db.notifications.getByUserId(user.id, user.role);
     setNotifications(groupNotifications(notes));
  };

  const markNotificationsAsRead = async () => {
    if (!user) return;
    try {
      db.notifications.markAllRead(user.id, user.role);
      await refreshNotifications();
      triggerDBSync();
      triggerToast("Notifications Updated", "All records have been marked as read.", "success");
    } catch (error) {
      console.error("Mark all as read error:", error);
      triggerToast("Update Failed", "Could not synchronize read states with the database.", "error");
    }
  };

  const clearNotifications = async () => {
    if (!user) return;
    try {
      db.notifications.clearAll(user.id, user.role);
      await refreshNotifications();
      triggerDBSync();
      triggerToast("Notifications Cleared", "All notifications have been cleared successfully.", "success");
    } catch (error) {
      console.error("Clear all notifications error:", error);
      triggerToast("Action Failed", "Could not remove notifications from the database.", "error");
    }
  };

  const triggerDBSync = () => setDbActionCount(prev => prev + 1);

  const takeModerationAction = async (notificationId: string, targetId: string, targetType: "blog" | "photo" | "video", approved: boolean, reason?: string, isRevision?: boolean) => {
    if (!user || !isAdmin) return false;
    
    // Check if notification still exists and not taken
    const allNotes = db.notifications.getAll();
    const note = allNotes.find(n => n.id === notificationId);
    if (!note || note.actionTaken) {
      if (note?.actionTaken) {
        triggerToast("Action Already Taken", `This request was already processed by @${note.actionBy || "another admin"}.`, "info");
      }
      return false;
    }

    const status = isRevision ? "REVISION" : (approved ? "APPROVED" : "REJECTED");
    if (targetType === "blog") db.blogs.update(targetId, { status, rejectReason: reason });
    else if (targetType === "photo") db.photos.update(targetId, { status, rejectReason: reason });
    else if (targetType === "video") db.videos.update(targetId, { status, rejectReason: reason });

    // Mark notification as taken with decision info
    db.notifications.markAsTaken(notificationId, user.username, status);
    
    // Log the action
    db.logs.add("MODERATION", `${user.username} (via Notifications) reviewed ${targetType} ${targetId} as ${status}.`, user.username);

    triggerToast(
      isRevision ? "Revision Requested" : (approved ? "Content Approved" : "Content Rejected"), 
      `Decision synchronized successfully.`, 
      approved ? "success" : "info"
    );

    refreshNotifications();
    triggerDBSync();
    return true;
  };

  const toggleFollow = async (followingId: string) => {
    if (!user || user.id === followingId) return false;
    const isNewFollow = db.follows.toggle(user.id, followingId);
    setFollowActionCount(prev => prev + 1);
    
    if (isNewFollow) {
      createNotification({
        userId: followingId,
        triggeredById: user.id,
        triggeredByAvatar: user.profile?.avatarUrl,
        title: "New Follower",
        message: `${user.username} started following you.`,
        category: "SOCIAL",
        type: "FOLLOW",
        link: `PROFILE:${user.id}`
      });
    }
    return isNewFollow;
  };

  const triggerSearch = async (q: string) => {
    setGlobalSearchQuery(q);
    if (!q.trim()) {
      setSearchResults({ users: [], blogs: [], photos: [], videos: [], tags: [] });
      return;
    }
    
    const results = {
      users: db.users.getAll().filter(u => 
        u.username.toLowerCase().includes(q.toLowerCase()) || 
        u.profile?.fullName?.toLowerCase().includes(q.toLowerCase())
      ),
      blogs: db.blogs.getAll().filter(b => b.title?.toLowerCase()?.includes(q.toLowerCase()) || b.description?.toLowerCase()?.includes(q.toLowerCase())),
      photos: db.photos.getAll().filter(p => p.title?.toLowerCase()?.includes(q.toLowerCase())),
      videos: db.videos.getAll().filter(v => v.title?.toLowerCase()?.includes(q.toLowerCase())),
      tags: db.tags.getAll().filter(t => t.name?.toLowerCase()?.includes(q.toLowerCase()))
    };
    setSearchResults(results);
  };

  const getAuthHeaders = async (): Promise<Record<string, string>> => {
    const idToken = await getCurrentIdToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  };

  const saveSystemSettings = async (settings: Partial<SystemSettings>) => {
    if (!user || !isAdmin) {
      triggerToast("Akses Ditolak", "Hanya Admin atau Super Admin yang dapat mengubah pengaturan.", "error");
      return false;
    }

    // Security check: Only Super Admin can modify Media Approval settings
    const currentSettingsSnapshot = db.settings.get();
    const approvalChanged = Boolean(
      settings.mediaApproval && (
        (settings.mediaApproval.photo ?? currentSettingsSnapshot.mediaApproval.photo) !== currentSettingsSnapshot.mediaApproval.photo ||
        (settings.mediaApproval.video ?? currentSettingsSnapshot.mediaApproval.video) !== currentSettingsSnapshot.mediaApproval.video ||
        (settings.mediaApproval.blog ?? currentSettingsSnapshot.mediaApproval.blog) !== currentSettingsSnapshot.mediaApproval.blog
      )
    );
    if (approvalChanged && !isSuperAdmin) {
      triggerToast("Access Denied 🔒", "Only Super Admin can modify Media Approval settings.", "error");
      return false;
    }

    const sanitizedSettings: Partial<SystemSettings> = { ...settings };
    if (!isSuperAdmin) {
      delete sanitizedSettings.mediaApproval;
    }
    const uploadLimitsChanged =
      (sanitizedSettings.maxImageSizeMB !== undefined &&
        Math.round(Number(sanitizedSettings.maxImageSizeMB)) !== currentSettingsSnapshot.maxImageSizeMB) ||
      (sanitizedSettings.maxVideoSizeMB !== undefined &&
        Math.round(Number(sanitizedSettings.maxVideoSizeMB)) !== currentSettingsSnapshot.maxVideoSizeMB);
    const prevPhotoLimit = currentSettingsSnapshot.maxImageSizeMB;
    const prevVideoLimit = currentSettingsSnapshot.maxVideoSizeMB;

    if (sanitizedSettings.maxImageSizeMB !== undefined) {
      const n = Number(sanitizedSettings.maxImageSizeMB);
      if (!Number.isFinite(n) || n < 1 || n > ADMIN_MAX_CONFIGURABLE_PHOTO_MB) {
        triggerToast(
          "Batas Gambar Tidak Valid",
          `Batas upload foto harus antara 1 MB sampai ${formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_PHOTO_MB)}.`,
          "error"
        );
        return false;
      }
      sanitizedSettings.maxImageSizeMB = Math.round(n);
    }
    if (sanitizedSettings.maxVideoSizeMB !== undefined) {
      const n = Number(sanitizedSettings.maxVideoSizeMB);
      if (!Number.isFinite(n) || n < 1 || n > ADMIN_MAX_CONFIGURABLE_VIDEO_MB) {
        triggerToast(
          "Batas Video Tidak Valid",
          `Batas upload video harus antara 1 MB sampai ${formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_VIDEO_MB)}.`,
          "error"
        );
        return false;
      }
      sanitizedSettings.maxVideoSizeMB = Math.round(n);
    }
    if (uploadLimitsChanged) {
      sanitizedSettings.uploadConfigUpdatedAt = new Date().toISOString();
      sanitizedSettings.uploadConfigUpdatedBy = user.username || user.email || user.id;
    }
    if (Array.isArray(sanitizedSettings.allowedFormats)) {
      const cleaned = Array.from(
        new Set(
          sanitizedSettings.allowedFormats
            .map((f) => String(f || "").trim().toLowerCase().replace(/^\./, ""))
            .filter((f) => /^[a-z0-9]{2,8}$/.test(f))
        )
      ).slice(0, 30);
      if (cleaned.length === 0) {
        triggerToast("Format Tidak Valid", "Minimal harus ada 1 format file yang diizinkan.", "error");
        return false;
      }
      sanitizedSettings.allowedFormats = cleaned;
    }
    if (Object.prototype.hasOwnProperty.call(settings, "logoUrl")) {
      const logoCheck = validateLogoUrl(settings.logoUrl);
      if (!logoCheck.isValid) {
        triggerToast("URL Logo Tidak Valid", logoCheck.error || "URL logo tidak didukung.", "error");
        return false;
      }
      sanitizedSettings.logoUrl = logoCheck.normalized;
    }

    db.settings.save(sanitizedSettings);
    const updated = db.settings.get();
    setSystemSettings(updated);
    if (updated.enableFloatingToasts === false) {
      setToastAlerts([]);
    }

    // Flush settings to Firebase Firestore immediately and check result
    const syncRes = await db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]);
    triggerDBSync();

    // Synchronize authoritative approval policy to backend Express server using Firebase ID token
    try {
      if (settings.mediaApproval) {
        const res = await fetch("/api/settings/approval", {
          method: "POST",
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            mediaApproval: settings.mediaApproval,
          }),
        });
        if (!res.ok && (res.status === 401 || res.status === 403 || res.status === 503)) {
          const data = await res.json().catch(() => ({}));
          triggerToast("Validasi Backend", data.error || "Server menolak perubahan approval tanpa kredensial Super Admin valid.", "error");
        }
      }
    } catch {
      // Firestore sync in db.settings.save is primary
    }

    if (!syncRes.ok && isFirebaseConfigured()) {
      triggerToast("Gagal Sinkronisasi Firestore", syncRes.error || "Gagal menyinkronkan ke database Firebase Firestore.", "error");
      return false;
    }

    if (uploadLimitsChanged) {
      const actor = user.username || user.email || user.id;
      db.logs.add(
        "UPDATE_UPLOAD_LIMITS",
        `Admin @${actor} memperbarui batas upload — Foto: ${formatUploadLimitMB(prevPhotoLimit)} → ${formatUploadLimitMB(updated.maxImageSizeMB)}, Video: ${formatUploadLimitMB(prevVideoLimit)} → ${formatUploadLimitMB(updated.maxVideoSizeMB)}.`,
        actor
      );
      db.syncNow([STORAGE_KEYS.LOGS]).catch(() => undefined);
      triggerToast(
        "Batas Upload Diperbarui",
        `Foto maks. ${formatUploadLimitMB(updated.maxImageSizeMB)} • Video maks. ${formatUploadLimitMB(updated.maxVideoSizeMB)} tersinkron ke Firestore.`,
        "success"
      );
    } else {
      triggerToast("Settings Applied Permanently", "Config registry updated in Firebase Firestore.", "success");
    }
    return true;
  };

  const uploadLogo = async (file: File): Promise<{ success: boolean; logoUrl?: string; error?: string }> => {
    if (!user || !isAdmin) {
      const msg = "Hanya Administrator atau Super Admin yang dapat mengubah Application Logo.";
      triggerToast("Akses Ditolak 🔒", msg, "error");
      return { success: false, error: msg };
    }

    const validation = validateLogoFile(file, systemSettings?.maxImageSizeMB);
    if (!validation.isValid || !validation.extension) {
      const msg = validation.error || "File logo tidak valid.";
      triggerToast("Format Logo Tidak Valid", msg, "error");
      return { success: false, error: msg };
    }

    try {
      const prepared = await prepareLogoUploadDataUrl(file, validation.extension);
      let finalLogoUrl = prepared.dataUrl;

      // Compact logos (<= ~250KB) store cleanly as optimized data URIs synced via Firestore;
      // larger animated GIFs upload via authenticated backend /api/settings/logo storage.
      if (prepared.dataUrl.length > MAX_INLINE_LOGO_DATA_URI_CHARS) {
        const res = await fetch("/api/settings/logo", {
          method: "POST",
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            fileBase64: prepared.dataUrl,
            fileName: file.name,
            mimeType: prepared.mimeType,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Gagal mengunggah logo ke server storage.");
        }
        finalLogoUrl = data.logoUrl;
      }

      db.settings.save({ logoUrl: finalLogoUrl });
      const updated = db.settings.get();
      setSystemSettings(updated);

      const syncRes = await db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]);
      triggerDBSync();

      if (!syncRes.ok && isFirebaseConfigured()) {
        triggerToast("Logo Sync Peringatan", syncRes.error || "Gagal menyinkronkan logo ke Firebase Firestore.", "error");
        return { success: false, logoUrl: finalLogoUrl, error: syncRes.error };
      }

      triggerToast("Application Logo Diperbarui ✨", "Logo aplikasi berhasil diunggah dan disinkronkan ke seluruh halaman.", "success");
      return { success: true, logoUrl: finalLogoUrl };
    } catch (err: any) {
      const msg = err?.message || "Terjadi kesalahan saat mengunggah logo.";
      triggerToast("Gagal Mengunggah Logo", msg, "error");
      return { success: false, error: msg };
    }
  };

  const resetLogo = async (): Promise<boolean> => {
    if (!user || !isAdmin) {
      triggerToast("Akses Ditolak 🔒", "Hanya Administrator atau Super Admin yang dapat mereset Application Logo.", "error");
      return false;
    }

    try {
      try {
        const res = await fetch("/api/settings/logo/reset", {
          method: "POST",
          headers: await getAuthHeaders(),
        });
        if (!res.ok && (res.status === 401 || res.status === 403 || res.status === 503)) {
          const data = await res.json().catch(() => ({}));
          triggerToast("Validasi Backend", data.error || "Server memerlukan otorisasi admin valid.", "error");
        }
      } catch {
        // Non-blocking if backend disk file was absent
      }

      db.settings.save({ logoUrl: undefined });
      const updated = db.settings.get();
      setSystemSettings(updated);

      const syncRes = await db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]);
      triggerDBSync();

      if (!syncRes.ok && isFirebaseConfigured()) {
        triggerToast("Reset Sync Peringatan", syncRes.error || "Gagal menyinkronkan reset logo ke Firebase Firestore.", "error");
        return false;
      }

      triggerToast("Application Logo Direset ✨", "Logo aplikasi dikembalikan ke monogram teks default.", "success");
      return true;
    } catch (err: any) {
      triggerToast("Gagal Mereset Logo", err?.message || "Terjadi kesalahan saat mereset logo.", "error");
      return false;
    }
  };

  const uploadFavicon = async (file: File): Promise<{ success: boolean; error?: string }> => {
    if (!user || !isSuperAdmin) {
      triggerToast("Akses Ditolak 🔒", "Hanya Super Admin yang dapat mengganti favicon website.", "error");
      return { success: false, error: "Hanya Super Admin yang dapat mengganti favicon website." };
    }

    const validation = validateFaviconFile(file, systemSettings?.maxImageSizeMB);
    if (!validation.isValid) {
      triggerToast("Format File Tidak Valid", validation.error || "File tidak memenuhi syarat.", "error");
      return { success: false, error: validation.error };
    }

    try {
      // Read file as Base64 Data URL
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      // Send to authenticated backend for permanent filesystem storage
      let newFaviconUrl = "";
      let updatedAt = Date.now();

      try {
        const response = await fetch("/api/settings/favicon", {
          method: "POST",
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            fileBase64,
            fileName: file.name,
            mimeType: file.type,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(errorData.error || "Gagal mengunggah favicon ke backend storage.");
        }

        const data = await response.json();
        newFaviconUrl = data.faviconUrl;
        updatedAt = data.updatedAt;
      } catch (backendErr: any) {
        console.warn("Backend favicon sync warning, utilizing local base64 fallback:", backendErr);
        newFaviconUrl = fileBase64;
        updatedAt = Date.now();
      }

      // Persist into database system settings & flush immediately to Firebase Firestore
      db.settings.save({
        faviconUrl: newFaviconUrl,
        faviconUpdatedAt: updatedAt,
      });

      const updated = db.settings.get();
      setSystemSettings(updated);

      // Apply directly to browser tab and flush to Firestore
      updateBrowserFavicon(newFaviconUrl, updatedAt);
      const syncResult = await db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]);
      if (!syncResult.ok) {
        console.warn("[NightVerse Favicon] Firestore sync warning:", syncResult.error);
      }
      triggerDBSync();

      triggerToast("Favicon Diperbarui ✨", "Ikon website berhasil disimpan dan diterapkan pada seluruh halaman.", "success");
      return { success: true };
    } catch (err: any) {
      console.error("Upload favicon error:", err);
      triggerToast("Gagal Memperbarui Favicon", err.message || "Terjadi kesalahan saat memproses file favicon.", "error");
      return { success: false, error: err.message };
    }
  };

  const resetFavicon = async (): Promise<boolean> => {
    if (!user || !isSuperAdmin) {
      triggerToast("Akses Ditolak 🔒", "Hanya Super Admin yang dapat mereset favicon website.", "error");
      return false;
    }

    try {
      try {
        const res = await fetch("/api/settings/favicon/reset", {
          method: "POST",
          headers: await getAuthHeaders(),
        });
        if (!res.ok && (res.status === 401 || res.status === 403 || res.status === 503)) {
          const data = await res.json().catch(() => ({}));
          triggerToast("Validasi Backend", data.error || "Server memerlukan otorisasi Super Admin valid.", "error");
        }
      } catch (backendErr) {
        console.warn("Backend reset error:", backendErr);
      }

      const defaultUrl = DEFAULT_FAVICON_URL;
      const updatedAt = Date.now();

      db.settings.save({
        faviconUrl: defaultUrl,
        faviconUpdatedAt: updatedAt,
      });

      const updated = db.settings.get();
      setSystemSettings(updated);
      updateBrowserFavicon(defaultUrl, updatedAt);
      await db.syncNow([STORAGE_KEYS.SYSTEM_SETTINGS]);
      triggerDBSync();

      triggerToast("Favicon Direset 🌌", "Ikon website berhasil dikembalikan ke default NightVerse.", "success");
      return true;
    } catch (err: any) {
      console.error("Reset favicon error:", err);
      triggerToast("Gagal Mereset Favicon", err.message || "Terjadi kesalahan saat mereset favicon.", "error");
      return false;
    }
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        user,
        token,
        login,
        googleLogin,
        logout,
        authReady,
        isAdmin,
        isSuperAdmin,
        updateLocalProfile,
        setActiveBadge,
        activePath,
        activeTab,
        targetUserId,
        navigateTo,
        editUserContent,
        viewProfile,
        dbLoaded,
        notifications,
        unreadNotificationsCount,
        toastAlerts,
        triggerToast,
        dismissToast,
        refreshNotifications,
        markNotificationsAsRead,
        clearNotifications,
        markAsRead,
        createNotification,
        focusedContent,
        setFocusedContent,
        globalSearchQuery,
        setGlobalSearchQuery,
        followActionCount,
        toggleFollow,
        dbActionCount,
        triggerDBSync,
        takeModerationAction,
        searchResults,
        triggerSearch,
        systemSettings,
        saveSystemSettings,
        uploadFavicon,
        resetFavicon,
        uploadLogo,
        resetLogo
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppState = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useAppState must be used inside the AppStateProvider scope");
  }
  return context;
};
