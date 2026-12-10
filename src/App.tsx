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
import { PublicAccountModal } from './components/PublicAccountModal';
import { PublicBottomNav } from './components/navigation/PublicBottomNav';
import { PublicSidebarDrawer } from './components/navigation/PublicSidebarDrawer';
import { getTranslations } from '../shared/i18n/translations';
import {
  parsePublicLocation,
  resolveActivePublicBottomNav,
  type ParsedPublicRoute,
  type PublicAccountSection,
  type PublicBottomNavId,
  type PublicSidebarItemId,
} from '../shared/navigation/navigationConfig';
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
        <div className="mx-auto my-12 max-w-lg rounded-xl border border-[#E2DFD7] bg-white p-8 text-sm text-[#141A17]">
          <h1 className="font-display text-xl font-bold">Unexpected Interface Error</h1>
          <p className="mt-2 text-[#4F5B54]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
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
  const skipNextPushRef = useRef(false);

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

  useEffect(() => {
    let active = true;
    let unsubscribeAuth: (() => void) | null = null;

    const bindAuth = async () => {
      await refreshSessionState();
      if (!active) return;
      const client = getWebSupabaseClient();
      if (!client) return;
      const { data: sub } = client.auth.onAuthStateChange((_ev, nextSession) => {
        refreshSessionState();
        if (nextSession && pendingListRedirect) {
          setAccountModalOpen(false);
        }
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
  }, [pendingListRedirect, refreshSessionState]);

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
        <div className="min-h-screen bg-[#F7F6F2] text-[#141A17]">
          {/* Strict Public Marketplace Top Bar — zero admin routes or internal tooling */}
          <header className="sticky top-0 z-30 border-b border-[#E2DFD7] bg-white/95 backdrop-blur-md">
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:gap-6 sm:px-6 sm:py-4">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={t.nav.openMenu}
                  aria-expanded={drawerOpen}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17] transition-colors hover:border-[#0F3D2E] hover:bg-[#EEF5F1]"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    navigatePortal({ view: 'home' });
                  }}
                  className="font-display text-lg font-bold tracking-tight text-[#0F3D2E] whitespace-nowrap shrink-0"
                >
                  RENTCAM
                </a>
              </div>

              <nav aria-label="Marketplace navigation" className="hidden items-center gap-6 md:flex">
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'home' })}
                  className={`whitespace-nowrap shrink-0 text-sm transition-colors ${
                    currentRoute.view === 'home'
                      ? 'font-bold text-[#0F3D2E]'
                      : 'font-medium text-[#4F5B54] hover:text-[#0F3D2E]'
                  }`}
                >
                  {t.nav.home}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'explore' })}
                  className={`whitespace-nowrap shrink-0 text-sm transition-colors ${
                    currentRoute.view === 'explore'
                      ? 'font-bold text-[#0F3D2E]'
                      : 'font-medium text-[#4F5B54] hover:text-[#0F3D2E]'
                  }`}
                >
                  {t.nav.explore}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'guesthouses' })}
                  className={`whitespace-nowrap shrink-0 text-sm transition-colors ${
                    currentRoute.view === 'guesthouses'
                      ? 'font-bold text-[#0F3D2E]'
                      : 'font-medium text-[#4F5B54] hover:text-[#0F3D2E]'
                  }`}
                >
                  {t.hospitality.discoveryTab}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'messages' })}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-sm transition-colors ${
                    currentRoute.view === 'messages'
                      ? 'font-bold text-[#0F3D2E]'
                      : 'font-medium text-[#4F5B54] hover:text-[#0F3D2E]'
                  }`}
                >
                  <span>{t.communication.messagesTab}</span>
                  {unreadMessages > 0 && (
                    <span className="rounded bg-[#B91C1C] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-white">
                      {unreadMessages > 99 ? '99+' : unreadMessages}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigatePortal({ view: 'support' })}
                  className={`whitespace-nowrap shrink-0 text-sm transition-colors ${
                    currentRoute.view === 'support'
                      ? 'font-bold text-[#0F3D2E]'
                      : 'font-medium text-[#4F5B54] hover:text-[#0F3D2E]'
                  }`}
                >
                  {t.communication.supportTab}
                </button>
              </nav>

              <div className="relative flex shrink-0 items-center gap-2.5">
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
                  className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-[#E2DFD7] bg-white text-[#141A17] hover:border-[#0F3D2E]"
                >
                  <Bell className="h-4 w-4 text-[#0F3D2E]" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -right-1 -top-1 min-w-[18px] rounded-md bg-[#B91C1C] px-1 text-center font-mono text-[10px] font-bold leading-4 tabular-nums text-white">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>

                {bellOpen && session && (
                  <div className="absolute right-0 top-11 z-50 w-80 max-w-[90vw] rounded-xl border border-[#E2DFD7] bg-white p-3 shadow-lg">
                    <div className="flex items-center justify-between border-b border-[#EFECE6] pb-2">
                      <span className="font-display text-xs font-bold text-[#141A17]">
                        {t.communication.notificationCentreTitle} ({unreadNotifications})
                      </span>
                      {unreadNotifications > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllBellRead}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F3D2E] hover:underline"
                        >
                          <CheckCheck className="h-3 w-3" />
                          <span>{t.communication.markAllRead}</span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2 max-h-64 divide-y divide-[#EFECE6] overflow-y-auto">
                      {recentBellNotifs.length === 0 ? (
                        <p className="py-5 text-center text-xs text-[#4F5B54]">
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
                            className={`block w-full py-2 text-left transition-colors hover:bg-[#F7F6F2] ${
                              n.isRead ? 'opacity-80' : 'font-semibold'
                            }`}
                          >
                            <p className="line-clamp-1 text-xs text-[#141A17]">
                              {!n.isRead && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#0F3D2E]" />}
                              {language === 'fr' ? n.titleFr : n.titleEn}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-[11px] font-normal text-[#4F5B54]">
                              {language === 'fr' ? n.bodyFr : n.bodyEn}
                            </p>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#EFECE6] pt-2 text-[11px] font-semibold text-[#0F3D2E]">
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
                  className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#195843]"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>{accountLabel}</span>
                </button>
              </div>
            </div>
          </header>

          <main id="top" className="mx-auto max-w-[1440px] px-4 py-6 pb-24 sm:px-6 sm:py-8 md:pb-10">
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

          <footer className="mt-10 border-t border-[#E2DFD7] bg-white pb-24 md:mt-16 md:pb-5">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-[#4F5B54]">
              <span>RENTCAM · Cameroon Real Estate & Accommodation Marketplace</span>
              <span>Sales, Rentals, Land & Commercial · English / Francais · XAF</span>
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
            onClose={() => setAccountModalOpen(false)}
            onSessionRefresh={refreshSessionState}
          />
        </div>
      </MotionConfig>
    </AppErrorBoundary>
  );
}
