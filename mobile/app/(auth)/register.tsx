import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { registerSchema } from '../../../shared/validation/cameroon';
import { AnimatedEntrance, RentcamButton, RentcamInput, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const { signUp, postAuthRedirect, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (redirect && redirect.startsWith('/')) {
      setPostAuthRedirect(redirect);
    }
  }, [redirect, setPostAuthRedirect]);

  const pendingTarget = redirect ?? postAuthRedirect;

  const handleRegister = async () => {
    setError(null);
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      preferredLanguage: language,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please review the form');
      return;
    }

    setSubmitting(true);
    const res = await signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      fullName: parsed.data.fullName,
      preferredLanguage: parsed.data.preferredLanguage,
    });
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    if (res.needsEmailVerification) {
      router.replace({ pathname: '/(auth)/verify-email', params: { email: parsed.data.email } });
    } else {
      router.replace('/(onboarding)/account-type');
    }
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.auth.registerTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.registerSubtitle}</Text>

        <RentcamInput label={t.auth.fullNameLabel} value={fullName} onChangeText={setFullName} />
        <RentcamInput
          label={t.auth.emailLabel}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <RentcamInput
          label={t.auth.passwordLabel}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />
        <RentcamInput
          label={t.auth.confirmPasswordLabel}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
        />

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.actions}>
          <RentcamButton label={t.auth.registerCta} onPress={handleRegister} loading={submitting} />
          <RentcamButton
            label={t.auth.signInCta}
            variant="secondary"
            onPress={() =>
              router.replace(
                pendingTarget
                  ? { pathname: '/(auth)/login', params: { redirect: pendingTarget } }
                  : '/(auth)/login',
              )
            }
          />
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  errorText: { color: colors.error, fontSize: 13, marginBottom: spacing.md },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
