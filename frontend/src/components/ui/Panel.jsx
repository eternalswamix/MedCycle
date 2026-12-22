import Icon from './Icon.jsx';

const HEADER_TONES = {
  default: 'border-slate-100 bg-white dark:border-slate-800/80 dark:bg-[#0e172a]',
  danger: 'border-rose-100 bg-gradient-to-r from-[#fff1f2] via-[#fff7f7] to-white dark:border-rose-500/20 dark:bg-gradient-to-r dark:from-[#1f121b] dark:via-[#121626] dark:to-[#0d1526]',
  warning: 'border-amber-100 bg-gradient-to-r from-[#fffbeb] via-[#fffdf4] to-white dark:border-amber-500/20 dark:bg-gradient-to-r dark:from-[#1b1615] dark:via-[#111524] dark:to-[#0d1526]',
  success: 'border-emerald-100 bg-gradient-to-r from-[#ecfdf5] via-[#f6fefb] to-white dark:border-emerald-500/20 dark:bg-gradient-to-r dark:from-[#0c1e1d] dark:via-[#0d1525] dark:to-[#0d1526]',
};

const ICON_TONES = {
  default: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
  danger: 'bg-red-500 text-white shadow-xs shadow-red-500/25',
  warning: 'bg-amber-500 text-white shadow-xs shadow-amber-500/25',
  success: 'bg-emerald-500 text-white shadow-xs shadow-emerald-500/25',
};

export default function Panel({
  title,
  description,
  icon,
  tone = 'default',
  action,
  children,
  className = '',
  bodyClassName = 'p-5',
}) {
  const hasHeader = Boolean(title || action);
  const headerClass = HEADER_TONES[tone] ?? HEADER_TONES.default;
  const iconClass = ICON_TONES[tone] ?? ICON_TONES.default;

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_6px_22px_-6px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-[#0b1222] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_12px_28px_-10px_rgba(0,0,0,0.65)] ${className}`}
    >
      {hasHeader && (
        <header className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 ${headerClass}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
                <Icon name={icon} className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  {title}
                </h2>
              )}
              {description && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {description}
                </p>
              )}
            </div>
          </div>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
