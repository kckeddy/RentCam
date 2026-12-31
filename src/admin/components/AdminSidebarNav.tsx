import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  CheckSquare,
  ChevronDown,
  Database,
  FileBarChart,
  Gavel,
  History,
  Home,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { getTranslations } from '../../../shared/i18n/translations';
import {
  getVisibleAdminSidebarGroups,
  type AdminSidebarGroupId,
  type AdminSidebarItem,
  type AdminSidebarItemId,
} from '../../../shared/navigation/navigationConfig';
import { hasSuperAdminAccess } from '../../../shared/security/rbac';
import type { AppRole, SupportedLanguage } from '../../../shared/types/domain';
import { RentcamBrand } from '../../components/brand/RentcamBrand';

const ADMIN_ITEM_ICONS: Record<AdminSidebarItemId, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  analytics: BarChart3,
  listings: Home,
  approvals: CheckSquare,
  reservations: Activity,
  viewings: Calendar,
  offers: Gavel,
  users: Users,
  agencies: Building2,
  'agency-verification': ShieldCheck,
  'identity-verification': UserCheck,
  'property-verification': ShieldCheck,
  'reviews-ratings': Star,
  'fraud-reports': ShieldAlert,
  'moderation-history': History,
  'messages-oversight': MessageSquare,
  'support-tickets': LifeBuoy,
  announcements: Megaphone,
  'locations-geography': MapPin,
  'system-configuration': Settings,
  'database-rls': Database,
  'admin-profile': UserCog,
  'security-settings': Lock,
  'sign-out': LogOut,
};

export function AdminSidebarNav({
  language,
  roles,
  userEmail,
  activeItemId,
  pendingApprovalsCount = 0,
  openReportsCount = 0,
  openTicketsCount = 0,
  compact = false,
  onSelectItem,
  onSignOut,
}: {
  language: SupportedLanguage;
  roles: AppRole[];
  userEmail?: string | null;
  activeItemId: AdminSidebarItemId;
  pendingApprovalsCount?: number;
  openReportsCount?: number;
  openTicketsCount?: number;
  compact?: boolean;
  onSelectItem: (item: AdminSidebarItem) => void;
  onSignOut: () => void;
}) {
  const t = getTranslations(language);
  const isSuperAdmin = hasSuperAdminAccess(roles);
  const groups = getVisibleAdminSidebarGroups(roles);

  const [expandedGroups, setExpandedGroups] = useState<Record<AdminSidebarGroupId, boolean>>({
    administration: true,
    marketplace: true,
    usersBusiness: true,
    trustSafety: true,
    communication: true,
    platform: true,
    account: true,
  });

  const groupLabels: Record<AdminSidebarGroupId, string> = {
    administration: t.admin.groups.administration,
    marketplace: t.admin.groups.marketplace,
    usersBusiness: t.admin.groups.usersBusiness,
    trustSafety: t.admin.groups.trustSafety,
    communication: t.admin.groups.communication,
    platform: t.admin.groups.platform,
    account: t.admin.groups.account,
  };

  const itemLabels: Record<AdminSidebarItemId, string> = {
    overview: t.admin.sidebarItems.overview,
    analytics: t.admin.sidebarItems.analytics,
    listings: t.admin.sidebarItems.listings,
    approvals: t.admin.sidebarItems.approvals,
    reservations: t.admin.sidebarItems.reservations,
    viewings: t.admin.sidebarItems.viewings,
    offers: t.admin.sidebarItems.offers,
    users: t.admin.sidebarItems.users,
    agencies: t.admin.sidebarItems.agencies,
    'agency-verification': t.admin.sidebarItems.agencyVerification,
    'identity-verification': t.admin.sidebarItems.identityVerification,
    'property-verification': t.admin.sidebarItems.propertyVerification,
    'reviews-ratings': t.admin.sidebarItems.reviewsRatings,
    'fraud-reports': t.admin.sidebarItems.fraudReports,
    'moderation-history': t.admin.sidebarItems.moderationHistory,
    'messages-oversight': t.admin.sidebarItems.messagesOversight,
    'support-tickets': t.admin.sidebarItems.supportTickets,
    announcements: t.admin.sidebarItems.announcements,
    'locations-geography': t.admin.sidebarItems.locationsGeography,
    'system-configuration': t.admin.sidebarItems.systemConfiguration,
    'database-rls': t.admin.sidebarItems.databaseRls,
    'admin-profile': t.admin.sidebarItems.adminProfile,
    'security-settings': t.admin.sidebarItems.securitySettings,
    'sign-out': t.admin.sidebarItems.signOut,
  };

  const toggleGroup = (id: AdminSidebarGroupId) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getBadge = (item: AdminSidebarItem): number => {
    if (item.badgeType === 'pendingApprovals') return pendingApprovalsCount;
    if (item.badgeType === 'openReports') return openReportsCount;
    if (item.badgeType === 'openTickets') return openTicketsCount;
    return 0;
  };

  return (
    <div className="space-y-3">
      {compact ? (
        <div className="flex justify-center py-1">
          <RentcamBrand variant="symbol" size="xs" />
        </div>
      ) : (
        <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-display text-xs font-bold text-[#141A17]">{t.admin.title}</p>
            <span className="rounded bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
              {isSuperAdmin ? 'SUPER ADMIN' : 'ADMIN'}
            </span>
          </div>
          {userEmail && (
            <p className="mt-1 truncate font-mono text-[11px] text-[#4B5750]">{userEmail}</p>
          )}
        </div>
      )}

      <nav aria-label="Administrator navigation" className="space-y-2.5">
        {groups.map((group) => {
          const isExpanded = compact ? true : expandedGroups[group.id];
          return (
            <div key={group.id} className="border-b border-[#EFEFEA] pb-2 last:border-b-0">
              {!compact && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  className="flex min-h-[36px] w-full items-center justify-between rounded-lg px-2.5 py-1 text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5750] transition-colors hover:bg-[#F7F7F5] hover:text-[#141A17]"
                >
                  <span>{groupLabels[group.id]}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}

              {isExpanded && (
                <ul className="mt-1 space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = ADMIN_ITEM_ICONS[item.id] ?? FileBarChart;
                    const isSignOut = item.id === 'sign-out';
                    const active = !isSignOut && activeItemId === item.id;
                    const badge = getBadge(item);

                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          title={compact ? itemLabels[item.id] : undefined}
                          onClick={() => {
                            if (isSignOut) {
                              onSignOut();
                            } else {
                              onSelectItem(item);
                            }
                          }}
                          className={`flex min-h-[44px] w-full items-center ${
                            compact ? 'justify-center px-2' : 'justify-between px-3'
                          } gap-2.5 rounded-lg py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[#14532D] ${
                            active
                              ? 'bg-[#14532D] font-semibold text-white'
                              : isSignOut
                                ? 'font-medium text-[#991B1B] hover:bg-[#FEF2F2]'
                                : 'font-medium text-[#141A17] hover:bg-[#F7F7F5]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active
                                  ? 'text-white'
                                  : isSignOut
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#14532D]'
                              }`}
                            />
                            {!compact && <span className="truncate">{itemLabels[item.id]}</span>}
                          </span>

                          {!compact && badge > 0 && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                                active ? 'bg-[#F28C28] text-[#141A17]' : 'bg-[#F28C28] text-[#141A17]'
                              }`}
                            >
                              {badge > 99 ? '99+' : badge}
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
    </div>
  );
}
