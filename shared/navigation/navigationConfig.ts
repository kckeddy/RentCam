import type { AppRole } from '../types/domain';
import type { HomeCategoryCardId, MarketplaceCategorySlug } from '../types/marketplace';
import { hasAdminAccess, hasSuperAdminAccess } from '../security/rbac';

export type PublicInfoSlug = 'about' | 'contact' | 'terms' | 'privacy' | 'safety';

export type PublicPortalView =
  | 'home'
  | 'explore'
  | 'guesthouses'
  | 'reservations'
  | 'buyer'
  | 'saved'
  | 'owner'
  | 'verification'
  | 'messages'
  | 'notifications'
  | 'support'
  | 'info'
  | 'wizard';

export type PublicBuyerTab = 'offers' | 'viewings' | 'messages' | 'saved' | 'notifications';
export type PublicOwnerWorkspace =
  | 'listings'
  | 'hospitality'
  | 'messages'
  | 'viewings'
  | 'offers'
  | 'verification';
export type PublicNotificationTab = 'feed' | 'preferences';
export type PublicAccountSection = 'profile' | 'settings';

export type PublicBottomNavId = 'home' | 'explore' | 'saved' | 'messages' | 'account';

export type PublicSidebarGroupId =
  | 'discover'
  | 'activities'
  | 'communication'
  | 'account'
  | 'information';

export type PublicSidebarItemId =
  | 'buy-properties'
  | 'rent-properties'
  | 'guesthouses-stays'
  | 'commercial-properties'
  | 'land-plots'
  | 'map-discovery'
  | 'my-dashboard'
  | 'my-reservations'
  | 'my-viewings'
  | 'my-offers'
  | 'my-enquiries'
  | 'my-properties'
  | 'agency-dashboard'
  | 'messages'
  | 'notifications'
  | 'help-support'
  | 'my-profile'
  | 'verification-centre'
  | 'settings'
  | 'notification-preferences'
  | 'about-rentcam'
  | 'contact-us'
  | 'terms-conditions'
  | 'privacy-policy'
  | 'safety-guidelines';

export interface PublicSidebarItem {
  id: PublicSidebarItemId;
  group: PublicSidebarGroupId;
  requiresAuth?: boolean;
  sellerOrOperatorOnly?: boolean;
  agencyOnly?: boolean;
  badgeType?: 'messages' | 'notifications';
}

export interface PublicSidebarGroup {
  id: PublicSidebarGroupId;
  items: PublicSidebarItem[];
}

export const PUBLIC_SIDEBAR_GROUPS: PublicSidebarGroup[] = [
  {
    id: 'discover',
    items: [
      { id: 'buy-properties', group: 'discover' },
      { id: 'rent-properties', group: 'discover' },
      { id: 'guesthouses-stays', group: 'discover' },
      { id: 'commercial-properties', group: 'discover' },
      { id: 'land-plots', group: 'discover' },
      { id: 'map-discovery', group: 'discover' },
    ],
  },
  {
    id: 'activities',
    items: [
      { id: 'my-dashboard', group: 'activities', requiresAuth: true },
      { id: 'my-reservations', group: 'activities', requiresAuth: true },
      { id: 'my-viewings', group: 'activities', requiresAuth: true },
      { id: 'my-offers', group: 'activities', requiresAuth: true },
      { id: 'my-enquiries', group: 'activities', requiresAuth: true },
      { id: 'my-properties', group: 'activities', requiresAuth: true, sellerOrOperatorOnly: true },
      { id: 'agency-dashboard', group: 'activities', requiresAuth: true, agencyOnly: true },
    ],
  },
  {
    id: 'communication',
    items: [
      { id: 'messages', group: 'communication', badgeType: 'messages' },
      { id: 'notifications', group: 'communication', badgeType: 'notifications' },
      { id: 'help-support', group: 'communication' },
    ],
  },
  {
    id: 'account',
    items: [
      { id: 'my-profile', group: 'account' },
      { id: 'verification-centre', group: 'account' },
      { id: 'settings', group: 'account' },
      { id: 'notification-preferences', group: 'account' },
    ],
  },
  {
    id: 'information',
    items: [
      { id: 'about-rentcam', group: 'information' },
      { id: 'contact-us', group: 'information' },
      { id: 'terms-conditions', group: 'information' },
      { id: 'privacy-policy', group: 'information' },
      { id: 'safety-guidelines', group: 'information' },
    ],
  },
];

const SELLER_OR_OPERATOR_ROLES: AppRole[] = [
  'property_owner',
  'independent_agent',
  'real_estate_agency',
  'guesthouse_operator',
];

export function hasSellerOrOperatorRole(roles: readonly AppRole[], hasAgencies = false): boolean {
  if (hasAgencies) return true;
  return roles.some((role) => SELLER_OR_OPERATOR_ROLES.includes(role));
}

export function hasAgencyAccessRole(roles: readonly AppRole[], hasAgencies = false): boolean {
  if (hasAgencies) return true;
  return roles.includes('real_estate_agency');
}

export function getVisiblePublicSidebarGroups(input: {
  isAuthenticated: boolean;
  roles: readonly AppRole[];
  hasAgencies?: boolean;
}): PublicSidebarGroup[] {
  const canManageProperties = hasSellerOrOperatorRole(input.roles, input.hasAgencies);
  const canManageAgency = hasAgencyAccessRole(input.roles, input.hasAgencies);

  return PUBLIC_SIDEBAR_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.sellerOrOperatorOnly && (!input.isAuthenticated || !canManageProperties)) {
        return false;
      }
      if (item.agencyOnly && (!input.isAuthenticated || !canManageAgency)) {
        return false;
      }
      return true;
    }),
  })).filter((group) => group.items.length > 0);
}

export interface ParsedPublicRoute {
  view: PublicPortalView;
  categorySlug?: MarketplaceCategorySlug;
  activeHomeCard?: HomeCategoryCardId;
  exploreDisplayMode?: 'split' | 'map' | 'list';
  buyerTab?: PublicBuyerTab;
  ownerWorkspace?: PublicOwnerWorkspace;
  agencyFilterOnly?: boolean;
  notificationTab?: PublicNotificationTab;
  infoSlug?: PublicInfoSlug;
  conversationId?: string | null;
  ticketId?: string | null;
}

const INFO_SLUGS: PublicInfoSlug[] = ['about', 'contact', 'terms', 'privacy', 'safety'];

export function parsePublicLocation(pathname: string, search: string): ParsedPublicRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  if (cleanPath === '/' || cleanPath === '/index.html') {
    return { view: 'home' };
  }

  if (cleanPath.startsWith('/explore')) {
    const category = params.get('category') as MarketplaceCategorySlug | null;
    const card = params.get('card') as HomeCategoryCardId | null;
    const mode = params.get('mode') as 'split' | 'map' | 'list' | null;
    return {
      view: 'explore',
      categorySlug: category ?? undefined,
      activeHomeCard: card ?? undefined,
      exploreDisplayMode: mode ?? undefined,
    };
  }

  if (cleanPath.startsWith('/guesthouses')) return { view: 'guesthouses' };
  if (cleanPath.startsWith('/reservations')) return { view: 'reservations' };

  if (cleanPath.startsWith('/buyer')) {
    const tab = params.get('tab') as PublicBuyerTab | null;
    return { view: 'buyer', buyerTab: tab ?? undefined };
  }

  if (cleanPath.startsWith('/saved')) return { view: 'saved' };

  if (cleanPath.startsWith('/owner')) {
    const workspace = params.get('workspace') as PublicOwnerWorkspace | null;
    const scope = params.get('scope');
    return {
      view: 'owner',
      ownerWorkspace: workspace ?? undefined,
      agencyFilterOnly: scope === 'agency',
    };
  }

  if (cleanPath.startsWith('/verification')) return { view: 'verification' };
  if (cleanPath.startsWith('/messages')) {
    return { view: 'messages', conversationId: params.get('conversation') };
  }
  if (cleanPath.startsWith('/notifications')) {
    const tab = params.get('tab') as PublicNotificationTab | null;
    return { view: 'notifications', notificationTab: tab ?? undefined };
  }
  if (cleanPath.startsWith('/support')) {
    return { view: 'support', ticketId: params.get('ticket') };
  }
  if (cleanPath.startsWith('/info')) {
    const slug = cleanPath.split('/')[2] as PublicInfoSlug | undefined;
    return {
      view: 'info',
      infoSlug: slug && INFO_SLUGS.includes(slug) ? slug : 'about',
    };
  }

  return { view: 'home' };
}

export function buildPublicPath(route: ParsedPublicRoute): string {
  const params = new URLSearchParams();
  switch (route.view) {
    case 'home':
      return '/';
    case 'explore': {
      if (route.categorySlug) params.set('category', route.categorySlug);
      if (route.activeHomeCard) params.set('card', route.activeHomeCard);
      if (route.exploreDisplayMode && route.exploreDisplayMode !== 'split') {
        params.set('mode', route.exploreDisplayMode);
      }
      const qs = params.toString();
      return qs ? `/explore?${qs}` : '/explore';
    }
    case 'guesthouses':
      return '/guesthouses';
    case 'reservations':
      return '/reservations';
    case 'buyer': {
      if (route.buyerTab && route.buyerTab !== 'offers') {
        params.set('tab', route.buyerTab);
      }
      const qs = params.toString();
      return qs ? `/buyer?${qs}` : '/buyer';
    }
    case 'saved':
      return '/saved';
    case 'owner': {
      if (route.ownerWorkspace && route.ownerWorkspace !== 'listings') {
        params.set('workspace', route.ownerWorkspace);
      }
      if (route.agencyFilterOnly) {
        params.set('scope', 'agency');
      }
      const qs = params.toString();
      return qs ? `/owner?${qs}` : '/owner';
    }
    case 'verification':
      return '/verification';
    case 'messages': {
      if (route.conversationId) params.set('conversation', route.conversationId);
      const qs = params.toString();
      return qs ? `/messages?${qs}` : '/messages';
    }
    case 'notifications': {
      if (route.notificationTab && route.notificationTab !== 'feed') {
        params.set('tab', route.notificationTab);
      }
      const qs = params.toString();
      return qs ? `/notifications?${qs}` : '/notifications';
    }
    case 'support': {
      if (route.ticketId) params.set('ticket', route.ticketId);
      const qs = params.toString();
      return qs ? `/support?${qs}` : '/support';
    }
    case 'info':
      return `/info/${route.infoSlug ?? 'about'}`;
    case 'wizard':
      return '/owner';
    default:
      return '/';
  }
}

export function resolveActivePublicBottomNav(input: {
  view: PublicPortalView;
  accountModalOpen: boolean;
}): PublicBottomNavId {
  if (input.accountModalOpen || input.view === 'verification') return 'account';
  if (input.view === 'saved') return 'saved';
  if (input.view === 'messages') return 'messages';
  if (input.view === 'explore' || input.view === 'guesthouses') return 'explore';
  if (input.view === 'home') return 'home';
  return 'account';
}

// ============================================================================
// ADMIN PORTAL NAVIGATION CONFIGURATION
// ============================================================================

export type AdminSectionId =
  | 'overview'
  | 'analytics'
  | 'listings'
  | 'approvals'
  | 'reservations'
  | 'viewings'
  | 'offers'
  | 'users'
  | 'agencies'
  | 'trustSafety'
  | 'moderationHistory'
  | 'communications'
  | 'messagesOversight'
  | 'locationsAudit'
  | 'guesthouses'
  | 'payments'
  | 'reports'
  | 'settings'
  | 'rlsGovernance'
  | 'adminProfile'
  | 'securitySettings';

export type AdminTrustSubTab =
  | 'identity'
  | 'agencies'
  | 'properties'
  | 'reports'
  | 'reviews'
  | 'retention';

export type AdminCommSubTab = 'support' | 'announcements' | 'audit';

export type AdminSidebarGroupId =
  | 'administration'
  | 'marketplace'
  | 'usersBusiness'
  | 'trustSafety'
  | 'communication'
  | 'platform'
  | 'account';

export type AdminSidebarItemId =
  | 'overview'
  | 'analytics'
  | 'listings'
  | 'approvals'
  | 'reservations'
  | 'viewings'
  | 'offers'
  | 'users'
  | 'agencies'
  | 'agency-verification'
  | 'identity-verification'
  | 'property-verification'
  | 'reviews-ratings'
  | 'fraud-reports'
  | 'moderation-history'
  | 'messages-oversight'
  | 'support-tickets'
  | 'announcements'
  | 'locations-geography'
  | 'system-configuration'
  | 'database-rls'
  | 'admin-profile'
  | 'security-settings'
  | 'sign-out';

export interface AdminSidebarItem {
  id: AdminSidebarItemId;
  group: AdminSidebarGroupId;
  section?: AdminSectionId;
  trustSubTab?: AdminTrustSubTab;
  commSubTab?: AdminCommSubTab;
  superAdminOnly?: boolean;
  badgeType?: 'pendingApprovals' | 'openReports' | 'openTickets';
  slug: string;
}

export interface AdminSidebarGroup {
  id: AdminSidebarGroupId;
  items: AdminSidebarItem[];
}

export const ADMIN_SIDEBAR_GROUPS: AdminSidebarGroup[] = [
  {
    id: 'administration',
    items: [
      { id: 'overview', group: 'administration', section: 'overview', slug: '/admin/overview' },
      { id: 'analytics', group: 'administration', section: 'analytics', slug: '/admin/analytics' },
    ],
  },
  {
    id: 'marketplace',
    items: [
      { id: 'listings', group: 'marketplace', section: 'listings', slug: '/admin/listings' },
      {
        id: 'approvals',
        group: 'marketplace',
        section: 'approvals',
        badgeType: 'pendingApprovals',
        slug: '/admin/approvals',
      },
      { id: 'reservations', group: 'marketplace', section: 'reservations', slug: '/admin/reservations' },
      { id: 'viewings', group: 'marketplace', section: 'viewings', slug: '/admin/viewings' },
      { id: 'offers', group: 'marketplace', section: 'offers', slug: '/admin/offers' },
    ],
  },
  {
    id: 'usersBusiness',
    items: [
      { id: 'users', group: 'usersBusiness', section: 'users', slug: '/admin/users' },
      { id: 'agencies', group: 'usersBusiness', section: 'agencies', slug: '/admin/agencies' },
      {
        id: 'agency-verification',
        group: 'usersBusiness',
        section: 'trustSafety',
        trustSubTab: 'agencies',
        slug: '/admin/agency-verification',
      },
      {
        id: 'identity-verification',
        group: 'usersBusiness',
        section: 'trustSafety',
        trustSubTab: 'identity',
        slug: '/admin/identity-verification',
      },
    ],
  },
  {
    id: 'trustSafety',
    items: [
      {
        id: 'property-verification',
        group: 'trustSafety',
        section: 'trustSafety',
        trustSubTab: 'properties',
        slug: '/admin/property-verification',
      },
      {
        id: 'reviews-ratings',
        group: 'trustSafety',
        section: 'trustSafety',
        trustSubTab: 'reviews',
        slug: '/admin/reviews',
      },
      {
        id: 'fraud-reports',
        group: 'trustSafety',
        section: 'reports',
        badgeType: 'openReports',
        slug: '/admin/reports',
      },
      {
        id: 'moderation-history',
        group: 'trustSafety',
        section: 'moderationHistory',
        slug: '/admin/moderation-history',
      },
    ],
  },
  {
    id: 'communication',
    items: [
      {
        id: 'messages-oversight',
        group: 'communication',
        section: 'messagesOversight',
        slug: '/admin/messages-oversight',
      },
      {
        id: 'support-tickets',
        group: 'communication',
        section: 'communications',
        commSubTab: 'support',
        badgeType: 'openTickets',
        slug: '/admin/support',
      },
      {
        id: 'announcements',
        group: 'communication',
        section: 'communications',
        commSubTab: 'announcements',
        slug: '/admin/announcements',
      },
    ],
  },
  {
    id: 'platform',
    items: [
      {
        id: 'locations-geography',
        group: 'platform',
        section: 'locationsAudit',
        slug: '/admin/locations',
      },
      {
        id: 'system-configuration',
        group: 'platform',
        section: 'settings',
        slug: '/admin/settings',
      },
      {
        id: 'database-rls',
        group: 'platform',
        section: 'rlsGovernance',
        superAdminOnly: true,
        slug: '/admin/rls-governance',
      },
    ],
  },
  {
    id: 'account',
    items: [
      {
        id: 'admin-profile',
        group: 'account',
        section: 'adminProfile',
        slug: '/admin/profile',
      },
      {
        id: 'security-settings',
        group: 'account',
        section: 'securitySettings',
        slug: '/admin/security-settings',
      },
      {
        id: 'sign-out',
        group: 'account',
        slug: '/admin',
      },
    ],
  },
];

export function getVisibleAdminSidebarGroups(roles: readonly AppRole[]): AdminSidebarGroup[] {
  if (!hasAdminAccess([...roles])) return [];
  const isSuper = hasSuperAdminAccess([...roles]);
  return ADMIN_SIDEBAR_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.superAdminOnly || isSuper),
  })).filter((group) => group.items.length > 0);
}

export type AdminBottomNavId = 'overview' | 'listings' | 'users' | 'reports' | 'more';

export function resolveActiveAdminBottomNav(
  section: AdminSectionId,
  drawerOpen: boolean,
): AdminBottomNavId {
  if (drawerOpen) return 'more';
  if (section === 'overview') return 'overview';
  if (section === 'listings' || section === 'approvals') return 'listings';
  if (section === 'users') return 'users';
  if (section === 'reports') return 'reports';
  return 'more';
}

export interface ParsedAdminRoute {
  itemId: AdminSidebarItemId;
  section: AdminSectionId;
  trustSubTab?: AdminTrustSubTab;
  commSubTab?: AdminCommSubTab;
}

export function parseAdminLocation(pathname: string): ParsedAdminRoute {
  const clean = (pathname || '/admin').replace(/\/+$/, '') || '/admin';
  const flatItems = ADMIN_SIDEBAR_GROUPS.flatMap((g) => g.items).filter((i) => i.section);
  const match = flatItems.find((item) => clean === item.slug);
  if (match && match.section) {
    return {
      itemId: match.id,
      section: match.section,
      trustSubTab: match.trustSubTab,
      commSubTab: match.commSubTab,
    };
  }
  if (clean === '/admin/guesthouses') {
    return { itemId: 'overview', section: 'guesthouses' };
  }
  if (clean === '/admin/payments') {
    return { itemId: 'overview', section: 'payments' };
  }
  return { itemId: 'overview', section: 'overview' };
}

export function buildAdminPath(route: {
  itemId?: AdminSidebarItemId;
  section: AdminSectionId;
  trustSubTab?: AdminTrustSubTab;
  commSubTab?: AdminCommSubTab;
}): string {
  const flatItems = ADMIN_SIDEBAR_GROUPS.flatMap((g) => g.items);
  if (route.itemId) {
    const byId = flatItems.find((i) => i.id === route.itemId);
    if (byId) return byId.slug;
  }
  const bySection = flatItems.find(
    (i) =>
      i.section === route.section &&
      (!route.trustSubTab || i.trustSubTab === route.trustSubTab) &&
      (!route.commSubTab || i.commSubTab === route.commSubTab),
  );
  if (bySection) return bySection.slug;
  return `/admin/${route.section}`;
}

export const ADMIN_PASSWORD_RESET_REDIRECT_URL =
  'https://rentcam-admin.pages.dev/reset-password';

export type AdminAuthRoute = 'signin' | 'forgot-password' | 'reset-password';

export function resolveAdminAuthRoute(pathname: string): AdminAuthRoute {
  const clean = ((pathname || '/').split('?')[0] || '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/forgot-password' || clean === '/admin/forgot-password') {
    return 'forgot-password';
  }
  if (clean === '/reset-password' || clean === '/admin/reset-password') {
    return 'reset-password';
  }
  return 'signin';
}

export function buildAdminAuthPath(route: AdminAuthRoute, currentPathname = '/'): string {
  const clean = ((currentPathname || '/').split('?')[0] || '/').toLowerCase();
  const usesAdminPrefix = clean === '/admin' || clean.startsWith('/admin/');
  if (route === 'forgot-password') {
    return usesAdminPrefix ? '/admin/forgot-password' : '/forgot-password';
  }
  if (route === 'reset-password') {
    return usesAdminPrefix ? '/admin/reset-password' : '/reset-password';
  }
  return usesAdminPrefix ? '/admin' : '/';
}
