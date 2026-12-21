import { isSupabaseConfigured, supabase } from '../lib/supabase.js';

const PRODUCTION_API_BASE_URL = 'https://pillsafe-qwem.onrender.com/api/v1';
const DEVELOPMENT_API_BASE_URL = 'http://127.0.0.1:5000/api/v1';

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? PRODUCTION_API_BASE_URL : DEVELOPMENT_API_BASE_URL)
).replace(/\/+$/, '');

let unauthorizedHandler = null;
const responseCache = new Map();
const inflightRequests = new Map();
const prefetchedWorkspaces = new Set();
const GET_CACHE_TTL_MS = 45_000;
const SESSION_CACHE_PREFIX = 'mc_get_v1:';

let cachedSessionToken = null;
let cachedTokenExpiresAtMs = 0;

if (isSupabaseConfigured && supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedSessionToken = session?.access_token ?? null;
    cachedTokenExpiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
  });
}

function readPersistentCache(cacheKey) {
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.expiresAt !== 'number' || parsed.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePersistentCache(cacheKey, entry) {
  try {
    window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${cacheKey}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function clearPersistentCache() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function clearApiCache() {
  responseCache.clear();
  inflightRequests.clear();
  prefetchedWorkspaces.clear();
  clearPersistentCache();
}

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function resolveAccessToken(explicitToken) {
  if (explicitToken) return explicitToken;
  if (cachedSessionToken && cachedTokenExpiresAtMs - 10_000 > Date.now()) {
    return cachedSessionToken;
  }
  if (!isSupabaseConfigured || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  cachedSessionToken = data?.session?.access_token ?? null;
  cachedTokenExpiresAtMs = data?.session?.expires_at ? data.session.expires_at * 1000 : 0;
  return cachedSessionToken;
}

async function parseResponseBody(response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  const text = await response.text();
  return text ? { message: text } : {};
}

export async function apiRequest(path, options = {}) {
  const {
    organizationId,
    storeId,
    accessToken,
    signal,
    headers: customHeaders = {},
    skipAuth = false,
    skipCache = false,
    _retried = false,
    ...fetchOptions
  } = options;

  const method = (fetchOptions.method || 'GET').toUpperCase();
  const cacheKey = `${method}:${path}:${organizationId || ''}:${storeId || ''}`;

  if (method !== 'GET') {
    responseCache.clear();
    inflightRequests.clear();
    prefetchedWorkspaces.clear();
    clearPersistentCache();
  } else if (!skipCache) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const persisted = readPersistentCache(cacheKey);
    if (persisted) {
      responseCache.set(cacheKey, persisted);
      return persisted.data;
    }
    const existingInflight = inflightRequests.get(cacheKey);
    if (existingInflight && !signal) {
      return existingInflight;
    }
  }

  const headers = {
    'Content-Type': 'application/json',
    ...customHeaders,
  };

  if (!skipAuth) {
    const token = await resolveAccessToken(accessToken);
    if (!token) {
      throw new ApiError('Authentication required. Please sign in.', {
        status: 401,
        code: 'AUTH_REQUIRED',
      });
    }
    headers.Authorization = `Bearer ${token}`;
  }

  if (organizationId) {
    headers['X-Organization-Id'] = organizationId;
  }
  if (storeId) {
    headers['X-Store-Id'] = storeId;
  }

  const runFetch = async () => {
    let response;
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        ...fetchOptions,
        method,
        headers,
        signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw err;
      }
      throw new ApiError(
        'Unable to reach the Pill Safe server. Check your connection and try again.',
        { status: 0, code: 'NETWORK_ERROR' }
      );
    }

    if (response.status === 401 && !skipAuth && !_retried && isSupabaseConfigured && supabase) {
      cachedSessionToken = null;
      cachedTokenExpiresAtMs = 0;
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        cachedSessionToken = data.session.access_token;
        cachedTokenExpiresAtMs = data.session.expires_at ? data.session.expires_at * 1000 : 0;
        return apiRequest(path, {
          ...options,
          accessToken: data.session.access_token,
          _retried: true,
        });
      }
      clearApiCache();
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    } else if (response.status === 401 && !skipAuth) {
      cachedSessionToken = null;
      cachedTokenExpiresAtMs = 0;
      clearApiCache();
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }

    const result = await parseResponseBody(response);

    if (!response.ok) {
      throw new ApiError(
        result?.message || result?.error || `Request failed (${response.status})`,
        {
          status: response.status,
          code: result?.code || 'API_ERROR',
        }
      );
    }

    if (method === 'GET' && !skipCache) {
      const entry = {
        data: result,
        expiresAt: Date.now() + GET_CACHE_TTL_MS,
      };
      responseCache.set(cacheKey, entry);
      if (path !== '/auth/me') {
        writePersistentCache(cacheKey, entry);
      }
    }

    return result;
  };

  if (method === 'GET' && !skipCache && !signal) {
    const promise = runFetch().finally(() => {
      inflightRequests.delete(cacheKey);
    });
    inflightRequests.set(cacheKey, promise);
    return promise;
  }

  return runFetch();
}

export function getCachedGet(path, organizationId, storeId) {
  const cacheKey = `GET:${path}:${organizationId || ''}:${storeId || ''}`;
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const persisted = readPersistentCache(cacheKey);
  if (persisted) {
    responseCache.set(cacheKey, persisted);
    return persisted.data;
  }
  return null;
}

export function prefetchWorkspaceData(organizationId, storeId) {
  if (!organizationId) return;
  const wsKey = `${organizationId}:${storeId || 'all'}`;
  if (prefetchedWorkspaces.has(wsKey)) return;
  prefetchedWorkspaces.add(wsKey);

  const paths = [
    '/dashboard/summary',
    '/medicines',
    '/batches',
    '/risk/summary',
    '/risk/alerts',
    '/stores',
    '/sales',
    '/team/members',
  ];

  // Quietly warm browser memory & sessionStorage caches in background
  Promise.allSettled(
    paths.map((path) => apiRequest(path, { organizationId, storeId }))
  ).catch(() => {});
}

export { API_BASE_URL };
