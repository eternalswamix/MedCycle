import Icon from './Icon.jsx';

const DEFAULT_ESTIMATE_TEXT =
  'Forecast and risk figures are statistical estimates. Always apply professional pharmacy judgement before acting on them.';

const VARIANTS = {
  info: {
    box: 'border-slate-200 bg-slate-50 text-slate-700',
    icon: 'info',
  },
  warning: {
    box: 'border-amber-200 bg-amber-50/80 text-amber-900',
    icon: 'warning',
  },
  danger: {
    box: 'border-red-200 bg-red-50/80 text-red-900',
    icon: 'shield',
  },
  estimate: {
    box: 'border-teal-200 bg-teal-50/60 text-slate-800',
    icon: 'info',
  },
};

export default function NoticeBanner({ variant = 'info', title, children, className = '' }) {
  const style = VARIANTS[variant] ?? VARIANTS.info;
  const body = children ?? (variant === 'estimate' ? DEFAULT_ESTIMATE_TEXT : null);

  return (
    <div
      role="note"
      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${style.box} ${className}`}
    >
      <Icon name={style.icon} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        {title && <span className="font-semibold">{title}: </span>}
        {body}
      </div>
    </div>
  );
}
