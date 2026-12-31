import React from 'react';
import {
  CheckSquare,
  LayoutDashboard,
  Menu,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { getTranslations } from '../../../shared/i18n/translations';
import type { AdminBottomNavId } from '../../../shared/navigation/navigationConfig';
import type { SupportedLanguage } from '../../../shared/types/domain';

export function AdminBottomNav({
  language,
  activeDestination,
  pendingApprovalsCount = 0,
  openReportsCount = 0,
  onSelectDestination,
}: {
  language: SupportedLanguage;
  activeDestination: AdminBottomNavId;
  pendingApprovalsCount?: number;
  openReportsCount?: number;
  onSelectDestination: (destination: AdminBottomNavId) => void;
}) {
  const t = getTranslations(language);

  const items: {
    id: AdminBottomNavId;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    { id: 'overview', label: t.admin.bottomNav.overview, icon: LayoutDashboard },
    {
      id: 'listings',
      label: t.admin.bottomNav.listings,
      icon: CheckSquare,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
    },
    { id: 'users', label: t.admin.bottomNav.users, icon: Users },
    {
      id: 'reports',
      label: t.admin.bottomNav.reports,
      icon: ShieldAlert,
      badge: openReportsCount > 0 ? openReportsCount : undefined,
    },
    { id: 'more', label: t.admin.bottomNav.more, icon: Menu },
  ];

  return (
    <nav
      aria-label={language === 'fr' ? 'Navigation mobile administration' : 'Admin mobile navigation'}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E4DF] bg-white/95 backdrop-blur-md lg:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-xl grid-cols-5 items-stretch">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeDestination === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectDestination(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`group relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#14532D] ${
                active ? 'text-[#14532D]' : 'text-[#4B5750] hover:text-[#141A17]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-[3px] w-8 rounded-b-full transition-all duration-200 ${
                  active ? 'scale-x-100 bg-[#F28C28] opacity-100' : 'scale-x-0 bg-transparent opacity-0'
                }`}
              />

              <span className="relative flex h-6 items-center justify-center">
                <Icon
                  className={`h-5 w-5 transition-transform duration-150 ${
                    active ? 'scale-105 stroke-[2.25]' : 'group-active:scale-95'
                  }`}
                />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 min-w-[17px] rounded-md bg-[#F28C28] px-1 text-center font-mono text-[10px] font-bold leading-4 tabular-nums text-[#141A17]">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>

              <span
                className={`max-w-full truncate text-[11px] leading-none ${
                  active ? 'font-bold text-[#14532D]' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
