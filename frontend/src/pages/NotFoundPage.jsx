import { Link, useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '../config/navigation.js';

// Shown for any URL that does not match a route (the path="*" route in App.jsx).
export default function NotFoundPage() {
  const { pathname } = useLocation();

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-brand-navy/10 bg-white p-8 text-center shadow-sm">
      <p className="text-sm font-semibold text-brand-teal">404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-brand-navy">
        Page not found
      </h1>
      <p className="mt-2 text-sm text-brand-grey/80">
        There is no page at{' '}
        <code className="break-all rounded bg-brand-light px-1.5 py-0.5 text-xs text-brand-navy">
          {pathname}
        </code>
        .
      </p>

      <Link
        to="/dashboard"
        className="mt-6 inline-block rounded-lg bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
      >
        Back to Dashboard
      </Link>

      <div className="mt-6 border-t border-brand-navy/10 pt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-brand-grey/70">
          Or go to
        </p>
        <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="font-medium text-brand-teal underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-teal"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}