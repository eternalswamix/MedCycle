import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import {
  CityInput,
  SelectInput,
  StateInput,
  TextInput,
  sanitizePhoneInput,
  sanitizePinCodeInput,
  validateAddress,
  validateCity,
  validateGstin,
  validatePersonName,
  validatePhone,
  validatePinCode,
  validateRequired,
  validateState,
  validateStoreName,
} from '../../components/forms/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { apiRequest } from '../../services/api.js';

const ORG_TYPES = [
  { value: 'pharmacy_chain', label: 'Pharmacy Chain' },
  { value: 'hospital', label: 'Hospital / Medical Center' },
  { value: 'clinic', label: 'Clinic Network' },
  { value: 'pharmacy', label: 'Independent Pharmacy' },
];

export default function OnboardingPage() {
  const navigate = useNavigate();
  const { profile, pendingInvitations, completeOnboarding, refreshWorkspace, signOut } = useAuth();

  const [mode, setMode] = useState('single_pharmacy');
  const [form, setForm] = useState({
    owner_name: profile?.full_name || '',
    phone: profile?.phone || '',
    organization_name: '',
    org_type: 'pharmacy_chain',
    store_name: '',
    address_line1: '',
    city: '',
    state: '',
    pin_code: '',
    gstin: '',
    license_number: '',
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleAcceptInvite(invitationId) {
    setSubmitting(true);
    setServerError('');
    try {
      await apiRequest('/team/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ invitation_id: invitationId }),
      });
      await refreshWorkspace();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setServerError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateOrg(event) {
    event.preventDefault();
    if (submitting) return;

    const next = {
      owner_name: validatePersonName(form.owner_name, 'Full name'),
      phone: validatePhone(form.phone),
      store_name: validateStoreName(
        form.store_name,
        mode === 'single_pharmacy' ? 'Pharmacy name' : 'First branch name'
      ),
      address_line1: validateAddress(form.address_line1, 'Street address'),
      city: validateCity(form.city, { state: form.state }),
      state: validateState(form.state),
      pin_code: validatePinCode(form.pin_code, { state: form.state }),
      gstin: validateGstin(form.gstin),
    };
    if (mode === 'multi_store') {
      next.organization_name = validateRequired(form.organization_name, 'Organization name');
    }
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    setSubmitting(true);
    setServerError('');
    try {
      const accountEmail = (profile?.email || '').trim().toLowerCase() || null;

      await completeOnboarding({
        registration_mode: mode,
        owner_name: form.owner_name.trim(),
        phone: form.phone.trim(),
        contact_email: accountEmail,
        organization_name:
          mode === 'single_pharmacy'
            ? form.store_name.trim()
            : form.organization_name.trim(),
        org_type: mode === 'single_pharmacy' ? 'pharmacy' : form.org_type,
        store: {
          store_name: form.store_name.trim(),
          store_email: mode === 'single_pharmacy' ? accountEmail : null,
          address_line1: form.address_line1.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pin_code: form.pin_code.trim(),
          gstin: form.gstin.trim().toUpperCase() || null,
          license_number: form.license_number.trim() || null,
        },
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setServerError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      wide
      title="Complete your workspace setup"
      subtitle="Accept a team invitation or create a new pharmacy organization."
      footer={
        <button
          type="button"
          onClick={signOut}
          className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
        >
          Sign out and switch account
        </button>
      }
    >
      {serverError && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {serverError}
        </div>
      )}

      {pendingInvitations.length > 0 && (
        <div className="mb-6 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Pending Invitations
          </h2>
          {pendingInvitations.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {inv.organization_name}
                </p>
                <p className="text-xs text-slate-600">
                  Role: <span className="font-medium capitalize">{inv.role.replaceAll('_', ' ')}</span>
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleAcceptInvite(inv.id)}
                className="rounded-lg bg-brand-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                Accept &amp; Join
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleCreateOrg} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Workspace type">
          {[
            {
              id: 'single_pharmacy',
              title: 'Single Pharmacy',
              desc: 'Standalone shop with a unique shop email.',
            },
            {
              id: 'multi_store',
              title: 'Multi-Store Organization',
              desc: 'Central org with multiple branches.',
            },
          ].map((option) => {
            const selected = mode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setMode(option.id);
                  setErrors({});
                }}
                className={`rounded-xl border p-3.5 text-left transition ${
                  selected
                    ? 'border-brand-teal bg-teal-50/50 ring-2 ring-brand-teal/20'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">{option.title}</p>
                <p className="mt-0.5 text-xs text-slate-500">{option.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            name="owner_name"
            label="Full name"
            value={form.owner_name}
            onChange={(e) => {
              setForm((p) => ({ ...p, owner_name: e.target.value }));
              setErrors((p) => ({ ...p, owner_name: '' }));
            }}
            maxLength={20}
            required
            disabled={submitting}
            error={errors.owner_name}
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
            required
            disabled={submitting}
            error={errors.phone}
          />
          {mode === 'multi_store' && (
            <>
              <TextInput
                name="organization_name"
                label="Organization name"
                value={form.organization_name}
                onChange={(e) => setForm((p) => ({ ...p, organization_name: e.target.value }))}
                required
                disabled={submitting}
                error={errors.organization_name}
              />
              <SelectInput
                name="org_type"
                label="Organization type"
                value={form.org_type}
                onChange={(e) => setForm((p) => ({ ...p, org_type: e.target.value }))}
                options={ORG_TYPES}
                disabled={submitting}
              />
            </>
          )}
          <TextInput
            name="store_name"
            label={mode === 'single_pharmacy' ? 'Pharmacy / Store name' : 'First branch name'}
            value={form.store_name}
            onChange={(e) => setForm((p) => ({ ...p, store_name: e.target.value }))}
            maxLength={50}
            required
            disabled={submitting}
            error={errors.store_name}
            className="sm:col-span-2"
          />
          <TextInput
            name="address_line1"
            label="Street address"
            value={form.address_line1}
            onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))}
            maxLength={70}
            required
            disabled={submitting}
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
            required
            disabled={submitting}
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
            disabled={submitting}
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
            disabled={submitting}
            error={errors.pin_code}
          />
          <TextInput
            name="gstin"
            label="GSTIN (optional)"
            value={form.gstin}
            onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value }))}
            maxLength={15}
            disabled={submitting}
            error={errors.gstin}
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-navy/90 disabled:opacity-50"
        >
          {submitting ? 'Creating workspace...' : 'Create Pharmacy Workspace'}
        </button>
      </form>
    </AuthShell>
  );
}
