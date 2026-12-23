import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import FormField from './FormField.jsx';

export default function SearchableSelect({
  id: providedId,
  name,
  label,
  value = '',
  onChange,
  options = [],
  placeholder = 'Select an option...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matching results.',
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'combo'}-${generatedId}`;
  const listboxId = `${id}-listbox`;
  const containerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel || '').toLowerCase().includes(q)
    );
  }, [options, query]);

  const updateMenuPosition = useCallback(() => {
    const triggerEl = containerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const viewportW = window.innerWidth || document.documentElement.clientWidth;
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    const width = Math.min(rect.width, viewportW - 16);
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.max(140, Math.min(256, availableSpace - 58));

    setMenuPosition({
      left,
      width,
      top: openUpward ? undefined : rect.bottom + 6,
      bottom: openUpward ? viewportH - rect.top + 6 : undefined,
      listMaxHeight,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(event) {
      const inTrigger = containerRef.current?.contains(event.target);
      const inMenu = menuRef.current?.contains(event.target);
      if (!inTrigger && !inMenu) {
        setOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  function openDropdown() {
    if (disabled) return;
    const selectedIdx = options.findIndex((opt) => opt.value === value);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
    updateMenuPosition();
    setOpen(true);
  }

  function closeDropdown() {
    setOpen(false);
    setQuery('');
  }

  function selectOption(opt) {
    onChange?.({ target: { name, value: opt.value } });
    closeDropdown();
  }

  function handleKeyDown(event) {
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        openDropdown();
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeDropdown();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length ? (prev + 1) % filteredOptions.length : 0
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length
          ? (prev - 1 + filteredOptions.length) % filteredOptions.length
          : 0
      );
    } else if (event.key === 'Enter' && filteredOptions[activeIndex]) {
      event.preventDefault();
      selectOption(filteredOptions[activeIndex]);
    }
  }

  const dropdownMenu =
    open && menuPosition
      ? createPortal(
          <div
            ref={menuRef}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              left: `${menuPosition.left}px`,
              width: `${menuPosition.width}px`,
              top: menuPosition.top !== undefined ? `${menuPosition.top}px` : undefined,
              bottom: menuPosition.bottom !== undefined ? `${menuPosition.bottom}px` : undefined,
            }}
            className="z-[70] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#0d1629]"
          >
            <div className="border-b border-slate-100 p-2 dark:border-slate-800">
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-teal focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#091121] dark:text-slate-100 dark:focus:bg-[#0d1629]"
              />
            </div>

            <ul
              id={listboxId}
              role="listbox"
              style={{ maxHeight: `${menuPosition.listMaxHeight}px` }}
              className="overflow-y-auto py-1"
            >
              {filteredOptions.length === 0 ? (
                <li className="px-3 py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  {emptyText}
                </li>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === activeIndex;
                  return (
                    <li
                      key={opt.value}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectOption(opt)}
                      className={`cursor-pointer px-3 py-2 text-sm transition-colors ${
                        isSelected
                          ? 'bg-brand-teal/10 font-medium text-brand-navy dark:bg-teal-500/20 dark:text-teal-200'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 dark:bg-slate-800/80 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="block truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {opt.sublabel}
                        </span>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body
        )
      : null;

  return (
    <FormField
      id={id}
      label={label}
      required={required}
      error={error}
      hint={hint}
      className={className}
    >
      <div ref={containerRef} className="relative" onKeyDown={handleKeyDown}>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-haspopup="listbox"
          aria-invalid={Boolean(error)}
          disabled={disabled}
          onClick={() => (open ? closeDropdown() : openDropdown())}
          className={`flex h-[38px] w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-left text-sm shadow-xs transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-[#091121] dark:text-slate-100 ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
          }`}
        >
          <span className={`truncate ${selectedOption ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {dropdownMenu}
      </div>
    </FormField>
  );
}
