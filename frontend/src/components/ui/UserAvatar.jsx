import { useMemo, useState } from 'react';

const DICEBEAR_SLICE_BASE = 'https://api.dicebear.com/11.x/slice/svg';

function buildUserAvatarUrl(user, size = 64) {
  const seed = String(
    user?.id || user?.email || user?.full_name || 'pill-safe-user'
  ).trim();
  const clampedSize = Math.min(4096, Math.max(16, Math.round(size)));
  const params = new URLSearchParams({
    seed,
    size: String(clampedSize),
    borderRadius: '50',
  });
  return `${DICEBEAR_SLICE_BASE}?${params.toString()}`;
}

export default function UserAvatar({ user, size = 32, className = '' }) {
  const avatarUrl = useMemo(() => buildUserAvatarUrl(user, size * 2), [user, size]);
  const [failedUrl, setFailedUrl] = useState(null);
  const initial = (user?.full_name || user?.email || 'U').charAt(0).toUpperCase();
  const showFallback = !avatarUrl || failedUrl === avatarUrl;

  if (showFallback) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-navy to-brand-teal text-xs font-semibold text-white shadow-2xs ${className}`}
      >
        {initial}
      </span>
    );
  }

  return (
    <img
      src={avatarUrl}
      alt={user?.full_name ? `${user.full_name} avatar` : 'User avatar'}
      width={size}
      height={size}
      loading="eager"
      decoding="async"
      onError={() => setFailedUrl(avatarUrl)}
      className={`shrink-0 rounded-full object-cover bg-slate-100 dark:bg-slate-800 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
