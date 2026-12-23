import { isSupabaseConfigured, supabase } from '../lib/supabase.js';

const PRODUCTION_API_BASE_URL = 'https://pillsafe-qwem.onrender.com/api/v1';
const DEVELOPMENT_API_BASE_URL = 'http://127.0.0.1:5000/api/v1';

const API_BASE_URL = (
  import.meta.env.API_BASE_URL ||
  (import.meta.env.PROD ? PRODUCTION_API_BASE_URL : DEVELOPMENT_API_BASE_URL)
).replace(/\/+$/, '');

let unauthorizedHandler = null;
const responseCache = new Map();
const inflightRequests = new Map();
const prefetchedWorkspaces = new Set();
const GET_CACHE_TTL_MS = 45_000;
const SESSION_CACHE_PREFIX = 'mc_get_v1:';
const WARM_COOLDOWN_MS = 60_000;
const COLD_START_STATUS_CODES = new Set([502, 503, 504]);
const COLD_START_RETRY_DELAYS_MS = [2500, 5000];
const REQUEST_TIMEOUT_MS = 20_000;

let cachedSessionToken = null;
let cachedTokenExpiresAtMs = 0;
let lastWarmAtMs = 0;
let warmInflightPromise = null;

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

export function warmBackend() {
  const now = Date.now();
  if (warmInflightPromise) return warmInflightPromise;
  if (now - lastWarmAtMs < WARM_COOLDOWN_MS) return Promise.resolve();

  lastWarmAtMs = now;
  warmInflightPromise = fetch(`${API_BASE_URL}/health`, {
    method: 'GET',
    cache: 'no-store',
  })
    .catch(() => null)
    .finally(() => {
      warmInflightPromise = null;
    });
  return warmInflightPromise;
}

function sleepWithSignal(delayMs, signal) {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timerId = window.setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);

    function onAbort() {
      window.clearTimeout(timerId);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    }

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function withAbortSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function fetchWithColdStartRetry(url, fetchInit, { retryColdStart, signal }) {
  const maxAttempts = retryColdStart ? COLD_START_RETRY_DELAYS_MS.length + 1 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }

    const attemptController = new AbortController();
    let timedOut = false;
    const onParentAbort = () => attemptController.abort();
    if (signal) {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        ...fetchInit,
        signal: attemptController.signal,
      });
      if (
        !COLD_START_STATUS_CODES.has(response.status) ||
        attempt === maxAttempts - 1
      ) {
        return response;
      }
    } catch (err) {
      if (err?.name === 'AbortError' && !timedOut) {
        throw err;
      }
      if (attempt === maxAttempts - 1) {
        throw new ApiError(
          timedOut
            ? 'The Pill Safe server took too long to respond. Please try again.'
            : 'Unable to reach the Pill Safe server. It may be waking up—please wait a few seconds and try again.',
          { status: 0, code: timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR' }
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (signal) {
        signal.removeEventListener('abort', onParentAbort);
      }
    }

    await sleepWithSignal(COLD_START_RETRY_DELAYS_MS[attempt], signal);
  }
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
    retryOnColdStart = false,
    _retried = false,
    ...fetchOptions
  } = options;

  const method = (fetchOptions.method || 'GET').toUpperCase();
  const shouldRetryColdStart =
    retryOnColdStart || method === 'GET' || method === 'HEAD';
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
    if (existingInflight) {
      return withAbortSignal(existingInflight, signal);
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

  const canShareInflight = method === 'GET' && !skipCache;

  const runFetch = async (fetchSignal) => {
    const response = await fetchWithColdStartRetry(
      `${API_BASE_URL}${path}`,
      {
        ...fetchOptions,
        method,
        headers,
        signal: fetchSignal,
      },
      {
        retryColdStart: shouldRetryColdStart,
        signal: fetchSignal,
      }
    );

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
      const fallbackMessage = COLD_START_STATUS_CODES.has(response.status)
        ? 'Pill Safe server is waking up. Please wait a few seconds and try again.'
        : response.status >= 500
          ? 'Something went wrong on our side. Please wait a moment and try again.'
          : 'Unable to complete your request. Please check your details and try again.';
      const rawMessage = result?.message || result?.error || '';
      const friendlyMessage =
        !rawMessage ||
        /unexpected internal error|database error|traceback/i.test(rawMessage)
          ? fallbackMessage
          : rawMessage;
      throw new ApiError(
        friendlyMessage,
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

  if (canShareInflight) {
    const sharedPromise = runFetch(undefined).finally(() => {
      inflightRequests.delete(cacheKey);
    });
    inflightRequests.set(cacheKey, sharedPromise);
    return withAbortSignal(sharedPromise, signal);
  }

  return runFetch(signal);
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
