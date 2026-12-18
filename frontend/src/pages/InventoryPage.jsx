
import { useEffect, useCallback, useMemo, useState } from 'react';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import Icon from '../components/ui/Icon.jsx';
import { apiRequest } from '../services/api.js';
import { useOrganization } from '../hooks/useOrganization.js';

const initialForm = {
  name: '',
  generic_name: '',
  dosage_form: 'tablet',
  strength: '',
  category: '',
  unit_type: 'tablet',
  storage_condition: 'room_temp',
  unit_cost: '0',
  reorder_lead_time_days: '7',
};

export default function InventoryPage() {
  const { organization } = useOrganization();

  const [medicines, setMedicines] = useState([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  const loadMedicines = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const result = await apiRequest('/medicines', organization.id);
      setMedicines(result.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [organization.id]);

  useEffect(() => {
    let cancelled = false;

    async function fetchMedicines() {
      try {
        const result = await apiRequest('/medicines', organization.id);
        if (!cancelled) {
          setMedicines(result.data || []);
          setError('');
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchMedicines();

    return () => {
      cancelled = true;
    };
  }, [organization.id]);

  const categories = useMemo(
    () => [...new Set(medicines.map((m) => m.category).filter(Boolean))].sort(),
    [medicines]
  );

  const visibleMedicines = medicines.filter((medicine) => {
    const search = query.trim().toLowerCase();
    const matchesCategory = category === 'all' || medicine.category === category;
    const matchesQuery =
      medicine.name.toLowerCase().includes(search) ||
      (medicine.generic_name || '').toLowerCase().includes(search);

    return matchesCategory && matchesQuery;
  });

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    setSuccess('');

    try {
      await apiRequest('/medicines', organization.id, {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          unit_cost: Number(form.unit_cost),
          reorder_lead_time_days: Number(form.reorder_lead_time_days),
        }),
      });

      setForm(initialForm);
      setShowForm(false);
      setSuccess('Medicine added successfully.');
      await loadMedicines();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    'w-full rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm text-brand-navy';

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Search, filter and manage the medicine catalog."
        actions={
          <button
            type="button"
            onClick={() => {
              setShowForm((current) => !current);
              setFormError('');
              setSuccess('');
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-teal px-4 py-2 text-sm font-semibold text-white shadow-sm"
          >
            <Icon name="plus" className="h-4 w-4" />
            {showForm ? 'Close Form' : 'Add Medicine'}
          </button>
        }
      />

      {showForm && (
        <Panel title="Add new medicine" description="Enter the medicine details.">
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Medicine name *
              <input className={`${inputClass} mt-1`} name="name" value={form.name} onChange={updateField} required />
            </label>

            <label className="text-sm font-medium">
              Generic name *
              <input className={`${inputClass} mt-1`} name="generic_name" value={form.generic_name} onChange={updateField} required />
            </label>

            <label className="text-sm font-medium">
              Dosage form *
              <select className={`${inputClass} mt-1`} name="dosage_form" value={form.dosage_form} onChange={updateField} required>
                {['tablet', 'capsule', 'syrup', 'injection', 'cream', 'drops', 'other'].map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className="text-sm font-medium">
              Strength *
              <input className={`${inputClass} mt-1`} name="strength" value={form.strength} onChange={updateField} placeholder="e.g. 500mg" required />
            </label>

            <label className="text-sm font-medium">
              Category
              <input className={`${inputClass} mt-1`} name="category" value={form.category} onChange={updateField} placeholder="e.g. Analgesic" />
            </label>

            <label className="text-sm font-medium">
              Unit type
              <select className={`${inputClass} mt-1`} name="unit_type" value={form.unit_type} onChange={updateField}>
                {['tablet', 'capsule', 'bottle', 'vial', 'strip', 'piece', 'pack'].map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className="text-sm font-medium">
              Storage condition
              <select className={`${inputClass} mt-1`} name="storage_condition" value={form.storage_condition} onChange={updateField}>
                <option value="room_temp">Room temperature</option>
                <option value="refrigerated">Refrigerated</option>
                <option value="frozen">Frozen</option>
              </select>
            </label>

            <label className="text-sm font-medium">
              Unit cost (₹)
              <input className={`${inputClass} mt-1`} type="number" min="0" step="0.01" name="unit_cost" value={form.unit_cost} onChange={updateField} required />
            </label>

            <label className="text-sm font-medium">
              Reorder lead time (days)
              <input className={`${inputClass} mt-1`} type="number" min="1" step="1" name="reorder_lead_time_days" value={form.reorder_lead_time_days} onChange={updateField} required />
            </label>

            {formError && (
              <p className="text-sm text-red-700 sm:col-span-2">{formError}</p>
            )}

            <div className="flex gap-3 sm:col-span-2">
              <button type="submit" disabled={saving} className="rounded-lg bg-brand-teal px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">
                {saving ? 'Saving...' : 'Save Medicine'}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-brand-navy/20 px-5 py-2 text-sm">
                Cancel
              </button>
            </div>
          </form>
        </Panel>
      )}

      {success && (
        <p className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{success}</p>
      )}

      <Panel
        title="Medicine catalog"
        description="Live medicine records from MediCycle."
        bodyClassName="p-0"
      >
        <div className="flex flex-col gap-3 border-b border-brand-navy/10 p-5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-grey/60">
              <Icon name="search" className="h-4 w-4" />
            </span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search medicines..."
              aria-label="Search medicines"
              className="w-full rounded-lg border border-brand-navy/20 bg-white py-2 pl-9 pr-3 text-sm text-brand-navy"
            />
          </div>

          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-brand-navy/20 bg-white px-3 py-2 text-sm text-brand-navy"
          >
            <option value="all">All categories</option>
            {categories.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-brand-grey">Loading medicines...</p>
        ) : error ? (
          <p className="p-8 text-center text-sm text-red-700">Failed to load medicines: {error}</p>
        ) : (
          <>
            <p className="px-5 pt-3 text-xs text-brand-grey/80">
              Showing {visibleMedicines.length} of {medicines.length} medicines
            </p>

            <div className="overflow-x-auto p-5 pt-3">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-brand-light text-xs uppercase tracking-wide text-brand-navy">
                  <tr>
                    <th className="rounded-l-lg px-4 py-3">Medicine</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3 text-right">Lead time</th>
                    <th className="px-4 py-3 text-right">In stock</th>
                    <th className="rounded-r-lg px-4 py-3 text-right">Earliest expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMedicines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-brand-grey">No medicines found.</td>
                    </tr>
                  ) : visibleMedicines.map((medicine) => (
                    <tr key={medicine.id} className="border-t border-brand-navy/10">
                      <td className="px-4 py-3 font-medium text-brand-navy">
                        {medicine.name}
                        <span className="block text-xs text-brand-grey">
                          {medicine.generic_name || medicine.strength || ''}
                        </span>
                      </td>
                      <td className="px-4 py-3">{medicine.category || 'Uncategorized'}</td>
                      <td className="px-4 py-3">{medicine.unit_type}</td>
                      <td className="px-4 py-3 text-right">{medicine.reorder_lead_time_days} days</td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {(medicine.total_active_stock || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-right">{medicine.earliest_expiry || 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>
    </>
  );
}
