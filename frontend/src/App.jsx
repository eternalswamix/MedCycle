import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import {
  PermissionRoute,
  ProtectedRoute,
  PublicOnlyRoute,
} from './components/auth/RouteGuards.jsx';
import Layout from './components/layout/Layout.jsx';
import { PageSkeleton } from './components/ui/Skeleton.jsx';
import LoginPage from './pages/auth/LoginPage.jsx';
import RegisterPage from './pages/auth/RegisterPage.jsx';
import { ROUTE_IMPORTERS } from './routes/prefetch.js';

const AcceptInvitePage = lazy(() => import('./pages/auth/AcceptInvitePage.jsx'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage.jsx'));
const OnboardingPage = lazy(() => import('./pages/auth/OnboardingPage.jsx'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage.jsx'));

const DashboardPage = lazy(ROUTE_IMPORTERS['/dashboard']);
const InventoryPage = lazy(ROUTE_IMPORTERS['/inventory']);
const BatchesPage = lazy(ROUTE_IMPORTERS['/batches']);
const RiskAlertsPage = lazy(ROUTE_IMPORTERS['/risk-alerts']);
const ForecastPage = lazy(ROUTE_IMPORTERS['/forecast']);
const ReportsPage = lazy(ROUTE_IMPORTERS['/reports']);
const ProfilePage = lazy(ROUTE_IMPORTERS['/profile']);
const SettingsPage = lazy(ROUTE_IMPORTERS['/settings']);
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));

function AuthFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-teal border-t-transparent" />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/forgot-password"
          element={
            <Suspense fallback={<AuthFallback />}>
              <ForgotPasswordPage />
            </Suspense>
          }
        />
      </Route>

      <Route
        path="/reset-password"
        element={
          <Suspense fallback={<AuthFallback />}>
            <ResetPasswordPage />
          </Suspense>
        }
      />
      <Route
        path="/accept-invite"
        element={
          <Suspense fallback={<AuthFallback />}>
            <AcceptInvitePage />
          </Suspense>
        }
      />

      <Route element={<ProtectedRoute />}>
        <Route
          path="/onboarding"
          element={
            <Suspense fallback={<AuthFallback />}>
              <OnboardingPage />
            </Suspense>
          }
        />

        <Route element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route
            path="dashboard"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route
            path="inventory"
            element={
              <PermissionRoute permission="inventory.view">
                <Suspense fallback={<PageSkeleton />}>
                  <InventoryPage />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="batches"
            element={
              <PermissionRoute permission="batch.view">
                <Suspense fallback={<PageSkeleton />}>
                  <BatchesPage />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="risk-alerts"
            element={
              <PermissionRoute permission="risk.view">
                <Suspense fallback={<PageSkeleton />}>
                  <RiskAlertsPage />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="forecast"
            element={
              <PermissionRoute permission="forecast.view">
                <Suspense fallback={<PageSkeleton />}>
                  <ForecastPage />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="reports"
            element={
              <PermissionRoute permission="inventory.view">
                <Suspense fallback={<PageSkeleton />}>
                  <ReportsPage />
                </Suspense>
              </PermissionRoute>
            }
          />
          <Route
            path="settings/organization"
            element={<Navigate to="/settings?tab=organization" replace />}
          />
          <Route
            path="settings/stores"
            element={<Navigate to="/settings?tab=stores" replace />}
          />
          <Route
            path="settings/team"
            element={<Navigate to="/settings?tab=team" replace />}
          />
          <Route
            path="profile"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <ProfilePage />
              </Suspense>
            }
          />
          <Route
            path="settings"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SettingsPage />
              </Suspense>
            }
          />
          <Route
            path="*"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <NotFoundPage />
              </Suspense>
            }
          />
        </Route>
      </Route>
    </Routes>
  );
}
