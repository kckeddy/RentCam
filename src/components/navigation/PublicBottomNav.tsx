import React from 'react';
import { Bookmark, Compass, Home, MessageSquare, User } from 'lucide-react';
import { getTranslations } from '../../../shared/i18n/translations';
import type { PublicBottomNavId } from '../../../shared/navigation/navigationConfig';
import type { SupportedLanguage } from '../../../shared/types/domain';

export function PublicBottomNav({
  language,
  activeDestination,
  unreadMessagesCount = 0,
  savedCount = 0,
  onSelectDestination,
}: {
  language: SupportedLanguage;
  activeDestination: PublicBottomNavId;
  unreadMessagesCount?: number;
  savedCount?: number;
  onSelectDestination: (destination: PublicBottomNavId) => void;
}) {
  const t = getTranslations(language);

  const items: {
    id: PublicBottomNavId;
    label: string;
    icon: typeof Home;
    badge?: number;
    badgeTone?: 'alert' | 'subtle';
  }[] = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'explore', label: t.nav.explore, icon: Compass },
    {
      id: 'saved',
      label: t.nav.saved,
      icon: Bookmark,
      badge: savedCount > 0 ? savedCount : undefined,
      badgeTone: 'subtle',
    },
    {
      id: 'messages',
      label: t.nav.messages,
      icon: MessageSquare,
      badge: unreadMessagesCount > 0 ? unreadMessagesCount : undefined,
      badgeTone: 'alert',
    },
    { id: 'account', label: t.nav.account, icon: User },
  ];

  return (
    <nav
      aria-label={language === 'fr' ? 'Navigation mobile' : 'Mobile bottom navigation'}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E2E4DF] bg-white/95 backdrop-blur-md md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5 items-stretch">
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
                  <span
                    className={`absolute -right-2.5 -top-1.5 min-w-[17px] rounded-md px-1 text-center font-mono text-[10px] font-bold leading-4 tabular-nums ${
                      item.badgeTone === 'alert'
                        ? 'bg-[#F28C28] text-[#141A17]'
                        : 'bg-[#ECF5EF] text-[#14532D] border border-[#14532D]/20'
                    }`}
                  >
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
