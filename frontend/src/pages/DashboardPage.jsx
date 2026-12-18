import { useEffect, useState } from 'react';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { getRiskConfig } from '../config/riskLevels.js';
import { apiRequest } from '../services/api.js';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export default function DashboardPage() {
  const { organization } = useOrganization();
  const [summary, setSummary] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [batchCount, setBatchCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      setError('');

      try {
        const [summaryResult, alertResult, batchResult] = await Promise.all([
          apiRequest('/risk/summary', organization.id),
          apiRequest('/risk/alerts', organization.id),
          apiRequest('/batches', organization.id),
        ]);

        if (!active) return;

        setSummary(summaryResult.data);
        setAlerts(alertResult.data ?? []);
        setBatchCount(batchResult.count ?? batchResult.data?.length ?? 0);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDashboard();
    return () => { active = false; };
  }, [organization.id]);

  const counts = summary?.counts ?? {};

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Live stock health and expiry risk for ${organization.name}.`}
      />

      <NoticeBanner variant="estimate" className="mb-6">
        Risk estimates support inventory decisions. Verify storage conditions and medicine labels.
      </NoticeBanner>

      {error && <p className="mb-4 text-sm text-red-700" role="alert">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total batches" value={loading ? '...' : batchCount} icon="batches" hint="Live inventory records" />
        <StatCard label="High-risk batches" value={loading ? '...' : (counts.HIGH ?? 0)} icon="warning" tone="warning" hint="Require attention" />
        <StatCard label="Urgent batches" value={loading ? '...' : (counts.EXPIRED ?? 0) + (counts.QUARANTINE ?? 0)} icon="warning" tone="danger" hint="Expired or quarantined" />
        <StatCard label="Estimated value at risk" value={loading ? '...' : currency.format(summary?.total_estimated_value_at_risk_inr ?? 0)} icon="rupee" tone="danger" hint="All unresolved risk alerts" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Expiry risk by batch" description="Live risk classification counts." className="lg:col-span-2">
          {loading ? <p>Loading risk summary...</p> : (
            <ul className="space-y-3">
              {['LOW', 'MEDIUM', 'HIGH', 'EXPIRED', 'QUARANTINE'].map((level) => {
                const count = counts[level] ?? 0;
                const max = Math.max(1, ...Object.values(counts));
                const config = getRiskConfig(level);
                return (
                  <li key={level} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 text-sm font-medium text-brand-navy">{config.label}</span>
                    <div className="h-3 flex-1 overflow-hidden rounded-full bg-brand-light">
                      <div className={`h-full rounded-full ${config.dotClass}`} style={{ width: `${(count / max) * 100}%` }} />
                    </div>
                    <span className="w-8 text-right text-sm font-semibold">{count}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Risk alerts" description="Unresolved alerts from the backend.">
          {loading ? <p>Loading alerts...</p> : alerts.length === 0 ? (
            <p className="text-sm text-brand-grey">No unresolved alerts.</p>
          ) : (
            <ul className="space-y-4">
              {alerts.slice(0, 5).map((alert) => {
                const level = alert.risk_level;
                const config = getRiskConfig(level);
                return (
                  <li key={alert.id ?? alert.alert_id} className="border-b border-brand-navy/10 pb-4 last:border-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-brand-navy">{alert.medicine_name}</p>
                        <p className="text-xs text-brand-grey">Batch {alert.batch_number}</p>
                      </div>
                      <StatusBadge level={level} />
                    </div>
                    {config.requiresIsolation && (
                      <p className="mt-2 text-xs font-medium text-red-800">{config.message}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
