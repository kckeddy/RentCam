import React, { useState } from 'react';
import { Award, Building2, CheckCircle2, Clock, FileCheck2, Info, ShieldCheck } from 'lucide-react';
import type { SupportedLanguage } from '../../shared/types/domain';
import type { TrustBadgeDescriptor } from '../../shared/types/trust';

function BadgeIcon({ code }: { code: TrustBadgeDescriptor['code'] }) {
  switch (code) {
    case 'identity_verified':
      return <ShieldCheck className="h-3.5 w-3.5 shrink-0" />;
    case 'verified_agency':
      return <Building2 className="h-3.5 w-3.5 shrink-0" />;
    case 'documents_reviewed':
      return <FileCheck2 className="h-3.5 w-3.5 shrink-0" />;
    case 'listing_reviewed':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    case 'established_member':
      return <Award className="h-3.5 w-3.5 shrink-0" />;
    default:
      return <Clock className="h-3.5 w-3.5 shrink-0" />;
  }
}

export function TrustBadgeBar({
  badges,
  language,
  compact = false,
}: {
  badges?: TrustBadgeDescriptor[] | null;
  language: SupportedLanguage;
  compact?: boolean;
}) {
  const [openCode, setOpenCode] = useState<string | null>(null);

  if (!badges || badges.length === 0) return null;

  // On compact marketplace cards, cap at max 2 highest-signal indicators to prevent visual clutter
  const visibleBadges = compact
    ? badges
        .filter((b) =>
          ['identity_verified', 'verified_agency', 'documents_reviewed', 'listing_reviewed'].includes(
            b.code,
          ),
        )
        .slice(0, 2)
    : badges;

  if (visibleBadges.length === 0) return null;

  const activeExplanation = visibleBadges.find((b) => b.code === openCode) ?? null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleBadges.map((badge) => {
          const isEmerald = badge.tone === 'emerald';
          const isSlate = badge.tone === 'slate';
          const toneCls = isEmerald
            ? 'border-[#14532D]/25 bg-[#EAF3EF] text-[#14532D]'
            : isSlate
              ? 'border-[#D8D4CA] bg-[#F7F7F5] text-[#2D3832]'
              : 'border-[#E2E4DF] bg-white text-[#5D6962]';

          return (
            <button
              key={badge.code}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenCode((prev) => (prev === badge.code ? null : badge.code));
              }}
              title={language === 'fr' ? badge.explanationFr : badge.explanationEn}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-[#14532D]/40 ${toneCls}`}
            >
              <BadgeIcon code={badge.code} />
              <span>{language === 'fr' ? badge.labelFr : badge.labelEn}</span>
              {!compact && <Info className="h-3 w-3 opacity-60" />}
            </button>
          );
        })}
      </div>

      {activeExplanation && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-lg border border-[#E2E4DF] bg-[#FBFBF9] px-3 py-2 text-[11px] leading-relaxed text-[#4B5750]"
        >
          <span className="font-semibold text-[#141A17]">
            {language === 'fr' ? activeExplanation.labelFr : activeExplanation.labelEn}:{' '}
          </span>
          {language === 'fr' ? activeExplanation.explanationFr : activeExplanation.explanationEn}
        </div>
      )}
    </div>
  );
}
