import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'motion/react';
import { RentcamBrand, RovanSignature } from './brand/RentcamBrand';
import {
  Bookmark,
  CheckCircle2,
  Compass,
  Home,
  MapPin,
  MessageSquare,
  Search,
  User,
} from 'lucide-react';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  useWebSupabaseState,
} from '../lib/supabase';
import {
  BRAND_VISUALS,
  CATEGORY_CARD_IMAGES,
  DESTINATION_IMAGES,
} from '../constants/visualAssets';
import { useSupabaseVisualAssets } from '../hooks/useSupabaseVisualAssets';
import { PropertyPhoto } from './PropertyMedia';
import { getTranslations } from '../../shared/i18n/translations';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  formatMinorUnitsMoney,
} from '../../shared/constants/cameroon';
import {
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
} from '../../shared/constants/marketplace';
import {
  ACCOUNT_CATEGORY_METADATA,
  SELF_SERVICE_CATEGORIES,
} from '../../shared/security/rbac';
import {
  PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
  classifySignupEmailError,
  isDuplicateSignupResponse,
  profileSetupSchema,
  validateCountryPhoneNumber,
  validateForgotPasswordEmail,
  validateRegisterFields,
  validateSignInFields,
} from '../../shared/validation/cameroon';
import type { AccountCategory, AppRole, SupportedLanguage, UserProfile } from '../../shared/types/domain';
import type { HomeCategoryCardId, PropertyListing } from '../../shared/types/marketplace';

type MobileScreenId =
  | 'splash'
  | 'onboarding'
  | 'login'
  | 'register'
  | 'verify-email'
  | 'forgot-password'
  | 'reset-password'
  | 'account-type'
  | 'profile-setup'
  | 'home'
  | 'explore'
  | 'saved'
  | 'messages'
  | 'profile';

const ONBOARDING_IMAGES = BRAND_VISUALS.onboardingSlides;

const BRAND_EMBLEM = BRAND_VISUALS.emblem;

const SCREEN_LIST: { id: MobileScreenId; label: string }[] = [
  { id: 'splash', label: '01. Splash Screen' },
  { id: 'onboarding', label: '02. Welcome / Onboarding' },
  { id: 'login', label: '03. Login' },
  { id: 'register', label: '04. Registration' },
  { id: 'verify-email', label: '05. Email Verification' },
  { id: 'forgot-password', label: '06. Forgot Password' },
  { id: 'reset-password', label: '07. Password Reset' },
  { id: 'account-type', label: '08. Account Type Selection' },
  { id: 'profile-setup', label: '09. Profile Setup' },
  { id: 'home', label: '10. Phase 2 Home & Explore' },
];

export function MobilePreview({
  language,
  onLanguageChange,
  session,
  profile,
  roles,
  onSessionRefresh,
}: {
  language: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  session: Session | null;
  profile: UserProfile | null;
  roles: AppRole[];
  onSessionRefresh: () => Promise<void>;
}) {
  const t = getTranslations(language);
  const { resolveAssetUrl, resolveHomeCardUrl, resolveDestinationUrl } = useSupabaseVisualAssets();
  const [screen, setScreen] = useState<MobileScreenId>('home');
  const onboardingKeys = ['onboarding_villa', 'onboarding_coast', 'onboarding_skyline'] as const;
  const [slideIdx, setSlideIdx] = useState(0);

  // Phase 2 preview search state
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewCard, setPreviewCard] = useState<HomeCategoryCardId | undefined>(undefined);
  const [previewProperties, setPreviewProperties] = useState<PropertyListing[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  const supabaseState = useWebSupabaseState();

  // Independent Sign In & Create Account states
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginTouched, setLoginTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });

  const [registerFullName, setRegisterFullName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('');
  const [registerTouched, setRegisterTouched] = useState<{
    fullName: boolean;
    email: boolean;
    password: boolean;
    confirmPassword: boolean;
  }>({
    fullName: false,
    email: false,
    password: false,
    confirmPassword: false,
  });

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotTouched, setForgotTouched] = useState(false);
  const [resetPassword, setResetPassword] = useState('');

  // Profile setup states
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [phoneNumber, setPhoneNumber] = useState(profile?.phoneNumber ?? '+237');
  const [regionCode, setRegionCode] = useState(profile?.regionCode ?? 'CE');
  const [citySlug, setCitySlug] = useState(profile?.citySlug ?? 'yaounde');
  const [selectedCategory, setSelectedCategory] = useState<AccountCategory>(
    profile?.primaryAccountCategory ?? 'regular_user',
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [canOfferResend, setCanOfferResend] = useState(false);
  const [duplicateEmailDetected, setDuplicateEmailDetected] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const formatClientDbError = (message: string) => {
    if (/schema cache|could not find the table|relation .* does not exist|PGRST205/i.test(message)) {
      return 'Database tables are not initialized yet. Copy and run the Setup SQL script in your Supabase SQL Editor first.';
    }
    return message;
  };

  useEffect(() => {
    if (!profile) return;
    if (profile.fullName) setFullName(profile.fullName);
    if (profile.phoneNumber) setPhoneNumber(profile.phoneNumber);
    if (profile.regionCode) setRegionCode(profile.regionCode);
    if (profile.citySlug) setCitySlug(profile.citySlug);
    if (profile.primaryAccountCategory) setSelectedCategory(profile.primaryAccountCategory);
  }, [profile]);

  useEffect(() => {
    const params = new URLSearchParams({ pageSize: '6' });
    if (previewSearch.trim()) params.set('keyword', previewSearch.trim());
    if (previewCard) params.set('homeCard', previewCard);
    setPreviewLoading(true);
    fetch(`/api/marketplace/properties?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setPreviewProperties(d.items ?? []))
      .catch(() => {})
      .finally(() => setPreviewLoading(false));
  }, [previewSearch, previewCard]);

  const citiesInRegion = useMemo(
    () => CAMEROON_CITIES.filter((c) => c.regionCode === regionCode),
    [regionCode],
  );

  const navigateProtected = (target: MobileScreenId) => {
    setErrorMsg(null);
    setFeedback(null);
    const protectedScreens: MobileScreenId[] = [
      'account-type',
      'profile-setup',
      'saved',
      'messages',
      'profile',
    ];
    if (protectedScreens.includes(target) && !session) {
      setErrorMsg('Protected screen: Sign in with a verified Supabase account first.');
      setScreen('login');
      return;
    }
    setScreen(target);
  };

  const signInValidation = validateSignInFields(
    { email: loginEmail, password: loginPassword },
    language,
  );
  const registerValidation = validateRegisterFields(
    {
      fullName: registerFullName,
      email: registerEmail,
      password: registerPassword,
      confirmPassword: registerConfirmPassword,
    },
    language,
  );
  const forgotValidation = validateForgotPasswordEmail(forgotEmail, language);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setLoginTouched({ email: true, password: true });

    if (!signInValidation.isValid) {
      setErrorMsg(
        signInValidation.errors.email ?? signInValidation.errors.password ?? 'Invalid credentials',
      );
      return;
    }

    setBusy(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setErrorMsg('Supabase client keys (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: signInValidation.normalizedEmail,
        password: loginPassword,
      });
      if (error) {
        const classified = classifySignupEmailError(error, language);
        setErrorMsg(classified.message);
        if (classified.canResend) {
          setCanOfferResend(true);
          setPendingVerifyEmail(signInValidation.normalizedEmail);
        }
        return;
      }
      setLoginPassword('');
      setLoginTouched({ email: false, password: false });
      await onSessionRefresh();
      setScreen('home');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setFeedback(null);
    setCanOfferResend(false);
    setDuplicateEmailDetected(false);
    setRegisterTouched({
      fullName: true,
      email: true,
      password: true,
      confirmPassword: true,
    });

    if (!registerValidation.isValid) {
      setErrorMsg(
        registerValidation.errors.fullName ??
          registerValidation.errors.email ??
          registerValidation.errors.password ??
          registerValidation.errors.confirmPassword ??
          'Please verify your registration fields',
      );
      return;
    }

    setBusy(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setErrorMsg('Supabase client keys (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email: registerValidation.normalizedEmail,
        password: registerPassword,
        options: {
          emailRedirectTo: PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
          data: { full_name: registerValidation.normalizedFullName, preferred_language: language },
        },
      });
      if (error) {
        const classified = classifySignupEmailError(error, language);
        setErrorMsg(classified.message);
        if (classified.kind === 'already_registered') {
          setDuplicateEmailDetected(true);
          setLoginEmail(registerValidation.normalizedEmail);
          setForgotEmail(registerValidation.normalizedEmail);
        }
        if (classified.canResend) {
          setCanOfferResend(true);
          setPendingVerifyEmail(registerValidation.normalizedEmail);
        }
        return;
      }
      if (data.session) {
        setRegisterPassword('');
        setRegisterConfirmPassword('');
        await onSessionRefresh();
        setScreen('account-type');
        return;
      }
      if (isDuplicateSignupResponse(data)) {
        const classified = classifySignupEmailError({ code: 'user_already_exists' }, language);
        setDuplicateEmailDetected(true);
        setLoginEmail(registerValidation.normalizedEmail);
        setForgotEmail(registerValidation.normalizedEmail);
        setErrorMsg(classified.message);
        return;
      }
      if (!data.user) {
        setErrorMsg(
          language === 'fr'
            ? 'Impossible de confirmer la création du compte. Veuillez réessayer.'
            : 'Unable to confirm account creation. Please try again.',
        );
        return;
      }

      setLoginEmail(registerValidation.normalizedEmail);
      setPendingVerifyEmail(registerValidation.normalizedEmail);
      setRegisterPassword('');
      setRegisterConfirmPassword('');
      setResendCooldown(60);
      setFeedback(t.auth.verifySubtitle);
      setScreen('verify-email');
    } catch (err) {
      const classified = classifySignupEmailError(
        err instanceof Error ? { message: err.message } : undefined,
        language,
      );
      setErrorMsg(classified.message);
      if (classified.canResend) {
        setCanOfferResend(true);
        setPendingVerifyEmail(registerValidation.normalizedEmail);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async (targetEmail?: string) => {
    if (resending || resendCooldown > 0) return;
    const candidate = (targetEmail ?? pendingVerifyEmail ?? registerEmail ?? loginEmail).trim();
    const validation = validateForgotPasswordEmail(candidate, language);
    setErrorMsg(null);
    setFeedback(null);

    if (!validation.isValid) {
      setErrorMsg(validation.error ?? 'Please enter a valid email address.');
      return;
    }

    setResending(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setErrorMsg('Supabase client keys (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
        return;
      }
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: validation.normalizedEmail,
        options: {
          emailRedirectTo: PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
        },
      });
      if (error) {
        const classified = classifySignupEmailError(error, language);
        setErrorMsg(classified.message);
        return;
      }
      setPendingVerifyEmail(validation.normalizedEmail);
      setResendCooldown(60);
      setCanOfferResend(false);
      setFeedback(
        language === 'fr'
          ? `Nouvel e-mail envoyé à ${validation.normalizedEmail}. Vérifiez aussi vos spams.`
          : `New confirmation email sent to ${validation.normalizedEmail}. Please also check spam.`,
      );
    } catch (err) {
      const classified = classifySignupEmailError(
        err instanceof Error ? { message: err.message } : undefined,
        language,
      );
      setErrorMsg(classified.message);
    } finally {
      setResending(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setFeedback(null);
    setForgotTouched(true);

    if (!forgotValidation.isValid) {
      setErrorMsg(forgotValidation.error ?? 'Please enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setErrorMsg('Supabase client keys are not configured.');
        return;
      }
      const { error } = await supabase.auth.resetPasswordForEmail(
        forgotValidation.normalizedEmail,
        {
          redirectTo: PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
        },
      );
      if (error) {
        setErrorMsg(classifySignupEmailError(error, language).message);
        return;
      }
      setFeedback('Password recovery email sent if the account exists.');
    } catch (err) {
      setErrorMsg(
        classifySignupEmailError(
          err instanceof Error ? { message: err.message } : undefined,
          language,
        ).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase || !session) {
      setErrorMsg('An active recovery session from your email link is required.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: resetPassword });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setResetPassword('');
      setFeedback('Password updated.');
      setScreen('home');
    } finally {
      setBusy(false);
    }
  };

  const handleAdoptCategory = async (category: AccountCategory) => {
    setErrorMsg(null);
    setFeedback(null);
    setSelectedCategory(category);
    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase || !session) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('adopt_account_category', {
        target_category: category,
      });
      if (error) {
        setErrorMsg(formatClientDbError(error.message));
        return;
      }
      await onSessionRefresh();
      setFeedback(`Category updated to ${category.replace(/_/g, ' ')}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const phoneCheck = validateCountryPhoneNumber(phoneNumber, 'CM');
    if (!phoneCheck.valid) {
      setErrorMsg('Enter a valid Cameroon phone number (e.g., +237 677 12 34 56).');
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
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid profile fields');
      return;
    }
    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase || !session) {
      setErrorMsg('Sign in required to save profile.');
      return;
    }
    setBusy(true);
    try {
      const [{ data: regRow }, { data: cityRow }] = await Promise.all([
        supabase.from('regions').select('id').eq('code', parsed.data.regionCode).maybeSingle(),
        supabase.from('cities').select('id').eq('slug', parsed.data.citySlug).maybeSingle(),
      ]);

      const updatePayload = {
        full_name: parsed.data.fullName,
        phone_number: parsed.data.phoneNumber,
        region_id: regRow?.id ?? null,
        city_id: cityRow?.id ?? null,
        preferred_language: parsed.data.preferredLanguage,
        onboarding_completed: true,
      };

      let { data: updatedRows, error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', session.user.id)
        .select('id');

      if (!error && (!updatedRows || updatedRows.length === 0)) {
        await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const retry = await supabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', session.user.id)
          .select('id');
        updatedRows = retry.data;
        error = retry.error;
      }

      if (error) {
        setErrorMsg(formatClientDbError(error.message));
        return;
      }
      await onSessionRefresh();
      setScreen('home');
    } finally {
      setBusy(false);
    }
  };

  const isTabScreen = ['home', 'explore', 'saved', 'messages', 'profile'].includes(screen);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Screen Navigator & Architecture Notes */}
      <div className="space-y-6 lg:col-span-5">
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-6">
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            Expo Mobile Screens & Navigation
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4B5750]">
            Preview the 10 Phase 1 mobile screens implemented in <code className="font-mono text-xs">/mobile/app/</code>. Protected screens enforce real Supabase authentication.
          </p>

          {!supabaseState.checking && !supabaseState.configured && (
            <div className="mt-4 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3.5 text-xs text-[#4B5750]">
              Supabase client variables are unset. You can inspect public screens (Splash, Onboarding, Auth UI) now; connect{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> for live signup and protected tab sessions.
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
            {SCREEN_LIST.map((item) => {
              const active =
                screen === item.id || (item.id === 'home' && isTabScreen);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateProtected(item.id)}
                  className={`flex items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#14532D] text-white'
                      : 'bg-[#F7F7F5] text-[#4B5750] hover:bg-[#EFEFEA] hover:text-[#141A17]'
                  }`}
                >
                  <span>{item.label}</span>
                  {['account-type', 'profile-setup'].includes(item.id) && (
                    <span className={active ? 'text-[#DCE7E2]' : 'text-[#78837C]'}>
                      Protected
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Mobile Viewport */}
      <div className="flex justify-center lg:col-span-7">
        <div className="flex h-[740px] w-full max-w-[400px] flex-col overflow-hidden rounded-3xl border border-[#D4CFC3] bg-[#F7F7F5] shadow-sm">
          {/* Mobile Top Header */}
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-[#E2E4DF] bg-white px-5">
            <span className="font-display text-sm font-bold tracking-wide text-[#14532D]">
              {t.brand.name}
            </span>
            <span className="font-mono text-[11px] text-[#4B5750]">
              CM · XAF · {language.toUpperCase()}
            </span>
          </div>

          {/* Screen Body */}
          <div className="flex-1 overflow-y-auto p-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={screen}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="h-full"
              >
                {screen === 'splash' && (
                  <div className="flex h-full flex-col items-center justify-between rounded-2xl bg-white p-6 text-center border border-[#E2E4DF]">
                    <div className="h-3" />
                    <div className="flex flex-col items-center">
                      <RentcamBrand variant="stacked" size="md" tagline={t.brand.tagline} />
                      <button
                        type="button"
                        onClick={() => setScreen('onboarding')}
                        className="mt-7 rounded-xl bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] rentcam-press"
                      >
                        Enter Onboarding
                      </button>
                    </div>
                    <RovanSignature tone="light" size="xs" />
                  </div>
                )}

                {screen === 'onboarding' && (
                  <div className="flex h-full flex-col justify-between">
                    <div>
                      <div className="overflow-hidden rounded-2xl border border-[#E2E4DF] bg-white">
                        <div className="relative h-52 w-full bg-[#14532D]">
                          <img
                            src={resolveAssetUrl(onboardingKeys[slideIdx] || 'onboarding_villa', ONBOARDING_IMAGES[slideIdx])}
                            alt={t.onboarding.slides[slideIdx].title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                          <span className="absolute bottom-3 left-4 font-mono text-xs text-[#E5D3A8]">
                            0{slideIdx + 1} / 03
                          </span>
                        </div>
                        <div className="p-5">
                          <h3 className="font-display text-xl font-bold leading-snug text-[#141A17]">
                            {t.onboarding.slides[slideIdx].title}
                          </h3>
                          <p className="mt-2 text-sm leading-relaxed text-[#4B5750]">
                            {t.onboarding.slides[slideIdx].subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex justify-center gap-2">
                        {[0, 1, 2].map((idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSlideIdx(idx)}
                            aria-label={`Slide ${idx + 1}`}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === slideIdx ? 'w-8 bg-[#14532D]' : 'w-4 bg-[#D4CFC3]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2.5 pt-4">
                      {slideIdx < 2 ? (
                        <button
                          type="button"
                          onClick={() => setSlideIdx(slideIdx + 1)}
                          className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white"
                        >
                          {t.onboarding.next}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setScreen('register')}
                          className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white"
                        >
                          {t.onboarding.getStarted}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setScreen('login')}
                        className="min-h-[46px] w-full rounded-xl border border-[#E2E4DF] bg-white text-sm font-semibold text-[#141A17]"
                      >
                        {t.onboarding.alreadyHaveAccount}
                      </button>
                    </div>
                  </div>
                )}

                {screen === 'login' && (
                  <form onSubmit={handleLogin} noValidate className="space-y-4">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#141A17]">
                        {t.auth.loginTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[#4B5750]">{t.auth.loginSubtitle}</p>
                    </div>

                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => {
                          setLoginEmail(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setLoginTouched((prev) => ({ ...prev, email: true }))}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm text-[#141A17]"
                      />
                      {signInValidation.errors.email &&
                        (loginTouched.email || loginEmail.trim().length > 0) && (
                          <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                            {signInValidation.errors.email}
                          </span>
                        )}
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.passwordLabel}
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setLoginTouched((prev) => ({ ...prev, password: true }))}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm text-[#141A17]"
                      />
                      {signInValidation.errors.password && loginTouched.password && (
                        <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                          {signInValidation.errors.password}
                        </span>
                      )}
                    </label>

                    {errorMsg && <p className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}

                    <button
                      type="submit"
                      disabled={busy || !signInValidation.isValid}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? '...' : t.auth.signInCta}
                    </button>

                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setForgotEmail(loginEmail.trim());
                          setScreen('forgot-password');
                        }}
                        className="font-medium text-[#14532D]"
                      >
                        {t.auth.forgotLink}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setScreen('register');
                        }}
                        className="font-medium text-[#4B5750]"
                      >
                        {t.auth.registerCta}
                      </button>
                    </div>
                    <p className="border-t border-[#E2E4DF] pt-3 text-[11px] text-[#78837C]">
                      {t.auth.phoneAuthNote}
                    </p>
                  </form>
                )}

                {screen === 'register' && (
                  <form onSubmit={handleRegister} noValidate className="space-y-3.5">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#141A17]">
                        {t.auth.registerTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[#4B5750]">{t.auth.registerSubtitle}</p>
                    </div>

                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.fullNameLabel}
                      <input
                        type="text"
                        required
                        autoComplete="name"
                        value={registerFullName}
                        onChange={(e) => {
                          setRegisterFullName(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setRegisterTouched((prev) => ({ ...prev, fullName: true }))}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                      />
                      {registerValidation.errors.fullName &&
                        (registerTouched.fullName || registerFullName.trim().length > 0) && (
                          <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                            {registerValidation.errors.fullName}
                          </span>
                        )}
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={registerEmail}
                        onChange={(e) => {
                          setRegisterEmail(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setRegisterTouched((prev) => ({ ...prev, email: true }))}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                      />
                      {registerValidation.errors.email &&
                        (registerTouched.email || registerEmail.trim().length > 0) && (
                          <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                            {registerValidation.errors.email}
                          </span>
                        )}
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.passwordLabel}
                      <input
                        type="password"
                        required
                        autoComplete="new-password"
                        value={registerPassword}
                        onChange={(e) => {
                          setRegisterPassword(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setRegisterTouched((prev) => ({ ...prev, password: true }))}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                      />
                      {registerValidation.errors.password &&
                        (registerTouched.password || registerPassword.length > 0) && (
                          <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                            {registerValidation.errors.password}
                          </span>
                        )}
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.confirmPasswordLabel}
                      <input
                        type="password"
                        required
                        autoComplete="new-password"
                        value={registerConfirmPassword}
                        onChange={(e) => {
                          setRegisterConfirmPassword(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() =>
                          setRegisterTouched((prev) => ({ ...prev, confirmPassword: true }))
                        }
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                      />
                      {registerValidation.errors.confirmPassword &&
                        (registerTouched.confirmPassword || registerConfirmPassword.length > 0) && (
                          <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                            {registerValidation.errors.confirmPassword}
                          </span>
                        )}
                    </label>

                    <div className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-[11px] text-[#4B5750]">
                      <span className="font-medium text-[#141A17]">
                        {language === 'fr' ? 'Mot de passe :' : 'Password rules:'}{' '}
                      </span>
                      <span
                        className={
                          registerValidation.passwordChecks.minLength
                            ? 'text-[#14532D]'
                            : 'text-[#78837C]'
                        }
                      >
                        8+ chars
                      </span>
                      {' · '}
                      <span
                        className={
                          registerValidation.passwordChecks.hasUppercase
                            ? 'text-[#14532D]'
                            : 'text-[#78837C]'
                        }
                      >
                        A-Z
                      </span>
                      {' · '}
                      <span
                        className={
                          registerValidation.passwordChecks.hasNumber
                            ? 'text-[#14532D]'
                            : 'text-[#78837C]'
                        }
                      >
                        0-9
                      </span>
                    </div>

                    {errorMsg && (
                      <div className="space-y-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                        <p className="font-medium">{errorMsg}</p>
                        {duplicateEmailDetected && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setDuplicateEmailDetected(false);
                                setScreen('login');
                              }}
                              className="rounded-lg bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              {t.auth.signInCta}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setDuplicateEmailDetected(false);
                                setScreen('forgot-password');
                              }}
                              className="rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141A17]"
                            >
                              {t.auth.forgotLink}
                            </button>
                          </div>
                        )}
                        {canOfferResend && (
                          <button
                            type="button"
                            disabled={resending || resendCooldown > 0}
                            onClick={() => void handleResendVerification(registerValidation.normalizedEmail)}
                            className="rounded-lg border border-[#14532D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] disabled:opacity-60"
                          >
                            {resendCooldown > 0
                              ? `${t.auth.resendVerification} (${resendCooldown}s)`
                              : t.auth.resendVerification}
                          </button>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={busy || !registerValidation.isValid}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? '...' : t.auth.registerCta}
                    </button>
                  </form>
                )}

                {screen === 'verify-email' && (
                  <div className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.verifyTitle}
                    </h3>
                    <p className="text-sm text-[#4B5750]">{feedback || t.auth.verifySubtitle}</p>
                    <input
                      type="email"
                      value={pendingVerifyEmail}
                      onChange={(e) => {
                        setPendingVerifyEmail(e.target.value);
                        setErrorMsg(null);
                      }}
                      placeholder="user@domain.cm"
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 font-mono text-xs text-[#14532D]"
                    />
                    <p className="text-[11px] text-[#78837C]">
                      {language === 'fr'
                        ? 'Vérifiez vos courriers indésirables (spam) ou renvoyez le lien.'
                        : 'Check your spam or junk folder, or resend the confirmation link.'}
                    </p>
                    {errorMsg && <p className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
                    <button
                      type="button"
                      disabled={resending || resendCooldown > 0 || !pendingVerifyEmail.trim()}
                      onClick={() => void handleResendVerification(pendingVerifyEmail)}
                      className="min-h-[44px] w-full rounded-xl border border-[#14532D] bg-white text-xs font-semibold text-[#14532D] disabled:opacity-50"
                    >
                      {resendCooldown > 0
                        ? `${t.auth.resendVerification} (${resendCooldown}s)`
                        : t.auth.resendVerification}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setFeedback(null);
                        setScreen('login');
                      }}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white"
                    >
                      {t.auth.signInCta}
                    </button>
                  </div>
                )}

                {screen === 'forgot-password' && (
                  <form onSubmit={handleForgotPassword} noValidate className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.forgotTitle}
                    </h3>
                    <p className="text-xs text-[#4B5750]">{t.auth.forgotSubtitle}</p>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={forgotEmail}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          setErrorMsg(null);
                        }}
                        onBlur={() => setForgotTouched(true)}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                      />
                      {forgotValidation.error && (forgotTouched || forgotEmail.trim().length > 0) && (
                        <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                          {forgotValidation.error}
                        </span>
                      )}
                    </label>
                    {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}
                    {feedback && <p className="text-xs text-[#15803D]">{feedback}</p>}
                    <button
                      type="submit"
                      disabled={busy || !forgotValidation.isValid}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? '...' : t.auth.sendResetCta}
                    </button>
                  </form>
                )}

                {screen === 'reset-password' && (
                  <form onSubmit={handleResetPassword} noValidate className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.resetTitle}
                    </h3>
                    <p className="text-xs text-[#4B5750]">{t.auth.resetSubtitle}</p>
                    <input
                      type="password"
                      required
                      placeholder="New password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                    />
                    {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}
                    {feedback && <p className="text-xs text-[#15803D]">{feedback}</p>}
                    <button
                      type="submit"
                      disabled={busy || resetPassword.length < 8}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? '...' : t.auth.updatePasswordCta}
                    </button>
                  </form>
                )}

                {screen === 'account-type' && (
                  <div className="space-y-3">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">
                      {t.profileSetup.accountTypeTitle}
                    </h3>
                    <p className="text-xs text-[#4B5750]">{t.profileSetup.accountTypeSubtitle}</p>
                    <div className="space-y-2">
                      {SELF_SERVICE_CATEGORIES.map((code) => {
                        const meta = ACCOUNT_CATEGORY_METADATA[code];
                        const active = selectedCategory === code;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => handleAdoptCategory(code)}
                            className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                              active
                                ? 'border-[#14532D] bg-[#14532D]/5'
                                : 'border-[#E2E4DF] bg-white'
                            }`}
                          >
                            <p className="text-sm font-semibold text-[#141A17]">
                              {language === 'fr' ? meta.titleFr : meta.titleEn}
                            </p>
                            <p className="mt-0.5 text-xs text-[#4B5750]">
                              {language === 'fr' ? meta.descriptionFr : meta.descriptionEn}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                    {feedback && <p className="text-xs text-[#15803D]">{feedback}</p>}
                    <button
                      type="button"
                      onClick={() => setScreen('profile-setup')}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white"
                    >
                      {t.onboarding.next}
                    </button>
                  </div>
                )}

                {screen === 'profile-setup' && (
                  <form onSubmit={handleSaveProfile} className="space-y-3.5">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">
                      {t.profileSetup.profileTitle}
                    </h3>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t.auth.fullNameLabel}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+237 677 12 34 56"
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3.5 font-mono text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={regionCode}
                        onChange={(e) => {
                          setRegionCode(e.target.value);
                          const first = CAMEROON_CITIES.find((c) => c.regionCode === e.target.value);
                          if (first) setCitySlug(first.slug);
                        }}
                        className="min-h-[44px] rounded-xl border border-[#E2E4DF] bg-white px-3 text-xs"
                      >
                        {CAMEROON_REGIONS.map((r) => (
                          <option key={r.code} value={r.code}>
                            {language === 'fr' ? r.nameFr : r.nameEn}
                          </option>
                        ))}
                      </select>
                      <select
                        value={citySlug}
                        onChange={(e) => setCitySlug(e.target.value)}
                        className="min-h-[44px] rounded-xl border border-[#E2E4DF] bg-white px-3 text-xs"
                      >
                        {citiesInRegion.map((c) => (
                          <option key={c.slug} value={c.slug}>
                            {language === 'fr' ? c.nameFr : c.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-xl bg-[#14532D] text-sm font-semibold text-white"
                    >
                      {t.profileSetup.saveProfile}
                    </button>
                  </form>
                )}

                {screen === 'home' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="flex items-center gap-1 text-[11px] text-[#4B5750]">
                          <MapPin className="h-3 w-3 text-[#14532D]" />
                          <span>{profile?.citySlug ?? 'Yaounde'} · XAF</span>
                        </p>
                        <h3 className="font-display text-xl font-bold text-[#141A17]">
                          {profile?.fullName
                            ? `${t.home.welcomePrefix} ${profile.fullName}`
                            : t.brand.tagline}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-[#E2E4DF] bg-white px-3 py-2">
                      <Search className="h-4 w-4 text-[#4B5750]" />
                      <input
                        type="text"
                        value={previewSearch}
                        onChange={(e) => setPreviewSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setScreen('explore');
                        }}
                        placeholder={t.marketplace.searchPlaceholder}
                        className="w-full bg-transparent text-xs text-[#141A17] focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-[#14532D]/20 bg-[#14532D] px-3.5 py-2.5 text-white">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#E5D3A8]">
                          RENTCAM · Phase 4
                        </p>
                        <p className="text-xs font-semibold">{t.owner.listYourProperty}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateProtected('profile')}
                        className="rounded-lg bg-[#F28C28] px-2.5 py-1.5 text-[11px] font-bold text-[#141A17]"
                      >
                        Wizard & Stays
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {HOME_MARKETPLACE_CARDS.map((card) => {
                        const media = CATEGORY_CARD_IMAGES[card.id];
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => {
                              setPreviewCard(card.id);
                              setScreen('explore');
                            }}
                            className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#14532D] text-left"
                          >
                            <img
                              src={resolveHomeCardUrl(card.id, media.src)}
                              alt={language === 'fr' ? media.altFr : media.altEn}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                            <div className="absolute inset-x-2.5 bottom-2.5">
                              <p className="text-xs font-bold text-white">
                                {language === 'fr' ? card.titleFr : card.titleEn}
                              </p>
                              <p className="line-clamp-1 text-[10px] text-white/80">
                                {language === 'fr' ? card.subtitleFr : card.subtitleEn}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#4B5750]">
                        {t.marketplace.popularLocationsTitle}
                      </p>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {POPULAR_CAMEROON_LOCATIONS.map((loc) => {
                          const dest = DESTINATION_IMAGES[loc.citySlug];
                          return (
                            <button
                              key={loc.citySlug}
                              type="button"
                              onClick={() => {
                                setPreviewSearch(loc.cityNameEn);
                                setScreen('explore');
                              }}
                              className="group relative h-20 w-32 shrink-0 overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#14532D] text-left"
                            >
                              {dest && (
                                <img
                                  src={resolveDestinationUrl(loc.citySlug, dest.src)}
                                  alt={language === 'fr' ? dest.altFr : dest.altEn}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                              <div className="absolute inset-x-2 bottom-2">
                                <p className="text-xs font-bold text-white">
                                  {language === 'fr' ? loc.cityNameFr : loc.cityNameEn}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#4B5750]">
                        {t.marketplace.featuredTitle}
                      </p>
                      {previewProperties.length === 0 ? (
                        <div className="rounded-xl border border-[#E2E4DF] bg-white p-3.5 text-[11px] text-[#4B5750]">
                          {t.marketplace.noListingsBody}
                        </div>
                      ) : (
                        previewProperties.slice(0, 2).map((prop) => {
                          const cover =
                            prop.images.find((i) => i.isCover)?.publicUrl ??
                            prop.images[0]?.publicUrl ??
                            null;
                          return (
                            <div
                              key={prop.id}
                              className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-white text-xs"
                            >
                              <div className="aspect-[16/10] w-full overflow-hidden">
                                <PropertyPhoto
                                  src={cover}
                                  alt={prop.title}
                                  categorySlug={prop.categorySlug}
                                  propertyType={prop.propertyType}
                                  language={language}
                                  compact
                                />
                              </div>
                              <div className="p-3">
                                <p className="font-mono font-bold text-[#14532D]">
                                  {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                                </p>
                                <p className="mt-0.5 font-semibold text-[#141A17]">{prop.title}</p>
                                <p className="text-[11px] text-[#4B5750]">
                                  {prop.neighbourhood ? `${prop.neighbourhood}, ` : ''}
                                  {prop.cityName}
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {screen === 'explore' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-xl font-bold text-[#141A17]">{t.nav.explore}</h3>
                      {previewCard && (
                        <button
                          type="button"
                          onClick={() => setPreviewCard(undefined)}
                          className="text-[11px] font-semibold text-[#14532D]"
                        >
                          {t.marketplace.resetFilters}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      placeholder={t.marketplace.searchPlaceholder}
                      className="min-h-[40px] w-full rounded-xl border border-[#E2E4DF] bg-white px-3 text-xs"
                    />
                    {previewLoading ? (
                      <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 text-xs text-[#4B5750]">
                        Searching approved Cameroon listings...
                      </div>
                    ) : previewProperties.length === 0 ? (
                      <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 text-xs text-[#4B5750]">
                        <p className="font-semibold text-[#141A17]">{t.marketplace.noListingsTitle}</p>
                        <p className="mt-1">{t.marketplace.noListingsBody}</p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {previewProperties.map((prop) => {
                          const cover =
                            prop.images.find((i) => i.isCover)?.publicUrl ??
                            prop.images[0]?.publicUrl ??
                            null;
                          return (
                            <div
                              key={prop.id}
                              className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-white text-xs"
                            >
                              <div className="aspect-[16/10] w-full overflow-hidden">
                                <PropertyPhoto
                                  src={cover}
                                  alt={prop.title}
                                  categorySlug={prop.categorySlug}
                                  propertyType={prop.propertyType}
                                  language={language}
                                  compact
                                />
                              </div>
                              <div className="p-3">
                                <p className="font-mono font-bold text-[#14532D]">
                                  {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                                </p>
                                <p className="mt-0.5 font-semibold text-[#141A17]">{prop.title}</p>
                                <p className="text-[11px] text-[#4B5750]">
                                  {prop.cityName} · {prop.categorySlug}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {screen === 'saved' && (
                  <div className="space-y-3">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">{t.nav.saved}</h3>
                    <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 text-xs text-[#4B5750]">
                      <p className="font-semibold text-[#141A17]">{t.marketplace.savedEmptyTitle}</p>
                      <p className="mt-1">{t.marketplace.savedEmptyBody}</p>
                    </div>
                  </div>
                )}

                {screen === 'messages' && (
                  <div className="space-y-3">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">{t.nav.messages}</h3>
                    <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 text-xs text-[#4B5750]">
                      <p className="font-semibold text-[#141A17]">Property Enquiries</p>
                      <p className="mt-1">
                        Enquiries sent from property detail pages appear here for signed-in seekers and advertisers.
                      </p>
                    </div>
                  </div>
                )}

                {screen === 'profile' && (
                  <div className="space-y-4">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">{t.nav.profile}</h3>
                    <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 text-xs">
                      <p className="text-sm font-semibold text-[#141A17]">
                        {profile?.fullName || 'RENTCAM Member'}
                      </p>
                      <p className="mt-0.5 font-mono text-[#4B5750]">{session?.user.email}</p>
                      <p className="mt-2 flex items-center gap-1.5 text-[#14532D]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Roles: {roles.join(', ') || 'regular_user'}</span>
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onLanguageChange('en')}
                        className={`flex-1 rounded-lg border py-2 text-xs font-semibold ${
                          language === 'en'
                            ? 'border-[#14532D] bg-[#14532D] text-white'
                            : 'border-[#E2E4DF] bg-white text-[#141A17]'
                        }`}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() => onLanguageChange('fr')}
                        className={`flex-1 rounded-lg border py-2 text-xs font-semibold ${
                          language === 'fr'
                            ? 'border-[#14532D] bg-[#14532D] text-white'
                            : 'border-[#E2E4DF] bg-white text-[#141A17]'
                        }`}
                      >
                        Francais
                      </button>
                    </div>

                    <div className="rounded-xl border border-[#E2E4DF] bg-white p-3.5 text-xs">
                      <p className="font-semibold text-[#141A17]">{t.owner.dashboardTitle}</p>
                      <p className="mt-0.5 text-[11px] text-[#4B5750]">
                        {t.owner.dashboardSubtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setScreen('account-type')}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-white text-xs font-semibold text-[#141A17]"
                    >
                      Upgrade Account Category
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await getWebSupabaseClient()?.auth.signOut();
                        await onSessionRefresh();
                        setScreen('onboarding');
                      }}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] text-xs font-semibold text-[#B91C1C]"
                    >
                      {t.auth.logout}
                    </button>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* 5-Tab Bottom Navigation */}
          {isTabScreen && (
            <nav
              aria-label="Mobile bottom navigation"
              className="grid h-16 shrink-0 grid-cols-5 border-t border-[#E2E4DF] bg-white"
            >
              {(
                [
                  { id: 'home', label: t.nav.home, icon: Home },
                  { id: 'explore', label: t.nav.explore, icon: Compass },
                  { id: 'saved', label: t.nav.saved, icon: Bookmark },
                  { id: 'messages', label: t.nav.messages, icon: MessageSquare },
                  { id: 'profile', label: t.nav.profile, icon: User },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = screen === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigateProtected(tab.id)}
                    className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                      active ? 'text-[#14532D]' : 'text-[#78837C]'
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
