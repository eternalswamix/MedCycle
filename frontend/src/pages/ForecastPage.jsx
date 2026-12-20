import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest } from '../services/api.js';

const DEFAULT_HORIZON_DAYS = 30;
const DEFAULT_WINDOW_DAYS = 14;

function formatNumber(value, maximumFractionDigits = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('en-IN', { maximumFractionDigits });
}

function formatWithUnit(value, unitType, maximumFractionDigits = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `${formatNumber(value, maximumFractionDigits)} ${unitType || 'units'}`;
}

function formatModelName(modelName) {
  if (!modelName) return 'N/A';
  return modelName.replaceAll('_', ' ');
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
}

function formatDateTime(isoTimestamp) {
  if (!isoTimestamp) return 'N/A';
  return new Date(isoTimestamp).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function ForecastTooltip({ active, payload, label, unitType }) {
  if (!active || !payload || payload.length === 0) return null;

  const formattedDate = label
    ? new Date(`${label}T00:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';

  return (
    <div className="rounded-lg border border-brand-navy/15 bg-white px-3.5 py-2.5 text-xs shadow-lg">
      <p className="font-semibold text-brand-navy">{formattedDate}</p>
      <div className="mt-1.5 space-y-1">
        {payload.map((entry) => (
          <p key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-brand-grey">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}:
            </span>
            <span className="font-semibold text-brand-navy">
              {formatWithUnit(entry.value, unitType)}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export default function ForecastPage() {
  const { organization, terminology } = useOrganization();

  const [medicines, setMedicines] = useState([]);
  const [selectedMedicineId, setSelectedMedicineId] = useState('');
  const [medicinesLoading, setMedicinesLoading] = useState(true);
  const [medicinesError, setMedicinesError] = useState('');

  const [forecast, setForecast] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastMissing, setForecastMissing] = useState(false);
  const [forecastError, setForecastError] = useState('');

  const [generating, setGenerating] = useState(false);
  const [generateSuccess, setGenerateSuccess] = useState('');
  const [generateError, setGenerateError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadMedicines() {
      setMedicinesLoading(true);
      setMedicinesError('');
      setMedicines([]);
      setSelectedMedicineId('');
      setForecast(null);
      setForecastMissing(false);
      setForecastError('');
      setGenerateSuccess('');
      setGenerateError('');

      try {
        const result = await apiRequest('/medicines', organization.id);
        if (!active) return;

        const list = result.data ?? [];
        setMedicines(list);
        if (list.length > 0) {
          setSelectedMedicineId(list[0].id);
        }
      } catch (err) {
        if (active) setMedicinesError(err.message);
      } finally {
        if (active) setMedicinesLoading(false);
      }
    }

    loadMedicines();

    return () => {
      active = false;
    };
  }, [organization.id]);

  useEffect(() => {
    if (!selectedMedicineId) return undefined;

    let active = true;

    async function loadForecast() {
      setForecastLoading(true);
      setForecastError('');
      setForecastMissing(false);

      try {
        const result = await apiRequest(`/forecast/${selectedMedicineId}`, organization.id);
        if (active) {
          setForecast(result.data ?? null);
        }
      } catch (err) {
        if (!active) return;

        if (err.message.toLowerCase().includes('no forecast found')) {
          setForecast(null);
          setForecastMissing(true);
        } else {
          setForecast(null);
          setForecastError(err.message);
        }
      } finally {
        if (active) setForecastLoading(false);
      }
    }

    loadForecast();

    return () => {
      active = false;
    };
  }, [organization.id, selectedMedicineId]);

  function handleMedicineChange(event) {
    setSelectedMedicineId(event.target.value);
    setGenerateSuccess('');
    setGenerateError('');
    setForecastError('');
  }

  async function handleGenerateForecast() {
    if (!selectedMedicineId || generating) return;

    const requestOrgId = organization.id;
    const requestMedicineId = selectedMedicineId;

    setGenerating(true);
    setGenerateError('');
    setGenerateSuccess('');
    setForecastError('');

    try {
      await apiRequest('/forecast/generate', requestOrgId, {
        method: 'POST',
        body: JSON.stringify({
          medicine_id: requestMedicineId,
          horizon_days: DEFAULT_HORIZON_DAYS,
          window_days: DEFAULT_WINDOW_DAYS,
        }),
      });

      const latestResult = await apiRequest(`/forecast/${requestMedicineId}`, requestOrgId);
      const latestForecast = latestResult.data ?? null;

      if (requestOrgId === organization.id) {
        setForecast(latestForecast);
        setForecastMissing(false);
        setGenerateSuccess(
          latestForecast
            ? `Forecast generated and refreshed for ${latestForecast.medicine_name}.`
            : 'Forecast generated successfully.'
        );
      }
    } catch (err) {
      if (requestOrgId === organization.id) {
        setGenerateError(err.message);
      }
    } finally {
      if (requestOrgId === organization.id) {
        setGenerating(false);
      }
    }
  }

  const selectedMedicine =
    medicines.find((item) => item.id === selectedMedicineId) ?? null;
  const unitType = forecast?.unit_type ?? selectedMedicine?.unit_type ?? 'units';
  const hasInsufficientHistory = Boolean(forecast && !forecast.has_sufficient_history);
  const hasZeroHistory = Boolean(forecast && forecast.history_days === 0);
  const chartSeries = forecast?.chart_series ?? [];
  const evaluation = forecast?.evaluation ?? null;
  const benchmarkEntries = evaluation?.benchmarks
    ? Object.entries(evaluation.benchmarks)
    : [];

  return (
    <>
      <PageHeader
        title="Demand Forecasting"
        description={`Demand outlook for ${organization.name} based on ${terminology.usageHistory} (${terminology.usageDescription}).`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label htmlFor="forecast-medicine" className="sr-only">
                Select medicine
              </label>
              <select
                id="forecast-medicine"
                value={selectedMedicineId}
                onChange={handleMedicineChange}
                disabled={medicinesLoading || medicines.length === 0 || generating}
                className="rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm font-medium text-brand-navy shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal disabled:cursor-not-allowed disabled:opacity-60"
              >
                {medicinesLoading ? (
                  <option value="">Loading medicines...</option>
                ) : medicines.length === 0 ? (
                  <option value="">No medicines available</option>
                ) : (
                  medicines.map((medicine) => (
                    <option key={medicine.id} value={medicine.id}>
                      {medicine.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={handleGenerateForecast}
              disabled={generating || medicinesLoading || !selectedMedicineId}
              className="rounded-lg bg-brand-teal px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generating ? 'Generating...' : 'Generate Forecast'}
            </button>
          </div>
        }
      />

      <NoticeBanner variant="estimate" className="mb-6">
        {forecast?.disclaimer ||
          'Forecasts are statistical estimates, not guarantees. Always combine them with professional pharmacy or inventory judgement before placing orders.'}
      </NoticeBanner>

      {medicinesError && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          Failed to load medicines: {medicinesError}
        </p>
      )}

      {generateError && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          Forecast generation failed: {generateError}
        </p>
      )}

      {generateSuccess && (
        <p
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
        >
          {generateSuccess}
        </p>
      )}

      {medicinesLoading ? (
        <Panel>
          <p className="text-sm text-brand-grey">Loading medicine catalog...</p>
        </Panel>
      ) : medicines.length === 0 ? (
        <Panel
          title="No medicines found"
          description={`No medicines are registered for ${organization.name} yet.`}
        >
          <p className="text-sm text-brand-grey">
            Add medicines in the Inventory page before generating demand forecasts.
          </p>
        </Panel>
      ) : forecastLoading ? (
        <Panel>
          <p className="text-sm text-brand-grey">
            Loading forecast for {selectedMedicine?.name ?? 'selected medicine'}...
          </p>
        </Panel>
      ) : forecastError ? (
        <Panel title="Could not load forecast">
          <p role="alert" className="text-sm text-red-700">
            {forecastError}
          </p>
        </Panel>
      ) : forecastMissing || !forecast ? (
        <Panel
          title={`No forecast available for ${selectedMedicine?.name ?? 'this medicine'}`}
          description="Generate a forecast to analyze historical consumption and compute stock targets."
        >
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-brand-grey">
              No saved forecast exists yet for this medicine in {organization.name}.
            </p>
            <button
              type="button"
              onClick={handleGenerateForecast}
              disabled={generating || !selectedMedicineId}
              className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generating ? 'Generating...' : 'Generate Forecast Now'}
            </button>
          </div>
        </Panel>
      ) : (
        <>
          {hasInsufficientHistory && (
            <NoticeBanner
              variant="warning"
              title="Insufficient Historical Data"
              className="mb-6"
            >
              {hasZeroHistory ? (
                <>
                  No historical sales or ward usage records exist for{' '}
                  <strong>{forecast.medicine_name}</strong> yet. Record pharmacy sales or
                  hospital ward usage before relying on demand predictions, reorder points, or
                  overstock thresholds.
                </>
              ) : (
                <>
                  Only <strong>{forecast.history_days}</strong> calendar day(s) of usage
                  records are available (fewer than the {forecast.window_days}-day moving
                  average window). Forecast metrics below are provisional and require more sales
                  or ward usage records for reliable planning.
                </>
              )}
            </NoticeBanner>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Current active stock"
              value={formatWithUnit(forecast.current_active_stock, unitType, 0)}
              icon="inventory"
              hint="Sum of active batch quantities"
            />
            <StatCard
              label="Predicted daily demand"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.predicted_daily_demand, unitType)
              }
              icon="forecast"
              isEstimate={!hasZeroHistory}
              tone={hasInsufficientHistory ? 'warning' : 'default'}
              hint={
                hasZeroHistory
                  ? 'Needs sales or ward usage records'
                  : hasInsufficientHistory
                    ? `Provisional (${forecast.history_days} day(s) history)`
                    : `${forecast.window_days}-day moving average`
              }
            />
            <StatCard
              label={`Predicted ${forecast.horizon_days}-day demand`}
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.predicted_total_demand, unitType)
              }
              icon="forecast"
              isEstimate={!hasZeroHistory}
              tone={hasInsufficientHistory ? 'warning' : 'default'}
              hint={
                hasZeroHistory
                  ? 'Zero demand is not treated as a forecast'
                  : `Estimate over ${forecast.horizon_days} days`
              }
            />
            <StatCard
              label="Safety stock"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.safety_stock, unitType)
              }
              icon="shield"
              isEstimate={!hasZeroHistory}
              tone={hasInsufficientHistory ? 'warning' : 'default'}
              hint="95% service-level demand buffer"
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Reorder point"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.reorder_point, unitType)
              }
              icon="clock"
              isEstimate={!hasZeroHistory}
              tone={hasInsufficientHistory ? 'warning' : 'default'}
              hint={
                hasInsufficientHistory
                  ? 'Provisional estimate (limited history)'
                  : 'Estimated trigger level for replenishment'
              }
            />
            <StatCard
              label="Recommended stock target"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.recommended_stock_target, unitType)
              }
              icon="check"
              isEstimate={!hasZeroHistory}
              tone={hasInsufficientHistory ? 'warning' : 'default'}
              hint="Horizon demand + safety stock"
            />
            <StatCard
              label="Suggested order quantity"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.suggested_order_quantity, unitType)
              }
              icon="batches"
              isEstimate={!hasZeroHistory}
              tone={
                !hasZeroHistory && forecast.suggested_order_quantity > 0
                  ? 'warning'
                  : 'default'
              }
              hint={
                hasZeroHistory
                  ? 'Order suggestion hidden until history exists'
                  : hasInsufficientHistory
                    ? 'Provisional shortfall vs active stock'
                    : 'Target minus active stock (min 0)'
              }
            />
            <StatCard
              label="Overstock threshold"
              value={
                hasZeroHistory
                  ? 'Unavailable'
                  : formatWithUnit(forecast.overstock_threshold, unitType)
              }
              icon="warning"
              isEstimate={!hasZeroHistory}
              tone={forecast.is_overstocked ? 'warning' : 'default'}
              hint={
                hasZeroHistory
                  ? '1.5x 30-day demand requires usage history'
                  : '1.5x predicted 30-day demand'
              }
            />
          </div>

          <Panel
            title={`${terminology.usageHistory} vs forecast`}
            description={`${forecast.medicine_name} · Model: ${formatModelName(forecast.model_name)} · Generated ${formatDateTime(forecast.generated_at)}`}
            className="mt-6"
            action={
              hasZeroHistory ? (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  Insufficient history
                </span>
              ) : forecast.is_overstocked ? (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  {hasInsufficientHistory
                    ? 'Provisional: Overstocked (estimate)'
                    : 'Overstocked (estimate)'}
                </span>
              ) : (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
                  {hasInsufficientHistory
                    ? 'Provisional: Not overstocked (estimate)'
                    : 'Not overstocked (estimate)'}
                </span>
              )
            }
          >
            {chartSeries.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-brand-navy/20 bg-brand-light/50 px-6 text-center">
                <p className="text-sm font-medium text-brand-navy">
                  No demand chart data available
                </p>
                <p className="mt-1 max-w-md text-xs text-brand-grey">
                  Historical sales or ward usage records are required before historical actuals
                  and forecast trend lines can be plotted.
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                <div className="h-80 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={chartSeries}
                      margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#142d4e1f" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 12, fill: '#343a40' }}
                        minTickGap={24}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: '#343a40' }}
                        width={48}
                        allowDecimals
                      />
                      <Tooltip content={<ForecastTooltip unitType={unitType} />} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Line
                        type="monotone"
                        dataKey="actual_demand"
                        name="Historical actual demand"
                        stroke="#142d4e"
                        strokeWidth={2.5}
                        dot={{ r: 2 }}
                        activeDot={{ r: 5 }}
                        connectNulls={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="predicted_demand"
                        name="Predicted demand (estimate)"
                        stroke="#159a9c"
                        strokeWidth={2.5}
                        strokeDasharray="6 4"
                        dot={false}
                        activeDot={{ r: 5 }}
                        connectNulls={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </Panel>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel
              title="Planning recommendation"
              description={`Model metadata: ${forecast.model_name} (${forecast.history_days} day(s) of usage history)`}
            >
              {hasInsufficientHistory && (
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-800">
                  {hasZeroHistory
                    ? 'Provisional notice — insufficient data'
                    : 'Provisional guidance — limited historical window'}
                </p>
              )}
              <p className="text-sm leading-relaxed text-brand-navy">
                {forecast.recommendation}
              </p>
              <p className="mt-3 border-t border-brand-navy/10 pt-3 text-xs text-brand-grey">
                {forecast.disclaimer}
              </p>
            </Panel>

            <Panel
              title="Holdout evaluation metrics"
              description="Model accuracy computed on historical holdout data when available."
            >
              {evaluation ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="rounded-lg bg-brand-light p-3.5">
                      <p className="text-xs font-medium text-brand-grey">MAE</p>
                      <p className="mt-1 text-2xl font-semibold text-brand-navy">
                        {formatNumber(evaluation.mae, 4)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-brand-light p-3.5">
                      <p className="text-xs font-medium text-brand-grey">RMSE</p>
                      <p className="mt-1 text-2xl font-semibold text-brand-navy">
                        {formatNumber(evaluation.rmse, 4)}
                      </p>
                    </div>
                  </div>

                  {benchmarkEntries.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-brand-navy/10 text-brand-grey">
                          <tr>
                            <th className="py-2 pr-3 font-semibold">Model</th>
                            <th className="py-2 px-3 text-right font-semibold">MAE</th>
                            <th className="py-2 pl-3 text-right font-semibold">RMSE</th>
                          </tr>
                        </thead>
                        <tbody>
                          {benchmarkEntries.map(([name, scores]) => (
                            <tr key={name} className="border-b border-brand-navy/5 last:border-0">
                              <td className="py-2 pr-3 font-medium text-brand-navy">
                                {formatModelName(name)}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {formatNumber(scores.mae, 4)}
                              </td>
                              <td className="py-2 pl-3 text-right">
                                {formatNumber(scores.rmse, 4)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {evaluation.holdout_days != null && (
                    <p className="text-xs text-brand-grey">
                      Evaluated across {evaluation.holdout_days} holdout day(s) for{' '}
                      {formatModelName(evaluation.primary_model || forecast.model_name)}.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-brand-grey">
                  Evaluation metrics (MAE and RMSE) are unavailable because sufficient holdout
                  history does not exist for this medicine yet.
                </p>
              )}
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
