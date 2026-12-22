import { useId, useState } from 'react';
import FormField from './FormField.jsx';
import {
  COUNTRY_CODES,
  formatPhoneWithCode,
  parsePhoneParts,
  sanitizeLocalPhoneInput,
} from './validation.js';

export default function PhoneInput({
  id: providedId,
  name = 'phone',
  label = 'Phone number',
  value = '',
  onChange,
  onBlur,
  placeholder = '9876543210',
  autoComplete = 'tel-national',
  required = false,
  disabled = false,
  error = '',
  hint = '',
  className = '',
  inputClassName = '',
}) {
  const generatedId = useId();
  const id = providedId || `${name || 'phone'}-${generatedId}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  const [preferredCode, setPreferredCode] = useState('+91');
  const { countryCode, localNumber } = parsePhoneParts(value, preferredCode);

  const hasCustomCode = !COUNTRY_CODES.some((entry) => entry.code === countryCode);
  const codeOptions = hasCustomCode
    ? [{ code: countryCode, country: countryCode, label: countryCode }, ...COUNTRY_CODES]
    : COUNTRY_CODES;

  function emitChange(nextValue) {
    if (typeof onChange === 'function') {
      onChange(nextValue);
    }
  }

  function handleCodeChange(event) {
    const nextCode = event.target.value;
    setPreferredCode(nextCode);
    if (localNumber) {
      emitChange(formatPhoneWithCode(nextCode, localNumber));
    }
  }

  function handleNumberChange(event) {
    const digits = sanitizeLocalPhoneInput(event.target.value);
    if (!digits) {
      emitChange('');
      return;
    }
    emitChange(formatPhoneWithCode(countryCode, digits));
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
      <div
        className={`flex w-full overflow-hidden rounded-lg border bg-white shadow-xs transition focus-within:ring-2 dark:bg-slate-800 ${
          disabled ? 'cursor-not-allowed bg-slate-50 opacity-75 dark:bg-slate-900' : ''
        } ${
          error
            ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-200'
            : 'border-slate-300 focus-within:border-brand-teal focus-within:ring-brand-teal/20 dark:border-slate-700'
        } ${inputClassName}`}
      >
        <select
          aria-label="Country code"
          value={countryCode}
          onChange={handleCodeChange}
          disabled={disabled}
          className="shrink-0 border-r border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 focus:outline-none disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          {codeOptions.map((item) => (
            <option key={item.code} value={item.code}>
              {item.country} {item.code}
            </option>
          ))}
        </select>

        <div className="relative flex flex-1 items-center">
          <input
            id={id}
            name={name}
            type="tel"
            inputMode="numeric"
            value={localNumber}
            onChange={handleNumberChange}
            onBlur={onBlur}
            placeholder={placeholder}
            autoComplete={autoComplete}
            maxLength={10}
            required={required}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            className="w-full bg-transparent px-3 py-2 pr-12 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed disabled:text-slate-500 dark:text-slate-100"
          />
          <span
            className="pointer-events-none absolute right-2.5 text-[11px] font-medium tabular-nums text-slate-400"
            aria-hidden="true"
          >
            {localNumber.length}/10
          </span>
        </div>
      </div>
    </FormField>
  );
}
