import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Upload,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  exportLocalKeyBackup,
  importLocalKeyBackup,
  rotateUserKeyPair,
  type LocalKeyPairInfo,
} from '../lib/crypto';
import { updateUserProfile } from '../lib/metalchatService';
import type { PlatformUI, ThemeMode, UserPrivate } from '../types/metalchat';
import { Avatar } from './Avatar';

interface ProfileSecurityPanelProps {
  me: UserPrivate;
  myKeyInfo: LocalKeyPairInfo;
  themeMode: ThemeMode;
  platformUI: PlatformUI;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangePlatformUI: (platform: PlatformUI) => void;
  onKeyUpdated: (newKey: LocalKeyPairInfo) => Promise<void>;
  onProfileUpdated: (name: string, bio: string, handle: string) => void;
  onSignOut: () => Promise<void>;
}

export const ProfileSecurityPanel: React.FC<ProfileSecurityPanelProps> = ({
  me,
  myKeyInfo,
  themeMode,
  platformUI,
  onChangeTheme,
  onChangePlatformUI,
  onKeyUpdated,
  onProfileUpdated,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [handle, setHandle] = useState(me.handle);
  const [bio, setBio] = useState(me.bio);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [showIOSModal, setShowIOSModal] = useState(false);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      await updateUserProfile(me.uid, me.handle, displayName, bio, handle);
      onProfileUpdated(displayName.trim(), bio.trim(), handle.trim().toLowerCase());
      setStatusMsg('Profil berhasil diperbarui.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = async () => {
    const raw = exportLocalKeyBackup(me.uid);
    if (!raw) return;
    try {
      await navigator.clipboard.writeText(raw);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2500);
      setStatusMsg('Cadangan kunci privat disalin ke clipboard. Simpan di tempat aman.');
    } catch {
      setErrorMsg('Gagal menyalin ke clipboard.');
    }
  };

  const handleImportBackup = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const info = await importLocalKeyBackup(me.uid, importJson);
      await onKeyUpdated(info);
      setShowImport(false);
      setImportJson('');
      setStatusMsg('Kunci E2EE berhasil dipulihkan di perangkat ini.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cadangan kunci tidak valid.');
    }
  };

  const handleRotateKey = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const info = await rotateUserKeyPair(me.uid);
    await onKeyUpdated(info);
    setStatusMsg('Pasangan kunci ECDH P-256 baru telah dibuat dan disinkronkan.');
  };

  return (
    <div className="h-full overflow-y-auto bg-zinc-50 dark:bg-zinc-950 p-4 sm:p-6 space-y-6 pb-24 lg:pb-8">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Profile Identity Card */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-4">
            <Avatar src={me.photoURL} name={me.displayName} size="lg" />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-bold truncate">{me.displayName}</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                @{me.handle} · {me.email}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Nama Tampilan
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Username (@handle)
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Status / Bio
              </label>
              <input
                type="text"
                maxLength={160}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>

            {statusMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{statusMsg}</p>}
            {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}

            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </form>
        </section>

        {/* Adaptive Android / iOS Appearance */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-semibold">Tampilan Android & iOS</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                Gaya Antarmuka Perangkat
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => onChangePlatformUI('android')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    platformUI === 'android'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => onChangePlatformUI('ios')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    platformUI === 'ios'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  iOS
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                Tema Warna
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    themeMode === 'dark'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Gelap
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`min-h-[40px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    themeMode === 'light'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Terang
                </button>
              </div>
            </div>
          </div>

          {!isInstalled && (
            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Pasang di Layar Utama</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Jalankan MetalChat layaknya aplikasi native di Android dan iOS.
                </p>
              </div>
              {isInstallable ? (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Instal MetalChat
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowIOSModal(true)}
                  className="min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {isIOS ? 'Panduan Pasang iOS' : 'Panduan Pasang Android / iOS'}
                </button>
              )}
            </div>
          )}
        </section>

        {/* E2EE Key Management */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-semibold">Kunci Enkripsi Ujung-ke-Ujung</h3>
          </div>

          <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Sidik Jari Kunci Perangkat (ECDH P-256)</span>
              <span>AES-256-GCM</span>
            </div>
            <p className="font-mono text-sm font-semibold tracking-wider text-zinc-900 dark:text-zinc-100">
              {myKeyInfo.fingerprint}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center gap-2 cursor-pointer"
            >
              {copiedKey ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              Salin Cadangan Kunci
            </button>

            <button
              type="button"
              onClick={() => setShowImport(!showImport)}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Pulihkan Kunci
            </button>

            <button
              type="button"
              onClick={() => void handleRotateKey()}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Rotasi Kunci Baru
            </button>
          </div>

          {showImport && (
            <div className="pt-2 space-y-2.5">
              <textarea
                rows={3}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder="Tempel JSON cadangan kunci E2EE dari perangkat sebelumnya..."
                className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void handleImportBackup()}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                Terapkan Kunci Cadangan
              </button>
            </div>
          )}
        </section>

        {/* Sign Out */}
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="w-full min-h-[48px] rounded-2xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-zinc-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Keluar dari Akun
        </button>
      </div>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <h3 className="font-display text-base font-semibold">Cara Memasang MetalChat</h3>
            <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <div>
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">iOS (Safari)</p>
                <p>Ketuk ikon Bagikan di bilah bawah Safari, lalu pilih <strong>Tambah ke Layar Utama</strong>.</p>
              </div>
              <div>
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">Android (Chrome)</p>
                <p>Ketuk menu tiga titik di kanan atas Chrome, lalu pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-medium"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
