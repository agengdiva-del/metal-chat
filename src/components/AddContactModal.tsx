import React, { useState } from 'react';
import { Check, Copy, Search, UserPlus, X } from 'lucide-react';
import { lookupUserProfile } from '../lib/metalchatService';
import type { UserPrivate, UserProfilePublic } from '../types/metalchat';
import { Avatar } from './Avatar';

interface AddContactModalProps {
  me: UserPrivate;
  onStartChat: (peer: UserProfilePublic) => Promise<void>;
  onClose: () => void;
}

export const AddContactModal: React.FC<AddContactModalProps> = ({
  me,
  onStartChat,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [foundPeer, setFoundPeer] = useState<UserProfilePublic | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);

  const inviteUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?add=${me.uid}` : '';

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setNotFound(false);
    setFoundPeer(null);
    try {
      const peer = await lookupUserProfile(query);
      if (peer) {
        setFoundPeer(peer);
      } else {
        setNotFound(true);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="w-10 h-1.5 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-semibold">Percakapan Baru</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 pb-safe">
          <form onSubmit={(e) => void handleSearch(e)} className="space-y-3">
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Cari lewat Username (@handle), Email, atau ID MetalChat
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Contoh: @budi_santoso atau email"
                  className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {searching ? 'Mencari...' : 'Cari'}
              </button>
            </div>
          </form>

          {notFound && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-4 text-xs text-zinc-600 dark:text-zinc-400">
              Pengguna belum ditemukan. Pastikan mereka sudah masuk ke MetalChat terlebih dahulu, atau bagikan tautan undangan Anda di bawah ini.
            </div>
          )}

          {foundPeer && (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={foundPeer.photoURL} name={foundPeer.displayName} isOnline={foundPeer.isOnline} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{foundPeer.displayName}</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    @{foundPeer.handle} · Kunci {foundPeer.keyFingerprint.slice(0, 8)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={starting}
                onClick={async () => {
                  setStarting(true);
                  try {
                    await onStartChat(foundPeer);
                    onClose();
                  } finally {
                    setStarting(false);
                  }
                }}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                {starting ? 'Membuka...' : 'Mulai Chat'}
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Bagikan Tautan Undangan Anda
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Username Anda: <span className="font-mono text-zinc-800 dark:text-zinc-200">@{me.handle}</span>
            </p>
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="w-full min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="truncate font-mono text-zinc-600 dark:text-zinc-400">{inviteUrl}</span>
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 shrink-0">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Disalin' : 'Salin'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
