import Icon from './Icon.jsx';

// A single KPI number card.
//   label       -> what the number means
//   value       -> the number or text to show (defaults to a dash while loading)
//   hint        -> small text under the number
//   icon        -> an <Icon /> name
//   tone        -> colours the icon: 'default' | 'warning' | 'danger'
//   isEstimate  -> adds an "Estimate" tag. Use it for forecast and risk figures.
const TONES = {
  default: 'bg-brand-light text-brand-teal',
  warning: 'bg-amber-100 text-amber-700',
  danger: 'bg-red-100 text-red-700',
};

export default function StatCard({
  label,
  value = '—',
  hint,
  icon,
  tone = 'default',
  isEstimate = false,
}) {
  const iconStyle = TONES[tone] ?? TONES.default;

  return (
    <div className="rounded-xl border border-brand-navy/10 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-brand-grey/80">{label}</p>
          {isEstimate && (
            <span className="mt-1 inline-block rounded-full bg-brand-light px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-brand-teal">
              Estimate
            </span>
          )}
        </div>
        {icon && (
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconStyle}`}
          >
            <Icon name={icon} />
          </span>
        )}
      </div>
      <p className="mt-3 break-words text-3xl font-semibold tracking-tight text-brand-navy">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-brand-grey/80">{hint}</p>}
    </div>
  );
}