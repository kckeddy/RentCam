import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'motion/react';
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
import { isWebSupabaseConfigured, webSupabase } from '../lib/supabase';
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
  loginSchema,
  profileSetupSchema,
  registerSchema,
  validateCountryPhoneNumber,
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

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }
    if (!webSupabase) {
      setErrorMsg('Supabase client keys (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
      return;
    }
    setBusy(true);
    const { error } = await webSupabase.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    await onSessionRefresh();
    setScreen('home');
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      preferredLanguage: language,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Please verify your registration fields');
      return;
    }
    if (!webSupabase) {
      setErrorMsg('Supabase client keys (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.');
      return;
    }
    setBusy(true);
    const { data, error } = await webSupabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo: window.location.origin,
        data: { full_name: parsed.data.fullName, preferred_language: language },
      },
    });
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    if (!data.session) {
      setScreen('verify-email');
    } else {
      await onSessionRefresh();
      setScreen('account-type');
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    if (!webSupabase) {
      setErrorMsg('Supabase client keys are not configured.');
      return;
    }
    setBusy(true);
    const { error } = await webSupabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin,
    });
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setFeedback('Password recovery email sent if the account exists.');
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!webSupabase || !session) {
      setErrorMsg('An active recovery session from your email link is required.');
      return;
    }
    setBusy(true);
    const { error } = await webSupabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setFeedback('Password updated.');
    setScreen('home');
  };

  const handleAdoptCategory = async (category: AccountCategory) => {
    setErrorMsg(null);
    setFeedback(null);
    setSelectedCategory(category);
    if (!webSupabase || !session) return;
    setBusy(true);
    const { error } = await webSupabase.rpc('adopt_account_category', {
      target_category: category,
    });
    setBusy(false);
    if (error) {
      setErrorMsg(formatClientDbError(error.message));
      return;
    }
    await onSessionRefresh();
    setFeedback(`Category updated to ${category.replace(/_/g, ' ')}.`);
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
    if (!webSupabase || !session) {
      setErrorMsg('Sign in required to save profile.');
      return;
    }
    setBusy(true);
    const [{ data: regRow }, { data: cityRow }] = await Promise.all([
      webSupabase.from('regions').select('id').eq('code', parsed.data.regionCode).maybeSingle(),
      webSupabase.from('cities').select('id').eq('slug', parsed.data.citySlug).maybeSingle(),
    ]);

    const updatePayload = {
      full_name: parsed.data.fullName,
      phone_number: parsed.data.phoneNumber,
      region_id: regRow?.id ?? null,
      city_id: cityRow?.id ?? null,
      preferred_language: parsed.data.preferredLanguage,
      onboarding_completed: true,
    };

    let { data: updatedRows, error } = await webSupabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', session.user.id)
      .select('id');

    if (!error && (!updatedRows || updatedRows.length === 0)) {
      await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const retry = await webSupabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', session.user.id)
        .select('id');
      updatedRows = retry.data;
      error = retry.error;
    }

    setBusy(false);
    if (error) {
      setErrorMsg(formatClientDbError(error.message));
      return;
    }
    await onSessionRefresh();
    setScreen('home');
  };

  const isTabScreen = ['home', 'explore', 'saved', 'messages', 'profile'].includes(screen);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Screen Navigator & Architecture Notes */}
      <div className="space-y-6 lg:col-span-5">
        <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            Expo Mobile Screens & Navigation
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4F5B54]">
            Preview the 10 Phase 1 mobile screens implemented in <code className="font-mono text-xs">/mobile/app/</code>. Protected screens enforce real Supabase authentication.
          </p>

          {!isWebSupabaseConfigured && (
            <div className="mt-4 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 text-xs text-[#4F5B54]">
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
                      ? 'bg-[#0F3D2E] text-white'
                      : 'bg-[#F7F6F2] text-[#4F5B54] hover:bg-[#EFECE6] hover:text-[#141A17]'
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
        <div className="flex h-[740px] w-full max-w-[400px] flex-col overflow-hidden rounded-3xl border border-[#D4CFC3] bg-[#F7F6F2] shadow-sm">
          {/* Mobile Top Header */}
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-[#E2DFD7] bg-white px-5">
            <span className="font-display text-sm font-bold tracking-wide text-[#0F3D2E]">
              {t.brand.name}
            </span>
            <span className="font-mono text-[11px] text-[#4F5B54]">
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
                  <div className="flex h-full flex-col items-center justify-center rounded-2xl bg-[#0F3D2E] p-6 text-center text-white">
                    <img
                      src={resolveAssetUrl('brand_emblem', BRAND_EMBLEM)}
                      alt="RENTCAM emblem"
                      referrerPolicy="no-referrer"
                      className="h-20 w-20 rounded-2xl border border-[#B68D40]/40 object-cover"
                    />
                    <h3 className="mt-5 font-display text-3xl font-bold tracking-wider">RENTCAM</h3>
                    <p className="mt-1 text-sm text-[#DCE7E2]">{t.brand.tagline}</p>
                    <p className="mt-3 font-mono text-xs text-[#B68D40]">{t.brand.marketLabel}</p>
                    <button
                      type="button"
                      onClick={() => setScreen('onboarding')}
                      className="mt-8 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-[#0F3D2E]"
                    >
                      Enter Onboarding
                    </button>
                  </div>
                )}

                {screen === 'onboarding' && (
                  <div className="flex h-full flex-col justify-between">
                    <div>
                      <div className="overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white">
                        <div className="relative h-52 w-full bg-[#0F3D2E]">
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
                          <p className="mt-2 text-sm leading-relaxed text-[#4F5B54]">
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
                              idx === slideIdx ? 'w-8 bg-[#0F3D2E]' : 'w-4 bg-[#D4CFC3]'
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
                          className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                        >
                          {t.onboarding.next}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setScreen('register')}
                          className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                        >
                          {t.onboarding.getStarted}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setScreen('login')}
                        className="min-h-[46px] w-full rounded-xl border border-[#E2DFD7] bg-white text-sm font-semibold text-[#141A17]"
                      >
                        {t.onboarding.alreadyHaveAccount}
                      </button>
                    </div>
                  </div>
                )}

                {screen === 'login' && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#141A17]">
                        {t.auth.loginTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[#4F5B54]">{t.auth.loginSubtitle}</p>
                    </div>

                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#141A17]"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.passwordLabel}
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#141A17]"
                      />
                    </label>

                    {errorMsg && <p className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}

                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {busy ? '...' : t.auth.signInCta}
                    </button>

                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => setScreen('forgot-password')}
                        className="font-medium text-[#0F3D2E]"
                      >
                        {t.auth.forgotLink}
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreen('register')}
                        className="font-medium text-[#4F5B54]"
                      >
                        {t.auth.registerCta}
                      </button>
                    </div>
                    <p className="border-t border-[#E2DFD7] pt-3 text-[11px] text-[#78837C]">
                      {t.auth.phoneAuthNote}
                    </p>
                  </form>
                )}

                {screen === 'register' && (
                  <form onSubmit={handleRegister} className="space-y-3.5">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#141A17]">
                        {t.auth.registerTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[#4F5B54]">{t.auth.registerSubtitle}</p>
                    </div>

                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.fullNameLabel}
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.passwordLabel}
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.confirmPasswordLabel}
                      <input
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                      />
                    </label>

                    {errorMsg && <p className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}

                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                    >
                      {t.auth.registerCta}
                    </button>
                  </form>
                )}

                {screen === 'verify-email' && (
                  <div className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.verifyTitle}
                    </h3>
                    <p className="text-sm text-[#4F5B54]">{t.auth.verifySubtitle}</p>
                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 font-mono text-xs text-[#0F3D2E]">
                      {email || 'user@domain.cm'}
                    </div>
                    <button
                      type="button"
                      onClick={() => setScreen('login')}
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                    >
                      {t.auth.signInCta}
                    </button>
                  </div>
                )}

                {screen === 'forgot-password' && (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.forgotTitle}
                    </h3>
                    <p className="text-xs text-[#4F5B54]">{t.auth.forgotSubtitle}</p>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      {t.auth.emailLabel}
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 min-h-[46px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                      />
                    </label>
                    {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}
                    {feedback && <p className="text-xs text-[#15803D]">{feedback}</p>}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                    >
                      {t.auth.sendResetCta}
                    </button>
                  </form>
                )}

                {screen === 'reset-password' && (
                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <h3 className="font-display text-2xl font-bold text-[#141A17]">
                      {t.auth.resetTitle}
                    </h3>
                    <p className="text-xs text-[#4F5B54]">{t.auth.resetSubtitle}</p>
                    <input
                      type="password"
                      required
                      placeholder="New password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                    />
                    {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}
                    {feedback && <p className="text-xs text-[#15803D]">{feedback}</p>}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                    >
                      {t.auth.updatePasswordCta}
                    </button>
                  </form>
                )}

                {screen === 'account-type' && (
                  <div className="space-y-3">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">
                      {t.profileSetup.accountTypeTitle}
                    </h3>
                    <p className="text-xs text-[#4F5B54]">{t.profileSetup.accountTypeSubtitle}</p>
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
                                ? 'border-[#0F3D2E] bg-[#0F3D2E]/5'
                                : 'border-[#E2DFD7] bg-white'
                            }`}
                          >
                            <p className="text-sm font-semibold text-[#141A17]">
                              {language === 'fr' ? meta.titleFr : meta.titleEn}
                            </p>
                            <p className="mt-0.5 text-xs text-[#4F5B54]">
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
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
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
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm"
                    />
                    <input
                      type="text"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+237 677 12 34 56"
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 font-mono text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={regionCode}
                        onChange={(e) => {
                          setRegionCode(e.target.value);
                          const first = CAMEROON_CITIES.find((c) => c.regionCode === e.target.value);
                          if (first) setCitySlug(first.slug);
                        }}
                        className="min-h-[44px] rounded-xl border border-[#E2DFD7] bg-white px-3 text-xs"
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
                        className="min-h-[44px] rounded-xl border border-[#E2DFD7] bg-white px-3 text-xs"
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
                      className="min-h-[46px] w-full rounded-xl bg-[#0F3D2E] text-sm font-semibold text-white"
                    >
                      {t.profileSetup.saveProfile}
                    </button>
                  </form>
                )}

                {screen === 'home' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="flex items-center gap-1 text-[11px] text-[#4F5B54]">
                          <MapPin className="h-3 w-3 text-[#0F3D2E]" />
                          <span>{profile?.citySlug ?? 'Yaounde'} · XAF</span>
                        </p>
                        <h3 className="font-display text-xl font-bold text-[#141A17]">
                          {profile?.fullName
                            ? `${t.home.welcomePrefix} ${profile.fullName}`
                            : t.brand.tagline}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-white px-3 py-2">
                      <Search className="h-4 w-4 text-[#4F5B54]" />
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

                    <div className="flex items-center justify-between rounded-xl border border-[#0F3D2E]/20 bg-[#0F3D2E] px-3.5 py-2.5 text-white">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#E5D3A8]">
                          RENTCAM · Phase 4
                        </p>
                        <p className="text-xs font-semibold">{t.owner.listYourProperty}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateProtected('profile')}
                        className="rounded-lg bg-[#B68D40] px-2.5 py-1.5 text-[11px] font-bold text-[#141A17]"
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
                            className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#0F3D2E] text-left"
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
                      <p className="text-xs font-semibold text-[#4F5B54]">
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
                              className="group relative h-20 w-32 shrink-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#0F3D2E] text-left"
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
                      <p className="text-xs font-semibold text-[#4F5B54]">
                        {t.marketplace.featuredTitle}
                      </p>
                      {previewProperties.length === 0 ? (
                        <div className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 text-[11px] text-[#4F5B54]">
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
                              className="overflow-hidden rounded-xl border border-[#E2DFD7] bg-white text-xs"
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
                                <p className="font-mono font-bold text-[#0F3D2E]">
                                  {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                                </p>
                                <p className="mt-0.5 font-semibold text-[#141A17]">{prop.title}</p>
                                <p className="text-[11px] text-[#4F5B54]">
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
                          className="text-[11px] font-semibold text-[#0F3D2E]"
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
                      className="min-h-[40px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-xs"
                    />
                    {previewLoading ? (
                      <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 text-xs text-[#4F5B54]">
                        Searching approved Cameroon listings...
                      </div>
                    ) : previewProperties.length === 0 ? (
                      <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 text-xs text-[#4F5B54]">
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
                              className="overflow-hidden rounded-xl border border-[#E2DFD7] bg-white text-xs"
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
                                <p className="font-mono font-bold text-[#0F3D2E]">
                                  {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                                </p>
                                <p className="mt-0.5 font-semibold text-[#141A17]">{prop.title}</p>
                                <p className="text-[11px] text-[#4F5B54]">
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
                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-5 text-xs text-[#4F5B54]">
                      <p className="font-semibold text-[#141A17]">{t.marketplace.savedEmptyTitle}</p>
                      <p className="mt-1">{t.marketplace.savedEmptyBody}</p>
                    </div>
                  </div>
                )}

                {screen === 'messages' && (
                  <div className="space-y-3">
                    <h3 className="font-display text-xl font-bold text-[#141A17]">{t.nav.messages}</h3>
                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-5 text-xs text-[#4F5B54]">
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
                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 text-xs">
                      <p className="text-sm font-semibold text-[#141A17]">
                        {profile?.fullName || 'RENTCAM Member'}
                      </p>
                      <p className="mt-0.5 font-mono text-[#4F5B54]">{session?.user.email}</p>
                      <p className="mt-2 flex items-center gap-1.5 text-[#0F3D2E]">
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
                            ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                            : 'border-[#E2DFD7] bg-white text-[#141A17]'
                        }`}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() => onLanguageChange('fr')}
                        className={`flex-1 rounded-lg border py-2 text-xs font-semibold ${
                          language === 'fr'
                            ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                            : 'border-[#E2DFD7] bg-white text-[#141A17]'
                        }`}
                      >
                        Francais
                      </button>
                    </div>

                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 text-xs">
                      <p className="font-semibold text-[#141A17]">{t.owner.dashboardTitle}</p>
                      <p className="mt-0.5 text-[11px] text-[#4F5B54]">
                        {t.owner.dashboardSubtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setScreen('account-type')}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white text-xs font-semibold text-[#141A17]"
                    >
                      Upgrade Account Category
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await webSupabase?.auth.signOut();
                        await onSessionRefresh();
                        setScreen('onboarding');
                      }}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] text-xs font-semibold text-[#B91C1C]"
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
              className="grid h-16 shrink-0 grid-cols-5 border-t border-[#E2DFD7] bg-white"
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
                      active ? 'text-[#0F3D2E]' : 'text-[#78837C]'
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
