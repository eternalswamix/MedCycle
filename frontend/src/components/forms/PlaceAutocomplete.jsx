import { useEffect, useId, useRef, useState } from 'react';
import FormField from './FormField.jsx';

/**
 * Shared accessible combobox input with keystroke sanitization and dropdown suggestions.
 * Used by CityInput and StateInput to avoid duplicating dropdown and keyboard handling.
 */
export default function PlaceAutocomplete({
  id: providedId,
  name,
  label,
  value = '',
  suggestions = [],
  emptyText = 'No matching results found.',
  placeholder = '',
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
  inputClassName = '',
  getItemKey,
  getItemPrimary,
  getItemSecondary,
  onResolveExact,
  onChange,
  onSelectItem,
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'place'}-${generatedId}`;
  const listboxId = `${id}-suggestions`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const containerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function handleInputChange(event) {
    const raw = String(event.target.value ?? '');
    const sanitized = raw
      .replace(/[^A-Za-z\s.'&-]/g, '')
      .replace(/^\s+/, '')
      .replace(/\s{2,}/g, ' ');

    onChange?.({ target: { name, value: sanitized } });
    setOpen(true);
    setActiveIndex(0);
  }

  function handlePick(item) {
    const primary = getItemPrimary(item);
    onChange?.({ target: { name, value: primary } });
    onSelectItem?.(item);
    setOpen(false);
  }

  function handleBlur() {
    const matched = onResolveExact?.(value);
    if (matched) {
      const primary = getItemPrimary(matched);
      if (primary !== value) {
        onChange?.({ target: { name, value: primary } });
      }
      onSelectItem?.(matched);
    }
  }

  function handleKeyDown(event) {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (event.key === 'Escape') {
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (suggestions.length ? (prev + 1) % suggestions.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        suggestions.length ? (prev - 1 + suggestions.length) % suggestions.length : 0
      );
    } else if (event.key === 'Enter' && suggestions[activeIndex]) {
      event.preventDefault();
      handlePick(suggestions[activeIndex]);
    }
  }

  return (
    <FormField
      id={id}
      label={label}
      required={required}
      error={error}
      hint={hint}
      className={className}
    >
      <div ref={containerRef} className="relative">
        <input
          id={id}
          name={name}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          value={value ?? ''}
          onChange={handleInputChange}
          onFocus={() => !disabled && setOpen(true)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          maxLength={100}
          required={required}
          disabled={disabled}
          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
          } ${inputClassName}`}
        />

        {open && !disabled && (
          <ul
            id={listboxId}
            role="listbox"
            className="absolute z-40 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg ring-1 ring-slate-900/5"
          >
            {suggestions.length === 0 ? (
              <li className="px-3 py-2 text-xs text-slate-500">{emptyText}</li>
            ) : (
              suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                const secondary = getItemSecondary?.(item);
                return (
                  <li key={getItemKey(item)} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePick(item);
                      }}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm transition ${
                        isActive
                          ? 'bg-teal-50 text-brand-navy'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate font-medium">{getItemPrimary(item)}</span>
                      {secondary && (
                        <span className="shrink-0 text-[11px] text-slate-400">{secondary}</span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    </FormField>
  );
}
