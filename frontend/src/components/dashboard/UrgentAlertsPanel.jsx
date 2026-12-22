import { Link } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import { SkeletonBlock } from '../ui/Skeleton.jsx';

const SEVERITY_STYLES = {
  EXPIRED: {
    pillLabel: 'Expired',
    pillClass: 'bg-red-100 text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-900',
    iconBg: 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-300',
  },
  QUARANTINE: {
    pillLabel: 'Quarantine',
    pillClass: 'bg-purple-100 text-purple-700 ring-1 ring-inset ring-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:ring-purple-900',
    iconBg: 'bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300',
  },
  HIGH: {
    pillLabel: 'Expiring Soon',
    pillClass: 'bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-900',
    iconBg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
  },
  MEDIUM: {
    pillLabel: 'Watchlist',
    pillClass: 'bg-sky-100 text-sky-800 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-900',
    iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
  },
  LOW: {
    pillLabel: 'Low Risk',
    pillClass: 'bg-emerald-100 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900',
    iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
};

function formatDaysLabel(days) {
  if (days == null) return '';
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires today';
  return `${days}d left`;
}

export default function UrgentAlertsPanel({
  alerts = [],
  urgentTotal = 0,
  loading = false,
}) {
  return (
    <section
      aria-labelledby="urgent-alerts-heading"
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rose-100/80 bg-gradient-to-r from-rose-50/90 via-rose-50/50 to-white px-5 py-3.5 dark:border-slate-800 dark:from-rose-950/35 dark:via-slate-900 dark:to-slate-900">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-400">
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

      <div className="flex-1 p-3">
        {loading ? (
          <div className="space-y-3 p-2" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-3">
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
          <div className="flex h-full min-h-[11rem] flex-col items-center justify-center rounded-xl bg-slate-50/70 p-6 text-center dark:bg-slate-800/40">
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
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {alerts.slice(0, 4).map((alert) => {
              const style = SEVERITY_STYLES[alert.risk_level] ?? SEVERITY_STYLES.HIGH;
              return (
                <li key={alert.id}>
                  <Link
                    to={`/risk-alerts?risk_level=${encodeURIComponent(alert.risk_level)}`}
                    className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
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
                          Batch {alert.batch_number} · {formatDaysLabel(alert.days_to_expiry)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${style.pillClass}`}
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
