/**
 * NightVerse Legacy Table -> Firestore Collection Migration Map
 *
 * Skrip utilitas & dokumentasi pemetaan data dari export JSON Supabase lama
 * ke koleksi Firebase Firestore baru. Jalankan hanya dari lingkungan tepercaya
 * dengan autentikasi Admin/Super Admin.
 */

export const SUPABASE_TO_FIRESTORE_COLLECTION_MAP = {
  users: "users",
  system_settings: "site_settings",
  blogs: "posts",
  photos: "works",
  videos: "videos",
  tags: "tags",
  comments: "comments",
  follows: "engagements",
  notifications: "notifications",
  reports: "reports",
  logs: "activity_logs",
  badges: "badges",
  badge_awards: "badge_awards",
  doc_categories: "categories",
  documentations: "documentations",
  doc_revisions: "doc_revisions",
  changelogs: "changelogs",
  support_tickets: "support_tickets",
  ticket_messages: "ticket_messages",
} as const;

export function mapLegacyContentRow(row: Record<string, any>) {
  return {
    id: String(row.id),
    userId: String(row.user_id || ""),
    authorName: String(row.author_name || "Creator"),
    authorAvatar: String(row.author_avatar || ""),
    title: String(row.title || "Untitled"),
    slug: String(row.title || "untitled")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, ""),
    description: String(row.description || ""),
    content: String(row.content || ""),
    thumbnail: String(row.thumbnail_url || row.url || ""),
    thumbnailUrl: String(row.thumbnail_url || row.url || ""),
    tags: Array.isArray(row.tags) ? row.tags.slice(0, 30) : [],
    engagement: row.engagement === "muted" || row.allow_comments === false ? "muted" : "open",
    allowComments: row.engagement !== "muted" && row.allow_comments !== false,
    visibility: row.visibility === "private" ? "private" : "public",
    approvalStatus: row.status || "PENDING",
    status: row.status || "PENDING",
    views: Number(row.views || 0),
    likesCount: Number(row.likes_count || 0),
    likedBy: Array.isArray(row.liked_by) ? row.liked_by : [],
    favoritesCount: Number(row.favorites_count || 0),
    favoritedBy: Array.isArray(row.favorited_by) ? row.favorited_by : [],
    bookmarksCount: Number(row.bookmarks_count || 0),
    bookmarkedBy: Array.isArray(row.bookmarked_by) ? row.bookmarked_by : [],
    sharesCount: Number(row.shares_count || 0),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}
