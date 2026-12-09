import React, { useState } from 'react';
import { ImageBackground, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { AnimatedEntrance, RentcamButton, ScreenContainer } from '../src/components/ui/Primitives';
import { ONBOARDING_SLIDE_IMAGES } from '../src/constants/visualAssets';
import { useI18n } from '../src/contexts/I18nContext';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

export default function OnboardingScreen() {
  const { language, setLanguage, t } = useI18n();
  const [step, setStep] = useState(0);
  const slides = t.onboarding.slides;
  const activeSlide = slides[step];

  return (
    <ScreenContainer>
      <View style={styles.topRow}>
        <Text style={styles.brandText}>{t.brand.name}</Text>
        <View style={styles.langSwitch}>
          <Pressable
            onPress={() => setLanguage('en')}
            style={[styles.langBtn, language === 'en' && styles.langBtnActive]}
          >
            <Text style={[styles.langLabel, language === 'en' && styles.langLabelActive]}>EN</Text>
          </Pressable>
          <Pressable
            onPress={() => setLanguage('fr')}
            style={[styles.langBtn, language === 'fr' && styles.langBtnActive]}
          >
            <Text style={[styles.langLabel, language === 'fr' && styles.langLabelActive]}>FR</Text>
          </Pressable>
        </View>
      </View>

      <AnimatedEntrance key={step}>
        <ImageBackground
          source={ONBOARDING_SLIDE_IMAGES[step]}
          style={styles.heroCard}
          imageStyle={styles.heroCardImage}
          resizeMode="cover"
        >
          <View style={styles.heroScrim} />
          <View style={styles.heroContent}>
            <Text style={styles.stepIndicator}>
              0{step + 1} / 0{slides.length}
            </Text>
            <Text style={styles.slideTitle}>{activeSlide.title}</Text>
            <Text style={styles.slideSubtitle}>{activeSlide.subtitle}</Text>
          </View>
        </ImageBackground>
      </AnimatedEntrance>

      <View style={styles.dotsRow}>
        {slides.map((_, idx) => (
          <Pressable
            key={idx}
            onPress={() => setStep(idx)}
            style={[styles.dot, idx === step && styles.dotActive]}
            accessibilityLabel={`Slide ${idx + 1}`}
          />
        ))}
      </View>

      <View style={styles.actions}>
        {step < slides.length - 1 ? (
          <RentcamButton label={t.onboarding.next} onPress={() => setStep(step + 1)} />
        ) : (
          <RentcamButton
            label={t.onboarding.getStarted}
            onPress={() => router.push('/(auth)/register')}
          />
        )}

        <RentcamButton
          label={t.onboarding.alreadyHaveAccount}
          variant="secondary"
          onPress={() => router.push('/(auth)/login')}
        />

        <RentcamButton
          label={language === 'fr' ? 'Parcourir les annonces publiques' : 'Browse Public Listings'}
          variant="ghost"
          onPress={() => router.replace('/(tabs)')}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  brandText: { fontSize: 20, fontWeight: '700', color: colors.primary, letterSpacing: 1 },
  langSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    padding: 4,
  },
  langBtn: { minWidth: 44, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  langBtnActive: { backgroundColor: colors.surface },
  langLabel: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  langLabelActive: { color: colors.primary },
  heroCard: {
    minHeight: 310,
    borderRadius: radius.xl,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  heroCardImage: { borderRadius: radius.xl },
  heroScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 22, 18, 0.56)',
  },
  heroContent: { padding: spacing.xl },
  stepIndicator: { color: colors.accent, fontSize: 13, fontWeight: '700', marginBottom: spacing.sm },
  slideTitle: { ...typography.display, color: '#FFFFFF', marginBottom: spacing.sm },
  slideSubtitle: { ...typography.body, color: '#EAECE9' },
  dotsRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginVertical: spacing.lg },
  dot: { width: 24, height: 6, borderRadius: 3, backgroundColor: colors.border },
  dotActive: { width: 40, backgroundColor: colors.primary },
  actions: { gap: spacing.sm },
});
