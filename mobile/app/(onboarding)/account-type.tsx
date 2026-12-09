import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { ACCOUNT_CATEGORY_METADATA, SELF_SERVICE_CATEGORIES } from '../../../shared/security/rbac';
import type { AccountCategory } from '../../../shared/types/domain';
import { AnimatedEntrance, RentcamButton, RentcamCard, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

export default function AccountTypeSelectionScreen() {
  const { session, profile, adoptAccountCategory } = useAuth();
  const { language, t } = useI18n();
  const [selected, setSelected] = useState<AccountCategory>(profile?.primaryAccountCategory ?? 'regular_user');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }

  const handleContinue = async () => {
    setError(null);
    setSaving(true);
    const res = await adoptAccountCategory(selected);
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    router.push('/(onboarding)/profile-setup');
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.profileSetup.accountTypeTitle}</Text>
        <Text style={styles.subtitle}>{t.profileSetup.accountTypeSubtitle}</Text>

        <View style={styles.list}>
          {SELF_SERVICE_CATEGORIES.map((code) => {
            const meta = ACCOUNT_CATEGORY_METADATA[code];
            const isSelected = selected === code;
            return (
              <Pressable
                key={code}
                onPress={() => setSelected(code)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
              >
                <RentcamCard style={[styles.optionCard, isSelected && styles.optionCardSelected]}>
                  <Text style={[styles.optionTitle, isSelected && styles.optionTitleSelected]}>
                    {language === 'fr' ? meta.titleFr : meta.titleEn}
                  </Text>
                  <Text style={styles.optionDesc}>
                    {language === 'fr' ? meta.descriptionFr : meta.descriptionEn}
                  </Text>
                </RentcamCard>
              </Pressable>
            );
          })}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <RentcamButton label={t.onboarding.next} onPress={handleContinue} loading={saving} />
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  list: { gap: spacing.sm, marginBottom: spacing.lg },
  optionCard: { borderRadius: radius.lg },
  optionCardSelected: { borderColor: colors.primary, borderWidth: 2, backgroundColor: '#F0F6F3' },
  optionTitle: { ...typography.heading, color: colors.textPrimary, marginBottom: 4 },
  optionTitleSelected: { color: colors.primary },
  optionDesc: { ...typography.body, color: colors.textSecondary, fontSize: 13 },
  error: { color: colors.error, fontSize: 13, marginBottom: spacing.md },
});
