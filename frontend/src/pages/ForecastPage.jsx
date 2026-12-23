import { useEffect, useMemo, useState } from 'react';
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
import { SearchableSelect, SelectInput } from '../components/forms/index.js';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { SkeletonBlock, StatCardSkeleton } from '../components/ui/Skeleton.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePreferences } from '../hooks/usePreferences.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const HORIZON_OPTIONS = [
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
  { value: '30', label: '30 days' },
  { value: '60', label: '60 days' },
  { value: '90', label: '90 days' },
];

const WINDOW_OPTIONS = [
  { value: '7', label: '7-day MA' },
  { value: '14', label: '14-day MA' },
  { value: '30', label: '30-day MA' },
];

function formatNumber(value, maxDigits = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('en-IN', { maximumFractionDigits: maxDigits });
}

function formatWithUnit(value, unitType, maxDigits = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return `${formatNumber(value, maxDigits)} ${unitType || 'units'}`;
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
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
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-xl backdrop-blur-xs dark:border-slate-700 dark:bg-[#0d1629]/95">
      <p className="font-semibold text-slate-900 dark:text-slate-100">{formattedDate}</p>
      <div className="mt-1 space-y-0.5">
        {payload.map((entry) => (
          <p key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">{entry.name}:</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatWithUnit(entry.value, unitType)}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export default function ForecastPage() {
  const { organization, store, terminology, can } = useOrganization();
  const { theme } = usePreferences();
  const isDark = theme === 'dark';
  const canGenerate = can('forecast.generate');

  const initialMeds = organization?.id
    ? getCachedGet('/medicines', organization.id, store?.id)?.data
    : null;
  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [selectedMedicineId, setSelectedMedicineId] = useState(
    () => (initialMeds && initialMeds.length > 0 ? initialMeds[0].id : '')
  );
  const [horizonDays, setHorizonDays] = useState('30');
  const [windowDays, setWindowDays] = useState('14');
  const [medicinesLoading, setMedicinesLoading] = useState(() => !initialMeds);
  const [medicinesError, setMedicinesError] = useState('');

  const [forecast, setForecast] = useState(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastMissing, setForecastMissing] = useState(false);
  const [forecastError, setForecastError] = useState('');

  const [generating, setGenerating] = useState(false);
  const [generateSuccess, setGenerateSuccess] = useState('');
  const [generateError, setGenerateError] = useState('');

  useEffect(() => {
    if (!organization?.id) return undefined;
    const controller = new AbortController();

    async function loadMedicines() {
      const cachedMeds = getCachedGet('/medicines', organization.id, store?.id)?.data;
      if (cachedMeds) {
        setMedicines(cachedMeds);
        if (cachedMeds.length > 0) setSelectedMedicineId((prev) => prev || cachedMeds[0].id);
        setMedicinesLoading(false);
      } else {
        setMedicinesLoading(true);
        setMedicines([]);
        setSelectedMedicineId('');
      }
      setMedicinesError('');
      setForecast(null);
      setForecastMissing(false);
      setForecastError('');
      setGenerateSuccess('');
      setGenerateError('');

      try {
        const res = await apiRequest('/medicines', {
          organizationId: organization.id,
          storeId: store?.id,
          signal: controller.signal,
        });
        const list = res.data ?? [];
        setMedicines(list);
        setSelectedMedicineId((prev) =>
          prev && list.some((m) => m.id === prev) ? prev : (list[0]?.id || '')
        );
      } catch (err) {
        if (err?.name !== 'AbortError') setMedicinesError(err.message);
      } finally {
        if (!controller.signal.aborted) setMedicinesLoading(false);
      }
    }

    loadMedicines();
    return () => controller.abort();
  }, [organization?.id, store?.id]);

  useEffect(() => {
    if (!organization?.id || !selectedMedicineId) return undefined;
    const controller = new AbortController();

    async function loadForecast() {
      const cachedForecast = getCachedGet(
        `/forecast/${selectedMedicineId}`,
        organization.id,
        store?.id
      )?.data;
      if (cachedForecast) {
        setForecast(cachedForecast);
        setForecastLoading(false);
      } else {
        setForecastLoading(true);
      }
      setForecastError('');
      setForecastMissing(false);
      try {
        const res = await apiRequest(`/forecast/${selectedMedicineId}`, {
          organizationId: organization.id,
          storeId: store?.id,
          signal: controller.signal,
        });
        setForecast(res.data ?? null);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        if (err.status === 404) {
          setForecast(null);
          setForecastMissing(true);
        } else {
          setForecast(null);
          setForecastError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) setForecastLoading(false);
      }
    }

    loadForecast();
    return () => controller.abort();
  }, [organization?.id, store?.id, selectedMedicineId]);

  async function handleGenerateForecast() {
    if (!selectedMedicineId || generating) return;
    setGenerating(true);
    setGenerateError('');
    setGenerateSuccess('');
    try {
      const genRes = await apiRequest('/forecast/generate', {
        method: 'POST',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify({
          medicine_id: selectedMedicineId,
          horizon_days: Number(horizonDays),
          window_days: Number(windowDays),
        }),
      });
      setForecast(genRes.data ?? null);
      setForecastMissing(false);
      setGenerateSuccess('Forecast generated and refreshed.');
    } catch (err) {
      setGenerateError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const medicineOptions = useMemo(
    () =>
      medicines.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${m.total_active_stock ?? 0} ${m.unit_type} in stock`,
      })),
    [medicines]
  );

  const selectedMedicine = medicines.find((m) => m.id === selectedMedicineId) ?? null;
  const unitType = forecast?.unit_type ?? selectedMedicine?.unit_type ?? 'units';
  const hasInsufficientHistory = Boolean(forecast && !forecast.has_sufficient_history);
  const hasZeroHistory = Boolean(forecast && forecast.history_days === 0);
  const chartSeries = forecast?.chart_series ?? [];
  const evaluation = forecast?.evaluation ?? null;
  const benchmarkEntries = evaluation?.benchmarks ? Object.entries(evaluation.benchmarks) : [];

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="forecast"
        title="Demand Forecasting"
        description={`Consumption outlook for ${store?.name || organization?.name} (${terminology.usageHistory}).`}
      />

      <NoticeBanner variant="estimate">
        {forecast?.disclaimer}
      </NoticeBanner>

      <Panel className="!overflow-visible">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <SearchableSelect
            name="medicine_id"
            label="Medicine"
            value={selectedMedicineId}
            onChange={(e) => {
              setSelectedMedicineId(e.target.value);
              setGenerateSuccess('');
              setGenerateError('');
            }}
            options={medicineOptions}
            placeholder={medicinesLoading ? 'Loading...' : 'Select medicine'}
            disabled={medicinesLoading || medicines.length === 0 || generating}
            className="sm:col-span-2"
          />
          <SelectInput
            name="horizon_days"
            label="Forecast horizon"
            value={horizonDays}
            onChange={(e) => setHorizonDays(e.target.value)}
            options={HORIZON_OPTIONS}
            disabled={generating}
          />
          <div className="flex items-end gap-2">
            <SelectInput
              name="window_days"
              label="Window"
              value={windowDays}
              onChange={(e) => setWindowDays(e.target.value)}
              options={WINDOW_OPTIONS}
              disabled={generating}
              className="flex-1"
            />
            {canGenerate && (
              <button
                type="button"
                onClick={handleGenerateForecast}
                disabled={generating || medicinesLoading || !selectedMedicineId}
                className="h-[38px] shrink-0 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-4 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-600 disabled:opacity-50"
              >
                {generating ? 'Running...' : 'Generate'}
              </button>
            )}
          </div>
        </div>
      </Panel>

      {medicinesError && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {medicinesError}
        </div>
      )}
      {generateError && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {generateError}
        </div>
      )}
      {generateSuccess && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {generateSuccess}
        </div>
      )}

      {medicinesLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
      ) : medicines.length === 0 ? (
        <Panel title="No medicines registered">
          <p className="text-sm text-slate-500">Add medicines in Inventory before generating forecasts.</p>
        </Panel>
      ) : forecastLoading ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
          <Panel>
            <SkeletonBlock className="h-64 w-full rounded-xl" />
          </Panel>
        </div>
      ) : forecastError ? (
        <Panel><p role="alert" className="text-sm text-red-600">{forecastError}</p></Panel>
      ) : forecastMissing || !forecast ? (
        <Panel title={`No forecast generated yet for ${selectedMedicine?.name}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-500">
              Generate a statistical demand forecast using historical consumption records.
            </p>
            {canGenerate && (
              <button
                type="button"
                onClick={handleGenerateForecast}
                disabled={generating}
                className="rounded-lg bg-brand-navy px-4 py-2 text-xs font-semibold text-white"
              >
                {generating ? 'Generating...' : 'Generate Forecast'}
              </button>
            )}
          </div>
        </Panel>
      ) : (
        <>
          {hasInsufficientHistory && (
            <NoticeBanner variant="warning" title="Limited historical data" className="mb-6">
              {hasZeroHistory
                ? 'No sales or ward usage records exist for this medicine yet.'
                : `Only ${forecast.history_days} day(s) of usage history are available (fewer than ${forecast.window_days} days).`}
            </NoticeBanner>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Active Stock" value={formatWithUnit(forecast.current_active_stock, unitType, 0)} icon="inventory" />
            <StatCard label="Daily Demand" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.predicted_daily_demand, unitType)} icon="forecast" isEstimate={!hasZeroHistory} />
            <StatCard label={`${forecast.horizon_days}-Day Demand`} value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.predicted_total_demand, unitType)} icon="forecast" isEstimate={!hasZeroHistory} />
            <StatCard label="Suggested Order" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.suggested_order_quantity, unitType)} icon="batches" tone={!hasZeroHistory && forecast.suggested_order_quantity > 0 ? 'warning' : 'default'} isEstimate={!hasZeroHistory} />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Safety Stock" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.safety_stock, unitType)} icon="shield" isEstimate={!hasZeroHistory} />
            <StatCard label="Reorder Point" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.reorder_point, unitType)} icon="clock" isEstimate={!hasZeroHistory} />
            <StatCard label="Stock Target" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.recommended_stock_target, unitType)} icon="check" isEstimate={!hasZeroHistory} />
            <StatCard label="Overstock Threshold" value={hasZeroHistory ? 'Unavailable' : formatWithUnit(forecast.overstock_threshold, unitType)} icon="warning" tone={forecast.is_overstocked ? 'warning' : 'default'} isEstimate={!hasZeroHistory} />
          </div>

          <Panel
            icon="forecast"
            title={`${terminology.usageHistory} vs Forecast`}
            description={`${forecast.medicine_name} · ${forecast.model_name.replaceAll('_', ' ')}`}
          >
            {chartSeries.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Record consumption history to plot actual vs predicted demand.
              </p>
            ) : (
              <div className="h-80 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartSeries} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e2d48' : '#e2e8f0'} />
                    <XAxis dataKey="date" tickFormatter={formatShortDate} tick={{ fontSize: 12, fill: isDark ? '#94a3b8' : '#475569' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 12, fill: isDark ? '#94a3b8' : '#475569' }} width={44} allowDecimals />
                    <Tooltip content={<ForecastTooltip unitType={unitType} />} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line type="monotone" dataKey="actual_demand" name="Historical demand" stroke="#2563eb" strokeWidth={2.3} dot={{ r: 2.5 }} connectNulls={false} />
                    <Line type="monotone" dataKey="predicted_demand" name="Forecast (est.)" stroke="#10b981" strokeWidth={2.3} strokeDasharray="6 4" dot={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel icon="lightbulb" tone="success" title="Planning Guidance">
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{forecast.recommendation}</p>
            </Panel>
            <Panel icon="reports" title="Holdout Evaluation">
              {evaluation ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-slate-500">MAE</p>
                      <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatNumber(evaluation.mae, 4)}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                      <p className="text-xs text-slate-500">RMSE</p>
                      <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatNumber(evaluation.rmse, 4)}</p>
                    </div>
                  </div>
                  {benchmarkEntries.length > 0 && (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-1.5">Model</th>
                          <th className="py-1.5 text-right">MAE</th>
                          <th className="py-1.5 text-right">RMSE</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {benchmarkEntries.map(([name, scores]) => (
                          <tr key={name}>
                            <td className="py-1.5 font-medium text-slate-800">{name.replaceAll('_', ' ')}</td>
                            <td className="py-1.5 text-right tabular-nums">{formatNumber(scores.mae, 4)}</td>
                            <td className="py-1.5 text-right tabular-nums">{formatNumber(scores.rmse, 4)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Insufficient history for holdout evaluation.</p>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
