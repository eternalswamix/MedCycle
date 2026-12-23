import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthContext } from './AuthContext.js';
import { isSupabaseConfigured, supabase, supabaseConfigError } from '../lib/supabase.js';
import { apiRequest, clearApiCache, setUnauthorizedHandler, warmBackend } from '../services/api.js';

function readCachedWorkspace(userId) {
  if (!userId) return null;
  try {
    const raw = window.sessionStorage.getItem(`medicycle.workspace.${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedWorkspace(userId, data) {
  if (!userId) return;
  try {
    if (data) {
      window.sessionStorage.setItem(`medicycle.workspace.${userId}`, JSON.stringify(data));
    } else {
      window.sessionStorage.removeItem(`medicycle.workspace.${userId}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export default function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(() => isSupabaseConfigured && Boolean(supabase));
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const activeSessionRef = useRef(null);
  const workspaceRef = useRef(null);
  const workspaceLoadRef = useRef(null);

  const loadWorkspace = useCallback(async (activeSession, signal, { silent = false, skipCache = false } = {}) => {
    const userId = activeSession?.user?.id || null;
    if (!activeSession?.access_token || !userId) {
      workspaceRef.current = null;
      setWorkspace(null);
      setWorkspaceLoading(false);
      return null;
    }

    if (
      !skipCache &&
      workspaceLoadRef.current?.userId === userId &&
      !workspaceLoadRef.current.signal?.aborted
    ) {
      return workspaceLoadRef.current.promise;
    }

    if (!silent && workspaceRef.current === null) {
      setWorkspaceLoading(true);
    }
    setAuthError('');

    const run = (async () => {
      try {
        const meResponse = await apiRequest('/auth/me', {
          accessToken: activeSession.access_token,
          signal,
          skipCache,
        });

        let data = meResponse.data;

        // Auto-complete deferred workspace onboarding after email confirmation
        const pendingOnboarding = activeSession.user?.user_metadata?.pending_onboarding;
        if (data?.needs_onboarding && pendingOnboarding) {
          try {
            const regRes = await apiRequest('/onboarding/register', {
              method: 'POST',
              accessToken: activeSession.access_token,
              body: JSON.stringify(pendingOnboarding),
              retryOnColdStart: true,
              signal,
            });
            data = regRes.data;
            if (supabase) {
              void supabase.auth
                .updateUser({ data: { pending_onboarding: null } })
                .catch(() => null);
            }
          } catch (onboardErr) {
            if (onboardErr?.name !== 'AbortError') {
              setAuthError(onboardErr.message);
            }
          }
        }

        if (!signal?.aborted) {
          workspaceRef.current = data;
          setWorkspace(data);
          writeCachedWorkspace(userId, data);
        }
        return data;
      } catch (err) {
        if (err?.name === 'AbortError') return null;
        if (!signal?.aborted) {
          setAuthError(err.message || 'Failed to load account workspace.');
        }
        return null;
      } finally {
        if (workspaceLoadRef.current?.promise === run) {
          workspaceLoadRef.current = null;
        }
        if (!signal?.aborted) {
          setWorkspaceLoading(false);
        }
      }
    })();

    workspaceLoadRef.current = { userId, signal, promise: run };
    return run;
  }, []);

  const signOut = useCallback(async () => {
    setAuthError('');
    const prevUserId = activeSessionRef.current?.user?.id;
    workspaceRef.current = null;
    workspaceLoadRef.current = null;
    writeCachedWorkspace(prevUserId, null);
    clearApiCache();
    setWorkspace(null);
    setSession(null);
    setIsPasswordRecovery(false);
    if (supabase) {
      await supabase.auth.signOut();
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      const prevUserId = activeSessionRef.current?.user?.id;
      workspaceRef.current = null;
      writeCachedWorkspace(prevUserId, null);
      clearApiCache();
      setSession(null);
      setWorkspace(null);
      setAuthError('Your session has expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    warmBackend();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return undefined;
    }

    const controller = new AbortController();
    let mounted = true;

    async function initAuth() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;
        if (error) {
          setAuthError(error.message);
          setLoading(false);
          return;
        }
        const initialSession = data?.session ?? null;
        activeSessionRef.current = initialSession;
        setSession(initialSession);
        if (initialSession) {
          const cached = readCachedWorkspace(initialSession.user?.id);
          if (cached) {
            workspaceRef.current = cached;
            setWorkspace(cached);
            setLoading(false);
            void loadWorkspace(initialSession, controller.signal, { silent: true });
          } else {
            const pendingLoad = loadWorkspace(initialSession, controller.signal);
            setLoading(false);
            await pendingLoad;
          }
        }
      } catch (err) {
        if (mounted && err?.name !== 'AbortError') {
          setAuthError('Unable to restore authentication session.');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    initAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!mounted) return;
        if (event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
        }
        const prevUserId = activeSessionRef.current?.user?.id;
        const nextUserId = nextSession?.user?.id;
        activeSessionRef.current = nextSession;
        setSession(nextSession);

        if (!nextSession) {
          workspaceRef.current = null;
          workspaceLoadRef.current = null;
          setWorkspace(null);
          setWorkspaceLoading(false);
          return;
        }

        const userChanged = prevUserId !== nextUserId;
        const needsInitialWorkspace = workspaceRef.current === null;
        if (userChanged || needsInitialWorkspace) {
          void loadWorkspace(nextSession, controller.signal);
        }
      }
    );

    return () => {
      mounted = false;
      controller.abort();
      if (workspaceLoadRef.current?.signal === controller.signal) {
        workspaceLoadRef.current = null;
      }
      authListener?.subscription?.unsubscribe();
    };
  }, [loadWorkspace]);

  const signIn = useCallback(async ({ email, password }) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured.');
    }
    setAuthError('');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(error.message);
    }
    activeSessionRef.current = data.session;
    setSession(data.session);
    await loadWorkspace(data.session);
    return data;
  }, [loadWorkspace]);

  const signUpWithWorkspace = useCallback(async ({ email, password, fullName, phone, onboardingPayload }) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured.');
    }
    setAuthError('');

    const redirectTo = `${window.location.origin}/login`;
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          full_name: fullName.trim(),
          phone: phone?.trim() || null,
          pending_onboarding: onboardingPayload,
        },
      },
    });

    if (error) {
      throw new Error(error.message);
    }

    if (
      !data.session &&
      Array.isArray(data.user?.identities) &&
      data.user.identities.length === 0
    ) {
      throw new Error(
        'An account with this email already exists. Please sign in or reset your password.'
      );
    }

    if (data.session) {
      activeSessionRef.current = data.session;
      setSession(data.session);
      const regRes = await apiRequest('/onboarding/register', {
        method: 'POST',
        accessToken: data.session.access_token,
        body: JSON.stringify(onboardingPayload),
        retryOnColdStart: true,
      });
      await supabase.auth.updateUser({ data: { pending_onboarding: null } });
      workspaceRef.current = regRes.data;
      setWorkspace(regRes.data);
      return { requiresEmailConfirmation: false, data: regRes.data };
    }

    return { requiresEmailConfirmation: true, data: null };
  }, []);

  const completeOnboarding = useCallback(async (onboardingPayload) => {
    if (!session?.access_token) {
      throw new Error('You must be signed in to complete workspace setup.');
    }
    const res = await apiRequest('/onboarding/register', {
      method: 'POST',
      accessToken: session.access_token,
      body: JSON.stringify(onboardingPayload),
      retryOnColdStart: true,
    });
    if (supabase) {
      await supabase.auth.updateUser({ data: { pending_onboarding: null } });
    }
    workspaceRef.current = res.data;
    setWorkspace(res.data);
    return res.data;
  }, [session]);

  const requestPasswordReset = useCallback(async (email) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const updatePassword = useCallback(async (newPassword) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured.');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message);
    }
    setIsPasswordRecovery(false);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!session) return null;
    return loadWorkspace(session, undefined, { silent: true, skipCache: true });
  }, [session, loadWorkspace]);

  const resolvedProfile = useMemo(() => {
    const authUser = session?.user;
    const serverUser = workspace?.user;
    if (!authUser && !serverUser) return null;

    const meta = authUser?.user_metadata ?? {};
    const pending = meta.pending_onboarding ?? {};
    const email = serverUser?.email || authUser?.email || '';
    const fallbackName =
      meta.full_name ||
      pending.owner_name ||
      (email ? email.split('@')[0] : '');
    const fallbackPhone = meta.phone || pending.phone || '';

    return {
      id: serverUser?.id || authUser?.id || '',
      email,
      full_name: serverUser?.full_name || fallbackName,
      phone: serverUser?.phone || fallbackPhone,
      default_organization_id: serverUser?.default_organization_id || null,
      default_store_id: serverUser?.default_store_id || null,
    };
  }, [session?.user, workspace?.user]);

  const value = useMemo(() => ({
    isConfigured: isSupabaseConfigured,
    configError: supabaseConfigError,
    session,
    authUser: session?.user ?? null,
    profile: resolvedProfile,
    organizations: workspace?.organizations ?? [],
    pendingInvitations: workspace?.pending_invitations ?? [],
    hasWorkspace: Boolean(workspace),
    needsOnboarding: Boolean(session && workspace?.needs_onboarding),
    isAuthenticated: Boolean(session?.access_token),
    loading,
    workspaceLoading,
    authError,
    isPasswordRecovery,
    signIn,
    signUpWithWorkspace,
    completeOnboarding,
    signOut,
    requestPasswordReset,
    updatePassword,
    refreshWorkspace,
  }), [
    session,
    resolvedProfile,
    workspace,
    loading,
    workspaceLoading,
    authError,
    isPasswordRecovery,
    signIn,
    signUpWithWorkspace,
    completeOnboarding,
    signOut,
    requestPasswordReset,
    updatePassword,
    refreshWorkspace,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
