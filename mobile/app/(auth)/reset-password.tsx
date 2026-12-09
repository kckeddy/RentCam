import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AnimatedEntrance, RentcamButton, RentcamInput, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function ResetPasswordScreen() {
  const { updatePassword, session } = useAuth();
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    setError(null);
    if (!session) {
      setError('Open the password reset link from your email to restore an authorized recovery session.');
      return;
    }
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Password must be 8+ characters with an uppercase letter and a number.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    const res = await updatePassword(password);
    setLoading(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    router.replace('/(tabs)');
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.auth.resetTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.resetSubtitle}</Text>

        <RentcamInput label={t.auth.passwordLabel} value={password} onChangeText={setPassword} secureTextEntry />
        <RentcamInput label={t.auth.confirmPasswordLabel} value={confirm} onChangeText={setConfirm} secureTextEntry />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.actions}>
          <RentcamButton label={t.auth.updatePasswordCta} onPress={handleReset} loading={loading} />
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  error: { color: colors.error, fontSize: 13, marginBottom: spacing.md },
  actions: { gap: spacing.sm },
});
