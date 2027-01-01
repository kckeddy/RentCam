import { describe, expect, it } from 'vitest';
import {
  PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL,
  buildEmailConfirmationRedirectUrl,
  classifySignupEmailError,
  isDuplicateSignupResponse,
  parseEmailVerificationCallback,
  stripAuthCallbackParams,
} from '../shared/validation/cameroon';

describe('Account registration email flow helpers', () => {
  describe('buildEmailConfirmationRedirectUrl', () => {
    it('normalizes valid http/https origins with a single trailing slash', () => {
      expect(buildEmailConfirmationRedirectUrl('https://rentcam.cm')).toBe('https://rentcam.cm/');
      expect(buildEmailConfirmationRedirectUrl('https://rentcam.cm/')).toBe('https://rentcam.cm/');
      expect(buildEmailConfirmationRedirectUrl('http://localhost:3000/some/path?x=1')).toBe(
        'http://localhost:3000/',
      );
    });

    it('falls back safely when origin is empty or invalid', () => {
      expect(buildEmailConfirmationRedirectUrl('')).toBe('/');
      expect(buildEmailConfirmationRedirectUrl(undefined)).toBe('/');
      expect(buildEmailConfirmationRedirectUrl('javascript:alert(1)')).toBe('/');
      expect(buildEmailConfirmationRedirectUrl('not-a-url')).toBe('/');
    });
    it('exposes the canonical public email verification redirect URL', () => {
      expect(PUBLIC_EMAIL_VERIFICATION_REDIRECT_URL).toBe('https://rentcam-public.pages.dev');
    });
  });

  describe('isDuplicateSignupResponse', () => {
    it('detects Supabase obfuscated duplicate signup (no session, empty identities)', () => {
      expect(
        isDuplicateSignupResponse({
          user: { identities: [] },
          session: null,
        }),
      ).toBe(true);
    });

    it('returns false for a real unconfirmed signup with identities', () => {
      expect(
        isDuplicateSignupResponse({
          user: { identities: [{ id: 'ident-1' }] },
          session: null,
        }),
      ).toBe(false);
    });

    it('returns false when a session is returned or user is missing', () => {
      expect(
        isDuplicateSignupResponse({
          user: { identities: [] },
          session: { access_token: 'tok' },
        }),
      ).toBe(false);
      expect(
        isDuplicateSignupResponse({
          user: null,
          session: null,
        }),
      ).toBe(false);
    });
  });

  describe('classifySignupEmailError', () => {
    it('maps "Error sending confirmation email" honestly with provider-neutral SMTP guidance', () => {
      const en = classifySignupEmailError(
        { message: 'Error sending confirmation email', status: 500 },
        'en',
      );
      expect(en.kind).toBe('email_send_failed');
      expect(en.canResend).toBe(true);
      expect(en.message.toLowerCase()).toContain('not complete');
      expect(en.message).toContain('SMTP');
      expect(en.message).toContain('Supabase Auth');
      expect(en.message).not.toContain('Resend');
      expect(en.message).not.toContain('onboarding@resend.dev');
      expect(en.message.toLowerCase()).not.toContain('brevo');

      const fr = classifySignupEmailError(
        { message: 'Error sending confirmation email', status: 500 },
        'fr',
      );
      expect(fr.kind).toBe('email_send_failed');
      expect(fr.canResend).toBe(true);
      expect(fr.message.toLowerCase()).toContain('pas terminée');
      expect(fr.message).toContain('SMTP');
      expect(fr.message).toContain('Supabase Auth');
    });

    it('detects unconfirmed email login attempts and offers resend', () => {
      const en = classifySignupEmailError(
        { code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 },
        'en',
      );
      expect(en.kind).toBe('email_not_confirmed');
      expect(en.canResend).toBe(true);
      expect(en.message.toLowerCase()).toContain('not been verified');

      const fr = classifySignupEmailError(
        { message: 'Email not confirmed' },
        'fr',
      );
      expect(fr.kind).toBe('email_not_confirmed');
      expect(fr.canResend).toBe(true);
      expect(fr.message.toLowerCase()).toContain('pas encore vérifiée');
    });

    it('detects testing-mode / unverified domain restrictions explicitly', () => {
      const en = classifySignupEmailError(
        {
          message:
            'You can only send testing emails to your own email address. To send emails to other recipients, please verify a domain.',
          status: 403,
        },
        'en',
      );
      expect(en.kind).toBe('email_send_failed');
      expect(en.canResend).toBe(true);
      expect(en.message.toLowerCase()).toContain('domain verification');
      expect(en.message).not.toContain('Resend');

      const fr = classifySignupEmailError(
        { message: 'The domain is not verified for sender' },
        'fr',
      );
      expect(fr.kind).toBe('email_send_failed');
      expect(fr.canResend).toBe(true);
      expect(fr.message.toLowerCase()).toContain('pas terminée');
      expect(fr.message.toLowerCase()).toContain('non vérifié');
    });

    it('detects rate limiting (429 / over_email_send_rate_limit)', () => {
      const result = classifySignupEmailError(
        { code: 'over_email_send_rate_limit', status: 429, message: 'Email rate limit exceeded' },
        'en',
      );
      expect(result.kind).toBe('rate_limited');
      expect(result.canResend).toBe(true);
    });

    it('detects already registered accounts', () => {
      const byMsg = classifySignupEmailError({ message: 'User already registered' }, 'en');
      expect(byMsg.kind).toBe('already_registered');
      expect(byMsg.canResend).toBe(false);

      const byCode = classifySignupEmailError({ code: 'user_already_exists' }, 'fr');
      expect(byCode.kind).toBe('already_registered');
      expect(byCode.canResend).toBe(false);
    });

    it('detects invalid redirect URL errors', () => {
      const result = classifySignupEmailError(
        { message: 'Redirect URL is not allowed' },
        'en',
      );
      expect(result.kind).toBe('invalid_redirect');
      expect(result.canResend).toBe(false);
    });

    it('detects weak password and invalid email errors', () => {
      expect(classifySignupEmailError({ code: 'weak_password' }, 'en').kind).toBe('weak_password');
      expect(
        classifySignupEmailError({ message: 'Unable to validate email address: invalid format' }, 'en')
          .kind,
      ).toBe('invalid_email');
    });

    it('does not mislabel unrelated HTTP 500 errors as email delivery failures', () => {
      const result = classifySignupEmailError(
        { message: 'Database error saving new user', status: 500 },
        'en',
      );
      expect(result.kind).toBe('generic');
      expect(result.canResend).toBe(false);
      expect(result.message).toBe('Database error saving new user');
    });
  });

  describe('parseEmailVerificationCallback & stripAuthCallbackParams', () => {
    it('recognizes signup confirmation success without leaking tokens', () => {
      const result = parseEmailVerificationCallback(
        '',
        '#access_token=secret_tok&refresh_token=secret_ref&token_type=bearer&type=signup',
      );
      expect(result).toEqual({ status: 'verified' });
      expect(JSON.stringify(result)).not.toContain('secret_tok');
      expect(JSON.stringify(result)).not.toContain('secret_ref');
    });

    it('recognizes expired or invalid confirmation links from hash or search', () => {
      const result = parseEmailVerificationCallback(
        '',
        '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      );
      expect(result).toEqual({
        status: 'error',
        errorCode: 'otp_expired',
        errorDescription: 'Email link is invalid or has expired',
      });
    });

    it('ignores normal marketplace URLs and password recovery code links', () => {
      expect(parseEmailVerificationCallback('?city=yaounde', '')).toEqual({ status: 'none' });
      expect(parseEmailVerificationCallback('?code=pkce_code&type=recovery', '')).toEqual({
        status: 'none',
      });
    });

    it('strips auth tokens/error params while preserving unrelated marketplace params', () => {
      const cleaned = stripAuthCallbackParams(
        '?city=yaounde&error=access_denied&error_code=otp_expired',
        '#access_token=secret&refresh_token=ref&type=signup&section=top',
      );
      expect(cleaned.hadAuthParams).toBe(true);
      expect(cleaned.search).toBe('?city=yaounde');
      expect(cleaned.hash).toBe('#section=top');
    });
  });
});
