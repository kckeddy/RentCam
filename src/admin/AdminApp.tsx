import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Menu, ShieldCheck } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { AdminConsole } from '../components/AdminConsole';
import {
  AdminForgotPasswordPage,
  AdminResetPasswordPage,
} from './components/AdminPasswordRecovery';
import { RentcamBrand, RovanSignature } from '../components/brand/RentcamBrand';
import { RentcamPageLoader } from '../components/brand/RentcamLoader';
import { RentcamStartupScreen } from '../components/brand/RentcamStartupScreen';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  subscribeWebSupabaseChange,
} from '../lib/supabase';
import {
  buildAdminAuthPath,
  resolveAdminAuthRoute,
  type AdminAuthRoute,
} from '../../shared/navigation/navigationConfig';
import { hasAdminAccess } from '../../shared/security/rbac';
import type { AppRole, SupportedLanguage } from '../../shared/types/domain';

class AdminErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-2xl border border-[#E2E4DF] bg-white p-8 text-sm text-[#141A17] shadow-sm rentcam-fade-up">
          <div className="mb-5">
            <RentcamBrand variant="full" size="sm" subtitle="Administration" />
          </div>
          <h1 className="font-display text-xl font-bold">Administration Interface Error</h1>
          <p className="mt-2 text-[#4B5750]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-xl bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] rentcam-press"
          >
            Reload Admin Portal
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function AdminApp() {
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authRoute, setAuthRoute] = useState<AdminAuthRoute>(() =>
    typeof window !== 'undefined' ? resolveAdminAuthRoute(window.location.pathname) : 'signin',
  );
  const [recoveryEventSeen, setRecoveryEventSeen] = useState(false);
  const [signInNotice, setSignInNotice] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [startupReady, setStartupReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupDone, setStartupDone] = useState(false);
  const initStartedRef = useRef(false);
  const handleStartupExited = useCallback(() => setStartupDone(true), []);

  const isAuthSubPage = authRoute === 'forgot-password' || authRoute === 'reset-password';
  const isAuthorizedAdmin = Boolean(!isAuthSubPage && session && hasAdminAccess(roles));

  const navigateAuthRoute = useCallback((nextRoute: AdminAuthRoute) => {
    setAuthRoute(nextRoute);
    if (typeof window !== 'undefined') {
      const nextPath = buildAdminAuthPath(nextRoute, window.location.pathname);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({ authRoute: nextRoute }, '', nextPath);
      }
    }
  }, []);

  const refreshAdminSession = useCallback(async () => {
    const client = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!client) {
      setSession(null);
      setRoles([]);
      return;
    }

    const { data } = await client.auth.getSession();
    const activeSession = data.session;
    setSession(activeSession);

    if (!activeSession?.access_token) {
      setRoles([]);
      return;
    }

    if (
      typeof window !== 'undefined' &&
      resolveAdminAuthRoute(window.location.pathname) === 'reset-password'
    ) {
      setRoles([]);
      return;
    }

    try {
      const res = await fetch('/api/admin/session', {
        headers: { Authorization: `Bearer ${activeSession.access_token}` },
      });

      if (res.status === 401) {
        await client.auth.signOut().catch(() => undefined);
        setSession(null);
        setRoles([]);
        return;
      }

      if (res.status === 403 || !res.ok) {
        setRoles([]);
        return;
      }

      const json = (await res.json()) as { authorized?: boolean; roles?: AppRole[] };
      setRoles(json.authorized ? json.roles ?? [] : []);
    } catch {
      setRoles([]);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const next = resolveAdminAuthRoute(window.location.pathname);
      setAuthRoute(next);
      if (next !== 'reset-password') {
        setRecoveryEventSeen(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const runAdminStartup = useCallback(async () => {
    setStartupError(null);
    setStartupReady(false);
    setAuthChecking(true);
    let timeoutId: number | undefined;
    try {
      await Promise.race([
        refreshAdminSession(),
        new Promise<never>((_resolve, reject) => {
          timeoutId = window.setTimeout(
            () => reject(new Error('Verification timed out. Please check your connection and retry.')),
            12000,
          );
        }),
      ]);
      setStartupReady(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to verify administrator configuration.';
      setStartupError(msg);
      setStartupReady(false);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      setAuthChecking(false);
    }
  }, [refreshAdminSession]);

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | null = null;

    const attachAuthListener = () => {
      if (unsubscribeAuth) return;
      const client = getWebSupabaseClient();
      if (!client) return;
      const { data: sub } = client.auth.onAuthStateChange((event, nextSession) => {
        if (event === 'PASSWORD_RECOVERY') {
          setRecoveryEventSeen(true);
          setSession(nextSession);
          setRoles([]);
          navigateAuthRoute('reset-password');
          return;
        }
        if (typeof window !== 'undefined' && resolveAdminAuthRoute(window.location.pathname) === 'reset-password') {
          setSession(nextSession);
          return;
        }
        refreshAdminSession();
      });
      unsubscribeAuth = () => sub.subscription.unsubscribe();
    };

    const boot = async () => {
      if (!initStartedRef.current) {
        initStartedRef.current = true;
        await runAdminStartup();
      }
      if (!active) return;
      attachAuthListener();
    };

    void boot();
    const unsubscribeClient = subscribeWebSupabaseChange(() => {
      if (active && getWebSupabaseClient()) {
        attachAuthListener();
      }
    });

    return () => {
      active = false;
      unsubscribeClient();
      unsubscribeAuth?.();
    };
  }, [navigateAuthRoute, refreshAdminSession, runAdminStartup]);

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setDrawerOpen(false);
    }
  }, [isAuthorizedAdmin]);

  return (
    <AdminErrorBoundary>
      <MotionConfig reducedMotion="user">
        {!startupDone && (
          <RentcamStartupScreen
            isReady={startupReady}
            error={startupError}
            language={language}
            subtitle="Administration Portal"
            statusLabel={
              language === 'fr'
                ? 'Vérification de la session administrateur…'
                : 'Verifying administrator session…'
            }
            onRetry={() => void runAdminStartup()}
            onExited={handleStartupExited}
          />
        )}
        <div className="min-h-screen w-full max-w-full bg-[#F7F7F5] text-[#141A17] rentcam-fade-in">
          <header className="sticky top-0 z-30 border-b border-[#E2E4DF] bg-white/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:px-6 sm:py-3.5">
              <div className="flex min-w-0 items-center gap-2 sm:gap-3.5">
                {isAuthorizedAdmin && (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen((v) => !v)}
                    aria-label={language === 'fr' ? 'Ouvrir le menu admin' : 'Open admin navigation menu'}
                    aria-expanded={drawerOpen}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17] hover:border-[#14532D] hover:bg-[#ECF5EF] lg:hidden rentcam-press"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                )}
                <span className="inline-flex sm:hidden">
                  <RentcamBrand variant="symbol" size="sm" priority />
                </span>
                <span className="hidden sm:inline-flex">
                  <RentcamBrand variant="full" size="md" priority />
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-[#FFF5EB] px-2 py-1 font-mono text-[11px] font-semibold text-[#141A17] sm:px-2.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#F28C28]" />
                  <span className="hidden sm:inline">Administration Portal</span>
                  <span className="sm:hidden">Admin</span>
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-0.5 rounded-lg bg-[#EFEFEA] p-0.5 sm:gap-1 sm:p-1">
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`min-h-[36px] min-w-[32px] whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold sm:min-h-[32px] ${
                      language === 'en' ? 'bg-white text-[#141A17] shadow-2xs' : 'text-[#4B5750]'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('fr')}
                    className={`min-h-[36px] min-w-[32px] whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold sm:min-h-[32px] ${
                      language === 'fr' ? 'bg-white text-[#141A17] shadow-2xs' : 'text-[#4B5750]'
                    }`}
                  >
                    FR
                  </button>
                </div>
              </div>
            </div>
          </header>

          <main className={`mx-auto w-full min-w-0 max-w-[1440px] px-4 py-5 sm:px-6 sm:py-8 ${isAuthorizedAdmin ? 'pb-24 lg:pb-10' : ''}`}>
            {authRoute === 'forgot-password' ? (
              <AdminForgotPasswordPage
                language={language}
                onBackToSignIn={() => {
                  setSignInNotice(null);
                  navigateAuthRoute('signin');
                }}
              />
            ) : authRoute === 'reset-password' ? (
              <AdminResetPasswordPage
                language={language}
                session={session}
                recoveryEventSeen={recoveryEventSeen}
                onOpenForgotPassword={() => {
                  setRecoveryEventSeen(false);
                  navigateAuthRoute('forgot-password');
                }}
                onBackToSignIn={() => {
                  setRecoveryEventSeen(false);
                  navigateAuthRoute('signin');
                }}
                onResetComplete={(notice) => {
                  setRecoveryEventSeen(false);
                  setSession(null);
                  setRoles([]);
                  setSignInNotice(notice);
                  navigateAuthRoute('signin');
                }}
              />
            ) : authChecking && authRoute === 'signin' ? (
              <RentcamPageLoader
                subtitle="Administration Portal"
                label={language === 'fr' ? 'Vérification de la session administrateur…' : 'Verifying administrator session…'}
                sublabel={language === 'fr' ? 'Contrôle des accès sécurisés' : 'Checking role-based access permissions'}
                className="mx-auto my-8 max-w-lg"
              />
            ) : (
              <AdminConsole
                language={language}
                session={session}
                roles={roles}
                onSessionRefresh={refreshAdminSession}
                drawerOpen={drawerOpen}
                onOpenDrawer={() => setDrawerOpen(true)}
                onCloseDrawer={() => setDrawerOpen(false)}
                statusNotice={signInNotice}
                onClearStatusNotice={() => setSignInNotice(null)}
                onOpenForgotPassword={() => {
                  setSignInNotice(null);
                  navigateAuthRoute('forgot-password');
                }}
              />
            )}
          </main>

          <footer className={`mt-10 border-t border-[#E2E4DF] bg-white lg:mt-16 ${isAuthorizedAdmin ? 'pb-24 lg:pb-6' : 'pb-6'}`}>
            <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-5 px-6 py-7 text-xs text-[#4B5750] md:flex-row md:items-center">
              <div className="flex flex-wrap items-center gap-4">
                <RentcamBrand variant="tagline" size="sm" />
                <span className="hidden h-7 w-px bg-[#E2E4DF] md:inline-block" aria-hidden="true" />
                <span>Governance &amp; Moderation Portal · Server-Enforced RBAC</span>
              </div>
              <RovanSignature tone="light" size="xs" />
            </div>
          </footer>
        </div>
      </MotionConfig>
    </AdminErrorBoundary>
  );
}
