import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { AccountCategory, AppRole, SupportedLanguage, UserProfile } from '../../../shared/types/domain';
import { canSelfAssignCategory } from '../../../shared/security/rbac';
import {
  classifySignupEmailError,
  isDuplicateSignupResponse,
} from '../../../shared/validation/cameroon';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  roles: AppRole[];
  loading: boolean;
  configured: boolean;
  reduceMotion: boolean;
  postAuthRedirect: string | null;
  setPostAuthRedirect: (path: string | null) => void;
  consumePostAuthRedirect: () => string | null;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signUp: (params: {
    email: string;
    password: string;
    fullName: string;
    preferredLanguage: SupportedLanguage;
  }) => Promise<{ error?: string; needsEmailVerification?: boolean }>;
  signOut: () => Promise<void>;
  resendVerificationEmail: (
    email: string,
    preferredLanguage?: SupportedLanguage,
  ) => Promise<{ error?: string }>;
  sendPasswordResetEmail: (email: string) => Promise<{ error?: string }>;
  updatePassword: (newPassword: string) => Promise<{ error?: string }>;
  adoptAccountCategory: (category: AccountCategory) => Promise<{ error?: string }>;
  updateProfile: (payload: {
    fullName: string;
    phoneNumber: string;
    regionCode: string;
    citySlug: string;
    preferredLanguage: SupportedLanguage;
    onboardingCompleted?: boolean;
  }) => Promise<{ error?: string }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [postAuthRedirect, setPostAuthRedirect] = useState<string | null>(null);

  const consumePostAuthRedirect = useCallback(() => {
    const target = postAuthRedirect;
    if (target) setPostAuthRedirect(null);
    return target;
  }, [postAuthRedirect]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const hydrateUserState = useCallback(async (activeSession: Session | null) => {
    if (!supabase || !activeSession?.user) {
      setProfile(null);
      setRoles([]);
      return;
    }

    const uid = activeSession.user.id;
    const [{ data: profileRow, error: profileErr }, { data: roleRows, error: roleErr }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, avatar_url, email, phone_number, phone_verified, preferred_language, primary_account_category, verification_status, onboarding_completed, is_suspended, created_at, updated_at, countries(iso_code), regions(code), cities(slug)')
        .eq('id', uid)
        .maybeSingle(),
      supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', uid)
        .eq('is_active', true),
    ]);

    if (profileErr || roleErr) {
      setProfile(null);
      setRoles([]);
      return;
    }

    if (profileRow) {
      const countryRel = profileRow.countries as unknown as { iso_code?: string } | null;
      const regionRel = profileRow.regions as unknown as { code?: string } | null;
      const cityRel = profileRow.cities as unknown as { slug?: string } | null;

      setProfile({
        id: profileRow.id,
        fullName: profileRow.full_name,
        avatarUrl: profileRow.avatar_url,
        email: profileRow.email,
        phoneNumber: profileRow.phone_number,
        phoneVerified: profileRow.phone_verified,
        countryCode: countryRel?.iso_code ?? 'CM',
        regionCode: regionRel?.code ?? null,
        citySlug: cityRel?.slug ?? null,
        preferredLanguage: profileRow.preferred_language,
        primaryAccountCategory: profileRow.primary_account_category,
        verificationStatus: profileRow.verification_status,
        onboardingCompleted: profileRow.onboarding_completed,
        isSuspended: profileRow.is_suspended,
        createdAt: profileRow.created_at,
        updatedAt: profileRow.updated_at,
      });
    }

    setRoles((roleRows ?? []).map((r) => r.role as AppRole));
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await hydrateUserState(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      await hydrateUserState(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, [hydrateUserState]);

  const signIn = async (email: string, password: string) => {
    if (!supabase) return { error: 'Supabase is not configured in mobile environment.' };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return error ? { error: error.message } : {};
  };

  const signUp = async ({
    email,
    password,
    fullName,
    preferredLanguage,
  }: {
    email: string;
    password: string;
    fullName: string;
    preferredLanguage: SupportedLanguage;
  }) => {
    if (!supabase) return { error: 'Supabase is not configured in mobile environment.' };
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: 'rentcam://auth/callback',
          data: {
            full_name: fullName.trim(),
            preferred_language: preferredLanguage,
          },
        },
      });
      if (error) {
        return { error: classifySignupEmailError(error, preferredLanguage).message };
      }
      if (data.session) {
        return { needsEmailVerification: false };
      }
      if (isDuplicateSignupResponse(data)) {
        return {
          error: classifySignupEmailError({ code: 'user_already_exists' }, preferredLanguage).message,
        };
      }
      if (!data.user) {
        return {
          error:
            preferredLanguage === 'fr'
              ? 'Impossible de confirmer la création du compte. Veuillez réessayer.'
              : 'Unable to confirm account creation. Please try again.',
        };
      }
      return { needsEmailVerification: true };
    } catch (err) {
      return {
        error: classifySignupEmailError(
          err instanceof Error ? { message: err.message } : undefined,
          preferredLanguage,
        ).message,
      };
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setRoles([]);
  };

  const resendVerificationEmail = async (
    email: string,
    preferredLanguage: SupportedLanguage = 'en',
  ) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: 'rentcam://auth/callback' },
      });
      if (error) {
        return { error: classifySignupEmailError(error, preferredLanguage).message };
      }
      return {};
    } catch (err) {
      return {
        error: classifySignupEmailError(
          err instanceof Error ? { message: err.message } : undefined,
          preferredLanguage,
        ).message,
      };
    }
  };

  const sendPasswordResetEmail = async (email: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: 'rentcam://reset-password',
    });
    return error ? { error: error.message } : {};
  };

  const updatePassword = async (newPassword: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return error ? { error: error.message } : {};
  };

  const adoptAccountCategory = async (category: AccountCategory) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    if (!canSelfAssignCategory(category)) {
      return { error: 'Privileged roles cannot be selected on the client.' };
    }
    const { error } = await supabase.rpc('adopt_account_category', {
      target_category: category,
    });
    if (error) {
      const msg = /schema cache|could not find the table|relation .* does not exist/i.test(error.message)
        ? 'Database tables are not initialized yet. Run RENTCAM_COMPLETE_SCHEMA.sql in Supabase SQL Editor.'
        : error.message;
      return { error: msg };
    }
    await hydrateUserState(session);
    return {};
  };

  const updateProfile = async (payload: {
    fullName: string;
    phoneNumber: string;
    regionCode: string;
    citySlug: string;
    preferredLanguage: SupportedLanguage;
    onboardingCompleted?: boolean;
  }) => {
    if (!supabase || !session?.user) return { error: 'Authentication required.' };

    const [{ data: regionRow }, { data: cityRow }] = await Promise.all([
      supabase.from('regions').select('id').eq('code', payload.regionCode).maybeSingle(),
      supabase.from('cities').select('id').eq('slug', payload.citySlug).maybeSingle(),
    ]);

    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: payload.fullName.trim(),
        phone_number: payload.phoneNumber,
        region_id: regionRow?.id ?? null,
        city_id: cityRow?.id ?? null,
        preferred_language: payload.preferredLanguage,
        onboarding_completed: payload.onboardingCompleted ?? true,
      })
      .eq('id', session.user.id);

    if (error) {
      const msg = /schema cache|could not find the table|relation .* does not exist/i.test(error.message)
        ? 'Database tables are not initialized yet. Run RENTCAM_COMPLETE_SCHEMA.sql in Supabase SQL Editor.'
        : error.message;
      return { error: msg };
    }

    await supabase
      .from('user_preferences')
      .update({ preferred_language: payload.preferredLanguage })
      .eq('user_id', session.user.id);

    await hydrateUserState(session);
    return {};
  };

  const refreshProfile = async () => {
    await hydrateUserState(session);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        roles,
        loading,
        configured: isSupabaseConfigured,
        reduceMotion,
        postAuthRedirect,
        setPostAuthRedirect,
        consumePostAuthRedirect,
        signIn,
        signUp,
        signOut,
        resendVerificationEmail,
        sendPasswordResetEmail,
        updatePassword,
        adoptAccountCategory,
        updateProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
