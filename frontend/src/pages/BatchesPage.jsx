import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DateInput,
  NumberInput,
  SearchableSelect,
  SelectInput,
  TextInput,
  sanitizeBatchNumberInput,
  validateBatchNumber,
  validateExpiryAfterManufacture,
  validateNumberField,
  validateRequired,
  validateSupplierName,
} from '../components/forms/index.js';
import Icon from '../components/ui/Icon.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Pagination from '../components/ui/Pagination.jsx';
import Panel from '../components/ui/Panel.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { TableSkeleton } from '../components/ui/Skeleton.jsx';
import { getRiskConfig } from '../config/riskLevels.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { usePagination } from '../hooks/usePagination.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const BATCH_STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'depleted', label: 'Depleted' },
  { value: 'expired', label: 'Expired' },
  { value: 'recalled', label: 'Recalled', quarantine: true },
  { value: 'improperly_stored', label: 'Improperly Stored', quarantine: true },
  { value: 'quarantined', label: 'Quarantined', quarantine: true },
];

const INITIAL_FORM = {
  medicine_id: '',
  batch_number: '',
  quantity_received: '',
  quantity_remaining: '',
  manufacture_date: '',
  expiry_date: '',
  supplier_name: '',
  unit_cost: '',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN');
}

function formatCountdown(days) {
  if (days == null) return '—';
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires today';
  return `${days}d remaining`;
}

export default function BatchesPage() {
  const { organization, store, can } = useOrganization();
  const canCreateBatch = can('batch.create');
  const canUpdateBatch = can('batch.update');
  const canQuarantine = can('batch.quarantine');

  const orgId = organization?.id;
  const storeId = store?.id;
  const initialBatches = orgId ? getCachedGet('/batches', orgId, storeId)?.data : null;
  const initialMeds = orgId ? getCachedGet('/medicines', orgId, storeId)?.data : null;

  const [batches, setBatches] = useState(() => initialBatches ?? []);
  const [medicines, setMedicines] = useState(() => initialMeds ?? []);
  const [loading, setLoading] = useState(() => !(initialBatches && initialMeds));
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [formServerError, setFormServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingBatch, setEditingBatch] = useState(null);
  const [editForm, setEditForm] = useState({ quantity_remaining: '', status: 'active' });
  const [editErrors, setEditErrors] = useState({});
  const [editServerError, setEditServerError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadData = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchAll() {
      const cachedBatches = getCachedGet('/batches', orgId, storeId)?.data;
      const cachedMeds = getCachedGet('/medicines', orgId, storeId)?.data;
      if (cachedBatches && cachedMeds) {
        setBatches(cachedBatches);
        setMedicines(cachedMeds);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const reqOpts = { organizationId: orgId, storeId, signal: controller.signal };
        const [batchRes, medRes] = await Promise.all([
          apiRequest('/batches', reqOpts),
          apiRequest('/medicines', reqOpts),
        ]);
        setBatches(batchRes.data ?? []);
        setMedicines(medRes.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchAll();
    return () => controller.abort();
  }, [orgId, storeId, refreshTick]);

  const medicineOptions = useMemo(
    () =>
      medicines.map((m) => ({
        value: m.id,
        label: m.name,
        sublabel: [m.generic_name, m.strength].filter(Boolean).join(' · '),
      })),
    [medicines]
  );

  const visibleBatches = useMemo(() => {
    if (statusFilter === 'all') return batches;
    return batches.filter((b) => b.status === statusFilter);
  }, [batches, statusFilter]);

  const batchPagination = usePagination(visibleBatches, 10);

  const existingBatchMap = useMemo(() => {
    const map = new Map();
    for (const b of batches) {
      const norm = String(b.batch_number || '').trim().toUpperCase();
      if (norm) map.set(norm, b);
    }
    return map;
  }, [batches]);

  const duplicateBatchMatch = useMemo(() => {
    const norm = form.batch_number.trim().toUpperCase();
    if (!norm) return null;
    return existingBatchMap.get(norm) || null;
  }, [existingBatchMap, form.batch_number]);

  function generateUniqueBatchNumber(medId) {
    const med = medicines.find((m) => m.id === medId);
    const prefix = (med?.name || 'MED')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'BAT';
    const now = new Date();
    const mmyyyy = `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
    let seq = 1;
    let candidate = `${prefix}-${mmyyyy}-${seq}`;
    while (existingBatchMap.has(candidate.toUpperCase())) {
      seq += 1;
      candidate = `${prefix}-${mmyyyy}-${seq}`;
    }
    return candidate;
  }

  async function handleCreateBatch(event) {
    event.preventDefault();
    if (submitting) return;

    const receivedMax = Number(form.quantity_received) || undefined;
    const duplicateMsg = duplicateBatchMatch
      ? `Batch number "${duplicateBatchMatch.batch_number}" already exists (${duplicateBatchMatch.medicine_name}). Batch numbers must always be unique.`
      : '';
    const nextErr = {
      medicine_id: validateRequired(form.medicine_id, 'Medicine'),
      batch_number: duplicateMsg || validateBatchNumber(form.batch_number, 'Batch number'),
      supplier_name: validateSupplierName(form.supplier_name, 'Supplier name'),
      quantity_received: validateNumberField(form.quantity_received, 'Quantity received', {
        integer: true,
        min: 1,
      }),
      quantity_remaining: validateNumberField(form.quantity_remaining, 'Quantity remaining', {
        required: false,
        integer: true,
        min: 0,
        max: receivedMax,
      }),
      expiry_date: validateExpiryAfterManufacture(form.manufacture_date, form.expiry_date),
      unit_cost: validateNumberField(form.unit_cost, 'Unit cost', {
        required: false,
        min: 0,
      }),
    };
    setFormErrors(nextErr);
    setFormServerError('');
    if (duplicateBatchMatch || Object.values(nextErr).some(Boolean)) return;

    const payload = {
      medicine_id: form.medicine_id,
      batch_number: form.batch_number.trim(),
      quantity_received: Number(form.quantity_received),
      expiry_date: form.expiry_date,
    };
    if (form.quantity_remaining !== '') payload.quantity_remaining = Number(form.quantity_remaining);
    if (form.manufacture_date) payload.manufacture_date = form.manufacture_date;
    if (form.supplier_name.trim()) payload.supplier_name = form.supplier_name.trim();
    if (form.unit_cost !== '') payload.unit_cost = Number(form.unit_cost);

    setSubmitting(true);
    try {
      const res = await apiRequest('/batches', {
        method: 'POST',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify(payload),
      });
      setShowAddModal(false);
      setForm(INITIAL_FORM);
      setBanner(
        `Batch ${res.data?.batch_number} added. Risk level: ${res.data?.risk_preview?.risk_level || 'evaluated'}.`
      );
      reloadData();
    } catch (err) {
      setFormServerError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function openEditModal(batch) {
    setEditingBatch(batch);
    setEditForm({
      quantity_remaining: String(batch.quantity_remaining ?? 0),
      status: batch.status || 'active',
    });
    setEditErrors({});
    setEditServerError('');
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    if (!editingBatch || editSaving) return;

    const nextErr = {
      quantity_remaining: validateNumberField(
        editForm.quantity_remaining,
        'Remaining quantity',
        { integer: true, min: 0, max: editingBatch.quantity_received }
      ),
    };
    setEditErrors(nextErr);
    setEditServerError('');
    if (Object.values(nextErr).some(Boolean)) return;

    setEditSaving(true);
    try {
      const res = await apiRequest(`/batches/${editingBatch.id}`, {
        method: 'PUT',
        organizationId: organization.id,
        storeId: store?.id,
        body: JSON.stringify({
          quantity_remaining: Number(editForm.quantity_remaining),
          status: editForm.status,
        }),
      });
      setEditingBatch(null);
      setBanner(
        `Batch ${res.data?.batch_number} updated. Risk level: ${res.data?.risk_preview?.risk_level || 'updated'}.`
      );
      reloadData();
    } catch (err) {
      setEditServerError(err.message);
    } finally {
      setEditSaving(false);
    }
  }

  const editStatusOptions = useMemo(
    () =>
      BATCH_STATUS_OPTIONS.filter(
        (opt) => !opt.quarantine || canQuarantine || editingBatch?.status === opt.value
      ),
    [canQuarantine, editingBatch?.status]
  );

  const batchStats = useMemo(() => {
    let activeSafe = 0;
    let expiring30 = 0;
    let isolated = 0;
    for (const b of batches) {
      if (b.status === 'active') {
        activeSafe += 1;
        if (b.days_to_expiry != null && b.days_to_expiry >= 0 && b.days_to_expiry <= 30) {
          expiring30 += 1;
        }
      } else if (
        b.status === 'expired' ||
        b.status === 'quarantined' ||
        b.status === 'recalled' ||
        b.status === 'improperly_stored'
      ) {
        isolated += 1;
      }
    }
    return { total: batches.length, activeSafe, expiring30, isolated };
  }, [batches]);

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="batches"
        title="Batches"
        description="First-Expired-First-Out (FEFO) inventory batches and safety tracking."
        actions={
          canCreateBatch && (
            <button
              type="button"
              onClick={() => {
                setForm(INITIAL_FORM);
                setFormErrors({});
                setFormServerError('');
                setShowAddModal(true);
              }}
              disabled={medicines.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:from-blue-700 hover:to-blue-600 disabled:opacity-50"
            >
              <Icon name="plus" className="h-4 w-4" />
              Receive Batch
            </button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tracked Batches"
          value={batchStats.total}
          loading={loading}
          icon="batches"
          hint="All received inventory lots"
        />
        <StatCard
          label="Active Safe Batches"
          value={batchStats.activeSafe}
          loading={loading}
          icon="check"
          tone="success"
          hint="Available for dispensing"
        />
        <StatCard
          label="Expiring Within 30d"
          value={batchStats.expiring30}
          loading={loading}
          icon="warning"
          tone={batchStats.expiring30 > 0 ? 'warning' : 'success'}
          hint="Prioritize in FEFO order"
        />
        <StatCard
          label="Expired / Safety Hold"
          value={batchStats.isolated}
          loading={loading}
          icon="shield"
          tone={batchStats.isolated > 0 ? 'danger' : 'success'}
          hint="Blocked from dispensing"
        />
      </div>

      <NoticeBanner variant="danger" title="Safety rule">
        Never dispense or sell EXPIRED or QUARANTINE batches. Isolate them immediately.
      </NoticeBanner>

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

      <Panel
        icon="batches"
        title="FEFO Batch Ledger"
        description="Sorted by earliest expiry date for First-Expired-First-Out rotation."
        action={
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              batchPagination.setPage(1);
            }}
            aria-label="Filter batches by status"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">All statuses</option>
            {BATCH_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        }
        bodyClassName="p-0"
      >
        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={6} columns={6} />
          </div>
        ) : error ? (
          <p role="alert" className="p-8 text-center text-sm text-red-600">
            {error}
          </p>
        ) : visibleBatches.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            No batches found for this store.
          </p>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Medicine</th>
                  <th className="px-4 py-3">Batch No.</th>
                  <th className="px-4 py-3">Expiry</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Risk</th>
                  {canUpdateBatch && <th className="px-5 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {batchPagination.paginatedItems.map((batch) => {
                  const config = batch.risk_level ? getRiskConfig(batch.risk_level) : null;
                  const mustIsolate = config?.requiresIsolation;
                  return (
                    <tr
                      key={batch.id}
                      className={mustIsolate ? 'bg-red-50/50' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-5 py-3 font-medium text-slate-900">
                        {batch.medicine_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {batch.batch_number}
                      </td>
                      <td className="px-4 py-3">
                        <p className="tabular-nums text-slate-800">{formatDate(batch.expiry_date)}</p>
                        <p className="text-xs text-slate-500">{formatCountdown(batch.days_to_expiry)}</p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {Number(batch.quantity_remaining ?? 0).toLocaleString('en-IN')}
                        </span>
                        <span className="text-xs text-slate-400">
                          {' '}/ {Number(batch.quantity_received ?? 0).toLocaleString('en-IN')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                          {batch.status.replaceAll('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {batch.risk_level ? (
                          <StatusBadge level={batch.risk_level} />
                        ) : (
                          <span className="text-xs text-slate-400">Pending</span>
                        )}
                      </td>
                      {canUpdateBatch && (
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openEditModal(batch)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Icon name="edit" className="h-3.5 w-3.5" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            totalItems={batchPagination.totalItems}
            page={batchPagination.page}
            pageSize={batchPagination.pageSize}
            onPageChange={batchPagination.setPage}
            onPageSizeChange={batchPagination.setPageSize}
            itemLabel="batches"
          />
          </>
        )}
      </Panel>

      {showAddModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-batch-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setShowAddModal(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="add-batch-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Receive New Batch
              </h2>
              <button
                type="button"
                onClick={() => !submitting && setShowAddModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            {formServerError && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {formServerError}
              </div>
            )}

            <form onSubmit={handleCreateBatch} noValidate className="grid gap-4 sm:grid-cols-2">
              <SearchableSelect
                name="medicine_id"
                label="Medicine"
                value={form.medicine_id}
                onChange={(e) => setForm((p) => ({ ...p, medicine_id: e.target.value }))}
                options={medicineOptions}
                placeholder="Search medicine..."
                required
                disabled={submitting}
                error={formErrors.medicine_id}
                className="sm:col-span-2"
              />
              <div>
                <TextInput
                  name="batch_number"
                  label="Batch number"
                  value={form.batch_number}
                  onChange={(e) => {
                    setFormErrors((p) => ({ ...p, batch_number: '' }));
                    setForm((p) => ({ ...p, batch_number: sanitizeBatchNumberInput(e.target.value) }));
                  }}
                  placeholder="PCM-2026-B"
                  maxLength={80}
                  required
                  disabled={submitting}
                  error={
                    formErrors.batch_number ||
                    (duplicateBatchMatch
                      ? `Batch number "${duplicateBatchMatch.batch_number}" already exists (${duplicateBatchMatch.medicine_name}). Batch numbers must always be unique.`
                      : '')
                  }
                />
                <button
                  type="button"
                  onClick={() => {
                    setFormErrors((p) => ({ ...p, batch_number: '' }));
                    setForm((p) => ({
                      ...p,
                      batch_number: generateUniqueBatchNumber(p.medicine_id),
                    }));
                  }}
                  disabled={submitting}
                  className="mt-1 text-[11px] font-semibold text-brand-teal hover:underline"
                >
                  Auto-generate unique batch no.
                </button>
              </div>
              <TextInput
                name="supplier_name"
                label="Supplier (optional)"
                value={form.supplier_name}
                onChange={(e) => {
                  setFormErrors((p) => ({ ...p, supplier_name: '' }));
                  setForm((p) => ({ ...p, supplier_name: e.target.value }));
                }}
                placeholder="ABC Pharma Distributors"
                maxLength={120}
                disabled={submitting}
                error={formErrors.supplier_name}
              />
              <NumberInput
                name="quantity_received"
                label="Quantity received"
                integerOnly
                min={1}
                value={form.quantity_received}
                onChange={(e) => setForm((p) => ({ ...p, quantity_received: e.target.value }))}
                required
                disabled={submitting}
                error={formErrors.quantity_received}
              />
              <NumberInput
                name="quantity_remaining"
                label="Quantity remaining"
                integerOnly
                min={0}
                max={Number(form.quantity_received) || undefined}
                placeholder="Defaults to received"
                value={form.quantity_remaining}
                onChange={(e) => setForm((p) => ({ ...p, quantity_remaining: e.target.value }))}
                disabled={submitting}
                error={formErrors.quantity_remaining}
              />
              <DateInput
                name="manufacture_date"
                label="Manufacture date"
                value={form.manufacture_date}
                onChange={(e) => setForm((p) => ({ ...p, manufacture_date: e.target.value }))}
                disabled={submitting}
              />
              <DateInput
                name="expiry_date"
                label="Expiry date"
                min={form.manufacture_date || undefined}
                value={form.expiry_date}
                onChange={(e) => setForm((p) => ({ ...p, expiry_date: e.target.value }))}
                required
                disabled={submitting}
                error={formErrors.expiry_date}
              />
              <NumberInput
                name="unit_cost"
                label="Batch unit cost (optional)"
                prefix="₹"
                min={0}
                step="0.01"
                value={form.unit_cost}
                onChange={(e) => setForm((p) => ({ ...p, unit_cost: e.target.value }))}
                disabled={submitting}
                error={formErrors.unit_cost}
              />

              <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  disabled={submitting}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || Boolean(duplicateBatchMatch)}
                  className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? 'Creating...' : 'Create Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {editingBatch && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-batch-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !editSaving) setEditingBatch(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 id="edit-batch-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Update Batch
                </h2>
                <p className="text-xs text-slate-500">
                  {editingBatch.medicine_name} · {editingBatch.batch_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !editSaving && setEditingBatch(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>

            {editServerError && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {editServerError}
              </div>
            )}

            <form onSubmit={handleEditSubmit} noValidate className="space-y-4">
              <NumberInput
                name="quantity_remaining"
                label="Remaining quantity"
                integerOnly
                min={0}
                max={editingBatch.quantity_received}
                value={editForm.quantity_remaining}
                onChange={(e) => setEditForm((p) => ({ ...p, quantity_remaining: e.target.value }))}
                hint={`0 to ${editingBatch.quantity_received} units`}
                required
                disabled={editSaving}
                error={editErrors.quantity_remaining}
              />
              <SelectInput
                name="status"
                label="Batch status"
                value={editForm.status}
                onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                options={editStatusOptions}
                required
                disabled={editSaving}
              />
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBatch(null)}
                  disabled={editSaving}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
                >
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
