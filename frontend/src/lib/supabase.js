import { createClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

function validateSupabaseConfig(url, key) {
  if (!url || !key) {
    return {
      ok: false,
      error:
        'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in frontend/.env.',
    };
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false,
      error: `Invalid VITE_SUPABASE_URL ("${url}"). It must be a valid https:// URL (e.g. https://<project-ref>.supabase.co).`,
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      error: 'VITE_SUPABASE_URL must start with https:// or http://.',
    };
  }

  return { ok: true, error: '' };
}

const validation = validateSupabaseConfig(rawUrl, rawAnonKey);

let client = null;
let initError = validation.error;

if (validation.ok) {
  try {
    client = createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'medicycle.supabase.auth',
      },
    });
  } catch (err) {
    client = null;
    initError = err?.message || 'Failed to initialize Supabase client.';
  }
}

export const isSupabaseConfigured = Boolean(client);
export const supabaseConfigError = initError;
export const supabase = client;
