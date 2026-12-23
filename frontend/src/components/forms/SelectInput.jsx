import { useId } from 'react';
import FormField from './FormField.jsx';

export default function SelectInput({
  id: providedId,
  name,
  label,
  value = '',
  onChange,
  options = [],
  placeholder = '',
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'select'}-${generatedId}`;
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
      <select
        id={id}
        name={name}
        value={value ?? ''}
        onChange={onChange}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`h-[38px] w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-[#091121] dark:text-slate-100 ${
          error
            ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
            : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
        }`}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((opt) => {
          const optValue = typeof opt === 'string' ? opt : opt.value;
          const optLabel = typeof opt === 'string' ? opt : opt.label;
          return (
            <option key={optValue} value={optValue}>
              {optLabel}
            </option>
          );
        })}
      </select>
    </FormField>
  );
}
