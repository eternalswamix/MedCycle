import { Link, useLocation } from 'react-router-dom';

export default function NotFoundPage() {
  const { pathname } = useLocation();

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
      <p className="text-sm font-semibold text-brand-teal">404</p>
      <h1 className="mt-1 text-xl font-semibold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-500">
        No route exists at{' '}
        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">
          {pathname}
        </code>
        .
      </p>
      <Link
        to="/dashboard"
        className="mt-6 inline-block rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90"
      >
        Back to Dashboard
      </Link>
    </div>
  );
}
