import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { CAMEROON_CITIES, CAMEROON_REGIONS } from '../../../shared/constants/cameroon';
import { profileSetupSchema, validateCountryPhoneNumber } from '../../../shared/validation/cameroon';
import { AnimatedEntrance, RentcamButton, RentcamInput, ScreenContainer } from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

export default function ProfileSetupScreen() {
  const { session, profile, updateProfile, consumePostAuthRedirect } = useAuth();
  const { language, setLanguage, t } = useI18n();

  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [phoneNumber, setPhoneNumber] = useState(profile?.phoneNumber ?? '+237');
  const [regionCode, setRegionCode] = useState(profile?.regionCode ?? 'CE');
  const [citySlug, setCitySlug] = useState(profile?.citySlug ?? 'yaounde');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const regionCities = useMemo(
    () => CAMEROON_CITIES.filter((c) => c.regionCode === regionCode),
    [regionCode],
  );

  if (!session) {
    return <Redirect href="/(auth)/login" />;
  }

  const handleSave = async () => {
    setError(null);
    const phoneCheck = validateCountryPhoneNumber(phoneNumber, 'CM');
    if (!phoneCheck.valid) {
      setError('Enter a valid Cameroon phone number (e.g., +237 677 12 34 56).');
      return;
    }

    const parsed = profileSetupSchema.safeParse({
      fullName,
      phoneNumber: phoneCheck.normalized,
      countryCode: 'CM',
      regionCode,
      citySlug,
      preferredLanguage: language,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please review your profile details.');
      return;
    }

    setSaving(true);
    const res = await updateProfile({
      fullName: parsed.data.fullName,
      phoneNumber: parsed.data.phoneNumber,
      regionCode: parsed.data.regionCode,
      citySlug: parsed.data.citySlug,
      preferredLanguage: parsed.data.preferredLanguage,
      onboardingCompleted: true,
    });
    setSaving(false);

    if (res.error) {
      setError(res.error);
      return;
    }
    const target = consumePostAuthRedirect();
    router.replace((target ?? '/(tabs)') as '/(tabs)');
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <Text style={styles.title}>{t.profileSetup.profileTitle}</Text>
        <Text style={styles.subtitle}>{t.profileSetup.profileSubtitle}</Text>

        <RentcamInput label={t.auth.fullNameLabel} value={fullName} onChangeText={setFullName} />
        <RentcamInput
          label={t.profileSetup.phoneLabel}
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          keyboardType="phone-pad"
          placeholder="+237 677 00 00 00"
        />

        <Text style={styles.sectionLabel}>{t.profileSetup.regionLabel}</Text>
        <View style={styles.grid}>
          {CAMEROON_REGIONS.map((reg) => (
            <Pressable
              key={reg.code}
              onPress={() => {
                setRegionCode(reg.code);
                const firstCity = CAMEROON_CITIES.find((c) => c.regionCode === reg.code);
                if (firstCity) setCitySlug(firstCity.slug);
              }}
              style={[styles.selectorBtn, regionCode === reg.code && styles.selectorBtnActive]}
            >
              <Text style={[styles.selectorText, regionCode === reg.code && styles.selectorTextActive]}>
                {language === 'fr' ? reg.nameFr : reg.nameEn}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionLabel}>{t.profileSetup.cityLabel}</Text>
        <View style={styles.grid}>
          {regionCities.map((city) => (
            <Pressable
              key={city.slug}
              onPress={() => setCitySlug(city.slug)}
              style={[styles.selectorBtn, citySlug === city.slug && styles.selectorBtnActive]}
            >
              <Text style={[styles.selectorText, citySlug === city.slug && styles.selectorTextActive]}>
                {language === 'fr' ? city.nameFr : city.nameEn}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.sectionLabel}>{t.profileSetup.languageLabel}</Text>
        <View style={styles.grid}>
          {(['en', 'fr'] as const).map((lang) => (
            <Pressable
              key={lang}
              onPress={() => setLanguage(lang)}
              style={[styles.selectorBtn, language === lang && styles.selectorBtnActive]}
            >
              <Text style={[styles.selectorText, language === lang && styles.selectorTextActive]}>
                {lang === 'en' ? 'English' : 'Francais'}
              </Text>
            </Pressable>
          ))}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <RentcamButton label={t.profileSetup.saveProfile} onPress={handleSave} loading={saving} />
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { ...typography.display, color: colors.textPrimary, marginTop: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  sectionLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs, marginTop: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md },
  selectorBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selectorBtnActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  selectorText: { fontSize: 13, fontWeight: '500', color: colors.textPrimary },
  selectorTextActive: { color: '#FFFFFF' },
  error: { color: colors.error, fontSize: 13, marginBottom: spacing.md },
});
