-- Migration: 202611260003_profiles_roles_agencies.sql
-- Purpose: Core user profiles, RBAC user_roles, agencies, agency_members, and user_preferences.

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  avatar_url TEXT,
  email CITEXT NOT NULL UNIQUE,
  phone_number TEXT CHECK (phone_number IS NULL OR phone_number ~ '^\+[1-9][0-9]{7,14}$'),
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  country_id UUID NOT NULL REFERENCES public.countries(id),
  region_id UUID REFERENCES public.regions(id),
  city_id UUID REFERENCES public.cities(id),
  preferred_language public.supported_language NOT NULL DEFAULT 'en',
  primary_account_category public.account_category NOT NULL DEFAULT 'regular_user',
  verification_status public.verification_status NOT NULL DEFAULT 'unverified',
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- Multi-role assignment table (never self-assigned for admin/super_admin)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_reason TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, role)
);

-- Real-estate agency business profiles supporting multi-member teams
CREATE TABLE IF NOT EXISTS public.agencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2 AND char_length(name) <= 140),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  registration_number TEXT,
  tax_identifier TEXT,
  logo_url TEXT,
  email CITEXT NOT NULL,
  phone_number TEXT NOT NULL CHECK (phone_number ~ '^\+[1-9][0-9]{7,14}$'),
  country_id UUID NOT NULL REFERENCES public.countries(id),
  region_id UUID REFERENCES public.regions(id),
  city_id UUID REFERENCES public.cities(id),
  address_line TEXT,
  description TEXT,
  verification_status public.verification_status NOT NULL DEFAULT 'pending',
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.agency_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role public.agency_member_role NOT NULL DEFAULT 'agent',
  status public.membership_status NOT NULL DEFAULT 'invited',
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (agency_id, user_id)
);

-- Per-user preferences including accessibility, localization, currency & mobile-money readiness
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  preferred_language public.supported_language NOT NULL DEFAULT 'en',
  preferred_currency CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
  low_bandwidth_mode BOOLEAN NOT NULL DEFAULT FALSE,
  push_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sms_notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_mobile_money_provider TEXT CHECK (
    preferred_mobile_money_provider IS NULL OR
    preferred_mobile_money_provider IN ('mtn_momo', 'orange_money')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_country_city ON public.profiles(country_id, city_id);
CREATE INDEX IF NOT EXISTS idx_profiles_category ON public.profiles(primary_account_category);
CREATE INDEX IF NOT EXISTS idx_profiles_active ON public.profiles(id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_roles_user_active ON public.user_roles(user_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_agencies_owner ON public.agencies(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_agencies_country_city ON public.agencies(country_id, city_id);
CREATE INDEX IF NOT EXISTS idx_agency_members_user ON public.agency_members(user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_agency_members_agency ON public.agency_members(agency_id) WHERE deleted_at IS NULL;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_user_roles_updated_at BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_agencies_updated_at BEFORE UPDATE ON public.agencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_agency_members_updated_at BEFORE UPDATE ON public.agency_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_user_preferences_updated_at BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
