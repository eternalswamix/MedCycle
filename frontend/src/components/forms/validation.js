export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;
export const PIN_CODE_REGEX = /^[A-Za-z0-9\-\s]{4,12}$/;
export const GSTIN_REGEX = /^[0-9A-Z]{15}$/;

export function validateRequired(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return `${label} is required.`;
  }
  return '';
}

export function validateEmail(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'Email address is required.' : '';
  if (trimmed.length > 150) return 'Email address cannot exceed 150 characters.';
  if (!EMAIL_REGEX.test(trimmed)) return 'Enter a valid email address.';
  return '';
}

export function validatePassword(value, { minLength = 8 } = {}) {
  const raw = String(value ?? '');
  if (!raw) return 'Password is required.';
  if (raw.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  if (!/[A-Za-z]/.test(raw) || !/[0-9]/.test(raw)) {
    return 'Password must include at least one letter and one number.';
  }
  return '';
}

export function validatePhone(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'Phone number is required.' : '';
  if (!PHONE_REGEX.test(trimmed)) return 'Enter a valid phone number (7–20 digits).';
  return '';
}

export function validatePinCode(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'PIN code is required.' : '';
  if (!PIN_CODE_REGEX.test(trimmed)) return 'Enter a valid PIN / postal code.';
  return '';
}

export function validateGstin(value) {
  const trimmed = String(value ?? '').trim().toUpperCase();
  if (!trimmed) return '';
  if (!GSTIN_REGEX.test(trimmed)) {
    return 'GSTIN must be a valid 15-character alphanumeric code.';
  }
  return '';
}

export function validateNumberField(
  value,
  label,
  { required = true, integer = false, min, max } = {}
) {
  const raw = String(value ?? '').trim();
  if (!raw) return required ? `${label} is required.` : '';
  const num = Number(raw);
  if (!Number.isFinite(num)) return `${label} must be a valid number.`;
  if (integer && !Number.isInteger(num)) {
    return `${label} must be a whole number (no decimals).`;
  }
  if (min !== undefined && num < min) {
    return `${label} must be at least ${min}.`;
  }
  if (max !== undefined && num > max) {
    return `${label} cannot exceed ${max}.`;
  }
  return '';
}

export function validateExpiryAfterManufacture(manufactureDate, expiryDate) {
  if (!expiryDate) return 'Expiry date is required.';
  if (manufactureDate && expiryDate <= manufactureDate) {
    return 'Expiry date must be later than manufacture date.';
  }
  return '';
}
