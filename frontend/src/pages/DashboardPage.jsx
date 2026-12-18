import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { getRiskConfig } from '../config/riskLevels.js';

// ---------------------------------------------------------------------------
// SYNTHETIC SAMPLE DATA. No real patient or pharmacy records.
// This will be replaced by mock/API data in Goal 5.
// ---------------------------------------------------------------------------
const SAMPLE_KPIS = {
  totalMedicines: 24,
  activeBatches: 61,
  highRiskBatches: 7,
  urgentValueInr: 184500,
};

// Active batches by estimated risk level.
const SAMPLE_RISK_COUNTS = [
  { level: 'LOW', count: 38 },
  { level: 'MEDIUM', count: 16 },
  { level: 'HIGH', count: 7 },
  { level: 'EXPIRED', count: 3 },
  { level: 'QUARANTINE', count: 2 },
];

const SAMPLE_ALERTS = [
  { id: 'a1', medicine: 'Amoxicillin 500 mg Capsules', batchNo: 'AMX-2411-A', level: 'EXPIRED', countdown: 'Expired 5 days ago' },
  { id: 'a2', medicine: 'Insulin Glargine 100 IU/mL', batchNo: 'INS-2606-C', level: 'QUARANTINE', countdown: 'Quarantine hold' },
  { id: 'a3', medicine: 'Oral Rehydration Salts', batchNo: 'ORS-2612-B', level: 'HIGH', countdown: '12 days left' },
  { id: 'a4', medicine: 'Metformin 500 mg Tablets', batchNo: 'MET-2701-A', level: 'HIGH', countdown: '21 days left' },
];

const SAMPLE_SUMMARY = [
  { id: 'm1', name: 'Paracetamol 500 mg Tablets', stock: 1850, usage30: 1240, topRisk: 'MEDIUM' },
  { id: 'm2', name: 'Amoxicillin 500 mg Capsules', stock: 420, usage30: 380, topRisk: 'EXPIRED' },
  { id: 'm3', name: 'Metformin 500 mg Tablets', stock: 960, usage30: 720, topRisk: 'HIGH' },
  { id: 'm4', name: 'Omeprazole 20 mg Capsules', stock: 640, usage30: 410, topRisk: 'LOW' },
  { id: 'm5', name: 'Salbutamol 100 mcg Inhaler', stock: 150, usage30: 95, topRisk: 'LOW' },
];

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export default function DashboardPage() {
  const { organization, terminology } = useOrganization();
  const maxCount = Math.max(...SAMPLE_RISK_COUNTS.map((row) => row.count));

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Stock health and expiry risk at a glance for ${organization.name}.`}
      />

      <NoticeBanner variant="estimate" className="mb-6" />

      {/* Four KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total medicines"
          value={SAMPLE_KPIS.totalMedicines}
          icon="inventory"
          hint="Items in the catalog"
        />
        <StatCard
          label="Active batches"
          value={SAMPLE_KPIS.activeBatches}
          icon="batches"
          hint="Batches that have not expired"
        />
        <StatCard
          label="High-risk batches"
          value={SAMPLE_KPIS.highRiskBatches}
          icon="warning"
          tone="warning"
          isEstimate
          hint="Estimated expiry risk"
        />
        <StatCard
          label="Urgent value at risk"
          value={inrFormatter.format(SAMPLE_KPIS.urgentValueInr)}
          icon="rupee"
          tone="danger"
          isEstimate
          hint="Estimated value in INR"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {/* Risk bars: simple preview. The Recharts bar chart replaces this later. */}
        <Panel
          title="Expiry risk by batch"
          description="Number of batches at each estimated risk level (sample data)."
          className="lg:col-span-2"
        >
          <ul className="space-y-3">
            {SAMPLE_RISK_COUNTS.map(({ level, count }) => {
              const config = getRiskConfig(level);
              return (
                <li key={level} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 text-sm font-medium text-brand-navy">
                    {config.label}
                  </span>
                  <div className="h-3 flex-1 overflow-hidden rounded-full bg-brand-light">
                    <div
                      className={`h-full rounded-full ${config.dotClass}`}
                      style={{ width: `${(count / maxCount) * 100}%` }}
                    />
                  </div>
                  <span className="w-8 shrink-0 text-right text-sm font-semibold text-brand-navy">
                    {count}
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>

        {/* Urgent alerts */}
        <Panel title="Urgent alerts" description="Batches that need action first.">
          <ul className="space-y-4">
            {SAMPLE_ALERTS.map((alert) => {
              const config = getRiskConfig(alert.level);
              return (
                <li key={alert.id} className="border-b border-brand-navy/10 pb-4 last:border-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-brand-navy">
                        {alert.medicine}
                      </p>
                      <p className="text-xs text-brand-grey/80">
                        Batch {alert.batchNo} · {alert.countdown}
                      </p>
                    </div>
                    <StatusBadge level={alert.level} />
                  </div>
                  {config.requiresIsolation && (
                    <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                      {config.message}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {/* Medicine summary table */}
      <Panel
        title="Medicine summary"
        description={`Stock position alongside the last 30 days of ${terminology.usageHistory}.`}
        className="mt-6"
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-brand-light text-xs uppercase tracking-wide text-brand-navy">
              <tr>
                <th className="px-5 py-3 font-semibold">Medicine</th>
                <th className="px-5 py-3 text-right font-semibold">Stock on hand</th>
                <th className="px-5 py-3 text-right font-semibold">
                  {terminology.usageHistory} (30 days)
                </th>
                <th className="px-5 py-3 font-semibold">Highest batch risk</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_SUMMARY.map((row) => (
                <tr key={row.id} className="border-t border-brand-navy/10">
                  <td className="px-5 py-3 font-medium text-brand-navy">{row.name}</td>
                  <td className="px-5 py-3 text-right">{row.stock.toLocaleString('en-IN')}</td>
                  <td className="px-5 py-3 text-right">{row.usage30.toLocaleString('en-IN')}</td>
                  <td className="px-5 py-3">
                    <StatusBadge level={row.topRisk} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}