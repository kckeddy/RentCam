import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AnimatedEntrance, RentcamButton, RentcamCard, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function VerifyEmailScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  const { resendVerificationEmail } = useAuth();
  const { t } = useI18n();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleResend = async () => {
    if (!email) return;
    setLoading(true);
    const res = await resendVerificationEmail(email);
    setLoading(false);
    setStatusMessage(res.error ?? 'Verification link resent.');
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.auth.verifyTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.verifySubtitle}</Text>

        <RentcamCard style={styles.card}>
          <Text style={styles.emailLabel}>{email ?? 'your email inbox'}</Text>
          {statusMessage ? <Text style={styles.statusText}>{statusMessage}</Text> : null}
        </RentcamCard>

        <View style={styles.actions}>
          {email ? (
            <RentcamButton label={t.auth.resendVerification} onPress={handleResend} loading={loading} />
          ) : null}
          <RentcamButton
            label={t.auth.signInCta}
            variant="secondary"
            onPress={() => router.replace('/(auth)/login')}
          />
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  card: { marginBottom: spacing.lg },
  emailLabel: { ...typography.heading, color: colors.primary },
  statusText: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  actions: { gap: spacing.sm },
});
