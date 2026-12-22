import Icon from './Icon.jsx';

const DEFAULT_ESTIMATE_TEXT =
  'Forecast and risk figures are statistical estimates. Always apply professional pharmacy judgement before acting on them.';

const VARIANTS = {
  info: {
    box: 'border-slate-200 bg-white text-slate-700 shadow-2xs dark:border-slate-800 dark:bg-[#0c1426] dark:text-slate-200',
    iconBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    icon: 'info',
  },
  warning: {
    box: 'border-amber-200 bg-gradient-to-r from-[#fffbeb] to-white text-amber-950 shadow-2xs dark:border-amber-500/25 dark:bg-gradient-to-r dark:from-[#1b1615] dark:to-[#0c1425] dark:text-amber-200',
    iconBg: 'bg-amber-500 text-white',
    icon: 'warning',
  },
  danger: {
    box: 'border-rose-200 bg-gradient-to-r from-[#fff1f2] to-white text-rose-950 shadow-2xs dark:border-rose-500/25 dark:bg-gradient-to-r dark:from-[#1e121a] dark:to-[#0c1425] dark:text-rose-200',
    iconBg: 'bg-red-500 text-white',
    icon: 'shield',
  },
  estimate: {
    box: 'border-blue-200 bg-gradient-to-r from-[#eff6ff] to-white text-slate-800 shadow-2xs dark:border-blue-500/25 dark:bg-gradient-to-r dark:from-[#0f1b33] dark:to-[#0c1425] dark:text-slate-200',
    iconBg: 'bg-blue-600 text-white',
    icon: 'info',
  },
};

export default function NoticeBanner({ variant = 'info', title, children, className = '' }) {
  const style = VARIANTS[variant] ?? VARIANTS.info;
  const body = children ?? (variant === 'estimate' ? DEFAULT_ESTIMATE_TEXT : null);

  return (
    <div
      role="note"
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-xs leading-relaxed ${style.box} ${className}`}
    >
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${style.iconBg}`}>
        <Icon name={style.icon} className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        {title && <span className="font-semibold">{title}: </span>}
        {body}
      </div>
    </div>
  );
}
