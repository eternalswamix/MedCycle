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
  const width = 96;
  const height = 42;

  const coords = safePoints.map((val, idx) => {
    const x = (idx / (safePoints.length - 1)) * width;
    const y = height - 4 - ((val - minVal) / span) * (height - 10);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-11 w-24 shrink-0 overflow-visible" aria-hidden="true">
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
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HealthRing({ percentage = 0 }) {
  const clamped = Math.max(0, Math.min(100, percentage));
  const radius = 23;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg viewBox="0 0 60 60" className="h-14 w-14 shrink-0 -rotate-90" aria-hidden="true">
      <circle
        cx="30"
        cy="30"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="6.5"
        className="text-emerald-100 dark:text-emerald-950/70"
      />
      <circle
        cx="30"
        cy="30"
        r={radius}
        fill="none"
        stroke="#10b981"
        strokeWidth="6.5"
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
    <div className="relative z-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Total Stock Value */}
      <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-white via-[#fbfdff] to-[#eff6ff] p-5 shadow-[0_6px_22px_-6px_rgba(37,99,235,0.14)] transition hover:border-blue-300 hover:shadow-md dark:border-blue-500/20 dark:bg-gradient-to-br dark:from-[#0f1b33] dark:via-[#0b1425] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-blue-400/35">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
            <Icon name="inventory" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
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
            <p className="mt-1 truncate text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {loading ? 'Loading...' : `${totalUnits.toLocaleString('en-IN')} units`}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {loading ? '—' : `across ${medicineCount} active SKUs`}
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
      <div className="rounded-2xl border border-orange-200 bg-gradient-to-br from-white via-[#fffdfb] to-[#fff4ed] p-5 shadow-[0_6px_22px_-6px_rgba(249,115,22,0.14)] transition hover:border-orange-300 hover:shadow-md dark:border-amber-500/20 dark:bg-gradient-to-br dark:from-[#1b1615] dark:via-[#0e1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-amber-400/35">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm shadow-amber-500/25">
            <Icon name="warning" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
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
            <p className="mt-1 truncate text-xs font-semibold text-orange-600 dark:text-orange-400">
              {loading ? 'Scanning...' : `${expiring7DaysCount} critical (≤ 7d)`}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              within 30 days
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
      <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-white via-[#fcfbff] to-[#f4f1ff] p-5 shadow-[0_6px_22px_-6px_rgba(139,92,246,0.14)] transition hover:border-violet-300 hover:shadow-md dark:border-violet-500/20 dark:bg-gradient-to-br dark:from-[#15132b] dark:via-[#0d1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-violet-400/35">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm shadow-emerald-500/25">
            <Icon name="shield" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            At Risk Batches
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
            <p className="mt-1 truncate text-xs font-semibold text-rose-600 dark:text-rose-400">
              {loading ? 'Evaluating...' : `${expiredQuarantineCount} expired / hold`}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              need attention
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
      <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-white via-[#fafffd] to-[#ecfdf5] p-5 shadow-[0_6px_22px_-6px_rgba(16,185,129,0.14)] transition hover:border-emerald-300 hover:shadow-md dark:border-emerald-500/20 dark:bg-gradient-to-br dark:from-[#0c1d1c] dark:via-[#0c1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_-10px_rgba(0,0,0,0.65)] dark:hover:border-emerald-400/35">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-500 text-white shadow-sm shadow-teal-500/25">
            <Icon name="pill" className="h-4 w-4" />
          </span>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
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
            <p className="mt-1 truncate text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {loading ? 'Scoring...' : `${healthyBatchesCount} healthy batches`}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              stable rotation
            </p>
          </div>
          {!loading && <HealthRing percentage={stockHealthPct} />}
        </div>
      </div>
    </div>
  );
}
