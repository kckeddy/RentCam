import React, { useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  FileText,
  Gavel,
  HelpCircle,
  Home,
  Hotel,
  Info,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  Map,
  MessageSquare,
  Phone,
  Settings,
  ShieldCheck,
  Sliders,
  Trees,
  User,
} from 'lucide-react';
import { getTranslations } from '../../../shared/i18n/translations';
import {
  getVisiblePublicSidebarGroups,
  type PublicSidebarGroupId,
  type PublicSidebarItemId,
} from '../../../shared/navigation/navigationConfig';
import type { AppRole, SupportedLanguage, UserProfile } from '../../../shared/types/domain';
import { SlideOutDrawer } from './SlideOutDrawer';

const ITEM_ICONS: Record<PublicSidebarItemId, typeof Home> = {
  'buy-properties': KeyRound,
  'rent-properties': Home,
  'guesthouses-stays': Hotel,
  'commercial-properties': Building2,
  'land-plots': Trees,
  'map-discovery': Map,
  'my-dashboard': LayoutDashboard,
  'my-reservations': Calendar,
  'my-viewings': Calendar,
  'my-offers': Gavel,
  'my-enquiries': MessageSquare,
  'my-properties': Building2,
  'agency-dashboard': Building2,
  messages: MessageSquare,
  notifications: Bell,
  'help-support': HelpCircle,
  'my-profile': User,
  'verification-centre': ShieldCheck,
  settings: Settings,
  'notification-preferences': Sliders,
  'about-rentcam': Info,
  'contact-us': Phone,
  'terms-conditions': FileText,
  'privacy-policy': Lock,
  'safety-guidelines': ShieldCheck,
};

export function PublicSidebarDrawer({
  open,
  onClose,
  language,
  session,
  profile,
  roles,
  hasAgencies,
  activeItemId,
  unreadMessagesCount = 0,
  unreadNotificationsCount = 0,
  onSelectItem,
  onOpenAuth,
}: {
  open: boolean;
  onClose: () => void;
  language: SupportedLanguage;
  session: Session | null;
  profile: UserProfile | null;
  roles: AppRole[];
  hasAgencies: boolean;
  activeItemId: PublicSidebarItemId | null;
  unreadMessagesCount?: number;
  unreadNotificationsCount?: number;
  onSelectItem: (itemId: PublicSidebarItemId) => void;
  onOpenAuth: () => void;
}) {
  const t = getTranslations(language);
  const [expandedGroups, setExpandedGroups] = useState<Record<PublicSidebarGroupId, boolean>>({
    discover: true,
    activities: true,
    communication: true,
    account: true,
    information: false,
  });

  const visibleGroups = getVisiblePublicSidebarGroups({
    isAuthenticated: Boolean(session),
    roles,
    hasAgencies,
  });

  const groupLabels: Record<PublicSidebarGroupId, string> = {
    discover: t.nav.groups.discover,
    activities: t.nav.groups.activities,
    communication: t.nav.groups.communication,
    account: t.nav.groups.account,
    information: t.nav.groups.information,
  };

  const itemLabels: Record<PublicSidebarItemId, string> = {
    'buy-properties': t.nav.items.buyProperties,
    'rent-properties': t.nav.items.rentProperties,
    'guesthouses-stays': t.nav.items.guesthousesStays,
    'commercial-properties': t.nav.items.commercialProperties,
    'land-plots': t.nav.items.landPlots,
    'map-discovery': t.nav.items.mapDiscovery,
    'my-dashboard': t.nav.items.myDashboard,
    'my-reservations': t.nav.items.myReservations,
    'my-viewings': t.nav.items.myViewings,
    'my-offers': t.nav.items.myOffers,
    'my-enquiries': t.nav.items.myEnquiries,
    'my-properties': t.nav.items.myProperties,
    'agency-dashboard': t.nav.items.agencyDashboard,
    messages: t.nav.items.messages,
    notifications: t.nav.items.notifications,
    'help-support': t.nav.items.helpSupport,
    'my-profile': t.nav.items.myProfile,
    'verification-centre': t.nav.items.verificationCentre,
    settings: t.nav.items.settings,
    'notification-preferences': t.nav.items.notificationPreferences,
    'about-rentcam': t.nav.items.aboutRentcam,
    'contact-us': t.nav.items.contactUs,
    'terms-conditions': t.nav.items.termsConditions,
    'privacy-policy': t.nav.items.privacyPolicy,
    'safety-guidelines': t.nav.items.safetyGuidelines,
  };

  const toggleGroup = (id: PublicSidebarGroupId) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const displayName =
    profile?.fullName ||
    session?.user?.email?.split('@')[0] ||
    (language === 'fr' ? 'Visiteur RENTCAM' : 'RENTCAM Guest');

  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <SlideOutDrawer
      open={open}
      onClose={onClose}
      ariaLabel={t.nav.openMenu}
      closeLabel={t.nav.closeMenu}
      headerContent={
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F3D2E] font-display text-xs font-bold text-white">
            RC
          </span>
          <div className="min-w-0">
            <p className="font-display text-base font-bold tracking-tight text-[#0F3D2E]">
              RENTCAM
            </p>
            <p className="truncate text-[11px] text-[#4F5B54]">{t.brand.tagline}</p>
          </div>
        </div>
      }
      footerContent={
        <p className="text-[11px] leading-snug text-[#4F5B54]">{t.brand.marketLabel}</p>
      }
    >
      {/* Profile summary card at top of drawer */}
      <div className="mb-4 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-3">
        {session ? (
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0F3D2E] font-display text-xs font-bold text-white">
              {initials || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[#141A17]">{displayName}</p>
              <p className="truncate font-mono text-[11px] text-[#4F5B54]">{session.user.email}</p>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#0F3D2E]">
                <ShieldCheck className="h-3 w-3 shrink-0" />
                <span>
                  {profile?.verificationStatus === 'verified'
                    ? t.trust.identityVerified
                    : profile?.primaryAccountCategory?.replace(/_/g, ' ') || 'regular user'}
                </span>
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div>
              <p className="font-display text-sm font-bold text-[#141A17]">
                {language === 'fr' ? 'Bienvenue sur RENTCAM' : 'Welcome to RENTCAM'}
              </p>
              <p className="text-xs text-[#4F5B54]">
                {language === 'fr'
                  ? 'Connectez-vous pour suivre vos favoris, visites et offres.'
                  : 'Sign in to manage saved homes, bookings, and offers.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F3D2E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#195843]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{t.auth.signInCta} / {t.auth.registerCta}</span>
            </button>
          </div>
        )}
      </div>

      {/* Expandable navigation groups */}
      <nav aria-label={t.nav.openMenu} className="space-y-3">
        {visibleGroups.map((group) => {
          const isExpanded = expandedGroups[group.id];
          return (
            <div key={group.id} className="border-b border-[#EFECE6] pb-2.5 last:border-b-0">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isExpanded}
                className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-[#4F5B54] transition-colors hover:bg-[#F7F6F2] hover:text-[#141A17]"
              >
                <span>{groupLabels[group.id]}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    isExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isExpanded && (
                <ul className="mt-1 space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = ITEM_ICONS[item.id];
                    const active = activeItemId === item.id;
                    const badgeCount =
                      item.badgeType === 'messages'
                        ? unreadMessagesCount
                        : item.badgeType === 'notifications'
                          ? unreadNotificationsCount
                          : 0;

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectItem(item.id);
                          }}
                          className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                            active
                              ? 'bg-[#0F3D2E] font-semibold text-white'
                              : 'font-medium text-[#141A17] hover:bg-[#F7F6F2]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-white' : 'text-[#0F3D2E]'
                              }`}
                            />
                            <span className="truncate">{itemLabels[item.id]}</span>
                          </span>

                          {badgeCount > 0 && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                                active
                                  ? 'bg-white text-[#0F3D2E]'
                                  : 'bg-[#B91C1C] text-white'
                              }`}
                            >
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
    </SlideOutDrawer>
  );
}
