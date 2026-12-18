
import { useEffect, useState } from 'react';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import NoticeBanner from '../components/ui/NoticeBanner.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { RISK_LEVELS, getRiskConfig } from '../config/riskLevels.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest } from '../services/api.js';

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
        {loading ? (
          <p className="p-6 text-sm text-brand-grey">Loading batches...</p>
        ) : error ? (
          <p className="p-6 text-sm text-red-700" role="alert">{error}</p>
        ) : batches.length === 0 ? (
          <p className="p-6 text-sm text-brand-grey">No batches found for this organization.</p>
        ) : (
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
                        {level ? (
                          <StatusBadge level={level} />
                        ) : (
                          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600">
                            NOT ANALYZED
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
