import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardBottomSection from '../components/dashboard/DashboardBottomSection.jsx';
import DashboardKpiCards from '../components/dashboard/DashboardKpiCards.jsx';
import ExpiryRiskChart from '../components/dashboard/ExpiryRiskChart.jsx';
import UrgentAlertsPanel from '../components/dashboard/UrgentAlertsPanel.jsx';
import Icon from '../components/ui/Icon.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest, getCachedGet } from '../services/api.js';

function getLocalIsoOffset(daysAgo) {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysAgo);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return {
    iso: `${y}-${m}-${d}`,
    label: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
  };
}

export default function DashboardPage() {
  const { profile } = useAuth();
  const { organization, store, can } = useOrganization();

  const orgId = organization?.id;
  const storeId = store?.id;

  const canViewBatches = can('batch.view');
  const canViewMedicines = can('inventory.view');
  const canViewSales = can('sales.view');
  const canViewRisk = can('risk.view');

  const initialDash = orgId ? getCachedGet('/dashboard/summary', orgId, storeId)?.data ?? null : null;
  const initialBatches = orgId && canViewBatches ? getCachedGet('/batches', orgId, storeId)?.data ?? null : null;
  const initialMeds = orgId && canViewMedicines ? getCachedGet('/medicines', orgId, storeId)?.data ?? null : null;
  const initialSales = orgId && canViewSales ? getCachedGet('/sales', orgId, storeId)?.data ?? null : null;
  const initialAllAlerts = orgId && canViewRisk ? getCachedGet('/risk/alerts?include_resolved=true', orgId, storeId)?.data ?? null : null;

  const [dashData, setDashData] = useState(() => initialDash);
  const [batches, setBatches] = useState(() => initialBatches ?? []);
  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [sales, setSales] = useState(() => initialSales ?? []);
  const [allAlerts, setAllAlerts] = useState(() => initialAllAlerts ?? []);
  const [movementDays, setMovementDays] = useState(30);
  const [loading, setLoading] = useState(() => !initialDash);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function loadDashboard() {
      const cachedDash = getCachedGet('/dashboard/summary', orgId, storeId)?.data;
      const cachedBatches = canViewBatches ? getCachedGet('/batches', orgId, storeId)?.data : null;
      const cachedMeds = canViewMedicines ? getCachedGet('/medicines', orgId, storeId)?.data : null;
      const cachedSales = canViewSales ? getCachedGet('/sales', orgId, storeId)?.data : null;
      const cachedAlerts = canViewRisk ? getCachedGet('/risk/alerts?include_resolved=true', orgId, storeId)?.data : null;

      if (cachedDash) {
        setDashData(cachedDash);
        if (cachedBatches) setBatches(cachedBatches);
        if (cachedMeds) setMedicines(cachedMeds);
        if (cachedSales) setSales(cachedSales);
        if (cachedAlerts) setAllAlerts(cachedAlerts);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const opts = { organizationId: orgId, storeId, signal: controller.signal };
        const [dashRes, batchRes, medRes, salesRes, alertsRes] = await Promise.all([
          apiRequest('/dashboard/summary', opts),
          canViewBatches ? apiRequest('/batches', opts) : Promise.resolve({ data: [] }),
          canViewMedicines ? apiRequest('/medicines', opts) : Promise.resolve({ data: [] }),
          canViewSales ? apiRequest('/sales', opts) : Promise.resolve({ data: [] }),
          canViewRisk ? apiRequest('/risk/alerts?include_resolved=true', opts) : Promise.resolve({ data: [] }),
        ]);

        setDashData(dashRes.data ?? null);
        setBatches(batchRes.data ?? []);
        setMedicines(medRes.data ?? []);
        setSales(salesRes.data ?? []);
        setAllAlerts(alertsRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadDashboard();
    return () => controller.abort();
  }, [orgId, storeId, canViewBatches, canViewMedicines, canViewSales, canViewRisk]);

  const summary = dashData?.risk_summary ?? null;
  const counts = useMemo(() => summary?.counts ?? {}, [summary]);
  const breakdown = summary?.breakdown ?? null;
  const alerts = dashData?.top_alerts ?? [];
  const medicineCount = dashData?.medicine_count ?? medicines.length;

  const {
    totalStockValue,
    totalUnits,
    healthyUnits,
    expiringSoonCount,
    expiring7DaysCount,
    atRiskCount,
    expiredQuarantineCount,
    stockHealthPct,
    healthyBatchesCount,
    sparklines,
    movementSeries,
    topMedicines,
    trendSeriesByWindow,
    riskOptimization,
  } = useMemo(() => {
    const medMap = new Map(medicines.map((m) => [m.id, m]));

    let stockVal = 0;
    let activeUnits = 0;
    let safeUnits = 0;
    let exp30 = 0;
    let exp7 = 0;
    const expiryBuckets = [0, 0, 0, 0, 0];

    for (const b of batches) {
      const qty = Number(b.quantity_remaining || 0);
      const med = medMap.get(b.medicine_id);
      const unitCost = Number(b.unit_cost ?? med?.unit_cost ?? 0);
      const days = b.days_to_expiry;

      if (qty > 0 && b.status === 'active') {
        activeUnits += qty;
        stockVal += qty * unitCost;
        if (days == null || days > 30) {
          safeUnits += qty;
        }
        if (days != null && days >= 0 && days <= 30) {
          exp30 += 1;
          if (days <= 7) exp7 += 1;
        }
      }

      if (days != null && qty > 0) {
        if (days <= 7) expiryBuckets[0] += qty;
        else if (days <= 15) expiryBuckets[1] += qty;
        else if (days <= 30) expiryBuckets[2] += qty;
        else if (days <= 60) expiryBuckets[3] += qty;
        else expiryBuckets[4] += qty;
      }
    }

    const totalAlertsActive = Object.values(counts).reduce((sum, v) => sum + Number(v || 0), 0);
    const expQ = Number(counts.EXPIRED ?? 0) + Number(counts.QUARANTINE ?? 0);
    const high = Number(counts.HIGH ?? 0);
    const medium = Number(counts.MEDIUM ?? 0);
    const low = Number(counts.LOW ?? 0);
    const atRisk = expQ + high;
    const healthPct =
      totalAlertsActive > 0
        ? Math.max(0, Math.round(((low + medium) / totalAlertsActive) * 100))
        : 100;

    // Group daily dispensing & write-off volumes
    const dailyOutflowMap = new Map();
    const dailyDispenseMap = new Map();
    const medDemandMap = new Map();
    let totalDispensedAll = 0;

    for (const s of sales) {
      const dateStr = s.record_date;
      const qty = Number(s.quantity || 0);
      if (dateStr) {
        dailyOutflowMap.set(dateStr, (dailyOutflowMap.get(dateStr) || 0) + qty);
      }
      if (s.record_type !== 'adjustment_writeoff') {
        totalDispensedAll += qty;
        if (dateStr) {
          dailyDispenseMap.set(dateStr, (dailyDispenseMap.get(dateStr) || 0) + qty);
        }
        const cur = medDemandMap.get(s.medicine_id) || {
          medicineId: s.medicine_id,
          medicineName: s.medicine_name || 'Medicine',
          totalUnits: 0,
        };
        cur.totalUnits += qty;
        medDemandMap.set(s.medicine_id, cur);
      }
    }

    const topMeds = [...medDemandMap.values()]
      .sort((a, b) => b.totalUnits - a.totalUnits)
      .slice(0, 5)
      .map((item) => ({
        ...item,
        sharePct: totalDispensedAll > 0 ? Math.max(1, Math.round((item.totalUnits / totalDispensedAll) * 100)) : 0,
      }));

    // Build historical stock movement series (reconstructing backward from current real stock)
    const reconstructed = [];
    let runningTotal = activeUnits;
    let runningHealthy = safeUnits;
    for (let offset = 0; offset < 30; offset += 1) {
      const { iso, label } = getLocalIsoOffset(offset);
      reconstructed.unshift({
        iso,
        label,
        totalStock: runningTotal,
        healthyStock: runningHealthy,
      });
      const dayOut = dailyOutflowMap.get(iso) || 0;
      const dayDisp = dailyDispenseMap.get(iso) || 0;
      runningTotal += dayOut;
      runningHealthy += dayDisp;
    }

    // Build Stock Trend series for 7D, 30D, 90D from real sales
    const buildDispenseSeries = (daysCount) => {
      const pts = [];
      for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
        const { iso, label } = getLocalIsoOffset(offset);
        pts.push({
          iso,
          label,
          units: dailyDispenseMap.get(iso) || 0,
        });
      }
      return pts;
    };

    const resolvedAlertsCount = allAlerts.filter((a) => a.is_resolved).length;
    const totalEvaluated = Math.max(1, totalAlertsActive + resolvedAlertsCount);
    const optScore =
      totalAlertsActive + resolvedAlertsCount > 0
        ? Math.round(((low + medium + resolvedAlertsCount) / totalEvaluated) * 100)
        : 100;

    return {
      totalStockValue: stockVal,
      totalUnits: activeUnits,
      healthyUnits: safeUnits,
      expiringSoonCount: exp30,
      expiring7DaysCount: exp7,
      atRiskCount: atRisk,
      expiredQuarantineCount: expQ,
      stockHealthPct: healthPct,
      healthyBatchesCount: low + medium,
      sparklines: {
        stockValue: reconstructed.slice(-7).map((p) => p.totalStock),
        expiring: expiryBuckets,
        atRisk: [expQ, high, medium, low].map((n) => Math.max(1, n)),
      },
      movementSeries: reconstructed,
      topMedicines: topMeds,
      trendSeriesByWindow: {
        '7D': buildDispenseSeries(7),
        '30D': buildDispenseSeries(30),
        '90D': buildDispenseSeries(90),
      },
      riskOptimization: {
        scorePct: optScore,
        resolvedCount: resolvedAlertsCount,
        urgentRemaining: atRisk,
      },
    };
  }, [allAlerts, batches, counts, medicines, sales]);

  const firstName = useMemo(() => {
    const raw = (profile?.full_name || '').trim();
    if (!raw) return 'there';
    const parts = raw.split(/\s+/);
    if (parts[0]?.toLowerCase() === 'dr.' && parts[1]) {
      return `Dr. ${parts[1]}`;
    }
    return parts[0];
  }, [profile?.full_name]);

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    []
  );

  const timeFormatted = useMemo(
    () =>
      new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
    []
  );

  return (
    <div className="mc-page-enter relative space-y-6">
      {/* Subtle Healthcare Ambient Cross & Ring Backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 260 260"
        className="pointer-events-none absolute right-28 -top-8 z-0 h-64 w-64 text-blue-500/[0.06] dark:text-cyan-400/[0.04]"
        fill="currentColor"
      >
        <circle cx="130" cy="130" r="118" fill="none" stroke="currentColor" strokeWidth="18" />
        <path d="M110 58h40v52h52v40h-52v52h-40v-52H58v-40h52V58z" />
      </svg>

      {/* Welcome Hero Header (open canvas matching healthcare SaaS layout) */}
      <section className="relative flex flex-col gap-4 pt-1 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          {/* 3D Glossy Capsule Illustration */}
          <svg
            aria-hidden="true"
            viewBox="0 0 72 72"
            className="hidden h-14 w-14 shrink-0 drop-shadow-[0_12px_18px_rgba(37,99,235,0.22)] sm:block"
          >
            <defs>
              <linearGradient id="mcPillBlue" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#60a5fa" />
                <stop offset="100%" stopColor="#1d4ed8" />
              </linearGradient>
              <linearGradient id="mcPillWhite" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#dbeafe" />
              </linearGradient>
            </defs>
            <g transform="rotate(-40 36 36)">
              <rect x="20" y="6" width="32" height="32" rx="16" fill="url(#mcPillBlue)" />
              <rect x="20" y="34" width="32" height="32" rx="16" fill="url(#mcPillWhite)" />
              <rect x="20" y="32" width="32" height="6" fill="#93c5fd" opacity="0.45" />
              <rect x="25" y="13" width="6" height="18" rx="3" fill="#ffffff" opacity="0.4" />
            </g>
          </svg>

          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-[26px]">
              Welcome back, {firstName}! <span aria-hidden="true">👋</span>
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Smarter inventory today. A healthier tomorrow.
              {store?.name ? ` · ${store.name}` : organization?.name ? ` · ${organization.name}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 px-3.5 py-2 text-xs shadow-2xs dark:border-slate-700 dark:bg-slate-800/90">
            <Icon name="calendar" className="h-4 w-4 text-blue-600 dark:text-cyan-400" />
            <div className="leading-tight">
              <p className="font-semibold text-slate-800 dark:text-slate-100">{todayFormatted}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{timeFormatted} (IST)</p>
            </div>
          </div>

          {canViewRisk && (
            <Link
              to="/risk-alerts"
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-blue-500 px-5 py-3 text-xs font-semibold text-white shadow-md shadow-blue-600/25 transition hover:from-blue-700 hover:to-blue-600"
            >
              <span>View Risk Alerts</span>
              <Icon name="arrowRight" className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* 4 KPI Cards */}
      <DashboardKpiCards
        totalStockValue={totalStockValue}
        totalUnits={totalUnits}
        medicineCount={medicineCount}
        expiringSoonCount={expiringSoonCount}
        expiring7DaysCount={expiring7DaysCount}
        atRiskCount={atRiskCount}
        expiredQuarantineCount={expiredQuarantineCount}
        stockHealthPct={stockHealthPct}
        healthyBatchesCount={healthyBatchesCount || Math.round(healthyUnits > 0 ? batches.length : 0)}
        sparklines={sparklines}
        loading={loading}
      />

      {/* Main Analytics Row */}
      <div className="relative z-10 grid gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="risk-dist-heading"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_6px_22px_-6px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-gradient-to-br dark:from-[#0e172a] dark:to-[#0a111f] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_12px_30px_-10px_rgba(0,0,0,0.65)] lg:col-span-2"
        >
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
                <Icon name="reports" className="h-4 w-4" />
              </span>
              <div>
                <h2
                  id="risk-dist-heading"
                  className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100"
                >
                  Expiry Risk Distribution
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Classification across active unresolved alerts &amp; historical stock movement
                </p>
              </div>
            </div>

            <select
              value={movementDays}
              onChange={(e) => setMovementDays(Number(e.target.value))}
              aria-label="Stock movement timeframe"
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs focus:border-brand-teal focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value={7}>Last 7 Days</option>
              <option value={14}>Last 14 Days</option>
              <option value={30}>Last 30 Days</option>
            </select>
          </div>

          <ExpiryRiskChart
            counts={counts}
            breakdown={breakdown}
            movementSeries={movementSeries}
            movementDays={movementDays}
            loading={loading}
          />
        </section>

        <UrgentAlertsPanel
          alerts={alerts}
          urgentTotal={atRiskCount}
          loading={loading}
        />
      </div>

      {/* Bottom Row */}
      <DashboardBottomSection
        topMedicines={topMedicines}
        trendSeriesByWindow={trendSeriesByWindow}
        riskOptimization={riskOptimization}
        loading={loading}
      />
    </div>
  );
}

