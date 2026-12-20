
import { useEffect, useState } from 'react';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { RISK_LEVELS, getRiskConfig } from '../config/riskLevels.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest } from '../services/api.js';

const BATCH_STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'depleted', label: 'Depleted' },
  { value: 'expired', label: 'Expired' },
  { value: 'recalled', label: 'Recalled' },
  { value: 'improperly_stored', label: 'Improperly Stored' },
  { value: 'quarantined', label: 'Quarantined' },
];

const VALID_BATCH_STATUSES = new Set(BATCH_STATUS_OPTIONS.map((option) => option.value));

const BATCH_STATUS_LABELS = Object.fromEntries(
  BATCH_STATUS_OPTIONS.map((option) => [option.value, option.label])
);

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
  if (!value) return 'N/A';
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN');
}

function formatCountdown(days) {
  if (days == null) return 'N/A';
  if (days < 0) return `Expired ${Math.abs(days)} days ago`;
  if (days === 0) return 'Expires today';
  return `${days} days left`;
}

function formatBatchStatus(status) {
  if (!status) return 'Active';
  return BATCH_STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
}

export default function BatchesPage() {
  const { organization } = useOrganization();

  const [batches, setBatches] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [medicinesLoading, setMedicinesLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState(INITIAL_FORM);
  const [editingBatch, setEditingBatch] = useState(null);
  const [editForm, setEditForm] = useState({ quantity_remaining: '', status: 'active' });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [updateNotice, setUpdateNotice] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadBatches() {
      setLoading(true);
      setError('');

      try {
        const result = await apiRequest('/batches', organization.id);
        if (active) setBatches(result.data ?? []);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadBatches();

    return () => {
      active = false;
    };
  }, [organization.id]);

  useEffect(() => {
    let active = true;

    async function loadMedicines() {
      setMedicinesLoading(true);

      try {
        const result = await apiRequest('/medicines', organization.id);
        if (active) setMedicines(result.data ?? []);
      } catch (err) {
        if (active) setFormError(`Could not load medicines: ${err.message}`);
      } finally {
        if (active) setMedicinesLoading(false);
      }
    }

    loadMedicines();

    return () => {
      active = false;
    };
  }, [organization.id]);

  const activeEditingBatch =
    editingBatch && editingBatch._orgId === organization.id ? editingBatch : null;
  const activeUpdateNotice =
    updateNotice && updateNotice.orgId === organization.id ? updateNotice : null;

  useEffect(() => {
    if (!activeEditingBatch) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !editSaving) {
        setEditingBatch(null);
        setEditError('');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeEditingBatch, editSaving]);

  function openEditModal(batch) {
    if (batch.organization_id && batch.organization_id !== organization.id) {
      setUpdateNotice({
        orgId: organization.id,
        type: 'error',
        message: 'You cannot edit a batch belonging to another organization.',
      });
      return;
    }

    setUpdateNotice(null);
    setEditError('');
    setEditingBatch({ ...batch, _orgId: organization.id });
    setEditForm({
      quantity_remaining: String(batch.quantity_remaining ?? 0),
      status: VALID_BATCH_STATUSES.has(batch.status) ? batch.status : 'active',
    });
  }

  function closeEditModal() {
    if (editSaving) return;
    setEditingBatch(null);
    setEditError('');
  }

  function handleEditChange(event) {
    const { name, value } = event.target;
    setEditForm((previous) => ({
      ...previous,
      [name]: value,
    }));
    setEditError('');
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    if (!activeEditingBatch) return;

    setEditError('');
    setUpdateNotice(null);

    if (
      activeEditingBatch._orgId !== organization.id ||
      (activeEditingBatch.organization_id &&
        activeEditingBatch.organization_id !== organization.id)
    ) {
      setEditError('This batch does not belong to the active organization.');
      return;
    }

    const rawQuantity = String(editForm.quantity_remaining).trim();
    if (rawQuantity === '') {
      setEditError('Remaining quantity is required.');
      return;
    }

    const parsedQuantity = Number(rawQuantity);
    if (!Number.isInteger(parsedQuantity) || parsedQuantity < 0) {
      setEditError('Remaining quantity must be a whole number of 0 or greater.');
      return;
    }

    if (
      activeEditingBatch.quantity_received != null &&
      parsedQuantity > activeEditingBatch.quantity_received
    ) {
      setEditError(
        `Remaining quantity cannot exceed received quantity (${activeEditingBatch.quantity_received}).`
      );
      return;
    }

    if (!VALID_BATCH_STATUSES.has(editForm.status)) {
      setEditError('Please select a valid batch status.');
      return;
    }

    setEditSaving(true);

    try {
      await apiRequest(`/batches/${activeEditingBatch.id}`, organization.id, {
        method: 'PUT',
        body: JSON.stringify({
          quantity_remaining: parsedQuantity,
          status: editForm.status,
        }),
      });

      const batchNumber = activeEditingBatch.batch_number;
      const batchId = activeEditingBatch.id;

      try {
        const refreshed = await apiRequest('/batches', organization.id);
        const refreshedBatches = refreshed.data ?? [];
        setBatches(refreshedBatches);
        setError('');

        const updatedBatch = refreshedBatches.find((item) => item.id === batchId);
        const updatedRiskText = updatedBatch?.risk_level
          ? ` Updated risk level: ${updatedBatch.risk_level}.`
          : '';

        setEditingBatch(null);
        setUpdateNotice({
          orgId: organization.id,
          type: 'success',
          message: `Batch ${batchNumber} updated successfully.${updatedRiskText}`,
        });
      } catch (refreshError) {
        setEditingBatch(null);
        setUpdateNotice({
          orgId: organization.id,
          type: 'error',
          message: `Batch ${batchNumber} was updated, but refreshing the batch list failed: ${refreshError.message}`,
        });
      }
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditSaving(false);
    }
  }

  function handleChange(event) {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));

    setFormError('');
    setSuccess('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setSuccess('');

    if (!form.medicine_id) {
      setFormError('Please select a medicine.');
      return;
    }

    const payload = {
      medicine_id: form.medicine_id,
      batch_number: form.batch_number.trim(),
      quantity_received: Number(form.quantity_received),
      expiry_date: form.expiry_date,
    };

    if (form.quantity_remaining !== '') {
      payload.quantity_remaining = Number(form.quantity_remaining);
    }

    if (form.manufacture_date) {
      payload.manufacture_date = form.manufacture_date;
    }

    if (form.supplier_name.trim()) {
      payload.supplier_name = form.supplier_name.trim();
    }

    if (form.unit_cost !== '') {
      payload.unit_cost = Number(form.unit_cost);
    }

    if (
      !Number.isInteger(payload.quantity_received) ||
      payload.quantity_received <= 0
    ) {
      setFormError('Received quantity must be a positive whole number.');
      return;
    }

    if (
      payload.quantity_remaining !== undefined &&
      (!Number.isInteger(payload.quantity_remaining) ||
        payload.quantity_remaining < 0 ||
        payload.quantity_remaining > payload.quantity_received)
    ) {
      setFormError('Remaining quantity must be between 0 and received quantity.');
      return;
    }

    if (
      payload.unit_cost !== undefined &&
      (!Number.isFinite(payload.unit_cost) || payload.unit_cost < 0)
    ) {
      setFormError('Unit cost must be a valid non-negative number.');
      return;
    }

    setSubmitting(true);

    try {
      await apiRequest('/batches', organization.id, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setSuccess('Batch created successfully. Risk assessment completed.');
      setForm(INITIAL_FORM);

      try {
        const result = await apiRequest('/batches', organization.id);
        setBatches(result.data ?? []);
      } catch (refreshError) {
        setError(`Batch created, but list refresh failed: ${refreshError.message}`);
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Batches & Risk Alerts"
        description="Manage medicine batches and monitor expiry risk using FEFO."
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
        title="Add New Batch"
        description="Register incoming stock. MediCycle will automatically evaluate its expiry risk."
        className="mb-6"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="block text-sm font-medium text-brand-navy">
              Medicine *
              <select
                name="medicine_id"
                value={form.medicine_id}
                onChange={handleChange}
                required
                disabled={medicinesLoading}
                className="mt-1 w-full rounded-lg border border-brand-navy/20 bg-white px-3 py-2.5"
              >
                <option value="">
                  {medicinesLoading ? 'Loading medicines...' : 'Select medicine'}
                </option>
                {medicines.map((medicine) => (
                  <option key={medicine.id} value={medicine.id}>
                    {medicine.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Batch Number *
              <input
                name="batch_number"
                value={form.batch_number}
                onChange={handleChange}
                required
                placeholder="e.g. PCM-2026-B"
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Quantity Received *
              <input
                type="number"
                name="quantity_received"
                value={form.quantity_received}
                onChange={handleChange}
                min="1"
                step="1"
                required
                placeholder="e.g. 500"
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Quantity Remaining
              <input
                type="number"
                name="quantity_remaining"
                value={form.quantity_remaining}
                onChange={handleChange}
                min="0"
                step="1"
                placeholder="Defaults to received quantity"
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Manufacture Date
              <input
                type="date"
                name="manufacture_date"
                value={form.manufacture_date}
                onChange={handleChange}
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Expiry Date *
              <input
                type="date"
                name="expiry_date"
                value={form.expiry_date}
                onChange={handleChange}
                required
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Supplier Name
              <input
                name="supplier_name"
                value={form.supplier_name}
                onChange={handleChange}
                placeholder="e.g. ABC Distributors"
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>

            <label className="block text-sm font-medium text-brand-navy">
              Unit Cost (₹)
              <input
                type="number"
                name="unit_cost"
                value={form.unit_cost}
                onChange={handleChange}
                min="0"
                step="0.01"
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2.5"
              />
            </label>
          </div>

          {formError && (
            <p className="text-sm text-red-700" role="alert">{formError}</p>
          )}

          {success && (
            <p className="text-sm font-medium text-green-700" role="status">{success}</p>
          )}

          <button
            type="submit"
            disabled={submitting || medicinesLoading || medicines.length === 0}
            className="rounded-lg bg-brand-navy px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Creating batch...' : 'Create Batch'}
          </button>

          {medicines.length === 0 && !medicinesLoading && (
            <p className="text-xs text-brand-grey">
              Add a medicine in Inventory before creating a batch.
            </p>
          )}
        </form>
      </Panel>

      <Panel
        title="FEFO batch table"
        description="Live inventory data from MediCycle backend."
        bodyClassName="p-0"
        action={
          <div className="flex flex-wrap gap-2" aria-label="Risk level legend">
            {RISK_LEVELS.map((level) => (
              <StatusBadge key={level} level={level} />
            ))}
          </div>
        }
      >
        {activeUpdateNotice && (
          <div
            role={activeUpdateNotice.type === 'error' ? 'alert' : 'status'}
            className={`border-b border-brand-navy/10 px-5 py-3 text-sm font-medium ${
              activeUpdateNotice.type === 'error'
                ? 'bg-red-50 text-red-700'
                : 'bg-emerald-50 text-emerald-800'
            }`}
          >
            {activeUpdateNotice.message}
          </div>
        )}

        {loading ? (
          <p className="p-6 text-sm text-brand-grey">Loading batches...</p>
        ) : error ? (
          <p className="p-6 text-sm text-red-700" role="alert">{error}</p>
        ) : batches.length === 0 ? (
          <p className="p-6 text-sm text-brand-grey">No batches found for this organization.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-brand-light text-xs uppercase tracking-wide text-brand-navy">
                <tr>
                  <th className="px-5 py-3 font-semibold">Medicine</th>
                  <th className="px-5 py-3 font-semibold">Batch no.</th>
                  <th className="px-5 py-3 font-semibold">Expiry date</th>
                  <th className="px-5 py-3 font-semibold">Time left</th>
                  <th className="px-5 py-3 text-right font-semibold">Quantity</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Risk</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => {
                  const level = batch.risk_level;
                  const config = level ? getRiskConfig(level) : null;
                  const mustIsolate = config?.requiresIsolation;

                  return (
                    <tr
                      key={batch.id}
                      className={`border-t border-brand-navy/10 align-top ${mustIsolate ? 'bg-red-50/60' : ''
                        }`}
                    >
                      <td className="px-5 py-3">
                        <p className="font-medium text-brand-navy">{batch.medicine_name}</p>
                        {mustIsolate && (
                          <p className="mt-1 max-w-sm text-xs font-medium text-red-800">
                            {config.message}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs">{batch.batch_number}</td>
                      <td className="px-5 py-3">{formatDate(batch.expiry_date)}</td>
                      <td className="px-5 py-3">{formatCountdown(batch.days_to_expiry)}</td>
                      <td className="px-5 py-3 text-right">
                        {Number(batch.quantity_remaining ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand-navy">
                          {formatBatchStatus(batch.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        {level ? (
                          <StatusBadge level={level} />
                        ) : (
                          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600">
                            NOT ANALYZED
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditModal(batch)}
                          aria-label={`Edit batch ${batch.batch_number}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-navy/20 bg-white px-3 py-1.5 text-xs font-semibold text-brand-navy transition hover:bg-brand-light"
                        >
                          <Icon name="edit" className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {activeEditingBatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-navy/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-batch-title"
          onClick={closeEditModal}
        >
          <div
            className="w-full max-w-md rounded-xl border border-brand-navy/10 bg-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-brand-navy/10 px-5 py-4">
              <div className="min-w-0">
                <h2 id="edit-batch-title" className="text-base font-semibold text-brand-navy">
                  Edit Batch
                </h2>
                <p className="mt-0.5 truncate text-sm text-brand-grey/80">
                  {activeEditingBatch.medicine_name} ·{' '}
                  <span className="font-mono text-xs">{activeEditingBatch.batch_number}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                disabled={editSaving}
                aria-label="Close edit dialog"
                className="rounded-lg p-1.5 text-brand-grey transition hover:bg-brand-light disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-light px-3.5 py-2.5 text-xs text-brand-navy">
                <span>Expiry: {formatDate(activeEditingBatch.expiry_date)}</span>
                {activeEditingBatch.risk_level ? (
                  <StatusBadge level={activeEditingBatch.risk_level} />
                ) : (
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 font-medium text-gray-600">
                    NOT ANALYZED
                  </span>
                )}
              </div>

              <label className="block text-sm font-medium text-brand-navy">
                Remaining Quantity *
                <input
                  type="number"
                  name="quantity_remaining"
                  value={editForm.quantity_remaining}
                  onChange={handleEditChange}
                  min="0"
                  max={activeEditingBatch.quantity_received ?? undefined}
                  step="1"
                  required
                  disabled={editSaving}
                  className="mt-1 w-full rounded-lg border border-brand-navy/20 bg-white px-3 py-2.5 text-sm text-brand-navy disabled:bg-gray-50"
                />
                <span className="mt-1 block text-xs font-normal text-brand-grey/80">
                  {activeEditingBatch.quantity_received != null
                    ? `Must be a whole number between 0 and ${activeEditingBatch.quantity_received}.`
                    : 'Must be a whole number (0 or greater, up to received quantity).'}
                </span>
              </label>

              <label className="block text-sm font-medium text-brand-navy">
                Batch Status *
                <select
                  name="status"
                  value={editForm.status}
                  onChange={handleEditChange}
                  required
                  disabled={editSaving}
                  className="mt-1 w-full rounded-lg border border-brand-navy/20 bg-white px-3 py-2.5 text-sm text-brand-navy disabled:bg-gray-50"
                >
                  {BATCH_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              {editError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                  {editError}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeEditModal}
                  disabled={editSaving}
                  className="rounded-lg border border-brand-navy/20 px-4 py-2 text-sm font-medium text-brand-navy transition hover:bg-brand-light disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-lg bg-brand-navy px-5 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
