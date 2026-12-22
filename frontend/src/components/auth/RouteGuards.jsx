import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { useOrganization } from '../../hooks/useOrganization.js';

function FullScreenSpinner({ message = 'Loading workspace...' }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4">
      <img
        src="/brand/pillsafe-icon.png"
        alt="Pill Safe"
        width={44}
        height={52}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        className="mb-4 h-12 w-auto object-contain"
      />
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-brand-teal" />
      <p className="mt-3 text-sm font-medium text-slate-600">{message}</p>
    </div>
  );
}

export function ProtectedRoute() {
  const location = useLocation();
  const { isAuthenticated, loading, workspaceLoading, hasWorkspace, needsOnboarding } = useAuth();

  if (loading || (isAuthenticated && !hasWorkspace && workspaceLoading)) {
    return <FullScreenSpinner message="Loading workspace..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (needsOnboarding && location.pathname !== '/onboarding' && location.pathname !== '/accept-invite') {
    return <Navigate to="/onboarding" replace />;
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const { isAuthenticated, loading, workspaceLoading, hasWorkspace, needsOnboarding, isPasswordRecovery } = useAuth();

  if (loading || (isAuthenticated && !hasWorkspace && workspaceLoading)) {
    return <FullScreenSpinner message="Checking session..." />;
  }

  if (isPasswordRecovery) {
    return <Navigate to="/reset-password" replace />;
  }

  if (isAuthenticated && hasWorkspace) {
    return <Navigate to={needsOnboarding ? '/onboarding' : '/dashboard'} replace />;
  }

  return <Outlet />;
}

export function PermissionRoute({ permission, children }) {
  const { can } = useOrganization();

  if (permission && !can(permission)) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <h1 className="text-lg font-semibold text-slate-900">Access Restricted</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your current role does not have permission to view this section. Contact an
          organization owner or administrator if you require access.
        </p>
      </div>
    );
  }

  return children;
}
