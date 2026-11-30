import React, { useState } from 'react';
import { Lock, MessageSquare, PhoneCall, ShieldCheck, Smartphone, Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface AuthScreenProps {
  onSignIn: () => Promise<void>;
  isLoading: boolean;
  error: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onSignIn, isLoading, error }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <div className="min-h-dvh bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col lg:grid lg:grid-cols-12 items-stretch">
      {/* Left Hero Visual Pane (Desktop) */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between p-12 overflow-hidden bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800">
        <img
          src="/src/assets/images/metalchat_backdrop_1795961879983.jpg"
          alt="Latar belakang arsitektur titanium MetalChat"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 to-zinc-950/35" />

        <div className="relative z-10 flex items-center gap-3.5">
          <img
            src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
            alt="Logo MetalChat"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-xl object-cover border border-zinc-700/80 shadow-md"
          />
          <span className="font-display text-xl font-bold tracking-tight text-white">
            MetalChat
          </span>
        </div>

        <div className="relative z-10 max-w-xl">
          <p className="text-sm font-medium text-emerald-400">
            Android · iOS · Web Terintegrasi
          </p>
          <h1 className="mt-3 font-display text-4xl xl:text-5xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Pesan instan dan panggilan suara dengan privasi penuh di tangan Anda.
          </h1>
          <p className="mt-4 text-base text-zinc-300 leading-relaxed max-w-lg">
            Setiap pesan teks dan catatan suara dienkripsi langsung di perangkat Anda menggunakan ECDH P-256 dan AES-256-GCM sebelum dikirim ke jaringan.
          </p>

          <div className="mt-8 grid grid-cols-3 gap-6 pt-6 border-t border-zinc-800/90">
            <div>
              <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>Real-Time</span>
              </div>
              <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
                Sinkronisasi pesan instan lintas perangkat tanpa jeda.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                <PhoneCall className="w-4 h-4 shrink-0" />
                <span>Suara HD</span>
              </div>
              <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
                Panggilan suara WebRTC peer-to-peer terenkripsi DTLS-SRTP.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Zero-Knowledge</span>
              </div>
              <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">
                Kunci privat disimpan lokal, verifikasi 60-digit safety number.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-3 lg:hidden">
            <img
              src="/src/assets/images/metalchat_emblem_1795961879682.jpg"
              alt="Logo MetalChat"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-800"
            />
            <span className="font-display text-lg font-bold tracking-tight">MetalChat</span>
          </div>

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              {isIOS ? 'Pasang di iOS' : 'Instal Aplikasi'}
            </button>
          )}
        </div>

        <div className="w-full max-w-md mx-auto my-auto py-8">
          <div className="lg:hidden mb-8">
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Android · iOS · Enkripsi Ujung-ke-Ujung
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight [text-wrap:balance]">
              Komunikasi aman dalam satu genggaman.
            </h1>
          </div>

          <div className="hidden lg:block mb-8">
            <h2 className="font-display text-2xl font-bold tracking-tight">
              Masuk ke MetalChat
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              Gunakan akun Google Anda untuk membuat identitas kriptografi dan mulai terhubung.
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-sm">
            <div className="flex items-start gap-3 pb-5 border-b border-zinc-100 dark:border-zinc-800">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Kunci Enkripsi Dibuat Otomatis</h3>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Saat masuk, perangkat Android, iOS, atau browser Anda langsung menghasilkan pasangan kunci ECDH P-256 secara lokal.
                </p>
              </div>
            </div>

            {error && (
              <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={isLoading}
              onClick={() => void onSignIn()}
              className="mt-5 w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-3 transition-colors active:scale-[0.99] cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {isLoading ? 'Menyiapkan Kunci & Sesi...' : 'Lanjutkan dengan Google'}
            </button>

            <div className="mt-5 flex items-center justify-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>Mendukung instalasi PWA untuk Android & iOS</span>
            </div>
          </div>
        </div>

        <footer className="text-xs text-zinc-500 dark:text-zinc-500 flex items-center justify-between pt-4 border-t border-zinc-200/70 dark:border-zinc-800/70">
          <span>MetalChat</span>
          <span>ECDH P-256 · AES-256-GCM · WebRTC</span>
        </footer>
      </div>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold">Pasang MetalChat di iPhone / iPad</h3>
            <ol className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-300 list-decimal list-inside">
              <li>Ketuk ikon <strong>Bagikan (Share)</strong> di bilah Safari.</li>
              <li>Gulir ke bawah dan pilih <strong>Tambah ke Layar Utama</strong>.</li>
              <li>Ketuk <strong>Tambah</strong> untuk menjalankan MetalChat layar penuh.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
