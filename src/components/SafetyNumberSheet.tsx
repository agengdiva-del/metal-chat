import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck, X } from 'lucide-react';
import { computeSafetyNumber } from '../lib/crypto';
import type { UserPrivate, UserProfilePublic } from '../types/metalchat';
import { Avatar } from './Avatar';

interface SafetyNumberSheetProps {
  me: UserPrivate;
  peer: UserProfilePublic;
  isVerified: boolean;
  onToggleVerify: (verified: boolean) => Promise<void>;
  onClose: () => void;
}

export const SafetyNumberSheet: React.FC<SafetyNumberSheetProps> = ({
  me,
  peer,
  isVerified,
  onToggleVerify,
  onClose,
}) => {
  const [blocks, setBlocks] = useState<string[]>([]);
  const [matrix, setMatrix] = useState<boolean[][]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void computeSafetyNumber(
      me.publicKeyX,
      me.publicKeyY,
      peer.publicKeyX,
      peer.publicKeyY
    ).then((res) => {
      if (active) {
        setBlocks(res.blocks);
        setMatrix(res.matrix);
      }
    });
    return () => {
      active = false;
    };
  }, [me.publicKeyX, me.publicKeyY, peer.publicKeyX, peer.publicKeyY]);

  const handleToggle = async () => {
    setSaving(true);
    try {
      await onToggleVerify(!isVerified);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="w-10 h-1.5 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-base font-semibold">Verifikasi Kode Keamanan</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div className="flex items-center gap-3.5">
            <Avatar src={peer.photoURL} name={peer.displayName} size="md" isSelfVault={peer.uid === me.uid} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{peer.displayName}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                @{peer.handle} · {isVerified ? 'Terverifikasi' : 'Belum diverifikasi'}
              </p>
            </div>
            {isVerified && <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />}
          </div>

          {/* 5x5 Visual Cryptographic Matrix */}
          <div className="flex flex-col items-center py-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <div className="grid grid-cols-5 gap-1.5 p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              {matrix.flatMap((row, rIdx) =>
                row.map((filled, cIdx) => (
                  <div
                    key={`${rIdx}-${cIdx}`}
                    className={`w-4 h-4 rounded-sm ${
                      filled ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-zinc-200 dark:bg-zinc-800'
                    }`}
                  />
                ))
              )}
            </div>

            <div className="mt-5 grid grid-cols-4 gap-x-4 gap-y-2 px-4 text-center font-mono text-sm font-medium tracking-wider text-zinc-800 dark:text-zinc-200">
              {blocks.map((block, idx) => (
                <span key={idx}>{block}</span>
              ))}
            </div>
          </div>

          <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            <p className="flex items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200">
              <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ECDH P-256 + AES-256-GCM
            </p>
            <p>
              Cocokkan 60 digit nomor keamanan di atas dengan perangkat {peer.displayName}. Jika sama persis, tidak ada pihak ketiga yang mencegat pesan atau panggilan suara Anda.
            </p>
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 font-mono text-[11px] space-y-1 text-zinc-500">
              <div>Kunci Anda: {me.keyFingerprint}</div>
              <div>Kunci Kontak: {peer.keyFingerprint}</div>
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 pb-safe">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleToggle()}
            className={`w-full min-h-[48px] rounded-xl font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer ${
              isVerified
                ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            {saving
              ? 'Menyimpan...'
              : isVerified
              ? 'Batalkan Status Terverifikasi'
              : 'Tandai Kontak Terverifikasi'}
          </button>
        </div>
      </div>
    </div>
  );
};
