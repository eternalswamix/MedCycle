import Icon from './Icon.jsx';
import { SkeletonBlock } from './Skeleton.jsx';

const TONES = {
  default: 'bg-teal-50 text-brand-teal ring-teal-200/60',
  warning: 'bg-amber-50 text-amber-600 ring-amber-200/60',
  danger: 'bg-red-50 text-red-600 ring-red-200/60',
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
  const iconStyle = TONES[tone] ?? TONES.default;

  return (
    <div className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 hover:border-slate-300/80 hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </p>
        </div>
        {icon && (
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset transition-transform duration-150 group-hover:scale-105 ${iconStyle}`}
          >
            <Icon name={icon} className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        {loading ? (
          <SkeletonBlock className="h-7 w-24" />
        ) : (
          <p className="break-words text-2xl font-bold tabular-nums tracking-tight text-slate-900">
            {value}
          </p>
        )}
        {!loading && isEstimate && (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            Est.
          </span>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
