import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import type { PropertyListing } from '../../../shared/types/marketplace';
import { PropertyCard, PropertyCardSkeleton } from '../../src/components/PropertyCard';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { useMarketplace } from '../../src/contexts/MarketplaceContext';
import { fetchSavedProperties } from '../../src/services/marketplace';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function SavedScreen() {
  const { user } = useAuth();
  const { language, t } = useI18n();
  const { savedIds, toggleSave } = useMarketplace();
  const [items, setItems] = useState<PropertyListing[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSaved = useCallback(async () => {
    if (!user?.id) {
      setItems([]);
      return;
    }
    setLoading(true);
    const list = await fetchSavedProperties(user.id);
    setItems(list);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    loadSaved();
  }, [loadSaved, savedIds.length]);

  if (!user) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <Text style={styles.title}>{t.nav.saved}</Text>
          <RentcamCard style={styles.card}>
            <Text style={styles.heading}>{t.marketplace.savedAuthTitle}</Text>
            <Text style={styles.body}>{t.marketplace.savedAuthBody}</Text>
            <View style={styles.ctaWrap}>
              <RentcamButton label={t.auth.signInCta} onPress={() => router.push('/(auth)/login')} />
            </View>
          </RentcamCard>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.nav.saved}</Text>

        {loading ? (
          <View style={styles.list}>
            <PropertyCardSkeleton />
          </View>
        ) : items.length === 0 ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.heading}>{t.marketplace.savedEmptyTitle}</Text>
            <Text style={styles.body}>{t.marketplace.savedEmptyBody}</Text>
            <View style={styles.ctaWrap}>
              <RentcamButton
                label={t.marketplace.exploreAllCta}
                variant="secondary"
                onPress={() => router.push('/(tabs)/explore')}
              />
            </View>
          </RentcamCard>
        ) : (
          <View style={styles.list}>
            {items.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={async () => {
                  await toggleSave(prop.id);
                  setItems((prev) => prev.filter((item) => item.id !== prop.id));
                }}
              />
            ))}
          </View>
        )}
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: {
    ...typography.display,
    color: colors.textPrimary,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  heading: {
    ...typography.heading,
    color: colors.textPrimary,
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
  },
  ctaWrap: {
    marginTop: spacing.xs,
  },
  list: {
    gap: spacing.md,
  },
});
