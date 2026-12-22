import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';
import { ALL_NAV_ITEMS } from '../../config/navigation.js';
import { useOrganization } from '../../hooks/useOrganization.js';
import { usePreferences } from '../../hooks/usePreferences.js';
import { prefetchRouteChunk } from '../../routes/prefetch.js';
import { getCachedGet } from '../../services/api.js';

export default function CommandPalette({
  isOpen,
  onClose,
  sidebarSide = 'left',
  onToggleSidebar,
  onToggleSidebarSide,
}) {
  const navigate = useNavigate();
  const { can, organization, stores, switchStore, store, isMultiStore } = useOrganization();
  const orgId = organization?.id;
  const storeId = store?.id;
  const { theme, toggleTheme } = usePreferences();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(() => {
    const pages = ALL_NAV_ITEMS.filter(
      (item) => !item.permission || can(item.permission)
    ).map((item) => ({
      id: `nav:${item.to}`,
      group: 'Navigate',
      label: item.label,
      subtitle: item.to,
      icon: item.icon,
      onSelect: () => navigate(item.to),
      onHover: () => prefetchRouteChunk(item.to),
    }));

    const settingsSections = [
      ...(can('store.view')
        ? [
            {
              id: 'settings:stores',
              group: 'Settings',
              label: isMultiStore ? 'Stores & Branches' : 'Store Details',
              subtitle: '/settings?tab=stores',
              icon: 'store',
              onSelect: () => navigate('/settings?tab=stores'),
              onHover: () => prefetchRouteChunk('/settings'),
            },
          ]
        : []),
      ...(can('team.view')
        ? [
            {
              id: 'settings:team',
              group: 'Settings',
              label: 'Team & Roles',
              subtitle: '/settings?tab=team',
              icon: 'users',
              onSelect: () => navigate('/settings?tab=team'),
              onHover: () => prefetchRouteChunk('/settings'),
            },
          ]
        : []),
      ...(isMultiStore && can('org.view')
        ? [
            {
              id: 'settings:organization',
              group: 'Settings',
              label: 'Organization Settings',
              subtitle: '/settings?tab=organization',
              icon: 'building',
              onSelect: () => navigate('/settings?tab=organization'),
              onHover: () => prefetchRouteChunk('/settings'),
            },
          ]
        : []),
    ];

    const branchItems =
      isMultiStore && stores.length > 1
        ? stores.map((s) => ({
            id: `store:${s.id}`,
            group: 'Switch Store',
            label: s.name,
            subtitle: s.id === storeId ? 'Current branch' : s.city || 'Branch',
            icon: 'store',
            onSelect: () => switchStore(s.id),
          }))
        : [];

    const layoutItems = [
      ...(onToggleSidebar
        ? [
            {
              id: 'layout:toggle-sidebar',
              group: 'Layout',
              label: 'Toggle Sidebar Open / Close',
              subtitle: 'Show or hide navigation drawer',
              icon: sidebarSide === 'right' ? 'panelRight' : 'panelLeft',
              onSelect: onToggleSidebar,
            },
          ]
        : []),
      ...(onToggleSidebarSide
        ? [
            {
              id: 'layout:dock-side',
              group: 'Layout',
              label:
                sidebarSide === 'right'
                  ? 'Dock Sidebar to Left Side'
                  : 'Dock Sidebar to Right Side',
              subtitle: `Currently docked ${sidebarSide}`,
              icon: sidebarSide === 'right' ? 'panelLeft' : 'panelRight',
              onSelect: onToggleSidebarSide,
            },
          ]
        : []),
      {
        id: 'layout:theme',
        group: 'Layout',
        label: theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        subtitle: `Current theme: ${theme}`,
        icon: theme === 'dark' ? 'sun' : 'moon',
        onSelect: toggleTheme,
      },
    ];

    const q = query.trim().toLowerCase();
    const cachedMeds = q && can('inventory.view') && orgId
      ? (getCachedGet('/medicines', orgId, storeId)?.data ?? [])
          .filter(
            (m) =>
              (m.name || '').toLowerCase().includes(q) ||
              (m.generic_name || '').toLowerCase().includes(q)
          )
          .slice(0, 5)
          .map((m) => ({
            id: `med:${m.id}`,
            group: 'Medicines',
            label: m.name,
            subtitle: `${m.generic_name || ''} · ${m.total_active_stock ?? 0} ${m.unit_type || 'units'} active`,
            icon: 'pill',
            onSelect: () => navigate('/inventory'),
            onHover: () => prefetchRouteChunk('/inventory'),
          }))
      : [];

    const cachedBatches = q && can('batch.view') && orgId
      ? (getCachedGet('/batches', orgId, storeId)?.data ?? [])
          .filter(
            (b) =>
              (b.batch_number || '').toLowerCase().includes(q) ||
              (b.medicine_name || '').toLowerCase().includes(q)
          )
          .slice(0, 5)
          .map((b) => ({
            id: `batch:${b.id}`,
            group: 'Batches',
            label: `${b.batch_number} · ${b.medicine_name}`,
            subtitle: `${b.quantity_remaining ?? 0} left · exp ${b.expiry_date}`,
            icon: 'batches',
            onSelect: () => navigate('/batches'),
            onHover: () => prefetchRouteChunk('/batches'),
          }))
      : [];

    const all = [...pages, ...settingsSections, ...branchItems, ...layoutItems];
    if (!q) return all;
    const matchedStatic = all.filter(
      (entry) =>
        entry.label.toLowerCase().includes(q) ||
        entry.group.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q)
    );
    return [...cachedMeds, ...cachedBatches, ...matchedStatic];
  }, [
    can,
    isMultiStore,
    navigate,
    onToggleSidebar,
    onToggleSidebarSide,
    orgId,
    query,
    sidebarSide,
    storeId,
    stores,
    switchStore,
    theme,
    toggleTheme,
  ]);

  const safeActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) =>
          items.length ? (idx - 1 + items.length) % items.length : 0
        );
      } else if (e.key === 'Enter' && items[safeActiveIndex]) {
        e.preventDefault();
        items[safeActiveIndex].onSelect();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, items, onClose, safeActiveIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/45 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0d1629]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to page or switch branch..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching pages or branches.
            </p>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === safeActiveIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => {
                    setActiveIndex(idx);
                    item.onHover?.();
                  }}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                    isSelected
                      ? 'bg-teal-50/90 text-brand-navy dark:bg-teal-500/15 dark:text-teal-200'
                      : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        isSelected
                          ? 'bg-brand-teal text-white'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      <Icon name={item.icon} className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.label}</p>
                      <p className="truncate text-[11px] text-slate-400">{item.subtitle}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
