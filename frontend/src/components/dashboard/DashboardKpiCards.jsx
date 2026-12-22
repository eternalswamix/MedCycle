import Icon from '../ui/Icon.jsx';
import { SkeletonBlock } from '../ui/Skeleton.jsx';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function MiniSparkline({ points = [], stroke = '#2563eb', fillId = 'spark-blue' }) {
  const safePoints = points.length >= 2 ? points : [20, 32, 26, 40, 35, 48];
  const minVal = Math.min(...safePoints);
  const maxVal = Math.max(...safePoints);
  const span = Math.max(1, maxVal - minVal);
  const width = 92;
  const height = 38;

  const coords = safePoints.map((val, idx) => {
    const x = (idx / (safePoints.length - 1)) * width;
    const y = height - 4 - ((val - minVal) / span) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-10 w-24 shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${fillId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HealthRing({ percentage = 0 }) {
  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0 -rotate-90" aria-hidden="true">
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        className="text-emerald-100 dark:text-emerald-950/70"
      />
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        stroke="#10b981"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
      />
    </svg>
  );
}

export default function DashboardKpiCards({
  totalStockValue = 0,
  totalUnits = 0,
  medicineCount = 0,
  expiringSoonCount = 0,
  expiring7DaysCount = 0,
  atRiskCount = 0,
  expiredQuarantineCount = 0,
  stockHealthPct = 100,
  healthyBatchesCount = 0,
  sparklines = {},
  loading = false,
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Total Stock Value */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:border-blue-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-inset ring-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900">
            <Icon name="inventory" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Total Stock Value
          </p>
        </div>

        <div className="mt-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            {loading ? (
              <SkeletonBlock className="h-7 w-28" />
            ) : (
              <p className="truncate text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {currency.format(totalStockValue)}
              </p>
            )}
            <p className="mt-1 truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {loading
                ? 'Calculating valuation...'
                : `${totalUnits.toLocaleString('en-IN')} units · ${medicineCount} SKUs`}
            </p>
          </div>
          {!loading && (
            <MiniSparkline
              points={sparklines.stockValue}
              stroke="#2563eb"
              fillId="mc-kpi-value"
            />
          )}
        </div>
      </div>

      {/* 2. Expiring Soon */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:border-amber-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-900">
            <Icon name="warning" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Expiring Soon
          </p>
        </div>

        <div className="mt-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            {loading ? (
              <SkeletonBlock className="h-7 w-16" />
            ) : (
              <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {expiringSoonCount.toLocaleString('en-IN')}
              </p>
            )}
            <p className="mt-1 truncate text-xs font-medium text-amber-700 dark:text-amber-400">
              {loading
                ? 'Scanning 30d horizon...'
                : `${expiring7DaysCount} critical (≤7d) · within 30d`}
            </p>
          </div>
          {!loading && (
            <MiniSparkline
              points={sparklines.expiring}
              stroke="#f97316"
              fillId="mc-kpi-expiring"
            />
          )}
        </div>
      </div>

      {/* 3. At-Risk Batches */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:border-purple-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900">
            <Icon name="shield" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            At-Risk Batches
          </p>
        </div>

        <div className="mt-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            {loading ? (
              <SkeletonBlock className="h-7 w-16" />
            ) : (
              <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {atRiskCount.toLocaleString('en-IN')}
              </p>
            )}
            <p className="mt-1 truncate text-xs font-medium text-rose-600 dark:text-rose-400">
              {loading
                ? 'Evaluating alerts...'
                : `${expiredQuarantineCount} expired/quarantine need action`}
            </p>
          </div>
          {!loading && (
            <MiniSparkline
              points={sparklines.atRisk}
              stroke="#8b5cf6"
              fillId="mc-kpi-risk"
            />
          )}
        </div>
      </div>

      {/* 4. Stock Health */}
      <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:border-emerald-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-brand-teal ring-1 ring-inset ring-teal-100 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-900">
            <Icon name="pill" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Stock Health
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            {loading ? (
              <SkeletonBlock className="h-7 w-16" />
            ) : (
              <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {stockHealthPct}%
              </p>
            )}
            <p className="mt-1 truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {loading
                ? 'Scoring shelf life...'
                : `${healthyBatchesCount} safe batches`}
            </p>
          </div>
          {!loading && <HealthRing percentage={stockHealthPct} />}
        </div>
      </div>
    </div>
  );
}
