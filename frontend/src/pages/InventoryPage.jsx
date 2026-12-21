import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DateInput,
  NumberInput,
  SearchableSelect,
  SelectInput,
  TextInput,
  validateNumberField,
  validateRequired,
} from '../components/forms/index.js';
import MedicineModal from '../components/inventory/MedicineModal.jsx';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const INITIAL_SALE_FORM = {
  medicine_id: '',
  batch_id: '',
  record_type: 'pharmacy_sale',
  quantity: '',
  record_date: new Date().toISOString().slice(0, 10),
  department_or_channel: '',
  notes: '',
};

export default function InventoryPage() {
  const { organization, store, can } = useOrganization();
  const canManageInventory = can('inventory.manage');
  const canRecordSales = can('sales.record');

  const orgId = organization?.id;
  const storeId = store?.id;
  const initialMeds = orgId ? getCachedGet('/medicines', orgId, storeId)?.data : null;
  const initialBatches = orgId ? getCachedGet('/batches', orgId, storeId)?.data : null;

  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [batches, setBatches] = useState(() => initialBatches ?? []);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(() => !(initialMeds && initialBatches));
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Medicine modal state (create or edit)
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState(null);
  const [medServerError, setMedServerError] = useState('');
  const [medSaving, setMedSaving] = useState(false);

  // Record sale/usage modal state
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [saleForm, setSaleForm] = useState(INITIAL_SALE_FORM);
  const [saleErrors, setSaleErrors] = useState({});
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
      if (cachedMeds && cachedBatches) {
        setMedicines(cachedMeds);
        setBatches(cachedBatches);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const reqOpts = { organizationId: orgId, storeId, signal: controller.signal };
        const [medRes, batchRes] = await Promise.all([
          apiRequest('/medicines', reqOpts),
          apiRequest('/batches', reqOpts),
        ]);
        setMedicines(medRes.data ?? []);
        setBatches(batchRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchAll();
    return () => controller.abort();
  }, [orgId, storeId, refreshTick]);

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

  const medicineOptions = useMemo(
    () =>
      medicines.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: `${m.generic_name || ''} · ${m.strength || ''} (${m.total_active_stock ?? 0} in stock)`,
      })),
    [medicines]
  );

  const batchOptionsForSale = useMemo(() => {
    if (!saleForm.medicine_id) return [];
    return batches
      .filter(
        (b) =>
          b.medicine_id === saleForm.medicine_id &&
          b.quantity_remaining > 0 &&
          (saleForm.record_type === 'adjustment_writeoff' || b.status === 'active')
      )
      .map((b) => ({
        value: b.id,
        label: `${b.batch_number} (${b.quantity_remaining} left · exp ${b.expiry_date})`,
      }));
  }, [batches, saleForm.medicine_id, saleForm.record_type]);

  async function handleSaveSale(event) {
    event.preventDefault();
    if (saleSaving) return;

    const nextErr = {
      medicine_id: validateRequired(saleForm.medicine_id, 'Medicine'),
      quantity: validateNumberField(saleForm.quantity, 'Quantity', {
        integer: true,
        min: 1,
      }),
      record_date: validateRequired(saleForm.record_date, 'Date'),
      notes:
        saleForm.record_type === 'adjustment_writeoff'
          ? validateRequired(saleForm.notes, 'Adjustment reason')
          : '',
    };
    setSaleErrors(nextErr);
    setSaleServerError('');
    if (Object.values(nextErr).some(Boolean)) return;

    setSaleSaving(true);
    try {
      await apiRequest('/sales', {
        method: 'POST',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify({
          medicine_id: saleForm.medicine_id,
          batch_id: saleForm.batch_id || null,
          record_type: saleForm.record_type,
          quantity: Number(saleForm.quantity),
          record_date: saleForm.record_date,
          department_or_channel: saleForm.department_or_channel.trim() || null,
          notes: saleForm.notes.trim() || null,
        }),
      });
      setSaleModalOpen(false);
      setSaleForm(INITIAL_SALE_FORM);
      setBanner('Stock movement recorded and risk metrics updated.');
      reloadData();
    } catch (err) {
      setSaleServerError(err.message);
    } finally {
      setSaleSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Medicine catalog, active stock levels, and dispensing records."
        actions={
          <>
            {canRecordSales && medicines.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSaleForm({ ...INITIAL_SALE_FORM, medicine_id: medicines[0]?.id || '' });
                  setSaleErrors({});
                  setSaleServerError('');
                  setSaleModalOpen(true);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
              >
                Record Dispensing / Usage
              </button>
            )}
            {canManageInventory && (
              <button
                type="button"
                onClick={openCreateMedicine}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-teal px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:opacity-90"
              >
                <Icon name="plus" className="h-4 w-4" />
                Add Medicine
              </button>
            )}
          </>
        }
      />

      {banner && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} className="text-xs font-semibold">
            Dismiss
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
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by medicine or generic name..."
              aria-label="Search medicines"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-brand-teal focus:outline-none"
            />
          </div>

          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-brand-teal focus:outline-none"
          >
            <option value="all">All categories</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={6} columns={6} />
          </div>
        ) : error ? (
          <p role="alert" className="p-8 text-center text-sm text-red-600">
            {error}
          </p>
        ) : visibleMedicines.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No medicines match your current filter.
          </p>
        ) : (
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
                  {canManageInventory && <th className="px-5 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleMedicines.map((medicine) => (
                  <tr key={medicine.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{medicine.name}</p>
                      <p className="text-xs text-slate-500">
                        {[medicine.generic_name, medicine.dosage_form, medicine.strength]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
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
                    {canManageInventory && (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditMedicine(medicine)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Icon name="edit" className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

      {saleModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saleSaving) {
              setSaleModalOpen(false);
            }
          }}
        >
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="sale-modal-title" className="text-lg font-semibold text-slate-900">
                Record Dispensing or Stock Adjustment
              </h2>
              <button
                type="button"
                onClick={() => !saleSaving && setSaleModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            {saleServerError && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {saleServerError}
              </div>
            )}

            <form onSubmit={handleSaveSale} noValidate className="space-y-4">
              <SearchableSelect
                name="medicine_id"
                label="Medicine"
                value={saleForm.medicine_id}
                onChange={(e) => setSaleForm((p) => ({ ...p, medicine_id: e.target.value, batch_id: '' }))}
                options={medicineOptions}
                required
                disabled={saleSaving}
                error={saleErrors.medicine_id}
              />
              <SelectInput
                name="record_type"
                label="Transaction type"
                value={saleForm.record_type}
                onChange={(e) => setSaleForm((p) => ({ ...p, record_type: e.target.value }))}
                options={[
                  { value: 'pharmacy_sale', label: 'Pharmacy Sale' },
                  { value: 'hospital_ward_usage', label: 'Hospital Ward Usage' },
                  { value: 'adjustment_writeoff', label: 'Adjustment / Write-off' },
                ]}
                required
                disabled={saleSaving}
              />
              {batchOptionsForSale.length > 0 && (
                <SelectInput
                  name="batch_id"
                  label="Batch (optional FEFO deduction)"
                  value={saleForm.batch_id}
                  onChange={(e) => setSaleForm((p) => ({ ...p, batch_id: e.target.value }))}
                  options={batchOptionsForSale}
                  placeholder="Do not deduct specific batch"
                  disabled={saleSaving}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberInput
                  name="quantity"
                  label="Quantity"
                  integerOnly
                  min={1}
                  value={saleForm.quantity}
                  onChange={(e) => setSaleForm((p) => ({ ...p, quantity: e.target.value }))}
                  required
                  disabled={saleSaving}
                  error={saleErrors.quantity}
                />
                <DateInput
                  name="record_date"
                  label="Date"
                  value={saleForm.record_date}
                  onChange={(e) => setSaleForm((p) => ({ ...p, record_date: e.target.value }))}
                  required
                  disabled={saleSaving}
                  error={saleErrors.record_date}
                />
              </div>
              <TextInput
                name="notes"
                label={saleForm.record_type === 'adjustment_writeoff' ? 'Write-off reason' : 'Notes (optional)'}
                value={saleForm.notes}
                onChange={(e) => setSaleForm((p) => ({ ...p, notes: e.target.value }))}
                required={saleForm.record_type === 'adjustment_writeoff'}
                maxLength={500}
                disabled={saleSaving}
                error={saleErrors.notes}
              />

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSaleModalOpen(false)}
                  disabled={saleSaving}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saleSaving}
                  className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90 disabled:opacity-50"
                >
                  {saleSaving ? 'Recording...' : 'Record Transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
