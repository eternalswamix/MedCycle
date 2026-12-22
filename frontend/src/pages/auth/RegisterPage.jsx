import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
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
  validatePassword,
  validatePersonName,
  validatePhone,
  validatePinCode,
  validateState,
  validateStoreCode,
  validateStoreName,
} from '../../components/forms/index.js';
import Icon from '../../components/ui/Icon.jsx';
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

  const [mode, setMode] = useState(null);
  const [stage, setStage] = useState('account');
  const [showPassword, setShowPassword] = useState(false);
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

  function chooseMode(selectedMode) {
    setMode(selectedMode);
    setStage('account');
    setErrors({});
    setServerError('');
  }

  function validateAccountStage() {
    const next = {
      owner_name: validatePersonName(form.owner_name, 'Owner name'),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      phone: validatePhone(form.phone),
    };

    if (mode === 'multi_store') {
      next.organization_name = validateOrganizationName(
        form.organization_name,
        'Organization name'
      );
    }

    setErrors(next);
    return !Object.values(next).some(Boolean);
  }

  function validateStoreStage() {
    const next = {
      store_name: validateStoreName(
        form.store_name,
        mode === 'single_pharmacy' ? 'Pharmacy / store name' : 'First store name'
      ),
      store_code: validateStoreCode(form.store_code, 'Store code'),
      address_line1: validateAddress(form.address_line1, 'Street address'),
      city: validateCity(form.city, { state: form.state }),
      state: validateState(form.state),
      pin_code: validatePinCode(form.pin_code, { state: form.state }),
      gstin: validateGstin(form.gstin),
      license_number: validateLicenseNumber(form.license_number, 'License number'),
    };

    setErrors(next);
    return !Object.values(next).some(Boolean);
  }

  function handleContinueToStore() {
    setServerError('');
    if (validateAccountStage()) {
      setStage('store');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || !mode) return;

    if (stage === 'account') {
      handleContinueToStore();
      return;
    }

    if (!validateStoreStage()) return;

    setSubmitting(true);
    setServerError('');
    setConfirmationMessage('');

    const normalizedOwnerEmail = form.email.trim().toLowerCase();

    const onboardingPayload = {
      registration_mode: mode,
      owner_name: form.owner_name.trim(),
      phone: form.phone.trim(),
      contact_email: normalizedOwnerEmail,
      organization_name:
        mode === 'single_pharmacy'
          ? form.store_name.trim()
          : form.organization_name.trim(),
      org_type: mode === 'single_pharmacy' ? 'pharmacy' : form.org_type,
      store: {
        store_name: form.store_name.trim(),
        store_email: mode === 'single_pharmacy' ? normalizedOwnerEmail : null,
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

  const headerTitle =
    mode === 'single_pharmacy'
      ? 'Single Pharmacy'
      : mode === 'multi_store'
        ? 'Multi-Store Organization'
        : 'Create workspace';

  const headerSubtitle = !mode
    ? 'How are you setting up Pill Safe?'
    : stage === 'account'
      ? mode === 'multi_store'
        ? 'Enter your account and organization details.'
        : 'Enter your owner account details.'
      : mode === 'multi_store'
        ? 'Add your first branch store and address.'
        : 'Add your pharmacy name and address.';

  const modeSwitchControl = mode ? (
    <div
      role="group"
      aria-label="Workspace type"
      className="inline-flex items-center rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]"
    >
      {[
        { id: 'single_pharmacy', label: 'Single', icon: 'store' },
        { id: 'multi_store', label: 'Multi-Store', icon: 'building' },
      ].map((opt) => {
        const active = mode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={submitting}
            onClick={() => {
              if (!active) {
                setMode(opt.id);
                setErrors({});
                setServerError('');
              }
            }}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              active
                ? 'bg-white text-brand-navy shadow-[0_2px_6px_-1px_rgba(11,31,58,0.14),inset_0_1px_0_rgba(255,255,255,1)]'
                : 'text-slate-500 hover:text-brand-navy'
            } disabled:opacity-50`}
          >
            <Icon
              name={opt.icon}
              className={`h-3.5 w-3.5 ${active ? 'text-brand-teal' : 'text-slate-400'}`}
            />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <AuthShell
      wide={Boolean(mode)}
      split
      title={headerTitle}
      subtitle={headerSubtitle}
      headerAction={modeSwitchControl}
      asideTitle="Start with clarity."
      asideSubtitle="Set up a single pharmacy or multi-branch workspace in minutes."
      asideContent={
        <div className="space-y-3">
          {[
            {
              title: 'Owner & Shop Identity',
              detail: 'Create your owner login with a dedicated shop or organization email.',
            },
            {
              title: 'Flexible Store Structure',
              detail: 'Begin as a single pharmacy and expand to multiple branches anytime.',
            },
            {
              title: 'Immediate Inventory Control',
              detail: 'Track stock batches, expiry alerts, and sales forecasts from day one.',
            },
          ].map((item, idx) => (
            <div
              key={item.title}
              className="flex items-start gap-3 rounded-2xl border border-white/12 bg-white/[0.05] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-sm"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-teal/25 text-xs font-semibold text-teal-200">
                {idx + 1}
              </span>
              <div>
                <p className="text-sm font-medium text-white">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      }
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
              Set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> in{' '}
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
      ) : !mode ? (
        <div className="space-y-3.5" role="radiogroup" aria-label="Workspace type">
          {[
            {
              id: 'single_pharmacy',
              icon: 'store',
              title: 'Single Pharmacy',
              desc: 'Manage inventory, batches, and alerts for one independent pharmacy.',
            },
            {
              id: 'multi_store',
              icon: 'building',
              title: 'Multi-Store Organization',
              desc: 'Manage multiple branches, store warehouses, and branch teams.',
            },
          ].map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => chooseMode(option.id)}
              disabled={!isConfigured}
              className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-white/85 bg-white/75 p-4.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_8px_20px_-8px_rgba(11,31,58,0.12)] transition hover:-translate-y-0.5 hover:border-brand-teal/60 hover:bg-white hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_14px_28px_-8px_rgba(13,148,136,0.2)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <div className="flex items-start gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-teal/12 text-brand-teal transition group-hover:bg-brand-teal group-hover:text-white">
                  <Icon name={option.icon} className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-brand-navy">{option.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{option.desc}</p>
                </div>
              </div>
              <Icon
                name="arrowRight"
                className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-brand-teal"
              />
            </button>
          ))}
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {serverError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-sm text-red-700"
            >
              {serverError}
            </div>
          )}

          {stage === 'account' ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <TextInput
                  name="owner_name"
                  label="Owner full name"
                  value={form.owner_name}
                  onChange={updateField}
                  placeholder="Dr. Ananya Sharma"
                  autoComplete="name"
                  maxLength={20}
                  required
                  disabled={submitting}
                  error={errors.owner_name}
                  inputClassName="bg-white/90"
                />
                <PhoneInput
                  name="phone"
                  label="Phone number"
                  value={form.phone}
                  onChange={(nextPhone) => updateField({ target: { name: 'phone', value: nextPhone } })}
                  placeholder="9876543210"
                  required
                  disabled={submitting}
                  error={errors.phone}
                  inputClassName="bg-white/90"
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
                  inputClassName="bg-white/90"
                />
                <TextInput
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  label="Password"
                  value={form.password}
                  onChange={updateField}
                  placeholder="Min 8 chars (letter + number)"
                  autoComplete="new-password"
                  maxLength={128}
                  required
                  disabled={submitting}
                  error={errors.password}
                  inputClassName="bg-white/90"
                  endAdornment={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      disabled={submitting}
                      className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-brand-teal"
                    >
                      <Icon name={showPassword ? 'eyeOff' : 'eye'} className="h-4 w-4" />
                    </button>
                  }
                />

                {mode === 'multi_store' && (
                  <>
                    <TextInput
                      name="organization_name"
                      label="Organization name"
                      value={form.organization_name}
                      onChange={updateField}
                      placeholder="MedCare Healthcare Group"
                      maxLength={150}
                      required
                      disabled={submitting}
                      error={errors.organization_name}
                      inputClassName="bg-white/90"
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
                  </>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode(null);
                    setErrors({});
                    setServerError('');
                  }}
                  disabled={submitting}
                  aria-label="Go back"
                  title="Go back"
                  className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white/85 text-slate-700 shadow-2xs transition hover:bg-white hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-teal disabled:opacity-50"
                >
                  <Icon name="arrowLeft" className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleContinueToStore}
                  disabled={submitting || !isConfigured}
                  className="mc-btn-3d group inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-navy-soft disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {mode === 'single_pharmacy' ? 'Continue to Pharmacy Details' : 'Continue to First Branch'}
                  </span>
                  <Icon name="arrowRight" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <TextInput
                  name="store_name"
                  label={mode === 'single_pharmacy' ? 'Pharmacy / Store name' : 'First branch name'}
                  value={form.store_name}
                  onChange={updateField}
                  placeholder="Sunrise Community Pharmacy"
                  maxLength={50}
                  required
                  disabled={submitting}
                  error={errors.store_name}
                  className={mode === 'single_pharmacy' ? 'sm:col-span-2' : ''}
                  inputClassName="bg-white/90"
                />

                {mode === 'multi_store' && (
                  <SelectInput
                    name="store_type"
                    label="Store type"
                    value={form.store_type}
                    onChange={updateField}
                    options={STORE_TYPES}
                    required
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
                  maxLength={70}
                  required
                  disabled={submitting}
                  error={errors.address_line1}
                  className="sm:col-span-2"
                  inputClassName="bg-white/90"
                />

                <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
                  <CityInput
                    name="city"
                    label="City"
                    value={form.city}
                    onChange={updateField}
                    onCitySelect={(match) => {
                      setForm((prev) => ({
                        ...prev,
                        city: match.city,
                        state: match.state,
                      }));
                      setErrors((prev) => ({ ...prev, city: '', state: '' }));
                    }}
                    placeholder="Start typing city..."
                    required
                    disabled={submitting}
                    error={errors.city}
                    inputClassName="bg-white/90"
                  />
                  <StateInput
                    name="state"
                    label="State"
                    value={form.state}
                    onChange={updateField}
                    onStateSelect={(selectedState) => {
                      setForm((prev) => ({ ...prev, state: selectedState }));
                      setErrors((prev) => ({ ...prev, state: '' }));
                    }}
                    placeholder="Select state..."
                    required
                    disabled={submitting}
                    error={errors.state}
                    inputClassName="bg-white/90"
                  />
                  <TextInput
                    name="pin_code"
                    label="PIN code"
                    value={form.pin_code}
                    onChange={(e) => {
                      const cleanPin = sanitizePinCodeInput(e.target.value);
                      updateField({ target: { name: 'pin_code', value: cleanPin } });
                    }}
                    placeholder="560038"
                    autoComplete="postal-code"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    disabled={submitting}
                    error={errors.pin_code}
                    inputClassName="bg-white/90"
                  />
                </div>

                <TextInput
                  name="gstin"
                  label="GSTIN (optional)"
                  value={form.gstin}
                  onChange={updateField}
                  placeholder="15-char GSTIN"
                  maxLength={15}
                  disabled={submitting}
                  error={errors.gstin}
                  inputClassName="bg-white/90"
                />

                <TextInput
                  name="license_number"
                  label="License number (optional)"
                  value={form.license_number}
                  onChange={(e) =>
                    updateField({
                      target: {
                        name: 'license_number',
                        value: sanitizeLicenseNumberInput(e.target.value),
                      },
                    })
                  }
                  placeholder="DL-KA-2026-104"
                  maxLength={80}
                  disabled={submitting}
                  error={errors.license_number}
                  inputClassName="bg-white/90"
                />
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setServerError('');
                    setStage('account');
                  }}
                  disabled={submitting}
                  aria-label="Go back"
                  title="Go back"
                  className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white/85 text-slate-700 shadow-2xs transition hover:bg-white hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-teal disabled:opacity-50"
                >
                  <Icon name="arrowLeft" className="h-4 w-4" />
                </button>
                <button
                  type="submit"
                  disabled={submitting || !isConfigured}
                  className="mc-btn-3d flex-1 rounded-xl bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-navy-soft disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? 'Creating workspace...' : 'Create Workspace'}
                </button>
              </div>
            </div>
          )}
        </form>
      )}
    </AuthShell>
  );
}
