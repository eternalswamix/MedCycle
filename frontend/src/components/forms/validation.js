import { findCityEntry, findStateEntry, validatePinForState } from '../../config/indianCities.js';

export const COUNTRY_CODES = [
  { code: '+91', country: 'IN', label: 'India (+91)' },
  { code: '+1', country: 'US', label: 'US / Canada (+1)' },
  { code: '+44', country: 'UK', label: 'United Kingdom (+44)' },
  { code: '+971', country: 'AE', label: 'UAE (+971)' },
  { code: '+65', country: 'SG', label: 'Singapore (+65)' },
  { code: '+61', country: 'AU', label: 'Australia (+61)' },
  { code: '+977', country: 'NP', label: 'Nepal (+977)' },
  { code: '+880', country: 'BD', label: 'Bangladesh (+880)' },
  { code: '+94', country: 'LK', label: 'Sri Lanka (+94)' },
  { code: '+966', country: 'SA', label: 'Saudi Arabia (+966)' },
  { code: '+974', country: 'QA', label: 'Qatar (+974)' },
  { code: '+49', country: 'DE', label: 'Germany (+49)' },
  { code: '+33', country: 'FR', label: 'France (+33)' },
  { code: '+81', country: 'JP', label: 'Japan (+81)' },
];

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_REGEX = /^[0-9+\-()\s]{7,25}$/;
export const PIN_CODE_REGEX = /^[1-9][0-9]{5}$/;
export const GSTIN_REGEX = /^[0-9A-Z]{15}$/;
const BUSINESS_NAME_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9\s.'-]*[A-Za-z0-9.])?$/;
const STORE_CODE_REGEX = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const LICENSE_NUMBER_REGEX = /^[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)*$/;
const STREET_ADDRESS_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s,.'/-]*$/;
const MEDICINE_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s.'()+-]*$/;
const GENERIC_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s.'()+/,-]*$/;
const STRENGTH_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s./%+-]*$/;
const CATEGORY_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s&./-]*$/;
const BATCH_NUMBER_REGEX = /^[A-Za-z0-9]+(?:[/-][A-Za-z0-9]+)*$/;
const CHANNEL_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s./'-]*$/;
const NOTES_TEXT_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s.,'/:()-]*$/;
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

export function validateBusinessName(value, label = 'Name', { required = true, maxLength = 50 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!BUSINESS_NAME_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, dots, hyphens, or apostrophes (no special characters).`;
  }
  if (/[.'-]{2,}/.test(trimmed)) {
    return `${label} cannot contain consecutive punctuation.`;
  }
  return '';
}

export function validateStoreName(value, label = 'Store name') {
  return validateBusinessName(value, label, { required: true, maxLength: 50 });
}

export function validateOrganizationName(value, label = 'Organization name') {
  return validateBusinessName(value, label, { required: true, maxLength: 150 });
}

export function sanitizeStoreCodeInput(raw) {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9-]/g, '')
    .toUpperCase()
    .slice(0, 40);
}

export function validateStoreCode(value, label = 'Store code', { required = false } = {}) {
  const trimmed = String(value ?? '').trim().toUpperCase();
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > 40) return `${label} cannot exceed 40 characters.`;
  if (!STORE_CODE_REGEX.test(trimmed)) {
    return `${label} can only contain letters, numbers, and hyphens (e.g. BLR-02).`;
  }
  return '';
}

export function sanitizeLicenseNumberInput(raw) {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9/-]/g, '')
    .toUpperCase()
    .slice(0, 80);
}

export function validateLicenseNumber(value, label = 'License number', { required = false } = {}) {
  const trimmed = String(value ?? '').trim().toUpperCase();
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 3) return `${label} must be at least 3 characters.`;
  if (trimmed.length > 80) return `${label} cannot exceed 80 characters.`;
  if (!LICENSE_NUMBER_REGEX.test(trimmed)) {
    return `${label} can only contain letters, numbers, hyphens (-), and slashes (/) (no special characters).`;
  }
  return '';
}

export function validateAddress(value, label = 'Street address', { required = true } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 3) return `${label} must be at least 3 characters.`;
  if (trimmed.length > 70) return `${label} cannot exceed 70 characters.`;
  if (!STREET_ADDRESS_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, commas, dots, hyphens, apostrophes, or slashes (no special characters).`;
  }
  if (/[.,/'-]{2,}/.test(trimmed)) {
    return `${label} cannot contain consecutive punctuation.`;
  }
  return '';
}

export function validateMedicineName(value, label = 'Medicine name', { required = true, maxLength = 150 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!MEDICINE_NAME_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, dots, hyphens, pluses, apostrophes, or parentheses (no special characters).`;
  }
  return '';
}

export function validateGenericName(value, label = 'Generic name', { required = true, maxLength = 150 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!GENERIC_NAME_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, and standard salt separators (+ / - , . parentheses; no special characters).`;
  }
  return '';
}

export function validateStrength(value, label = 'Strength', { required = true, maxLength = 50 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!STRENGTH_REGEX.test(trimmed) || !/[A-Za-z0-9]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, dots, slashes, %, +, or - (no special characters).`;
  }
  return '';
}

export function validateCategory(value, label = 'Category', { required = false, maxLength = 60 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!CATEGORY_NAME_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, &, ., -, or / (no special characters).`;
  }
  return '';
}

export function sanitizeBatchNumberInput(raw) {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9/-]/g, '')
    .toUpperCase()
    .slice(0, 80);
}

export function validateBatchNumber(value, label = 'Batch number', { required = true } = {}) {
  const trimmed = String(value ?? '').trim().toUpperCase();
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length > 80) return `${label} cannot exceed 80 characters.`;
  if (!BATCH_NUMBER_REGEX.test(trimmed)) {
    return `${label} can only contain letters, numbers, hyphens (-), and slashes (/) (no spaces or special characters).`;
  }
  return '';
}

export function validateSupplierName(value, label = 'Supplier name') {
  return validateBusinessName(value, label, { required: false, maxLength: 120 });
}

export function validateChannelName(value, label = 'Channel / Ward', { required = false, maxLength = 80 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length < 2) return `${label} must be at least 2 characters.`;
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!CHANNEL_NAME_REGEX.test(trimmed) || !/[A-Za-z]/.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, hyphens, slashes, dots, or apostrophes (no special characters).`;
  }
  return '';
}

export function validateNotesText(value, label = 'Notes', { required = false, maxLength = 500 } = {}) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return required ? `${label} is required.` : '';
  if (trimmed.length > maxLength) return `${label} cannot exceed ${maxLength} characters.`;
  if (!NOTES_TEXT_REGEX.test(trimmed)) {
    return `${label} can only contain letters, numbers, spaces, and basic punctuation (. , - / : ' parentheses; no special characters).`;
  }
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

const DIAL_CODES_LONGEST_FIRST = [...COUNTRY_CODES]
  .map((entry) => entry.code.slice(1))
  .sort((a, b) => b.length - a.length);

export function parsePhoneParts(raw, defaultCode = '+91') {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { countryCode: defaultCode || '+91', localNumber: '' };
  }
  if (trimmed.startsWith('+')) {
    const sepMatch = trimmed.match(/^\+(\d{1,3})[\s-]+(.*)$/);
    if (sepMatch) {
      return {
        countryCode: `+${sepMatch[1]}`,
        localNumber: sepMatch[2].replace(/\D/g, '').slice(0, 10),
      };
    }
    const allDigits = trimmed.replace(/\D/g, '');
    const matchedCc = DIAL_CODES_LONGEST_FIRST.find((cc) => allDigits.startsWith(cc));
    if (matchedCc) {
      return {
        countryCode: `+${matchedCc}`,
        localNumber: allDigits.slice(matchedCc.length, matchedCc.length + 10),
      };
    }
  }
  return {
    countryCode: defaultCode || '+91',
    localNumber: trimmed.replace(/\D/g, '').slice(0, 10),
  };
}

export function formatPhoneWithCode(countryCode, localNumber) {
  const digits = String(localNumber ?? '').replace(/\D/g, '').slice(0, 10);
  if (!digits) return '';
  const cc = countryCode && String(countryCode).startsWith('+') ? countryCode : '+91';
  return `${cc} ${digits}`;
}

export function sanitizeLocalPhoneInput(raw) {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 10);
}

export function sanitizePhoneInput(raw) {
  return String(raw ?? '').replace(/[^0-9+\-()\s]/g, '').slice(0, 18);
}

export function validatePhone(value, { required = true } = {}) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return required ? 'Phone number is required.' : '';
  if (!PHONE_REGEX.test(trimmed)) {
    return 'Enter a valid 10-digit mobile number with country code.';
  }

  let countryCode = '+91';
  let localDigits = '';

  if (trimmed.startsWith('+')) {
    const sepMatch = trimmed.match(/^\+(\d{1,3})[\s-]+(.+)$/);
    if (sepMatch) {
      countryCode = `+${sepMatch[1]}`;
      localDigits = sepMatch[2].replace(/\D/g, '');
    } else {
      const allDigits = trimmed.replace(/\D/g, '');
      const matchedCc = DIAL_CODES_LONGEST_FIRST.find((cc) => allDigits.startsWith(cc));
      if (matchedCc) {
        countryCode = `+${matchedCc}`;
        localDigits = allDigits.slice(matchedCc.length);
      } else if (allDigits.length > 10 && allDigits.length - 10 <= 3) {
        countryCode = `+${allDigits.slice(0, allDigits.length - 10)}`;
        localDigits = allDigits.slice(allDigits.length - 10);
      }
    }
    if (localDigits.length !== 10) {
      return 'Phone number must be exactly 10 digits after the country code.';
    }
  } else {
    localDigits = trimmed.replace(/\D/g, '');
    if (localDigits.length !== 10) {
      return 'Phone number must be exactly 10 digits.';
    }
  }

  if (new Set(localDigits).size === 1 || localDigits === '1234567890' || localDigits === '0123456789') {
    return 'Enter a genuine 10-digit phone number.';
  }
  if (countryCode === '+91' && !/^[6-9]/.test(localDigits)) {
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
