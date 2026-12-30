import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  AdminForgotPasswordPage,
  AdminResetPasswordPage,
} from '../src/admin/components/AdminPasswordRecovery';
import { PublicAccountModal } from '../src/components/PublicAccountModal';
import {
  ADMIN_PASSWORD_RESET_REDIRECT_URL,
  buildAdminAuthPath,
  resolveAdminAuthRoute,
} from '../shared/navigation/navigationConfig';
import { resolveServeSurface } from '../shared/security/portalConfig';
import {
  loginSchema,
  registerSchema,
  validateForgotPasswordEmail,
  validateRegisterFields,
  validateResetPasswordFields,
  validateSignInFields,
} from '../shared/validation/cameroon';

async function startTempServer(
  app: ReturnType<typeof createApiApp>,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

describe('Authentication Form Validation, Independent Modes & Runtime Config', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('validates Sign In independently from Create Account rules', () => {
    // Empty inputs -> invalid with clear per-field messages
    const emptyEn = validateSignInFields({ email: '', password: '' }, 'en');
    expect(emptyEn.isValid).toBe(false);
    expect(emptyEn.errors.email).toBe('Email address is required.');
    expect(emptyEn.errors.password).toBe('Password is required.');

    // Invalid email
    const badEmail = validateSignInFields({ email: 'not-an-email', password: 'secret' }, 'en');
    expect(badEmail.isValid).toBe(false);
    expect(badEmail.errors.email).toBe('Please enter a valid email address.');
    expect(badEmail.errors.password).toBeUndefined();

    // Valid existing user credentials (even without uppercase/number creation constraints)
    const validSixChar = validateSignInFields(
      { email: '  buyer@rentcam.com ', password: 'secret' },
      'en',
    );
    expect(validSixChar.isValid).toBe(true);
    expect(validSixChar.normalizedEmail).toBe('buyer@rentcam.com');
    expect(validSixChar.errors).toEqual({});
    expect(loginSchema.safeParse({ email: 'buyer@rentcam.com', password: 'secret' }).success).toBe(
      true,
    );

    // French localization support
    const emptyFr = validateSignInFields({ email: 'bad', password: '' }, 'fr');
    expect(emptyFr.isValid).toBe(false);
    expect(emptyFr.errors.email).toContain('adresse e-mail valide');
    expect(emptyFr.errors.password).toContain('mot de passe');
  });

  it('validates Create Account fields dynamically with password checks and confirmation match', () => {
    const empty = validateRegisterFields(
      { fullName: '', email: '', password: '', confirmPassword: '' },
      'en',
    );
    expect(empty.isValid).toBe(false);
    expect(empty.errors.fullName).toBeDefined();
    expect(empty.errors.email).toBeDefined();
    expect(empty.errors.password).toBeDefined();
    expect(empty.errors.confirmPassword).toBeDefined();
    expect(empty.passwordChecks).toEqual({
      minLength: false,
      hasUppercase: false,
      hasNumber: false,
    });

    // Weak password missing uppercase and number
    const weakPassword = validateRegisterFields(
      {
        fullName: 'Jean Mbarga',
        email: 'jean@rentcam.com',
        password: 'password',
        confirmPassword: 'password',
      },
      'en',
    );
    expect(weakPassword.isValid).toBe(false);
    expect(weakPassword.passwordChecks).toEqual({
      minLength: true,
      hasUppercase: false,
      hasNumber: false,
    });
    expect(weakPassword.errors.password).toBe('Include at least one uppercase letter.');

    // Password mismatch
    const mismatch = validateRegisterFields(
      {
        fullName: 'Jean Mbarga',
        email: 'jean@rentcam.com',
        password: 'Password237',
        confirmPassword: 'Password238',
      },
      'en',
    );
    expect(mismatch.isValid).toBe(false);
    expect(mismatch.errors.confirmPassword).toBe('Passwords do not match.');
    expect(mismatch.errors.password).toBeUndefined();

    // Valid complete registration
    const valid = validateRegisterFields(
      {
        fullName: '  Jean Mbarga ',
        email: '  jean@rentcam.com ',
        password: 'Password237',
        confirmPassword: 'Password237',
      },
      'en',
    );
    expect(valid.isValid).toBe(true);
    expect(valid.errors).toEqual({});
    expect(valid.passwordChecks).toEqual({
      minLength: true,
      hasUppercase: true,
      hasNumber: true,
    });
    expect(valid.normalizedFullName).toBe('Jean Mbarga');
    expect(valid.normalizedEmail).toBe('jean@rentcam.com');
    expect(
      registerSchema.safeParse({
        fullName: valid.normalizedFullName,
        email: valid.normalizedEmail,
        password: 'Password237',
        confirmPassword: 'Password237',
        preferredLanguage: 'en',
      }).success,
    ).toBe(true);
  });

  it('validates forgot-password email cleanly', () => {
    expect(validateForgotPasswordEmail('', 'en').isValid).toBe(false);
    expect(validateForgotPasswordEmail('invalid', 'fr').isValid).toBe(false);
    expect(validateForgotPasswordEmail(' user@rentcam.com ', 'en')).toEqual({
      isValid: true,
      normalizedEmail: 'user@rentcam.com',
    });
  });

  it('serves safe public Supabase client config on /api/auth/public-config without exposing service role secrets', async () => {
    process.env.SUPABASE_URL = 'https://rentcam-project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'super-secret-service-role-token';
    process.env.SUPABASE_ANON_KEY = 'public-browser-anon-key';
    delete process.env.VITE_SUPABASE_ANON_KEY;

    const app = createApiApp();
    const srv = await startTempServer(app);
    try {
      const res = await fetch(`${srv.baseUrl}/api/auth/public-config`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = (await res.json()) as {
        configured: boolean;
        supabaseUrl: string;
        supabaseAnonKey: string;
      };
      expect(body).toEqual({
        configured: true,
        supabaseUrl: 'https://rentcam-project.supabase.co',
        supabaseAnonKey: 'public-browser-anon-key',
      });
      expect(JSON.stringify(body)).not.toContain('super-secret-service-role-token');
      expect(JSON.stringify(body)).not.toContain('SERVICE_ROLE');

      // When missing or invalid URL, returns configured: false safely
      process.env.SUPABASE_ANON_KEY = '';
      const unconfiguredRes = await fetch(`${srv.baseUrl}/api/auth/public-config`);
      expect(unconfiguredRes.status).toBe(200);
      expect(await unconfiguredRes.json()).toEqual({
        configured: false,
        supabaseUrl: '',
        supabaseAnonKey: '',
      });
    } finally {
      await srv.close();
    }
  });

  it('renders PublicAccountModal cleanly and prevents permanent config disabled locks across all auth components', () => {
    const publicHtml = renderToStaticMarkup(
      React.createElement(PublicAccountModal, {
        open: true,
        language: 'en',
        session: null,
        profile: null,
        roles: [],
        onClose: () => {},
        onSessionRefresh: async () => {},
      }),
    );
    expect(publicHtml).toContain('data-testid="public-sign-in-submit"');
    expect(publicHtml).toContain('Sign In');
    expect(publicHtml).toContain('Create Account');

    // Verify source files never re-introduce !isWebSupabaseConfigured into button disabled expressions
    for (const relPath of [
      'src/components/PublicAccountModal.tsx',
      'src/components/AdminConsole.tsx',
      'src/components/MobilePreview.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
      expect(src).not.toMatch(/disabled=\{[^}]*!isWebSupabaseConfigured/);
      expect(src).toContain('validateSignInFields');
    }

    // Verify PublicAccountModal & MobilePreview wire validateRegisterFields cleanly
    for (const relPath of [
      'src/components/PublicAccountModal.tsx',
      'src/components/MobilePreview.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
      expect(src).toContain('validateRegisterFields');
    }
  });

  it('validates admin password reset fields, routes, redirect URL, and UI components securely', () => {
    // Exact configured Cloudflare Pages admin reset redirect URL
    expect(ADMIN_PASSWORD_RESET_REDIRECT_URL).toBe(
      'https://rentcam-admin.pages.dev/reset-password',
    );

    // Route parsing & path building for standalone admin portal and dual-mode preview
    expect(resolveAdminAuthRoute('/')).toBe('signin');
    expect(resolveAdminAuthRoute('/admin')).toBe('signin');
    expect(resolveAdminAuthRoute('/forgot-password')).toBe('forgot-password');
    expect(resolveAdminAuthRoute('/admin/forgot-password/')).toBe('forgot-password');
    expect(resolveAdminAuthRoute('/reset-password')).toBe('reset-password');
    expect(resolveAdminAuthRoute('/admin/reset-password/')).toBe('reset-password');

    expect(buildAdminAuthPath('forgot-password', '/')).toBe('/forgot-password');
    expect(buildAdminAuthPath('reset-password', '/')).toBe('/reset-password');
    expect(buildAdminAuthPath('signin', '/reset-password')).toBe('/');
    expect(buildAdminAuthPath('forgot-password', '/admin')).toBe('/admin/forgot-password');
    expect(buildAdminAuthPath('reset-password', '/admin/forgot-password')).toBe('/admin/reset-password');
    expect(buildAdminAuthPath('signin', '/admin/reset-password')).toBe('/admin');

    // Portal surface check: standalone admin target serves /reset-password and /forgot-password
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/reset-password' })).toBe('admin');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/forgot-password' })).toBe('admin');
    expect(resolveServeSurface({ appTarget: 'dual', pathname: '/admin/reset-password' })).toBe('admin');
    expect(resolveServeSurface({ appTarget: 'dual', pathname: '/admin/forgot-password' })).toBe('admin');

    // Reset password validation rules
    const empty = validateResetPasswordFields({ password: '', confirmPassword: '' }, 'en');
    expect(empty.isValid).toBe(false);
    expect(empty.errors.password).toBe('New password is required.');
    expect(empty.errors.confirmPassword).toBe('Please confirm your new password.');

    const short = validateResetPasswordFields({ password: 'Ab1', confirmPassword: 'Ab1' }, 'en');
    expect(short.isValid).toBe(false);
    expect(short.passwordChecks.minLength).toBe(false);
    expect(short.errors.password).toBe('Password must be at least 8 characters.');

    const noUpper = validateResetPasswordFields(
      { password: 'password1', confirmPassword: 'password1' },
      'en',
    );
    expect(noUpper.isValid).toBe(false);
    expect(noUpper.passwordChecks.hasUppercase).toBe(false);

    const noNumber = validateResetPasswordFields(
      { password: 'PasswordA', confirmPassword: 'PasswordA' },
      'en',
    );
    expect(noNumber.isValid).toBe(false);
    expect(noNumber.passwordChecks.hasNumber).toBe(false);

    const mismatch = validateResetPasswordFields(
      { password: 'Password1', confirmPassword: 'Password2' },
      'fr',
    );
    expect(mismatch.isValid).toBe(false);
    expect(mismatch.passwordChecks.matchesConfirm).toBe(false);
    expect(mismatch.errors.confirmPassword).toContain('ne correspondent pas');

    const valid = validateResetPasswordFields(
      { password: 'StrongPassword237', confirmPassword: 'StrongPassword237' },
      'en',
    );
    expect(valid.isValid).toBe(true);
    expect(valid.errors).toEqual({});
    expect(valid.passwordChecks).toEqual({
      minLength: true,
      hasUppercase: true,
      hasNumber: true,
      matchesConfirm: true,
    });

    // SSR rendering checks for dedicated admin password recovery pages
    const forgotHtml = renderToStaticMarkup(
      React.createElement(AdminForgotPasswordPage, {
        language: 'en',
        onBackToSignIn: () => {},
      }),
    );
    expect(forgotHtml).toContain('data-testid="admin-forgot-password-submit"');
    expect(forgotHtml).toContain('Reset your password');

    const resetHtml = renderToStaticMarkup(
      React.createElement(AdminResetPasswordPage, {
        language: 'en',
        session: null,
        recoveryEventSeen: false,
        onOpenForgotPassword: () => {},
        onResetComplete: () => {},
        onBackToSignIn: () => {},
      }),
    );
    expect(resetHtml).toContain('Verifying your recovery link...');

    // Verify AdminConsole sign-in page wires Forgot Password? link & success banner cleanly
    const adminConsoleSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AdminConsole.tsx'),
      'utf-8',
    );
    expect(adminConsoleSrc).toContain('data-testid="admin-forgot-password-link"');
    expect(adminConsoleSrc).toContain('t.auth.forgotLink');
    expect(adminConsoleSrc).toContain('onOpenForgotPassword');
    expect(adminConsoleSrc).toContain('data-testid="admin-sign-in-notice"');

    // Verify recovery component uses Supabase Auth client directly without service-role secrets or permanent config locks
    const recoverySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/admin/components/AdminPasswordRecovery.tsx'),
      'utf-8',
    );
    expect(recoverySrc).toContain('resetPasswordForEmail');
    expect(recoverySrc).toContain('ADMIN_PASSWORD_RESET_REDIRECT_URL');
    expect(recoverySrc).toContain('updateUser({ password })');
    expect(recoverySrc).not.toContain('SERVICE_ROLE');
    expect(recoverySrc).not.toMatch(/disabled=\{[^}]*!isWebSupabaseConfigured/);
  });
});
