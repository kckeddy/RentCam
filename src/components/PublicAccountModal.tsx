import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { CheckCircle2, Lock, LogOut, ShieldCheck, UserCheck, X } from 'lucide-react';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  useWebSupabaseState,
} from '../lib/supabase';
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
  PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
  classifySignupEmailError,
  detectCameroonMobileMoneyNetwork,
  isDuplicateSignupResponse,
  profileSetupSchema,
  validateCountryPhoneNumber,
  validateForgotPasswordEmail,
  validateRegisterFields,
  validateSignInFields,
} from '../../shared/validation/cameroon';
import { RentcamBrand, RovanSignature } from './brand/RentcamBrand';
import { RentcamButtonSpinner } from './brand/RentcamLoader';

export type PublicAuthView = 'login' | 'register' | 'verify' | 'forgot';
type AuthView = PublicAuthView;

export function PublicAccountModal({
  open,
  language,
  session,
  profile,
  roles,
  onClose,
  onSessionRefresh,
  initialSection = 'profile',
  initialAuthView = 'login',
  passwordRecoveryMode = false,
  onPasswordRecoveryComplete,
}: {
  open: boolean;
  language: SupportedLanguage;
  session: Session | null;
  profile: UserProfile | null;
  roles: AppRole[];
  onClose: () => void;
  onSessionRefresh: () => Promise<void>;
  initialSection?: 'profile' | 'settings';
  initialAuthView?: AuthView;
  passwordRecoveryMode?: boolean;
  onPasswordRecoveryComplete?: () => void;
}) {
  const t = getTranslations(language);
  const supabaseState = useWebSupabaseState();
  const [accountSection, setAccountSection] = useState<'profile' | 'settings'>(initialSection);

  const [authView, setAuthView] = useState<AuthView>(initialAuthView);

  // Independent Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginTouched, setLoginTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });

  // Independent Create Account state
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

  // Forgot password & recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotTouched, setForgotTouched] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');

  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [canOfferResend, setCanOfferResend] = useState(false);
  const [duplicateEmailDetected, setDuplicateEmailDetected] = useState(false);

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
    if (open && !session && initialAuthView) {
      setAuthView(initialAuthView);
      setAuthError(null);
      setAuthFeedback(null);
      setCanOfferResend(false);
      setDuplicateEmailDetected(false);
    }
  }, [open, session, initialAuthView]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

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

  const regionCities = CAMEROON_CITIES.filter((c) => c.regionCode === editRegion);
  const detectedMomo = editPhone
    ? detectCameroonMobileMoneyNetwork(validateCountryPhoneNumber(editPhone, 'CM').normalized)
    : null;

  const showLoginEmailError =
    Boolean(signInValidation.errors.email) && (loginTouched.email || loginEmail.trim().length > 0);
  const showLoginPasswordError =
    Boolean(signInValidation.errors.password) && loginTouched.password;

  const showRegFullNameError =
    Boolean(registerValidation.errors.fullName) &&
    (registerTouched.fullName || registerFullName.trim().length > 0);
  const showRegEmailError =
    Boolean(registerValidation.errors.email) &&
    (registerTouched.email || registerEmail.trim().length > 0);
  const showRegPasswordError =
    Boolean(registerValidation.errors.password) &&
    (registerTouched.password || registerPassword.length > 0);
  const showRegConfirmError =
    Boolean(registerValidation.errors.confirmPassword) &&
    (registerTouched.confirmPassword || registerConfirmPassword.length > 0);

  const switchAuthView = (nextView: AuthView) => {
    setAuthView(nextView);
    setAuthError(null);
    setAuthFeedback(null);
    setCanOfferResend(false);
    setDuplicateEmailDetected(false);
    if (nextView === 'forgot' && !forgotEmail.trim()) {
      const candidate = loginEmail.trim() || registerEmail.trim();
      if (candidate) setForgotEmail(candidate);
    }
    if (nextView === 'verify' && !pendingVerificationEmail.trim()) {
      const candidate = registerEmail.trim() || loginEmail.trim();
      if (candidate) setPendingVerificationEmail(candidate);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError(null);
    setAuthFeedback(null);
    setLoginTouched({ email: true, password: true });

    if (!signInValidation.isValid) {
      setAuthError(
        signInValidation.errors.email ??
          signInValidation.errors.password ??
          'Please check your email and password.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setAuthError(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas encore configure.'
            : 'Supabase authentication client is not configured.',
        );
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: signInValidation.normalizedEmail,
        password: loginPassword,
      });
      if (error) {
        const classified = classifySignupEmailError(error, language);
        setAuthError(classified.message);
        if (classified.canResend) {
          setCanOfferResend(true);
          setPendingVerificationEmail(signInValidation.normalizedEmail);
        }
        return;
      }
      await onSessionRefresh();
      setLoginPassword('');
      setLoginTouched({ email: false, password: false });
      onClose();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign in right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError(null);
    setAuthFeedback(null);
    setCanOfferResend(false);
    setDuplicateEmailDetected(false);
    setRegisterTouched({
      fullName: true,
      email: true,
      password: true,
      confirmPassword: true,
    });

    if (!registerValidation.isValid) {
      setAuthError(
        registerValidation.errors.fullName ??
          registerValidation.errors.email ??
          registerValidation.errors.password ??
          registerValidation.errors.confirmPassword ??
          'Please check your registration details.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setAuthError(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas encore configure.'
            : 'Supabase authentication client is not configured.',
        );
        return;
      }

      const emailRedirectTo = PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL;
      const { data, error } = await supabase.auth.signUp({
        email: registerValidation.normalizedEmail,
        password: registerPassword,
        options: {
          emailRedirectTo,
          data: {
            full_name: registerValidation.normalizedFullName,
            preferred_language: language,
            // Server trigger ignores any elevated role claims and defaults every signup to regular_user
          },
        },
      });
      if (error) {
        const classified = classifySignupEmailError(error, language);
        setAuthError(classified.message);
        if (classified.kind === 'already_registered') {
          setDuplicateEmailDetected(true);
          setLoginEmail(registerValidation.normalizedEmail);
          setForgotEmail(registerValidation.normalizedEmail);
        }
        if (classified.canResend) {
          setCanOfferResend(true);
          setPendingVerificationEmail(registerValidation.normalizedEmail);
        }
        return;
      }
      if (data.session) {
        await onSessionRefresh();
        setRegisterPassword('');
        setRegisterConfirmPassword('');
        onClose();
        return;
      }
      if (isDuplicateSignupResponse(data)) {
        const classified = classifySignupEmailError({ code: 'user_already_exists' }, language);
        setDuplicateEmailDetected(true);
        setLoginEmail(registerValidation.normalizedEmail);
        setForgotEmail(registerValidation.normalizedEmail);
        setAuthError(classified.message);
        return;
      }
      if (!data.user) {
        setAuthError(
          language === 'fr'
            ? 'Impossible de confirmer la création du compte. Veuillez réessayer.'
            : 'Unable to confirm account creation. Please try again.',
        );
        return;
      }

      setLoginEmail(registerValidation.normalizedEmail);
      setPendingVerificationEmail(registerValidation.normalizedEmail);
      setRegisterPassword('');
      setRegisterConfirmPassword('');
      setResendCooldown(60);
      setAuthView('verify');
      setAuthFeedback(t.auth.verifySubtitle);
    } catch (err) {
      const classified = classifySignupEmailError(
        err instanceof Error ? { message: err.message } : undefined,
        language,
      );
      setAuthError(classified.message);
      if (classified.canResend) {
        setCanOfferResend(true);
        setPendingVerificationEmail(registerValidation.normalizedEmail);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async (targetEmail?: string) => {
    if (resending || resendCooldown > 0) return;
    const candidate = (targetEmail ?? pendingVerificationEmail ?? registerEmail ?? loginEmail).trim();
    const validation = validateForgotPasswordEmail(candidate, language);
    setAuthError(null);
    setAuthFeedback(null);

    if (!validation.isValid) {
      setAuthError(validation.error ?? 'Please enter a valid email address.');
      return;
    }

    setResending(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setAuthError(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas encore configure.'
            : 'Supabase authentication client is not configured.',
        );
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
        setAuthError(classified.message);
        if (classified.kind === 'already_registered') {
          setDuplicateEmailDetected(true);
          setLoginEmail(validation.normalizedEmail);
        }
        return;
      }

      setPendingVerificationEmail(validation.normalizedEmail);
      setResendCooldown(60);
      setCanOfferResend(false);
      setAuthFeedback(
        language === 'fr'
          ? `Un nouvel e-mail de confirmation a été envoyé à ${validation.normalizedEmail}. Vérifiez aussi vos courriers indésirables.`
          : `A new confirmation email has been sent to ${validation.normalizedEmail}. Please also check your spam or junk folder.`,
      );
    } catch (err) {
      const classified = classifySignupEmailError(
        err instanceof Error ? { message: err.message } : undefined,
        language,
      );
      setAuthError(classified.message);
    } finally {
      setResending(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError(null);
    setAuthFeedback(null);
    setForgotTouched(true);

    if (!forgotValidation.isValid) {
      setAuthError(forgotValidation.error ?? 'Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setAuthError(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas encore configure.'
            : 'Supabase authentication client is not configured.',
        );
        return;
      }

      const { error } = await supabase.auth.resetPasswordForEmail(
        forgotValidation.normalizedEmail,
        {
          redirectTo: PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
        },
      );
      if (error) {
        setAuthError(classifySignupEmailError(error, language).message);
        return;
      }
      setAuthFeedback(t.auth.forgotSubtitle);
    } catch (err) {
      setAuthError(
        classifySignupEmailError(
          err instanceof Error ? { message: err.message } : undefined,
          language,
        ).message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateRecoveredPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError(null);
    setAuthFeedback(null);

    if (recoveryPassword.length < 8) {
      setAuthError(
        language === 'fr'
          ? 'Le mot de passe doit contenir au moins 8 caractères.'
          : 'Password must be at least 8 characters.',
      );
      return;
    }
    if (recoveryPassword !== recoveryConfirmPassword) {
      setAuthError(
        language === 'fr'
          ? 'Les mots de passe ne correspondent pas.'
          : 'Passwords do not match.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
      if (!supabase) {
        setAuthError(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas encore configure.'
            : 'Supabase authentication client is not configured.',
        );
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
      if (error) {
        setAuthError(classifySignupEmailError(error, language).message);
        return;
      }
      setRecoveryPassword('');
      setRecoveryConfirmPassword('');
      setAuthFeedback(
        language === 'fr'
          ? 'Votre mot de passe a été mis à jour avec succès.'
          : 'Your password has been updated successfully.',
      );
      await onSessionRefresh();
      onPasswordRecoveryComplete?.();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to update password. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase || !session?.user?.id) return;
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
        supabase.from('regions').select('id').eq('code', parsed.data.regionCode).maybeSingle(),
        supabase.from('cities').select('id').eq('slug', parsed.data.citySlug).maybeSingle(),
      ]);

      const { error } = await supabase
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
    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase || !session?.user?.id) return;
    if (!SELF_SERVICE_CATEGORIES.includes(category)) return;
    setProfileError(null);
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      const { error } = await supabase.rpc('adopt_account_category', {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:p-4 rentcam-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={session ? t.profileSetup.profileTitle : t.auth.loginTitle}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E2E4DF] bg-white p-4 shadow-xl sm:p-6 rentcam-modal-in">
        <div className="flex items-start justify-between gap-4 border-b border-[#EFEFEA] pb-4">
          <div className="space-y-2.5">
            <RentcamBrand
              variant="full"
              size="sm"
              subtitle={language === 'fr' ? 'Espace Membre' : 'Member Account'}
            />
            <h2 className="font-display text-xl font-bold text-[#141A17]">
              {session
                ? passwordRecoveryMode
                  ? language === 'fr'
                    ? 'Définir un nouveau mot de passe'
                    : 'Set New Password'
                  : t.profileSetup.profileTitle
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
            className="rounded-lg border border-[#E2E4DF] p-1.5 text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!supabaseState.checking && !supabaseState.configured && (
          <div className="mt-4 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3.5 text-xs text-[#4B5750]">
            Configure <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to enable account sign-in.
          </div>
        )}

        {!session ? (
          <div className="mt-4 space-y-4">
            <div className="flex gap-1 rounded-lg bg-[#EFEFEA] p-1">
              <button
                type="button"
                onClick={() => switchAuthView('login')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  authView === 'login' ? 'bg-white text-[#141A17] shadow-xs' : 'text-[#4B5750]'
                }`}
              >
                {t.auth.signInCta}
              </button>
              <button
                type="button"
                onClick={() => switchAuthView('register')}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  authView === 'register' ? 'bg-white text-[#141A17] shadow-xs' : 'text-[#4B5750]'
                }`}
              >
                {t.auth.registerCta}
              </button>
            </div>

            {authView === 'login' && (
              <form onSubmit={handleLogin} noValidate className="space-y-3.5">
                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    aria-invalid={showLoginEmailError}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      setAuthError(null);
                    }}
                    onBlur={() => setLoginTouched((prev) => ({ ...prev, email: true }))}
                    placeholder="name@example.cm"
                    className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                      showLoginEmailError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  {showLoginEmailError && (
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
                    aria-invalid={showLoginPasswordError}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      setAuthError(null);
                    }}
                    onBlur={() => setLoginTouched((prev) => ({ ...prev, password: true }))}
                    className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                      showLoginPasswordError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  {showLoginPasswordError && (
                    <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                      {signInValidation.errors.password}
                    </span>
                  )}
                </label>

                {authError && (
                  <div
                    role="alert"
                    className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
                  >
                    <p className="font-medium">{authError}</p>
                    {canOfferResend && (
                      <button
                        type="button"
                        data-testid="login-resend-verification-btn"
                        disabled={resending || resendCooldown > 0}
                        onClick={() =>
                          void handleResendVerification(
                            pendingVerificationEmail || signInValidation.normalizedEmail,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#14532D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#ECF5EF] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {resending && <RentcamButtonSpinner size="xs" />}
                        <span>
                          {resendCooldown > 0
                            ? `${t.auth.resendVerification} (${resendCooldown}s)`
                            : t.auth.resendVerification}
                        </span>
                      </button>
                    )}
                  </div>
                )}
                {authFeedback && <p className="text-xs font-medium text-[#14532D]">{authFeedback}</p>}

                <button
                  type="submit"
                  data-testid="public-sign-in-submit"
                  disabled={submitting || !signInValidation.isValid}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
                >
                  {submitting && <RentcamButtonSpinner size="sm" tone="light" />}
                  <span>{submitting ? (language === 'fr' ? 'Connexion…' : 'Signing in…') : t.auth.signInCta}</span>
                </button>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => switchAuthView('forgot')}
                    className="font-medium text-[#14532D] hover:underline"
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
              <form onSubmit={handleRegister} noValidate className="space-y-3.5">
                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.auth.fullNameLabel}
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={registerFullName}
                    aria-invalid={showRegFullNameError}
                    onChange={(e) => {
                      setRegisterFullName(e.target.value);
                      setAuthError(null);
                    }}
                    onBlur={() => setRegisterTouched((prev) => ({ ...prev, fullName: true }))}
                    placeholder="Jean Mbarga"
                    className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                      showRegFullNameError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  {showRegFullNameError && (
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
                    aria-invalid={showRegEmailError}
                    onChange={(e) => {
                      setRegisterEmail(e.target.value);
                      setAuthError(null);
                    }}
                    onBlur={() => setRegisterTouched((prev) => ({ ...prev, email: true }))}
                    placeholder="jean@example.cm"
                    className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                      showRegEmailError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  {showRegEmailError && (
                    <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                      {registerValidation.errors.email}
                    </span>
                  )}
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#4B5750]">
                    {t.auth.passwordLabel}
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={registerPassword}
                      aria-invalid={showRegPasswordError}
                      onChange={(e) => {
                        setRegisterPassword(e.target.value);
                        setAuthError(null);
                      }}
                      onBlur={() => setRegisterTouched((prev) => ({ ...prev, password: true }))}
                      className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                        showRegPasswordError
                          ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                          : 'border-[#E2E4DF] focus:border-[#14532D]'
                      }`}
                    />
                    {showRegPasswordError && (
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
                      aria-invalid={showRegConfirmError}
                      onChange={(e) => {
                        setRegisterConfirmPassword(e.target.value);
                        setAuthError(null);
                      }}
                      onBlur={() =>
                        setRegisterTouched((prev) => ({ ...prev, confirmPassword: true }))
                      }
                      className={`mt-1 w-full rounded-lg border bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:outline-none ${
                        showRegConfirmError
                          ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                          : 'border-[#E2E4DF] focus:border-[#14532D]'
                      }`}
                    />
                    {showRegConfirmError && (
                      <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                        {registerValidation.errors.confirmPassword}
                      </span>
                    )}
                  </label>
                </div>

                <div className="rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] px-3 py-2 text-[11px] text-[#4B5750]">
                  <p className="font-medium text-[#141A17]">
                    {language === 'fr' ? 'Exigences du mot de passe :' : 'Password requirements:'}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    <span
                      className={
                        registerValidation.passwordChecks.minLength
                          ? 'font-medium text-[#14532D]'
                          : 'text-[#78837C]'
                      }
                    >
                      {registerValidation.passwordChecks.minLength ? '✓ ' : '• '}
                      {language === 'fr' ? '8+ caracteres' : '8+ characters'}
                    </span>
                    <span
                      className={
                        registerValidation.passwordChecks.hasUppercase
                          ? 'font-medium text-[#14532D]'
                          : 'text-[#78837C]'
                      }
                    >
                      {registerValidation.passwordChecks.hasUppercase ? '✓ ' : '• '}
                      {language === 'fr' ? '1 majuscule' : '1 uppercase'}
                    </span>
                    <span
                      className={
                        registerValidation.passwordChecks.hasNumber
                          ? 'font-medium text-[#14532D]'
                          : 'text-[#78837C]'
                      }
                    >
                      {registerValidation.passwordChecks.hasNumber ? '✓ ' : '• '}
                      {language === 'fr' ? '1 chiffre' : '1 number'}
                    </span>
                  </div>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="space-y-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
                  >
                    <p className="font-medium">{authError}</p>
                    {duplicateEmailDetected && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => switchAuthView('login')}
                          className="rounded-md bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F4224]"
                        >
                          {t.auth.signInCta}
                        </button>
                        <button
                          type="button"
                          onClick={() => switchAuthView('forgot')}
                          className="rounded-md border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141A17] hover:bg-[#F7F7F5]"
                        >
                          {t.auth.forgotLink}
                        </button>
                      </div>
                    )}
                    {canOfferResend && (
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={resending || resendCooldown > 0}
                          onClick={() => void handleResendVerification(registerValidation.normalizedEmail)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#14532D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#ECF5EF] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {resending && <RentcamButtonSpinner size="xs" />}
                          <span>
                            {resendCooldown > 0
                              ? `${t.auth.resendVerification} (${resendCooldown}s)`
                              : t.auth.resendVerification}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {authFeedback && !authError && (
                  <p role="status" className="text-xs font-medium text-[#14532D]">
                    {authFeedback}
                  </p>
                )}

                <button
                  type="submit"
                  data-testid="public-create-account-submit"
                  disabled={submitting || !registerValidation.isValid}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
                >
                  {submitting && <RentcamButtonSpinner size="sm" tone="light" />}
                  <span>{submitting ? (language === 'fr' ? 'Création…' : 'Creating account…') : t.auth.registerCta}</span>
                </button>
              </form>
            )}

            {authView === 'verify' && (
              <div className="space-y-3 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs text-[#4B5750]">
                <div className="flex items-center gap-2 font-semibold text-[#14532D]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{t.auth.verifyTitle}</span>
                </div>
                <p>
                  {authFeedback ||
                    (language === 'fr'
                      ? 'Saisissez votre adresse e-mail pour recevoir un nouveau lien de confirmation.'
                      : 'Enter your registered email address to request a fresh confirmation link.')}
                </p>
                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    autoComplete="email"
                    value={pendingVerificationEmail}
                    onChange={(e) => {
                      setPendingVerificationEmail(e.target.value);
                      setAuthError(null);
                    }}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 font-mono text-xs text-[#141A17] focus:border-[#14532D] focus:outline-none"
                  />
                </label>
                <p className="text-[11px] text-[#78837C]">
                  {language === 'fr'
                    ? 'Si vous ne voyez pas l’e-mail, vérifiez vos courriers indésirables (spam) ou renvoyez le lien ci-dessous.'
                    : 'If you do not see the email, check your spam or junk folder, or resend the confirmation link below.'}
                </p>
                {authError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
                  >
                    {authError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="public-resend-verification-btn"
                    disabled={resending || resendCooldown > 0 || !pendingVerificationEmail.trim()}
                    onClick={() => void handleResendVerification(pendingVerificationEmail)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#14532D] bg-white px-3.5 py-2 font-semibold text-[#14532D] hover:bg-[#ECF5EF] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {resending && <RentcamButtonSpinner size="xs" />}
                    <span>
                      {resendCooldown > 0
                        ? `${t.auth.resendVerification} (${resendCooldown}s)`
                        : t.auth.resendVerification}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchAuthView('login')}
                    className="rounded-lg bg-[#14532D] px-3.5 py-2 font-semibold text-white hover:bg-[#0F4224]"
                  >
                    {t.auth.signInCta}
                  </button>
                </div>
              </div>
            )}

            {authView === 'forgot' && (
              <form onSubmit={handleForgotPassword} noValidate className="space-y-3.5">
                <p className="text-xs text-[#4B5750]">{t.auth.forgotSubtitle}</p>
                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.auth.emailLabel}
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={forgotEmail}
                    aria-invalid={
                      Boolean(forgotValidation.error) &&
                      (forgotTouched || forgotEmail.trim().length > 0)
                    }
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      setAuthError(null);
                    }}
                    onBlur={() => setForgotTouched(true)}
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                  />
                  {forgotValidation.error && (forgotTouched || forgotEmail.trim().length > 0) && (
                    <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                      {forgotValidation.error}
                    </span>
                  )}
                </label>
                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                    {authError}
                  </p>
                )}
                {authFeedback && <p className="text-xs font-medium text-[#14532D]">{authFeedback}</p>}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submitting || !forgotValidation.isValid}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
                  >
                    {submitting && <RentcamButtonSpinner size="xs" tone="light" />}
                    <span>{submitting ? (language === 'fr' ? 'Envoi…' : 'Sending…') : t.auth.sendResetCta}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchAuthView('login')}
                    className="rounded-lg border border-[#E2E4DF] px-4 py-2 text-xs font-semibold text-[#4B5750]"
                  >
                    {t.auth.signInCta}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : passwordRecoveryMode ? (
          <form onSubmit={handleUpdateRecoveredPassword} noValidate className="mt-4 space-y-3.5">
            <p className="text-xs text-[#4B5750]">
              {language === 'fr'
                ? `Définissez un nouveau mot de passe pour ${session.user.email ?? 'votre compte'}.`
                : `Enter a new password for ${session.user.email ?? 'your account'}.`}
            </p>
            <label className="block text-xs font-medium text-[#4B5750]">
              {language === 'fr' ? 'Nouveau mot de passe' : 'New password'}
              <input
                type="password"
                required
                autoComplete="new-password"
                value={recoveryPassword}
                onChange={(e) => {
                  setRecoveryPassword(e.target.value);
                  setAuthError(null);
                }}
                className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
              />
            </label>
            <label className="block text-xs font-medium text-[#4B5750]">
              {language === 'fr' ? 'Confirmer le mot de passe' : 'Confirm password'}
              <input
                type="password"
                required
                autoComplete="new-password"
                value={recoveryConfirmPassword}
                onChange={(e) => {
                  setRecoveryConfirmPassword(e.target.value);
                  setAuthError(null);
                }}
                className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
              />
            </label>
            {authError && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {authError}
              </p>
            )}
            {authFeedback && (
              <p role="status" className="text-xs font-medium text-[#14532D]">
                {authFeedback}
              </p>
            )}
            <button
              type="submit"
              data-testid="public-recovery-submit"
              disabled={submitting || recoveryPassword.length < 8 || !recoveryConfirmPassword}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
            >
              {submitting && <RentcamButtonSpinner size="sm" tone="light" />}
              <span>
                {submitting
                  ? language === 'fr'
                    ? 'Mise à jour…'
                    : 'Updating…'
                  : language === 'fr'
                    ? 'Mettre à jour le mot de passe'
                    : 'Update Password'}
              </span>
            </button>
          </form>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-3.5">
              <div>
                <p className="font-mono text-xs font-semibold text-[#141A17]">{session.user.email}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4B5750]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#14532D]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {profile?.verificationStatus ?? 'unverified'}
                  </span>
                  {publicRoles.map((role) => (
                    <span
                      key={role}
                      className="rounded border border-[#E2E4DF] bg-white px-2 py-0.5 font-mono text-[10px] text-[#141A17]"
                    >
                      {role}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const supabase = getWebSupabaseClient();
                  await supabase?.auth.signOut();
                  await onSessionRefresh();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17] hover:bg-[#EFEFEA]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.auth.logout}</span>
              </button>
            </div>

            <div className="flex gap-2 border-b border-[#EFEFEA] pb-3">
              <button
                type="button"
                onClick={() => setAccountSection('profile')}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  accountSection === 'profile'
                    ? 'bg-[#14532D] text-white'
                    : 'bg-[#F7F7F5] text-[#4B5750]'
                }`}
              >
                {t.nav.items.myProfile}
              </button>
              <button
                type="button"
                onClick={() => setAccountSection('settings')}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  accountSection === 'settings'
                    ? 'bg-[#14532D] text-white'
                    : 'bg-[#F7F7F5] text-[#4B5750]'
                }`}
              >
                {t.nav.items.settings}
              </button>
            </div>

            {accountSection === 'settings' && (
              <div>
                <p className="text-xs font-semibold text-[#141A17]">{t.profileSetup.accountTypeTitle}</p>
                <p className="mt-0.5 text-[11px] text-[#4B5750]">{t.profileSetup.accountTypeSubtitle}</p>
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
                            ? 'border-[#14532D] bg-[#ECF5EF]'
                            : 'border-[#E2E4DF] bg-white hover:border-[#14532D]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#141A17]">
                            {language === 'fr' ? meta.titleFr : meta.titleEn}
                          </span>
                          {active && <UserCheck className="h-3.5 w-3.5 text-[#14532D]" />}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-[#4B5750]">
                          {language === 'fr' ? meta.descriptionFr : meta.descriptionEn}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-3 border-t border-[#EFEFEA] pt-4">
              <label className="block text-xs font-medium text-[#4B5750]">
                {t.auth.fullNameLabel}
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                />
              </label>

              <label className="block text-xs font-medium text-[#4B5750]">
                {t.profileSetup.phoneLabel}
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+237 677 00 00 00"
                  className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                />
                {detectedMomo && (
                  <span className="mt-1 block font-mono text-[11px] text-[#14532D]">
                    Mobile Money Network Ready: {detectedMomo === 'mtn_momo' ? 'MTN MoMo' : 'Orange Money'}
                  </span>
                )}
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.profileSetup.regionLabel}
                  <select
                    value={editRegion}
                    onChange={(e) => {
                      const nextReg = e.target.value;
                      setEditRegion(nextReg);
                      const firstCity = CAMEROON_CITIES.find((c) => c.regionCode === nextReg);
                      if (firstCity) setEditCity(firstCity.slug);
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                  >
                    {CAMEROON_REGIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {language === 'fr' ? r.nameFr : r.nameEn}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-[#4B5750]">
                  {t.profileSetup.cityLabel}
                  <select
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                  >
                    {(regionCities.length > 0 ? regionCities : CAMEROON_CITIES).map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {language === 'fr' ? c.nameFr : c.nameEn}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-medium text-[#4B5750]">
                {t.profileSetup.languageLabel}
                <select
                  value={editLang}
                  onChange={(e) => setEditLang(e.target.value as SupportedLanguage)}
                  className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
                >
                  <option value="en">English</option>
                  <option value="fr">Francais</option>
                </select>
              </label>

              {profileError && <p className="text-xs font-medium text-[#B91C1C]">{profileError}</p>}
              {profileFeedback && <p className="text-xs font-medium text-[#14532D]">{profileFeedback}</p>}

              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50 rentcam-press"
              >
                {savingProfile && <RentcamButtonSpinner size="sm" tone="light" />}
                <span>{savingProfile ? (language === 'fr' ? 'Enregistrement…' : 'Saving…') : t.profileSetup.saveProfile}</span>
              </button>
            </form>
          </div>
        )}
        <div className="mt-6 flex justify-center border-t border-[#EFEFEA] pt-4">
          <RovanSignature tone="light" size="xs" />
        </div>
      </div>
    </div>
  );
}
