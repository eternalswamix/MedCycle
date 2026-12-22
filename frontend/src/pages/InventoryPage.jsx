import { useCallback, useEffect, useMemo, useState } from 'react';
import MedicineModal from '../components/inventory/MedicineModal.jsx';
import StockMovementModal from '../components/inventory/StockMovementModal.jsx';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Pagination from '../components/ui/Pagination.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePagination } from '../hooks/usePagination.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const RECORD_TYPE_META = {
  pharmacy_sale: {
    label: 'Pharmacy Sale',
    badgeClass: 'bg-teal-50 text-brand-teal dark:bg-teal-950/60 dark:text-teal-300',
  },
  hospital_ward_usage: {
    label: 'Ward Usage',
    badgeClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  adjustment_writeoff: {
    label: 'Write-off',
    badgeClass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
};

export default function InventoryPage() {
  const { organization, store, can } = useOrganization();
  const canManageInventory = can('inventory.manage');
  const canRecordSales = can('sales.record');
  const canViewSales = can('sales.view');
  const canUpdateBatches = can('batch.update');

  const orgId = organization?.id;
  const storeId = store?.id;
  const initialMeds = orgId ? getCachedGet('/medicines', orgId, storeId)?.data : null;
  const initialBatches = orgId ? getCachedGet('/batches', orgId, storeId)?.data : null;
  const initialSales = orgId && canViewSales ? getCachedGet('/sales', orgId, storeId)?.data : null;

  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [batches, setBatches] = useState(() => initialBatches ?? []);
  const [salesRecords, setSalesRecords] = useState(() => initialSales ?? []);
  const [activeView, setActiveView] = useState('catalog');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [movementTypeFilter, setMovementTypeFilter] = useState('all');
  const [loading, setLoading] = useState(() => !(initialMeds && initialBatches));
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Medicine modal state (create or edit)
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState(null);
  const [medServerError, setMedServerError] = useState('');
  const [medSaving, setMedSaving] = useState(false);

  // Stock movement modal state
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [saleTargetMedicineId, setSaleTargetMedicineId] = useState('');
  const [saleTargetMode, setSaleTargetMode] = useState('pharmacy_sale');
  const [saleServerError, setSaleServerError] = useState('');
  const [saleSaving, setSaleSaving] = useState(false);

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadData = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchAll() {
      const cachedMeds = getCachedGet('/medicines', orgId, storeId)?.data;
      const cachedBatches = getCachedGet('/batches', orgId, storeId)?.data;
      const cachedSales = canViewSales ? getCachedGet('/sales', orgId, storeId)?.data : null;
      if (cachedMeds && cachedBatches) {
        setMedicines(cachedMeds);
        setBatches(cachedBatches);
        if (cachedSales) setSalesRecords(cachedSales);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const reqOpts = { organizationId: orgId, storeId, signal: controller.signal };
        const [medRes, batchRes, salesRes] = await Promise.all([
          apiRequest('/medicines', reqOpts),
          apiRequest('/batches', reqOpts),
          canViewSales ? apiRequest('/sales', reqOpts) : Promise.resolve(null),
        ]);
        setMedicines(medRes.data ?? []);
        setBatches(batchRes.data ?? []);
        if (salesRes) setSalesRecords(salesRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchAll();
    return () => controller.abort();
  }, [orgId, storeId, canViewSales, refreshTick]);

  const categories = useMemo(
    () => [...new Set(medicines.map((m) => m.category).filter(Boolean))].sort(),
    [medicines]
  );

  const visibleMedicines = useMemo(() => {
    const q = query.trim().toLowerCase();
    return medicines.filter((medicine) => {
      const matchesCat = category === 'all' || medicine.category === category;
      const matchesQuery =
        !q ||
        medicine.name.toLowerCase().includes(q) ||
        (medicine.generic_name || '').toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [medicines, query, category]);

  function openCreateMedicine() {
    setEditingMedicine(null);
    setMedServerError('');
    setMedModalOpen(true);
  }

  function openEditMedicine(med) {
    setEditingMedicine(med);
    setMedServerError('');
    setMedModalOpen(true);
  }

  async function handleSaveMedicine(payload) {
    if (medSaving) return;

    setMedServerError('');
    setMedSaving(true);
    try {
      if (editingMedicine) {
        await apiRequest(`/medicines/${editingMedicine.id}`, {
          method: 'PUT',
          organizationId: organization.id,
          storeId: store?.id,
          body: JSON.stringify(payload),
        });
        setBanner(`Updated ${payload.name}.`);
      } else {
        await apiRequest('/medicines', {
          method: 'POST',
          organizationId: organization.id,
          storeId: store?.id,
          body: JSON.stringify(payload),
        });
        setBanner(`Added ${payload.name} to catalog.`);
      }

      setMedModalOpen(false);
      reloadData();
    } catch (err) {
      setMedServerError(err.message);
    } finally {
      setMedSaving(false);
    }
  }

  const visibleSales = useMemo(() => {
    const q = query.trim().toLowerCase();
    return salesRecords.filter((rec) => {
      const matchesType = movementTypeFilter === 'all' || rec.record_type === movementTypeFilter;
      const matchesQuery =
        !q ||
        (rec.medicine_name || '').toLowerCase().includes(q) ||
        (rec.batch_number || '').toLowerCase().includes(q) ||
        (rec.department_or_channel || '').toLowerCase().includes(q) ||
        (rec.notes || '').toLowerCase().includes(q);
      return matchesType && matchesQuery;
    });
  }, [salesRecords, movementTypeFilter, query]);

  const medPagination = usePagination(visibleMedicines, 10);
  const salesPagination = usePagination(visibleSales, 10);

  function openStockMovementModal(medicine = null, preferredMode = 'pharmacy_sale') {
    const defaultMedicine =
      medicine ||
      medicines.find((m) => Number(m.total_active_stock || 0) > 0) ||
      medicines[0] ||
      null;
    setSaleTargetMedicineId(defaultMedicine?.id || '');
    setSaleTargetMode(preferredMode);
    setSaleServerError('');
    setSaleModalOpen(true);
  }

  async function handleSaveSale(payload) {
    if (saleSaving) return;

    setSaleServerError('');
    setSaleSaving(true);
    try {
      const res = await apiRequest('/sales', {
        method: 'POST',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify(payload),
      });
      const deductions = res?.data?.deductions || [];
      const deductionSummary =
        deductions.length > 0
          ? ` (${deductions.map((d) => `${d.batch_number}: −${d.quantity_deducted}`).join(', ')})`
          : '';
      const typeLabel = RECORD_TYPE_META[payload.record_type]?.label || 'Stock movement';
      setSaleModalOpen(false);
      setBanner(`${typeLabel} recorded for ${res?.data?.medicine_name || 'medicine'}${deductionSummary} and risk metrics updated.`);
      reloadData();
    } catch (err) {
      setSaleServerError(err.message);
    } finally {
      setSaleSaving(false);
    }
  }

  async function handleAdjustBatchStock({ batch, medicineName, unitLabel, quantity_remaining, status }) {
    if (saleSaving || !batch?.id) return;

    setSaleServerError('');
    setSaleSaving(true);
    try {
      await apiRequest(`/batches/${batch.id}`, {
        method: 'PUT',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify({ quantity_remaining, status }),
      });
      setSaleModalOpen(false);
      setBanner(
        `Adjusted ${medicineName} batch ${batch.batch_number} stock to ${quantity_remaining} ${unitLabel}.`
      );
      reloadData();
    } catch (err) {
      setSaleServerError(err.message);
    } finally {
      setSaleSaving(false);
    }
  }

  const inventoryStats = useMemo(() => {
    let totalUnits = 0;
    let outOfStock = 0;
    for (const m of medicines) {
      const qty = Number(m.total_active_stock || 0);
      totalUnits += qty;
      if (qty <= 0) outOfStock += 1;
    }
    const dispensedCount = salesRecords.filter((s) => s.record_type !== 'adjustment_writeoff').length;
    return {
      totalSkus: medicines.length,
      totalUnits,
      outOfStock,
      dispensedCount,
    };
  }, [medicines, salesRecords]);

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="inventory"
        title="Inventory"
        description="Medicine catalog, active stock levels, and dispensing records."
        actions={
          <>
            {canRecordSales && medicines.length > 0 && (
              <button
                type="button"
                onClick={() => openStockMovementModal(null, 'pharmacy_sale')}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Record Dispensing / Adjustment
              </button>
            )}
            {canManageInventory && (
              <button
                type="button"
                onClick={openCreateMedicine}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-600"
              >
                <Icon name="plus" className="h-4 w-4" />
                Add Medicine
              </button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Catalog Medicines"
          value={inventoryStats.totalSkus}
          loading={loading}
          icon="pill"
          hint={`${categories.length} therapeutic categories`}
        />
        <StatCard
          label="Active Units in Stock"
          value={inventoryStats.totalUnits.toLocaleString('en-IN')}
          loading={loading}
          icon="inventory"
          tone="success"
          hint="Across active non-depleted batches"
        />
        <StatCard
          label="Out-of-Stock SKUs"
          value={inventoryStats.outOfStock}
          loading={loading}
          icon="warning"
          tone={inventoryStats.outOfStock > 0 ? 'warning' : 'success'}
          hint="Medicines with 0 active stock"
        />
        <StatCard
          label="Recent Dispensing"
          value={canViewSales ? inventoryStats.dispensedCount : '—'}
          loading={loading}
          icon="trendingUp"
          hint={`${salesRecords.length} total ledger entries`}
        />
      </div>

      {banner && (
        <div
          role="status"
          className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} className="text-xs font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {canViewSales && (
        <div
          role="tablist"
          aria-label="Inventory views"
          className="inline-flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-700 dark:bg-slate-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'catalog'}
            onClick={() => setActiveView('catalog')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeView === 'catalog'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Medicine Catalog ({medicines.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'movements'}
            onClick={() => setActiveView('movements')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeView === 'movements'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Dispensing & Adjustments ({salesRecords.length})
          </button>
        </div>
      )}

      <Panel bodyClassName="p-0">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                medPagination.setPage(1);
                salesPagination.setPage(1);
              }}
              placeholder={
                activeView === 'movements'
                  ? 'Search by medicine, batch, channel, or notes...'
                  : 'Search by medicine or generic name...'
              }
              aria-label={activeView === 'movements' ? 'Search stock movements' : 'Search medicines'}
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {activeView === 'movements' ? (
            <select
              value={movementTypeFilter}
              onChange={(event) => {
                setMovementTypeFilter(event.target.value);
                salesPagination.setPage(1);
              }}
              aria-label="Filter by transaction type"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">All transaction types</option>
              <option value="pharmacy_sale">Pharmacy Sale</option>
              <option value="hospital_ward_usage">Ward Usage</option>
              <option value="adjustment_writeoff">Write-off</option>
            </select>
          ) : (
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                medPagination.setPage(1);
              }}
              aria-label="Filter by category"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">All categories</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>

        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={6} columns={6} />
          </div>
        ) : error ? (
          <p role="alert" className="p-8 text-center text-sm text-red-600">
            {error}
          </p>
        ) : activeView === 'movements' ? (
          visibleSales.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">
              No dispensing or stock adjustment records match your filter.
            </p>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-4 py-3">Medicine</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Batch</th>
                    <th className="px-4 py-3 text-right">Quantity</th>
                    <th className="px-4 py-3">Channel / Ward</th>
                    <th className="px-5 py-3">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {salesPagination.paginatedItems.map((rec) => {
                    const meta = RECORD_TYPE_META[rec.record_type] || {
                      label: rec.record_type,
                      badgeClass: 'bg-slate-100 text-slate-700',
                    };
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 tabular-nums text-slate-600">
                          {rec.record_date}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {rec.medicine_name}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {rec.batch_number || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                          −{Number(rec.quantity || 0).toLocaleString('en-IN')}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            {rec.medicine_unit_type || 'units'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {rec.department_or_channel || '—'}
                        </td>
                        <td className="max-w-xs truncate px-5 py-3 text-xs text-slate-500" title={rec.notes || ''}>
                          {rec.notes || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              totalItems={salesPagination.totalItems}
              page={salesPagination.page}
              pageSize={salesPagination.pageSize}
              onPageChange={salesPagination.setPage}
              onPageSizeChange={salesPagination.setPageSize}
              itemLabel="records"
            />
          </>
          )
        ) : visibleMedicines.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No medicines match your current filter.
          </p>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Medicine</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Unit Cost</th>
                  <th className="px-4 py-3 text-right">Lead Time</th>
                  <th className="px-4 py-3 text-right">Active Stock</th>
                  <th className="px-4 py-3 text-right">Earliest Expiry</th>
                  {(canManageInventory || canRecordSales) && (
                    <th className="px-5 py-3 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {medPagination.paginatedItems.map((medicine) => (
                  <tr key={medicine.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300">
                          <Icon name="pill" className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="font-semibold text-slate-900">{medicine.name}</p>
                          <p className="text-xs text-slate-500">
                            {[medicine.generic_name, medicine.dosage_form, medicine.strength]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {medicine.category || 'General'}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      ₹{Number(medicine.unit_cost || 0).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                      {medicine.reorder_lead_time_days}d
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {(medicine.total_active_stock || 0).toLocaleString('en-IN')}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        {medicine.unit_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                      {medicine.earliest_expiry || '—'}
                    </td>
                    {(canManageInventory || canRecordSales) && (
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canRecordSales && (
                            <button
                              type="button"
                              onClick={() =>
                                openStockMovementModal(
                                  medicine,
                                  (medicine.total_active_stock || 0) > 0
                                    ? 'pharmacy_sale'
                                    : 'adjustment_writeoff'
                                )
                              }
                              className="rounded-md border border-teal-200 bg-teal-50/60 px-2.5 py-1 text-xs font-medium text-brand-teal hover:bg-teal-100/70"
                            >
                              Dispense
                            </button>
                          )}
                          {canManageInventory && (
                            <button
                              type="button"
                              onClick={() => openEditMedicine(medicine)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Icon name="edit" className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            totalItems={medPagination.totalItems}
            page={medPagination.page}
            pageSize={medPagination.pageSize}
            onPageChange={medPagination.setPage}
            onPageSizeChange={medPagination.setPageSize}
            itemLabel="medicines"
          />
          </>
        )}
      </Panel>

      <MedicineModal
        key={`${medModalOpen}:${editingMedicine?.id || 'new'}`}
        isOpen={medModalOpen}
        editingMedicine={editingMedicine}
        existingMedicines={medicines}
        existingCategories={categories}
        saving={medSaving}
        serverError={medServerError}
        onClose={() => setMedModalOpen(false)}
        onSave={handleSaveMedicine}
      />

      <StockMovementModal
        key={`${saleModalOpen}:${saleTargetMedicineId}:${saleTargetMode}`}
        isOpen={saleModalOpen}
        initialMedicineId={saleTargetMedicineId}
        initialMode={saleTargetMode}
        medicines={medicines}
        batches={batches}
        canUpdateBatches={canUpdateBatches}
        saving={saleSaving}
        serverError={saleServerError}
        onClose={() => setSaleModalOpen(false)}
        onSubmitSale={handleSaveSale}
        onSubmitBatchAdjust={handleAdjustBatchStock}
      />
    </div>
  );
}
