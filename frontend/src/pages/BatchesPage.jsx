import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { RISK_LEVELS, getRiskConfig } from '../config/riskLevels.js';

// ---------------------------------------------------------------------------
// SYNTHETIC SAMPLE DATA. No real records. Replaced by mock/API data in Goal 5.
// daysLeft is relative to the demo date; negative means already expired.
// The rows are deliberately NOT in order, so you can see the FEFO sort work.
// ---------------------------------------------------------------------------
const SAMPLE_BATCHES = [
  { id: 'b1', medicine: 'Amlodipine 5 mg Tablets', batchNo: 'AML-2709-C', expiry: '26 Jul 2027', daysLeft: 220, quantity: 720, level: 'LOW' },
  { id: 'b2', medicine: 'Paracetamol 500 mg Tablets', batchNo: 'PCM-2702-D', expiry: '17 Jan 2027', daysLeft: 30, quantity: 1850, level: 'MEDIUM' },
  { id: 'b3', medicine: 'Amoxicillin 500 mg Capsules', batchNo: 'AMX-2411-A', expiry: '13 Dec 2026', daysLeft: -5, quantity: 140, level: 'EXPIRED' },
  { id: 'b4', medicine: 'Salbutamol 100 mcg Inhaler', batchNo: 'SAL-2708-A', expiry: '17 May 2027', daysLeft: 150, quantity: 150, level: 'LOW' },
  { id: 'b5', medicine: 'Oral Rehydration Salts', batchNo: 'ORS-2612-B', expiry: '30 Dec 2026', daysLeft: 12, quantity: 180, level: 'HIGH' },
  { id: 'b6', medicine: 'Insulin Glargine 100 IU/mL', batchNo: 'INS-2606-C', expiry: '10 Jan 2027', daysLeft: 23, quantity: 55, level: 'QUARANTINE' },
  { id: 'b7', medicine: 'Metformin 500 mg Tablets', batchNo: 'MET-2701-A', expiry: '8 Jan 2027', daysLeft: 21, quantity: 960, level: 'HIGH' },
  { id: 'b8', medicine: 'Omeprazole 20 mg Capsules', batchNo: 'OMP-2703-B', expiry: '19 Feb 2027', daysLeft: 63, quantity: 640, level: 'LOW' },
];

// Turns a number of days into a friendly countdown label.
function formatCountdown(daysLeft) {
  if (daysLeft < 0) {
    const days = Math.abs(daysLeft);
    return `Expired ${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  if (daysLeft === 0) return 'Expires today';
  return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
}

// FEFO = First Expired, First Out: earliest expiry first.
// [...array] makes a copy, so the original list is not changed by sort().
const FEFO_BATCHES = [...SAMPLE_BATCHES].sort((a, b) => a.daysLeft - b.daysLeft);

export default function BatchesPage() {
  return (
    <>
      <PageHeader
        title="Batches & Risk Alerts"
        description="Batches are listed in FEFO order: First Expired, First Out."
      />

      <NoticeBanner variant="danger" title="EXPIRED and QUARANTINE batches" className="mb-4">
        Never sell or dispense these medicines. Isolate them and follow your authorized
        disposal or return protocol.
      </NoticeBanner>
      <NoticeBanner variant="estimate" className="mb-6">
        Risk levels are estimates, not guarantees. Always check the label and storage
        records before using any batch.
      </NoticeBanner>

      <Panel
        title="FEFO batch table"
        description="Sorted by earliest expiry (sample data)."
        bodyClassName="p-0"
        action={
          <div className="flex flex-wrap gap-2" aria-label="Risk level legend">
            {RISK_LEVELS.map((level) => (
              <StatusBadge key={level} level={level} />
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-brand-light text-xs uppercase tracking-wide text-brand-navy">
              <tr>
                <th className="px-5 py-3 font-semibold">Medicine</th>
                <th className="px-5 py-3 font-semibold">Batch no.</th>
                <th className="px-5 py-3 font-semibold">Expiry date</th>
                <th className="px-5 py-3 font-semibold">Time left</th>
                <th className="px-5 py-3 text-right font-semibold">Quantity</th>
                <th className="px-5 py-3 font-semibold">Risk</th>
              </tr>
            </thead>
            <tbody>
              {FEFO_BATCHES.map((batch) => {
                const config = getRiskConfig(batch.level);
                const mustIsolate = config.requiresIsolation;
                return (
                  <tr
                    key={batch.id}
                    className={`border-t border-brand-navy/10 align-top ${
                      mustIsolate ? 'bg-red-50/60' : ''
                    }`}
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-brand-navy">{batch.medicine}</p>
                      {mustIsolate && (
                        <p className="mt-1 max-w-sm text-xs font-medium text-red-800">
                          {config.message}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">{batch.batchNo}</td>
                    <td className="px-5 py-3">{batch.expiry}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          mustIsolate
                            ? 'bg-red-100 text-red-800'
                            : 'bg-brand-light text-brand-navy'
                        }`}
                      >
                        {formatCountdown(batch.daysLeft)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {batch.quantity.toLocaleString('en-IN')}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge level={batch.level} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}