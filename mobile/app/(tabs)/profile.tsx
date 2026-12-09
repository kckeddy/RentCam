import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { ACCOUNT_CATEGORY_METADATA, SELF_SERVICE_CATEGORIES } from '../../../shared/security/rbac';
import type { AccountCategory } from '../../../shared/types/domain';
import type { VerificationWorkflowStatus } from '../../../shared/types/trust';
import { AnimatedEntrance, RentcamButton, RentcamCard, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { fetchMobileIdentityStatus } from '../../src/services/trust';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const { session, profile, roles, adoptAccountCategory, signOut, setPostAuthRedirect } = useAuth();
  const { language, setLanguage, t } = useI18n();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [updatingRole, setUpdatingRole] = useState(false);
  const [idVerifyStatus, setIdVerifyStatus] = useState<{
    workflowStatus: VerificationWorkflowStatus;
    adminFeedback: string | null;
    countryCode: string;
    documentType: string | null;
  } | null>(null);

  useEffect(() => {
    if (!session?.user?.id) {
      setIdVerifyStatus(null);
      return;
    }
    fetchMobileIdentityStatus(session.user.id)
      .then((res) => setIdVerifyStatus(res))
      .catch(() => {});
  }, [session?.user?.id]);

  const handleCategorySwitch = async (cat: AccountCategory) => {
    setFeedback(null);
    setUpdatingRole(true);
    const res = await adoptAccountCategory(cat);
    setUpdatingRole(false);
    setFeedback(res.error ?? `Account updated to ${cat.replace(/_/g, ' ')}.`);
  };

  if (!session) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <Text style={styles.title}>{t.nav.profile}</Text>
          <RentcamCard style={styles.card}>
            <Text style={styles.name}>Sign in to RENTCAM</Text>
            <Text style={styles.meta}>
              Manage your account type, saved homes, enquiries, and property submissions.
            </Text>
            <View style={styles.actions}>
              <RentcamButton label={t.auth.signInCta} onPress={() => router.push('/(auth)/login')} />
              <RentcamButton
                label={t.auth.registerCta}
                variant="secondary"
                onPress={() => router.push('/(auth)/register')}
              />
              <RentcamButton
                label={t.owner.listYourProperty}
                variant="secondary"
                onPress={() => {
                  setPostAuthRedirect('/submit-listing');
                  router.push({ pathname: '/(auth)/login', params: { redirect: '/submit-listing' } });
                }}
              />
            </View>
          </RentcamCard>

          <Text style={styles.sectionTitle}>Language</Text>
          <View style={styles.row}>
            {(['en', 'fr'] as const).map((lang) => (
              <Pressable
                key={lang}
                onPress={() => setLanguage(lang)}
                style={[styles.langBtn, language === lang && styles.langBtnActive]}
              >
                <Text style={[styles.langText, language === lang && styles.langTextActive]}>
                  {lang === 'en' ? 'English' : 'Francais'}
                </Text>
              </Pressable>
            ))}
          </View>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.nav.profile}</Text>

        <RentcamCard style={styles.card}>
          <Text style={styles.name}>{profile?.fullName || 'RENTCAM Member'}</Text>
          <Text style={styles.meta}>{profile?.email}</Text>
          <Text style={styles.meta}>
            {profile?.phoneNumber || 'Phone not set'} · {profile?.countryCode ?? 'CM'}
          </Text>
          <Text style={styles.meta}>
            {t.profileSetup.verificationLabel}: {profile?.verificationStatus ?? 'unverified'}
          </Text>
          <Text style={styles.rolesText}>Active roles: {roles.join(', ') || 'regular_user'}</Text>
        </RentcamCard>

        <RentcamCard style={styles.card}>
          <Text style={styles.sectionTitle}>{t.trust.verificationCentreTitle}</Text>
          <Text style={styles.meta}>
            {t.trust.individualTab}: {idVerifyStatus?.workflowStatus ?? 'NOT_SUBMITTED'}
          </Text>
          {idVerifyStatus?.adminFeedback ? (
            <Text style={styles.helperText}>{idVerifyStatus.adminFeedback}</Text>
          ) : (
            <Text style={styles.helperText}>
              {language === 'fr'
                ? 'Deposez votre piece d’identite ou dossier d’agence dans l’espace Verification du portail web RENTCAM.'
                : 'Upload confidential CNI / Passport or Agency RCCM documents securely via the RENTCAM Trust & Verification Centre.'}
            </Text>
          )}
        </RentcamCard>

        <View style={[styles.submitWrap, { gap: 8 }]}>
          <RentcamButton
            label={t.owner.listYourProperty}
            onPress={() => router.push('/submit-listing')}
          />
          <RentcamButton
            label={t.owner.dashboardTitle}
            variant="secondary"
            onPress={() => router.push('/owner-dashboard')}
          />
          <RentcamButton
            label={t.transactions.buyerDashboardTab}
            variant="secondary"
            onPress={() => router.push('/buyer-dashboard')}
          />
          <RentcamButton
            label={t.hospitality.myReservationsTab}
            variant="secondary"
            onPress={() => router.push('/reservations')}
          />
          <RentcamButton
            label={t.hospitality.operatorConsoleTab}
            variant="secondary"
            onPress={() => router.push('/operator-hospitality')}
          />
        </View>

        <Text style={styles.sectionTitle}>Language</Text>
        <View style={styles.row}>
          {(['en', 'fr'] as const).map((lang) => (
            <Pressable
              key={lang}
              onPress={() => setLanguage(lang)}
              style={[styles.langBtn, language === lang && styles.langBtnActive]}
            >
              <Text style={[styles.langText, language === lang && styles.langTextActive]}>
                {lang === 'en' ? 'English' : 'Francais'}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Account Category Upgrade</Text>
        <Text style={styles.helperText}>
          Activate owner, agent, agency, or guesthouse tools on this same account without creating a duplicate account.
        </Text>
        <View style={styles.list}>
          {SELF_SERVICE_CATEGORIES.map((cat) => {
            const meta = ACCOUNT_CATEGORY_METADATA[cat];
            const active = profile?.primaryAccountCategory === cat;
            return (
              <Pressable
                key={cat}
                disabled={updatingRole}
                onPress={() => handleCategorySwitch(cat)}
                style={[styles.catBtn, active && styles.catBtnActive]}
              >
                <Text style={[styles.catLabel, active && styles.catLabelActive]}>
                  {language === 'fr' ? meta.titleFr : meta.titleEn}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}

        <View style={styles.actions}>
          <RentcamButton
            label="Edit Profile Details"
            variant="secondary"
            onPress={() => router.push('/(onboarding)/profile-setup')}
          />
          <RentcamButton
            label={t.auth.logout}
            variant="ghost"
            onPress={async () => {
              await signOut();
              router.replace('/onboarding');
            }}
          />
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.sm, marginBottom: spacing.md },
  card: { marginBottom: spacing.lg, gap: 4 },
  name: { ...typography.heading, color: colors.textPrimary },
  meta: { ...typography.body, color: colors.textSecondary, fontSize: 14 },
  rolesText: { ...typography.caption, color: colors.primary, marginTop: 6 },
  submitWrap: { marginBottom: spacing.lg },
  sectionTitle: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.xs },
  helperText: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm },
  row: { flexDirection: 'row', gap: 8, marginBottom: spacing.lg },
  langBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  langText: { fontWeight: '600', color: colors.textPrimary },
  langTextActive: { color: '#FFFFFF' },
  list: { gap: 8, marginBottom: spacing.md },
  catBtn: {
    minHeight: 46,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  catBtnActive: { borderColor: colors.primary, backgroundColor: '#F0F6F3' },
  catLabel: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  catLabelActive: { color: colors.primary },
  feedback: { fontSize: 13, color: colors.primary, marginBottom: spacing.md },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
