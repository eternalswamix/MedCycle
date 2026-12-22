import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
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
    level: 'LOW',
    label: 'Low Risk',
    color: '#10b981',
    activeBg: 'border-emerald-200 bg-emerald-50/75 dark:border-emerald-900/60 dark:bg-emerald-950/30',
  },
  {
    level: 'MEDIUM',
    label: 'Medium Risk',
    color: '#f59e0b',
    activeBg: 'border-amber-200 bg-amber-50/75 dark:border-amber-900/60 dark:bg-amber-950/30',
  },
  {
    level: 'HIGH',
    label: 'High Risk',
    color: '#8b5cf6',
    activeBg: 'border-purple-200 bg-purple-50/75 dark:border-purple-900/60 dark:bg-purple-950/30',
  },
  {
    level: 'QUARANTINE',
    label: 'Quarantine',
    color: '#f97316',
    activeBg: 'border-orange-200 bg-orange-50/75 dark:border-orange-900/60 dark:bg-orange-950/30',
  },
  {
    level: 'EXPIRED',
    label: 'Expired',
    color: '#ef4444',
    activeBg: 'border-red-200 bg-red-50/75 dark:border-red-900/60 dark:bg-red-950/30',
  },
];

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function DonutTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: item.color }}
        />
        <span className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</span>
      </div>
      <div className="mt-1 space-y-0.5 text-[11px]">
        <p className="text-slate-600 dark:text-slate-300">
          Batches: <strong className="tabular-nums">{item.count}</strong> ({item.pct}%)
        </p>
        {item.valueInr > 0 && (
          <p className="text-slate-500 dark:text-slate-400">
            Exposure: <strong className="tabular-nums">{inrFormatter.format(item.valueInr)}</strong>
          </p>
        )}
      </div>
    </div>
  );
}

function StockLineTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <p className="font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <div className="mt-1 space-y-1 text-[11px]">
        {payload.map((entry) => (
          <p key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}:
            </span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {Number(entry.value || 0).toLocaleString('en-IN')} units
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export default function ExpiryRiskChart({
  counts = {},
  breakdown = null,
  movementSeries = [],
  movementDays = 30,
  loading = false,
}) {
  const navigate = useNavigate();
  const { theme } = usePreferences();
  const [hoveredLevel, setHoveredLevel] = useState(null);

  const isDark = theme === 'dark';

  const { items, totalCount } = useMemo(() => {
    const raw = RISK_LEVEL_META.map((meta) => {
      const bInfo = breakdown?.[meta.level];
      const count = Number(bInfo?.count ?? counts?.[meta.level] ?? 0);
      return {
        ...meta,
        count,
        valueInr: Number(bInfo?.value_inr ?? 0),
      };
    });
    const total = raw.reduce((sum, item) => sum + item.count, 0);
    const enriched = raw.map((item) => ({
      ...item,
      pct: total > 0 ? Math.round((item.count / total) * 100) : 0,
    }));
    return { items: enriched, totalCount: total };
  }, [breakdown, counts]);

  const nonZeroItems = useMemo(
    () => items.filter((item) => item.count > 0),
    [items]
  );

  const focusedItem = useMemo(
    () => items.find((item) => item.level === hoveredLevel) ?? null,
    [hoveredLevel, items]
  );

  const windowedSeries = useMemo(() => {
    if (!movementSeries.length) return [];
    return movementSeries.slice(-movementDays);
  }, [movementDays, movementSeries]);

  function openLevel(level) {
    navigate(`/risk-alerts?risk_level=${encodeURIComponent(level)}`);
  }

  if (loading) {
    return (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]" aria-hidden="true">
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <SkeletonBlock className="h-44 w-44 shrink-0 rounded-full" />
          <div className="w-full space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-5 w-full rounded-lg" />
            ))}
          </div>
        </div>
        <SkeletonBlock className="h-52 w-full rounded-xl" />
      </div>
    );
  }

  if (totalCount === 0 && windowedSeries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-800/40">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          No batch analytics available yet
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
          Receive batches and record dispensing activity to visualize risk classification and stock curves.
        </p>
      </div>
    );
  }

  return (
    <div className="grid items-center gap-6 xl:grid-cols-[minmax(335px,1.08fr)_minmax(0,1fr)]">
      {/* Left: Donut + Full-Label Legend */}
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative h-36 w-36 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={nonZeroItems}
                dataKey="count"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={44}
                outerRadius={66}
                paddingAngle={nonZeroItems.length > 1 ? 2.5 : 0}
                cornerRadius={5}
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
                {nonZeroItems.map((item) => (
                  <Cell
                    key={item.level}
                    fill={item.color}
                    fillOpacity={hoveredLevel && hoveredLevel !== item.level ? 0.35 : 1}
                  />
                ))}
              </Pie>
              <Tooltip content={<DonutTooltip />} />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
            {focusedItem ? (
              <>
                <span className="text-lg font-bold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                  {focusedItem.count}
                </span>
                <span
                  className="mt-1 text-[10px] font-semibold leading-tight"
                  style={{ color: focusedItem.color }}
                >
                  {focusedItem.label}
                </span>
                <span className="text-[10px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                  {focusedItem.pct}%
                </span>
              </>
            ) : (
              <>
                <span className="text-xl font-bold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                  {totalCount}
                </span>
                <span className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Batches
                </span>
              </>
            )}
          </div>
        </div>

        <ul className="w-full min-w-0 flex-1 space-y-1">
          {items.map((item) => {
            const isHighlighted = hoveredLevel === item.level;
            return (
              <li key={item.level}>
                <button
                  type="button"
                  onClick={() => openLevel(item.level)}
                  onMouseEnter={() => setHoveredLevel(item.level)}
                  onMouseLeave={() => setHoveredLevel(null)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    isHighlighted
                      ? item.activeBg
                      : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {item.label}
                    </span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {item.pct}%{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">({item.count})</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Right: Historical Stock Movement Line Chart */}
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-end gap-4 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-blue-600" />
            Total Stock
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Healthy Stock
          </span>
        </div>

        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={windowedSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="mcTotalStockGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity={isDark ? 0.28 : 0.18} />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.01} />
                </linearGradient>
                <linearGradient id="mcHealthyStockGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={isDark ? 0.30 : 0.22} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={isDark ? '#1e2d48' : '#e2e8f0'}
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
                axisLine={false}
                tickLine={false}
                tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
                tickFormatter={(val) => (val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val)}
              />
              <Tooltip content={<StockLineTooltip />} />
              <Area
                type="monotone"
                dataKey="totalStock"
                name="Total Stock"
                stroke="#2563eb"
                strokeWidth={2.3}
                fill="url(#mcTotalStockGrad)"
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Area
                type="monotone"
                dataKey="healthyStock"
                name="Healthy Stock"
                stroke="#10b981"
                strokeWidth={2.3}
                fill="url(#mcHealthyStockGrad)"
                dot={false}
                activeDot={{ r: 4 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
