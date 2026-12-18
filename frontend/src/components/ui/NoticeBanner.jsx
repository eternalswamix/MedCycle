import Icon from './Icon.jsx';

// A highlighted message box.
//   variant:
//     'info'     -> general information
//     'warning'  -> caution
//     'danger'   -> safety messages, such as isolating expired or quarantined stock
//     'estimate' -> the "Estimate Only" notice. It has a default title and text,
//                   so <NoticeBanner variant="estimate" /> works on its own.
//   title      -> bold heading (the estimate variant defaults to "Estimate Only")
//   children   -> the message text (the estimate variant has a default)
const DEFAULT_ESTIMATE_TEXT =
  'Forecast and risk figures are statistical estimates, not guarantees. Always apply professional pharmacy judgement before acting on them.';

const VARIANTS = {
  info: {
    box: 'border-brand-teal/30 bg-brand-light text-brand-navy',
    icon: 'info',
  },
  warning: {
    box: 'border-amber-300 bg-amber-50 text-amber-900',
    icon: 'warning',
  },
  danger: {
    box: 'border-red-300 bg-red-50 text-red-900',
    icon: 'shield',
  },
  estimate: {
    box: 'border-brand-teal/40 bg-brand-light text-brand-navy',
    icon: 'info',
    defaultTitle: 'Estimate Only',
  },
};

export default function NoticeBanner({ variant = 'info', title, children, className = '' }) {
  const style = VARIANTS[variant] ?? VARIANTS.info;
  const heading = title ?? style.defaultTitle;
  const body = children ?? (variant === 'estimate' ? DEFAULT_ESTIMATE_TEXT : null);

  return (
    <div
      role="note"
      className={`flex gap-3 rounded-xl border p-4 text-sm ${style.box} ${className}`}
    >
      <Icon name={style.icon} className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0">
        {heading && <p className="font-semibold">{heading}</p>}
        {body && <div className={heading ? 'mt-0.5' : ''}>{body}</div>}
      </div>
    </div>
  );
}