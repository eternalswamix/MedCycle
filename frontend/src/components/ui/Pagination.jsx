import { PAGE_SIZE_OPTIONS } from '../../hooks/usePagination.js';
import Icon from './Icon.jsx';

/**
 * Generates compact page items with ellipsis for smart pagination,
 * always keeping first, last, and adjacent pages around the current page.
 */
function buildPageSequence(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const pages = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) {
    pages.push('ellipsis-left');
  }

  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }

  if (right < totalPages - 1) {
    pages.push('ellipsis-right');
  }

  pages.push(totalPages);
  return pages;
}

export default function Pagination({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = 'items',
  className = '',
}) {
  if (!totalItems || totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, currentPage * pageSize);
  const sequence = buildPageSequence(currentPage, totalPages);

  return (
    <div
      className={`flex flex-col gap-3 border-t border-blue-100/80 bg-slate-50/75 px-5 py-3.5 text-xs text-slate-600 dark:border-slate-800/80 dark:bg-[#08101e] dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
        <p className="tabular-nums text-slate-600 dark:text-slate-400">
          Showing{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {startItem}–{endItem}
          </span>{' '}
          of{' '}
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {totalItems.toLocaleString('en-IN')}
          </span>{' '}
          {itemLabel}
        </p>

        <div
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs dark:border-slate-700 dark:bg-slate-800"
          role="group"
          aria-label="Rows per page"
        >
          <span className="px-2 text-[11px] font-medium text-slate-400 dark:text-slate-400">
            Show
          </span>
          {PAGE_SIZE_OPTIONS.map((size) => {
            const active = pageSize === size;
            return (
              <button
                key={size}
                type="button"
                onClick={() => onPageSizeChange(size)}
                aria-pressed={active}
                className={`rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {size}
              </button>
            );
          })}
        </div>
      </div>

      {totalPages > 1 && (
        <nav
          aria-label="Pagination"
          className="flex flex-wrap items-center justify-end gap-1"
        >
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1}
            aria-label="Previous page"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Icon name="arrowLeft" className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <div className="flex items-center gap-1">
            {sequence.map((entry) => {
              if (typeof entry !== 'number') {
                return (
                  <span
                    key={entry}
                    className="inline-flex h-8 w-6 items-center justify-center text-slate-400 select-none"
                    aria-hidden="true"
                  >
                    …
                  </span>
                );
              }
              const isCurrent = entry === currentPage;
              return (
                <button
                  key={entry}
                  type="button"
                  onClick={() => onPageChange(entry)}
                  aria-current={isCurrent ? 'page' : undefined}
                  aria-label={`Page ${entry}`}
                  className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-xl px-2 text-xs font-semibold tabular-nums transition ${
                    isCurrent
                      ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-sm shadow-blue-600/20'
                      : 'border border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {entry}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
            aria-label="Next page"
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700 disabled:pointer-events-none disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span className="hidden sm:inline">Next</span>
            <Icon name="arrowRight" className="h-3.5 w-3.5" />
          </button>
        </nav>
      )}
    </div>
  );
}
