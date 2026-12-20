import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import { TextInput, validateEmail } from '../../components/forms/index.js';
import { useAuth } from '../../hooks/useAuth.js';

export default function ForgotPasswordPage() {
  const { isConfigured, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [serverError, setServerError] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const emailErr = validateEmail(email);
    setError(emailErr);
    setServerError('');
    if (emailErr) return;

    setSubmitting(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setServerError(err.message || 'Unable to send reset instructions.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we will send a password recovery link."
      footer={
        <Link to="/login" className="font-semibold text-brand-teal hover:underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            If an account exists for <strong>{email}</strong>, a password reset link has been sent.
          </div>
          <Link
            to="/login"
            className="inline-flex w-full justify-center rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-navy/90"
          >
            Return to Sign In
          </Link>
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
            name="email"
            type="email"
            label="Account email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError('');
            }}
            placeholder="owner@pharmacy.com"
            autoComplete="email"
            required
            disabled={submitting || !isConfigured}
            error={error}
          />

          <button
            type="submit"
            disabled={submitting || !isConfigured}
            className="w-full rounded-lg bg-brand-navy px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Sending link...' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
