import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ExpiryRiskChart from '../components/dashboard/ExpiryRiskChart.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { SkeletonBlock } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { getRiskConfig } from '../config/riskLevels.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export default function DashboardPage() {
  const { organization, store, can } = useOrganization();
  const initialCached = organization?.id
    ? getCachedGet('/dashboard/summary', organization.id, store?.id)?.data ?? null
    : null;

  const [summary, setSummary] = useState(() => initialCached?.risk_summary ?? null);
  const [alerts, setAlerts] = useState(() => initialCached?.top_alerts ?? []);
  const [batchCount, setBatchCount] = useState(() => initialCached?.batch_count ?? 0);
  const [medicineCount, setMedicineCount] = useState(() => initialCached?.medicine_count ?? 0);
  const [riskChartMode, setRiskChartMode] = useState('donut');
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!organization?.id) return undefined;
    const controller = new AbortController();

    async function loadDashboard() {
      const cached = getCachedGet('/dashboard/summary', organization.id, store?.id)?.data;
      if (cached) {
        setSummary(cached.risk_summary ?? null);
        setAlerts(cached.top_alerts ?? []);
        setBatchCount(cached.batch_count ?? 0);
        setMedicineCount(cached.medicine_count ?? 0);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');

      try {
        const res = await apiRequest('/dashboard/summary', {
          organizationId: organization.id,
          storeId: store?.id,
          signal: controller.signal,
        });
        const payload = res.data ?? {};
        setSummary(payload.risk_summary ?? null);
        setAlerts(payload.top_alerts ?? []);
        setBatchCount(payload.batch_count ?? 0);
        setMedicineCount(payload.medicine_count ?? 0);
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
  }, [organization?.id, store?.id]);

  const counts = summary?.counts ?? {};
  const breakdown = summary?.breakdown ?? null;
  const totalRiskCount = Object.values(counts).reduce((acc, v) => acc + (v || 0), 0);

  return (
    <div className="mc-page-enter">
      <PageHeader
        title="Dashboard"
        description={
          store
            ? `${organization.name} · ${store.name}`
            : organization?.name
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {can('batch.create') && (
              <Link
                to="/batches"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
              >
                Manage Batches
              </Link>
            )}
            {can('risk.view') && (
              <Link
                to="/risk-alerts"
                className="rounded-xl bg-brand-navy px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-brand-navy/90"
              >
                View Risk Alerts
              </Link>
            )}
          </div>
        }
      />

      <NoticeBanner variant="estimate" className="mb-6" />

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active Medicines"
          value={medicineCount}
          loading={loading}
          icon="inventory"
          hint={`${batchCount} total tracked batches`}
        />
        <StatCard
          label="High-Risk Batches"
          value={counts.HIGH ?? 0}
          loading={loading}
          icon="warning"
          tone="warning"
          isEstimate
          hint="Expiring or slow-moving stock"
        />
        <StatCard
          label="Expired & Quarantine"
          value={(counts.EXPIRED ?? 0) + (counts.QUARANTINE ?? 0)}
          loading={loading}
          icon="shield"
          tone="danger"
          hint="Must be isolated immediately"
        />
        <StatCard
          label="Value at Risk"
          value={currency.format(summary?.total_estimated_value_at_risk_inr ?? 0)}
          loading={loading}
          icon="rupee"
          tone="danger"
          isEstimate
          hint="Unresolved alert exposure"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel
          title="Expiry Risk Distribution"
          description="Classification across active unresolved batch alerts."
          action={
            !loading && (
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Chart view"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => setRiskChartMode('donut')}
                    aria-pressed={riskChartMode === 'donut'}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                      riskChartMode === 'donut'
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                    }`}
                  >
                    Donut
                  </button>
                  <button
                    type="button"
                    onClick={() => setRiskChartMode('bar')}
                    aria-pressed={riskChartMode === 'bar'}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                      riskChartMode === 'bar'
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                    }`}
                  >
                    Bar
                  </button>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {totalRiskCount} active
                </span>
              </div>
            )
          }
          className="lg:col-span-2"
        >
          <ExpiryRiskChart
            counts={counts}
            breakdown={breakdown}
            loading={loading}
            chartMode={riskChartMode}
          />
        </Panel>

        <Panel
          title="Priority Alerts"
          description="Top unresolved risks by urgency."
          action={
            <Link
              to="/risk-alerts"
              className="text-xs font-semibold text-brand-teal transition hover:text-brand-navy"
            >
              View all →
            </Link>
          }
        >
          {loading ? (
            <div className="space-y-3.5" aria-hidden="true">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 py-1">
                  <div className="space-y-1.5">
                    <SkeletonBlock className="h-4 w-36" />
                    <SkeletonBlock className="h-3 w-24" />
                  </div>
                  <SkeletonBlock className="h-5 w-16 rounded-full" />
                </div>
              ))}
            </div>
          ) : alerts.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-6 text-center">
              <p className="text-sm font-medium text-slate-700">All clear</p>
              <p className="mt-1 text-xs text-slate-500">
                No unresolved risk alerts for this store.
              </p>
            </div>
          ) : (
            <ul className="-mx-2 divide-y divide-slate-100">
              {alerts.slice(0, 5).map((alert) => {
                const config = getRiskConfig(alert.risk_level);
                return (
                  <li
                    key={alert.id}
                    className="rounded-xl px-2 py-3 transition hover:bg-slate-50/80 first:pt-1 last:pb-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {alert.medicine_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Batch {alert.batch_number} · {alert.days_to_expiry}d
                        </p>
                      </div>
                      <StatusBadge level={alert.risk_level} />
                    </div>
                    {config.requiresIsolation && (
                      <p className="mt-1.5 text-xs font-medium text-red-700">
                        Isolate immediately — do not dispense.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
