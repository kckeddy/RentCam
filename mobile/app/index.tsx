import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import { colors, spacing } from '../src/theme/tokens';

export default function SplashScreen() {
  const { loading, session, profile, configured } = useAuth();
  const { t } = useI18n();

  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => {
      if (!session) {
        router.replace('/onboarding');
      } else if (!profile?.onboardingCompleted) {
        router.replace('/(onboarding)/account-type');
      } else {
        router.replace('/(tabs)');
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [loading, session, profile]);

  return (
    <View style={styles.container}>
      <View style={styles.emblem}>
        <Text style={styles.emblemGlyph}>R</Text>
      </View>
      <Text style={styles.wordmark}>{t.brand.name}</Text>
      <Text style={styles.tagline}>{t.brand.tagline}</Text>
      <Text style={styles.market}>{t.brand.marketLabel}</Text>
      <View style={styles.loaderWrap}>
        <ActivityIndicator color={colors.accent} />
        {!configured ? (
          <Text style={styles.configNote}>
            Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to connect backend
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  emblem: {
    width: 72,
    height: 72,
    borderRadius: 18,
    backgroundColor: 'rgba(182, 141, 64, 0.16)',
    borderWidth: 1,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emblemGlyph: { color: colors.accent, fontSize: 34, fontWeight: '700' },
  wordmark: { color: '#FFFFFF', fontSize: 32, fontWeight: '700', letterSpacing: 2 },
  tagline: { color: '#DCE7E2', fontSize: 15, marginTop: spacing.xs },
  market: { color: colors.accent, fontSize: 12, marginTop: spacing.sm },
  loaderWrap: { marginTop: spacing.xl, alignItems: 'center' },
  configNote: { color: '#DCE7E2', fontSize: 12, textAlign: 'center', marginTop: spacing.md, maxWidth: 280 },
});
