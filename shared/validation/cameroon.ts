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
  password: z.string().min(8, 'Password must be at least 8 characters'),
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
