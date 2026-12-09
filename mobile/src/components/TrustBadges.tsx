import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Award, Building2, CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react-native';
import type { SupportedLanguage } from '../../../shared/types/domain';
import type { TrustBadgeDescriptor } from '../../../shared/types/trust';
import { colors, radius, spacing } from '../theme/tokens';

function renderBadgeIcon(code: TrustBadgeDescriptor['code'], color: string) {
  switch (code) {
    case 'identity_verified':
      return <ShieldCheck size={12} color={color} />;
    case 'verified_agency':
      return <Building2 size={12} color={color} />;
    case 'documents_reviewed':
      return <FileCheck2 size={12} color={color} />;
    case 'listing_reviewed':
      return <CheckCircle2 size={12} color={color} />;
    default:
      return <Award size={12} color={color} />;
  }
}

export function TrustBadges({
  badges,
  language,
  compact = false,
}: {
  badges?: TrustBadgeDescriptor[] | null;
  language: SupportedLanguage;
  compact?: boolean;
}) {
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  if (!badges || badges.length === 0) return null;

  const visible = compact
    ? badges
        .filter((b) =>
          ['identity_verified', 'verified_agency', 'documents_reviewed', 'listing_reviewed'].includes(
            b.code,
          ),
        )
        .slice(0, 2)
    : badges;

  if (visible.length === 0) return null;

  const activeExplanation = visible.find((b) => b.code === expandedCode) ?? null;

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {visible.map((badge) => {
          const isEmerald = badge.tone === 'emerald';
          const textColor = isEmerald ? colors.primary : colors.textSecondary;
          return (
            <Pressable
              key={badge.code}
              onPress={(e) => {
                e.stopPropagation();
                if (!compact) {
                  setExpandedCode((prev) => (prev === badge.code ? null : badge.code));
                }
              }}
              style={[
                styles.chip,
                isEmerald ? styles.chipEmerald : styles.chipNeutral,
              ]}
            >
              {renderBadgeIcon(badge.code, textColor)}
              <Text style={[styles.chipText, { color: textColor }]} numberOfLines={1}>
                {language === 'fr' ? badge.labelFr : badge.labelEn}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {!compact && activeExplanation ? (
        <View style={styles.tooltipBox}>
          <Text style={styles.tooltipText}>
            <Text style={styles.tooltipTitle}>
              {language === 'fr' ? activeExplanation.labelFr : activeExplanation.labelEn}:{' '}
            </Text>
            {language === 'fr' ? activeExplanation.explanationFr : activeExplanation.explanationEn}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  chipEmerald: {
    backgroundColor: '#EAF3EF',
    borderColor: '#C4DED1',
  },
  chipNeutral: {
    backgroundColor: '#F7F6F2',
    borderColor: colors.border,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  tooltipBox: {
    backgroundColor: '#FBFBF9',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.xs,
  },
  tooltipTitle: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  tooltipText: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary,
  },
});
