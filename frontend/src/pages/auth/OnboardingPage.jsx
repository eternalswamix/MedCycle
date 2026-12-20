import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import {
  TextInput,
  validateGstin,
  validatePhone,
  validatePinCode,
  validateRequired,
} from '../../components/forms/index.js';
import { useAuth } from '../../hooks/useAuth.js';
import { apiRequest } from '../../services/api.js';

export default function OnboardingPage() {
  const navigate = useNavigate();
  const { profile, pendingInvitations, completeOnboarding, refreshWorkspace, signOut } = useAuth();

  const [form, setForm] = useState({
    owner_name: profile?.full_name || '',
    phone: profile?.phone || '',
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
      owner_name: validateRequired(form.owner_name, 'Your full name'),
      phone: validatePhone(form.phone),
      store_name: validateRequired(form.store_name, 'Pharmacy name'),
      address_line1: validateRequired(form.address_line1, 'Address'),
      city: validateRequired(form.city, 'City'),
      state: validateRequired(form.state, 'State'),
      pin_code: validatePinCode(form.pin_code),
      gstin: validateGstin(form.gstin),
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    setSubmitting(true);
    setServerError('');
    try {
      await completeOnboarding({
        registration_mode: 'single_pharmacy',
        owner_name: form.owner_name.trim(),
        phone: form.phone.trim(),
        organization_name: form.store_name.trim(),
        org_type: 'pharmacy',
        store: {
          store_name: form.store_name.trim(),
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
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            name="owner_name"
            label="Full name"
            value={form.owner_name}
            onChange={(e) => setForm((p) => ({ ...p, owner_name: e.target.value }))}
            required
            disabled={submitting}
            error={errors.owner_name}
          />
          <TextInput
            name="phone"
            label="Phone number"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
            required
            disabled={submitting}
            error={errors.phone}
          />
          <TextInput
            name="store_name"
            label="Pharmacy / Store name"
            value={form.store_name}
            onChange={(e) => setForm((p) => ({ ...p, store_name: e.target.value }))}
            required
            disabled={submitting}
            error={errors.store_name}
            className="sm:col-span-2"
          />
          <TextInput
            name="address_line1"
            label="Address"
            value={form.address_line1}
            onChange={(e) => setForm((p) => ({ ...p, address_line1: e.target.value }))}
            required
            disabled={submitting}
            error={errors.address_line1}
            className="sm:col-span-2"
          />
          <TextInput
            name="city"
            label="City"
            value={form.city}
            onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
            required
            disabled={submitting}
            error={errors.city}
          />
          <TextInput
            name="state"
            label="State"
            value={form.state}
            onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
            required
            disabled={submitting}
            error={errors.state}
          />
          <TextInput
            name="pin_code"
            label="PIN code"
            value={form.pin_code}
            onChange={(e) => setForm((p) => ({ ...p, pin_code: e.target.value }))}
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
