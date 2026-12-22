import { useCallback, useMemo, useState } from 'react';

export const PAGE_SIZE_OPTIONS = [10, 20, 50];

/**
 * Client-side pagination state helper locked to 10 / 20 / 50 limits.
 * Automatically clamps the active page whenever the filtered list shrinks.
 */
export function usePagination(items = [], initialPageSize = 10) {
  const normalizedInitial = PAGE_SIZE_OPTIONS.includes(initialPageSize) ? initialPageSize : 10;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(normalizedInitial);

  const safeList = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const totalItems = safeList.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const paginatedItems = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return safeList.slice(startIdx, startIdx + pageSize);
  }, [safeList, safePage, pageSize]);

  const setPageSize = useCallback((nextSize) => {
    const validSize = PAGE_SIZE_OPTIONS.includes(nextSize) ? nextSize : 10;
    setPageSizeState(validSize);
    setPage(1);
  }, []);

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    paginatedItems,
    startItem,
    endItem,
  };
}
