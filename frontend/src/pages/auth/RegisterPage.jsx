import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import {
  SelectInput,
  TextInput,
  validateEmail,
  validateGstin,
  validatePassword,
  validatePhone,
  validatePinCode,
  validateRequired,
} from '../../components/forms/index.js';
import NoticeBanner from '../../components/ui/NoticeBanner.jsx';
import { useAuth } from '../../hooks/useAuth.js';

const ORG_TYPES = [
  { value: 'pharmacy_chain', label: 'Multi-Store Pharmacy Chain' },
  { value: 'hospital', label: 'Hospital Group' },
  { value: 'clinic', label: 'Clinic Network' },
  { value: 'pharmacy', label: 'Independent Pharmacy' },
];

const STORE_TYPES = [
  { value: 'retail_pharmacy', label: 'Retail Pharmacy' },
  { value: 'hospital_pharmacy', label: 'Hospital Pharmacy' },
  { value: 'clinic_dispensary', label: 'Clinic Dispensary' },
  { value: 'warehouse', label: 'Central Warehouse' },
];

const INITIAL_FORM = {
  owner_name: '',
  email: '',
  password: '',
  phone: '',
  organization_name: '',
  org_type: 'pharmacy_chain',
  contact_email: '',
  store_name: '',
  store_code: 'MAIN-01',
  store_type: 'retail_pharmacy',
  address_line1: '',
  city: '',
  state: '',
  pin_code: '',
  gstin: '',
  license_number: '',
};

export default function RegisterPage() {
  const navigate = useNavigate();
  const { isConfigured, configError, signUpWithWorkspace } = useAuth();

  const [mode, setMode] = useState('single_pharmacy');
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: '' }));
    setServerError('');
  }

  function validateForm() {
    const next = {
      owner_name: validateRequired(form.owner_name, 'Owner name'),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      phone: validatePhone(form.phone),
      store_name: validateRequired(
        form.store_name,
        mode === 'single_pharmacy' ? 'Pharmacy / store name' : 'First store name'
      ),
      address_line1: validateRequired(form.address_line1, 'Address'),
      city: validateRequired(form.city, 'City'),
      state: validateRequired(form.state, 'State'),
      pin_code: validatePinCode(form.pin_code),
      gstin: validateGstin(form.gstin),
    };

    if (mode === 'multi_store') {
      next.organization_name = validateRequired(form.organization_name, 'Organization name');
      if (form.contact_email.trim()) {
        next.contact_email = validateEmail(form.contact_email, { required: false });
      }
    }

    setErrors(next);
    return !Object.values(next).some(Boolean);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || !validateForm()) return;

    setSubmitting(true);
    setServerError('');
    setConfirmationMessage('');

    const onboardingPayload = {
      registration_mode: mode,
      owner_name: form.owner_name.trim(),
      phone: form.phone.trim(),
      contact_email:
        mode === 'multi_store' && form.contact_email.trim()
          ? form.contact_email.trim()
          : form.email.trim(),
      organization_name:
        mode === 'single_pharmacy'
          ? form.store_name.trim()
          : form.organization_name.trim(),
      org_type: mode === 'single_pharmacy' ? 'pharmacy' : form.org_type,
      store: {
        store_name: form.store_name.trim(),
        store_code: form.store_code.trim() || 'MAIN-01',
        store_type:
          mode === 'single_pharmacy' ? 'retail_pharmacy' : form.store_type,
        address_line1: form.address_line1.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        pin_code: form.pin_code.trim(),
        gstin: form.gstin.trim().toUpperCase() || null,
        license_number: form.license_number.trim() || null,
      },
    };

    try {
      const result = await signUpWithWorkspace({
        email: form.email,
        password: form.password,
        fullName: form.owner_name,
        phone: form.phone,
        onboardingPayload,
      });

      if (result.requiresEmailConfirmation) {
        setConfirmationMessage(
          'Account created. Check your email inbox to confirm your address, then sign in to finish setting up your workspace.'
        );
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setServerError(err.message || 'Registration failed. Please verify your details.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      wide
      title="Create your MediCycle AI workspace"
      subtitle="Register an independent pharmacy or a multi-branch healthcare organization."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-brand-teal hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {!isConfigured && (
        <NoticeBanner variant="warning" title="Configuration required" className="mb-4">
          {configError || (
            <>
              Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
              <code>frontend/.env</code> before registering.
            </>
          )}
        </NoticeBanner>
      )}

      {confirmationMessage ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            {confirmationMessage}
          </div>
          <Link
            to="/login"
            className="inline-flex w-full justify-center rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-navy/90"
          >
            Continue to Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Registration path">
            {[
              {
                id: 'single_pharmacy',
                title: 'Single Pharmacy',
                desc: 'One pharmacy or dispensary with a primary store.',
              },
              {
                id: 'multi_store',
                title: 'Multi-Store Organization',
                desc: 'Manage multiple branches, teams, and role permissions.',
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
                  className={`rounded-xl border p-4 text-left transition ${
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

          {serverError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {serverError}
            </div>
          )}

          <div className="space-y-4">
            <h2 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Owner Account
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                name="owner_name"
                label="Owner / Admin full name"
                value={form.owner_name}
                onChange={updateField}
                placeholder="Dr. Ananya Sharma"
                autoComplete="name"
                maxLength={120}
                required
                disabled={submitting}
                error={errors.owner_name}
              />
              <TextInput
                name="phone"
                type="tel"
                label="Phone number"
                value={form.phone}
                onChange={updateField}
                placeholder="+91 98765 43210"
                autoComplete="tel"
                maxLength={20}
                required
                disabled={submitting}
                error={errors.phone}
              />
              <TextInput
                name="email"
                type="email"
                label="Work email"
                value={form.email}
                onChange={updateField}
                placeholder="owner@pharmacy.com"
                autoComplete="email"
                maxLength={150}
                required
                disabled={submitting}
                error={errors.email}
              />
              <TextInput
                name="password"
                type="password"
                label="Password"
                value={form.password}
                onChange={updateField}
                placeholder="Min 8 chars with letter & number"
                autoComplete="new-password"
                maxLength={128}
                required
                disabled={submitting}
                error={errors.password}
              />
            </div>
          </div>

          {mode === 'multi_store' && (
            <div className="space-y-4">
              <h2 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Organization Details
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextInput
                  name="organization_name"
                  label="Organization / Business name"
                  value={form.organization_name}
                  onChange={updateField}
                  placeholder="MedCare Healthcare Group"
                  maxLength={150}
                  required
                  disabled={submitting}
                  error={errors.organization_name}
                />
                <SelectInput
                  name="org_type"
                  label="Organization type"
                  value={form.org_type}
                  onChange={updateField}
                  options={ORG_TYPES}
                  required
                  disabled={submitting}
                />
                <TextInput
                  name="contact_email"
                  type="email"
                  label="Billing / operations email"
                  value={form.contact_email}
                  onChange={updateField}
                  placeholder="Defaults to owner email"
                  maxLength={150}
                  disabled={submitting}
                  error={errors.contact_email}
                />
              </div>
            </div>
          )}

          <div className="space-y-4">
            <h2 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              {mode === 'single_pharmacy' ? 'Pharmacy Details' : 'First Store / Branch Details'}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                name="store_name"
                label={mode === 'single_pharmacy' ? 'Pharmacy / Store name' : 'First store name'}
                value={form.store_name}
                onChange={updateField}
                placeholder="Sunrise Community Pharmacy"
                maxLength={150}
                required
                disabled={submitting}
                error={errors.store_name}
              />

              {mode === 'multi_store' ? (
                <SelectInput
                  name="store_type"
                  label="Store type"
                  value={form.store_type}
                  onChange={updateField}
                  options={STORE_TYPES}
                  required
                  disabled={submitting}
                />
              ) : (
                <TextInput
                  name="license_number"
                  label="Pharmacy license number"
                  value={form.license_number}
                  onChange={updateField}
                  placeholder="Optional (e.g. DL-KA-2026-104)"
                  maxLength={80}
                  disabled={submitting}
                />
              )}

              <TextInput
                name="address_line1"
                label="Street address"
                value={form.address_line1}
                onChange={updateField}
                placeholder="42 MG Road, Indiranagar"
                autoComplete="street-address"
                maxLength={255}
                required
                disabled={submitting}
                error={errors.address_line1}
                className="sm:col-span-2"
              />

              <TextInput
                name="city"
                label="City"
                value={form.city}
                onChange={updateField}
                placeholder="Bengaluru"
                autoComplete="address-level2"
                maxLength={100}
                required
                disabled={submitting}
                error={errors.city}
              />

              <TextInput
                name="state"
                label="State"
                value={form.state}
                onChange={updateField}
                placeholder="Karnataka"
                autoComplete="address-level1"
                maxLength={100}
                required
                disabled={submitting}
                error={errors.state}
              />

              <TextInput
                name="pin_code"
                label="PIN code"
                value={form.pin_code}
                onChange={updateField}
                placeholder="560038"
                autoComplete="postal-code"
                maxLength={12}
                required
                disabled={submitting}
                error={errors.pin_code}
              />

              <TextInput
                name="gstin"
                label="GSTIN"
                value={form.gstin}
                onChange={updateField}
                placeholder="Optional 15-character GSTIN"
                maxLength={15}
                disabled={submitting}
                error={errors.gstin}
              />

              {mode === 'multi_store' && (
                <TextInput
                  name="license_number"
                  label="Pharmacy license number"
                  value={form.license_number}
                  onChange={updateField}
                  placeholder="Optional"
                  maxLength={80}
                  disabled={submitting}
                />
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !isConfigured}
            className="w-full rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Creating workspace...' : 'Create Account & Workspace'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
