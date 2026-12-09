import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { CheckCircle2, Lock, LogOut, ShieldCheck, UserCheck, X } from 'lucide-react';
import { isWebSupabaseConfigured, webSupabase } from '../lib/supabase';
import { CAMEROON_CITIES, CAMEROON_REGIONS } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import {
  ACCOUNT_CATEGORY_METADATA,
  SELF_SERVICE_CATEGORIES,
  isPrivilegedRole,
} from '../../shared/security/rbac';
import type {
  AccountCategory,
  AppRole,
  SupportedLanguage,
  UserProfile,
} from '../../shared/types/domain';
import {
  detectCameroonMobileMoneyNetwork,
  loginSchema,
  profileSetupSchema,
  registerSchema,
  validateCountryPhoneNumber,
} from '../../shared/validation/cameroon';

type AuthView = 'login' | 'register' | 'verify' | 'forgot';

export function PublicAccountModal({
  open,
  language,
  session,
  profile,
  roles,
  onClose,
  onSessionRefresh,
  initialSection = 'profile',
}: {
  open: boolean;
  language: SupportedLanguage;
  session: Session | null;
  profile: UserProfile | null;
  roles: AppRole[];
  onClose: () => void;
  onSessionRefresh: () => Promise<void>;
  initialSection?: 'profile' | 'settings';
}) {
  const t = getTranslations(language);
  const [accountSection, setAccountSection] = useState<'profile' | 'settings'>(initialSection);

  const [authView, setAuthView] = useState<AuthView>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Authenticated profile editor state
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRegion, setEditRegion] = useState('CE');
  const [editCity, setEditCity] = useState('yaounde');
  const [editLang, setEditLang] = useState<SupportedLanguage>(language);
  const [selectedCategory, setSelectedCategory] = useState<AccountCategory>('regular_user');
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setAccountSection(initialSection);
  }, [initialSection, open]);

  useEffect(() => {
    if (!profile) return;
    setEditName(profile.fullName || '');
    setEditPhone(profile.phoneNumber || '');
    setEditLang(profile.preferredLanguage || language);
    if (SELF_SERVICE_CATEGORIES.includes(profile.primaryAccountCategory)) {
      setSelectedCategory(profile.primaryAccountCategory);
    }
  }, [profile, language]);

  if (!open) return null;

  const regionCities = CAMEROON_CITIES.filter((c) => c.regionCode === editRegion);
  const detectedMomo = editPhone ? detectCameroonMobileMoneyNetwork(validateCountryPhoneNumber(editPhone, 'CM').normalized) : null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthFeedback(null);

    if (!webSupabase) {
      setAuthError('Supabase authentication client is not configured.');
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setAuthError(parsed.error.issues[0]?.message ?? 'Invalid login credentials.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await webSupabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      await onSessionRefresh();
      setPassword('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthFeedback(null);

    if (!webSupabase) {
      setAuthError('Supabase authentication client is not configured.');
      return;
    }

    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      preferredLanguage: language,
    });
    if (!parsed.success) {
      setAuthError(parsed.error.issues[0]?.message ?? 'Please check your registration details.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await webSupabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            full_name: parsed.data.fullName,
            preferred_language: parsed.data.preferredLanguage,
            // Server trigger ignores any elevated role claims and defaults every signup to regular_user
          },
        },
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      if (data.session) {
        await onSessionRefresh();
        onClose();
      } else {
        setAuthView('verify');
        setAuthFeedback(t.auth.verifySubtitle);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthFeedback(null);
    if (!webSupabase) {
      setAuthError('Supabase authentication client is not configured.');
      return;
    }
    if (!email.trim()) {
      setAuthError('Please enter your email address.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await webSupabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      setAuthFeedback(t.auth.forgotSubtitle);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webSupabase || !session?.user?.id) return;
    setProfileError(null);
    setProfileFeedback(null);

    const parsed = profileSetupSchema.safeParse({
      fullName: editName,
      phoneNumber: editPhone,
      countryCode: 'CM',
      regionCode: editRegion,
      citySlug: editCity,
      preferredLanguage: editLang,
    });
    if (!parsed.success) {
      setProfileError(parsed.error.issues[0]?.message ?? 'Invalid profile values.');
      return;
    }

    const phoneValidation = validateCountryPhoneNumber(parsed.data.phoneNumber, 'CM');
    if (!phoneValidation.valid) {
      setProfileError('Enter a valid Cameroon (+237) or E.164 phone number.');
      return;
    }

    setSavingProfile(true);
    try {
      const [{ data: regionRow }, { data: cityRow }] = await Promise.all([
        webSupabase.from('regions').select('id').eq('code', parsed.data.regionCode).maybeSingle(),
        webSupabase.from('cities').select('id').eq('slug', parsed.data.citySlug).maybeSingle(),
      ]);

      const { error } = await webSupabase
        .from('profiles')
        .update({
          full_name: parsed.data.fullName,
          phone_number: phoneValidation.normalized,
          region_id: regionRow?.id ?? null,
          city_id: cityRow?.id ?? null,
          preferred_language: parsed.data.preferredLanguage,
          onboarding_completed: true,
        })
        .eq('id', session.user.id);

      if (error) {
        setProfileError(error.message);
        return;
      }

      setProfileFeedback(language === 'fr' ? 'Profil mis a jour.' : 'Profile saved cleanly.');
      await onSessionRefresh();
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAdoptCategory = async (category: AccountCategory) => {
    if (!webSupabase || !session?.user?.id) return;
    if (!SELF_SERVICE_CATEGORIES.includes(category)) return;
    setProfileError(null);
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      const { error } = await webSupabase.rpc('adopt_account_category', {
        target_category: category,
      });
      if (error) {
        setProfileError(error.message);
        return;
      }
      setSelectedCategory(category);
      setProfileFeedback(
        language === 'fr'
          ? `Categorie mise a jour : ${ACCOUNT_CATEGORY_METADATA[category].titleFr}`
          : `Account role activated: ${ACCOUNT_CATEGORY_METADATA[category].titleEn}`,
      );
      await onSessionRefresh();
    } finally {
      setSavingProfile(false);
    }
  };

  const publicRoles = roles.filter((r) => !isPrivilegedRole(r));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={session ? t.profileSetup.profileTitle : t.auth.loginTitle}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E2DFD7] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#EFECE6] pb-4">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0F3D2E]">
              RENTCAM · {language === 'fr' ? 'Espace Membre' : 'Member Account'}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-[#141A17]">
              {session
                ? t.profileSetup.profileTitle
                : authView === 'register'
                  ? t.auth.registerTitle
                  : authView === 'verify'
                    ? t.auth.verifyTitle
                    : authView === 'forgot'
                      ? t.auth.forgotTitle
                      : t.auth.loginTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg border border-[#E2DFD7] p-1.5 text-[#4F5B54] hover:bg-[#F7F6F2] hover:text-[#141A17]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isWebSupabaseConfigured && (
          <div className="mt-4 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 text-xs text-[#4F5B54]">
            Configure <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to enable account sign-in.
          </div>
        )}

        {!session ? (
          <div className="mt-4 space-y-4">
            <div className="flex gap-1 rounded-lg bg-[#EFECE6] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthView('login');
                  setAuthError(null);
                  setAuthFeedback(null);
                }}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  authView === 'login' ? 'bg-white text-[#141A17] shadow-xs' : 'text-[#4F5B54]'
                }`}
              >
                {t.auth.signInCta}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthView('register');
                  setAuthError(null);
                  setAuthFeedback(null);
                }}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  authView === 'register' ? 'bg-white text-[#141A17] shadow-xs' : 'text-[#4F5B54]'
                }`}
              >
                {t.auth.registerCta}
              </button>
            </div>

            {authView === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.cm"
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.auth.passwordLabel}
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  />
                </label>

                {authError && <p className="text-xs font-medium text-[#B91C1C]">{authError}</p>}
                {authFeedback && <p className="text-xs font-medium text-[#0F3D2E]">{authFeedback}</p>}

                <button
                  type="submit"
                  disabled={submitting || !isWebSupabaseConfigured}
                  className="w-full rounded-lg bg-[#0F3D2E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#195843] disabled:opacity-50"
                >
                  {submitting ? '...' : t.auth.signInCta}
                </button>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthView('forgot');
                      setAuthError(null);
                      setAuthFeedback(null);
                    }}
                    className="font-medium text-[#0F3D2E] hover:underline"
                  >
                    {t.auth.forgotLink}
                  </button>
                  <span className="inline-flex items-center gap-1 text-[#78837C]">
                    <Lock className="h-3 w-3" />
                    Supabase Auth
                  </span>
                </div>
              </form>
            )}

            {authView === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.auth.fullNameLabel}
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jean Mbarga"
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jean@example.cm"
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#4F5B54]">
                    {t.auth.passwordLabel}
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4F5B54]">
                    {t.auth.confirmPasswordLabel}
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                    />
                  </label>
                </div>

                {authError && <p className="text-xs font-medium text-[#B91C1C]">{authError}</p>}

                <button
                  type="submit"
                  disabled={submitting || !isWebSupabaseConfigured}
                  className="w-full rounded-lg bg-[#0F3D2E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#195843] disabled:opacity-50"
                >
                  {submitting ? '...' : t.auth.registerCta}
                </button>
              </form>
            )}

            {authView === 'verify' && (
              <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs text-[#4F5B54]">
                <div className="flex items-center gap-2 font-semibold text-[#0F3D2E]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{t.auth.verifyTitle}</span>
                </div>
                <p>{authFeedback || t.auth.verifySubtitle}</p>
                <button
                  type="button"
                  onClick={() => setAuthView('login')}
                  className="rounded-lg bg-[#0F3D2E] px-3.5 py-2 font-semibold text-white"
                >
                  {t.auth.signInCta}
                </button>
              </div>
            )}

            {authView === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-3.5">
                <p className="text-xs text-[#4F5B54]">{t.auth.forgotSubtitle}</p>
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  />
                </label>
                {authError && <p className="text-xs font-medium text-[#B91C1C]">{authError}</p>}
                {authFeedback && <p className="text-xs font-medium text-[#0F3D2E]">{authFeedback}</p>}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
                  >
                    {t.auth.sendResetCta}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthView('login')}
                    className="rounded-lg border border-[#E2DFD7] px-4 py-2 text-xs font-semibold text-[#4F5B54]"
                  >
                    {t.auth.signInCta}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-3.5">
              <div>
                <p className="font-mono text-xs font-semibold text-[#141A17]">{session.user.email}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4F5B54]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#0F3D2E]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {profile?.verificationStatus ?? 'unverified'}
                  </span>
                  {publicRoles.map((role) => (
                    <span key={role} className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-[#141A17] border border-[#E2DFD7]">
                      {role}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await webSupabase?.auth.signOut();
                  await onSessionRefresh();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17] hover:bg-[#EFECE6]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.auth.logout}</span>
              </button>
            </div>

            <div className="flex gap-2 border-b border-[#EFECE6] pb-3">
              <button
                type="button"
                onClick={() => setAccountSection('profile')}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  accountSection === 'profile'
                    ? 'bg-[#0F3D2E] text-white'
                    : 'bg-[#F7F6F2] text-[#4F5B54]'
                }`}
              >
                {t.nav.items.myProfile}
              </button>
              <button
                type="button"
                onClick={() => setAccountSection('settings')}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  accountSection === 'settings'
                    ? 'bg-[#0F3D2E] text-white'
                    : 'bg-[#F7F6F2] text-[#4F5B54]'
                }`}
              >
                {t.nav.items.settings}
              </button>
            </div>

            {accountSection === 'settings' && (
              <div>
                <p className="text-xs font-semibold text-[#141A17]">{t.profileSetup.accountTypeTitle}</p>
                <p className="mt-0.5 text-[11px] text-[#4F5B54]">{t.profileSetup.accountTypeSubtitle}</p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SELF_SERVICE_CATEGORIES.map((cat) => {
                  const meta = ACCOUNT_CATEGORY_METADATA[cat];
                  const active = selectedCategory === cat || roles.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      disabled={savingProfile}
                      onClick={() => handleAdoptCategory(cat)}
                      className={`rounded-lg border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-[#0F3D2E] bg-[#EEF5F1]'
                          : 'border-[#E2DFD7] bg-white hover:border-[#0F3D2E]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#141A17]">
                          {language === 'fr' ? meta.titleFr : meta.titleEn}
                        </span>
                        {active && <UserCheck className="h-3.5 w-3.5 text-[#0F3D2E]" />}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-[#4F5B54]">
                        {language === 'fr' ? meta.descriptionFr : meta.descriptionEn}
                      </p>
                    </button>
                  );
                })}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-3 border-t border-[#EFECE6] pt-4">
              <label className="block text-xs font-medium text-[#4F5B54]">
                {t.auth.fullNameLabel}
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-[#4F5B54]">
                {t.profileSetup.phoneLabel}
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+237 677 00 00 00"
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                />
                {detectedMomo && (
                  <span className="mt-1 block font-mono text-[11px] text-[#0F3D2E]">
                    Mobile Money Network Ready: {detectedMomo === 'mtn_momo' ? 'MTN MoMo' : 'Orange Money'}
                  </span>
                )}
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.profileSetup.regionLabel}
                  <select
                    value={editRegion}
                    onChange={(e) => {
                      const nextReg = e.target.value;
                      setEditRegion(nextReg);
                      const firstCity = CAMEROON_CITIES.find((c) => c.regionCode === nextReg);
                      if (firstCity) setEditCity(firstCity.slug);
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  >
                    {CAMEROON_REGIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {language === 'fr' ? r.nameFr : r.nameEn}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-[#4F5B54]">
                  {t.profileSetup.cityLabel}
                  <select
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                  >
                    {(regionCities.length > 0 ? regionCities : CAMEROON_CITIES).map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {language === 'fr' ? c.nameFr : c.nameEn}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-medium text-[#4F5B54]">
                {t.profileSetup.languageLabel}
                <select
                  value={editLang}
                  onChange={(e) => setEditLang(e.target.value as SupportedLanguage)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-sm text-[#141A17] focus:border-[#0F3D2E] focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="fr">Francais</option>
                </select>
              </label>

              {profileError && <p className="text-xs font-medium text-[#B91C1C]">{profileError}</p>}
              {profileFeedback && <p className="text-xs font-medium text-[#0F3D2E]">{profileFeedback}</p>}

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full rounded-lg bg-[#0F3D2E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#195843] disabled:opacity-50"
              >
                {savingProfile ? '...' : t.profileSetup.saveProfile}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
