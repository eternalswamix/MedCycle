export default function FormField({
  id,
  label,
  required = false,
  error = '',
  hint = '',
  charCount,
  maxLength,
  className = '',
  children,
}) {
  const showCounter = typeof charCount === 'number' && typeof maxLength === 'number';

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-slate-800"
        >
          {label}
          {required && (
            <span className="ml-0.5 text-red-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {showCounter && (
          <span className="text-[11px] tabular-nums text-slate-400">
            {charCount}/{maxLength}
          </span>
        )}
      </div>

      {children}

      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
