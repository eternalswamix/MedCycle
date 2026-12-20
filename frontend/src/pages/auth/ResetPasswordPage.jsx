import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import { TextInput, validatePassword } from '../../components/forms/index.js';
import { useAuth } from '../../hooks/useAuth.js';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { updatePassword, isAuthenticated, loading } = useAuth();
  const [urlError] = useState(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return (
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      ''
    );
  });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const passErr = validatePassword(password);
    const confirmErr =
      password !== confirmPassword ? 'Passwords do not match.' : '';
    setErrors({ password: passErr, confirmPassword: confirmErr });
    setServerError('');

    if (passErr || confirmErr) return;

    setSubmitting(true);
    try {
      await updatePassword(password);
      setDone(true);
      setTimeout(() => navigate('/dashboard', { replace: true }), 1200);
    } catch (err) {
      setServerError(err.message || 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose a strong password for your MediCycle AI account."
      footer={
        <Link to="/login" className="font-semibold text-brand-teal hover:underline">
          Back to sign in
        </Link>
      }
    >
      {loading ? (
        <p className="text-sm text-slate-500">Verifying recovery link...</p>
      ) : urlError ? (
        <div className="space-y-4">
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            {urlError}
          </div>
          <Link
            to="/forgot-password"
            className="inline-flex w-full justify-center rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white"
          >
            Request a new reset link
          </Link>
        </div>
      ) : !isAuthenticated ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Open this page from the password recovery link sent to your email to reset your password.
          </p>
          <Link
            to="/forgot-password"
            className="inline-flex w-full justify-center rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white"
          >
            Request a new reset link
          </Link>
        </div>
      ) : done ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Password updated successfully. Redirecting to dashboard...
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {serverError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {serverError}
            </div>
          )}

          <TextInput
            name="password"
            type="password"
            label="New password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setErrors((prev) => ({ ...prev, password: '' }));
            }}
            autoComplete="new-password"
            required
            disabled={submitting}
            error={errors.password}
          />

          <TextInput
            name="confirmPassword"
            type="password"
            label="Confirm new password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              setErrors((prev) => ({ ...prev, confirmPassword: '' }));
            }}
            autoComplete="new-password"
            required
            disabled={submitting}
            error={errors.confirmPassword}
          />

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Updating password...' : 'Update password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
