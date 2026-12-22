import Icon from './Icon.jsx';
import { SkeletonBlock } from './Skeleton.jsx';

const CARD_TONES = {
  default: {
    card: 'border-blue-200 bg-gradient-to-br from-white via-[#fbfdff] to-[#eff6ff] shadow-[0_6px_22px_-6px_rgba(37,99,235,0.13)] hover:border-blue-300 dark:border-blue-500/20 dark:bg-gradient-to-br dark:from-[#0f1b33] dark:via-[#0b1425] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-blue-400/35',
    icon: 'bg-blue-600 text-white shadow-sm shadow-blue-600/25',
  },
  warning: {
    card: 'border-orange-200 bg-gradient-to-br from-white via-[#fffdfb] to-[#fff4ed] shadow-[0_6px_22px_-6px_rgba(249,115,22,0.13)] hover:border-orange-300 dark:border-amber-500/20 dark:bg-gradient-to-br dark:from-[#1b1615] dark:via-[#0e1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-amber-400/35',
    icon: 'bg-amber-500 text-white shadow-sm shadow-amber-500/25',
  },
  danger: {
    card: 'border-rose-200 bg-gradient-to-br from-white via-[#fffbfb] to-[#fff1f2] shadow-[0_6px_22px_-6px_rgba(239,68,68,0.13)] hover:border-rose-300 dark:border-rose-500/25 dark:bg-gradient-to-br dark:from-[#1e121a] dark:via-[#101424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-rose-400/40',
    icon: 'bg-red-500 text-white shadow-sm shadow-red-500/25',
  },
  success: {
    card: 'border-emerald-200 bg-gradient-to-br from-white via-[#fafffd] to-[#ecfdf5] shadow-[0_6px_22px_-6px_rgba(16,185,129,0.13)] hover:border-emerald-300 dark:border-emerald-500/20 dark:bg-gradient-to-br dark:from-[#0c1d1c] dark:via-[#0c1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-emerald-400/35',
    icon: 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/25',
  },
};

export default function StatCard({
  label,
  value = '—',
  hint,
  icon,
  tone = 'default',
  isEstimate = false,
  loading = false,
}) {
  const styles = CARD_TONES[tone] ?? CARD_TONES.default;

  return (
    <div
      className={`group rounded-2xl border p-5 transition-all duration-150 hover:shadow-md ${styles.card}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {label}
          </p>
        </div>
        {icon && (
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-105 ${styles.icon}`}
          >
            <Icon name={icon} className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        {loading ? (
          <SkeletonBlock className="h-7 w-24" />
        ) : (
          <p className="break-words text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
            {value}
          </p>
        )}
        {!loading && isEstimate && (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Est.
          </span>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}
