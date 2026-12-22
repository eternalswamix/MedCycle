import { useState } from 'react';
import {
  SelectInput,
  TextInput,
  sanitizePhoneInput,
  validatePassword,
  validatePersonName,
  validatePhone,
} from '../components/forms/index.js';
import Icon from '../components/ui/Icon.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Panel from '../components/ui/Panel.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useOrganization } from '../hooks/useOrganization.js';
import { apiRequest } from '../services/api.js';

function ProfileDetailsForm({
  profile,
  organizations,
  isMultiStore,
  defaultOrgId,
  defaultStoreId,
  onSaved,
  onError,
}) {
  const [form, setForm] = useState({
    full_name: profile?.full_name || '',
    phone: profile?.phone || '',
    default_organization_id: profile?.default_organization_id || defaultOrgId || '',
    default_store_id: profile?.default_store_id || defaultStoreId || '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const selectedDefaultOrg = organizations.find(
    (o) => o.id === form.default_organization_id
  );
  const availableDefaultStores = selectedDefaultOrg?.stores ?? [];

  async function handleSaveProfile(event) {
    event.preventDefault();
    if (saving) return;

    const nextErr = {
      full_name: validatePersonName(form.full_name, 'Full name'),
      phone: validatePhone(form.phone, { required: false }),
    };
    setErrors(nextErr);
    if (Object.values(nextErr).some(Boolean)) return;

    setSaving(true);
    try {
      await apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: form.full_name.trim(),
          phone: form.phone.trim() || null,
          default_organization_id: form.default_organization_id || null,
          default_store_id: form.default_store_id || null,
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
    <form onSubmit={handleSaveProfile} noValidate className="space-y-4">
      <TextInput
        name="email"
        label="Email address"
        value={profile?.email || ''}
        readOnly
        disabled
      />
      <TextInput
        name="full_name"
        label="Full name"
        value={form.full_name}
        onChange={(e) => {
          setForm((p) => ({ ...p, full_name: e.target.value }));
          setErrors((p) => ({ ...p, full_name: '' }));
        }}
        maxLength={20}
        required
        disabled={saving}
        error={errors.full_name}
      />
      <TextInput
        name="phone"
        type="tel"
        inputMode="tel"
        label="Phone number"
        value={form.phone}
        onChange={(e) => {
          const cleanPhone = sanitizePhoneInput(e.target.value);
          setForm((p) => ({ ...p, phone: cleanPhone }));
          setErrors((p) => ({ ...p, phone: '' }));
        }}
        maxLength={18}
        disabled={saving}
        error={errors.phone}
      />
      {(isMultiStore || organizations.length > 1) && organizations.length > 0 && (
        <SelectInput
          name="default_organization_id"
          label="Default organization"
          value={form.default_organization_id}
          onChange={(e) => {
            const nextOrg = organizations.find((o) => o.id === e.target.value);
            setForm((p) => ({
              ...p,
              default_organization_id: e.target.value,
              default_store_id: nextOrg?.stores?.[0]?.id || '',
            }));
          }}
          options={organizations.map((o) => ({ value: o.id, label: o.name }))}
          disabled={saving}
        />
      )}
      {(isMultiStore || availableDefaultStores.length > 1) && availableDefaultStores.length > 0 && (
        <SelectInput
          name="default_store_id"
          label="Default store"
          value={form.default_store_id}
          onChange={(e) => setForm((p) => ({ ...p, default_store_id: e.target.value }))}
          options={availableDefaultStores.map((s) => ({ value: s.id, label: s.name }))}
          disabled={saving}
        />
      )}
      <div className="pt-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </div>
    </form>
  );
}

export default function ProfilePage() {
  const { profile, authUser, organizations, authError, refreshWorkspace, updatePassword, signOut } = useAuth();
  const { organization, store, isMultiStore, role } = useOrganization();

  const resolvedProfile = profile || (authUser ? {
    id: authUser.id,
    email: authUser.email || '',
    full_name: authUser.user_metadata?.full_name || '',
    phone: authUser.user_metadata?.phone || '',
  } : null);

  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passError, setPassError] = useState('');
  const [passSuccess, setPassSuccess] = useState('');
  const [passSaving, setPassSaving] = useState(false);

  async function handlePasswordChange(event) {
    event.preventDefault();
    if (passSaving) return;

    const pErr = validatePassword(newPassword);
    if (pErr) {
      setPassError(pErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('Passwords do not match.');
      return;
    }

    setPassSaving(true);
    setPassError('');
    setPassSuccess('');
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPassSuccess('Password updated successfully.');
    } catch (err) {
      setPassError(err.message);
    } finally {
      setPassSaving(false);
    }
  }

  return (
    <div className="mc-page-enter space-y-6">
      <PageHeader
        icon="user"
        title="User Profile"
        description="Manage your personal account details, workspace defaults, and password."
      />

      {authError && (
        <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Workspace sync warning: {authError}
        </div>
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

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel icon="user" title="Account Details">
          <ProfileDetailsForm
            key={`${resolvedProfile?.id || 'profile'}:${resolvedProfile?.email || ''}:${resolvedProfile?.full_name || ''}:${resolvedProfile?.phone || ''}:${resolvedProfile?.default_organization_id || ''}:${resolvedProfile?.default_store_id || ''}`}
            profile={resolvedProfile}
            organizations={organizations}
            isMultiStore={isMultiStore}
            defaultOrgId={organization?.id}
            defaultStoreId={store?.id}
            onSaved={async () => {
              await refreshWorkspace();
              setError('');
              setBanner('Profile updated.');
            }}
            onError={(msg) => {
              setBanner('');
              setError(msg);
            }}
          />
        </Panel>

        <div className="space-y-6">
          <Panel
            icon="shield"
            tone="success"
            title="Active Session & Access"
            action={
              <button
                type="button"
                onClick={signOut}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <Icon name="logout" className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            }
          >
            <dl className="space-y-2 text-sm">
              {(isMultiStore || organizations.length > 1) ? (
                <>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Current organization</dt>
                    <dd className="font-medium text-slate-900">{organization?.name || 'None'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Current store</dt>
                    <dd className="font-medium text-slate-900">{store?.name || 'None'}</dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <dt className="text-slate-500">Active store</dt>
                  <dd className="font-medium text-slate-900">{store?.name || organization?.name || 'None'}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-slate-500">Effective role</dt>
                <dd className="font-medium capitalize text-slate-900">{role ? role.replaceAll('_', ' ') : '—'}</dd>
              </div>
            </dl>
          </Panel>

          <Panel icon="settings" title="Change Password">
            <form onSubmit={handlePasswordChange} noValidate className="space-y-4">
              {passError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {passError}
                </div>
              )}
              {passSuccess && (
                <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                  {passSuccess}
                </div>
              )}
              <TextInput
                name="newPassword"
                type="password"
                label="New password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={passSaving}
              />
              <TextInput
                name="confirmPassword"
                type="password"
                label="Confirm password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
                disabled={passSaving}
              />
              <button
                type="submit"
                disabled={passSaving}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {passSaving ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </Panel>
        </div>
      </div>
    </div>
  );
}
