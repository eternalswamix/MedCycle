import { useId } from 'react';
import FormField from './FormField.jsx';

export default function TextInput({
  id: providedId,
  name,
  label,
  type = 'text',
  value = '',
  onChange,
  onBlur,
  placeholder = '',
  autoComplete,
  maxLength = 150,
  showCharCount = false,
  required = false,
  disabled = false,
  readOnly = false,
  error = '',
  hint = '',
  endAdornment = null,
  className = '',
  inputClassName = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'field'}-${generatedId}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <FormField
      id={id}
      label={label}
      required={required}
      error={error}
      hint={hint}
      charCount={showCharCount ? String(value ?? '').length : undefined}
      maxLength={showCharCount ? maxLength : undefined}
      className={className}
    >
      <div className="relative">
        <input
          id={id}
          name={name}
          type={type}
          value={value ?? ''}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          maxLength={maxLength}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${
            endAdornment ? 'pr-10' : ''
          } ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-brand-teal focus:ring-brand-teal/20'
          } ${inputClassName}`}
        />
        {endAdornment && (
          <div className="absolute inset-y-0 right-0 flex items-center pr-2.5">
            {endAdornment}
          </div>
        )}
      </div>
    </FormField>
  );
}
