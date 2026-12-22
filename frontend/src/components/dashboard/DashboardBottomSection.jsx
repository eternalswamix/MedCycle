import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Icon from '../ui/Icon.jsx';
import { SkeletonBlock } from '../ui/Skeleton.jsx';
import { usePreferences } from '../../hooks/usePreferences.js';

const BAR_COLORS = [
  'bg-blue-500',
  'bg-violet-500',
  'bg-orange-500',
  'bg-emerald-500',
  'bg-indigo-400',
];

const ICON_TONES = [
  'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300',
  'bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300',
  'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-300',
  'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
  'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300',
];

function TrendTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const val = Number(payload[0]?.value ?? 0);
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <p className="font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <p className="mt-0.5 text-slate-600 dark:text-slate-300">
        Dispensed: <strong className="tabular-nums text-violet-600 dark:text-violet-300">{val.toLocaleString('en-IN')} units</strong>
      </p>
    </div>
  );
}

export default function DashboardBottomSection({
  topMedicines = [],
  trendSeriesByWindow = {},
  riskOptimization = {},
  loading = false,
}) {
  const { theme } = usePreferences();
  const [trendRange, setTrendRange] = useState('30D');
  const isDark = theme === 'dark';

  const activeTrendSeries = useMemo(
    () => trendSeriesByWindow[trendRange] ?? [],
    [trendRange, trendSeriesByWindow]
  );

  const peakTrendUnits = useMemo(() => {
    if (!activeTrendSeries.length) return 0;
    return Math.max(...activeTrendSeries.map((pt) => Number(pt.units || 0)));
  }, [activeTrendSeries]);

  const maxMedDemand = useMemo(
    () => Math.max(1, ...topMedicines.map((m) => Number(m.totalUnits || 0))),
    [topMedicines]
  );

  const optimizationPct = Number(riskOptimization.scorePct ?? 100);
  const resolvedCount = Number(riskOptimization.resolvedCount ?? 0);
  const urgentRemaining = Number(riskOptimization.urgentRemaining ?? 0);

  return (
    <div className="relative z-10 grid gap-6 lg:grid-cols-12">
      {/* 1. Top Medicines by Demand */}
      <section
        aria-labelledby="top-demand-heading"
        className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-gradient-to-br dark:from-[#0e172a] dark:to-[#0a111f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_12px_30px_-10px_rgba(0,0,0,0.65)] lg:col-span-5"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
              <Icon name="inventory" className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="top-demand-heading"
                className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Top Medicines by Demand
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Based on recent dispensing records
              </p>
            </div>
          </div>
          <Link
            to="/forecast"
            className="shrink-0 text-xs font-semibold text-blue-600 hover:text-blue-800 dark:text-cyan-400"
          >
            View Details →
          </Link>
        </div>

        {loading ? (
          <div className="space-y-3" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-8 w-full rounded-lg" />
            ))}
          </div>
        ) : topMedicines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-slate-50/70 p-6 text-center dark:bg-slate-800/40">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No dispensing history yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Record sales or ward usage in Inventory to see top-moving medicines.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {topMedicines.slice(0, 5).map((med, idx) => {
              const barWidth = Math.max(8, Math.round((med.totalUnits / maxMedDemand) * 100));
              return (
                <li key={med.medicineId} className="flex items-center gap-3 text-xs">
                  <span className="w-4 shrink-0 text-center font-semibold tabular-nums text-slate-400">
                    {idx + 1}
                  </span>
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${ICON_TONES[idx % ICON_TONES.length]}`}
                  >
                    <Icon name="pill" className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-900 dark:text-slate-100">
                    {med.medicineName}
                  </span>
                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                    {med.totalUnits.toLocaleString('en-IN')} units
                  </span>
                  <div className="hidden h-2 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 sm:block">
                    <div
                      className={`h-full rounded-full ${BAR_COLORS[idx % BAR_COLORS.length]}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <span className="w-11 shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-center text-[10px] font-semibold tabular-nums text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {med.sharePct}%
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 2. Stock Trend (7D / 30D / 90D) */}
      <section
        aria-labelledby="stock-trend-heading"
        className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-gradient-to-br dark:from-[#0e172a] dark:to-[#0a111f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_12px_30px_-10px_rgba(0,0,0,0.65)] lg:col-span-4"
      >
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
              <Icon name="trendingUp" className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="stock-trend-heading"
                className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Stock Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dispensing volume over time
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Stock trend range"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            {['7D', '30D', '90D'].map((win) => {
              const active = trendRange === win;
              return (
                <button
                  key={win}
                  type="button"
                  onClick={() => setTrendRange(win)}
                  aria-pressed={active}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {win}
                </button>
              );
            })}
          </div>
        </div>

        {!loading && peakTrendUnits > 0 && (
          <div className="mb-1 flex justify-end">
            <span className="rounded-lg bg-violet-600 px-2 py-0.5 text-[10px] font-bold tabular-nums text-white shadow-xs">
              Peak: {peakTrendUnits.toLocaleString('en-IN')} units
            </span>
          </div>
        )}

        {loading ? (
          <SkeletonBlock className="mt-2 h-44 w-full rounded-xl" />
        ) : activeTrendSeries.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-slate-50/70 p-6 text-center dark:bg-slate-800/40">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No movement in {trendRange}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Stock movements will chart here automatically.
            </p>
          </div>
        ) : (
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activeTrendSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="mcTrendPurpleGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#7c3aed" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#7c3aed" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#334155' : '#e2e8f0'}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={26}
                  padding={{ left: 8, right: 8 }}
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                />
                <YAxis
                  width={38}
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                />
                <Tooltip content={<TrendTooltip />} />
                <Area
                  type="monotone"
                  dataKey="units"
                  stroke="#7c3aed"
                  strokeWidth={2.4}
                  fill="url(#mcTrendPurpleGrad)"
                  dot={{ r: 2.5, fill: isDark ? '#0d1526' : '#fff', stroke: '#8b5cf6', strokeWidth: 2 }}
                  activeDot={{ r: 4.5, fill: '#8b5cf6' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 3. Risk Reduction Insights */}
      <section
        aria-labelledby="risk-reduction-heading"
        className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-gradient-to-br from-[#ecfdf5] via-[#f6fefb] to-white p-5 shadow-[0_6px_22px_-6px_rgba(16,185,129,0.14)] dark:border-emerald-500/20 dark:bg-gradient-to-br dark:from-[#0c1e1d] dark:via-[#0b1424] dark:to-[#09101f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_30px_-10px_rgba(0,0,0,0.65)] lg:col-span-3"
      >
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300">
              <Icon name="shield" className="h-4 w-4" />
            </span>
            <h2
              id="risk-reduction-heading"
              className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
            >
              Risk Reduction
            </h2>
          </div>

          <div className="mt-4 flex items-end justify-between gap-3">
            <div>
              {loading ? (
                <SkeletonBlock className="h-9 w-20" />
              ) : (
                <div className="flex items-baseline gap-2">
                  <p className="text-3xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                    {optimizationPct}%
                  </p>
                  {resolvedCount > 0 && (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      ↑ {resolvedCount} resolved
                    </span>
                  )}
                </div>
              )}
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Safe &amp; mitigated batch score
              </p>
            </div>

            <div className="flex items-end gap-1.5" aria-hidden="true">
              {[38, 56, 74, 96].map((hPct, i) => (
                <span
                  key={hPct}
                  style={{ height: `${Math.round((hPct / 100) * 44)}px` }}
                  className={`w-2.5 rounded-t-md ${
                    i === 0
                      ? 'bg-emerald-200 dark:bg-emerald-900'
                      : i === 1
                        ? 'bg-emerald-300 dark:bg-emerald-800'
                        : i === 2
                          ? 'bg-emerald-400 dark:bg-emerald-700'
                          : 'bg-emerald-500'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        <Link
          to="/risk-alerts"
          className="mt-5 flex items-center justify-between gap-2.5 rounded-xl border border-amber-200/80 bg-gradient-to-r from-amber-50/80 to-emerald-50/50 px-3.5 py-2.5 text-xs text-slate-700 transition hover:border-amber-300 dark:border-slate-700 dark:from-slate-800 dark:to-slate-800/70 dark:text-slate-200"
        >
          <span className="flex items-center gap-2">
            <Icon name="lightbulb" className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              {loading
                ? 'Analyzing risk posture...'
                : urgentRemaining > 0
                  ? `${urgentRemaining} urgent batch${urgentRemaining === 1 ? '' : 'es'} need review to boost optimization.`
                  : 'Great! Your inventory risk is well optimized.'}
            </span>
          </span>
          <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </Link>
      </section>
    </div>
  );
}
