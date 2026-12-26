# NightVerse Firestore Schema & Migration Guide

Database Utama: **Google Cloud Firestore** (`ai-studio-713782b1-ac3d-40e0-aa0a-26a5d7633311`)
Project ID: `charged-drive-zpnh2`

> **Catatan**: Seluruh tabel SQL Supabase (`schema.sql`) telah diarsipkan dan **tidak lagi digunakan secara aktif** oleh aplikasi NightVerse.

## Daftar Koleksi Firestore

| Koleksi Firestore | Tabel SQL Lama | Fungsi Utama | Akses Baca | Akses Tulis |
|---|---|---|---|---|
| `users/{uid}` | `users` | Data privat akun & PII (`role`: `user` \| `admin` \| `super_admin`, default `user` saat Google Login) | Owner / Admin | Owner (tanpa ubah role/status) / Admin (tanpa ubah role) / Super Admin (ubah role) |
| `public_profiles/{uid}` | `users` (non-PII) | Profil publik direktori kreator & Author Card | Publik | Owner / Admin |
| `admins/{uid}` | *(baru)* | Opsional registry arsip (tidak digunakan untuk otorisasi role) | Owner / Admin | Tidak ditulis dari client |
| `user_settings/{uid}` | *(baru)* | Preferensi tema & notifikasi per pengguna | Owner / Admin | Owner / Admin |
| `posts/{postId}` | `blogs` | Konten blog / tulisan | Publik jika `public` + `APPROVED`, selainnya Owner / Staff | Owner (tervalidasi approval toggle) / Staff |
| `works/{workId}` | `photos` | Konten karya / fotografi | Publik jika `public` + `APPROVED`, selainnya Owner / Staff | Owner / Staff |
| `videos/{videoId}` | `videos` | Konten video + array `videoUrls` multi embed eksternal | Publik jika `public` + `APPROVED`, selainnya Owner / Staff | Owner / Staff |
| `comments/{commentId}` | `comments` | Komentar terhubung ke `contentId` & `userId` | Publik | Login (verified) / Owner & Staff untuk edit/hapus |
| `engagements/{engagementId}` | `follows` + likes | Relasi like, favorite, bookmark, follow | Publik / Authenticated | Owner (`userId == auth.uid`) |
| `visibility_settings/{contentId}` | *(kolom SQL)* | Metadata visibilitas (`public`/`private`) & engagement (`open`/`muted`) | Publik / Owner | Owner / Staff |
| `notifications/{notificationId}` | `notifications` | Notifikasi per `recipientId` | Recipient / Admin | Authenticated create / Recipient mark read |
| `reports/{reportId}` | `reports` | Laporan konten atau pengguna | Reporter / Staff | Authenticated create / Staff resolve |
| `approvals/{approvalId}` | *(kolom SQL)* | Antrean & riwayat persetujuan konten | Owner / Staff | Authenticated create (`PENDING`) / Staff review |
| `categories/{categoryId}` | `doc_categories` | Kategori konten & dokumentasi | Publik | Admin / Super Admin |
| `tags/{tagId}` | `tags` | Tag & statistik penggunaan | Publik | Authenticated create / Staff moderasi |
| `activity_logs/{logId}` | `logs` | Riwayat aktivitas & audit sistem | Staff | Staff |
| `site_settings/global` | `system_settings` | Pengaturan global (logo, favicon, hero, SEO, approval toggle) | Publik | Admin (mediaApproval khusus Super Admin) |
| `badges/{badgeId}` | `badges` | Definisi badge | Publik | Admin / Super Admin |
| `badge_awards/{awardId}` | `badge_awards` | Riwayat pemberian/pencabutan badge | Publik | Staff sesuai hierarki |
| `documentations/{docId}` | `documentations` | Artikel pusat dokumentasi | Publik (`PUBLISHED`) / Staff | Admin / Super Admin |
| `doc_revisions/{revId}` | `doc_revisions` | Riwayat revisi artikel dokumentasi | Staff | Admin / Super Admin |
| `changelogs/{changelogId}` | `changelogs` | Catatan rilis aplikasi | Publik | Admin / Super Admin |
| `support_tickets/{ticketId}` | `support_tickets` | Tiket bantuan pengguna | Owner / Staff | Owner / Staff |
| `ticket_messages/{messageId}` | `ticket_messages` | Balasan pesan tiket | Owner tiket / Staff | Owner tiket / Staff |

## Aturan Bisnis Penting
1. **Approval Toggle** (`site_settings/global.mediaApproval`):
   - `OFF (false)` → konten pengguna baru berstatus `PENDING` (memerlukan persetujuan manual admin).
   - `ON (true)` → konten pengguna baru berstatus `APPROVED` (publikasi otomatis).
2. **Engagement vs Visibility**:
   - `engagement`: `open` (komentar aktif) atau `muted` (komentar dinonaktifkan).
   - `visibility`: `public` (tampil di Explore Feed) atau `private` (disembunyikan dari Explore Feed).
3. **Video Multi Embed**:
   - Disimpan di field `videoUrls: string[]` (maksimal 20 tautan per dokumen video) dan `embedUrl` utama.
   - Daftar video ditampilkan tepat di bawah tab Info, Comments, Creator, Related.

## Autentikasi & Manajemen Role (Opsi 3)
NightVerse menggunakan **Firebase Authentication** tanpa Service Account JSON dan tanpa Custom Token:
- **Google Sign-In:** Aktif langsung dan otomatis menetapkan `role: "user"` untuk pengguna baru.
- **Email & Password Provider:** Menggunakan `createUserWithEmailAndPassword`, `signInWithEmailAndPassword`, dan `sendPasswordResetEmail` bawaan Firebase Auth (tanpa blokir verifikasi email). Aktifkan provider **Email/Password** di **Firebase Console → Authentication → Sign-in method**.
- **Manajemen Role Firestore:** Perubahan role (`user` / `admin` / `super_admin`) dilakukan langsung pada field `role` di dokumen `users/{uid}` oleh `super_admin` dan dijaga oleh `firestore.rules`.
