import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
} from 'lucide-react';
import { RentcamBrand, RovanSignature } from '../../components/brand/RentcamBrand';
import {
  RentcamButtonSpinner,
  RentcamSectionLoader,
} from '../../components/brand/RentcamLoader';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  useWebSupabaseState,
} from '../../lib/supabase';
import {
  ADMIN_PASSWORD_RESET_REDIRECT_URL,
  buildAdminAuthPath,
} from '../../../shared/navigation/navigationConfig';
import {
  validateForgotPasswordEmail,
  validateResetPasswordFields,
} from '../../../shared/validation/cameroon';
import type { SupportedLanguage } from '../../../shared/types/domain';

interface UrlRecoveryParams {
  hasError: boolean;
  errorMessage: string | null;
  hasRecoveryToken: boolean;
}

function inspectRecoveryUrlParams(): UrlRecoveryParams {
  if (typeof window === 'undefined') {
    return { hasError: false, errorMessage: null, hasRecoveryToken: false };
  }

  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const searchParams = new URLSearchParams(window.location.search);

  const errorCode = hashParams.get('error') || searchParams.get('error');
  const errorDesc =
    hashParams.get('error_description') || searchParams.get('error_description');

  const hasRecoveryToken = Boolean(
    hashParams.get('type') === 'recovery' ||
      hashParams.get('access_token') ||
      searchParams.get('type') === 'recovery' ||
      searchParams.get('code') ||
      searchParams.get('token_hash'),
  );

  if (errorCode || errorDesc) {
    const cleanMessage = (errorDesc || errorCode || '').replace(/\+/g, ' ').trim();
    return {
      hasError: true,
      errorMessage: cleanMessage || null,
      hasRecoveryToken,
    };
  }

  return { hasError: false, errorMessage: null, hasRecoveryToken };
}

function stripSensitiveAuthParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const searchParams = new URLSearchParams(window.location.search);

  const shouldStripHash = Boolean(
    hashParams.has('access_token') ||
      hashParams.has('refresh_token') ||
      hashParams.has('error') ||
      hashParams.has('error_description') ||
      hashParams.has('error_code') ||
      hashParams.has('type'),
  );
  const shouldStripSearch = Boolean(
    searchParams.has('code') ||
      searchParams.has('token_hash') ||
      searchParams.has('type') ||
      searchParams.has('error') ||
      searchParams.has('error_description') ||
      searchParams.has('error_code'),
  );

  if (!shouldStripHash && !shouldStripSearch) return;

  if (shouldStripSearch) {
    searchParams.delete('code');
    searchParams.delete('token_hash');
    searchParams.delete('type');
    searchParams.delete('error');
    searchParams.delete('error_description');
    searchParams.delete('error_code');
  }

  const nextQuery = searchParams.toString();
  const nextHash = shouldStripHash ? '' : window.location.hash;
  const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${nextHash}`;
  window.history.replaceState({}, '', nextUrl);
}

export function AdminForgotPasswordPage({
  language,
  onBackToSignIn,
}: {
  language: SupportedLanguage;
  onBackToSignIn: () => void;
}) {
  const supabaseState = useWebSupabaseState();
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const validation = useMemo(
    () => validateForgotPasswordEmail(email, language),
    [email, language],
  );
  const showEmailError =
    Boolean(validation.error) && (touched || email.trim().length > 0);
  const signInHref =
    typeof window !== 'undefined'
      ? buildAdminAuthPath('signin', window.location.pathname)
      : '/';

  const copy =
    language === 'fr'
      ? {
          badge: 'Recuperation de compte administrateur',
          title: 'Mot de passe oublie',
          subtitle:
            'Saisissez l’adresse e-mail de votre compte administrateur pour recevoir un lien securise de reinitialisation.',
          emailLabel: 'Adresse e-mail administrateur',
          emailPlaceholder: 'admin@rentcam.com',
          submit: 'Envoyer le lien de reinitialisation',
          submitting: 'Envoi en cours...',
          back: 'Retour a la connexion administrateur',
          configMissingTitle: 'Supabase non configure',
          configMissingBody:
            'Configurez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY (ou la configuration runtime du serveur API) pour envoyer des liens de reinitialisation.',
          success:
            'Si un compte administrateur est associe a cette adresse e-mail, un lien de reinitialisation securise vient d’etre envoye. Verifiez votre boite de reception et vos spams.',
          genericError:
            'Impossible d’envoyer le lien de reinitialisation pour le moment. Veuillez reessayer.',
          note: 'Le lien de reinitialisation redirige vers le portail administrateur securise.',
        }
      : {
          badge: 'Administrator Account Recovery',
          title: 'Reset your password',
          subtitle:
            'Enter the email address associated with your administrator account and we will send you a secure password reset link.',
          emailLabel: 'Administrator email',
          emailPlaceholder: 'admin@rentcam.com',
          submit: 'Send Reset Link',
          submitting: 'Sending reset link...',
          back: 'Back to Admin Sign In',
          configMissingTitle: 'Supabase credentials not configured',
          configMissingBody:
            'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or the API server runtime config) to enable password recovery emails.',
          success:
            'If an administrator account is registered with that email address, a secure password reset link has been sent. Please check your inbox and spam folder.',
          genericError:
            'Unable to send the password reset email right now. Please try again.',
          note: 'Reset links expire automatically and redirect securely back to the admin portal.',
        };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setTouched(true);

    if (!validation.isValid) {
      setErrorMsg(validation.error ?? copy.genericError);
      return;
    }

    setSubmitting(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setErrorMsg(
          language === 'fr'
            ? 'Le client d’authentification Supabase n’est pas configure.'
            : 'Supabase authentication client is not configured.',
        );
        return;
      }

      const { error } = await supabase.auth.resetPasswordForEmail(
        validation.normalizedEmail,
        {
          redirectTo: ADMIN_PASSWORD_RESET_REDIRECT_URL,
        },
      );

      if (error) {
        setErrorMsg(error.message || copy.genericError);
        return;
      }

      setSuccessMsg(copy.success);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : copy.genericError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rentcam-fade-up">
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-7 shadow-xs">
        <div className="mb-5 flex items-center justify-between border-b border-[#EFEFEA] pb-4">
          <RentcamBrand variant="full" size="sm" subtitle="Administration" />
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-[#14532D]">
          <Mail className="h-4 w-4 text-[#F28C28]" />
          <span>{copy.badge}</span>
        </div>
        <h2 className="mt-2 font-display text-2xl font-bold text-[#141A17]">
          {copy.title}
        </h2>
        <p className="mt-1.5 text-sm text-[#4B5750]">{copy.subtitle}</p>

        {!supabaseState.checking && !supabaseState.configured && (
          <div className="mt-5 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs leading-relaxed text-[#4B5750]">
            <p className="font-semibold text-[#141A17]">{copy.configMissingTitle}</p>
            <p className="mt-1">{copy.configMissingBody}</p>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            data-testid="admin-forgot-success"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#14532D]/25 bg-[#ECF5EF] p-4 text-xs leading-relaxed text-[#14532D]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          <label className="block text-xs font-medium text-[#4B5750]">
            {copy.emailLabel}
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              aria-invalid={showEmailError}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              onBlur={() => setTouched(true)}
              placeholder={copy.emailPlaceholder}
              className={`mt-1.5 w-full rounded-lg border bg-[#F7F7F5] px-3.5 py-2.5 text-sm text-[#141A17] focus:outline-none ${
                showEmailError
                  ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                  : 'border-[#E2E4DF] focus:border-[#14532D]'
              }`}
            />
            {showEmailError && (
              <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                {validation.error}
              </span>
            )}
          </label>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] p-3 text-xs font-medium text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            data-testid="admin-forgot-password-submit"
            disabled={submitting || !validation.isValid}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
          >
            {submitting && <RentcamButtonSpinner size="sm" tone="light" />}
            <span>{submitting ? copy.submitting : copy.submit}</span>
          </button>
        </form>

        <p className="mt-4 text-[11px] leading-relaxed text-[#4B5750]">{copy.note}</p>

        <div className="mt-5 border-t border-[#EFEFEA] pt-4">
          <a
            href={signInHref}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                return;
              }
              e.preventDefault();
              onBackToSignIn();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14532D] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{copy.back}</span>
          </a>
        </div>
      </div>
      <div className="mt-5 flex justify-center">
        <RovanSignature tone="light" size="xs" />
      </div>
    </div>
  );
}

export function AdminResetPasswordPage({
  language,
  session,
  recoveryEventSeen,
  onOpenForgotPassword,
  onResetComplete,
  onBackToSignIn,
}: {
  language: SupportedLanguage;
  session: Session | null;
  recoveryEventSeen: boolean;
  onOpenForgotPassword: () => void;
  onResetComplete: (successMessage: string) => void;
  onBackToSignIn: () => void;
}) {
  const initialUrlParamsRef = useRef<UrlRecoveryParams | null>(null);
  if (initialUrlParamsRef.current === null) {
    initialUrlParamsRef.current = inspectRecoveryUrlParams();
  }
  const initialUrlParams = initialUrlParamsRef.current;

  const [recoveryState, setRecoveryState] = useState<
    'checking' | 'ready' | 'invalid' | 'success'
  >(initialUrlParams.hasError ? 'invalid' : 'checking');
  const [recoverySession, setRecoverySession] = useState<Session | null>(session);
  const [linkErrorMessage, setLinkErrorMessage] = useState<string | null>(
    initialUrlParams.errorMessage,
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [touched, setTouched] = useState<{ password: boolean; confirmPassword: boolean }>({
    password: false,
    confirmPassword: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const redirectTimerRef = useRef<number | null>(null);

  const copy =
    language === 'fr'
      ? {
          badge: 'Reinitialisation securisee',
          title: 'Choisir un nouveau mot de passe',
          subtitle:
            'Saisissez et confirmez votre nouveau mot de passe administrateur (8 caracteres minimum, une majuscule et un chiffre).',
          checkingTitle: 'Verification de votre lien securise...',
          checkingBody:
            'Validation de la session de recuperation aupres de Supabase Auth.',
          invalidTitle: 'Lien de reinitialisation invalide ou expire',
          invalidBody:
            'Ouvrez le lien le plus recent envoye par e-mail ou demandez un nouveau lien de reinitialisation.',
          requestNewLink: 'Demander un nouveau lien',
          backToSignIn: 'Retour a la connexion',
          newPasswordLabel: 'Nouveau mot de passe',
          confirmPasswordLabel: 'Confirmer le nouveau mot de passe',
          checkLength: 'Au moins 8 caracteres',
          checkUppercase: 'Au moins une lettre majuscule',
          checkNumber: 'Au moins un chiffre',
          checkMatch: 'Les mots de passe correspondent',
          submit: 'Enregistrer le nouveau mot de passe',
          submitting: 'Mise a jour en cours...',
          successTitle: 'Mot de passe mis a jour',
          successBody:
            'Votre mot de passe administrateur a ete modifie avec succes. Redirection vers la page de connexion...',
          goToSignInNow: 'Aller a la connexion',
          signInNotice:
            'Votre mot de passe a ete reinitialise avec succes. Connectez-vous avec votre nouveau mot de passe.',
          updateFailed: 'Impossible de mettre a jour le mot de passe. Veuillez reessayer.',
          configMissing:
            'Le client d’authentification Supabase n’est pas configure.',
          showLabel: 'Afficher',
          hideLabel: 'Masquer',
        }
      : {
          badge: 'Secure Password Recovery',
          title: 'Set a new password',
          subtitle:
            'Enter and confirm a strong new administrator password (at least 8 characters, one uppercase letter, and one number).',
          checkingTitle: 'Verifying your recovery link...',
          checkingBody:
            'Validating your secure password recovery session with Supabase Auth.',
          invalidTitle: 'Reset link is invalid or expired',
          invalidBody:
            'This password reset link is missing, expired, or has already been used. Please request a new reset link.',
          requestNewLink: 'Request a New Reset Link',
          backToSignIn: 'Back to Admin Sign In',
          newPasswordLabel: 'New password',
          confirmPasswordLabel: 'Confirm new password',
          checkLength: 'At least 8 characters',
          checkUppercase: 'At least one uppercase letter',
          checkNumber: 'At least one number',
          checkMatch: 'Passwords match',
          submit: 'Update Password',
          submitting: 'Updating password...',
          successTitle: 'Password updated successfully',
          successBody:
            'Your administrator password has been saved. Redirecting you to the admin sign-in page...',
          goToSignInNow: 'Go to Sign In',
          signInNotice:
            'Your password has been reset successfully. Please sign in with your new password.',
          updateFailed: 'Unable to update your password. Please try again.',
          configMissing: 'Supabase authentication client is not configured.',
          showLabel: 'Show password',
          hideLabel: 'Hide password',
        };

  const validation = useMemo(
    () => validateResetPasswordFields({ password, confirmPassword }, language),
    [confirmPassword, language, password],
  );

  const forgotHref =
    typeof window !== 'undefined'
      ? buildAdminAuthPath('forgot-password', window.location.pathname)
      : '/forgot-password';
  const signInHref =
    typeof window !== 'undefined'
      ? buildAdminAuthPath('signin', window.location.pathname)
      : '/';

  // Clean up any error params right away without losing the captured message
  useEffect(() => {
    if (initialUrlParams.hasError) {
      stripSensitiveAuthParamsFromUrl();
    }
  }, [initialUrlParams.hasError]);

  // Keep local recoverySession aligned if parent AdminApp updates session or catches PASSWORD_RECOVERY
  useEffect(() => {
    if (recoveryState === 'success') return;
    if (session && (recoveryEventSeen || initialUrlParams.hasRecoveryToken || recoveryState !== 'invalid')) {
      setRecoverySession(session);
      setRecoveryState('ready');
      stripSensitiveAuthParamsFromUrl();
    }
  }, [initialUrlParams.hasRecoveryToken, recoveryEventSeen, recoveryState, session]);

  // Resolve and verify the Supabase recovery session cleanly once on mount
  useEffect(() => {
    if (initialUrlParams.hasError) {
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let graceTimer: number | null = null;

    const verifyRecoverySession = async () => {
      const supabase = await ensureWebSupabaseClient();
      if (cancelled) return;

      if (!supabase) {
        setLinkErrorMessage(copy.configMissing);
        setRecoveryState('invalid');
        return;
      }

      const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (cancelled) return;
        if (
          event === 'PASSWORD_RECOVERY' ||
          (nextSession && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED'))
        ) {
          if (graceTimer !== null) {
            window.clearTimeout(graceTimer);
            graceTimer = null;
          }
          setRecoverySession(nextSession);
          setRecoveryState((current) => (current === 'success' ? current : 'ready'));
          setLinkErrorMessage(null);
          stripSensitiveAuthParamsFromUrl();
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();

      const { data, error } = await supabase.auth.getSession();
      if (cancelled) return;

      if (error) {
        setLinkErrorMessage(error.message);
        setRecoveryState((current) => (current === 'success' ? current : 'invalid'));
        stripSensitiveAuthParamsFromUrl();
        return;
      }

      if (data.session) {
        setRecoverySession(data.session);
        setRecoveryState((current) => (current === 'success' ? current : 'ready'));
        stripSensitiveAuthParamsFromUrl();
        return;
      }

      if (initialUrlParams.hasRecoveryToken) {
        // Give Supabase Auth a short window to finish exchanging an implicit hash token or PKCE code
        graceTimer = window.setTimeout(() => {
          if (cancelled) return;
          setRecoveryState((current) =>
            current === 'ready' || current === 'success' ? current : 'invalid',
          );
          stripSensitiveAuthParamsFromUrl();
        }, 1200);
      } else {
        setRecoveryState((current) =>
          current === 'ready' || current === 'success' ? current : 'invalid',
        );
      }
    };

    void verifyRecoverySession();

    return () => {
      cancelled = true;
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      unsubscribe?.();
    };
  }, [copy.configMissing, initialUrlParams.hasError, initialUrlParams.hasRecoveryToken]);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    setTouched({ password: true, confirmPassword: true });

    if (!validation.isValid) {
      setSubmitError(
        validation.errors.password ?? validation.errors.confirmPassword ?? copy.updateFailed,
      );
      return;
    }

    const supabase = getWebSupabaseClient() ?? (await ensureWebSupabaseClient());
    if (!supabase) {
      setSubmitError(copy.configMissing);
      return;
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const activeSession = sessionData.session ?? recoverySession;
    if (!activeSession) {
      setSubmitError(copy.invalidBody);
      setRecoveryState('invalid');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setSubmitError(error.message || copy.updateFailed);
        return;
      }

      // Immediately clear password values from state and close the temporary recovery session
      setPassword('');
      setConfirmPassword('');
      setTouched({ password: false, confirmPassword: false });
      setRecoverySession(null);
      setRecoveryState('success');

      await supabase.auth.signOut().catch(() => undefined);

      redirectTimerRef.current = window.setTimeout(() => {
        onResetComplete(copy.signInNotice);
      }, 1800);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : copy.updateFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const showPasswordError =
    Boolean(validation.errors.password) && (touched.password || password.length > 0);
  const showConfirmError =
    Boolean(validation.errors.confirmPassword) &&
    (touched.confirmPassword || confirmPassword.length > 0);

  return (
    <div className="mx-auto max-w-md rentcam-fade-up">
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-7 shadow-xs">
        <div className="mb-5 flex items-center justify-between border-b border-[#EFEFEA] pb-4">
          <RentcamBrand variant="full" size="sm" subtitle="Administration" />
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-[#14532D]">
          <KeyRound className="h-4 w-4 text-[#F28C28]" />
          <span>{copy.badge}</span>
        </div>

        {recoveryState === 'checking' && (
          <div className="mt-4 py-4 text-center">
            <RentcamSectionLoader label={copy.checkingTitle} compact />
            <p className="mt-1 text-xs text-[#4B5750]">{copy.checkingBody}</p>
          </div>
        )}

        {recoveryState === 'invalid' && (
          <div className="mt-3">
            <h2 className="font-display text-2xl font-bold text-[#141A17]">
              {copy.invalidTitle}
            </h2>
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-xs leading-relaxed text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{linkErrorMessage || copy.invalidBody}</span>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <a
                href={forgotHref}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return;
                  }
                  e.preventDefault();
                  onOpenForgotPassword();
                }}
                className="inline-flex w-full items-center justify-center rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4224]"
              >
                {copy.requestNewLink}
              </a>
              <a
                href={signInHref}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                    return;
                  }
                  e.preventDefault();
                  onBackToSignIn();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-4 py-2.5 text-xs font-semibold text-[#141A17] hover:bg-[#EFEFEA]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{copy.backToSignIn}</span>
              </a>
            </div>
          </div>
        )}

        {recoveryState === 'success' && (
          <div className="mt-3" role="status" data-testid="admin-reset-success">
            <h2 className="font-display text-2xl font-bold text-[#141A17]">
              {copy.successTitle}
            </h2>
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#14532D]/25 bg-[#ECF5EF] p-4 text-xs leading-relaxed text-[#14532D]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{copy.successBody}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (redirectTimerRef.current !== null) {
                  window.clearTimeout(redirectTimerRef.current);
                  redirectTimerRef.current = null;
                }
                onResetComplete(copy.signInNotice);
              }}
              className="mt-6 w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F4224]"
            >
              {copy.goToSignInNow}
            </button>
          </div>
        )}

        {recoveryState === 'ready' && (
          <>
            <h2 className="mt-2 font-display text-2xl font-bold text-[#141A17]">
              {copy.title}
            </h2>
            <p className="mt-1.5 text-sm text-[#4B5750]">{copy.subtitle}</p>

            <form onSubmit={handleResetSubmit} noValidate className="mt-6 space-y-4">
              <label className="block text-xs font-medium text-[#4B5750]">
                {copy.newPasswordLabel}
                <div className="relative mt-1.5">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={password}
                    aria-invalid={showPasswordError}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setSubmitError(null);
                    }}
                    onBlur={() => setTouched((prev) => ({ ...prev, password: true }))}
                    className={`w-full rounded-lg border bg-[#F7F7F5] px-3.5 py-2.5 pr-10 text-sm text-[#141A17] focus:outline-none ${
                      showPasswordError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? copy.hideLabel : copy.showLabel}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-[#4B5750] hover:text-[#141A17]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {showPasswordError && (
                  <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                    {validation.errors.password}
                  </span>
                )}
              </label>

              <label className="block text-xs font-medium text-[#4B5750]">
                {copy.confirmPasswordLabel}
                <div className="relative mt-1.5">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    aria-invalid={showConfirmError}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setSubmitError(null);
                    }}
                    onBlur={() => setTouched((prev) => ({ ...prev, confirmPassword: true }))}
                    className={`w-full rounded-lg border bg-[#F7F7F5] px-3.5 py-2.5 pr-10 text-sm text-[#141A17] focus:outline-none ${
                      showConfirmError
                        ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                        : 'border-[#E2E4DF] focus:border-[#14532D]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? copy.hideLabel : copy.showLabel}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-[#4B5750] hover:text-[#141A17]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {showConfirmError && (
                  <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                    {validation.errors.confirmPassword}
                  </span>
                )}
              </label>

              <ul className="space-y-1.5 rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] p-3 text-[11px]">
                {[
                  { ok: validation.passwordChecks.minLength, label: copy.checkLength },
                  { ok: validation.passwordChecks.hasUppercase, label: copy.checkUppercase },
                  { ok: validation.passwordChecks.hasNumber, label: copy.checkNumber },
                  { ok: validation.passwordChecks.matchesConfirm, label: copy.checkMatch },
                ].map((rule) => (
                  <li
                    key={rule.label}
                    className={`flex items-center gap-2 ${
                      rule.ok ? 'font-medium text-[#14532D]' : 'text-[#4B5750]'
                    }`}
                  >
                    {rule.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
                    )}
                    <span>{rule.label}</span>
                  </li>
                ))}
              </ul>

              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] p-3 text-xs font-medium text-[#991B1B]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <button
                type="submit"
                data-testid="admin-reset-password-submit"
                disabled={submitting || !validation.isValid}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F4224] disabled:cursor-not-allowed disabled:opacity-50 rentcam-press"
              >
                {submitting && <RentcamButtonSpinner size="sm" tone="light" />}
                <span>{submitting ? copy.submitting : copy.submit}</span>
              </button>
            </form>
          </>
        )}
      </div>
      <div className="mt-5 flex justify-center">
        <RovanSignature tone="light" size="xs" />
      </div>
    </div>
  );
}
