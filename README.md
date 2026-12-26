<div align="center">

# 🌌 NightVerse

### Platform Sosial & Kreator Digital Berbasis Cloud Firestore

*Jelajahi Malam, Temukan Inspirasi - ekosistem kreator modern untuk berbagi foto, video multi-embed, blog, dan analitik tag secara real-time.*

<p>
  <img src="https://img.shields.io/badge/React-19.0-20232a?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Vite-6.2-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.1-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black" alt="Firebase Auth and Firestore" />
</p>
<p>
  <img src="https://img.shields.io/badge/Express-4.21-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express 4" />
  <img src="https://img.shields.io/badge/Framer_Motion-12.23-0055FF?style=for-the-badge&logo=framer&logoColor=white" alt="Motion" />
  <img src="https://img.shields.io/badge/Lucide_Icons-0.546-F56565?style=for-the-badge&logo=lucide&logoColor=white" alt="Lucide React" />
  <img src="https://img.shields.io/badge/ESLint-Security_Rules-4B32C3?style=for-the-badge&logo=eslint&logoColor=white" alt="ESLint Security Rules" />
  <img src="https://img.shields.io/badge/Deploy-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel" />
</p>
<p>
  <img src="https://img.shields.io/badge/Database-Cloud_Firestore-4285F4?style=flat-square&logo=googlecloud&logoColor=white" alt="Cloud Firestore" />
  <img src="https://img.shields.io/badge/Auth-Google_%7C_Email_%7C_Username-8B5CF6?style=flat-square" alt="Auth Methods" />
  <img src="https://img.shields.io/badge/RBAC-Firestore_Role_Management-10B981?style=flat-square" alt="Firestore RBAC" />
  <img src="https://img.shields.io/badge/Storage-Zero_LocalStorage_DB-EF4444?style=flat-square" alt="Zero LocalStorage DB" />
</p>

<p>
  <a href="#-tentang-nightverse">Tentang</a> •
  <a href="#-fitur-utama">Fitur Utama</a> •
  <a href="#-arsitektur--tech-stack">Tech Stack</a> •
  <a href="#-autentikasi--manajemen-role">Autentikasi & RBAC</a> •
  <a href="#-struktur-cloud-firestore">Struktur Firestore</a> •
  <a href="#-panduan-instalasi">Instalasi</a> •
  <a href="#-deployment-vercel--firebase">Deployment</a> •
  <a href="#-daftar-pustaka">Daftar Pustaka</a>
</p>

</div>

---

## 📖 Tentang NightVerse

**NightVerse** adalah platform ekosistem sosial dan kreator digital *full-stack* yang dibangun dengan **React 19, TypeScript, Vite, Tailwind CSS, Express**, dan **Google Cloud Firestore** sebagai basis data utama. Aplikasi ini telah bermigrasi penuh dari Supabase dan penyimpanan lokal (`localStorage` / `sessionStorage`) ke **Firebase Authentication** dan **Cloud Firestore** dengan isolasi PII (*Personally Identifiable Information*) serta *Firestore Security Rules* berlapis.

### Visi & Misi
- **Ekosistem Kreator Terstruktur:** Menyediakan ruang eksplorasi visual dan publikasi multi-format (blog, foto/karya, dan video multi-embed eksternal).
- **Keamanan & Tata Kelola Berbasis Data:** Seluruh kontrol akses diatur melalui field `role` pada dokumen `users/{uid}` di Cloud Firestore serta *Security Rules* yang divalidasi dengan `@firebase/eslint-plugin-security-rules`.
- **Fleksibilitas Autentikasi:** Mendukung login Google otomatis sebagai pengguna reguler (`user`), login email & password, serta desain registrasi fleksibel dengan **Email (Opsional)** dan kode pemulihan akun sekali pakai.

---

## ✨ Fitur Utama

| Modul | Deskripsi |
| :--- | :--- |
| **🎨 Explore Feed & Lightbox** | Eksplorasi konten publik berstatus `APPROVED` dengan tampilan dinamis, mode teater/lightbox, pencarian, filter tag/kategori, dan komentar *real-time*. |
| **✍️ Creator Dashboard** | Unggah dan kelola **Blog** (*rich text*), **Foto/Karya**, dan **Video Multi-Embed** (`videoUrls` hingga 20 tautan eksternal), lengkap dengan kontrol `visibility` (`public`/`private`) dan `engagement` (`open`/`muted`). |
| **🛡️ Sistem Badge & Reputasi** | Koleksi badge (*Unlocked/Locked*), pemilihan *Active Badge Signature*, serta pengelolaan pemberian dan pencabutan badge yang tercatat dalam audit trail `badge_awards`. |
| **👑 Admin Workspace** | Dashboard analitik, moderasi konten & antrean *approval* global, pusat laporan pengguna, manajemen kategori/tag, *activity logs*, serta tabel **Manajemen Role** (`User`, `Admin`, `Super Admin`) yang terhubung langsung ke Firestore. |
| **📚 Pusat Dokumentasi & Dukungan** | Manajemen artikel dokumentasi lengkap dengan riwayat revisi (`doc_revisions`), catatan rilis (`changelogs`), dan sistem tiket bantuan pengguna (`support_tickets` & `ticket_messages`). |
| **🌓 UI Futuristik Responsif** | Desain *dark-mode first* berkonsep *NightVerse* dengan dukungan *theme switcher*, transisi halus dari `motion`, serta tata letak optimal di perangkat *mobile* maupun *desktop*. |

---

## 🛠️ Arsitektur & Tech Stack

| Lapisan | Teknologi | Peran |
| :--- | :--- | :--- |
| **Frontend** | React `19.0`, TypeScript `5.8`, Vite `6.2` | Antarmuka SPA modular dengan *code splitting* (`vendor`, `motion`, `icons`). |
| **Styling & Motion** | Tailwind CSS `4.1`, `motion` `12.23`, `lucide-react` `0.546` | Sistem desain utilitas, animasi interaktif, dan ikon vektor. |
| **Database** | Google Cloud Firestore (`firebase` `13.5`) | Basis data NoSQL utama & sinkronisasi *real-time* (`onSnapshot`). |
| **Authentication** | Firebase Authentication (`firebase` `13.5`) | Google Sign-In & Email/Password Provider (tanpa Custom Token & tanpa Service Account JSON). |
| **Backend Server** | Express `4.21`, `firebase-admin` `14.7` | Verifikasi ID token (`verifyIdToken` berbasis `projectId`), *health check*, dan manajemen aset branding. |
| **Quality & Security** | ESLint `10.17`, `@firebase/eslint-plugin-security-rules`, `tsc --noEmit` | Audit statis TypeScript dan validasi aturan keamanan `firestore.rules`. |
| **Deployment** | Vercel (`vercel.json`) & Firebase Rules | Routing SPA, *proxy* `/__/auth/*` & `/__/firebase/*`, serta *header* keamanan. |

---

## 🔐 Autentikasi & Manajemen Role

### 1. Manajemen Role Langsung dari Cloud Firestore (Tanpa Custom Claims)
NightVerse **tidak menggunakan Firebase Custom Claims** untuk otorisasi role. Sumber kebenaran tunggal untuk hak akses adalah field `role` pada dokumen `users/{uid}` di Cloud Firestore:

| Role (`users/{uid}.role`) | Hak Akses Utama |
| :--- | :--- |
| `user` | Default otomatis untuk pengguna baru (termasuk Google Sign-In). Dapat melihat feed publik, membuat/mengelola konten sendiri, berkomentar, dan mengelola profil sendiri. |
| `admin` | Seluruh hak `user`, ditambah moderasi konten global, penanganan laporan, manajemen badge, dokumentasi, kategori, tiket bantuan, dan direktori pengguna (tanpa mengubah field `role`). |
| `super_admin` | Akses penuh administrator, termasuk mengubah field `role` pengguna (`user` / `admin` / `super_admin`) melalui dropdown di Admin Workspace dan mengatur toggle *auto-approval* global (`site_settings/global.mediaApproval`). |

> **Prinsip Keamanan:** Google Sign-In **selalu** menetapkan `role: "user"` untuk akun baru dan tidak pernah menimpa `role` milik pengguna lama. Perubahan role divalidasi langsung di `firestore.rules` dan hanya dapat dilakukan oleh `super_admin`.

### 2. Google Sign-In & Email/Password Provider
- **Google Sign-In:** Aktif langsung tanpa konfigurasi tambahan dan selalu menetapkan `role: "user"` untuk akun baru.
- **Email & Password:** Menggunakan provider resmi Firebase Authentication (`createUserWithEmailAndPassword`, `signInWithEmailAndPassword`, dan `sendPasswordResetEmail`) tanpa blokir verifikasi email, dengan reservasi username unik di koleksi `usernames`.
- **Aktivasi di Firebase Console:** Buka **Authentication → Sign-in method → Email/Password**, lalu aktifkan dan simpan. Tidak membutuhkan Custom Token maupun Service Account JSON.

---

## 🗄️ Struktur Cloud Firestore

Database ID: `ai-studio-713782b1-ac3d-40e0-aa0a-26a5d7633311` • Project ID: `charged-drive-zpnh2`

Skema lengkap terdefinisi dalam [`firebase-blueprint.json`](./firebase-blueprint.json), [`firestore-schema.md`](./firestore-schema.md), dan diamankan oleh [`firestore.rules`](./firestore.rules).

| Koleksi | Fungsi | Akses Utama |
| :--- | :--- | :--- |
| `users/{uid}` | Data akun privat (PII terisolasi), `role`, `hasEmail`, `accountStatus` | Baca: Owner / Admin • Ubah Role: Super Admin |
| `usernames/{username}` | Registry keunikan username (tanpa PII) | Get publik • Create: Verified Owner • List: Ditolak |
| `public_profiles/{uid}` | Profil publik kreator (Explore & Author Card) | Baca: Publik • Tulis: Owner / Admin |
| `user_settings/{uid}` | Preferensi tema & notifikasi per pengguna | Baca/Tulis: Owner / Admin |
| `posts`, `works`, `videos` | Konten blog, foto/karya, dan video multi-embed | Publik jika `public` + `APPROVED`, selainnya Owner / Staff |
| `comments`, `engagements` | Komentar, like, favorite, bookmark, dan follow | Baca: Publik • Tulis: Verified User (milik sendiri) |
| `visibility_settings`, `approvals` | Status visibilitas/komentar & antrean moderasi | Owner / Admin / Super Admin |
| `notifications`, `reports` | Notifikasi berbasis penerima & laporan moderasi | Terisolasi sesuai `recipientId` / `reporterId` / Staff |
| `categories`, `tags`, `badges`, `badge_awards` | Taksonomi konten dan sistem reputasi badge | Baca: Publik • Kelola: Admin / Super Admin |
| `activity_logs` | Jejak audit tindakan moderasi & admin | *Append-only* khusus Admin / Super Admin |
| `site_settings/global` | Branding, SEO, dan toggle `mediaApproval` | Baca: Publik • Ubah: Admin (`mediaApproval`: Super Admin) |
| `documentations`, `doc_revisions`, `changelogs` | Pusat dokumentasi, revisi, dan catatan rilis | Publik (terbit) • Kelola: Admin / Super Admin |
| `support_tickets`, `ticket_messages` | Layanan tiket bantuan pengguna | Pemilik Tiket / Admin / Super Admin |

---

## 📁 Struktur Direktori Proyek

```text
NightVerse/
├── .env.example                 # Template variabel lingkungan (tanpa secret)
├── firebase.json                # Konfigurasi named database, rules & indexes Firestore
├── firebase-blueprint.json      # Skema entitas & jalur koleksi Firestore
├── firestore.rules              # Aturan keamanan produksi Cloud Firestore
├── firestore.indexes.json       # Definisi indeks komposit Firestore
├── firestore-schema.md          # Dokumentasi pemetaan & aturan bisnis Firestore
├── vercel.json                  # Konfigurasi build, proxy Firebase Auth & header Vercel
├── server.ts                    # Backend Express (verifikasi ID token, branding, health)
├── vite.config.ts               # Konfigurasi bundler Vite & manualChunks
└── src/
    ├── components/              # Komponen UI (AuthPage, Explore, Admin, Creator, dll.)
    ├── context/                 # AppState (runtime state & sinkronisasi listener Firestore)
    ├── lib/                     # Klien Firebase, auth helper & service CRUD Firestore
    ├── types.ts                 # Definisi tipe TypeScript utama
    └── App.tsx                  # Entry point & navigasi aplikasi
```

---

## ⚙️ Variabel Lingkungan

Salin `.env.example` menjadi `.env` untuk konfigurasi lokal:

```env
# Konfigurasi Publik Firebase Web SDK (aman untuk frontend Vite)
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_DATABASE_ID=
```

> Google AI Studio secara otomatis menyediakan `/firebase-applet-config.json` sebagai *fallback* konfigurasi Web SDK.

---

## 🚀 Panduan Instalasi & Pengembangan

### Prasyarat
- **Node.js** versi `18` atau lebih baru (disarankan LTS `20+`).
- **npm** (termasuk dalam paket instalasi Node.js).
- Proyek **Firebase** dengan **Cloud Firestore** dan **Google Sign-In** aktif.

### Langkah Menjalankan Secara Lokal

```bash
# 1. Instal seluruh dependensi proyek
npm install

# 2. Jalankan mode pengembangan (Express + Vite middleware pada port 3000)
npm run dev

# 3. Audit tipe TypeScript
npm run lint

# 4. Audit keamanan aturan Cloud Firestore
npx eslint firestore.rules

# 5. Build produksi (frontend ke dist/ & server bundle ke dist/server.cjs)
npm run build

# 6. Jalankan server produksi lokal
npm run start
```

---

## ☁️ Deployment (Vercel & Firebase)

File [`vercel.json`](./vercel.json) telah dikonfigurasi khusus untuk integrasi **Vercel + Firebase Auth & Cloud Firestore**:

1. **Firebase Auth Proxy Rewrites:** Meneruskan `/__/auth/*` dan `/__/firebase/*` ke domain auth proyek Firebase (`charged-drive-zpnh2.firebaseapp.com`) agar alur autentikasi Google berjalan mulus di domain Vercel.
2. **Popup & Security Headers:** Menetapkan `Cross-Origin-Opener-Policy: same-origin-allow-popups` agar popup `signInWithPopup` tidak terblokir browser, serta header keamanan `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, dan `Permissions-Policy`.
3. **Strategi Cache & SPA Routing:** Menonaktifkan cache pada `/api/*` (`no-store`), mengaktifkan cache panjang (`immutable`) pada `/assets/*` dan `/renditions/*`, serta mengarahkan rute klien ke `/index.html` tanpa menimpa `/api/*` atau `/__*`.

### Daftar Periksa Sebelum Rilis Publik
- Tambahkan domain Vercel Anda (misalnya `nama-app.vercel.app`) ke **Firebase Console → Authentication → Settings → Authorized domains**.
- Tambahkan seluruh variabel `VITE_FIREBASE_*` di **Vercel Project Settings → Environment Variables**.
- Deploy ulang aturan dan indeks Firestore apabila ada perubahan menggunakan Firebase CLI:
  ```bash
  firebase deploy --only firestore:rules,firestore:indexes
  ```
- Tinjau kembali `firestore.rules` sebelum aplikasi dibuka untuk publik secara luas.

---

## 📚 Daftar Pustaka

1. Google. (2025). *Cloud Firestore documentation*. Firebase. https://firebase.google.com/docs/firestore
2. Google. (2025). *Firebase Authentication documentation*. Firebase. https://firebase.google.com/docs/auth
3. Google. (2025). *Firebase Security Rules documentation*. Firebase. https://firebase.google.com/docs/rules
4. Google. (2025). *Firebase Admin SDK for Node.js documentation*. Firebase. https://firebase.google.com/docs/admin/setup
5. Google. (2025). *Best practices for using signInWithRedirect on browsers that block third-party storage access*. Firebase. https://firebase.google.com/docs/auth/web/redirect-best-practices
6. Meta Open Source. (2025). *React documentation (v19)*. https://react.dev/
7. Microsoft. (2025). *TypeScript handbook & documentation*. https://www.typescriptlang.org/docs/
8. You, E., & Vite Contributors. (2025). *Vite: Next generation frontend tooling*. https://vite.dev/guide/
9. Tailwind Labs. (2025). *Tailwind CSS documentation (v4)*. https://tailwindcss.com/docs
10. OpenJS Foundation. (2025). *Express.js: Fast, unopinionated, minimalist web framework for Node.js*. https://expressjs.com/
11. OpenJS Foundation. (2025). *Node.js Crypto API documentation (`scrypt` & `timingSafeEqual`)*. https://nodejs.org/api/crypto.html
12. Vercel Inc. (2025). *Configuring projects with `vercel.json`*. https://vercel.com/docs/projects/project-configuration
13. OWASP Foundation. (2025). *Authentication cheat sheet*. OWASP Cheat Sheet Series. https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
14. OWASP Foundation. (2025). *Password storage cheat sheet*. OWASP Cheat Sheet Series. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
15. Motion. (2025). *Motion for React documentation*. https://motion.dev/docs/react
16. Lucide Contributors. (2025). *Lucide icons documentation*. https://lucide.dev/

---

## 🤝 Kontribusi

Pengembangan NightVerse mengikuti konvensi modular di dalam `src/components/`, kontrak tipe yang ketat di `src/types.ts`, serta aturan skema terpusat di `firebase-blueprint.json` dan `firestore.rules`. Setiap perubahan pada aturan keamanan wajib lulus audit:

```bash
npm run lint && npx eslint firestore.rules
```

<div align="center">

*NightVerse — Jelajahi Malam, Temukan Inspirasi.* 🌌

</div>
