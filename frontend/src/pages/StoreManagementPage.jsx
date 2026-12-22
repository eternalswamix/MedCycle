import { useCallback, useEffect, useState } from 'react';
import {
  CityInput,
  PhoneInput,
  SelectInput,
  StateInput,
  TextInput,
  sanitizeLicenseNumberInput,
  sanitizePinCodeInput,
  sanitizeStoreCodeInput,
  validateAddress,
  validateCity,
  validateEmail,
  validateGstin,
  validateLicenseNumber,
  validatePhone,
  validatePinCode,
  validateState,
  validateStoreCode,
  validateStoreName,
} from '../components/forms/index.js';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { SkeletonBlock } from '../components/ui/Skeleton.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest, getCachedGet } from '../services/api.js';

const STORE_TYPES = [
  { value: 'retail_pharmacy', label: 'Retail Pharmacy' },
  { value: 'hospital_pharmacy', label: 'Hospital Pharmacy' },
  { value: 'clinic_dispensary', label: 'Clinic Dispensary' },
  { value: 'warehouse', label: 'Central Warehouse' },
];

const EMPTY_STORE = {
  name: '',
  store_code: '',
  store_type: 'retail_pharmacy',
  phone: '',
  email: '',
  address_line1: '',
  city: '',
  state: '',
  pin_code: '',
  gstin: '',
  license_number: '',
};

export default function StoreManagementPage({ embedded = false }) {
  const {
    organization,
    store: activeStore,
    isMultiStore,
    can,
    refreshWorkspace,
    switchStore,
  } = useOrganization();
  const canManage = can('store.manage');

  const orgId = organization?.id;
  const initialStores = orgId
    ? getCachedGet('/stores?include_inactive=true', orgId, null)?.data
    : null;

  const [stores, setStores] = useState(() => initialStores ?? []);
  const [loading, setLoading] = useState(() => !initialStores);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStore, setEditingStore] = useState(null);
  const [form, setForm] = useState(EMPTY_STORE);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const [refreshTick, setRefreshTick] = useState(0);

  const reloadStores = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!orgId) return undefined;
    const controller = new AbortController();

    async function fetchStores() {
      const cached = getCachedGet('/stores?include_inactive=true', orgId, null)?.data;
      if (cached) {
        setStores(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const res = await apiRequest('/stores?include_inactive=true', {
          organizationId: orgId,
          signal: controller.signal,
        });
        setStores(res.data ?? []);
      } catch (err) {
        if (err?.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchStores();
    return () => controller.abort();
  }, [orgId, refreshTick]);

  function openAddModal() {
    setEditingStore(null);
    setForm(EMPTY_STORE);
    setErrors({});
    setServerError('');
    setModalOpen(true);
  }

  function openEditModal(item) {
    setEditingStore(item);
    setForm({
      name: item.name || '',
      store_code: item.store_code || '',
      store_type: item.store_type || 'retail_pharmacy',
      phone: item.phone || '',
      email: item.email || '',
      address_line1: item.address_line1 || '',
      city: item.city || '',
      state: item.state || '',
      pin_code: item.pin_code || '',
      gstin: item.gstin || '',
      license_number: item.license_number || '',
    });
    setErrors({});
    setServerError('');
    setModalOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    const nextErr = {
      name: validateStoreName(form.name, 'Store name'),
      store_code: validateStoreCode(form.store_code, 'Store code'),
      address_line1: validateAddress(form.address_line1, 'Street address'),
      city: validateCity(form.city, { state: form.state }),
      state: validateState(form.state),
      pin_code: validatePinCode(form.pin_code, { state: form.state }),
      phone: validatePhone(form.phone, { required: false }),
      email: editingStore ? '' : validateEmail(form.email, { required: false }),
      gstin: validateGstin(form.gstin),
      license_number: validateLicenseNumber(form.license_number, 'License number'),
    };
    setErrors(nextErr);
    setServerError('');
    if (Object.values(nextErr).some(Boolean)) return;

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        store_code: form.store_code.trim().toUpperCase() || null,
        store_type: form.store_type,
        phone: form.phone.trim() || null,
        address_line1: form.address_line1.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pin_code: form.pin_code.trim(),
        gstin: form.gstin.trim().toUpperCase() || null,
        license_number: form.license_number.trim().toUpperCase() || null,
      };
      if (!editingStore) {
        payload.email = form.email.trim().toLowerCase() || null;
      }

      if (editingStore) {
        await apiRequest(`/stores/${editingStore.id}`, {
          method: 'PUT',
          organizationId: organization.id,
          body: JSON.stringify(payload),
        });
        setBanner(`Updated store "${payload.name}".`);
      } else {
        await apiRequest('/stores', {
          method: 'POST',
          organizationId: organization.id,
          body: JSON.stringify(payload),
        });
        setBanner(`Added store "${payload.name}".`);
      }
      setModalOpen(false);
      reloadStores();
      await refreshWorkspace();
    } catch (err) {
      setServerError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item) {
    setError('');
    try {
      await apiRequest(`/stores/${item.id}`, {
        method: 'PUT',
        organizationId: organization.id,
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      setBanner(
        item.is_active
          ? `Deactivated "${item.name}".`
          : `Reactivated "${item.name}".`
      );
      reloadStores();
      await refreshWorkspace();
    } catch (err) {
      setError(err.message);
    }
  }

  const visibleStores = isMultiStore ? stores : stores.slice(0, 1);
  const showAddBranchButton =
    canManage && (isMultiStore || (!loading && !error && stores.length === 0));
  const storeActionButton = showAddBranchButton ? (
    <button
      type="button"
      onClick={openAddModal}
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-teal px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:opacity-90"
    >
      <Icon name="plus" className="h-4 w-4" />
      {isMultiStore ? 'Add Branch Store' : 'Add Store'}
    </button>
  ) : null;

  return (
    <>
      {embedded ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {isMultiStore ? 'Store & Branch Management' : 'Single Pharmacy Store'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {isMultiStore
                ? `Manage branches, pharmacies, and warehouses across ${organization?.name}.`
                : `Manage address, contact details, and regulatory numbers for ${activeStore?.name || organization?.name}.`}
            </p>
          </div>
          {storeActionButton}
        </div>
      ) : (
        <PageHeader
          title={isMultiStore ? 'Store & Branch Management' : 'Single Pharmacy Store'}
          description={
            isMultiStore
              ? `Manage branches, pharmacies, and warehouses across ${organization?.name}.`
              : `Manage address, contact details, and regulatory numbers for ${activeStore?.name || organization?.name}.`
          }
          actions={storeActionButton}
        />
      )}

      {banner && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {banner}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-hidden="true">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Panel key={idx}>
              <div className="space-y-3">
                <SkeletonBlock className="h-5 w-44" />
                <SkeletonBlock className="h-3.5 w-64" />
                <SkeletonBlock className="h-3.5 w-52" />
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <div className={`grid gap-4 ${isMultiStore ? 'md:grid-cols-2' : 'max-w-2xl'}`}>
          {visibleStores.map((item) => {
            const isCurrent = activeStore?.id === item.id;
            return (
              <Panel key={item.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900">{item.name}</h3>
                      {isMultiStore && item.is_primary && (
                        <span className="rounded bg-teal-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-teal">
                          Primary
                        </span>
                      )}
                      {!item.is_active && (
                        <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.store_type.replaceAll('_', ' ')} {item.store_code ? `· ${item.store_code}` : ''}
                    </p>
                  </div>
                  {isMultiStore && item.is_active && !isCurrent && (
                    <button
                      type="button"
                      onClick={() => switchStore(item.id)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Switch to store
                    </button>
                  )}
                  {isCurrent && (
                    <span className="rounded-full bg-brand-navy/10 px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
                      Active
                    </span>
                  )}
                </div>

                <div className="mt-4 space-y-1 text-xs text-slate-600">
                  <p>{[item.address_line1, item.city, item.state, item.pin_code].filter(Boolean).join(', ') || 'No address recorded'}</p>
                  {item.email && <p>Email: {item.email}</p>}
                  {item.phone && <p>Phone: {item.phone}</p>}
                  {item.license_number && <p>License: {item.license_number}</p>}
                </div>

                {canManage && (
                  <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit Details
                    </button>
                    {isMultiStore && (
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {item.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </div>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingStore ? 'Edit Store' : 'Add Store'}
              </h2>
              <button type="button" onClick={() => !saving && setModalOpen(false)} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            {serverError && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {serverError}
              </div>
            )}
            <form onSubmit={handleSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
              <TextInput name="name" label="Store / branch name" value={form.name} onChange={(e) => { setForm((p) => ({ ...p, name: e.target.value })); setErrors((p) => ({ ...p, name: '' })); }} maxLength={50} required disabled={saving} error={errors.name} />
              <SelectInput name="store_type" label="Store type" value={form.store_type} onChange={(e) => setForm((p) => ({ ...p, store_type: e.target.value }))} options={STORE_TYPES} disabled={saving} />
              <TextInput name="store_code" label="Store code (optional)" value={form.store_code} onChange={(e) => { setForm((p) => ({ ...p, store_code: sanitizeStoreCodeInput(e.target.value) })); setErrors((p) => ({ ...p, store_code: '' })); }} placeholder="BLR-02" maxLength={40} disabled={saving} error={errors.store_code} />
              <PhoneInput name="phone" label="Phone" value={form.phone} onChange={(nextPhone) => { setForm((p) => ({ ...p, phone: nextPhone })); setErrors((p) => ({ ...p, phone: '' })); }} disabled={saving} error={errors.phone} />
              <TextInput name="email" type="email" label="Unique store / shop email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} placeholder="branch@pharmacy.com" maxLength={150} readOnly={Boolean(editingStore)} disabled={saving || Boolean(editingStore)} hint={editingStore ? 'Email cannot be changed after creation.' : ''} error={errors.email} className="sm:col-span-2" />
              <TextInput name="address_line1" label="Street address" value={form.address_line1} onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))} maxLength={70} required disabled={saving} error={errors.address_line1} className="sm:col-span-2" />
              <CityInput
                name="city"
                label="City"
                value={form.city}
                onChange={(e) => {
                  setForm((p) => ({ ...p, city: e.target.value }));
                  setErrors((p) => ({ ...p, city: '' }));
                }}
                onCitySelect={(match) => {
                  setForm((p) => ({ ...p, city: match.city, state: match.state }));
                  setErrors((p) => ({ ...p, city: '', state: '' }));
                }}
                required
                disabled={saving}
                error={errors.city}
              />
              <StateInput
                name="state"
                label="State"
                value={form.state}
                onChange={(e) => {
                  setForm((p) => ({ ...p, state: e.target.value }));
                  setErrors((p) => ({ ...p, state: '' }));
                }}
                onStateSelect={(selectedState) => {
                  setForm((p) => ({ ...p, state: selectedState }));
                  setErrors((p) => ({ ...p, state: '' }));
                }}
                required
                disabled={saving}
                error={errors.state}
              />
              <TextInput
                name="pin_code"
                label="PIN code"
                value={form.pin_code}
                onChange={(e) => {
                  const cleanPin = sanitizePinCodeInput(e.target.value);
                  setForm((p) => ({ ...p, pin_code: cleanPin }));
                  setErrors((p) => ({ ...p, pin_code: '' }));
                }}
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit PIN"
                required
                disabled={saving}
                error={errors.pin_code}
              />
              <TextInput name="gstin" label="GSTIN (optional)" value={form.gstin} onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value }))} maxLength={15} disabled={saving} error={errors.gstin} />
              <TextInput name="license_number" label="License number (optional)" value={form.license_number} onChange={(e) => { setForm((p) => ({ ...p, license_number: sanitizeLicenseNumberInput(e.target.value) })); setErrors((p) => ({ ...p, license_number: '' })); }} placeholder="DL-KA-2026-104" maxLength={80} disabled={saving} error={errors.license_number} className="sm:col-span-2" />
              <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
                <button type="button" onClick={() => setModalOpen(false)} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {saving ? 'Saving...' : editingStore ? 'Save Changes' : 'Create Store'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
