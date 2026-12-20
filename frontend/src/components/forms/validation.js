import { findCityEntry, findStateEntry, validatePinForState } from '../../config/indianCities.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_REGEX = /^[0-9+\-()\s]{7,20}$/;
export const PIN_CODE_REGEX = /^[1-9][0-9]{5}$/;
export const GSTIN_REGEX = /^[0-9A-Z]{15}$/;
const PLACE_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'&-]{1,99}$/;
const BLOCKED_PIN_CODES = new Set([
  '123456',
  '654321',
  '111111',
  '222222',
  '333333',
  '444444',
  '555555',
  '666666',
  '777777',
  '888888',
  '999999',
]);
const BLOCKED_PLACE_WORDS = new Set([
  'abc',
  'abcd',
  'admin',
  'asdf',
  'asdfg',
  'blabla',
  'city',
  'demo',
  'fake',
  'kuchbhi',
  'none',
  'null',
  'qwerty',
  'random',
  'sample',
  'state',
  'test',
  'testing',
  'unknown',
  'xyz',
]);

function hasJunkNamePattern(trimmed) {
  const lower = trimmed.toLowerCase();
  if (BLOCKED_PLACE_WORDS.has(lower)) return true;
  if (/(.)\1{2,}/i.test(lower)) return true;
  const tokens = lower.split(/[\s-]+/).filter(Boolean);
  for (const token of tokens) {
    if (token.length >= 4 && !/[aeiouy]/i.test(token)) return true;
  }
  return false;
}

export function validateCity(value, { required = true, state = '' } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? 'City is required.' : '';
  if (!PLACE_NAME_REGEX.test(trimmed)) {
    return 'City can only contain letters, spaces, dots, or hyphens.';
  }
  if (hasJunkNamePattern(trimmed)) {
    return 'Select a valid city from the suggestions.';
  }
  const entry = findCityEntry(trimmed);
  if (!entry) {
    return 'Select a valid city from the suggestions.';
  }
  if (state) {
    const canonicalState = findStateEntry(state);
    if (canonicalState && entry.state !== canonicalState) {
      return `${entry.city} belongs to ${entry.state}, not ${canonicalState}.`;
    }
  }
  return '';
}

export function validatePersonName(value, label = 'Full name') {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return `${label} is required.`;
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > 20) return `${label} cannot exceed 20 characters.`;
  if (!/^[A-Za-z][A-Za-z\s.'-]{1,19}$/.test(trimmed)) {
    return `${label} can only contain letters, spaces, dots, or hyphens.`;
  }
  return '';
}

export function validateStoreName(value, label = 'Store name') {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return `${label} is required.`;
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > 50) return `${label} cannot exceed 50 characters.`;
  return '';
}

export function validateAddress(value, label = 'Street address', { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 3) return `${label} must be at least 3 characters.`;
  if (trimmed.length > 70) return `${label} cannot exceed 70 characters.`;
  return '';
}

export function validateState(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? 'State is required.' : '';
  if (!PLACE_NAME_REGEX.test(trimmed) || hasJunkNamePattern(trimmed)) {
    return 'Select a valid state from the suggestions.';
  }
  if (!findStateEntry(trimmed)) {
    return 'Select a valid state from the suggestions.';
  }
  return '';
}

export function sanitizePinCodeInput(raw) {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 6);
}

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

export function sanitizePhoneInput(raw) {
  return String(raw ?? '').replace(/[^0-9+\-()\s]/g, '').slice(0, 18);
}

export function validatePhone(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'Phone number is required.' : '';
  if (!PHONE_REGEX.test(trimmed)) {
    return 'Enter a valid 10-digit mobile number (e.g. +91 98765 43210).';
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return 'Phone number must contain 10 to 15 digits.';
  }
  if (new Set(digits).size === 1 || digits === '1234567890' || digits === '0123456789') {
    return 'Enter a genuine phone number.';
  }
  const localTen =
    digits.length === 10
      ? digits
      : digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : null;
  if (localTen && !/^[6-9]/.test(localTen)) {
    return 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
  }
  return '';
}

export function validatePinCode(value, { required = true, state = '' } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'PIN code is required.' : '';
  if (!PIN_CODE_REGEX.test(trimmed)) {
    return 'Enter a valid 6-digit Indian PIN code.';
  }
  if (BLOCKED_PIN_CODES.has(trimmed) || /^(\d)\1{5}$/.test(trimmed)) {
    return 'Enter a genuine 6-digit PIN code.';
  }
  if (state) {
    const check = validatePinForState(trimmed, state);
    if (!check.valid) {
      return `PIN code does not match ${check.canonicalState}.`;
    }
  }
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
