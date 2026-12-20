import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import { TextInput, validateEmail, validateRequired } from '../../components/forms/index.js';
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
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname || '/dashboard';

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
      await signIn({ email, password });
      navigate(from, { replace: true });
    } catch (err) {
      setServerError(err.message || 'Unable to sign in. Verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Sign in to MediCycle AI"
      subtitle="Access your pharmacy inventory, batch risk alerts, and demand forecasts."
      footer={
        <>
          New to MediCycle AI?{' '}
          <Link to="/register" className="font-semibold text-brand-teal hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {!isConfigured && (
        <NoticeBanner variant="warning" title="Configuration required" className="mb-4">
          {configError || (
            <>
              Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
              <code>frontend/.env</code> to enable authentication.
            </>
          )}
        </NoticeBanner>
      )}

      {(serverError || authError || urlError) && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {serverError || authError || urlError}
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
          }}
          placeholder="pharmacist@clinic.com"
          autoComplete="email"
          required
          disabled={submitting || !isConfigured}
          error={fieldErrors.email}
        />

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="sr-only">Password</span>
          </div>
          <TextInput
            name="password"
            type="password"
            label="Password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setFieldErrors((prev) => ({ ...prev, password: '' }));
            }}
            placeholder="Enter your password"
            autoComplete="current-password"
            required
            disabled={submitting || !isConfigured}
            error={fieldErrors.password}
          />
          <div className="text-right">
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-brand-teal hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !isConfigured}
          className="w-full rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </AuthShell>
  );
}
