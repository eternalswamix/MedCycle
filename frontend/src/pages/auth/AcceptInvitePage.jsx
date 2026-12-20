import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AuthShell from '../../components/auth/AuthShell.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { apiRequest } from '../../services/api.js';

export default function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, refreshWorkspace } = useAuth();
  const token = searchParams.get('token') || '';

  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isAuthenticated || !token) return undefined;
    let active = true;

    async function accept() {
      setStatus('loading');
      try {
        await apiRequest('/team/invitations/accept', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        await refreshWorkspace();
        if (active) {
          setStatus('success');
          setTimeout(() => navigate('/dashboard', { replace: true }), 1000);
        }
      } catch (err) {
        if (active) {
          setStatus('error');
          setMessage(err.message);
        }
      }
    }

    accept();
    return () => {
      active = false;
    };
  }, [isAuthenticated, token, navigate, refreshWorkspace]);

  return (
    <AuthShell title="Team Invitation" subtitle="Join an organization on MediCycle AI.">
      {!token ? (
        <p className="text-sm text-red-600">No invitation token was provided in the link.</p>
      ) : !isAuthenticated ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Sign in or register using the invited email address to accept this invitation.
          </p>
          <div className="flex gap-3">
            <Link
              to="/login"
              className="flex-1 rounded-lg bg-brand-navy px-4 py-2 text-center text-sm font-semibold text-white"
            >
              Sign in
            </Link>
            <Link
              to="/register"
              className="flex-1 rounded-lg border border-slate-300 px-4 py-2 text-center text-sm font-semibold text-slate-700"
            >
              Register
            </Link>
          </div>
        </div>
      ) : status === 'loading' ? (
        <p className="text-sm text-slate-600">Accepting invitation...</p>
      ) : status === 'success' ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Invitation accepted. Redirecting to dashboard...
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {message || 'Unable to accept invitation.'}
          </div>
          <Link to="/dashboard" className="text-sm font-medium text-brand-teal hover:underline">
            Go to Dashboard
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
