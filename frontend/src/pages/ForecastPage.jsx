import { useState } from 'react';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import PlaceholderBlock from '../components/ui/PlaceholderBlock.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import { useOrganization } from '../hooks/useOrganization.js';

// ---------------------------------------------------------------------------
// SYNTHETIC SAMPLE DATA. No real records. All figures are estimates.
// Replaced by mock/API data in Goal 5.
// ---------------------------------------------------------------------------
const SAMPLE_FORECASTS = [
  { id: 'f1', name: 'Paracetamol 500 mg Tablets', predicted30: 1240, reorderPoint: 420, stock: 1850, overstock: false },
  { id: 'f2', name: 'Metformin 500 mg Tablets', predicted30: 720, reorderPoint: 500, stock: 2400, overstock: true },
  { id: 'f3', name: 'Oral Rehydration Salts', predicted30: 310, reorderPoint: 200, stock: 180, overstock: false },
];

export default function ForecastPage() {
  const { terminology } = useOrganization();
  const [selectedId, setSelectedId] = useState(SAMPLE_FORECASTS[0].id);

  // Find the chosen medicine; fall back to the first one if something is off.
  const selected = SAMPLE_FORECASTS.find((item) => item.id === selectedId) ?? SAMPLE_FORECASTS[0];

  return (
    <>
      <PageHeader
        title="Demand Forecasting"
        description={`30-day demand outlook based on ${terminology.usageHistory} (${terminology.usageDescription}).`}
        actions={
          <div>
            <label htmlFor="forecast-medicine" className="sr-only">
              Select medicine
            </label>
            <select
              id="forecast-medicine"
              value={selected.id}
              onChange={(event) => setSelectedId(event.target.value)}
              className="rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm font-medium text-brand-navy shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
            >
              {SAMPLE_FORECASTS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        }
      />

      <NoticeBanner variant="estimate" className="mb-6">
        Forecasts are statistical estimates, not guarantees. Always combine them with
        professional pharmacy judgement before ordering stock.
      </NoticeBanner>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Predicted 30-day demand"
          value={`${selected.predicted30.toLocaleString('en-IN')} units`}
          icon="forecast"
          isEstimate
          hint="Estimate for the next 30 days"
        />
        <StatCard
          label="Reorder point"
          value={`${selected.reorderPoint.toLocaleString('en-IN')} units`}
          icon="clock"
          isEstimate
          hint="Estimate: reorder when stock falls to this level"
        />
        <StatCard
          label="Stock on hand"
          value={`${selected.stock.toLocaleString('en-IN')} units`}
          icon="inventory"
          hint="Sample figure"
        />
      </div>

      <Panel
        title={`${terminology.usageHistory} vs forecast`}
        description={`Historical values and the 30-day forecast for ${selected.name}.`}
        className="mt-6"
        action={
          selected.overstock ? (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Overstock (estimate)
            </span>
          ) : (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
              Not overstocked (estimate)
            </span>
          )
        }
      >
        {/* The Recharts line chart replaces this block in a later step. */}
        <PlaceholderBlock
          label="Historical vs forecast line chart"
          hint="A Recharts line chart will show past values and the estimated forecast here."
          className="h-72"
        />
      </Panel>
    </>
  );
}