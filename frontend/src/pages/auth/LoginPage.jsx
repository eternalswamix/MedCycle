import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import { TextInput, validateEmail, validateRequired } from '../../components/forms/index.js';
import Icon from '../../components/ui/Icon.jsx';
import NoticeBanner from '../../components/ui/NoticeBanner.jsx';
import { useAuth } from '../../hooks/useAuth.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isConfigured, configError, signIn, authError } = useAuth();

  const [urlError] = useState(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return (
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      ''
    );
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname || '/dashboard';
  const displayedError = serverError || authError || urlError;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const errors = {
      email: validateEmail(email),
      password: validateRequired(password, 'Password'),
    };
    setFieldErrors(errors);
    setServerError('');

    if (errors.email || errors.password) return;

    setSubmitting(true);
    try {
      await signIn({ email: email.trim().toLowerCase(), password });
      navigate(from, { replace: true });
    } catch (err) {
      setServerError(err.message || 'Unable to sign in. Verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      split
      title="Sign in"
      subtitle="Enter your credentials to open Pill Safe."
      asideTitle="Precision pharmacy inventory."
      asideSubtitle="Clear visibility across stock batches, expiries, and branches."
      asideContent={
        <div className="space-y-3">
          {[
            {
              icon: 'batches',
              title: 'Expiry & Batch Control',
              detail: 'Spot nearing-expiry stock early and rotate batches cleanly.',
            },
            {
              icon: 'forecast',
              title: 'Smart Demand Outlook',
              detail: 'Understand daily dispensing pace before stockouts happen.',
            },
            {
              icon: 'store',
              title: 'Unified Store Access',
              detail: 'Manage a single pharmacy or coordinate branches effortlessly.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex items-start gap-3 rounded-2xl border border-white/12 bg-white/[0.05] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-sm"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-teal/20 text-teal-200">
                <Icon name={item.icon} className="h-4 w-4" />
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
          New to Pill Safe?{' '}
          <Link
            to="/register"
            className="font-semibold text-brand-teal transition hover:text-teal-700 hover:underline"
          >
            Create workspace
          </Link>
        </>
      }
    >
      {!isConfigured && (
        <NoticeBanner variant="warning" title="Configuration required" className="mb-5">
          {configError || (
            <>
              Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
              <code>frontend/.env</code> to enable authentication.
            </>
          )}
        </NoticeBanner>
      )}

      {displayedError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-3 text-sm text-red-700"
        >
          <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
          <span>{displayedError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <TextInput
          name="email"
          type="email"
          label="Email address"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setFieldErrors((prev) => ({ ...prev, email: '' }));
            setServerError('');
          }}
          placeholder="you@pharmacy.com"
          autoComplete="email"
          required
          disabled={submitting || !isConfigured}
          error={fieldErrors.email}
          inputClassName="bg-white/90 py-2.5"
        />

        <div className="space-y-1.5">
          <TextInput
            name="password"
            type={showPassword ? 'text' : 'password'}
            label="Password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setFieldErrors((prev) => ({ ...prev, password: '' }));
              setServerError('');
            }}
            placeholder="Enter your password"
            autoComplete="current-password"
            required
            disabled={submitting || !isConfigured}
            error={fieldErrors.password}
            inputClassName="bg-white/90 py-2.5"
            endAdornment={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                disabled={submitting || !isConfigured}
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-brand-teal disabled:opacity-40"
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} className="h-4 w-4" />
              </button>
            }
          />
          <div className="flex items-center justify-end">
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-brand-teal transition hover:text-teal-700 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !isConfigured}
          className="mc-btn-3d group inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-navy-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? (
            <>
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
              />
              <span>Signing in...</span>
            </>
          ) : (
            <>
              <span>Sign in</span>
              <Icon
                name="arrowRight"
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
              />
            </>
          )}
        </button>
      </form>
    </AuthShell>
  );
}
