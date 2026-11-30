import React, { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  isSelfVault?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  isOnline,
  isSelfVault,
}) => {
  const [imgError, setImgError] = useState(false);

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'MC';

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]}`}>
      {src && !imgError && !isSelfVault ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full rounded-full object-cover border border-zinc-200 dark:border-zinc-700/80 bg-zinc-200 dark:bg-zinc-800"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full flex items-center justify-center font-display font-semibold border ${
            isSelfVault
              ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-300 dark:border-zinc-700'
          }`}
        >
          {initials}
        </div>
      )}
      {typeof isOnline === 'boolean' && isOnline && !isSelfVault && (
        <span
          aria-label="Aktif"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900"
        />
      )}
    </div>
  );
};
