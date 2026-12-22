import { Link } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import { SkeletonBlock } from '../ui/Skeleton.jsx';

const SEVERITY_STYLES = {
  EXPIRED: {
    pillLabel: 'Expired',
    pillClass: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
    iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300',
  },
  QUARANTINE: {
    pillLabel: 'Quarantine',
    pillClass: 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
    iconBg: 'bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300',
  },
  HIGH: {
    pillLabel: 'Expiring Soon',
    pillClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    iconBg: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-300',
  },
  MEDIUM: {
    pillLabel: 'Watchlist',
    pillClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
    iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
  },
  LOW: {
    pillLabel: 'Low Risk',
    pillClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
};

function formatDaysLabel(days) {
  if (days == null) return '';
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires today';
  return `${days}d`;
}

export default function UrgentAlertsPanel({
  alerts = [],
  urgentTotal = 0,
  loading = false,
}) {
  return (
    <section
      aria-labelledby="urgent-alerts-heading"
      className="relative z-10 flex flex-col overflow-hidden rounded-2xl border border-rose-200 bg-gradient-to-b from-[#fff1f2] via-[#fff7f7] to-white shadow-[0_6px_22px_-6px_rgba(239,68,68,0.14)] dark:border-rose-500/25 dark:bg-gradient-to-b dark:from-[#1f121b] dark:via-[#111524] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_30px_-10px_rgba(0,0,0,0.65)]"
    >
      <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-500 text-white shadow-xs shadow-red-500/25">
            <Icon name="warning" className="h-4 w-4" />
          </span>
          <h2
            id="urgent-alerts-heading"
            className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
          >
            Urgent Alerts
          </h2>
          {!loading && urgentTotal > 0 && (
            <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold tabular-nums text-white">
              {urgentTotal}
            </span>
          )}
        </div>
        <Link
          to="/risk-alerts"
          className="text-xs font-semibold text-blue-600 transition hover:text-blue-800 dark:text-cyan-400"
        >
          View All →
        </Link>
      </div>

      <div className="flex-1 p-3.5 pt-2">
        {loading ? (
          <div className="space-y-2.5" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3 rounded-xl bg-white/90 p-3">
                <div className="flex items-center gap-3">
                  <SkeletonBlock className="h-9 w-9 rounded-xl" />
                  <div className="space-y-1.5">
                    <SkeletonBlock className="h-3.5 w-28" />
                    <SkeletonBlock className="h-3 w-36" />
                  </div>
                </div>
                <SkeletonBlock className="h-5 w-20 rounded-full" />
              </div>
            ))}
          </div>
        ) : alerts.length === 0 ? (
          <div className="flex h-full min-h-[11rem] flex-col items-center justify-center rounded-xl bg-white/80 p-6 text-center dark:bg-slate-800/40">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Icon name="check" className="h-4 w-4" />
            </span>
            <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
              All clear
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              No unresolved urgent batch alerts.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {alerts.slice(0, 3).map((alert) => {
              const style = SEVERITY_STYLES[alert.risk_level] ?? SEVERITY_STYLES.HIGH;
              return (
                <li key={alert.id}>
                  <Link
                    to={`/risk-alerts?risk_level=${encodeURIComponent(alert.risk_level)}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-rose-100/70 bg-white/95 px-3.5 py-2.5 shadow-[0_2px_6px_rgba(15,23,42,0.03)] transition hover:border-rose-200 hover:shadow-sm dark:border-slate-800 dark:bg-[#0d1629]/90 dark:hover:border-rose-500/35 dark:hover:bg-[#131e36]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${style.iconBg}`}
                      >
                        <Icon name="pill" className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {alert.medicine_name}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          Batch {alert.batch_number} – {formatDaysLabel(alert.days_to_expiry)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${style.pillClass}`}
                    >
                      {style.pillLabel}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
