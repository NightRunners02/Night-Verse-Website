import React, { useState } from "react";
import {
  ArrowLeft,
  ShieldAlert,
  Mail,
  User as UserIcon,
  Lock,
  Sparkles,
  Eye,
  EyeOff,
  Loader2,
  KeyRound,
  Info,
} from "lucide-react";
import { useAppState } from "../context/AppState.js";
import {
  signInWithGoogle,
  signInWithEmail,
  registerWithEmail,
  resetPasswordByEmail,
} from "../lib/firebaseAuth.js";

interface AuthPageProps {
  initialIsAdmin?: boolean;
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialIsAdmin = false }) => {
  const { login, navigateTo, triggerToast, createNotification } = useAppState();

  const [isAdminLogin, setIsAdminLogin] = useState(initialIsAdmin);
  const [isRegister, setIsRegister] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Form states (runtime React state only — no localStorage/sessionStorage)
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");

  // Show/Hide password toggles
  const [showPassword, setShowPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const handleGoogleSignIn = async () => {
    setAuthNotice(null);
    setIsSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok || !res.user) {
        triggerToast(
          "Login Google Gagal",
          res.error || "Tidak dapat masuk menggunakan Google.",
          "error"
        );
        return;
      }

      if (isAdminLogin && !["ADMIN", "SUPER_ADMIN"].includes(res.user.role)) {
        triggerToast(
          "Akses Admin Ditolak",
          "Akun Google ini memiliki role user. Minta Super Admin mengubah field role di Firestore untuk akses admin.",
          "error"
        );
        return;
      }

      login(res.user, res.user.id);
      createNotification({
        userId: res.user.id,
        triggeredById: res.user.id,
        triggeredByAvatar: res.user.profile?.avatarUrl,
        title: isAdminLogin ? "Admin Login Alert" : "Security Alert: New Login",
        message: "Login terverifikasi melalui Firebase Authentication (Google).",
        category: isAdminLogin ? "ADMIN" : "SYSTEM",
        type: "LOGIN_ALERT",
        link: isAdminLogin ? "ADMIN:SECURITY" : "SETTINGS:SECURITY",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthNotice(null);
    const loginEmail = email.trim();
    if (!loginEmail || !password) {
      triggerToast(
        "Form Belum Lengkap",
        "Masukkan email dan kata sandi Anda.",
        "info"
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await signInWithEmail(loginEmail, password);
      if (!res.ok || !res.user) {
        if (res.needsProviderEnable) setAuthNotice(res.error || null);
        triggerToast(
          "Login Gagal",
          res.error || "Email atau kata sandi tidak sesuai.",
          "error"
        );
        return;
      }

      if (isAdminLogin && !["ADMIN", "SUPER_ADMIN"].includes(res.user.role)) {
        triggerToast(
          "Admin Access Denied",
          "Akun ini tidak memiliki role admin atau super_admin di Firestore.",
          "error"
        );
        return;
      }

      login(res.user, res.user.id);
      triggerToast("Login Berhasil!", "Selamat datang kembali di NightVerse.", "success");
      createNotification({
        userId: res.user.id,
        triggeredById: res.user.id,
        triggeredByAvatar: res.user.profile?.avatarUrl,
        title: isAdminLogin ? "Admin Login Alert" : "Security Alert: New Login",
        message: "Login berhasil melalui Firebase Authentication (Email/Password).",
        category: isAdminLogin ? "ADMIN" : "SYSTEM",
        type: "LOGIN_ALERT",
        link: isAdminLogin ? "ADMIN:SECURITY" : "SETTINGS:SECURITY",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthNotice(null);

    if (!username.trim() || !email.trim() || !password || !confirmPassword) {
      triggerToast(
        "Form Belum Lengkap",
        "Username, email, password, dan konfirmasi password wajib diisi.",
        "info"
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await registerWithEmail({
        username: username.trim(),
        email: email.trim(),
        password,
        confirmPassword,
        fullName: fullName.trim() || undefined,
      });

      if (!res.ok || !res.user) {
        if (res.needsProviderEnable) setAuthNotice(res.error || null);
        triggerToast("Registrasi Gagal", res.error || "Gagal membuat akun.", "error");
        return;
      }

      login(res.user, res.user.id);
      triggerToast(
        "Registrasi Berhasil!",
        "Akun NightVerse kamu langsung aktif dengan role user.",
        "success"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthNotice(null);
    if (!forgotEmail.trim()) return;

    setIsSubmitting(true);
    try {
      const res = await resetPasswordByEmail(forgotEmail.trim());
      if (!res.ok) {
        if (res.needsProviderEnable) setAuthNotice(res.error || null);
        triggerToast("Reset Gagal", res.error || "Gagal mengirim tautan reset password.", "error");
        return;
      }
      triggerToast(
        "Tautan Reset Terkirim",
        "Periksa kotak masuk email Anda untuk mengatur ulang kata sandi.",
        "success"
      );
      setIsForgotPassword(false);
      setForgotEmail("");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between py-12 px-6 relative overflow-hidden font-sans">
      {/* Background radial overlays */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-purple-600/5 rounded-full blur-[140px] pointer-events-none"></div>

      {/* Header Escaper */}
      <div className="max-w-7xl mx-auto w-full">
        <button
          onClick={() => navigateTo("landing")}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white font-mono bg-slate-900/60 border border-slate-800 hover:border-slate-700 py-2 px-4 rounded-xl transition-all cursor-pointer"
          id="btn-back-to-landing"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Landing Page
        </button>
      </div>

      {/* Central Login Shell card */}
      <div className="w-full max-w-md mx-auto my-8 relative z-10">
        <div className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-8 backdrop-blur-xl shadow-2xl space-y-6">
          {/* Main header */}
          <div className="text-center">
            {isAdminLogin ? (
              <div className="w-12 h-12 bg-rose-950/40 text-rose-400 border border-rose-800/40 rounded-2xl flex items-center justify-center mx-auto mb-4 select-none">
                <ShieldAlert className="w-6 h-6 animate-pulse" />
              </div>
            ) : isForgotPassword ? (
              <div className="w-12 h-12 bg-purple-950/40 text-purple-400 border border-purple-800/40 rounded-2xl flex items-center justify-center mx-auto mb-4 select-none">
                <KeyRound className="w-6 h-6" />
              </div>
            ) : (
              <div className="w-12 h-12 bg-purple-950/40 text-purple-400 border border-purple-800/40 rounded-2xl flex items-center justify-center mx-auto mb-4 select-none">
                <Sparkles className="w-6 h-6 animate-pulse" />
              </div>
            )}

            <h3 className="text-2xl font-extrabold font-space text-slate-100">
              {isAdminLogin
                ? "Admin Entrance Controls"
                : isForgotPassword
                ? "Reset Password"
                : isRegister
                ? "Join NightVerse Platforms"
                : "Welcome into NightVerse"}
            </h3>
            <p className="text-xs text-slate-400 mt-2 max-w-[320px] mx-auto font-sans leading-relaxed">
              {isAdminLogin
                ? "Khusus akun dengan role admin atau super_admin yang tersimpan di Cloud Firestore."
                : isForgotPassword
                ? "Masukkan email terdaftar untuk menerima tautan pemulihan kata sandi."
                : isRegister
                ? "Daftar dengan username unik, email, dan password. Langsung aktif tanpa perlu verifikasi email."
                : "Masuk dengan Google atau Email & Password. Pengguna baru otomatis mendapatkan role user."}
            </p>
          </div>

          {authNotice && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{authNotice}</span>
            </div>
          )}

          {/* Primary Google Sign-In button */}
          {!isForgotPassword && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isSubmitting}
                id="btn-google-signin"
                className="w-full py-3.5 px-4 bg-white hover:bg-slate-100 text-slate-900 rounded-2xl font-bold text-xs flex items-center justify-center gap-3 transition-all shadow-lg active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>
                  {isAdminLogin ? "Verifikasi Akun Admin (Google)" : "Continue with Google"}
                </span>
              </button>
              {isAdminLogin && (
                <p className="text-[10px] text-center text-slate-500 leading-relaxed">
                  Login Google tidak memberikan akses admin otomatis. Akses mengikuti field role pada dokumen users di Firestore.
                </p>
              )}

              <div className="flex items-center gap-3 text-[10px] font-mono uppercase tracking-widest text-slate-600">
                <span className="flex-1 h-px bg-slate-800"></span>
                <span>atau email &amp; password</span>
                <span className="flex-1 h-px bg-slate-800"></span>
              </div>
            </div>
          )}

          {/* Core Login/Register/Forgot Forms */}
          {isForgotPassword ? (
            <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Email Terdaftar
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="email"
                    placeholder="nama@contoh.com"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-4 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="forgot-email"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3.5 px-4 bg-purple-600 hover:bg-purple-500 text-white rounded-xl font-bold transition-all text-xs uppercase cursor-pointer disabled:opacity-60"
                id="btn-forgot-submit"
              >
                {isSubmitting ? "Mengirim..." : "Kirim Tautan Reset"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setIsRegister(false);
                  setAuthNotice(null);
                }}
                className="w-full text-center text-xs text-slate-400 hover:text-white cursor-pointer mt-2"
              >
                Kembali ke Halaman Login
              </button>
            </form>
          ) : isRegister && !isAdminLogin ? (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Nama Lengkap (Opsional)
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Riku Hanzo"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-4 text-slate-100 placeholder-slate-500 outline-none"
                    id="reg-fullname"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Username
                </label>
                <div className="relative">
                  <Sparkles className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="neon_shadow"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-4 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="reg-username"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="email"
                    placeholder="nama@contoh.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-4 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="reg-email"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type={showRegisterPassword ? "text" : "password"}
                    placeholder="Minimal 6 karakter"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-10 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="reg-pass"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPassword(!showRegisterPassword)}
                    className="absolute right-3 top-3.5 p-0.5 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                    title={showRegisterPassword ? "Hide password" : "Show password"}
                  >
                    {showRegisterPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Konfirmasi Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Ulangi password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-10 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="reg-confirm-pass"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-3.5 p-0.5 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                    title={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-4 px-4 bg-purple-600 hover:bg-purple-500 text-white rounded-2xl font-bold transition-all text-xs uppercase hover:shadow-lg hover:shadow-purple-500/20 active:scale-95 disabled:opacity-60 cursor-pointer mt-2"
                id="btn-reg-submit"
              >
                {isSubmitting ? "Membuat Akun..." : "Daftar Akun"}
              </button>

              <div className="text-center pt-2">
                <p className="text-xs text-slate-500">
                  Sudah punya akun NightVerse?{" "}
                  <span
                    className="text-purple-400 font-bold hover:text-purple-300 transition-all duration-300 cursor-pointer"
                    onClick={() => {
                      setIsRegister(false);
                      setAuthNotice(null);
                    }}
                  >
                    Masuk di sini
                  </span>
                </p>
              </div>
            </form>
          ) : (
            <form onSubmit={handleEmailLoginSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="email"
                    placeholder={isAdminLogin ? "admin@nightverse.com" : "kamu@gmail.com"}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-4 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="login-email"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] tracking-widest font-mono text-slate-500 uppercase">
                    Password
                  </label>
                  {!isAdminLogin && (
                    <span
                      onClick={() => {
                        setIsForgotPassword(true);
                        setForgotEmail("");
                        setAuthNotice(null);
                      }}
                      className="text-[10px] text-slate-500 hover:text-white cursor-pointer hover:underline"
                    >
                      Lupa password?
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full text-xs bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl py-3.5 pl-10 pr-10 text-slate-100 placeholder-slate-500 outline-none"
                    required
                    id="login-pass"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-3.5 p-0.5 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-4 px-4 rounded-2xl font-bold transition-all text-xs uppercase hover:shadow-lg active:scale-95 disabled:opacity-60 cursor-pointer mt-2 ${
                  isAdminLogin
                    ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/10"
                    : "bg-purple-600 hover:bg-purple-500 text-white shadow-purple-600/10"
                }`}
                id="btn-login-submit"
              >
                {isSubmitting
                  ? "Memverifikasi..."
                  : isAdminLogin
                  ? "Deploy Admin Permissions"
                  : "Enter Platform"}
              </button>

              <div className="border-t border-slate-800/80 pt-4 flex flex-col items-center gap-2">
                {isAdminLogin ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsAdminLogin(false);
                      setEmail("");
                      setPassword("");
                      setAuthNotice(null);
                    }}
                    className="text-xs text-purple-400 hover:text-purple-300 font-mono transition-colors cursor-pointer"
                    id="btn-toggle-user-entrance"
                  >
                    ← Back to standard User Sign In
                  </button>
                ) : (
                  <>
                    <div className="text-center">
                      <p className="text-xs text-slate-500">
                        Belum punya akun NightVerse?{" "}
                        <span
                          className="text-purple-400 hover:underline cursor-pointer font-bold"
                          onClick={() => {
                            setIsRegister(true);
                            setAuthNotice(null);
                          }}
                        >
                          Daftar di sini
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminLogin(true);
                        setEmail("");
                        setPassword("");
                        setAuthNotice(null);
                      }}
                      className="text-xs text-rose-400 hover:text-rose-300 font-mono transition-colors cursor-pointer mt-2"
                      id="btn-toggle-admin-entrance"
                    >
                      ⚠️ Admin Console
                    </button>
                  </>
                )}
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="text-center font-mono text-[10px] text-slate-600 py-4 max-w-md mx-auto relative z-10 select-none">
        NightVerse Security Shields Active · Powered by Firebase Auth &amp; Firestore
      </footer>
    </div>
  );
};
