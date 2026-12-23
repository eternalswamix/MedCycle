import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../components/ui/Icon.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Pagination from '../components/ui/Pagination.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { SkeletonBlock } from '../components/ui/Skeleton.jsx';
import { getRiskConfig } from '../config/riskLevels.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePagination } from '../hooks/usePagination.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const LEVEL_FILTERS = ['ALL', 'EXPIRED', 'QUARANTINE', 'HIGH', 'MEDIUM', 'LOW'];
const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export default function RiskAlertsPage() {
  const { organization, store, can } = useOrganization();
  const canAnalyze = can('risk.analyze');

  const orgId = organization?.id;
  const storeId = store?.id;
  const initialSum = orgId ? getCachedGet('/risk/summary', orgId, storeId)?.data : null;
  const initialAlerts = orgId ? getCachedGet('/risk/alerts', orgId, storeId)?.data : null;

  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState(() => initialSum ?? null);
  const [alerts, setAlerts] = useState(() => initialAlerts ?? []);
  const requestedLevel = (searchParams.get('risk_level') || 'ALL').toUpperCase();
  const levelFilter = LEVEL_FILTERS.includes(requestedLevel) ? requestedLevel : 'ALL';
  const [includeResolved, setIncludeResolved] = useState(false);
  const [loading, setLoading] = useState(() => !(initialSum && initialAlerts));
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadRiskData = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchRisk() {
      const params = new URLSearchParams();
      if (levelFilter !== 'ALL') params.set('risk_level', levelFilter);
      if (includeResolved) params.set('include_resolved', 'true');
      const queryStr = params.toString() ? `?${params.toString()}` : '';

      const cachedSum = getCachedGet('/risk/summary', orgId, storeId)?.data;
      const cachedAlerts = getCachedGet(`/risk/alerts${queryStr}`, orgId, storeId)?.data;
      if (cachedSum && cachedAlerts) {
        setSummary(cachedSum);
        setAlerts(cachedAlerts);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const reqOpts = { organizationId: orgId, storeId, signal: controller.signal };
        const [sumRes, alertRes] = await Promise.all([
          apiRequest('/risk/summary', reqOpts),
          apiRequest(`/risk/alerts${queryStr}`, reqOpts),
        ]);
        setSummary(sumRes.data);
        setAlerts(alertRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchRisk();
    return () => controller.abort();
  }, [orgId, storeId, levelFilter, includeResolved, refreshTick]);

  async function handleRunAnalysis() {
    if (analyzing) return;
    setAnalyzing(true);
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/risk/analyze', {
        method: 'POST',
        organizationId: organization.id,
        storeId: store?.id,
      });
      setBanner(`Analyzed ${res.analyzed_count ?? 0} batches for ${store?.name || organization.name}.`);
      reloadRiskData();
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleToggleResolve(alert) {
    try {
      await apiRequest(`/risk/alerts/${alert.id}/resolve`, {
        method: 'PATCH',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify({ is_resolved: !alert.is_resolved }),
      });
      reloadRiskData();
    } catch (err) {
      setError(err.message);
    }
  }

  const counts = summary?.counts ?? {};
  const alertPagination = usePagination(alerts, 10);

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="warning"
        title="Risk Alerts"
        description="Expiry exposure, slow-moving stock, and quarantine safety alerts."
        actions={
          canAnalyze && (
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-600 disabled:opacity-50"
            >
              <Icon name="refresh" className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`} />
              {analyzing ? 'Analyzing...' : 'Run Risk Analysis'}
            </button>
          )
        }
      />

      <NoticeBanner variant="estimate" />

      {banner && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {banner}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Alerts" value={summary?.total_alerts ?? 0} loading={loading} icon="warning" />
        <StatCard
          label="Expired + Quarantine"
          value={(counts.EXPIRED ?? 0) + (counts.QUARANTINE ?? 0)}
          loading={loading}
          icon="shield"
          tone="danger"
        />
        <StatCard
          label="Urgent Units at Risk"
          value={Math.round(summary?.total_urgent_units_at_risk ?? 0).toLocaleString('en-IN')}
          loading={loading}
          icon="batches"
          tone="warning"
          isEstimate
        />
        <StatCard
          label="Estimated Exposure"
          value={currency.format(
            summary?.total_actionable_value_at_risk_inr ??
              summary?.total_estimated_value_at_risk_inr ??
              0
          )}
          loading={loading}
          icon="rupee"
          tone="danger"
          isEstimate
        />
      </div>

      <Panel
        icon="warning"
        tone="danger"
        title="Alert Queue"
        description="Filter active or resolved alerts by severity."
        action={
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
              {LEVEL_FILTERS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setSearchParams(
                      lvl === 'ALL' ? {} : { risk_level: lvl },
                      { replace: true }
                    );
                    alertPagination.setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    levelFilter === lvl
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeResolved}
                onChange={(e) => {
                  setIncludeResolved(e.target.checked);
                  alertPagination.setPage(1);
                }}
                className="rounded border-slate-300"
              />
              Show resolved
            </label>
          </div>
        }
        bodyClassName="p-0"
      >
        {loading ? (
          <div className="divide-y divide-slate-100 p-5" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="space-y-2 py-4 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2">
                  <SkeletonBlock className="h-5 w-20 rounded-full" />
                  <SkeletonBlock className="h-4 w-44" />
                </div>
                <SkeletonBlock className="h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        ) : alerts.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No risk alerts match the selected filter.
          </p>
        ) : (
          <>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {alertPagination.paginatedItems.map((alert) => {
              const config = getRiskConfig(alert.risk_level);
              return (
                <div
                  key={alert.id}
                  className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between ${
                    config.requiresIsolation && !alert.is_resolved ? 'bg-red-50/40' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge level={alert.risk_level} />
                      <span className="text-sm font-semibold text-slate-900">
                        {alert.medicine_name}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {alert.batch_number}
                      </span>
                      {alert.is_resolved && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                          Resolved
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">
                      {alert.recommendation}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Expiry: {alert.expiry_date} ({alert.days_to_expiry}d)</span>
                      <span>Stock: {alert.quantity_remaining}</span>
                      <span>Est. unused: {alert.estimated_remaining_stock}</span>
                      <span>Value at risk: {currency.format(alert.estimated_value_at_risk)}</span>
                    </div>
                  </div>

                  {canAnalyze && (
                    <button
                      type="button"
                      onClick={() => handleToggleResolve(alert)}
                      className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {alert.is_resolved ? 'Reopen' : 'Mark Resolved'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <Pagination
            totalItems={alertPagination.totalItems}
            page={alertPagination.page}
            pageSize={alertPagination.pageSize}
            onPageChange={alertPagination.setPage}
            onPageSizeChange={alertPagination.setPageSize}
            itemLabel="alerts"
          />
          </>
        )}
      </Panel>
    </div>
  );
}
