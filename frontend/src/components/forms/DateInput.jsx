import { useId } from 'react';
import FormField from './FormField.jsx';

export default function DateInput({
  id: providedId,
  name,
  label,
  value = '',
  onChange,
  onBlur,
  min,
  max,
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'date'}-${generatedId}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <FormField
      id={id}
      label={label}
      required={required}
      error={error}
      hint={hint}
      className={className}
    >
      <input
        id={id}
        name={name}
        type="date"
        value={value ?? ''}
        onChange={onChange}
        onBlur={onBlur}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${
          error
            ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
            : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
        }`}
      />
    </FormField>
  );
}
