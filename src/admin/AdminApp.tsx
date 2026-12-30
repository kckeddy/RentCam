import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Menu, ShieldCheck } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { AdminConsole } from '../components/AdminConsole';
import {
  AdminForgotPasswordPage,
  AdminResetPasswordPage,
} from './components/AdminPasswordRecovery';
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
        <div className="mx-auto my-12 max-w-lg rounded-xl border border-[#E2DFD7] bg-white p-8 text-sm text-[#141A17]">
          <h1 className="font-display text-xl font-bold">Administration Interface Error</h1>
          <p className="mt-2 text-[#4F5B54]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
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

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | null = null;

    const bindAuth = async () => {
      await refreshAdminSession();
      if (!active) return;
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

    void bindAuth();
    const unsubscribeClient = subscribeWebSupabaseChange(() => {
      if (!unsubscribeAuth && getWebSupabaseClient()) {
        void bindAuth();
      }
    });

    return () => {
      active = false;
      unsubscribeClient();
      unsubscribeAuth?.();
    };
  }, [navigateAuthRoute, refreshAdminSession]);

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setDrawerOpen(false);
    }
  }, [isAuthorizedAdmin]);

  return (
    <AdminErrorBoundary>
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-[#F7F6F2] text-[#141A17]">
          <header className="sticky top-0 z-30 border-b border-[#E2DFD7] bg-white/95 backdrop-blur-md">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
              <div className="flex items-center gap-2.5 sm:gap-3">
                {isAuthorizedAdmin && (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen((v) => !v)}
                    aria-label={language === 'fr' ? 'Ouvrir le menu admin' : 'Open admin navigation menu'}
                    aria-expanded={drawerOpen}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17] transition-colors hover:border-[#0F3D2E] hover:bg-[#EEF5F1] lg:hidden"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                )}
                <span className="font-display text-lg font-bold tracking-tight text-[#0F3D2E]">
                  RENTCAM
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 font-mono text-xs font-semibold text-[#141A17]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F3D2E]" />
                  <span className="hidden sm:inline">Administration Portal</span>
                  <span className="sm:hidden">Admin</span>
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 rounded-lg bg-[#EFECE6] p-1">
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${
                      language === 'en' ? 'bg-white text-[#141A17]' : 'text-[#4F5B54]'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('fr')}
                    className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold ${
                      language === 'fr' ? 'bg-white text-[#141A17]' : 'text-[#4F5B54]'
                    }`}
                  >
                    FR
                  </button>
                </div>
              </div>
            </div>
          </header>

          <main className={`mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 ${isAuthorizedAdmin ? 'pb-24 lg:pb-10' : ''}`}>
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

          <footer className={`mt-10 border-t border-[#E2DFD7] bg-white lg:mt-16 ${isAuthorizedAdmin ? 'pb-24 lg:pb-5' : 'pb-5'}`}>
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-[#4F5B54]">
              <span>RENTCAM Governance & Moderation Portal · Restricted Access</span>
              <span>Server-Enforced RBAC & Audit Trail · XAF</span>
            </div>
          </footer>
        </div>
      </MotionConfig>
    </AdminErrorBoundary>
  );
}
