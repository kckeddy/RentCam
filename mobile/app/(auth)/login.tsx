import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { loginSchema } from '../../../shared/validation/cameroon';
import { AnimatedEntrance, RentcamButton, RentcamCard, RentcamInput, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, spacing, typography } from '../../src/theme/tokens';

export default function LoginScreen() {
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const { signIn, configured, postAuthRedirect, setPostAuthRedirect, consumePostAuthRedirect } = useAuth();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (redirect && redirect.startsWith('/')) {
      setPostAuthRedirect(redirect);
    }
  }, [redirect, setPostAuthRedirect]);

  const handleLogin = async () => {
    setError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }

    setSubmitting(true);
    const result = await signIn(parsed.data.email, parsed.data.password);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    const target = (redirect && redirect.startsWith('/') ? redirect : null) ?? consumePostAuthRedirect();
    router.replace((target ?? '/') as '/');
  };

  const pendingTarget = redirect ?? postAuthRedirect;

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.auth.loginTitle}</Text>
        <Text style={styles.subtitle}>{t.auth.loginSubtitle}</Text>

        {pendingTarget === '/submit-listing' ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>
              {t.owner.listYourProperty}: Sign in or create an account and you will be taken straight into the property submission wizard.
            </Text>
          </RentcamCard>
        ) : null}

        {!configured ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>
              Supabase environment variables are not set. Connect EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY to authenticate.
            </Text>
          </RentcamCard>
        ) : null}

        <RentcamInput
          label={t.auth.emailLabel}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <RentcamInput
          label={t.auth.passwordLabel}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          textContentType="password"
        />

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.actions}>
          <RentcamButton label={t.auth.signInCta} onPress={handleLogin} loading={submitting} />
          <RentcamButton
            label={t.auth.forgotLink}
            variant="ghost"
            onPress={() => router.push('/(auth)/forgot-password')}
          />
          <RentcamButton
            label={t.auth.registerCta}
            variant="secondary"
            onPress={() =>
              router.push(
                pendingTarget
                  ? { pathname: '/(auth)/register', params: { redirect: pendingTarget } }
                  : '/(auth)/register',
              )
            }
          />
        </View>

        <Text style={styles.phoneNote}>{t.auth.phoneAuthNote}</Text>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  noticeCard: { backgroundColor: colors.surfaceMuted, marginBottom: spacing.md },
  noticeText: { color: colors.textSecondary, fontSize: 13 },
  errorText: { color: colors.error, fontSize: 13, marginBottom: spacing.md },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  phoneNote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.lg },
});
