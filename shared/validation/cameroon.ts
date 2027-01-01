import { z } from 'zod';
import { SUPPORTED_COUNTRIES } from '../constants/cameroon';
import type { MobileMoneyProviderCode } from '../types/domain';

/**
 * Normalizes a Cameroon or international phone number into E.164 format.
 * Accepts Cameroon local 9-digit numbers like "677 12 34 56" and prepends "+237".
 */
export function normalizePhoneNumber(raw: string, countryIso: string = 'CM'): string {
  const cleaned = raw.replace(/[\s\-().]/g, '');
  if (!cleaned) return '';

  const country = SUPPORTED_COUNTRIES.find((c) => c.isoCode === countryIso.toUpperCase());
  const dialCode = country?.phoneDialCode ?? '+237';

  if (cleaned.startsWith('00')) {
    return `+${cleaned.slice(2)}`;
  }
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (countryIso.toUpperCase() === 'CM' && /^[26][0-9]{8}$/.test(cleaned)) {
    return `+237${cleaned}`;
  }
  if (countryIso.toUpperCase() === 'CM' && /^237[26][0-9]{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return `${dialCode}${cleaned.replace(/^0+/, '')}`;
}

export function validateCountryPhoneNumber(
  raw: string,
  countryIso: string = 'CM',
): { valid: boolean; normalized: string; errorKey?: string } {
  const normalized = normalizePhoneNumber(raw, countryIso);
  const country = SUPPORTED_COUNTRIES.find((c) => c.isoCode === countryIso.toUpperCase());

  if (!country) {
    const genericValid = /^\+[1-9][0-9]{7,14}$/.test(normalized);
    return genericValid
      ? { valid: true, normalized }
      : { valid: false, normalized, errorKey: 'validation.phoneInvalid' };
  }

  const regex = new RegExp(country.phoneRegex);
  if (!regex.test(normalized)) {
    return {
      valid: false,
      normalized,
      errorKey: countryIso.toUpperCase() === 'CM' ? 'validation.cameroonPhoneInvalid' : 'validation.phoneInvalid',
    };
  }
  return { valid: true, normalized };
}

/**
 * Identifies Cameroon mobile money network readiness (MTN MoMo vs Orange Money)
 * from the 9-digit national subscriber prefix. Does not invoke any payment API.
 */
export function detectCameroonMobileMoneyNetwork(e164Phone: string): MobileMoneyProviderCode | null {
  const match = /^\+237(6[0-9]{8})$/.exec(e164Phone);
  if (!match) return null;
  const nsn = match[1];
  const prefix3 = Number(nsn.slice(0, 3));

  if ((prefix3 >= 650 && prefix3 <= 654) || (prefix3 >= 670 && prefix3 <= 683)) {
    return 'mtn_momo';
  }
  if ((prefix3 >= 655 && prefix3 <= 659) || (prefix3 >= 686 && prefix3 <= 699)) {
    return 'orange_money';
  }
  return null;
}

export const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Please enter a valid email address'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .regex(/[A-Z]/, 'Include at least one uppercase letter')
      .regex(/[0-9]/, 'Include at least one number'),
    confirmPassword: z.string(),
    preferredLanguage: z.enum(['en', 'fr']).default('en'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const emailValidationSchema = z.string().trim().email();

export interface SignInValidationResult {
  isValid: boolean;
  errors: {
    email?: string;
    password?: string;
  };
  normalizedEmail: string;
}

export interface RegisterValidationResult {
  isValid: boolean;
  errors: {
    fullName?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  };
  passwordChecks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasNumber: boolean;
  };
  normalizedFullName: string;
  normalizedEmail: string;
}

export function validateSignInFields(
  input: { email: string; password: string },
  language: 'en' | 'fr' = 'en',
): SignInValidationResult {
  const normalizedEmail = input.email.trim();
  const errors: SignInValidationResult['errors'] = {};

  if (!normalizedEmail) {
    errors.email =
      language === 'fr' ? 'L’adresse e-mail est requise.' : 'Email address is required.';
  } else if (!emailValidationSchema.safeParse(normalizedEmail).success) {
    errors.email =
      language === 'fr'
        ? 'Veuillez saisir une adresse e-mail valide.'
        : 'Please enter a valid email address.';
  }

  if (input.password.length === 0) {
    errors.password =
      language === 'fr' ? 'Le mot de passe est requis.' : 'Password is required.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    normalizedEmail,
  };
}

export function validateRegisterFields(
  input: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  },
  language: 'en' | 'fr' = 'en',
): RegisterValidationResult {
  const normalizedFullName = input.fullName.trim();
  const normalizedEmail = input.email.trim();
  const errors: RegisterValidationResult['errors'] = {};

  if (!normalizedFullName) {
    errors.fullName =
      language === 'fr' ? 'Le nom complet est requis.' : 'Full name is required.';
  } else if (normalizedFullName.length < 2) {
    errors.fullName =
      language === 'fr'
        ? 'Le nom complet doit contenir au moins 2 caracteres.'
        : 'Full name must be at least 2 characters.';
  } else if (normalizedFullName.length > 120) {
    errors.fullName =
      language === 'fr'
        ? 'Le nom complet ne peut pas depasser 120 caracteres.'
        : 'Full name must be 120 characters or fewer.';
  }

  if (!normalizedEmail) {
    errors.email =
      language === 'fr' ? 'L’adresse e-mail est requise.' : 'Email address is required.';
  } else if (!emailValidationSchema.safeParse(normalizedEmail).success) {
    errors.email =
      language === 'fr'
        ? 'Veuillez saisir une adresse e-mail valide.'
        : 'Please enter a valid email address.';
  }

  const passwordChecks = {
    minLength: input.password.length >= 8,
    hasUppercase: /[A-Z]/.test(input.password),
    hasNumber: /[0-9]/.test(input.password),
  };

  if (!input.password) {
    errors.password =
      language === 'fr' ? 'Le mot de passe est requis.' : 'Password is required.';
  } else if (!passwordChecks.minLength) {
    errors.password =
      language === 'fr'
        ? 'Le mot de passe doit contenir au moins 8 caracteres.'
        : 'Password must be at least 8 characters.';
  } else if (!passwordChecks.hasUppercase) {
    errors.password =
      language === 'fr'
        ? 'Ajoutez au moins une lettre majuscule.'
        : 'Include at least one uppercase letter.';
  } else if (!passwordChecks.hasNumber) {
    errors.password =
      language === 'fr' ? 'Ajoutez au moins un chiffre.' : 'Include at least one number.';
  }

  if (!input.confirmPassword) {
    errors.confirmPassword =
      language === 'fr'
        ? 'Veuillez confirmer votre mot de passe.'
        : 'Please confirm your password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword =
      language === 'fr'
        ? 'Les mots de passe ne correspondent pas.'
        : 'Passwords do not match.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    passwordChecks,
    normalizedFullName,
    normalizedEmail,
  };
}

export function validateForgotPasswordEmail(
  email: string,
  language: 'en' | 'fr' = 'en',
): { isValid: boolean; error?: string; normalizedEmail: string } {
  const normalizedEmail = email.trim();
  if (!normalizedEmail) {
    return {
      isValid: false,
      normalizedEmail,
      error: language === 'fr' ? 'L’adresse e-mail est requise.' : 'Email address is required.',
    };
  }
  if (!emailValidationSchema.safeParse(normalizedEmail).success) {
    return {
      isValid: false,
      normalizedEmail,
      error:
        language === 'fr'
          ? 'Veuillez saisir une adresse e-mail valide.'
          : 'Please enter a valid email address.',
    };
  }
  return { isValid: true, normalizedEmail };
}

export interface ResetPasswordValidationResult {
  isValid: boolean;
  errors: {
    password?: string;
    confirmPassword?: string;
  };
  passwordChecks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasNumber: boolean;
    matchesConfirm: boolean;
  };
}

export function validateResetPasswordFields(
  input: {
    password: string;
    confirmPassword: string;
  },
  language: 'en' | 'fr' = 'en',
): ResetPasswordValidationResult {
  const errors: ResetPasswordValidationResult['errors'] = {};
  const passwordChecks = {
    minLength: input.password.length >= 8,
    hasUppercase: /[A-Z]/.test(input.password),
    hasNumber: /[0-9]/.test(input.password),
    matchesConfirm:
      input.confirmPassword.length > 0 && input.password === input.confirmPassword,
  };

  if (!input.password) {
    errors.password =
      language === 'fr' ? 'Le nouveau mot de passe est requis.' : 'New password is required.';
  } else if (!passwordChecks.minLength) {
    errors.password =
      language === 'fr'
        ? 'Le mot de passe doit contenir au moins 8 caracteres.'
        : 'Password must be at least 8 characters.';
  } else if (!passwordChecks.hasUppercase) {
    errors.password =
      language === 'fr'
        ? 'Ajoutez au moins une lettre majuscule.'
        : 'Include at least one uppercase letter.';
  } else if (!passwordChecks.hasNumber) {
    errors.password =
      language === 'fr' ? 'Ajoutez au moins un chiffre.' : 'Include at least one number.';
  }

  if (!input.confirmPassword) {
    errors.confirmPassword =
      language === 'fr'
        ? 'Veuillez confirmer votre nouveau mot de passe.'
        : 'Please confirm your new password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword =
      language === 'fr'
        ? 'Les mots de passe ne correspondent pas.'
        : 'Passwords do not match.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    passwordChecks,
  };
}

export const profileSetupSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  phoneNumber: z.string().trim().min(9, 'Phone number is required'),
  countryCode: z.string().length(2).default('CM'),
  regionCode: z.string().min(2, 'Please select a region'),
  citySlug: z.string().min(2, 'Please select a city'),
  preferredLanguage: z.enum(['en', 'fr']).default('en'),
});

export const agencyCreationSchema = z.object({
  name: z.string().trim().min(2, 'Agency name is required').max(140),
  email: z.string().trim().email('Valid agency email required'),
  phoneNumber: z.string().trim().min(9, 'Valid agency phone required'),
  registrationNumber: z.string().trim().max(80).optional(),
  citySlug: z.string().min(2, 'City is required'),
  addressLine: z.string().trim().max(200).optional(),
  description: z.string().trim().max(600).optional(),
});

export type SignupEmailErrorKind =
  | 'email_not_confirmed'
  | 'email_send_failed'
  | 'rate_limited'
  | 'already_registered'
  | 'invalid_redirect'
  | 'weak_password'
  | 'invalid_email'
  | 'generic';

export interface SignupEmailErrorInfo {
  kind: SignupEmailErrorKind;
  message: string;
  canResend: boolean;
}

export const PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL = 'https://rentcam-public.pages.dev';

export function buildEmailConfirmationRedirectUrl(origin?: string): string {
  const trimmed = (origin ?? '').trim();
  if (!trimmed) return '/';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '/';
    }
    return `${parsed.origin}/`;
  } catch {
    return '/';
  }
}

export function isDuplicateSignupResponse(
  data:
    | {
        user?: { identities?: unknown[] | null } | null;
        session?: unknown | null;
      }
    | null
    | undefined,
): boolean {
  if (!data || data.session || !data.user) return false;
  return Array.isArray(data.user.identities) && data.user.identities.length === 0;
}

export function classifySignupEmailError(
  err: { message?: string; code?: string; status?: number } | null | undefined,
  language: 'en' | 'fr' = 'en',
): SignupEmailErrorInfo {
  const rawMessage = (err?.message ?? '').trim();
  const code = (err?.code ?? '').trim().toLowerCase();
  const status = typeof err?.status === 'number' ? err.status : undefined;
  const lower = rawMessage.toLowerCase();

  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    /already registered|already exists|duplicate/.test(lower)
  ) {
    return {
      kind: 'already_registered',
      canResend: false,
      message:
        language === 'fr'
          ? 'Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter ou réinitialiser votre mot de passe.'
          : 'An account with this email address already exists. Please sign in or reset your password instead.',
    };
  }

  if (
    code === 'email_not_confirmed' ||
    /email not confirmed|confirm your email|email address is not confirmed/.test(lower)
  ) {
    return {
      kind: 'email_not_confirmed',
      canResend: true,
      message:
        language === 'fr'
          ? 'Votre adresse e-mail n’est pas encore vérifiée. Ouvrez le lien de confirmation reçu par e-mail ou demandez un nouvel envoi ci-dessous.'
          : 'Your email address has not been verified yet. Please click the confirmation link sent to your inbox, or request a new one below.',
    };
  }

  if (
    status === 429 ||
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    /rate limit|too many requests|for security purposes.*after/.test(lower)
  ) {
    return {
      kind: 'rate_limited',
      canResend: true,
      message:
        language === 'fr'
          ? 'Trop de demandes d’e-mail en peu de temps. Veuillez patienter avant de renvoyer le lien.'
          : 'Too many email requests were made in a short time. Please wait a moment before trying again.',
    };
  }

  if (
    /only send testing emails|verify a domain|domain is not verified|testing emails to your own email/.test(
      lower,
    )
  ) {
    return {
      kind: 'email_send_failed',
      canResend: true,
      message:
        language === 'fr'
          ? 'Le service d’e-mail configuré n’est pas autorisé à envoyer à cette adresse (domaine ou expéditeur non vérifié). Votre action n’est pas terminée tant que l’e-mail n’est pas reçu et validé.'
          : 'The configured email sender is not authorized to deliver to this address (sender or domain verification required). Please try again once email delivery is verified.',
    };
  }

  if (
    /error sending (?:confirmation|recovery|magic link|invite)?\s*email|smtp|mail server|email delivery|mailer|failed to send.*email/.test(
      lower,
    ) ||
    (status === 500 && code === 'unexpected_failure' && /email|mail|smtp|confirm/.test(lower))
  ) {
    return {
      kind: 'email_send_failed',
      canResend: true,
      message:
        language === 'fr'
          ? 'Impossible d’envoyer l’e-mail via le serveur SMTP configuré dans Supabase Auth. Votre demande n’est pas terminée tant que l’e-mail n’est pas livré. Veuillez réessayer dans quelques instants ou vérifier la configuration SMTP.'
          : 'The email could not be sent by the SMTP service configured in Supabase Auth. Your request is not complete until the email is delivered and confirmed. Please wait a moment and try again.',
    };
  }

  if (/redirect.*(not allowed|invalid|url)|invalid redirect/.test(lower)) {
    return {
      kind: 'invalid_redirect',
      canResend: false,
      message:
        language === 'fr'
          ? 'L’URL de redirection de confirmation n’est pas autorisée dans la configuration d’authentification.'
          : 'The confirmation redirect URL is not currently allowed in the authentication configuration.',
    };
  }

  if (
    code === 'weak_password' ||
    /password.*(weak|short|at least|characters|strength)/.test(lower)
  ) {
    return {
      kind: 'weak_password',
      canResend: false,
      message:
        language === 'fr'
          ? 'Ce mot de passe est trop faible. Utilisez au moins 8 caractères avec une majuscule et un chiffre.'
          : 'This password is too weak. Use at least 8 characters including an uppercase letter and a number.',
    };
  }

  if (
    /invalid email|unable to validate email/.test(lower) ||
    (code === 'validation_failed' && /email/.test(lower))
  ) {
    return {
      kind: 'invalid_email',
      canResend: false,
      message:
        language === 'fr'
          ? 'Veuillez saisir une adresse e-mail valide.'
          : 'Please enter a valid email address.',
    };
  }

  return {
    kind: 'generic',
    canResend: false,
    message:
      rawMessage ||
      (language === 'fr'
        ? 'Impossible de finaliser la demande pour le moment. Veuillez réessayer.'
        : 'Unable to complete the request right now. Please try again.'),
  };
}

export interface EmailVerificationCallbackResult {
  status: 'none' | 'verified' | 'error';
  errorCode?: string;
  errorDescription?: string;
}

const VERIFIED_CALLBACK_TYPES = new Set(['signup', 'email', 'email_change']);
const AUTH_CALLBACK_PARAM_KEYS = [
  'error',
  'error_code',
  'error_description',
  'type',
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
];

export function parseEmailVerificationCallback(
  search: string,
  hash: string,
): EmailVerificationCallbackResult {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const errorCode =
    hashParams.get('error_code') ||
    searchParams.get('error_code') ||
    hashParams.get('error') ||
    searchParams.get('error');
  const errorDescription =
    hashParams.get('error_description') || searchParams.get('error_description');

  if (errorCode || errorDescription) {
    return {
      status: 'error',
      errorCode: errorCode || undefined,
      errorDescription: errorDescription
        ? errorDescription.replace(/\+/g, ' ').trim()
        : undefined,
    };
  }

  const callbackType = (hashParams.get('type') || searchParams.get('type') || '').toLowerCase();
  if (VERIFIED_CALLBACK_TYPES.has(callbackType)) {
    return { status: 'verified' };
  }

  return { status: 'none' };
}

export function stripAuthCallbackParams(
  search: string,
  hash: string,
): { search: string; hash: string; hadAuthParams: boolean } {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  let hadAuthParams = false;

  for (const key of AUTH_CALLBACK_PARAM_KEYS) {
    if (searchParams.has(key)) {
      searchParams.delete(key);
      hadAuthParams = true;
    }
    if (hashParams.has(key)) {
      hashParams.delete(key);
      hadAuthParams = true;
    }
  }

  const nextSearch = searchParams.toString();
  const nextHash = hashParams.toString();
  return {
    search: nextSearch ? `?${nextSearch}` : '',
    hash: nextHash ? `#${nextHash}` : '',
    hadAuthParams,
  };
}
