import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SkeletonBlock } from '../ui/Skeleton.jsx';
import { usePreferences } from '../../hooks/usePreferences.js';

const RISK_LEVEL_META = [
  {
    level: 'EXPIRED',
    label: 'Expired',
    shortLabel: 'Expired',
    subtitle: 'Isolate · Do not dispense',
    color: '#ef4444',
    barClass: 'bg-red-500',
    activeBg: 'border-red-200 bg-red-50/75 dark:border-red-900/60 dark:bg-red-950/30',
  },
  {
    level: 'QUARANTINE',
    label: 'Quarantine',
    shortLabel: 'Quarantine',
    subtitle: 'Safety hold · Review',
    color: '#a855f7',
    barClass: 'bg-purple-500',
    activeBg: 'border-purple-200 bg-purple-50/75 dark:border-purple-900/60 dark:bg-purple-950/30',
  },
  {
    level: 'HIGH',
    label: 'High risk',
    shortLabel: 'High',
    subtitle: 'Expires ≤ 30d or excess stock',
    color: '#f97316',
    barClass: 'bg-orange-500',
    activeBg: 'border-orange-200 bg-orange-50/75 dark:border-orange-900/60 dark:bg-orange-950/30',
  },
  {
    level: 'MEDIUM',
    label: 'Medium risk',
    shortLabel: 'Medium',
    subtitle: 'Monitor within 60d window',
    color: '#f59e0b',
    barClass: 'bg-amber-500',
    activeBg: 'border-amber-200 bg-amber-50/75 dark:border-amber-900/60 dark:bg-amber-950/30',
  },
  {
    level: 'LOW',
    label: 'Low risk',
    shortLabel: 'Low',
    subtitle: 'Healthy shelf life',
    color: '#10b981',
    barClass: 'bg-emerald-500',
    activeBg: 'border-emerald-200 bg-emerald-50/75 dark:border-emerald-900/60 dark:bg-emerald-950/30',
  },
];

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function ChartTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: item.color }}
        />
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {item.label}
        </span>
      </div>
      <div className="mt-1.5 space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500 dark:text-slate-400">Batches:</span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {item.count.toLocaleString('en-IN')} ({item.pct}%)
          </span>
        </div>
        {item.units > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">Est. units at risk:</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {Math.round(item.units).toLocaleString('en-IN')}
            </span>
          </div>
        )}
        {item.valueInr > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">Value exposure:</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {inrFormatter.format(item.valueInr)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ExpiryRiskChart({
  counts = {},
  breakdown = null,
  loading = false,
  chartMode = 'donut',
}) {
  const navigate = useNavigate();
  const { theme } = usePreferences();
  const [hoveredLevel, setHoveredLevel] = useState(null);

  const isDark = theme === 'dark';

  const { items, totalCount, maxCount, urgentCount, mediumCount, lowCount } = useMemo(() => {
    const rawCounts = RISK_LEVEL_META.map((meta) => {
      const bInfo = breakdown?.[meta.level];
      const count = Number(bInfo?.count ?? counts?.[meta.level] ?? 0);
      return {
        ...meta,
        count,
        units: Number(bInfo?.units ?? 0),
        valueInr: Number(bInfo?.value_inr ?? 0),
      };
    });

    const total = rawCounts.reduce((sum, item) => sum + item.count, 0);
    const max = Math.max(1, ...rawCounts.map((item) => item.count));
    const enriched = rawCounts.map((item) => ({
      ...item,
      pct: total > 0 ? Math.round((item.count / total) * 100) : 0,
    }));

    const urgent = enriched
      .filter((i) => i.level === 'EXPIRED' || i.level === 'QUARANTINE' || i.level === 'HIGH')
      .reduce((sum, i) => sum + i.count, 0);
    const medium = enriched.find((i) => i.level === 'MEDIUM')?.count ?? 0;
    const low = enriched.find((i) => i.level === 'LOW')?.count ?? 0;

    return {
      items: enriched,
      totalCount: total,
      maxCount: max,
      urgentCount: urgent,
      mediumCount: medium,
      lowCount: low,
    };
  }, [breakdown, counts]);

  const nonZeroItems = useMemo(
    () => items.filter((item) => item.count > 0),
    [items]
  );

  const focusedItem = useMemo(
    () => items.find((item) => item.level === hoveredLevel) ?? null,
    [hoveredLevel, items]
  );

  function openLevel(level) {
    navigate(`/risk-alerts?risk_level=${encodeURIComponent(level)}`);
  }

  if (loading) {
    return (
      <div className="grid items-center gap-6 md:grid-cols-[220px_minmax(0,1fr)]" aria-hidden="true">
        <div className="flex items-center justify-center py-4">
          <SkeletonBlock className="h-44 w-44 rounded-full" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex justify-between">
                <SkeletonBlock className="h-3.5 w-28" />
                <SkeletonBlock className="h-3.5 w-14" />
              </div>
              <SkeletonBlock className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (totalCount === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-800/40">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <span className="text-lg font-bold">✓</span>
        </div>
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
          No unresolved batch risk alerts
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
          Add stock batches or run a risk scan from Risk Alerts to populate expiry classification insights.
        </p>
      </div>
    );
  }

  const urgentPct = Math.round((urgentCount / totalCount) * 100);
  const mediumPct = Math.round((mediumCount / totalCount) * 100);
  const lowPct = Math.round((lowCount / totalCount) * 100);

  return (
    <div className="space-y-5">
      {chartMode === 'bar' ? (
        <div className="h-64 w-full pt-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={items}
              margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              barSize={38}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={isDark ? '#334155' : '#e2e8f0'}
              />
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: isDark ? '#94a3b8' : '#475569',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: isDark ? '#94a3b8' : '#64748b',
                  fontSize: 11,
                }}
              />
              <Tooltip
                cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.12)' }}
                content={<ChartTooltip />}
              />
              <Bar
                dataKey="count"
                radius={[8, 8, 2, 2]}
                onClick={(entry) => {
                  if (entry?.level) openLevel(entry.level);
                }}
                className="cursor-pointer"
              >
                {items.map((item) => (
                  <Cell
                    key={item.level}
                    fill={item.color}
                    fillOpacity={
                      hoveredLevel && hoveredLevel !== item.level ? 0.4 : 1
                    }
                    onMouseEnter={() => setHoveredLevel(item.level)}
                    onMouseLeave={() => setHoveredLevel(null)}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="grid items-center gap-6 md:grid-cols-[224px_minmax(0,1fr)]">
          {/* Interactive Donut Chart with Center KPI */}
          <div className="relative mx-auto h-52 w-52 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZeroItems}
                  dataKey="count"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={62}
                  outerRadius={90}
                  paddingAngle={nonZeroItems.length > 1 ? 3 : 0}
                  cornerRadius={6}
                  minAngle={4}
                  stroke="none"
                  animationDuration={450}
                  onMouseEnter={(_, idx) => {
                    const target = nonZeroItems[idx];
                    if (target) setHoveredLevel(target.level);
                  }}
                  onMouseLeave={() => setHoveredLevel(null)}
                  onClick={(entry) => {
                    if (entry?.level) openLevel(entry.level);
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  {nonZeroItems.map((item) => {
                    const dimmed = hoveredLevel && hoveredLevel !== item.level;
                    return (
                      <Cell
                        key={item.level}
                        fill={item.color}
                        fillOpacity={dimmed ? 0.35 : 1}
                      />
                    );
                  })}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>

            {/* Center KPI Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              {focusedItem ? (
                <>
                  <span
                    className="text-2xl font-bold leading-none tracking-tight tabular-nums text-slate-900 dark:text-slate-100"
                  >
                    {focusedItem.count}
                  </span>
                  <span
                    className="mt-1 text-[11px] font-semibold"
                    style={{ color: focusedItem.color }}
                  >
                    {focusedItem.label} · {focusedItem.pct}%
                  </span>
                  {focusedItem.valueInr > 0 && (
                    <span className="mt-0.5 text-[10px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                      {inrFormatter.format(focusedItem.valueInr)}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="text-2xl font-bold leading-none tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                    {totalCount}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Active batches
                  </span>
                  <span className="mt-0.5 text-[10px] font-semibold text-orange-600 dark:text-orange-400">
                    {urgentPct}% urgent
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Interactive Ranked Breakdown */}
          <ul className="space-y-2">
            {items.map((item) => {
              const isHighlighted = hoveredLevel === item.level;
              const isDimmed = hoveredLevel && hoveredLevel !== item.level;
              return (
                <li key={item.level}>
                  <button
                    type="button"
                    onClick={() => openLevel(item.level)}
                    onMouseEnter={() => setHoveredLevel(item.level)}
                    onMouseLeave={() => setHoveredLevel(null)}
                    onFocus={() => setHoveredLevel(item.level)}
                    onBlur={() => setHoveredLevel(null)}
                    className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                      isHighlighted
                        ? item.activeBg
                        : 'border-transparent hover:border-slate-200 hover:bg-slate-50/80 dark:hover:border-slate-700 dark:hover:bg-slate-800/50'
                    } ${isDimmed ? 'opacity-65' : 'opacity-100'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <div className="min-w-0">
                          <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.label}
                          </span>
                          <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {item.count.toLocaleString('en-IN')}{' '}
                          <span className="font-medium text-slate-400 dark:text-slate-500">
                            ({item.pct}%)
                          </span>
                        </div>
                        {item.valueInr > 0 && (
                          <div className="text-[10px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                            {inrFormatter.format(item.valueInr)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                        style={{
                          width: item.count > 0 ? `${Math.max(4, (item.count / maxCount) * 100)}%` : '0%',
                        }}
                      />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Portfolio Exposure Composition Strip */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              Action needed: <strong className="tabular-nums">{urgentCount}</strong> ({urgentPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Watchlist: <strong className="tabular-nums">{mediumCount}</strong> ({mediumPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Healthy: <strong className="tabular-nums">{lowCount}</strong> ({lowPct}%)
            </span>
          </div>

          {urgentCount > 0 && (
            <Link
              to="/risk-alerts?risk_level=HIGH"
              className="font-semibold text-brand-teal hover:underline"
            >
              Review high-risk →
            </Link>
          )}
        </div>

        <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-700">
          {items.map((item) => {
            if (item.count <= 0) return null;
            const share = (item.count / totalCount) * 100;
            return (
              <div
                key={item.level}
                title={`${item.label}: ${item.count} (${item.pct}%)`}
                style={{ width: `${share}%`, backgroundColor: item.color }}
                className="h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full"
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
