import { useId } from 'react';
import FormField from './FormField.jsx';

export default function NumberInput({
  id: providedId,
  name,
  label,
  value = '',
  onChange,
  onBlur,
  integerOnly = false,
  min = 0,
  max,
  step,
  prefix = '',
  suffix = '',
  placeholder = '',
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'num'}-${generatedId}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const resolvedStep = step ?? (integerOnly ? '1' : '0.01');

  function handleKeyDown(event) {
    // Reject scientific notation or invalid signs/decimals before browser submits junk
    if (event.key === 'e' || event.key === 'E' || event.key === '+') {
      event.preventDefault();
    }
    if (min !== undefined && min >= 0 && event.key === '-') {
      event.preventDefault();
    }
    if (integerOnly && event.key === '.') {
      event.preventDefault();
    }
  }

  function handleChange(event) {
    const raw = event.target.value;
    if (raw === '') {
      onChange?.(event);
      return;
    }
    if (integerOnly && !/^\d+$/.test(raw) && !(min < 0 && /^-?\d+$/.test(raw))) {
      return;
    }
    onChange?.(event);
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
      <div className="relative flex items-center">
        {prefix && (
          <span className="pointer-events-none absolute left-3 text-sm font-medium text-slate-500">
            {prefix}
          </span>
        )}
        <input
          id={id}
          name={name}
          type="number"
          inputMode={integerOnly ? 'numeric' : 'decimal'}
          value={value ?? ''}
          onChange={handleChange}
          onBlur={onBlur}
          onKeyDown={handleKeyDown}
          onWheel={(event) => event.currentTarget.blur()}
          min={min}
          max={max}
          step={resolvedStep}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`w-full rounded-lg border bg-white py-2 text-sm tabular-nums text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${
            prefix ? 'pl-8' : 'pl-3'
          } ${suffix ? 'pr-16' : 'pr-3'} ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
          }`}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 text-xs font-medium text-slate-500">
            {suffix}
          </span>
        )}
      </div>
    </FormField>
  );
}
