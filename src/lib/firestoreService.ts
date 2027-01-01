import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  Unsubscribe,
} from "firebase/firestore";
import {
  firestoreDb,
  auth,
  isFirebaseConfigured,
  isFirestoreQuotaExceeded,
  isQuotaExceededError,
  handleFirestoreError,
  OperationType,
} from "./firebase.js";
import { roleToFirestoreValue, firestoreValueToRole } from "./firebaseAuth.js";
import {
  COLLECTIONS,
  SITE_SETTINGS_DOC_ID,
  sanitizeForFirestore,
  slugify,
} from "./firestore.js";
import type { Role } from "../types.js";

export const STORAGE_KEYS = {
  USERS: "nv_users",
  PROFILES: "nv_profiles",
  BLOGS: "nv_blogs",
  PHOTOS: "nv_photos",
  VIDEOS: "nv_videos",
  TAGS: "nv_tags",
  NOTIFICATIONS: "nv_notifications",
  COMMENTS: "nv_comments",
  FOLLOWS: "nv_follows",
  REPORTS: "nv_reports",
  LOGS: "nv_logs",
  SYSTEM_SETTINGS: "nv_system_settings",
  BADGES: "nv_badges",
  BADGE_AWARDS: "nv_badge_awards",
  DOCUMENTATIONS: "nv_documentations",
  DOC_CATEGORIES: "nv_doc_categories",
  DOC_REVISIONS: "nv_doc_revisions",
  CHANGELOGS: "nv_changelogs",
  SUPPORT_TICKETS: "nv_support_tickets",
  TICKET_MESSAGES: "nv_ticket_messages",
  MEDIA_ASSETS: "nv_media_assets",
} as const;

type Mapper = {
  collection: string;
  isSingleton?: boolean;
  singletonId?: string;
  isCompositeFollow?: boolean;
  contentType?: "blog" | "photo" | "video";
  getKey: (item: any) => string;
  toDoc: (item: any) => Record<string, any>;
  fromDoc: (id: string, data: Record<string, any>) => any;
};

const toIso = (val?: any): string => {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") return val;
  if (typeof val?.toDate === "function") {
    try {
      return val.toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
};

const isStaffRole = (role?: Role | string | null): boolean => {
  const v = roleToFirestoreValue(role);
  return v === "super_admin" || v === "admin";
};

const isAdminRole = (role?: Role | string | null): boolean => {
  const v = roleToFirestoreValue(role);
  return v === "super_admin" || v === "admin";
};

const safeDocId = (raw: string): string =>
  String(raw || "")
    .replace(/[\/\\.#$\[\]]+/g, "_")
    .slice(0, 120) || `id_${Date.now()}`;

const MAPPERS: Record<string, Mapper> = {
  [STORAGE_KEYS.USERS]: {
    collection: COLLECTIONS.USERS,
    getKey: (u) => safeDocId(u.id || u.uid),
    toDoc: (u) => ({
      uid: safeDocId(u.id || u.uid),
      id: safeDocId(u.id || u.uid),
      email: u.email || "",
      username: u.username || "creator",
      displayName: u.profile?.fullName || u.username || "Creator",
      photoURL: u.profile?.avatarUrl || "",
      bio: u.profile?.bio || "",
      role: roleToFirestoreValue(u.role),
      accountStatus: u.isSuspended ? "suspended" : "active",
      isSuspended: Boolean(u.isSuspended),
      emailVerified: Boolean(u.emailVerified ?? true),
      profile: sanitizeForFirestore(u.profile || {}),
      createdAt: toIso(u.createdAt),
      updatedAt: toIso(u.updatedAt || u.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.uid || d.id || id,
      email: d.email || "",
      username: d.username || d.displayName || "creator",
      role: firestoreValueToRole(d.role),
      isSuspended: Boolean(
        d.isSuspended || String(d.accountStatus || "").toLowerCase() === "suspended"
      ),
      emailVerified: d.emailVerified ?? true,
      profile: {
        fullName: d.displayName || d.profile?.fullName || d.username || "",
        bio: d.bio || d.profile?.bio || "",
        avatarUrl: d.photoURL || d.profile?.avatarUrl || "",
        ...(d.profile || {}),
      },
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt || d.createdAt),
    }),
  },

  [STORAGE_KEYS.SYSTEM_SETTINGS]: {
    collection: COLLECTIONS.SITE_SETTINGS,
    isSingleton: true,
    singletonId: SITE_SETTINGS_DOC_ID,
    getKey: () => SITE_SETTINGS_DOC_ID,
    toDoc: (s) => ({
      websiteName: s.websiteName ?? "NightVerse",
      logoText: s.logoText ?? "NIGHTVERSE",
      logoUrl:
        typeof s.logoUrl === "string" && s.logoUrl.trim()
          ? s.logoUrl.trim()
          : null,
      faviconEmoji: s.faviconEmoji ?? "🌌",
      faviconUrl: s.faviconUrl ?? "/favicon.svg",
      faviconUpdatedAt: Number(s.faviconUpdatedAt ?? 0),
      primaryColor: s.primaryColor ?? "purple-600",
      secondaryColor: s.secondaryColor ?? "cyan-400",
      homepageBanner: s.homepageBanner ?? "",
      heroTitle: s.heroTitle ?? "",
      heroSubtitle: s.heroSubtitle ?? "",
      footerText: s.footerText ?? "",
      seoDescription: s.seoDescription ?? "",
      seoKeywords: s.seoKeywords ?? "",
      ogImage: s.ogImage ?? "",
      maxImageSizeMB: Math.min(2048, Math.max(1, Math.round(Number(s.maxImageSizeMB ?? 5) || 5))),
      maxVideoSizeMB: Math.min(10240, Math.max(1, Math.round(Number(s.maxVideoSizeMB ?? 25) || 25))),
      uploadConfigUpdatedAt:
        typeof s.uploadConfigUpdatedAt === "string" && s.uploadConfigUpdatedAt.trim()
          ? s.uploadConfigUpdatedAt.trim()
          : null,
      uploadConfigUpdatedBy:
        typeof s.uploadConfigUpdatedBy === "string" && s.uploadConfigUpdatedBy.trim()
          ? s.uploadConfigUpdatedBy.trim().slice(0, 120)
          : null,
      allowedFormats: Array.isArray(s.allowedFormats) && s.allowedFormats.length > 0
        ? s.allowedFormats
            .map((f: any) => String(f || "").trim().toLowerCase().replace(/^\./, ""))
            .filter((f: string) => /^[a-z0-9]{2,8}$/.test(f))
            .slice(0, 30)
        : ["jpg", "jpeg", "png", "webp", "gif", "mp4", "webm", "mov", "m4v"],
      enableEmailVerification: Boolean(s.enableEmailVerification ?? true),
      enablePushNotifications: Boolean(s.enablePushNotifications ?? false),
      enableRealtimeStream: Boolean(s.enableRealtimeStream ?? true),
      enableFloatingToasts:
        s.enableFloatingToasts !== undefined
          ? Boolean(s.enableFloatingToasts)
          : true,
      creatorMasterpiecesBlur: Boolean(s.creatorMasterpiecesBlur ?? false),
      exploreItemsPerPage: Number(s.exploreItemsPerPage ?? 12),
      mediaApproval: {
        photo: s.mediaApproval?.photo ?? true,
        video: s.mediaApproval?.video ?? false,
        blog: s.mediaApproval?.blog ?? true,
      },
      updatedAt: new Date().toISOString(),
    }),
    fromDoc: (_id, d) => ({
      websiteName: d.websiteName ?? "NightVerse",
      logoText: d.logoText ?? "NIGHTVERSE",
      logoUrl:
        typeof d.logoUrl === "string" && d.logoUrl.trim()
          ? d.logoUrl.trim()
          : undefined,
      faviconEmoji: d.faviconEmoji ?? "🌌",
      faviconUrl: d.faviconUrl ?? "/favicon.svg",
      faviconUpdatedAt: Number(d.faviconUpdatedAt ?? 0),
      primaryColor: d.primaryColor ?? "purple-600",
      secondaryColor: d.secondaryColor ?? "cyan-400",
      homepageBanner: d.homepageBanner ?? "",
      heroTitle: d.heroTitle ?? "",
      heroSubtitle: d.heroSubtitle ?? "",
      footerText: d.footerText ?? "",
      seoDescription: d.seoDescription ?? "",
      seoKeywords: d.seoKeywords ?? "",
      ogImage: d.ogImage ?? "",
      maxImageSizeMB: Math.min(2048, Math.max(1, Math.round(Number(d.maxImageSizeMB ?? 5) || 5))),
      maxVideoSizeMB: Math.min(10240, Math.max(1, Math.round(Number(d.maxVideoSizeMB ?? 25) || 25))),
      uploadConfigUpdatedAt:
        typeof d.uploadConfigUpdatedAt === "string" && d.uploadConfigUpdatedAt.trim()
          ? d.uploadConfigUpdatedAt.trim()
          : undefined,
      uploadConfigUpdatedBy:
        typeof d.uploadConfigUpdatedBy === "string" && d.uploadConfigUpdatedBy.trim()
          ? d.uploadConfigUpdatedBy.trim()
          : undefined,
      allowedFormats: Array.isArray(d.allowedFormats) && d.allowedFormats.length > 0
        ? d.allowedFormats
        : ["jpg", "jpeg", "png", "webp", "gif", "mp4", "webm", "mov", "m4v"],
      smtpHost: "smtp.nightverse.com",
      smtpPort: 587,
      enableEmailVerification: Boolean(d.enableEmailVerification ?? true),
      enablePushNotifications: Boolean(d.enablePushNotifications ?? false),
      enableRealtimeStream: Boolean(d.enableRealtimeStream ?? true),
      enableFloatingToasts:
        d.enableFloatingToasts !== undefined
          ? Boolean(d.enableFloatingToasts)
          : true,
      creatorMasterpiecesBlur: Boolean(d.creatorMasterpiecesBlur ?? false),
      exploreItemsPerPage: Number(d.exploreItemsPerPage ?? 12),
      mediaApproval: {
        photo: d.mediaApproval?.photo ?? true,
        video: d.mediaApproval?.video ?? false,
        blog: d.mediaApproval?.blog ?? true,
      },
    }),
  },

  [STORAGE_KEYS.BLOGS]: {
    collection: COLLECTIONS.POSTS,
    contentType: "blog",
    getKey: (b) => safeDocId(b.id),
    toDoc: (b) => {
      const visibility =
        String(b.visibility || "public").toLowerCase() === "private"
          ? "private"
          : "public";
      const engagement =
        String(b.engagement || "open").toLowerCase() === "muted" ||
        b.allowComments === false
          ? "muted"
          : "open";
      const status = b.status || "APPROVED";
      const rawThumb = String(b.thumbnailUrl || "");
      const safeThumb = rawThumb.length <= 380000 ? rawThumb : "";
      const rawMediaUrls = Array.isArray(b.mediaUrls) ? b.mediaUrls.slice(0, 20) : [];
      const safeMediaUrls = rawMediaUrls.filter(
        (u: any) => typeof u === "string" && (!u.startsWith("data:") || u.length <= 200000)
      );
      return {
        id: safeDocId(b.id),
        userId: String(b.userId || ""),
        authorName: String(b.authorName || "Creator").slice(0, 120),
        authorAvatar: String(b.authorAvatar || "").slice(0, 190000),
        title: String(b.title || "Untitled Post").slice(0, 300),
        slug: b.slug || slugify(b.title || b.id),
        description: String(b.description || "").slice(0, 5000),
        content: String(b.content || "").slice(0, 100000),
        thumbnail: safeThumb.startsWith("data:") ? "" : safeThumb,
        thumbnailUrl: safeThumb,
        mediaUrls: safeMediaUrls,
        category: String(b.category || "General"),
        tags: Array.isArray(b.tags) ? b.tags.slice(0, 30) : [],
        engagement,
        allowComments: engagement === "open",
        visibility,
        approvalStatus: status,
        status,
        rejectReason: b.rejectReason ?? null,
        views: Number(b.views || 0),
        likesCount: Number(b.likesCount ?? (b.likedBy?.length || 0)),
        likedBy: Array.isArray(b.likedBy) ? b.likedBy.slice(0, 500) : [],
        favoritesCount: Number(b.favoritesCount ?? (b.favoritedBy?.length || 0)),
        favoritedBy: Array.isArray(b.favoritedBy) ? b.favoritedBy.slice(0, 500) : [],
        bookmarksCount: Number(b.bookmarksCount ?? (b.bookmarkedBy?.length || 0)),
        bookmarkedBy: Array.isArray(b.bookmarkedBy)
          ? b.bookmarkedBy.slice(0, 500)
          : [],
        sharesCount: Number(b.sharesCount || 0),
        comments: Array.isArray(b.comments) ? b.comments.slice(0, 200) : [],
        createdAt: toIso(b.createdAt),
        updatedAt: toIso(b.updatedAt || b.createdAt),
      };
    },
    fromDoc: (id, d) => ({
      id: d.id || id,
      userId: d.userId || "",
      authorName: d.authorName || "Creator",
      authorAvatar: d.authorAvatar || "",
      title: d.title || "",
      description: d.description || "",
      content: d.content || "",
      thumbnailUrl: d.thumbnailUrl || d.thumbnailURL || d.thumbnail || d.coverUrl || d.imageUrl || "",
      mediaUrls: Array.isArray(d.mediaUrls) ? d.mediaUrls : undefined,
      tags: Array.isArray(d.tags) ? d.tags : [],
      status: d.approvalStatus || d.status || "APPROVED",
      visibility: d.visibility === "private" ? "private" : "public",
      engagement:
        d.engagement === "muted" || d.allowComments === false ? "muted" : "open",
      allowComments: d.engagement !== "muted" && d.allowComments !== false,
      rejectReason: d.rejectReason ?? undefined,
      category: d.category || "General",
      views: Number(d.views || 0),
      likesCount: Number(d.likesCount || 0),
      likedBy: Array.isArray(d.likedBy) ? d.likedBy : [],
      favoritesCount: Number(d.favoritesCount || 0),
      favoritedBy: Array.isArray(d.favoritedBy) ? d.favoritedBy : [],
      bookmarksCount: Number(d.bookmarksCount || 0),
      bookmarkedBy: Array.isArray(d.bookmarkedBy) ? d.bookmarkedBy : [],
      sharesCount: Number(d.sharesCount || 0),
      comments: Array.isArray(d.comments) ? d.comments : [],
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.PHOTOS]: {
    collection: COLLECTIONS.WORKS,
    contentType: "photo",
    getKey: (p) => safeDocId(p.id),
    toDoc: (p) => {
      const visibility =
        String(p.visibility || "public").toLowerCase() === "private"
          ? "private"
          : "public";
      const engagement =
        String(p.engagement || "open").toLowerCase() === "muted" ||
        p.allowComments === false
          ? "muted"
          : "open";
      const status = p.status || "APPROVED";
      const safeUrl = String(p.url || "");
      const rawThumb = String(p.thumbnailUrl || (safeUrl.startsWith("data:") ? "" : safeUrl));
      const safeThumb = rawThumb.length <= 380000 ? rawThumb : "";
      const safeMediaUrls =
        safeUrl && (!safeUrl.startsWith("data:") || safeUrl.length <= 200000)
          ? [safeUrl]
          : [];
      return {
        id: safeDocId(p.id),
        userId: String(p.userId || ""),
        authorName: String(p.authorName || "Creator").slice(0, 120),
        authorAvatar: String(p.authorAvatar || "").slice(0, 190000),
        title: String(p.title || "Untitled Work").slice(0, 300),
        slug: p.slug || slugify(p.title || p.id),
        description: String(p.description || "").slice(0, 5000),
        content: String(p.content || "").slice(0, 100000),
        sourceType: String(p.sourceType || "URL"),
        url: safeUrl,
        thumbnail: safeThumb.startsWith("data:") ? "" : safeThumb,
        thumbnailUrl: safeThumb,
        mediaUrls: safeMediaUrls,
        category: String(p.category || "Photography"),
        tags: Array.isArray(p.tags) ? p.tags.slice(0, 30) : [],
        engagement,
        allowComments: engagement === "open",
        visibility,
        approvalStatus: status,
        status,
        rejectReason: p.rejectReason ?? null,
        views: Number(p.views || 0),
        likesCount: Number(p.likesCount ?? (p.likedBy?.length || 0)),
        likedBy: Array.isArray(p.likedBy) ? p.likedBy.slice(0, 500) : [],
        favoritesCount: Number(p.favoritesCount ?? (p.favoritedBy?.length || 0)),
        favoritedBy: Array.isArray(p.favoritedBy) ? p.favoritedBy.slice(0, 500) : [],
        bookmarksCount: Number(p.bookmarksCount ?? (p.bookmarkedBy?.length || 0)),
        bookmarkedBy: Array.isArray(p.bookmarkedBy)
          ? p.bookmarkedBy.slice(0, 500)
          : [],
        sharesCount: Number(p.sharesCount || 0),
        comments: Array.isArray(p.comments) ? p.comments.slice(0, 200) : [],
        createdAt: toIso(p.createdAt),
        updatedAt: toIso(p.updatedAt || p.createdAt),
      };
    },
    fromDoc: (id, d) => ({
      id: d.id || id,
      userId: d.userId || "",
      authorName: d.authorName || "Creator",
      authorAvatar: d.authorAvatar || "",
      title: d.title || "",
      description: d.description || "",
      sourceType: d.sourceType || "URL",
      url: d.url || d.downloadURL || d.imageUrl || (Array.isArray(d.mediaUrls) ? d.mediaUrls[0] : "") || "",
      downloadURL: d.downloadURL || d.url || undefined,
      thumbnailUrl: d.thumbnailUrl || d.thumbnailURL || d.thumbnail || d.url || d.downloadURL || "",
      mediaUrls: Array.isArray(d.mediaUrls) ? d.mediaUrls : undefined,
      tags: Array.isArray(d.tags) ? d.tags : [],
      status: d.approvalStatus || d.status || "APPROVED",
      visibility: d.visibility === "private" ? "private" : "public",
      engagement:
        d.engagement === "muted" || d.allowComments === false ? "muted" : "open",
      allowComments: d.engagement !== "muted" && d.allowComments !== false,
      rejectReason: d.rejectReason ?? undefined,
      category: d.category || "Photography",
      views: Number(d.views || 0),
      likesCount: Number(d.likesCount || 0),
      likedBy: Array.isArray(d.likedBy) ? d.likedBy : [],
      favoritesCount: Number(d.favoritesCount || 0),
      favoritedBy: Array.isArray(d.favoritedBy) ? d.favoritedBy : [],
      bookmarksCount: Number(d.bookmarksCount || 0),
      bookmarkedBy: Array.isArray(d.bookmarkedBy) ? d.bookmarkedBy : [],
      sharesCount: Number(d.sharesCount || 0),
      comments: Array.isArray(d.comments) ? d.comments : [],
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.VIDEOS]: {
    collection: COLLECTIONS.VIDEOS,
    contentType: "video",
    getKey: (v) => safeDocId(v.id),
    toDoc: (v) => {
      const visibility =
        String(v.visibility || "public").toLowerCase() === "private"
          ? "private"
          : "public";
      const engagement =
        String(v.engagement || "open").toLowerCase() === "muted" ||
        v.allowComments === false
          ? "muted"
          : "open";
      const status = v.status || "PENDING";
      const videoUrls = Array.isArray(v.videoUrls)
        ? v.videoUrls.filter(Boolean).slice(0, 20)
        : [];
      const rawThumb = String(v.thumbnailUrl || "");
      const safeThumb = rawThumb.length <= 380000 ? rawThumb : "";
      const safeUrl = String(v.url || v.downloadURL || "");
      const isBlobUrl = safeUrl.startsWith("blob:");
      const persistedUrl = isBlobUrl ? "" : safeUrl;
      const safeDownloadUrl = String(v.downloadURL || persistedUrl || "");
      const persistedDownloadUrl = safeDownloadUrl.startsWith("blob:") ? "" : safeDownloadUrl;
      const safeMediaUrls =
        videoUrls.length > 0
          ? videoUrls.filter((u: string) => !u.startsWith("blob:") && (!u.startsWith("data:") || u.length <= 200000))
          : persistedUrl && (!persistedUrl.startsWith("data:") || persistedUrl.length <= 200000)
          ? [persistedUrl]
          : [];
      const docId = safeDocId(v.id);
      const ownerId = String(v.ownerId || v.userId || "");
      const effectiveStatus = v.uploadStatus || v.processingStatus || "COMPLETED";
      const safeRenditions = Array.isArray(v.renditions)
        ? sanitizeForFirestore(
            v.renditions
              .filter((r: any) => !String(r?.url || "").startsWith("blob:"))
              .slice(0, 12)
          )
        : [];
      const availableQualities = Array.isArray(v.availableQualities)
        ? v.availableQualities.filter((q: any) => typeof q === "string" && q.length <= 32).slice(0, 12)
        : safeRenditions
            .map((r: any) => r?.resolution)
            .filter((res: any) => typeof res === "string" && res.length > 0);
      return {
        id: docId,
        videoId: String(v.videoId || docId).slice(0, 128),
        userId: ownerId,
        ownerId,
        ownerUsername: String(v.ownerUsername || v.authorName || "creator").slice(0, 120),
        authorName: String(v.authorName || "Creator").slice(0, 120),
        authorAvatar: String(v.authorAvatar || "").slice(0, 190000),
        title: String(v.title || "Untitled Video").slice(0, 300),
        slug: v.slug || slugify(v.title || v.id),
        description: String(v.description || "").slice(0, 5000),
        content: String(v.content || "").slice(0, 100000),
        sourceType: String(v.sourceType || "URL"),
        url: persistedUrl,
        downloadURL: persistedDownloadUrl || null,
        storagePath: v.storagePath ? String(v.storagePath).slice(0, 512) : null,
        thumbnailStoragePath: v.thumbnailStoragePath
          ? String(v.thumbnailStoragePath).slice(0, 512)
          : null,
        fileName: v.fileName ? String(v.fileName).slice(0, 200) : null,
        mimeType: v.mimeType ? String(v.mimeType).slice(0, 100) : null,
        mediaAssetId: v.mediaAssetId ? String(v.mediaAssetId).slice(0, 128) : null,
        videoUrls,
        mediaUrls: safeMediaUrls,
        renditions: safeRenditions,
        availableQualities,
        thumbnail: safeThumb.startsWith("data:") || safeThumb.startsWith("blob:") ? "" : safeThumb,
        thumbnailUrl: safeThumb.startsWith("blob:") ? "" : safeThumb,
        duration: Number(v.duration || 0),
        resolution: String(v.resolution || "1080p"),
        aspectRatio: String(v.aspectRatio || "16:9"),
        codec: v.codec ?? null,
        frameRate: v.frameRate != null ? Number(v.frameRate) : 30,
        fileSize: v.fileSize != null ? Number(v.fileSize) : 0,
        processingStatus: effectiveStatus,
        uploadStatus: effectiveStatus,
        deleteError: v.deleteError ? String(v.deleteError).slice(0, 1000) : null,
        isExternal: Boolean(v.isExternal),
        externalProvider: v.externalProvider ?? null,
        embedUrl: v.embedUrl ?? null,
        externalReference: v.externalReference ?? null,
        category: String(v.category || "Motion"),
        tags: Array.isArray(v.tags) ? v.tags.slice(0, 30) : [],
        engagement,
        allowComments: engagement === "open",
        visibility,
        approvalStatus: status,
        status,
        rejectReason: v.rejectReason ?? null,
        views: Number(v.views || 0),
        likesCount: Number(v.likesCount ?? (v.likedBy?.length || 0)),
        likedBy: Array.isArray(v.likedBy) ? v.likedBy.slice(0, 500) : [],
        favoritesCount: Number(v.favoritesCount ?? (v.favoritedBy?.length || 0)),
        favoritedBy: Array.isArray(v.favoritedBy) ? v.favoritedBy.slice(0, 500) : [],
        bookmarksCount: Number(v.bookmarksCount ?? (v.bookmarkedBy?.length || 0)),
        bookmarkedBy: Array.isArray(v.bookmarkedBy)
          ? v.bookmarkedBy.slice(0, 500)
          : [],
        sharesCount: Number(v.sharesCount || 0),
        comments: Array.isArray(v.comments) ? v.comments.slice(0, 200) : [],
        createdAt: toIso(v.createdAt),
        updatedAt: toIso(v.updatedAt || v.createdAt),
      };
    },
    fromDoc: (id, d) => ({
      id: d.id || id,
      videoId: d.videoId || d.id || id,
      userId: d.userId || d.ownerId || "",
      ownerId: d.ownerId || d.userId || "",
      ownerUsername: d.ownerUsername || d.authorName || "creator",
      authorName: d.authorName || "Creator",
      authorAvatar: d.authorAvatar || "",
      title: d.title || "",
      description: d.description || "",
      sourceType: d.sourceType || "URL",
      url: d.url || d.downloadURL || "",
      downloadURL: d.downloadURL || d.url || undefined,
      storagePath: d.storagePath ?? undefined,
      thumbnailStoragePath: d.thumbnailStoragePath ?? undefined,
      fileName: d.fileName ?? undefined,
      mimeType: d.mimeType ?? undefined,
      mediaAssetId: d.mediaAssetId ?? undefined,
      videoUrls:
        Array.isArray(d.videoUrls) && d.videoUrls.length > 0
          ? d.videoUrls
          : undefined,
      renditions: Array.isArray(d.renditions) ? d.renditions : [],
      availableQualities: Array.isArray(d.availableQualities)
        ? d.availableQualities
        : undefined,
      thumbnailUrl: d.thumbnailUrl || d.thumbnailURL || d.thumbnail || "",
      duration: Number(d.duration || 0),
      resolution: d.resolution || "1080p",
      aspectRatio: d.aspectRatio || "16:9",
      codec: d.codec ?? undefined,
      frameRate: d.frameRate != null ? Number(d.frameRate) : undefined,
      fileSize: d.fileSize != null ? Number(d.fileSize) : undefined,
      processingStatus: d.processingStatus || d.uploadStatus || "COMPLETED",
      uploadStatus: d.uploadStatus || d.processingStatus || "COMPLETED",
      deleteError: d.deleteError ?? undefined,
      isExternal: Boolean(d.isExternal),
      externalProvider: d.externalProvider ?? undefined,
      embedUrl: d.embedUrl ?? undefined,
      externalReference: d.externalReference ?? undefined,
      tags: Array.isArray(d.tags) ? d.tags : [],
      status: d.approvalStatus || d.status || "PENDING",
      visibility: d.visibility === "private" ? "private" : "public",
      engagement:
        d.engagement === "muted" || d.allowComments === false ? "muted" : "open",
      allowComments: d.engagement !== "muted" && d.allowComments !== false,
      rejectReason: d.rejectReason ?? undefined,
      category: d.category || "Motion",
      views: Number(d.views || 0),
      likesCount: Number(d.likesCount || 0),
      likedBy: Array.isArray(d.likedBy) ? d.likedBy : [],
      favoritesCount: Number(d.favoritesCount || 0),
      favoritedBy: Array.isArray(d.favoritedBy) ? d.favoritedBy : [],
      bookmarksCount: Number(d.bookmarksCount || 0),
      bookmarkedBy: Array.isArray(d.bookmarkedBy) ? d.bookmarkedBy : [],
      sharesCount: Number(d.sharesCount || 0),
      comments: Array.isArray(d.comments) ? d.comments : [],
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt || d.createdAt),
    }),
  },

  [STORAGE_KEYS.TAGS]: {
    collection: COLLECTIONS.TAGS,
    getKey: (t) => safeDocId(t.id),
    toDoc: (t) => ({
      id: safeDocId(t.id),
      name: String(t.name || ""),
      type: String(t.type || "General"),
      isAmbiguous: Boolean(t.isAmbiguous),
      status: t.status || "APPROVED",
      createdBy: String(t.createdBy || "NightAdmin"),
      usageCount: Number(t.usageCount || 0),
      count: Number(t.count ?? t.usageCount ?? 0),
      growthRate: Number(t.growthRate || 0),
      mostActiveUsername: String(t.mostActiveUsername || "NightAdmin"),
      lastUsedAt: toIso(t.lastUsedAt),
      createdAt: toIso(t.createdAt),
      updatedAt: toIso(t.updatedAt || t.createdAt),
      blogCount: Number(t.blogCount || 0),
      photoCount: Number(t.photoCount || 0),
      videoCount: Number(t.videoCount || 0),
      growthDaily: Number(t.growthDaily || 0),
      growthWeekly: Number(t.growthWeekly || 0),
      growthMonthly: Number(t.growthMonthly || 0),
      isBanned: Boolean(t.isBanned),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      name: d.name || "",
      type: d.type || "General",
      isAmbiguous: Boolean(d.isAmbiguous),
      status: d.status || "APPROVED",
      createdBy: d.createdBy || "NightAdmin",
      usageCount: Number(d.usageCount || 0),
      count: Number(d.count ?? d.usageCount ?? 0),
      growthRate: Number(d.growthRate || 0),
      mostActiveUsername: d.mostActiveUsername || "NightAdmin",
      lastUsedAt: toIso(d.lastUsedAt),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
      blogCount: Number(d.blogCount || 0),
      photoCount: Number(d.photoCount || 0),
      videoCount: Number(d.videoCount || 0),
      growthDaily: Number(d.growthDaily || 0),
      growthWeekly: Number(d.growthWeekly || 0),
      growthMonthly: Number(d.growthMonthly || 0),
      isBanned: Boolean(d.isBanned),
    }),
  },

  [STORAGE_KEYS.COMMENTS]: {
    collection: COLLECTIONS.COMMENTS,
    getKey: (c) => safeDocId(c.id),
    toDoc: (c) => {
      const text = String(c.commentText ?? c.content ?? c.message ?? "").trim().slice(0, 2000);
      const uname = String(c.username || c.userName || "Creator").slice(0, 120);
      const photo = String(c.userPhoto || c.avatarUrl || "").slice(0, 190000);
      return {
        id: safeDocId(c.id),
        contentId: String(c.contentId || "").slice(0, 128),
        contentType: (["blog", "photo", "video"].includes(c.contentType) ? c.contentType : "photo") as "blog" | "photo" | "video",
        userId: String(c.userId || "").slice(0, 128),
        username: uname,
        userName: uname,
        userPhoto: photo,
        userRole: String(c.userRole || "USER").slice(0, 40),
        commentText: text,
        message: text,
        isEdited: Boolean(c.isEdited),
        status: (["ACTIVE", "HIDDEN", "DELETED"].includes(c.status) ? c.status : "ACTIVE") as "ACTIVE" | "HIDDEN" | "DELETED",
        createdAt: toIso(c.createdAt),
        updatedAt: toIso(c.updatedAt || c.createdAt),
      };
    },
    fromDoc: (id, d) => {
      const text = String(d.commentText ?? d.message ?? d.content ?? "");
      const uname = String(d.username || d.userName || "Creator");
      const photo = String(d.userPhoto || d.avatarUrl || "");
      return {
        id: d.id || id,
        userId: String(d.userId || ""),
        username: uname,
        avatarUrl: photo,
        userPhoto: photo,
        userRole: String(d.userRole || "USER"),
        content: text,
        commentText: text,
        contentType: (["blog", "photo", "video"].includes(d.contentType) ? d.contentType : "photo") as "blog" | "photo" | "video",
        contentId: String(d.contentId || ""),
        status: (["ACTIVE", "HIDDEN", "DELETED"].includes(d.status) ? d.status : "ACTIVE") as "ACTIVE" | "HIDDEN" | "DELETED",
        isEdited: Boolean(d.isEdited),
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt || d.createdAt),
      };
    },
  },

  [STORAGE_KEYS.FOLLOWS]: {
    collection: COLLECTIONS.ENGAGEMENTS,
    isCompositeFollow: true,
    getKey: (f) => `follow_${safeDocId(f.followerId)}__${safeDocId(f.followingId)}`,
    toDoc: (f) => ({
      id: `follow_${safeDocId(f.followerId)}__${safeDocId(f.followingId)}`,
      type: "follow",
      userId: String(f.followerId || ""),
      targetId: String(f.followingId || ""),
      targetType: "user",
      createdAt: toIso(f.createdAt),
    }),
    fromDoc: (_id, d) => ({
      followerId: d.userId || "",
      followingId: d.targetId || "",
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.NOTIFICATIONS]: {
    collection: COLLECTIONS.NOTIFICATIONS,
    getKey: (n) => safeDocId(n.id),
    toDoc: (n) => ({
      id: safeDocId(n.id),
      recipientId: String(n.userId || n.recipientId || ""),
      senderId: n.triggeredById ?? n.senderId ?? null,
      senderName: n.triggeredByName ?? n.senderName ?? null,
      senderAvatar: n.triggeredByAvatar ?? n.senderAvatar ?? null,
      title: String(n.title || ""),
      message: String(n.message || ""),
      category: n.category || "SYSTEM",
      type: String(n.type || "INFO"),
      referenceId: n.targetId ?? n.referenceId ?? null,
      targetType: n.targetType ?? null,
      link: n.link ?? null,
      isRead: Boolean(n.isRead),
      groupId: n.groupId ?? null,
      groupCount: Number(n.groupCount ?? 1),
      actionTaken: Boolean(n.actionTaken),
      actionBy: n.actionBy ?? null,
      actionDecision: n.actionDecision ?? null,
      createdAt: toIso(n.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      userId: d.recipientId || d.userId || "",
      triggeredById: d.senderId ?? undefined,
      triggeredByName: d.senderName ?? undefined,
      triggeredByAvatar: d.senderAvatar ?? undefined,
      title: d.title || "",
      message: d.message || "",
      category: d.category || "SYSTEM",
      type: d.type || "INFO",
      link: d.link ?? undefined,
      targetType: d.targetType ?? undefined,
      targetId: d.referenceId ?? undefined,
      isRead: Boolean(d.isRead),
      groupId: d.groupId ?? undefined,
      groupCount: d.groupCount ?? undefined,
      actionTaken: d.actionTaken ?? undefined,
      actionBy: d.actionBy ?? undefined,
      actionDecision: d.actionDecision ?? undefined,
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.REPORTS]: {
    collection: COLLECTIONS.REPORTS,
    getKey: (r) => safeDocId(r.id),
    toDoc: (r) => ({
      id: safeDocId(r.id),
      reporterId: String(r.reporterId || ""),
      reporterUsername: r.reporterUsername ?? null,
      contentId: r.contentId ?? r.targetId ?? null,
      contentType: r.contentType ?? r.targetType ?? null,
      contentTitle: r.contentTitle ?? null,
      creatorId: r.creatorId ?? null,
      creatorUsername: r.creatorUsername ?? null,
      targetType: r.targetType || r.contentType || "content",
      targetId: r.targetId || r.contentId || "",
      reason: String(r.reason || "Violation"),
      description: String(r.description || ""),
      status: r.status || (r.isResolved ? "RESOLVED" : "OPEN"),
      isResolved: Boolean(r.isResolved),
      resolutionNotes: r.resolutionNotes ?? null,
      createdAt: toIso(r.createdAt),
      resolvedAt: r.resolvedAt ?? null,
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      reporterId: d.reporterId || "",
      reporterUsername: d.reporterUsername ?? undefined,
      contentId: d.contentId ?? d.targetId,
      contentType: d.contentType ?? d.targetType,
      contentTitle: d.contentTitle ?? undefined,
      creatorId: d.creatorId ?? undefined,
      creatorUsername: d.creatorUsername ?? undefined,
      targetType: d.targetType || d.contentType,
      targetId: d.targetId || d.contentId,
      reason: d.reason || "Violation",
      description: d.description || "",
      status: d.status || "OPEN",
      isResolved: Boolean(d.isResolved),
      resolutionNotes: d.resolutionNotes ?? undefined,
      createdAt: toIso(d.createdAt),
      resolvedAt: d.resolvedAt ?? undefined,
    }),
  },

  [STORAGE_KEYS.LOGS]: {
    collection: COLLECTIONS.ACTIVITY_LOGS,
    getKey: (l) => safeDocId(l.id),
    toDoc: (l) => ({
      id: safeDocId(l.id),
      action: String(l.action || ""),
      details: String(l.details || ""),
      operator: String(l.operator || "system"),
      operatorId: auth.currentUser?.uid || null,
      timestamp: toIso(l.timestamp),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      action: d.action || "",
      details: d.details || "",
      operator: d.operator || "system",
      timestamp: toIso(d.timestamp),
    }),
  },

  [STORAGE_KEYS.BADGES]: {
    collection: COLLECTIONS.BADGES,
    getKey: (b) => safeDocId(b.id),
    toDoc: (b) => ({
      id: safeDocId(b.id),
      name: String(b.name || ""),
      icon: String(b.icon || "Award"),
      description: String(b.description || ""),
      category: String(b.category || "ROLE"),
      tier: Number(b.tier || 0),
      status: b.status || "ACTIVE",
      requirement: String(b.requirement || ""),
      color: b.color ?? null,
      bgColor: b.bgColor ?? null,
      borderColor: b.borderColor ?? null,
      createdAt: toIso(b.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      name: d.name || "",
      icon: d.icon || "Award",
      description: d.description || "",
      category: d.category || "ROLE",
      tier: Number(d.tier || 0),
      status: d.status || "ACTIVE",
      requirement: d.requirement || "",
      color: d.color ?? undefined,
      bgColor: d.bgColor ?? undefined,
      borderColor: d.borderColor ?? undefined,
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.BADGE_AWARDS]: {
    collection: COLLECTIONS.BADGE_AWARDS,
    getKey: (a) => safeDocId(a.id),
    toDoc: (a) => ({
      id: safeDocId(a.id),
      userId: String(a.userId || ""),
      username: String(a.username || ""),
      badgeId: String(a.badgeId || ""),
      badgeName: String(a.badgeName || ""),
      badgeTier: Number(a.badgeTier || 0),
      grantedById: String(a.grantedById || ""),
      grantedByUsername: String(a.grantedByUsername || ""),
      grantedByRole: String(a.grantedByRole || "ADMIN"),
      grantedAt: toIso(a.grantedAt),
      reason: a.reason ?? null,
      status: a.status || "SUCCESS",
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      userId: d.userId || "",
      username: d.username || "",
      badgeId: d.badgeId || "",
      badgeName: d.badgeName || "",
      badgeTier: Number(d.badgeTier || 0),
      grantedById: d.grantedById || "",
      grantedByUsername: d.grantedByUsername || "",
      grantedByRole: d.grantedByRole || "ADMIN",
      grantedAt: toIso(d.grantedAt),
      reason: d.reason ?? undefined,
      status: d.status || "SUCCESS",
    }),
  },

  [STORAGE_KEYS.DOC_CATEGORIES]: {
    collection: COLLECTIONS.CATEGORIES,
    getKey: (c) => safeDocId(c.id),
    toDoc: (c) => ({
      id: safeDocId(c.id),
      name: String(c.name || ""),
      slug: String(c.slug || slugify(c.name)),
      description: String(c.description || ""),
      icon: String(c.icon || "Book"),
      displayOrder: Number(c.displayOrder || 0),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      name: d.name || "",
      slug: d.slug || id,
      description: d.description || "",
      icon: d.icon || "Book",
      displayOrder: Number(d.displayOrder || 0),
    }),
  },

  [STORAGE_KEYS.DOCUMENTATIONS]: {
    collection: COLLECTIONS.DOCUMENTATIONS,
    getKey: (d) => safeDocId(d.id),
    toDoc: (d) => ({
      id: safeDocId(d.id),
      title: String(d.title || ""),
      slug: String(d.slug || slugify(d.title)),
      categoryId: String(d.categoryId || ""),
      summary: String(d.summary || ""),
      content: String(d.content || ""),
      coverImage: d.coverImage ?? null,
      status: d.status || "PUBLISHED",
      version: String(d.version || "v2.7.0"),
      authorId: String(d.authorId || ""),
      authorName: String(d.authorName || "NightAdmin"),
      authorRole: String(d.authorRole || "SUPER_ADMIN"),
      displayOrder: Number(d.displayOrder || 0),
      steps: Array.isArray(d.steps) ? sanitizeForFirestore(d.steps.slice(0, 50)) : [],
      callouts: Array.isArray(d.callouts)
        ? sanitizeForFirestore(d.callouts.slice(0, 30))
        : [],
      tags: Array.isArray(d.tags) ? d.tags.slice(0, 20) : [],
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
      publishedAt: d.publishedAt ?? null,
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      title: d.title || "",
      slug: d.slug || id,
      categoryId: d.categoryId || "",
      summary: d.summary || "",
      content: d.content || "",
      coverImage: d.coverImage ?? undefined,
      status: d.status || "PUBLISHED",
      version: d.version || "v2.7.0",
      authorId: d.authorId || "",
      authorName: d.authorName || "NightAdmin",
      authorRole: d.authorRole ?? undefined,
      displayOrder: Number(d.displayOrder || 0),
      steps: Array.isArray(d.steps) ? d.steps : [],
      callouts: Array.isArray(d.callouts) ? d.callouts : [],
      tags: Array.isArray(d.tags) ? d.tags : [],
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
      publishedAt: d.publishedAt ?? undefined,
    }),
  },

  [STORAGE_KEYS.DOC_REVISIONS]: {
    collection: COLLECTIONS.DOC_REVISIONS,
    getKey: (rv) => safeDocId(rv.id),
    toDoc: (rv) => ({
      id: safeDocId(rv.id),
      documentationId: String(rv.documentationId || ""),
      version: String(rv.version || "v1.0.0"),
      previousContent: String(rv.previousContent || ""),
      updatedContent: String(rv.updatedContent || ""),
      editorId: String(rv.editorId || ""),
      editorName: String(rv.editorName || ""),
      editorRole: String(rv.editorRole || "ADMIN"),
      revisionNumber: Number(rv.revisionNumber || 1),
      changeNote: rv.changeNote ?? null,
      createdAt: toIso(rv.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      documentationId: d.documentationId || "",
      version: d.version || "v1.0.0",
      previousContent: d.previousContent || "",
      updatedContent: d.updatedContent || "",
      editorId: d.editorId || "",
      editorName: d.editorName || "",
      editorRole: d.editorRole || "ADMIN",
      revisionNumber: Number(d.revisionNumber || 1),
      changeNote: d.changeNote ?? undefined,
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.CHANGELOGS]: {
    collection: COLLECTIONS.CHANGELOGS,
    getKey: (cl) => safeDocId(cl.id),
    toDoc: (cl) => ({
      id: safeDocId(cl.id),
      versionNumber: String(cl.versionNumber || ""),
      releaseTitle: String(cl.releaseTitle || ""),
      releaseDate: String(cl.releaseDate || ""),
      summary: cl.summary ?? null,
      newFeatures: Array.isArray(cl.newFeatures) ? cl.newFeatures.slice(0, 50) : [],
      improvements: Array.isArray(cl.improvements) ? cl.improvements.slice(0, 50) : [],
      bugFixes: Array.isArray(cl.bugFixes) ? cl.bugFixes.slice(0, 50) : [],
      breakingChanges: Array.isArray(cl.breakingChanges)
        ? cl.breakingChanges.slice(0, 30)
        : [],
      createdBy: String(cl.createdBy || "Super Admin"),
      createdAt: toIso(cl.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      versionNumber: d.versionNumber || "",
      releaseTitle: d.releaseTitle || "",
      releaseDate: d.releaseDate || "",
      summary: d.summary ?? undefined,
      newFeatures: Array.isArray(d.newFeatures) ? d.newFeatures : [],
      improvements: Array.isArray(d.improvements) ? d.improvements : [],
      bugFixes: Array.isArray(d.bugFixes) ? d.bugFixes : [],
      breakingChanges: Array.isArray(d.breakingChanges) ? d.breakingChanges : [],
      createdBy: d.createdBy || "Super Admin",
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.SUPPORT_TICKETS]: {
    collection: COLLECTIONS.SUPPORT_TICKETS,
    getKey: (t) => safeDocId(t.id),
    toDoc: (t) => ({
      id: safeDocId(t.id),
      ticketNumber: String(t.ticketNumber || ""),
      userId: String(t.userId || ""),
      username: String(t.username || ""),
      subject: String(t.subject || ""),
      category: String(t.category || "Other"),
      priority: t.priority || "Medium",
      description: String(t.description || ""),
      attachmentUrl: t.attachmentUrl ?? null,
      status: t.status || "OPEN",
      assignedStaffId: t.assignedStaffId ?? null,
      assignedStaffName: t.assignedStaffName ?? null,
      createdAt: toIso(t.createdAt),
      updatedAt: toIso(t.updatedAt),
      resolvedAt: t.resolvedAt ?? null,
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      ticketNumber: d.ticketNumber || "",
      userId: d.userId || "",
      username: d.username || "",
      subject: d.subject || "",
      category: d.category || "Other",
      priority: d.priority || "Medium",
      description: d.description || "",
      attachmentUrl: d.attachmentUrl ?? undefined,
      status: d.status || "OPEN",
      assignedStaffId: d.assignedStaffId ?? undefined,
      assignedStaffName: d.assignedStaffName ?? undefined,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
      resolvedAt: d.resolvedAt ?? undefined,
    }),
  },

  [STORAGE_KEYS.TICKET_MESSAGES]: {
    collection: COLLECTIONS.TICKET_MESSAGES,
    getKey: (m) => safeDocId(m.id),
    toDoc: (m) => ({
      id: safeDocId(m.id),
      ticketId: String(m.ticketId || ""),
      senderId: String(m.senderId || ""),
      senderName: String(m.senderName || ""),
      senderRole: String(m.senderRole || "USER"),
      message: String(m.message || ""),
      attachmentUrl: m.attachmentUrl ?? null,
      createdAt: toIso(m.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      ticketId: d.ticketId || "",
      senderId: d.senderId || "",
      senderName: d.senderName || "",
      senderRole: d.senderRole || "USER",
      message: d.message || "",
      attachmentUrl: d.attachmentUrl ?? undefined,
      createdAt: toIso(d.createdAt),
    }),
  },

  [STORAGE_KEYS.MEDIA_ASSETS]: {
    collection: COLLECTIONS.MEDIA_ASSETS,
    getKey: (m) => safeDocId(m.id),
    toDoc: (m) => ({
      id: safeDocId(m.id),
      ownerId: String(m.ownerId || ""),
      ownerUsername: String(m.ownerUsername || "creator").slice(0, 120),
      storagePath: String(m.storagePath || "").slice(0, 512),
      downloadURL: String(m.downloadURL || ""),
      thumbnailURL: m.thumbnailURL ? String(m.thumbnailURL) : null,
      thumbnailStoragePath: m.thumbnailStoragePath
        ? String(m.thumbnailStoragePath).slice(0, 512)
        : null,
      fileName: String(m.fileName || "file").slice(0, 200),
      fileSize: Number(m.fileSize || 0),
      mimeType: String(m.mimeType || "application/octet-stream").slice(0, 120),
      mediaType: m.mediaType === "image" || m.mediaType === "thumbnail" ? m.mediaType : "video",
      visibility: m.visibility === "private" ? "private" : "public",
      chunkCount: m.chunkCount != null ? Number(m.chunkCount) : null,
      chunkSize: m.chunkSize != null ? Number(m.chunkSize) : null,
      width: m.width != null ? Number(m.width) : null,
      height: m.height != null ? Number(m.height) : null,
      resolution: m.resolution ? String(m.resolution).slice(0, 64) : null,
      aspectRatio: m.aspectRatio ? String(m.aspectRatio).slice(0, 32) : null,
      duration: m.duration != null ? Number(m.duration) : null,
      fingerprint: m.fingerprint ? String(m.fingerprint).slice(0, 240) : null,
      uploadStatus: m.uploadStatus || "COMPLETED",
      deleteError: m.deleteError ? String(m.deleteError).slice(0, 1000) : null,
      createdAt: toIso(m.createdAt),
      updatedAt: toIso(m.updatedAt || m.createdAt),
    }),
    fromDoc: (id, d) => ({
      id: d.id || id,
      ownerId: d.ownerId || "",
      ownerUsername: d.ownerUsername || "creator",
      storagePath: d.storagePath || "",
      downloadURL: d.downloadURL || "",
      thumbnailURL: d.thumbnailURL ?? undefined,
      thumbnailStoragePath: d.thumbnailStoragePath ?? undefined,
      fileName: d.fileName || "file",
      fileSize: Number(d.fileSize || 0),
      mimeType: d.mimeType || "application/octet-stream",
      mediaType: d.mediaType === "image" || d.mediaType === "thumbnail" ? d.mediaType : "video",
      visibility: d.visibility === "private" ? "private" : "public",
      chunkCount: d.chunkCount != null ? Number(d.chunkCount) : undefined,
      chunkSize: d.chunkSize != null ? Number(d.chunkSize) : undefined,
      width: d.width != null ? Number(d.width) : undefined,
      height: d.height != null ? Number(d.height) : undefined,
      resolution: d.resolution ?? undefined,
      aspectRatio: d.aspectRatio ?? undefined,
      duration: d.duration != null ? Number(d.duration) : undefined,
      fingerprint: d.fingerprint ?? undefined,
      uploadStatus: d.uploadStatus || "COMPLETED",
      deleteError: d.deleteError ?? undefined,
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt || d.createdAt),
    }),
  },
};

// Runtime-only diff tracking (never persisted to localStorage/sessionStorage)
const SYNC_SNAPSHOT: Record<string, Map<string, string>> = {};
const SYNC_QUEUE: Record<string, Promise<any>> = {};
const DIRTY_KEYS = new Set<string>();
const IN_FLIGHT_KEYS = new Set<string>();
const LAST_LOCAL_WRITE_AT: Record<string, number> = {};
const LATEST_DATA: Record<string, any> = {};
let firestoreReady = false;
let currentRoleHint: Role = "USER";

export const setFirestoreRoleHint = (role: Role) => {
  currentRoleHint = role;
};

export const isFirestoreReady = () => firestoreReady;

export const isKeyPendingSync = (key: string): boolean => {
  if (DIRTY_KEYS.has(key) || IN_FLIGHT_KEYS.has(key)) return true;
  const lastWrite = LAST_LOCAL_WRITE_AT[key] || 0;
  return Date.now() - lastWrite < 3000;
};

const updateSnapshot = (key: string, items: any) => {
  const mapper = MAPPERS[key];
  if (!mapper) return;
  const map = new Map<string, string>();
  if (mapper.isSingleton) {
    if (items && typeof items === "object") {
      map.set(SITE_SETTINGS_DOC_ID, JSON.stringify(sanitizeForFirestore(mapper.toDoc(items))));
    }
  } else if (Array.isArray(items)) {
    for (const item of items) {
      if (!item) continue;
      map.set(mapper.getKey(item), JSON.stringify(sanitizeForFirestore(mapper.toDoc(item))));
    }
  }
  SYNC_SNAPSHOT[key] = map;
};

function mergeById(listA: any[], listB: any[], getKey: (item: any) => string): any[] {
  const map = new Map<string, any>();
  for (const item of listA) {
    if (item) map.set(getKey(item), item);
  }
  for (const item of listB) {
    if (item) map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

export interface HydrationReport {
  connected: boolean;
  loadedKeys: Set<string>;
  remoteHasCoreSeed: boolean;
  dataByKey: Record<string, any>;
}

async function fetchPublicProfileDirectory(uid?: string, isStaff = false): Promise<any[]> {
  const profilesMap = new Map<string, any>();

  // 1. Always fetch non-PII public creator directory
  try {
    const pubSnap = await getDocs(
      query(collection(firestoreDb, COLLECTIONS.PUBLIC_PROFILES), limit(150))
    );
    for (const docSnap of pubSnap.docs) {
      const d = docSnap.data();
      profilesMap.set(docSnap.id, {
        id: d.uid || docSnap.id,
        email: "",
        username: d.username || d.displayName || "creator",
        role: "USER" as Role,
        isSuspended: Boolean(d.isSuspended),
        emailVerified: true,
        profile: {
          fullName: d.displayName || d.username || "",
          bio: d.bio || "",
          avatarUrl: d.photoURL || "",
          bannerUrl: d.bannerUrl || "",
          location: d.location || "",
          website: d.website || "",
          occupation: d.occupation || "",
          activeBadge: d.activeBadge || "User",
          badges: Array.isArray(d.badges) ? d.badges : ["User"],
          interests: Array.isArray(d.interests) ? d.interests : [],
          instagram: d.socialLinks?.instagram || "",
          twitter: d.socialLinks?.twitter || "",
          linkedin: d.socialLinks?.linkedin || "",
          tiktok: d.socialLinks?.tiktok || "",
          facebook: d.socialLinks?.facebook || "",
          youtube: d.socialLinks?.youtube || "",
          discord: d.socialLinks?.discord || "",
          github: d.socialLinks?.github || "",
        },
        createdAt: toIso(d.createdAt),
        updatedAt: toIso(d.updatedAt || d.createdAt),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COLLECTIONS.PUBLIC_PROFILES);
  }

  // 2. Authenticated user loads own private PII document
  if (uid) {
    try {
      const ownSnap = await getDoc(doc(firestoreDb, COLLECTIONS.USERS, uid));
      if (ownSnap.exists()) {
        const mapped = MAPPERS[STORAGE_KEYS.USERS].fromDoc(ownSnap.id, ownSnap.data());
        profilesMap.set(ownSnap.id, mapped);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${COLLECTIONS.USERS}/${uid}`);
    }
  }

  // 3. Admins may list users collection for User Directory management
  if (isStaff && isAdminRole(currentRoleHint)) {
    try {
      const usersSnap = await getDocs(
        query(collection(firestoreDb, COLLECTIONS.USERS), limit(200))
      );
      for (const docSnap of usersSnap.docs) {
        const mapped = MAPPERS[STORAGE_KEYS.USERS].fromDoc(docSnap.id, docSnap.data());
        profilesMap.set(docSnap.id, mapped);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, COLLECTIONS.USERS);
    }
  }

  return Array.from(profilesMap.values());
}

async function fetchContentCollection(
  key: string,
  uid?: string,
  isStaff = false
): Promise<any[]> {
  const mapper = MAPPERS[key];
  const colRef = collection(firestoreDb, mapper.collection);

  const purgeRemovedLegacySeed = (items: any[]) => {
    const hasSeed = items.some((item) => item?.id === "seed-video-cyberpunk");
    if (hasSeed && key === STORAGE_KEYS.VIDEOS && isStaff) {
      deleteDoc(doc(firestoreDb, COLLECTIONS.VIDEOS, "seed-video-cyberpunk")).catch(() => undefined);
    }
    return items.filter((item) => item?.id !== "seed-video-cyberpunk");
  };

  if (isStaff) {
    try {
      const snap = await getDocs(
        query(colRef, orderBy("createdAt", "desc"), limit(200))
      );
      return purgeRemovedLegacySeed(snap.docs.map((d) => mapper.fromDoc(d.id, d.data())));
    } catch {
      const snap = await getDocs(query(colRef, limit(200)));
      return purgeRemovedLegacySeed(snap.docs.map((d) => mapper.fromDoc(d.id, d.data())));
    }
  }

  const publicItems: any[] = [];
  try {
    const pubSnap = await getDocs(
      query(
        colRef,
        where("visibility", "==", "public"),
        where("approvalStatus", "==", "APPROVED"),
        orderBy("createdAt", "desc"),
        limit(100)
      )
    );
    pubSnap.docs.forEach((d) => publicItems.push(mapper.fromDoc(d.id, d.data())));
  } catch {
    try {
      const fallbackSnap = await getDocs(
        query(
          colRef,
          where("visibility", "==", "public"),
          where("approvalStatus", "==", "APPROVED"),
          limit(100)
        )
      );
      fallbackSnap.docs.forEach((d) => publicItems.push(mapper.fromDoc(d.id, d.data())));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, mapper.collection);
    }
  }

  const ownItems: any[] = [];
  if (uid) {
    try {
      const ownSnap = await getDocs(
        query(colRef, where("userId", "==", uid), limit(100))
      );
      ownSnap.docs.forEach((d) => ownItems.push(mapper.fromDoc(d.id, d.data())));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `${mapper.collection}?userId=${uid}`);
    }
  }

  const merged = purgeRemovedLegacySeed(mergeById(publicItems, ownItems, mapper.getKey));
  return merged.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function hydrateAllFromFirestore(options?: {
  uid?: string | null;
  role?: Role | null;
}): Promise<HydrationReport> {
  const report: HydrationReport = {
    connected: false,
    loadedKeys: new Set<string>(),
    remoteHasCoreSeed: false,
    dataByKey: {},
  };

  if (!isFirebaseConfigured() || isFirestoreQuotaExceeded()) return report;

  const uid = options?.uid ?? auth.currentUser?.uid ?? undefined;
  const role = options?.role ?? currentRoleHint;
  const isStaff = isStaffRole(role);
  if (options?.role) {
    currentRoleHint = options.role;
  }

  let anySuccess = false;

  const safeAssign = (key: string, value: any, markCore = false) => {
    anySuccess = true;
    if (!isKeyPendingSync(key)) {
      report.dataByKey[key] = value;
      report.loadedKeys.add(key);
      updateSnapshot(key, value);
    }
    if (markCore) report.remoteHasCoreSeed = true;
  };

  // Run bounded reads in parallel
  await Promise.all([
    // Site settings singleton
    (async () => {
      try {
        const snap = await getDoc(
          doc(firestoreDb, COLLECTIONS.SITE_SETTINGS, SITE_SETTINGS_DOC_ID)
        );
        anySuccess = true;
        if (snap.exists()) {
          const mapped = MAPPERS[STORAGE_KEYS.SYSTEM_SETTINGS].fromDoc(
            snap.id,
            snap.data()
          );
          safeAssign(STORAGE_KEYS.SYSTEM_SETTINGS, mapped, true);
        }
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.GET,
          `${COLLECTIONS.SITE_SETTINGS}/${SITE_SETTINGS_DOC_ID}`
        );
      }
    })(),

    // Users & Public Profiles
    (async () => {
      const usersList = await fetchPublicProfileDirectory(uid, isStaff);
      if (usersList.length > 0 || uid) {
        safeAssign(STORAGE_KEYS.USERS, usersList, usersList.length > 0);
      }
    })(),

    // Content collections
    (async () => {
      const posts = await fetchContentCollection(STORAGE_KEYS.BLOGS, uid, isStaff);
      safeAssign(STORAGE_KEYS.BLOGS, posts);
    })(),
    (async () => {
      const works = await fetchContentCollection(STORAGE_KEYS.PHOTOS, uid, isStaff);
      safeAssign(STORAGE_KEYS.PHOTOS, works);
    })(),
    (async () => {
      const videos = await fetchContentCollection(STORAGE_KEYS.VIDEOS, uid, isStaff);
      safeAssign(STORAGE_KEYS.VIDEOS, videos);
    })(),

    // Tags (public read)
    (async () => {
      try {
        const snap = await getDocs(query(collection(firestoreDb, COLLECTIONS.TAGS), limit(200)));
        safeAssign(
          STORAGE_KEYS.TAGS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.TAGS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.TAGS);
      }
    })(),

    // Comments (public read, bounded)
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(firestoreDb, COLLECTIONS.COMMENTS), limit(200))
        );
        safeAssign(
          STORAGE_KEYS.COMMENTS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.COMMENTS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.COMMENTS);
      }
    })(),

    // Engagements / Follows
    (async () => {
      try {
        const snap = await getDocs(
          query(
            collection(firestoreDb, COLLECTIONS.ENGAGEMENTS),
            where("type", "==", "follow"),
            limit(300)
          )
        );
        safeAssign(
          STORAGE_KEYS.FOLLOWS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.FOLLOWS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.ENGAGEMENTS);
      }
    })(),

    // Badges & Awards (public read)
    (async () => {
      try {
        const snap = await getDocs(query(collection(firestoreDb, COLLECTIONS.BADGES), limit(100)));
        safeAssign(
          STORAGE_KEYS.BADGES,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.BADGES].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.BADGES);
      }
    })(),
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(firestoreDb, COLLECTIONS.BADGE_AWARDS), limit(200))
        );
        safeAssign(
          STORAGE_KEYS.BADGE_AWARDS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.BADGE_AWARDS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.BADGE_AWARDS);
      }
    })(),

    // Categories, Documentations, Changelogs
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(firestoreDb, COLLECTIONS.CATEGORIES), limit(100))
        );
        safeAssign(
          STORAGE_KEYS.DOC_CATEGORIES,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.DOC_CATEGORIES].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.CATEGORIES);
      }
    })(),
    (async () => {
      try {
        const docQuery = isStaff
          ? query(collection(firestoreDb, COLLECTIONS.DOCUMENTATIONS), limit(100))
          : query(
              collection(firestoreDb, COLLECTIONS.DOCUMENTATIONS),
              where("status", "==", "PUBLISHED"),
              limit(100)
            );
        const snap = await getDocs(docQuery);
        safeAssign(
          STORAGE_KEYS.DOCUMENTATIONS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.DOCUMENTATIONS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.DOCUMENTATIONS);
      }
    })(),
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(firestoreDb, COLLECTIONS.CHANGELOGS), limit(100))
        );
        safeAssign(
          STORAGE_KEYS.CHANGELOGS,
          snap.docs.map((d) => MAPPERS[STORAGE_KEYS.CHANGELOGS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.CHANGELOGS);
      }
    })(),

    // Notifications (strictly recipient-scoped)
    (async () => {
      if (!uid) {
        safeAssign(STORAGE_KEYS.NOTIFICATIONS, []);
        return;
      }
      const list: any[] = [];
      try {
        const ownSnap = await getDocs(
          query(
            collection(firestoreDb, COLLECTIONS.NOTIFICATIONS),
            where("recipientId", "==", uid),
            limit(100)
          )
        );
        ownSnap.docs.forEach((d) =>
          list.push(MAPPERS[STORAGE_KEYS.NOTIFICATIONS].fromDoc(d.id, d.data()))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, COLLECTIONS.NOTIFICATIONS);
      }
      if (isStaff) {
        try {
          const adminSnap = await getDocs(
            query(
              collection(firestoreDb, COLLECTIONS.NOTIFICATIONS),
              where("recipientId", "==", "admin"),
              limit(100)
            )
          );
          adminSnap.docs.forEach((d) =>
            list.push(MAPPERS[STORAGE_KEYS.NOTIFICATIONS].fromDoc(d.id, d.data()))
          );
        } catch {
          // Optional admin feed
        }
      }
      const merged = mergeById([], list, (n) => n.id).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      safeAssign(STORAGE_KEYS.NOTIFICATIONS, merged);
    })(),

    // Staff-only collections (revisions, reports, activity logs)
    ...(isStaff
      ? [
          (async () => {
            try {
              const snap = await getDocs(
                query(collection(firestoreDb, COLLECTIONS.DOC_REVISIONS), limit(100))
              );
              safeAssign(
                STORAGE_KEYS.DOC_REVISIONS,
                snap.docs.map((d) =>
                  MAPPERS[STORAGE_KEYS.DOC_REVISIONS].fromDoc(d.id, d.data())
                )
              );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, COLLECTIONS.DOC_REVISIONS);
            }
          })(),
          (async () => {
            try {
              const snap = await getDocs(
                query(collection(firestoreDb, COLLECTIONS.REPORTS), limit(150))
              );
              safeAssign(
                STORAGE_KEYS.REPORTS,
                snap.docs.map((d) => MAPPERS[STORAGE_KEYS.REPORTS].fromDoc(d.id, d.data()))
              );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, COLLECTIONS.REPORTS);
            }
          })(),
          (async () => {
            try {
              const snap = await getDocs(
                query(collection(firestoreDb, COLLECTIONS.ACTIVITY_LOGS), limit(150))
              );
              safeAssign(
                STORAGE_KEYS.LOGS,
                snap.docs.map((d) => MAPPERS[STORAGE_KEYS.LOGS].fromDoc(d.id, d.data()))
              );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, COLLECTIONS.ACTIVITY_LOGS);
            }
          })(),
        ]
      : []),

    // Support Tickets (owner-scoped or staff)
    ...(uid
      ? [
          (async () => {
            try {
              const tQuery = isStaff
                ? query(collection(firestoreDb, COLLECTIONS.SUPPORT_TICKETS), limit(150))
                : query(
                    collection(firestoreDb, COLLECTIONS.SUPPORT_TICKETS),
                    where("userId", "==", uid),
                    limit(50)
                  );
              const snap = await getDocs(tQuery);
              safeAssign(
                STORAGE_KEYS.SUPPORT_TICKETS,
                snap.docs.map((d) =>
                  MAPPERS[STORAGE_KEYS.SUPPORT_TICKETS].fromDoc(d.id, d.data())
                )
              );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, COLLECTIONS.SUPPORT_TICKETS);
            }
          })(),
        ]
      : []),
    // Media Library Assets (owner-scoped or staff)
    ...(uid
      ? [
          (async () => {
            try {
              const mQuery = isStaff
                ? query(collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS), limit(200))
                : query(
                    collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS),
                    where("ownerId", "==", uid),
                    limit(200)
                  );
              const snap = await getDocs(mQuery);
              safeAssign(
                STORAGE_KEYS.MEDIA_ASSETS,
                snap.docs.map((d) =>
                  MAPPERS[STORAGE_KEYS.MEDIA_ASSETS].fromDoc(d.id, d.data())
                )
              );
            } catch (err) {
              handleFirestoreError(err, OperationType.LIST, COLLECTIONS.MEDIA_ASSETS);
            }
          })(),
        ]
      : []),
  ]);

  report.connected = anySuccess;
  firestoreReady = anySuccess;
  return report;
}

function canClientWriteKey(key: string): boolean {
  const fbUser = auth.currentUser;
  if (!fbUser) return false;
  const isStaff = isStaffRole(currentRoleHint);
  const isAdmin = isAdminRole(currentRoleHint);

  if (
    key === STORAGE_KEYS.SYSTEM_SETTINGS ||
    key === STORAGE_KEYS.BADGES ||
    key === STORAGE_KEYS.DOC_CATEGORIES ||
    key === STORAGE_KEYS.DOCUMENTATIONS ||
    key === STORAGE_KEYS.DOC_REVISIONS ||
    key === STORAGE_KEYS.CHANGELOGS
  ) {
    return isAdmin;
  }
  if (key === STORAGE_KEYS.LOGS || key === STORAGE_KEYS.BADGE_AWARDS) {
    return isStaff;
  }
  return true;
}

async function mirrorContentMetadata(
  mapper: Mapper,
  docId: string,
  payload: Record<string, any>
) {
  if (!mapper.contentType) return;
  try {
    await setDoc(
      doc(firestoreDb, COLLECTIONS.VISIBILITY_SETTINGS, docId),
      {
        contentId: docId,
        contentType: mapper.contentType,
        ownerId: payload.userId,
        visibility: payload.visibility,
        engagement: payload.engagement,
        updatedAt: payload.updatedAt,
      },
      { merge: true }
    );
  } catch {
    // Non-blocking mirror doc
  }

  try {
    if (
      payload.approvalStatus === "PENDING" ||
      payload.approvalStatus === "APPROVED" ||
      payload.approvalStatus === "REJECTED" ||
      payload.approvalStatus === "REVISION"
    ) {
      await setDoc(
        doc(firestoreDb, COLLECTIONS.APPROVALS, docId),
        {
          id: docId,
          contentId: docId,
          contentType: mapper.contentType,
          ownerId: payload.userId,
          status: payload.approvalStatus,
          reviewedBy: isStaffRole(currentRoleHint) ? auth.currentUser?.uid || null : null,
          reason: payload.rejectReason ?? null,
          createdAt: payload.createdAt,
          updatedAt: payload.updatedAt,
        },
        { merge: true }
      );
    }
  } catch {
    // Non-blocking mirror doc
  }
}

async function syncKeyToFirestoreNow(
  key: string,
  data: any
): Promise<{ ok: boolean; error?: string }> {
  if (!isFirebaseConfigured()) {
    return { ok: false, error: "Firebase belum dikonfigurasi." };
  }
  const mapper = MAPPERS[key];
  if (!mapper) return { ok: true };

  if (!auth.currentUser) {
    return { ok: false, error: "Silakan login dengan akun Firebase terlebih dahulu." };
  }

  if (!canClientWriteKey(key)) {
    // Quietly skip client sync for admin-only collections when signed in as standard user
    DIRTY_KEYS.delete(key);
    return { ok: true };
  }

  IN_FLIGHT_KEYS.add(key);
  try {
    const prevMap = SYNC_SNAPSHOT[key] || new Map<string, string>();
    const nextMap = new Map<string, string>();

    if (mapper.isSingleton) {
      if (!data || typeof data !== "object") return { ok: true };
      const docId = mapper.singletonId || SITE_SETTINGS_DOC_ID;
      const payload = sanitizeForFirestore(mapper.toDoc(data));
      const serialized = JSON.stringify(payload);
      nextMap.set(docId, serialized);
      if (prevMap.get(docId) !== serialized) {
        try {
          await setDoc(doc(firestoreDb, mapper.collection, docId), payload, {
            merge: true,
          });
          SYNC_SNAPSHOT[key] = nextMap;
        } catch (err: any) {
          handleFirestoreError(err, OperationType.WRITE, `${mapper.collection}/${docId}`);
          return { ok: false, error: err?.message || `Gagal menyimpan ${mapper.collection}` };
        }
      }
      DIRTY_KEYS.delete(key);
      return { ok: true };
    }

    if (!Array.isArray(data)) return { ok: true };

    const toUpsert: { id: string; payload: Record<string, any> }[] = [];
    for (const item of data) {
      if (!item) continue;
      const docId = mapper.getKey(item);
      const payload = sanitizeForFirestore(mapper.toDoc(item));
      const serialized = JSON.stringify(payload);
      nextMap.set(docId, serialized);
      if (prevMap.get(docId) !== serialized) {
        toUpsert.push({ id: docId, payload });
      }
    }

    const removedIds: string[] = [];
    prevMap.forEach((_, docId) => {
      if (!nextMap.has(docId)) {
        removedIds.push(docId);
      }
    });

    if (toUpsert.length === 0 && removedIds.length === 0) {
      DIRTY_KEYS.delete(key);
      return { ok: true };
    }

    // Write in safe Firestore batches (max 400 ops per batch)
    const uid = auth.currentUser.uid;
    const isAdmin = isAdminRole(currentRoleHint);
    const isStaff = isStaffRole(currentRoleHint);

    for (let i = 0; i < toUpsert.length; i += 200) {
      const chunk = toUpsert.slice(i, i + 200);
      const batch = writeBatch(firestoreDb);
      let ops = 0;
      for (const entry of chunk) {
        // Security hygiene: never attempt writing other users' docs if non-admin
        if (
          key === STORAGE_KEYS.USERS &&
          !isAdmin &&
          entry.id !== uid
        ) {
          continue;
        }
        if (mapper.contentType && !entry.payload.userId) {
          entry.payload.userId = uid;
        }
        if (
          mapper.contentType &&
          !isStaff &&
          entry.payload.userId !== uid
        ) {
          continue;
        }

        if (key === STORAGE_KEYS.USERS) {
          // Never allow generic profile sync to mutate role or createdAt;
          // role changes happen strictly via updateUserRoleInFirestore (Super Admin only).
          // Use batch.update so this can never trigger an incomplete create without required fields.
          const { role: _ignoredRole, createdAt: _ignoredCreatedAt, ...safeUserFields } = entry.payload;
          const userUpdateFields = !isAdmin
            ? (() => {
                const {
                  accountStatus: _ignoredStatus,
                  isSuspended: _ignoredSuspended,
                  ...ownerSafeFields
                } = safeUserFields;
                return ownerSafeFields;
              })()
            : safeUserFields;
          batch.update(doc(firestoreDb, mapper.collection, entry.id), userUpdateFields);
        } else if (key === STORAGE_KEYS.NOTIFICATIONS && prevMap.has(entry.id) && !isStaff) {
          // Non-staff notification updates only allow changing 'isRead'
          batch.update(doc(firestoreDb, mapper.collection, entry.id), {
            isRead: Boolean(entry.payload.isRead),
          });
        } else {
          batch.set(doc(firestoreDb, mapper.collection, entry.id), entry.payload, {
            merge: true,
          });
        }
        ops++;

        // Keep public_profiles synchronized when user profile changes
        if (key === STORAGE_KEYS.USERS && (entry.id === uid || isAdmin)) {
          const p = entry.payload.profile || {};
          batch.set(
            doc(firestoreDb, COLLECTIONS.PUBLIC_PROFILES, entry.id),
            {
              uid: entry.id,
              username: entry.payload.username || "creator",
              displayName: entry.payload.displayName || entry.payload.username || "Creator",
              photoURL: entry.payload.photoURL || p.avatarUrl || "",
              bannerUrl: p.bannerUrl || "",
              bio: entry.payload.bio || p.bio || "",
              location: p.location || "",
              website: p.website || "",
              occupation: p.occupation || "",
              activeBadge: p.activeBadge || "User",
              badges: Array.isArray(p.badges) ? p.badges.slice(0, 30) : ["User"],
              interests: Array.isArray(p.interests) ? p.interests.slice(0, 25) : [],
              socialLinks: {
                instagram: p.instagram || "",
                twitter: p.twitter || "",
                linkedin: p.linkedin || "",
                tiktok: p.tiktok || "",
                facebook: p.facebook || "",
                youtube: p.youtube || "",
                discord: p.discord || "",
                github: p.github || "",
              },
              isSuspended: Boolean(entry.payload.isSuspended),
              createdAt: entry.payload.createdAt,
              updatedAt: entry.payload.updatedAt,
            },
            { merge: true }
          );
          ops++;
        }
      }

      if (ops > 0) {
        try {
          await batch.commit();
        } catch (err: any) {
          const firstId = chunk[0]?.id;
          handleFirestoreError(
            err,
            OperationType.WRITE,
            firstId ? `${mapper.collection}/${firstId}` : mapper.collection
          );
          return { ok: false, error: err?.message || `Gagal menyimpan ke ${mapper.collection}` };
        }
      }

      if (mapper.contentType) {
        for (const entry of chunk) {
          if (isStaff || entry.payload.userId === uid) {
            await mirrorContentMetadata(mapper, entry.id, entry.payload);
          }
        }
      }
    }

    for (const removedId of removedIds) {
      if (key === STORAGE_KEYS.USERS && !isAdmin) continue;
      if (key === STORAGE_KEYS.TAGS && !isStaff) continue;
      if (key === STORAGE_KEYS.NOTIFICATIONS && !isStaff) {
        try {
          const prevRaw = prevMap.get(removedId);
          const prevParsed = prevRaw ? JSON.parse(prevRaw) : null;
          if (prevParsed?.recipientId && prevParsed.recipientId !== uid) continue;
        } catch {
          // Ignore parse error
        }
      }
      try {
        await deleteDoc(doc(firestoreDb, mapper.collection, removedId));
        if (mapper.contentType) {
          deleteDoc(doc(firestoreDb, COLLECTIONS.VISIBILITY_SETTINGS, removedId)).catch(
            () => undefined
          );
        }
      } catch (err: any) {
        handleFirestoreError(err, OperationType.DELETE, `${mapper.collection}/${removedId}`);
      }
    }

    SYNC_SNAPSHOT[key] = nextMap;
    DIRTY_KEYS.delete(key);
    return { ok: true };
  } finally {
    IN_FLIGHT_KEYS.delete(key);
  }
}

export async function pushInitialSnapshotToFirestore(
  cache: Record<string, any>
): Promise<void> {
  if (!firestoreReady || !auth.currentUser) return;
  const isAdmin = isAdminRole(currentRoleHint);
  if (!isAdmin) return;

  const adminSeedKeys = [
    STORAGE_KEYS.SYSTEM_SETTINGS,
    STORAGE_KEYS.BADGES,
    STORAGE_KEYS.DOC_CATEGORIES,
    STORAGE_KEYS.DOCUMENTATIONS,
    STORAGE_KEYS.CHANGELOGS,
    STORAGE_KEYS.TAGS,
  ];

  for (const key of adminSeedKeys) {
    if (cache[key] !== undefined && !(SYNC_SNAPSHOT[key]?.size > 0)) {
      await syncKeyToFirestoreNow(key, cache[key]);
    }
  }
}

export function scheduleFirestoreSync(key: string, data: any): void {
  if (!MAPPERS[key]) return;
  LATEST_DATA[key] = data;
  DIRTY_KEYS.add(key);
  LAST_LOCAL_WRITE_AT[key] = Date.now();
  if (!firestoreReady || !isFirebaseConfigured() || !auth.currentUser) return;
  const prevChain = SYNC_QUEUE[key] || Promise.resolve();
  SYNC_QUEUE[key] = prevChain
    .catch(() => undefined)
    .then(() => syncKeyToFirestoreNow(key, data));
}

export async function flushFirestoreSync(
  keys?: string[],
  cacheRef?: Record<string, any>
): Promise<{ ok: boolean; error?: string }> {
  if (!isFirebaseConfigured()) {
    return { ok: false, error: "Firebase belum dikonfigurasi." };
  }
  if (!auth.currentUser) {
    return {
      ok: false,
      error: "Perubahan membutuhkan sesi login Firebase Authentication aktif.",
    };
  }

  const targetKeys =
    keys && keys.length > 0
      ? keys.filter((k) => Boolean(MAPPERS[k]))
      : Object.keys(MAPPERS).filter((k) => DIRTY_KEYS.has(k) || Boolean(SYNC_QUEUE[k]));

  let firstError: string | undefined;

  for (const key of targetKeys) {
    if (SYNC_QUEUE[key]) {
      try {
        const queuedRes = await SYNC_QUEUE[key];
        if (queuedRes && queuedRes.ok === false && !firstError) {
          firstError = queuedRes.error;
        }
      } catch (err: any) {
        if (!firstError) firstError = err?.message || "Sync error";
      }
    }

    const latest = cacheRef?.[key] !== undefined ? cacheRef[key] : LATEST_DATA[key];
    if (latest !== undefined && DIRTY_KEYS.has(key)) {
      const res = await syncKeyToFirestoreNow(key, latest);
      if (!res.ok && !firstError) {
        firstError = res.error;
      }
    }
  }

  if (firstError) {
    return { ok: false, error: firstError };
  }
  return { ok: true };
}

/**
 * Bounded Firestore realtime listeners (onSnapshot) with direct in-memory cache updates
 * and guaranteed cleanup to prevent read amplification, duplicate listeners, and memory leaks.
 */
export function subscribeToFirestoreRealtime(
  onChange: (collectionKey: string, mappedData?: any) => void,
  options?: { uid?: string | null; role?: Role | null }
): Unsubscribe {
  if (!isFirebaseConfigured() || isFirestoreQuotaExceeded()) {
    return () => undefined;
  }

  const unsubscribers: Unsubscribe[] = [];
  let tornDown = false;
  const uid = options?.uid ?? auth.currentUser?.uid ?? undefined;
  const role = options?.role ?? currentRoleHint;
  const isStaff = isStaffRole(role);

  const teardownAll = () => {
    if (tornDown) return;
    tornDown = true;
    for (const unsub of unsubscribers) {
      try {
        unsub();
      } catch {
        // Ignore already-detached listener
      }
    }
    unsubscribers.length = 0;
  };

  const attach = (unsub: Unsubscribe) => {
    unsubscribers.push(unsub);
  };

  const handleListenerError = (err: unknown, op: OperationType, path: string) => {
    handleFirestoreError(err, op, path);
    if (isQuotaExceededError(err)) {
      teardownAll();
    }
  };

  // Global site settings (logo, favicon, hero, upload limits, approval toggles)
  attach(
    onSnapshot(
      doc(firestoreDb, COLLECTIONS.SITE_SETTINGS, SITE_SETTINGS_DOC_ID),
      (snap) => {
        if (!snap.exists()) return;
        const mapped = MAPPERS[STORAGE_KEYS.SYSTEM_SETTINGS].fromDoc(snap.id, snap.data());
        updateSnapshot(STORAGE_KEYS.SYSTEM_SETTINGS, mapped);
        onChange(STORAGE_KEYS.SYSTEM_SETTINGS, mapped);
      },
      (err) =>
        handleListenerError(
          err,
          OperationType.GET,
          `${COLLECTIONS.SITE_SETTINGS}/${SITE_SETTINGS_DOC_ID}`
        )
    )
  );

  // Public explore feed listeners (posts, works, videos) — push directly into cache (zero extra getDocs!)
  const contentEntries: { key: string; col: string }[] = [
    { key: STORAGE_KEYS.BLOGS, col: COLLECTIONS.POSTS },
    { key: STORAGE_KEYS.PHOTOS, col: COLLECTIONS.WORKS },
    { key: STORAGE_KEYS.VIDEOS, col: COLLECTIONS.VIDEOS },
  ];

  for (const entry of contentEntries) {
    const qRef = isStaff
      ? query(collection(firestoreDb, entry.col), limit(100))
      : query(
          collection(firestoreDb, entry.col),
          where("visibility", "==", "public"),
          where("approvalStatus", "==", "APPROVED"),
          limit(60)
        );
    attach(
      onSnapshot(
        qRef,
        (snap) => {
          const items = snap.docs.map((d) => MAPPERS[entry.key].fromDoc(d.id, d.data()));
          updateSnapshot(entry.key, items);
          onChange(entry.key, items);
        },
        (err) => handleListenerError(err, OperationType.LIST, entry.col)
      )
    );
  }

  // Comments realtime listener (bounded, direct push)
  attach(
    onSnapshot(
      query(collection(firestoreDb, COLLECTIONS.COMMENTS), limit(60)),
      (snap) => {
        const items = snap.docs.map((d) => MAPPERS[STORAGE_KEYS.COMMENTS].fromDoc(d.id, d.data()));
        updateSnapshot(STORAGE_KEYS.COMMENTS, items);
        onChange(STORAGE_KEYS.COMMENTS, items);
      },
      (err) => handleListenerError(err, OperationType.LIST, COLLECTIONS.COMMENTS)
    )
  );

  // Recipient-scoped notifications listener
  if (uid) {
    const ownNotifItems = new Map<string, any>();
    const adminNotifItems = new Map<string, any>();
    const emitMergedNotifications = () => {
      const merged = mergeById(
        Array.from(ownNotifItems.values()),
        Array.from(adminNotifItems.values()),
        (n) => n.id
      ).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      updateSnapshot(STORAGE_KEYS.NOTIFICATIONS, merged);
      onChange(STORAGE_KEYS.NOTIFICATIONS, merged);
    };

    attach(
      onSnapshot(
        query(
          collection(firestoreDb, COLLECTIONS.NOTIFICATIONS),
          where("recipientId", "==", uid),
          limit(50)
        ),
        (snap) => {
          ownNotifItems.clear();
          snap.docs.forEach((d) => {
            const mapped = MAPPERS[STORAGE_KEYS.NOTIFICATIONS].fromDoc(d.id, d.data());
            ownNotifItems.set(d.id, mapped);
          });
          emitMergedNotifications();
        },
        (err) => handleListenerError(err, OperationType.LIST, COLLECTIONS.NOTIFICATIONS)
      )
    );
    if (isStaff) {
      attach(
        onSnapshot(
          query(
            collection(firestoreDb, COLLECTIONS.NOTIFICATIONS),
            where("recipientId", "==", "admin"),
            limit(40)
          ),
          (snap) => {
            adminNotifItems.clear();
            snap.docs.forEach((d) => {
              const mapped = MAPPERS[STORAGE_KEYS.NOTIFICATIONS].fromDoc(d.id, d.data());
              adminNotifItems.set(d.id, mapped);
            });
            emitMergedNotifications();
          },
          (err) => {
            if (isQuotaExceededError(err)) {
              handleListenerError(err, OperationType.LIST, COLLECTIONS.NOTIFICATIONS);
            }
          }
        )
      );
    }

    // Media Library realtime listener (owner-scoped or staff, direct push)
    const mediaQuery = isStaff
      ? query(collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS), limit(100))
      : query(
          collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS),
          where("ownerId", "==", uid),
          limit(100)
        );
    attach(
      onSnapshot(
        mediaQuery,
        (snap) => {
          const items = snap.docs.map((d) =>
            MAPPERS[STORAGE_KEYS.MEDIA_ASSETS].fromDoc(d.id, d.data())
          );
          updateSnapshot(STORAGE_KEYS.MEDIA_ASSETS, items);
          onChange(STORAGE_KEYS.MEDIA_ASSETS, items);
        },
        (err) => handleListenerError(err, OperationType.LIST, COLLECTIONS.MEDIA_ASSETS)
      )
    );
  }

  return teardownAll;
}

export const MAX_COMMENT_LENGTH = 2000;

function sanitizePhotoUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("firestore-media://")
  ) {
    return trimmed.slice(0, 190000);
  }
  return "";
}

function generateCommentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `cmt_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  }
  return `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Subscribes in real-time to comments for a single content item via Firestore `onSnapshot`.
 */
export function subscribeContentComments(
  contentId: string,
  onData: (comments: any[]) => void,
  onError?: (err: any) => void
): Unsubscribe {
  if (!isFirebaseConfigured || !contentId) {
    onData([]);
    return () => undefined;
  }
  const q = query(
    collection(firestoreDb, COLLECTIONS.COMMENTS),
    where("contentId", "==", String(contentId).slice(0, 128)),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => MAPPERS[STORAGE_KEYS.COMMENTS].fromDoc(d.id, d.data()))
        .filter((c) => c.status !== "DELETED" && c.status !== "HIDDEN")
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
      onData(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, COLLECTIONS.COMMENTS);
      onError?.(err);
    }
  );
}

/**
 * Creates a comment document strictly owned by `auth.currentUser.uid`.
 */
export async function createFirestoreComment(params: {
  contentId: string;
  contentType: "blog" | "photo" | "video";
  username: string;
  userPhoto?: string | null;
  userRole?: string | null;
  text: string;
}): Promise<{ ok: boolean; comment?: any; error?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    return { ok: false, error: "Silakan login terlebih dahulu untuk menambahkan komentar." };
  }
  const cleanContentId = safeDocId(params.contentId || "");
  if (!cleanContentId) {
    return { ok: false, error: "ID konten tidak valid." };
  }
  const trimmed = String(params.text || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Komentar tidak boleh kosong." };
  }
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.` };
  }

  const now = new Date().toISOString();
  const commentId = generateCommentId();
  const uname = String(params.username || currentUser.displayName || "Creator").trim().slice(0, 120);
  const photo = sanitizePhotoUrl(params.userPhoto || currentUser.photoURL);
  const roleLabel = String(params.userRole || "USER").trim().slice(0, 40);

  const payload = sanitizeForFirestore({
    id: commentId,
    contentId: cleanContentId,
    contentType: params.contentType,
    userId: currentUser.uid,
    username: uname,
    userName: uname,
    userPhoto: photo,
    userRole: roleLabel,
    commentText: trimmed,
    message: trimmed,
    isEdited: false,
    status: "ACTIVE",
    createdAt: now,
    updatedAt: now,
  });

  try {
    await setDoc(doc(firestoreDb, COLLECTIONS.COMMENTS, commentId), payload);
    return {
      ok: true,
      comment: MAPPERS[STORAGE_KEYS.COMMENTS].fromDoc(commentId, payload),
    };
  } catch (err: any) {
    handleFirestoreError(err, OperationType.CREATE, `${COLLECTIONS.COMMENTS}/${commentId}`);
    return {
      ok: false,
      error:
        err?.code === "permission-denied"
          ? "Izin ditolak saat menyimpan komentar. Pastikan akun Anda sudah login."
          : err?.message || "Gagal menyimpan komentar ke database.",
    };
  }
}

/**
 * Updates only the caller's own comment (enforced both client-side and in Firestore rules).
 */
export async function updateFirestoreComment(params: {
  commentId: string;
  ownerUserId: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    return { ok: false, error: "Silakan login terlebih dahulu." };
  }
  if (currentUser.uid !== params.ownerUserId) {
    return { ok: false, error: "Anda hanya dapat mengedit komentar milik sendiri." };
  }
  const cleanId = safeDocId(params.commentId || "");
  if (!cleanId) {
    return { ok: false, error: "ID komentar tidak valid." };
  }
  const trimmed = String(params.text || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Komentar tidak boleh kosong." };
  }
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    return { ok: false, error: `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.` };
  }

  try {
    await updateDoc(doc(firestoreDb, COLLECTIONS.COMMENTS, cleanId), {
      message: trimmed,
      commentText: trimmed,
      isEdited: true,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true };
  } catch (err: any) {
    handleFirestoreError(err, OperationType.UPDATE, `${COLLECTIONS.COMMENTS}/${cleanId}`);
    return {
      ok: false,
      error:
        err?.code === "permission-denied"
          ? "Anda tidak memiliki izin untuk mengedit komentar ini."
          : err?.message || "Gagal memperbarui komentar.",
    };
  }
}

/**
 * Permanently deletes only the caller's own comment (enforced in Firestore rules).
 */
export async function deleteFirestoreComment(params: {
  commentId: string;
  ownerUserId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    return { ok: false, error: "Silakan login terlebih dahulu." };
  }
  if (currentUser.uid !== params.ownerUserId) {
    return { ok: false, error: "Anda hanya dapat menghapus komentar milik sendiri." };
  }
  const cleanId = safeDocId(params.commentId || "");
  if (!cleanId) {
    return { ok: false, error: "ID komentar tidak valid." };
  }

  try {
    await deleteDoc(doc(firestoreDb, COLLECTIONS.COMMENTS, cleanId));
    return { ok: true };
  } catch (err: any) {
    handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.COMMENTS}/${cleanId}`);
    return {
      ok: false,
      error:
        err?.code === "permission-denied"
          ? "Anda tidak memiliki izin untuk menghapus komentar ini."
          : err?.message || "Gagal menghapus komentar.",
    };
  }
}

/**
 * Queries Firestore directly for all content matching a tag while strictly respecting visibility & role access.
 */
export async function fetchContentByTag(
  rawTag: string,
  currentUserId?: string | null,
  isStaff = false
): Promise<{ type: "blog" | "photo" | "video"; item: any }[]> {
  const needle = String(rawTag || "")
    .trim()
    .replace(/^#/, "")
    .toLowerCase();
  if (!needle || !isFirebaseConfigured) return [];

  const matchesTag = (tags: unknown): boolean => {
    if (!Array.isArray(tags)) return false;
    return tags.some(
      (t) =>
        typeof t === "string" &&
        t.trim().replace(/^#/, "").toLowerCase() === needle
    );
  };

  const canView = (entry: any): boolean => {
    const isPublic = entry.visibility !== "private" && entry.approvalStatus === "APPROVED";
    const isOwn = Boolean(currentUserId && entry.userId === currentUserId);
    return isPublic || isOwn || isStaff;
  };

  const queryCollection = async (
    colName: string,
    storageKey: string,
    type: "blog" | "photo" | "video"
  ): Promise<{ type: "blog" | "photo" | "video"; item: any }[]> => {
    const docMap = new Map<string, any>();

    try {
      const publicSnap = await getDocs(
        query(
          collection(firestoreDb, colName),
          where("visibility", "==", "public"),
          where("approvalStatus", "==", "APPROVED"),
          limit(120)
        )
      );
      publicSnap.docs.forEach((d) => docMap.set(d.id, d.data()));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }

    if (currentUserId) {
      try {
        const ownSnap = await getDocs(
          query(
            collection(firestoreDb, colName),
            where("userId", "==", currentUserId),
            limit(80)
          )
        );
        ownSnap.docs.forEach((d) => docMap.set(d.id, d.data()));
      } catch {
        // Ignore optional own-doc fetch error
      }
    }

    if (isStaff) {
      try {
        const staffSnap = await getDocs(query(collection(firestoreDb, colName), limit(120)));
        staffSnap.docs.forEach((d) => docMap.set(d.id, d.data()));
      } catch {
        // Ignore optional staff fetch error
      }
    }

    const mapper = MAPPERS[storageKey];
    const results: { type: "blog" | "photo" | "video"; item: any }[] = [];
    for (const [id, raw] of docMap.entries()) {
      if (!canView(raw)) continue;
      if (!matchesTag(raw.tags)) continue;
      const mapped = mapper.fromDoc(id, raw);
      results.push({ type, item: { ...mapped, itemType: type, type } });
    }
    return results;
  };

  const [photos, videos, blogs] = await Promise.all([
    queryCollection(COLLECTIONS.WORKS, STORAGE_KEYS.PHOTOS, "photo"),
    queryCollection(COLLECTIONS.VIDEOS, STORAGE_KEYS.VIDEOS, "video"),
    queryCollection(COLLECTIONS.POSTS, STORAGE_KEYS.BLOGS, "blog"),
  ]);

  return [...photos, ...videos, ...blogs].sort(
    (a, b) =>
      new Date(b.item.createdAt || 0).getTime() - new Date(a.item.createdAt || 0).getTime()
  );
}
