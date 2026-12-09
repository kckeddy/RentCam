import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AnimatedEntrance, RentcamButton, RentcamInput, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function ForgotPasswordScreen() {
  const { sendPasswordResetEmail } = useAuth();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    setLoading(true);
    const res = await sendPasswordResetEmail(email);
    setLoading(false);
    setFeedback(res.error ?? 'If an account matches this email, a reset link has been sent.');
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.auth.forgotTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.forgotSubtitle}</Text>

        <RentcamInput
          label={t.auth.emailLabel}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}

        <View style={styles.actions}>
          <RentcamButton label={t.auth.sendResetCta} onPress={handleSubmit} loading={loading} />
          <RentcamButton
            label={t.auth.signInCta}
            variant="secondary"
            onPress={() => router.back()}
          />
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  feedback: { ...typography.body, color: colors.primary, marginBottom: spacing.md },
  actions: { gap: spacing.sm },
});
