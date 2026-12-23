import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Pagination from '../components/ui/Pagination.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePagination } from '../hooks/usePagination.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function downloadCsv(filename, headers, rows) {
  const escape = (val) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [headers.join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const { organization, store, can } = useOrganization();
  const orgId = organization?.id;
  const storeId = store?.id;

  const canViewSales = can('sales.view');
  const canViewRisk = can('risk.view');

  const initialMeds = orgId ? getCachedGet('/medicines', orgId, storeId)?.data : null;
  const initialBatches = orgId ? getCachedGet('/batches', orgId, storeId)?.data : null;
  const initialSales = orgId && canViewSales ? getCachedGet('/sales?limit=2000&offset=0', orgId, storeId)?.data : null;
  const initialAlerts = orgId && canViewRisk ? getCachedGet('/risk/alerts', orgId, storeId)?.data : null;

  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [batches, setBatches] = useState(() => initialBatches ?? []);
  const [sales, setSales] = useState(() => initialSales ?? []);
  const [alerts, setAlerts] = useState(() => initialAlerts ?? []);
  const [loading, setLoading] = useState(() => !(initialMeds && initialBatches));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchAllSales(opts) {
      const pageSize = 2000;
      let offset = 0;
      const allRows = [];
      for (let pageIdx = 0; pageIdx < 25; pageIdx += 1) {
        const res = await apiRequest(`/sales?limit=${pageSize}&offset=${offset}`, opts);
        const rows = res.data ?? [];
        allRows.push(...rows);
        if (!res.has_more || rows.length === 0) break;
        offset += rows.length;
      }
      return allRows;
    }

    async function loadReports() {
      if (!(initialMeds && initialBatches)) setLoading(true);
      setError('');
      try {
        const opts = { organizationId: orgId, storeId, signal: controller.signal };
        const [medRes, batchRes, salesRows, alertsRes] = await Promise.all([
          apiRequest('/medicines', opts),
          apiRequest('/batches', opts),
          canViewSales ? fetchAllSales(opts) : Promise.resolve([]),
          canViewRisk ? apiRequest('/risk/alerts', opts) : Promise.resolve({ data: [] }),
        ]);
        setMedicines(medRes.data ?? []);
        setBatches(batchRes.data ?? []);
        setSales(salesRows);
        setAlerts(alertsRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadReports();
    return () => controller.abort();
  }, [orgId, storeId, canViewSales, canViewRisk, initialMeds, initialBatches]);

  const metrics = useMemo(() => {
    const medMap = new Map(medicines.map((m) => [m.id, m]));
    let totalStockValue = 0;
    let expiring30Count = 0;
    for (const b of batches) {
      const qty = Number(b.quantity_remaining || 0);
      if (qty > 0 && b.status === 'active') {
        const med = medMap.get(b.medicine_id);
        const cost = Number(b.unit_cost ?? med?.unit_cost ?? 0);
        totalStockValue += qty * cost;
        if (b.days_to_expiry != null && b.days_to_expiry >= 0 && b.days_to_expiry <= 30) {
          expiring30Count += 1;
        }
      }
    }
    const dispensedUnits = sales
      .filter((s) => s.record_type !== 'adjustment_writeoff')
      .reduce((sum, s) => sum + Number(s.quantity || 0), 0);
    const actionableAlerts = alerts.filter((a) => a.risk_level !== 'LOW');
    const totalRiskExposure = actionableAlerts.reduce(
      (sum, a) => sum + Number(a.estimated_value_at_risk || 0),
      0
    );
    return {
      totalStockValue,
      expiring30Count,
      dispensedUnits,
      totalRiskExposure,
      actionableAlertCount: actionableAlerts.length,
    };
  }, [alerts, batches, medicines, sales]);

  const categorySummary = useMemo(() => {
    const map = new Map();
    for (const med of medicines) {
      const cat = med.category || 'General';
      const cur = map.get(cat) || { category: cat, medicines: 0, activeUnits: 0, stockValue: 0 };
      const stock = Number(med.total_active_stock || 0);
      cur.medicines += 1;
      cur.activeUnits += stock;
      cur.stockValue += stock * Number(med.unit_cost || 0);
      map.set(cat, cur);
    }
    return [...map.values()].sort((a, b) => b.stockValue - a.stockValue);
  }, [medicines]);

  const sortedExposureAlerts = useMemo(
    () =>
      [...alerts].sort(
        (a, b) => Number(b.estimated_value_at_risk || 0) - Number(a.estimated_value_at_risk || 0)
      ),
    [alerts]
  );

  const categoryPagination = usePagination(categorySummary, 10);
  const exposurePagination = usePagination(sortedExposureAlerts, 10);

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="reports"
        title="Reports & Exports"
        description={`Operational inventory, expiry risk, and dispensing exports for ${store?.name || organization?.name || 'your store'}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading || batches.length === 0}
              onClick={() =>
                downloadCsv(
                  'pillsafe-batches-report.csv',
                  ['Medicine', 'Batch No', 'Remaining', 'Received', 'Expiry Date', 'Days Left', 'Status', 'Risk'],
                  batches.map((b) => [
                    b.medicine_name,
                    b.batch_number,
                    b.quantity_remaining,
                    b.quantity_received,
                    b.expiry_date,
                    b.days_to_expiry,
                    b.status,
                    b.risk_level || '',
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Icon name="download" className="h-3.5 w-3.5" />
              Export Batches CSV
            </button>
            {canViewSales && (
              <button
                type="button"
                disabled={loading || sales.length === 0}
                onClick={() =>
                  downloadCsv(
                    'pillsafe-dispensing-report.csv',
                    ['Date', 'Medicine', 'Type', 'Batch', 'Quantity', 'Channel / Ward', 'Notes'],
                    sales.map((s) => [
                      s.record_date,
                      s.medicine_name,
                      s.record_type,
                      s.batch_number || '',
                      s.quantity,
                      s.department_or_channel || '',
                      s.notes || '',
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-600 disabled:opacity-50"
              >
                <Icon name="download" className="h-3.5 w-3.5" />
                Export Dispensing CSV
              </button>
            )}
          </div>
        }
      />

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active Stock Value"
          value={currency.format(metrics.totalStockValue)}
          loading={loading}
          icon="rupee"
          hint={`${medicines.length} medicines tracked`}
        />
        <StatCard
          label="Expiring Within 30d"
          value={metrics.expiring30Count}
          loading={loading}
          icon="warning"
          tone="warning"
          hint="Active batches needing FEFO priority"
        />
        <StatCard
          label="Units Dispensed"
          value={metrics.dispensedUnits.toLocaleString('en-IN')}
          loading={loading}
          icon="trendingUp"
          tone="success"
          hint={`Across ${sales.length.toLocaleString('en-IN')} records`}
        />
        <StatCard
          label="Value at Expiry Risk"
          value={currency.format(metrics.totalRiskExposure)}
          loading={loading}
          icon="shield"
          tone="danger"
          hint={`${metrics.actionableAlertCount} actionable alerts (excl. Low)`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel icon="inventory" title="Stock Value by Category" description="Active catalog valuation grouped by therapeutic category." bodyClassName="p-0">
          {loading ? (
            <div className="p-5">
              <TableSkeleton rows={5} columns={4} />
            </div>
          ) : categorySummary.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">No medicine catalog data yet.</p>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Category</th>
                    <th className="px-4 py-3 text-right">SKUs</th>
                    <th className="px-4 py-3 text-right">Units</th>
                    <th className="px-5 py-3 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categoryPagination.paginatedItems.map((row) => (
                    <tr key={row.category} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{row.category}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600">{row.medicines}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {row.activeUnits.toLocaleString('en-IN')}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {currency.format(row.stockValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              totalItems={categoryPagination.totalItems}
              page={categoryPagination.page}
              pageSize={categoryPagination.pageSize}
              onPageChange={categoryPagination.setPage}
              onPageSizeChange={categoryPagination.setPageSize}
              itemLabel="categories"
            />
            </>
          )}
        </Panel>

        <Panel icon="warning" tone="danger" title="Highest Exposure Batches" description="Top batches contributing to expiry value at risk." bodyClassName="p-0">
          {loading ? (
            <div className="p-5">
              <TableSkeleton rows={5} columns={4} />
            </div>
          ) : alerts.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">No unresolved risk alerts to report.</p>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Medicine / Batch</th>
                    <th className="px-4 py-3">Risk</th>
                    <th className="px-5 py-3 text-right">Exposure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {exposurePagination.paginatedItems.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-900">{a.medicine_name}</p>
                          <p className="text-xs text-slate-500">
                            {a.batch_number} · {a.days_to_expiry}d
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge level={a.risk_level} />
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900">
                          {currency.format(a.estimated_value_at_risk || 0)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Pagination
              totalItems={exposurePagination.totalItems}
              page={exposurePagination.page}
              pageSize={exposurePagination.pageSize}
              onPageChange={exposurePagination.setPage}
              onPageSizeChange={exposurePagination.setPageSize}
              itemLabel="batches"
            />
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
