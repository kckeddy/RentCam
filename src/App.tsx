import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Bell, CheckCheck, LifeBuoy, Menu, MessageSquare, User } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  subscribeWebSupabaseChange,
} from './lib/supabase';
import { MarketplacePortal, type PortalNavigationRequest } from './components/MarketplacePortal';
import { PublicAccountModal, type PublicAuthView } from './components/PublicAccountModal';
import { PublicBottomNav } from './components/navigation/PublicBottomNav';
import { PublicSidebarDrawer } from './components/navigation/PublicSidebarDrawer';
import { RentcamBrand, RovanSignature } from './components/brand/RentcamBrand';
import { RentcamStartupScreen } from './components/brand/RentcamStartupScreen';
import { getTranslations } from '../shared/i18n/translations';
import {
  parsePublicLocation,
  resolveActivePublicBottomNav,
  type ParsedPublicRoute,
  type PublicAccountSection,
  type PublicBottomNavId,
  type PublicSidebarItemId,
} from '../shared/navigation/navigationConfig';
import {
  parseEmailVerificationCallback,
  stripAuthCallbackParams,
  type EmailVerificationCallbackResult,
} from '../shared/validation/cameroon';
import type { NotificationRecord } from '../shared/types/communication';
import type { AppRole, SupportedLanguage, UserProfile } from '../shared/types/domain';

class AppErrorBoundary extends React.Component<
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
            <RentcamBrand variant="full" size="sm" />
          </div>
          <h1 className="font-display text-xl font-bold">Unexpected Interface Error</h1>
          <p className="mt-2 text-[#4B5750]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-xl bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] rentcam-press"
          >
            Reload Application
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const initialRoute = useMemo(() => {
    if (typeof window === 'undefined') return parsePublicLocation('/', '');
    return parsePublicLocation(window.location.pathname, window.location.search);
  }, []);

  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalSection, setAccountModalSection] = useState<PublicAccountSection>('profile');
  const [accountModalAuthView, setAccountModalAuthView] = useState<PublicAuthView>('login');
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [emailVerifyBanner, setEmailVerifyBanner] =
    useState<EmailVerificationCallbackResult | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingListRedirect, setPendingListRedirect] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [savedCount, setSavedCount] = useState(0);
  const [hasAgencies, setHasAgencies] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [recentBellNotifs, setRecentBellNotifs] = useState<NotificationRecord[]>([]);
  const [portalNavRequest, setPortalNavRequest] = useState<PortalNavigationRequest | null>(null);
  const [currentRoute, setCurrentRoute] = useState<ParsedPublicRoute>(initialRoute);
  const [authChecking, setAuthChecking] = useState(true);
  const [startupReady, setStartupReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [startupDone, setStartupDone] = useState(false);
  const skipNextPushRef = useRef(false);
  const pendingListRedirectRef = useRef(pendingListRedirect);
  const initStartedRef = useRef(false);
  const handleStartupExited = useCallback(() => setStartupDone(true), []);

  useEffect(() => {
    pendingListRedirectRef.current = pendingListRedirect;
  }, [pendingListRedirect]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const callbackResult = parseEmailVerificationCallback(
      window.location.search,
      window.location.hash,
    );
    if (callbackResult.status !== 'none') {
      setEmailVerifyBanner(callbackResult);
    }
    const searchType = new URLSearchParams(window.location.search).get('type');
    const hashType = new URLSearchParams(
      window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash,
    ).get('type');
    if ((hashType || searchType || '').toLowerCase() === 'recovery') {
      setPasswordRecoveryMode(true);
      setAccountModalOpen(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || authChecking) return;
    const cleaned = stripAuthCallbackParams(window.location.search, window.location.hash);
    if (cleaned.hadAuthParams) {
      const nextUrl = `${window.location.pathname}${cleaned.search}${cleaned.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [authChecking]);

  const t = getTranslations(language);

  const refreshSessionState = useCallback(async () => {
    const client = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!client) {
      setSession(null);
      setProfile(null);
      setRoles([]);
      return;
    }

    const { data } = await client.auth.getSession();
    const activeSession = data.session;

    // Defensive check: never keep an unverified email/password session active in protected features
    if (
      activeSession?.user &&
      activeSession.user.app_metadata?.provider === 'email' &&
      !activeSession.user.email_confirmed_at
    ) {
      await client.auth.signOut().catch(() => undefined);
      setSession(null);
      setProfile(null);
      setRoles([]);
      return;
    }

    setSession(activeSession);

    if (!activeSession?.access_token) {
      setProfile(null);
      setRoles([]);
      return;
    }

    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${activeSession.access_token}` },
    });

    if (res.status === 401 || res.status === 403) {
      await client.auth.signOut().catch(() => undefined);
      setSession(null);
      setProfile(null);
      setRoles([]);
      return;
    }

    if (res.ok) {
      const json = await res.json();
      setRoles(json.roles ?? []);
      if (json.profile) {
        setProfile({
          id: json.profile.id,
          fullName: json.profile.full_name,
          avatarUrl: null,
          email: json.profile.email,
          phoneNumber: json.profile.phone_number,
          phoneVerified: false,
          countryCode: 'CM',
          regionCode: null,
          citySlug: null,
          preferredLanguage: json.profile.preferred_language,
          primaryAccountCategory: json.profile.primary_account_category,
          verificationStatus: json.profile.verification_status,
          onboardingCompleted: json.profile.onboarding_completed,
          isSuspended: false,
          createdAt: json.profile.created_at,
          updatedAt: json.profile.created_at,
        });
      } else {
        setProfile(null);
      }
    }
  }, []);

  const runStartupInitialization = useCallback(async () => {
    setStartupError(null);
    setStartupReady(false);
    setAuthChecking(true);
    let timeoutId: number | undefined;
    try {
      await Promise.race([
        refreshSessionState(),
        new Promise<never>((_resolve, reject) => {
          timeoutId = window.setTimeout(
            () => reject(new Error('Startup took too long. Please check your connection and retry.')),
            12000,
          );
        }),
      ]);
      setStartupReady(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while connecting to RENTCAM.';
      setStartupError(msg);
      setStartupReady(false);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      setAuthChecking(false);
    }
  }, [refreshSessionState]);

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | null = null;

    const attachAuthListener = () => {
      if (unsubscribeAuth) return;
      const client = getWebSupabaseClient();
      if (!client) return;
      const { data: sub } = client.auth.onAuthStateChange((ev, nextSession) => {
        if (ev === 'PASSWORD_RECOVERY') {
          setPasswordRecoveryMode(true);
          setAccountModalOpen(true);
        }
        refreshSessionState();
        if (nextSession && pendingListRedirectRef.current && ev !== 'PASSWORD_RECOVERY') {
          setAccountModalOpen(false);
        }
      });
      unsubscribeAuth = () => sub.subscription.unsubscribe();
    };

    const boot = async () => {
      if (!initStartedRef.current) {
        initStartedRef.current = true;
        await runStartupInitialization();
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
  }, [refreshSessionState, runStartupInitialization]);

  const loadHeaderUnreadCounts = useCallback(async () => {
    if (!session?.access_token) {
      setUnreadNotifications(0);
      setUnreadMessages(0);
      setRecentBellNotifs([]);
      return;
    }
    try {
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const [notifRes, msgRes] = await Promise.all([
        fetch('/api/notifications?limit=6', { headers }),
        fetch('/api/messages/unread-count', { headers }),
      ]);
      if (notifRes.ok) {
        const json = await notifRes.json();
        setUnreadNotifications(Number(json.unreadCount ?? 0));
        setRecentBellNotifs(json.notifications ?? []);
      }
      if (msgRes.ok) {
        const mJson = await msgRes.json();
        setUnreadMessages(Number(mJson.unreadCount ?? 0));
      }
    } catch {
      // Ignore transient network errors during unread polling
    }
  }, [session?.access_token]);

  useEffect(() => {
    loadHeaderUnreadCounts();
  }, [loadHeaderUnreadCounts]);

  useEffect(() => {
    const supabase = getWebSupabaseClient();
    if (!supabase || !session?.user?.id) return;
    const channel = supabase
      .channel(`rentcam-bell-${session.user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${session.user.id}`,
        },
        () => {
          loadHeaderUnreadCounts();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_messages',
        },
        () => {
          loadHeaderUnreadCounts();
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_participants',
          filter: `user_id=eq.${session.user.id}`,
        },
        () => {
          loadHeaderUnreadCounts();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadHeaderUnreadCounts, session?.user?.id]);

  const navigatePortal = useCallback((req: Omit<PortalNavigationRequest, 'nonce'>) => {
    setBellOpen(false);
    setDrawerOpen(false);
    setAccountModalOpen(false);
    setPortalNavRequest({ ...req, nonce: Date.now() });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      skipNextPushRef.current = true;
      const parsed = parsePublicLocation(window.location.pathname, window.location.search);
      setCurrentRoute(parsed);
      setPortalNavRequest({ ...parsed, nonce: Date.now() });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handlePortalRouteStateChange = useCallback((route: ParsedPublicRoute, nextPath: string) => {
    setCurrentRoute(route);
    if (typeof window === 'undefined') return;
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      return;
    }
    if (currentFull !== nextPath) {
      window.history.pushState({ view: route.view }, '', nextPath);
    }
  }, []);

  const handleBottomNavSelect = (destination: PublicBottomNavId) => {
    switch (destination) {
      case 'home':
        navigatePortal({ view: 'home' });
        break;
      case 'explore':
        navigatePortal({ view: 'explore', exploreDisplayMode: 'split' });
        break;
      case 'saved':
        navigatePortal({ view: 'saved' });
        break;
      case 'messages':
        navigatePortal({ view: 'messages' });
        break;
      case 'account':
        setBellOpen(false);
        setDrawerOpen(false);
        setAccountModalSection('profile');
        setAccountModalOpen(true);
        break;
    }
  };

  const handleSidebarItemSelect = (itemId: PublicSidebarItemId) => {
    switch (itemId) {
      case 'buy-properties':
        navigatePortal({ view: 'explore', categorySlug: 'residential-buy' });
        break;
      case 'rent-properties':
        navigatePortal({ view: 'explore', categorySlug: 'residential-rent' });
        break;
      case 'guesthouses-stays':
        navigatePortal({ view: 'guesthouses' });
        break;
      case 'commercial-properties':
        navigatePortal({ view: 'explore', activeHomeCard: 'commercial' });
        break;
      case 'land-plots':
        navigatePortal({ view: 'explore', categorySlug: 'land-buy' });
        break;
      case 'map-discovery':
        navigatePortal({ view: 'explore', exploreDisplayMode: 'map' });
        break;
      case 'my-dashboard':
        if (!session) {
          setAccountModalSection('profile');
          setAccountModalOpen(true);
          return;
        }
        navigatePortal({ view: 'buyer', buyerTab: 'offers' });
        break;
      case 'my-reservations':
        navigatePortal({ view: 'reservations' });
        break;
      case 'my-viewings':
        navigatePortal({ view: 'buyer', buyerTab: 'viewings' });
        break;
      case 'my-offers':
        navigatePortal({ view: 'buyer', buyerTab: 'offers' });
        break;
      case 'my-enquiries':
        navigatePortal({ view: 'buyer', buyerTab: 'messages' });
        break;
      case 'my-properties':
        navigatePortal({ view: 'owner', ownerWorkspace: 'listings', agencyFilterOnly: false });
        break;
      case 'agency-dashboard':
        navigatePortal({ view: 'owner', ownerWorkspace: 'listings', agencyFilterOnly: true });
        break;
      case 'messages':
        navigatePortal({ view: 'messages' });
        break;
      case 'notifications':
        navigatePortal({ view: 'notifications', notificationTab: 'feed' });
        break;
      case 'help-support':
        navigatePortal({ view: 'support' });
        break;
      case 'my-profile':
        setAccountModalSection('profile');
        setAccountModalOpen(true);
        break;
      case 'verification-centre':
        navigatePortal({ view: 'verification' });
        break;
      case 'settings':
        setAccountModalSection('settings');
        setAccountModalOpen(true);
        break;
      case 'notification-preferences':
        navigatePortal({ view: 'notifications', notificationTab: 'preferences' });
        break;
      case 'about-rentcam':
        navigatePortal({ view: 'info', infoSlug: 'about' });
        break;
      case 'contact-us':
        navigatePortal({ view: 'info', infoSlug: 'contact' });
        break;
      case 'terms-conditions':
        navigatePortal({ view: 'info', infoSlug: 'terms' });
        break;
      case 'privacy-policy':
        navigatePortal({ view: 'info', infoSlug: 'privacy' });
        break;
      case 'safety-guidelines':
        navigatePortal({ view: 'info', infoSlug: 'safety' });
        break;
    }
  };

  const activeSidebarItemId = useMemo<PublicSidebarItemId | null>(() => {
    if (accountModalOpen) {
      return accountModalSection === 'settings' ? 'settings' : 'my-profile';
    }
    switch (currentRoute.view) {
      case 'explore':
        if (currentRoute.exploreDisplayMode === 'map') return 'map-discovery';
        if (currentRoute.categorySlug === 'residential-buy') return 'buy-properties';
        if (currentRoute.categorySlug === 'residential-rent') return 'rent-properties';
        if (currentRoute.categorySlug === 'land-buy') return 'land-plots';
        if (
          currentRoute.activeHomeCard === 'commercial' ||
          currentRoute.categorySlug === 'commercial-rent' ||
          currentRoute.categorySlug === 'commercial-buy'
        ) {
          return 'commercial-properties';
        }
        return 'buy-properties';
      case 'guesthouses':
        return 'guesthouses-stays';
      case 'reservations':
        return 'my-reservations';
      case 'buyer':
        if (currentRoute.buyerTab === 'viewings') return 'my-viewings';
        if (currentRoute.buyerTab === 'messages') return 'my-enquiries';
        return 'my-offers';
      case 'owner':
        return currentRoute.agencyFilterOnly ? 'agency-dashboard' : 'my-properties';
      case 'messages':
        return 'messages';
      case 'notifications':
        return currentRoute.notificationTab === 'preferences'
          ? 'notification-preferences'
          : 'notifications';
      case 'support':
        return 'help-support';
      case 'verification':
        return 'verification-centre';
      case 'info':
        if (currentRoute.infoSlug === 'contact') return 'contact-us';
        if (currentRoute.infoSlug === 'terms') return 'terms-conditions';
        if (currentRoute.infoSlug === 'privacy') return 'privacy-policy';
        if (currentRoute.infoSlug === 'safety') return 'safety-guidelines';
        return 'about-rentcam';
      default:
        return null;
    }
  }, [accountModalOpen, accountModalSection, currentRoute]);

  const navigateBellActionUrl = (actionUrl: string | null) => {
    if (!actionUrl) {
      navigatePortal({ view: 'notifications' });
      return;
    }
    try {
      const parsed = new URL(actionUrl, 'https://rentcam.local');
      if (parsed.pathname.startsWith('/messages')) {
        navigatePortal({
          view: 'messages',
          conversationId: parsed.searchParams.get('conversation'),
        });
        return;
      }
      if (parsed.pathname.startsWith('/reservations')) {
        navigatePortal({ view: 'reservations' });
        return;
      }
      if (parsed.pathname.startsWith('/buyer')) {
        navigatePortal({ view: 'buyer' });
        return;
      }
      if (parsed.pathname.startsWith('/owner')) {
        navigatePortal({ view: 'owner' });
        return;
      }
      if (parsed.pathname.startsWith('/verification')) {
        navigatePortal({ view: 'verification' });
        return;
      }
      if (parsed.pathname.startsWith('/support')) {
        navigatePortal({
          view: 'support',
          ticketId: parsed.searchParams.get('ticket'),
        });
        return;
      }
      navigatePortal({ view: 'notifications' });
    } catch {
      navigatePortal({ view: 'notifications' });
    }
  };

  const handleMarkAllBellRead = async () => {
    if (!session?.access_token) return;
    const res = await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      setUnreadNotifications(0);
      setRecentBellNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
    }
  };

  const accountLabel = session
    ? profile?.fullName?.split(' ')[0] || session.user.email?.split('@')[0] || 'Account'
    : t.auth.signInCta;

  return (
    <AppErrorBoundary>
      <MotionConfig reducedMotion="user">
        {!startupDone && (
          <RentcamStartupScreen
            isReady={startupReady}
            error={startupError}
            language={language}
            onRetry={() => void runStartupInitialization()}
            onExited={handleStartupExited}
          />
        )}
        <div className="min-h-screen w-full max-w-full bg-[#F7F7F5] text-[#141A17] rentcam-fade-in">
          {/* Strict Public Marketplace Top Bar — zero admin routes or internal tooling */}
          <header className="sticky top-0 z-30 border-b border-[#E2E4DF] bg-white/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-2.5 sm:gap-6 sm:px-6 sm:py-3.5">
              <div className="flex min-w-0 items-center gap-2 sm:gap-3.5">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={t.nav.openMenu}
                  aria-expanded={drawerOpen}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17] hover:border-[#14532D] hover:bg-[#ECF5EF] rentcam-press"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    navigatePortal({ view: 'home' });
                  }}
                  aria-label="RENTCAM Home"
                  className="inline-flex min-w-0 shrink-0 items-center rounded-lg py-1 rentcam-press"
                >
                  <span className="inline-flex min-[380px]:hidden">
                    <RentcamBrand variant="symbol" size="sm" priority />
                  </span>
                  <span className="hidden min-[380px]:inline-flex sm:hidden">
                    <RentcamBrand variant="compact" size="xs" priority />
                  </span>
                  <span className="hidden sm:inline-flex">
                    <RentcamBrand variant="full" size="md" priority />
                  </span>
                </a>
              </div>

              <nav aria-label="Marketplace navigation" className="hidden items-center gap-6 md:flex">
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'home' })}
                  className={`relative whitespace-nowrap shrink-0 py-1.5 text-sm transition-colors duration-150 ${
                    currentRoute.view === 'home'
                      ? 'font-bold text-[#14532D]'
                      : 'font-medium text-[#4B5750] hover:text-[#14532D]'
                  }`}
                >
                  {t.nav.home}
                  {currentRoute.view === 'home' && (
                    <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#F28C28]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'explore' })}
                  className={`relative whitespace-nowrap shrink-0 py-1.5 text-sm transition-colors duration-150 ${
                    currentRoute.view === 'explore'
                      ? 'font-bold text-[#14532D]'
                      : 'font-medium text-[#4B5750] hover:text-[#14532D]'
                  }`}
                >
                  {t.nav.explore}
                  {currentRoute.view === 'explore' && (
                    <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#F28C28]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'guesthouses' })}
                  className={`relative whitespace-nowrap shrink-0 py-1.5 text-sm transition-colors duration-150 ${
                    currentRoute.view === 'guesthouses'
                      ? 'font-bold text-[#14532D]'
                      : 'font-medium text-[#4B5750] hover:text-[#14532D]'
                  }`}
                >
                  {t.hospitality.discoveryTab}
                  {currentRoute.view === 'guesthouses' && (
                    <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#F28C28]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'messages' })}
                  className={`relative inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-1.5 text-sm transition-colors duration-150 ${
                    currentRoute.view === 'messages'
                      ? 'font-bold text-[#14532D]'
                      : 'font-medium text-[#4B5750] hover:text-[#14532D]'
                  }`}
                >
                  <span>{t.communication.messagesTab}</span>
                  {unreadMessages > 0 && (
                    <span className="rounded bg-[#F28C28] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-[#141A17]">
                      {unreadMessages > 99 ? '99+' : unreadMessages}
                    </span>
                  )}
                  {currentRoute.view === 'messages' && (
                    <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#F28C28]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'support' })}
                  className={`relative whitespace-nowrap shrink-0 py-1.5 text-sm transition-colors duration-150 ${
                    currentRoute.view === 'support'
                      ? 'font-bold text-[#14532D]'
                      : 'font-medium text-[#4B5750] hover:text-[#14532D]'
                  }`}
                >
                  {t.communication.supportTab}
                  {currentRoute.view === 'support' && (
                    <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#F28C28]" />
                  )}
                </button>
              </nav>

              <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2.5">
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

                <button
                  type="button"
                  onClick={() => {
                    if (!session) {
                      navigatePortal({ view: 'notifications' });
                      return;
                    }
                    setBellOpen((v) => !v);
                    loadHeaderUnreadCounts();
                  }}
                  aria-label={t.communication.notificationsTab}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2E4DF] bg-white text-[#141A17] hover:border-[#14532D] hover:bg-[#ECF5EF] rentcam-press"
                >
                  <Bell className="h-4 w-4 text-[#14532D]" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-[18px] rounded-md bg-[#F28C28] px-1 text-center font-mono text-[10px] font-bold leading-4 tabular-nums text-[#141A17] shadow-xs">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>

                {bellOpen && session && (
                  <div className="absolute right-0 top-13 z-50 w-[min(320px,calc(100vw-32px))] rounded-2xl border border-[#E2E4DF] bg-white p-3.5 shadow-xl rentcam-dropdown-in">
                    <div className="flex items-center justify-between border-b border-[#EFEFEA] pb-2">
                      <span className="font-display text-xs font-bold text-[#141A17]">
                        {t.communication.notificationCentreTitle} ({unreadNotifications})
                      </span>
                      {unreadNotifications > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllBellRead}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14532D] hover:underline"
                        >
                          <CheckCheck className="h-3 w-3" />
                          <span>{t.communication.markAllRead}</span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2 max-h-64 divide-y divide-[#EFEFEA] overflow-y-auto">
                      {recentBellNotifs.length === 0 ? (
                        <p className="py-5 text-center text-xs text-[#4B5750]">
                          {t.communication.noNotifications}
                        </p>
                      ) : (
                        recentBellNotifs.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={async () => {
                              if (!n.isRead && session.access_token) {
                                  await fetch(`/api/notifications/${n.id}/read`, {
                                    method: 'POST',
                                    headers: { Authorization: `Bearer ${session.access_token}` },
                                  }).catch(() => undefined);
                                  loadHeaderUnreadCounts();
                                }
                              navigateBellActionUrl(n.actionUrl);
                            }}
                            className={`block w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-[#F7F7F5] ${
                              n.isRead ? 'opacity-80' : 'font-semibold'
                            }`}
                          >
                            <p className="line-clamp-1 text-xs text-[#141A17]">
                              {!n.isRead && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#F28C28]" />}
                              {language === 'fr' ? n.titleFr : n.titleEn}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-[11px] font-normal text-[#4B5750]">
                              {language === 'fr' ? n.bodyFr : n.bodyEn}
                            </p>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#EFEFEA] pt-2 text-[11px] font-semibold text-[#14532D]">
                      <button
                        type="button"
                        onClick={() => navigatePortal({ view: 'notifications' })}
                        className="hover:underline"
                      >
                        {t.communication.notificationCentreTitle}
                      </button>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => navigatePortal({ view: 'messages' })}
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>{t.communication.messagesTab}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => navigatePortal({ view: 'support' })}
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          <LifeBuoy className="h-3 w-3" />
                          <span>Support</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setAccountModalSection('profile');
                    setAccountModalOpen(true);
                  }}
                  className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] rentcam-press"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>{accountLabel}</span>
                </button>
              </div>
            </div>
            {authChecking && (
              <div
                aria-hidden="true"
                className="rentcam-loading-hairline w-full"
              />
            )}
          </header>

          <main id="top" className="mx-auto w-full min-w-0 max-w-[1440px] px-4 py-5 pb-24 sm:px-6 sm:py-8 md:pb-10">
            {emailVerifyBanner && emailVerifyBanner.status !== 'none' && (
              <div
                role={emailVerifyBanner.status === 'verified' ? 'status' : 'alert'}
                className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  emailVerifyBanner.status === 'verified'
                    ? 'border-[#14532D]/30 bg-[#ECF5EF] text-[#14532D]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {emailVerifyBanner.status === 'verified'
                      ? language === 'fr'
                        ? 'Votre adresse e-mail est vérifiée !'
                        : 'Your email address has been verified!'
                      : language === 'fr'
                        ? 'Lien de confirmation invalide ou expiré'
                        : 'Confirmation link is invalid or expired'}
                  </p>
                  <p className="opacity-90">
                    {emailVerifyBanner.status === 'verified'
                      ? language === 'fr'
                        ? 'Votre compte RENTCAM est maintenant actif. Vous pouvez vous connecter ou continuer votre navigation.'
                        : 'Your RENTCAM account is now active. You can sign in or continue exploring.'
                      : emailVerifyBanner.errorDescription ||
                        (language === 'fr'
                          ? 'Veuillez demander un nouveau lien de confirmation depuis votre espace compte.'
                          : 'Please request a fresh confirmation email from your account dialog.')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {emailVerifyBanner.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAccountModalAuthView('verify');
                        setAccountModalSection('profile');
                        setAccountModalOpen(true);
                      }}
                      className="rounded-lg bg-[#14532D] px-3 py-1.5 font-semibold text-white hover:bg-[#0F4224]"
                    >
                      {t.auth.resendVerification}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEmailVerifyBanner(null)}
                    className="rounded-lg border border-current/25 bg-white/70 px-2.5 py-1.5 font-semibold hover:bg-white"
                  >
                    {language === 'fr' ? 'Fermer' : 'Dismiss'}
                  </button>
                </div>
              </div>
            )}
            <MarketplacePortal
              language={language}
              session={session}
              onOpenAuth={() => {
                setPendingListRedirect(true);
                setAccountModalSection('profile');
                setAccountModalOpen(true);
              }}
              autoStartWizard={pendingListRedirect && Boolean(session)}
              onConsumedAutoWizard={() => setPendingListRedirect(false)}
              navigationRequest={portalNavRequest}
              unreadNotificationsCount={unreadNotifications}
              onUnreadNotificationsChange={setUnreadNotifications}
              onRouteStateChange={handlePortalRouteStateChange}
              onSavedCountChange={setSavedCount}
              onHasAgenciesChange={setHasAgencies}
              initialRoute={initialRoute}
            />
          </main>

          <footer className="mt-10 border-t border-[#E2E4DF] bg-white pb-[calc(6rem+env(safe-area-inset-bottom))] md:mt-16 md:pb-6">
            <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-5 px-4 py-7 text-xs text-[#4B5750] sm:px-6 md:flex-row md:items-center">
              <div className="flex flex-wrap items-center gap-4">
                <RentcamBrand variant="tagline" size="sm" tagline={t.brand.tagline} />
                <span className="hidden h-7 w-px bg-[#E2E4DF] md:inline-block" aria-hidden="true" />
                <span className="text-[#4B5750]">Sales, Rentals, Land &amp; Commercial · English / Français · XAF</span>
              </div>
              <RovanSignature tone="light" size="xs" />
            </div>
          </footer>

          <PublicBottomNav
            language={language}
            activeDestination={resolveActivePublicBottomNav({
              view: currentRoute.view,
              accountModalOpen,
            })}
            unreadMessagesCount={unreadMessages}
            savedCount={savedCount}
            onSelectDestination={handleBottomNavSelect}
          />

          <PublicSidebarDrawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            language={language}
            session={session}
            profile={profile}
            roles={roles}
            hasAgencies={hasAgencies}
            activeItemId={activeSidebarItemId}
            unreadMessagesCount={unreadMessages}
            unreadNotificationsCount={unreadNotifications}
            onSelectItem={handleSidebarItemSelect}
            onOpenAuth={() => {
              setAccountModalSection('profile');
              setAccountModalOpen(true);
            }}
          />

          <PublicAccountModal
            open={accountModalOpen}
            language={language}
            session={session}
            profile={profile}
            roles={roles}
            initialSection={accountModalSection}
            initialAuthView={accountModalAuthView}
            passwordRecoveryMode={passwordRecoveryMode}
            onPasswordRecoveryComplete={() => {
              setPasswordRecoveryMode(false);
              setAccountModalOpen(false);
            }}
            onClose={() => {
              setAccountModalOpen(false);
              setAccountModalAuthView('login');
              setPasswordRecoveryMode(false);
            }}
            onSessionRefresh={refreshSessionState}
          />
        </div>
      </MotionConfig>
    </AppErrorBoundary>
  );
}
