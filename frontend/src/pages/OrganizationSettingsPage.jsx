import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  CityInput,
  PhoneInput,
  SelectInput,
  StateInput,
  TextInput,
  sanitizeLicenseNumberInput,
  sanitizePinCodeInput,
  validateAddress,
  validateCity,
  validateEmail,
  validateGstin,
  validateLicenseNumber,
  validateOrganizationName,
  validatePhone,
  validatePinCode,
  validateState,
  validateStoreName,
} from '../components/forms/index.js';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest } from '../services/api.js';

const ORG_TYPES = [
  { value: 'pharmacy', label: 'Retail Pharmacy' },
  { value: 'pharmacy_chain', label: 'Pharmacy Chain' },
  { value: 'hospital', label: 'Hospital' },
  { value: 'clinic', label: 'Clinic' },
];

const REGISTRATION_MODES = [
  { value: 'single_pharmacy', label: 'Single Pharmacy (1 Shop)' },
  { value: 'multi_store', label: 'Multi-Store Organization (Multiple Branches)' },
];

function OrganizationEditForm({ organization, canManage, onSaved, onError }) {
  const [form, setForm] = useState({
    name: organization.name || '',
    org_type: organization.org_type || 'pharmacy',
    registration_mode: organization.registration_mode || 'single_pharmacy',
    phone: organization.phone || '',
    email: organization.email || '',
    address_line1: organization.address_line1 || '',
    city: organization.city || '',
    state: organization.state || '',
    pin_code: organization.pin_code || '',
    gstin: organization.gstin || '',
    license_number: organization.license_number || '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  async function handleSaveOrg(event) {
    event.preventDefault();
    if (!canManage || saving) return;

    const nextErr = {
      name: validateOrganizationName(form.name, 'Organization name'),
      phone: validatePhone(form.phone, { required: false }),
      address_line1: validateAddress(form.address_line1, 'Street address', { required: false }),
      city: validateCity(form.city, { required: false, state: form.state }),
      state: validateState(form.state, { required: false }),
      pin_code: validatePinCode(form.pin_code, { required: false, state: form.state }),
      gstin: validateGstin(form.gstin),
      license_number: validateLicenseNumber(form.license_number, 'License number'),
    };
    setErrors(nextErr);
    if (Object.values(nextErr).some(Boolean)) return;

    setSaving(true);
    try {
      await apiRequest(`/organizations/${organization.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: form.name.trim(),
          org_type: form.org_type,
          registration_mode: form.registration_mode,
          phone: form.phone.trim() || null,
          address_line1: form.address_line1.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          pin_code: form.pin_code.trim() || null,
          gstin: form.gstin.trim().toUpperCase() || null,
          license_number: form.license_number.trim().toUpperCase() || null,
        }),
      });
      await onSaved();
    } catch (err) {
      onError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSaveOrg} noValidate className="grid gap-4 sm:grid-cols-2">
      <TextInput
        name="name"
        label="Organization name"
        value={form.name}
        onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
        required
        disabled={!canManage || saving}
        error={errors.name}
      />
      <SelectInput
        name="org_type"
        label="Organization type"
        value={form.org_type}
        onChange={(e) => setForm((p) => ({ ...p, org_type: e.target.value }))}
        options={ORG_TYPES}
        disabled={!canManage || saving}
      />
      <SelectInput
        name="registration_mode"
        label="Workspace mode"
        value={form.registration_mode}
        onChange={(e) => setForm((p) => ({ ...p, registration_mode: e.target.value }))}
        options={REGISTRATION_MODES}
        disabled={!canManage || saving}
      />
      <PhoneInput
        name="phone"
        label="Contact phone"
        value={form.phone}
        onChange={(nextPhone) => {
          setForm((p) => ({ ...p, phone: nextPhone }));
          setErrors((p) => ({ ...p, phone: '' }));
        }}
        disabled={!canManage || saving}
        error={errors.phone}
      />
      <TextInput
        name="email"
        type="email"
        label={
          form.registration_mode === 'single_pharmacy'
            ? 'Unique single-shop email'
            : 'Unique organization email'
        }
        value={form.email}
        readOnly
        disabled
        hint="Email cannot be changed after creation."
        error={errors.email}
      />
      <TextInput
        name="address_line1"
        label="Street address"
        value={form.address_line1}
        onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))}
        maxLength={70}
        disabled={!canManage || saving}
        error={errors.address_line1}
        className="sm:col-span-2"
      />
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
        disabled={!canManage || saving}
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
        disabled={!canManage || saving}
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
        disabled={!canManage || saving}
        error={errors.pin_code}
      />
      <TextInput
        name="gstin"
        label="GSTIN"
        value={form.gstin}
        onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value }))}
        maxLength={15}
        disabled={!canManage || saving}
        error={errors.gstin}
      />
      <TextInput
        name="license_number"
        label="License number"
        value={form.license_number}
        onChange={(e) => {
          setForm((p) => ({ ...p, license_number: sanitizeLicenseNumberInput(e.target.value) }));
          setErrors((p) => ({ ...p, license_number: '' }));
        }}
        maxLength={80}
        disabled={!canManage || saving}
        error={errors.license_number}
      />

      {canManage && (
        <div className="flex justify-end pt-2 sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-brand-navy px-5 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Organization'}
          </button>
        </div>
      )}
    </form>
  );
}

export default function OrganizationSettingsPage({ embedded = false }) {
  const { organization, isMultiStore, can, refreshWorkspace, switchOrganization } = useOrganization();
  const canManage = can('org.manage');
  const canCreateOrg = can('org.create');

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [showNewOrgModal, setShowNewOrgModal] = useState(false);
  const [newOrg, setNewOrg] = useState({
    name: '',
    org_type: 'pharmacy_chain',
    registration_mode: 'multi_store',
    phone: '',
    email: '',
    store_name: '',
    store_email: '',
    address_line1: '',
    city: '',
    state: '',
    pin_code: '',
    gstin: '',
  });
  const [newOrgErrors, setNewOrgErrors] = useState({});
  const [newOrgServerErr, setNewOrgServerErr] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);

  async function handleCreateOrg(event) {
    event.preventDefault();
    if (creatingOrg) return;

    const nextErr = {
      name: validateOrganizationName(newOrg.name, 'Organization name'),
      store_name: validateStoreName(
        newOrg.store_name,
        newOrg.registration_mode === 'single_pharmacy' ? 'Shop name' : 'First branch name'
      ),
      address_line1: validateAddress(newOrg.address_line1, 'Street address'),
      city: validateCity(newOrg.city, { state: newOrg.state }),
      state: validateState(newOrg.state),
      pin_code: validatePinCode(newOrg.pin_code, { state: newOrg.state }),
      phone: validatePhone(newOrg.phone, { required: false }),
      email: validateEmail(newOrg.email, { required: true }),
      store_email: validateEmail(newOrg.store_email, { required: false }),
      gstin: validateGstin(newOrg.gstin),
    };
    setNewOrgErrors(nextErr);
    setNewOrgServerErr('');
    if (Object.values(nextErr).some(Boolean)) return;

    setCreatingOrg(true);
    try {
      const normalizedOrgEmail = newOrg.email.trim().toLowerCase();
      const normalizedStoreEmail = newOrg.store_email.trim().toLowerCase() || null;
      const res = await apiRequest('/organizations', {
        method: 'POST',
        body: JSON.stringify({
          ...newOrg,
          name: newOrg.name.trim(),
          email: normalizedOrgEmail,
          store_name: newOrg.store_name.trim(),
          store_email:
            newOrg.registration_mode === 'single_pharmacy'
              ? (normalizedStoreEmail || normalizedOrgEmail)
              : normalizedStoreEmail,
          gstin: newOrg.gstin.trim().toUpperCase() || null,
        }),
      });
      await refreshWorkspace();
      if (res.data?.id) {
        switchOrganization(res.data.id);
      }
      setShowNewOrgModal(false);
      setMessage(`Created organization "${newOrg.name.trim()}".`);
    } catch (err) {
      setNewOrgServerErr(err.message);
    } finally {
      setCreatingOrg(false);
    }
  }

  if (!isMultiStore) {
    return <Navigate to="/settings" replace />;
  }

  const newOrgButton = canCreateOrg ? (
    <button
      type="button"
      onClick={() => {
        setNewOrgErrors({});
        setNewOrgServerErr('');
        setShowNewOrgModal(true);
      }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
    >
      <Icon name="plus" className="h-4 w-4" />
      New Organization
    </button>
  ) : null;

  return (
    <>
      {embedded ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Organization Settings</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Manage your organization identity, regulatory numbers, and workspace details.
            </p>
          </div>
          {newOrgButton}
        </div>
      ) : (
        <PageHeader
          title="Organization Settings"
          description="Manage your organization identity, regulatory numbers, and workspace details."
          actions={newOrgButton}
        />
      )}

      {message && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {organization && (
        <Panel title="Organization Profile">
          <OrganizationEditForm
            key={organization.id}
            organization={organization}
            canManage={canManage}
            onSaved={async () => {
              await refreshWorkspace();
              setError('');
              setMessage('Organization settings updated.');
            }}
            onError={(msg) => {
              setMessage('');
              setError(msg);
            }}
          />
        </Panel>
      )}

      {showNewOrgModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Organization</h2>
              <button type="button" onClick={() => !creatingOrg && setShowNewOrgModal(false)} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <Icon name="close" className="h-5 w-5" />
              </button>
            </div>
            {newOrgServerErr && (
              <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {newOrgServerErr}
              </div>
            )}
            <form onSubmit={handleCreateOrg} noValidate className="grid gap-4 sm:grid-cols-2">
              <SelectInput
                name="registration_mode"
                label="Workspace mode"
                value={newOrg.registration_mode}
                onChange={(e) => setNewOrg((p) => ({
                  ...p,
                  registration_mode: e.target.value,
                  org_type: e.target.value === 'single_pharmacy' ? 'pharmacy' : 'pharmacy_chain',
                }))}
                options={REGISTRATION_MODES}
                disabled={creatingOrg}
                className="sm:col-span-2"
              />
              <TextInput name="name" label={newOrg.registration_mode === 'single_pharmacy' ? 'Shop / Business name' : 'Organization name'} value={newOrg.name} onChange={(e) => setNewOrg((p) => ({ ...p, name: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.name} />
              <SelectInput name="org_type" label="Organization type" value={newOrg.org_type} onChange={(e) => setNewOrg((p) => ({ ...p, org_type: e.target.value }))} options={ORG_TYPES} disabled={creatingOrg} />
              <TextInput name="email" type="email" label={newOrg.registration_mode === 'single_pharmacy' ? 'Unique shop email' : 'Unique organization email'} value={newOrg.email} onChange={(e) => setNewOrg((p) => ({ ...p, email: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.email} />
              <PhoneInput name="phone" label="Phone (optional)" value={newOrg.phone} onChange={(nextPhone) => { setNewOrg((p) => ({ ...p, phone: nextPhone })); setNewOrgErrors((p) => ({ ...p, phone: '' })); }} disabled={creatingOrg} error={newOrgErrors.phone} />
              <TextInput name="store_name" label={newOrg.registration_mode === 'single_pharmacy' ? 'Pharmacy shop name' : 'First branch name'} value={newOrg.store_name} onChange={(e) => setNewOrg((p) => ({ ...p, store_name: e.target.value }))} maxLength={50} required disabled={creatingOrg} error={newOrgErrors.store_name} className="sm:col-span-2" />
              <TextInput name="address_line1" label="Street address" value={newOrg.address_line1} onChange={(e) => setNewOrg((p) => ({ ...p, address_line1: e.target.value }))} maxLength={70} required disabled={creatingOrg} error={newOrgErrors.address_line1} className="sm:col-span-2" />
              <CityInput
                name="city"
                label="City"
                value={newOrg.city}
                onChange={(e) => {
                  setNewOrg((p) => ({ ...p, city: e.target.value }));
                  setNewOrgErrors((p) => ({ ...p, city: '' }));
                }}
                onCitySelect={(match) => {
                  setNewOrg((p) => ({ ...p, city: match.city, state: match.state }));
                  setNewOrgErrors((p) => ({ ...p, city: '', state: '' }));
                }}
                required
                disabled={creatingOrg}
                error={newOrgErrors.city}
              />
              <StateInput
                name="state"
                label="State"
                value={newOrg.state}
                onChange={(e) => {
                  setNewOrg((p) => ({ ...p, state: e.target.value }));
                  setNewOrgErrors((p) => ({ ...p, state: '' }));
                }}
                onStateSelect={(selectedState) => {
                  setNewOrg((p) => ({ ...p, state: selectedState }));
                  setNewOrgErrors((p) => ({ ...p, state: '' }));
                }}
                required
                disabled={creatingOrg}
                error={newOrgErrors.state}
              />
              <TextInput
                name="pin_code"
                label="PIN code"
                value={newOrg.pin_code}
                onChange={(e) => {
                  const cleanPin = sanitizePinCodeInput(e.target.value);
                  setNewOrg((p) => ({ ...p, pin_code: cleanPin }));
                  setNewOrgErrors((p) => ({ ...p, pin_code: '' }));
                }}
                inputMode="numeric"
                maxLength={6}
                placeholder="6-digit PIN"
                required
                disabled={creatingOrg}
                error={newOrgErrors.pin_code}
              />
              <TextInput name="gstin" label="GSTIN (optional)" value={newOrg.gstin} onChange={(e) => setNewOrg((p) => ({ ...p, gstin: e.target.value }))} maxLength={15} disabled={creatingOrg} error={newOrgErrors.gstin} />
              <div className="flex justify-end gap-2.5 pt-2 sm:col-span-2">
                <button type="button" onClick={() => setShowNewOrgModal(false)} disabled={creatingOrg} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">Cancel</button>
                <button type="submit" disabled={creatingOrg} className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {creatingOrg ? 'Creating...' : 'Create Organization'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
