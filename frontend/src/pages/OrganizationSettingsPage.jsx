import { useState } from 'react';
import {
  SelectInput,
  TextInput,
  validateEmail,
  validateGstin,
  validatePhone,
  validatePinCode,
  validateRequired,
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

function OrganizationEditForm({ organization, canManage, onSaved, onError }) {
  const [form, setForm] = useState({
    name: organization.name || '',
    org_type: organization.org_type || 'pharmacy',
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
      name: validateRequired(form.name, 'Organization name'),
      phone: validatePhone(form.phone, { required: false }),
      email: validateEmail(form.email, { required: false }),
      pin_code: validatePinCode(form.pin_code, { required: false }),
      gstin: validateGstin(form.gstin),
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
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          address_line1: form.address_line1.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          pin_code: form.pin_code.trim() || null,
          gstin: form.gstin.trim().toUpperCase() || null,
          license_number: form.license_number.trim() || null,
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
      <TextInput
        name="phone"
        label="Contact phone"
        value={form.phone}
        onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
        disabled={!canManage || saving}
        error={errors.phone}
      />
      <TextInput
        name="email"
        type="email"
        label="Contact email"
        value={form.email}
        onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
        disabled={!canManage || saving}
        error={errors.email}
      />
      <TextInput
        name="address_line1"
        label="Address"
        value={form.address_line1}
        onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))}
        disabled={!canManage || saving}
        className="sm:col-span-2"
      />
      <TextInput
        name="city"
        label="City"
        value={form.city}
        onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
        disabled={!canManage || saving}
      />
      <TextInput
        name="state"
        label="State"
        value={form.state}
        onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
        disabled={!canManage || saving}
      />
      <TextInput
        name="pin_code"
        label="PIN code"
        value={form.pin_code}
        onChange={(e) => setForm((p) => ({ ...p, pin_code: e.target.value }))}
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
        onChange={(e) => setForm((p) => ({ ...p, license_number: e.target.value }))}
        maxLength={80}
        disabled={!canManage || saving}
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

export default function OrganizationSettingsPage() {
  const { organization, can, refreshWorkspace, switchOrganization } = useOrganization();
  const canManage = can('org.manage');

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [showNewOrgModal, setShowNewOrgModal] = useState(false);
  const [newOrg, setNewOrg] = useState({
    name: '',
    org_type: 'pharmacy_chain',
    phone: '',
    email: '',
    store_name: '',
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
      name: validateRequired(newOrg.name, 'Organization name'),
      store_name: validateRequired(newOrg.store_name, 'First store name'),
      address_line1: validateRequired(newOrg.address_line1, 'Address'),
      city: validateRequired(newOrg.city, 'City'),
      state: validateRequired(newOrg.state, 'State'),
      pin_code: validatePinCode(newOrg.pin_code),
      phone: validatePhone(newOrg.phone, { required: false }),
      email: validateEmail(newOrg.email, { required: false }),
      gstin: validateGstin(newOrg.gstin),
    };
    setNewOrgErrors(nextErr);
    setNewOrgServerErr('');
    if (Object.values(nextErr).some(Boolean)) return;

    setCreatingOrg(true);
    try {
      const res = await apiRequest('/organizations', {
        method: 'POST',
        body: JSON.stringify({
          ...newOrg,
          name: newOrg.name.trim(),
          store_name: newOrg.store_name.trim(),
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

  return (
    <>
      <PageHeader
        title="Organization Settings"
        description="Manage your organization identity, regulatory numbers, and workspace details."
        actions={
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
        }
      />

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
              <TextInput name="name" label="Organization name" value={newOrg.name} onChange={(e) => setNewOrg((p) => ({ ...p, name: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.name} />
              <SelectInput name="org_type" label="Organization type" value={newOrg.org_type} onChange={(e) => setNewOrg((p) => ({ ...p, org_type: e.target.value }))} options={ORG_TYPES} disabled={creatingOrg} />
              <TextInput name="store_name" label="First store name" value={newOrg.store_name} onChange={(e) => setNewOrg((p) => ({ ...p, store_name: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.store_name} />
              <TextInput name="phone" label="Phone (optional)" value={newOrg.phone} onChange={(e) => setNewOrg((p) => ({ ...p, phone: e.target.value }))} disabled={creatingOrg} error={newOrgErrors.phone} />
              <TextInput name="address_line1" label="Address" value={newOrg.address_line1} onChange={(e) => setNewOrg((p) => ({ ...p, address_line1: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.address_line1} className="sm:col-span-2" />
              <TextInput name="city" label="City" value={newOrg.city} onChange={(e) => setNewOrg((p) => ({ ...p, city: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.city} />
              <TextInput name="state" label="State" value={newOrg.state} onChange={(e) => setNewOrg((p) => ({ ...p, state: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.state} />
              <TextInput name="pin_code" label="PIN code" value={newOrg.pin_code} onChange={(e) => setNewOrg((p) => ({ ...p, pin_code: e.target.value }))} required disabled={creatingOrg} error={newOrgErrors.pin_code} />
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
