-- ============================================================================
-- RENTCAM COMPLETE IDEMPOTENT DATABASE SCHEMA (Phases 1 - 8)
-- Generated from supabase/migrations/ (0001 - 0022)
-- Safe to run in Supabase SQL Editor. Includes auth.users backfill + schema reload.
-- ============================================================================
-- >>> BEGIN 202611260001_extensions_and_enums.sql
-- Migration: 202611260001_extensions_and_enums.sql
-- Purpose: Enable required PostgreSQL extensions, define strict domain enums,
-- and create shared timestamp update trigger function.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- Account categories supporting multi-role progression without duplicate accounts
DO $$ BEGIN
  CREATE TYPE public.account_category AS ENUM (
    'regular_user',
    'property_owner',
    'independent_agent',
    'real_estate_agency',
    'guesthouse_operator',
    'admin',
    'super_admin'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Granular authorization roles stored in user_roles
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM (
    'regular_user',
    'property_owner',
    'independent_agent',
    'real_estate_agency',
    'guesthouse_operator',
    'admin',
    'super_admin'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.verification_status AS ENUM (
    'unverified',
    'pending',
    'verified',
    'rejected',
    'suspended'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.supported_language AS ENUM ('en', 'fr');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.agency_member_role AS ENUM (
    'owner',
    'manager',
    'agent',
    'viewer'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.membership_status AS ENUM (
    'invited',
    'active',
    'suspended',
    'removed'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.audit_severity AS ENUM (
    'info',
    'warning',
    'critical'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Standard updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;
-- <<< END 202611260001_extensions_and_enums.sql

-- >>> BEGIN 202611260002_locations_cameroon_seed.sql
-- Migration: 202611260002_locations_cameroon_seed.sql
-- Purpose: Multi-country location and currency foundation starting with Cameroon (CM) and XAF.

CREATE TABLE IF NOT EXISTS public.currencies (
  code CHAR(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  minor_units SMALLINT NOT NULL DEFAULT 0 CHECK (minor_units >= 0 AND minor_units <= 4),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.countries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  iso_code CHAR(2) NOT NULL UNIQUE CHECK (iso_code ~ '^[A-Z]{2}$'),
  iso3_code CHAR(3) NOT NULL UNIQUE CHECK (iso3_code ~ '^[A-Z]{3}$'),
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  phone_dial_code TEXT NOT NULL CHECK (phone_dial_code ~ '^\+[0-9]{1,4}$'),
  phone_regex TEXT NOT NULL,
  default_currency CHAR(3) NOT NULL REFERENCES public.currencies(code),
  default_language public.supported_language NOT NULL DEFAULT 'fr',
  is_launch_market BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  capital_city TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_id, code)
);

CREATE TABLE IF NOT EXISTS public.cities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES public.regions(id) ON DELETE RESTRICT,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  slug TEXT NOT NULL,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  is_major_hub BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_regions_country ON public.regions(country_id);
CREATE INDEX IF NOT EXISTS idx_cities_country_region ON public.cities(country_id, region_id);
CREATE INDEX IF NOT EXISTS idx_cities_active ON public.cities(is_active) WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_currencies_updated_at ON public.currencies;
CREATE TRIGGER trg_currencies_updated_at BEFORE UPDATE ON public.currencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_countries_updated_at ON public.countries;
CREATE TRIGGER trg_countries_updated_at BEFORE UPDATE ON public.countries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_regions_updated_at ON public.regions;
CREATE TRIGGER trg_regions_updated_at BEFORE UPDATE ON public.regions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_cities_updated_at ON public.cities;
CREATE TRIGGER trg_cities_updated_at BEFORE UPDATE ON public.cities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed currencies (XAF active for Cameroon; pan-African expansion currencies prepared)
INSERT INTO public.currencies (code, name, symbol, minor_units, is_active) VALUES
  ('XAF', 'Central African CFA franc', 'FCFA', 0, TRUE),
  ('XOF', 'West African CFA franc', 'FCFA', 0, FALSE),
  ('NGN', 'Nigerian Naira', 'NGN', 2, FALSE),
  ('KES', 'Kenyan Shilling', 'KES', 2, FALSE),
  ('GHS', 'Ghanaian Cedi', 'GHS', 2, FALSE),
  ('USD', 'US Dollar', 'USD', 2, FALSE),
  ('EUR', 'Euro', 'EUR', 2, FALSE)
ON CONFLICT (code) DO NOTHING;

-- Seed Cameroon as active launch country + future expansion countries (inactive)
INSERT INTO public.countries (iso_code, iso3_code, name_en, name_fr, phone_dial_code, phone_regex, default_currency, default_language, is_launch_market, is_active) VALUES
  ('CM', 'CMR', 'Cameroon', 'Cameroun', '+237', '^\+237[26][0-9]{8}$', 'XAF', 'fr', TRUE, TRUE),
  ('CI', 'CIV', 'Ivory Coast', 'Cote d''Ivoire', '+225', '^\+225[0-9]{10}$', 'XOF', 'fr', FALSE, FALSE),
  ('SN', 'SEN', 'Senegal', 'Senegal', '+221', '^\+2217[0-9]{8}$', 'XOF', 'fr', FALSE, FALSE),
  ('GA', 'GAB', 'Gabon', 'Gabon', '+241', '^\+241[0-9]{8}$', 'XAF', 'fr', FALSE, FALSE),
  ('NG', 'NGA', 'Nigeria', 'Nigeria', '+234', '^\+234[789][01][0-9]{8}$', 'NGN', 'en', FALSE, FALSE)
ON CONFLICT (iso_code) DO NOTHING;

-- Seed all 10 Regions of Cameroon
WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM')
INSERT INTO public.regions (country_id, code, name_en, name_fr, capital_city)
SELECT cm.id, r.code, r.name_en, r.name_fr, r.capital
FROM cm, (VALUES
  ('AD', 'Adamawa', 'Adamaoua', 'Ngaoundere'),
  ('CE', 'Centre', 'Centre', 'Yaounde'),
  ('EN', 'Far North', 'Extreme-Nord', 'Maroua'),
  ('ES', 'East', 'Est', 'Bertoua'),
  ('LT', 'Littoral', 'Littoral', 'Douala'),
  ('NO', 'North', 'Nord', 'Garoua'),
  ('NW', 'North-West', 'Nord-Ouest', 'Bamenda'),
  ('OU', 'West', 'Ouest', 'Bafoussam'),
  ('SU', 'South', 'Sud', 'Ebolowa'),
  ('SW', 'South-West', 'Sud-Ouest', 'Buea')
) AS r(code, name_en, name_fr, capital)
ON CONFLICT (country_id, code) DO NOTHING;

-- Seed key Cameroon cities mapped to their regions
WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM'),
reg AS (SELECT id, code FROM public.regions WHERE country_id = (SELECT id FROM cm))
INSERT INTO public.cities (country_id, region_id, name_en, name_fr, slug, latitude, longitude, is_major_hub)
SELECT cm.id, reg.id, c.name_en, c.name_fr, c.slug, c.lat, c.lng, c.hub
FROM cm
CROSS JOIN (VALUES
  ('LT', 'Douala', 'Douala', 'douala', 4.051056, 9.767869, TRUE),
  ('CE', 'Yaounde', 'Yaounde', 'yaounde', 3.848033, 11.502075, TRUE),
  ('OU', 'Bafoussam', 'Bafoussam', 'bafoussam', 5.477750, 10.417590, TRUE),
  ('NW', 'Bamenda', 'Bamenda', 'bamenda', 5.963051, 10.159121, TRUE),
  ('SW', 'Buea', 'Buea', 'buea', 4.155966, 9.263224, TRUE),
  ('SW', 'Limbe', 'Limbe', 'limbe', 4.023560, 9.206070, TRUE),
  ('SU', 'Kribi', 'Kribi', 'kribi', 2.937250, 9.907650, TRUE),
  ('SU', 'Ebolowa', 'Ebolowa', 'ebolowa', 2.900000, 11.150000, FALSE),
  ('NO', 'Garoua', 'Garoua', 'garoua', 9.301430, 13.397710, TRUE),
  ('EN', 'Maroua', 'Maroua', 'maroua', 10.590950, 14.315930, TRUE),
  ('AD', 'Ngaoundere', 'Ngaoundere', 'ngaoundere', 7.316670, 13.583330, TRUE),
  ('ES', 'Bertoua', 'Bertoua', 'bertoua', 4.577280, 13.684590, FALSE),
  ('LT', 'Edea', 'Edea', 'edea', 3.800000, 10.133330, FALSE),
  ('OU', 'Dschang', 'Dschang', 'dschang', 5.443970, 10.053320, FALSE)
) AS c(reg_code, name_en, name_fr, slug, lat, lng, hub)
JOIN reg ON reg.code = c.reg_code
ON CONFLICT (country_id, slug) DO NOTHING;
-- <<< END 202611260002_locations_cameroon_seed.sql

-- >>> BEGIN 202611260003_profiles_roles_agencies.sql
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

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_user_roles_updated_at ON public.user_roles;
CREATE TRIGGER trg_user_roles_updated_at BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_agencies_updated_at ON public.agencies;
CREATE TRIGGER trg_agencies_updated_at BEFORE UPDATE ON public.agencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_agency_members_updated_at ON public.agency_members;
CREATE TRIGGER trg_agency_members_updated_at BEFORE UPDATE ON public.agency_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- <<< END 202611260003_profiles_roles_agencies.sql

-- >>> BEGIN 202611260004_future_marketplace_foundations_and_audit.sql
-- Migration: 202611260004_future_marketplace_foundations_and_audit.sql
-- Purpose: Immutable audit_logs plus future-compatible Phase 2+ relational anchors
-- (property_categories, payment_providers, and structural schema stubs with integer minor-unit money).

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role public.app_role,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  severity public.audit_severity NOT NULL DEFAULT 'info',
  ip_address INET,
  user_agent TEXT,
  previous_state JSONB,
  new_state JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON public.audit_logs(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- Phase 2+ Marketplace Category Foundation
CREATE TABLE IF NOT EXISTS public.property_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  listing_intent TEXT NOT NULL CHECK (listing_intent IN ('rent', 'short_stay', 'buy')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.property_categories (slug, name_en, name_fr, listing_intent, is_active, sort_order) VALUES
  ('residential-rent', 'Houses & Apartments to Rent', 'Maisons & Appartements a louer', 'rent', FALSE, 1),
  ('guesthouse-short-stay', 'Guesthouses & Short Stays', 'Maisons d''hotes & Courts sejours', 'short_stay', FALSE, 2),
  ('residential-buy', 'Houses to Buy', 'Maisons a acheter', 'buy', FALSE, 3),
  ('land-buy', 'Land for Sale', 'Terrains a vendre', 'buy', FALSE, 4),
  ('commercial-rent', 'Commercial Property to Rent', 'Locaux commerciaux a louer', 'rent', FALSE, 5),
  ('commercial-buy', 'Commercial Property to Buy', 'Locaux commerciaux a acheter', 'buy', FALSE, 6)
ON CONFLICT (slug) DO NOTHING;

-- Phase 2+ Cameroon Payment Provider Readiness (no live credentials stored in DB)
CREATE TABLE IF NOT EXISTS public.payment_providers (
  code TEXT PRIMARY KEY CHECK (code IN ('mtn_momo', 'orange_money', 'bank_transfer')),
  display_name TEXT NOT NULL,
  country_id UUID NOT NULL REFERENCES public.countries(id),
  currency_code CHAR(3) NOT NULL REFERENCES public.currencies(code),
  supports_collections BOOLEAN NOT NULL DEFAULT TRUE,
  supports_disbursements BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM')
INSERT INTO public.payment_providers (code, display_name, country_id, currency_code, is_active)
SELECT p.code, p.name, cm.id, 'XAF', FALSE
FROM cm, (VALUES
  ('mtn_momo', 'MTN Mobile Money (Cameroon)'),
  ('orange_money', 'Orange Money (Cameroon)')
) AS p(code, name)
ON CONFLICT (code) DO NOTHING;

-- Phase 2+ Future-compatible tables (empty in Phase 1; integer minor-unit money via BIGINT)
CREATE TABLE IF NOT EXISTS public.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  category_id UUID NOT NULL REFERENCES public.property_categories(id),
  country_id UUID NOT NULL REFERENCES public.countries(id),
  region_id UUID NOT NULL REFERENCES public.regions(id),
  city_id UUID NOT NULL REFERENCES public.cities(id),
  title TEXT NOT NULL,
  price_minor_units BIGINT NOT NULL CHECK (price_minor_units >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  moderation_status TEXT NOT NULL DEFAULT 'draft' CHECK (moderation_status IN ('draft', 'pending_review', 'approved', 'rejected', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.property_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.listing_moderations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  reviewer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK (decision IN ('pending', 'approved', 'rejected', 'changes_requested')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.guesthouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  country_id UUID NOT NULL REFERENCES public.countries(id),
  region_id UUID NOT NULL REFERENCES public.regions(id),
  city_id UUID NOT NULL REFERENCES public.cities(id),
  name TEXT NOT NULL,
  verification_status public.verification_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.room_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  nightly_rate_minor_units BIGINT NOT NULL CHECK (nightly_rate_minor_units >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE RESTRICT,
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE RESTRICT,
  total_minor_units BIGINT NOT NULL CHECK (total_minor_units >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  guesthouse_id UUID REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (property_id IS NOT NULL OR guesthouse_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  provider_code TEXT NOT NULL REFERENCES public.payment_providers(code),
  amount_minor_units BIGINT NOT NULL CHECK (amount_minor_units > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'pending', 'succeeded', 'failed', 'refunded')),
  external_reference TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscriber_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL,
  amount_minor_units BIGINT NOT NULL CHECK (amount_minor_units >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'active', 'past_due', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (subscriber_user_id IS NOT NULL OR agency_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_properties_location ON public.properties(country_id, region_id, city_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payments_payer ON public.payments(payer_user_id, created_at DESC);
-- <<< END 202611260004_future_marketplace_foundations_and_audit.sql

-- >>> BEGIN 202611260005_rls_policies_and_security_functions.sql
-- Migration: 202611260005_rls_policies_and_security_functions.sql
-- Purpose: Enable Row Level Security (RLS) on all tables, prevent privilege escalation,
-- enforce agency membership authorization, and auto-provision profiles on auth signup.

-- ============================================================================
-- 1. SECURITY DEFINER AUTHORIZATION HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_role(target_user_id UUID, required_role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role = required_role
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role IN ('admin', 'super_admin')
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role = 'super_admin'
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_member(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.status = 'active'
      AND am.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_admin(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.member_role IN ('owner', 'manager')
      AND am.status = 'active'
      AND am.deleted_at IS NULL
  );
$$;

-- ============================================================================
-- 2. AUTH SIGNUP PROVISIONING TRIGGER (Never grants admin/super_admin)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_cm_id UUID;
BEGIN
  SELECT id INTO default_cm_id
  FROM public.countries
  WHERE iso_code = 'CM'
  LIMIT 1;

  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    country_id,
    preferred_language,
    primary_account_category
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), ''),
    default_cm_id,
    CASE
      WHEN NEW.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
      ELSE 'en'::public.supported_language
    END,
    'regular_user'::public.account_category
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role, granted_reason)
  VALUES (NEW.id, 'regular_user', 'Initial registration default role')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_preferences (user_id, preferred_language, preferred_currency)
  VALUES (
    NEW.id,
    CASE
      WHEN NEW.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
      ELSE 'en'::public.supported_language
    END,
    'XAF'
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (
    NEW.id,
    'regular_user',
    'user.registered',
    'profiles',
    NEW.id,
    'info',
    jsonb_build_object('email', NEW.email)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 3. TRUSTED ACCOUNT CATEGORY UPGRADE & PROFILE PROTECTION TRIGGERS
-- ============================================================================

-- Prevent users from mutating protected profile columns directly via client UPDATE
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow trusted server/service_role or super_admin calls
  IF auth.role() = 'service_role' OR public.is_super_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
    RAISE EXCEPTION 'Unauthorized modification of verification_status';
  END IF;

  IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended THEN
    RAISE EXCEPTION 'Unauthorized modification of is_suspended';
  END IF;

  IF NEW.primary_account_category IN ('admin', 'super_admin')
     AND NEW.primary_account_category IS DISTINCT FROM OLD.primary_account_category THEN
    RAISE EXCEPTION 'Privilege escalation prohibited: cannot self-assign admin category';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_sensitive_columns();

-- Safe RPC for a regular user to adopt owner / agent / agency / guesthouse category
-- without needing a second account. Explicitly blocks admin/super_admin.
CREATE OR REPLACE FUNCTION public.adopt_account_category(target_category public.account_category)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_profile public.profiles;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF target_category IN ('admin', 'super_admin') THEN
    INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
    VALUES (uid, 'security.privilege_escalation_attempt', 'user_roles', uid, 'critical',
            jsonb_build_object('attempted_category', target_category::TEXT));
    RAISE EXCEPTION 'Administrator roles can only be assigned by a trusted server operation';
  END IF;

  INSERT INTO public.user_roles (user_id, role, granted_by, granted_reason)
  VALUES (uid, target_category::TEXT::public.app_role, uid, 'Self-service marketplace category selection')
  ON CONFLICT (user_id, role) DO UPDATE SET is_active = TRUE, updated_at = NOW();

  UPDATE public.profiles
  SET primary_account_category = target_category,
      updated_at = NOW()
  WHERE id = uid
  RETURNING * INTO updated_profile;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (uid, target_category::TEXT::public.app_role, 'profile.category_adopted', 'profiles', uid, 'info',
          jsonb_build_object('category', target_category::TEXT));

  RETURN updated_profile;
END;
$$;

-- ============================================================================
-- 4. ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- ============================================================================

ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_moderations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guesthouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 5. RLS POLICIES
-- ============================================================================

-- Reference location & currency tables: public read-only, admin write
DROP POLICY IF EXISTS "Public read currencies" ON public.currencies;
CREATE POLICY "Public read currencies" ON public.currencies FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read countries" ON public.countries;
CREATE POLICY "Public read countries" ON public.countries FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read regions" ON public.regions;
CREATE POLICY "Public read regions" ON public.regions FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read cities" ON public.cities;
CREATE POLICY "Public read cities" ON public.cities FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read property_categories" ON public.property_categories;
CREATE POLICY "Public read property_categories" ON public.property_categories FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Authenticated read payment_providers" ON public.payment_providers;
CREATE POLICY "Authenticated read payment_providers" ON public.payment_providers
  FOR SELECT TO authenticated USING (TRUE);

-- Profiles: strictly private to owner or verified admins (unauthenticated blocked)
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND deleted_at IS NULL)
  WITH CHECK (
    auth.uid() = id
    AND primary_account_category NOT IN ('admin', 'super_admin')
  );

DROP POLICY IF EXISTS "Admins manage profiles" ON public.profiles;
CREATE POLICY "Admins manage profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- User Roles: users can view own roles; only super_admin/service_role can grant/revoke
DROP POLICY IF EXISTS "Users view own roles" ON public.user_roles;
CREATE POLICY "Users view own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Super admins manage roles" ON public.user_roles;
CREATE POLICY "Super admins manage roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- User Preferences: strictly private to owner
DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_preferences;
CREATE POLICY "Users manage own preferences" ON public.user_preferences
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Agencies: members see their own agency; admins see all; verified creation by owner
DROP POLICY IF EXISTS "Agency members and admins read agencies" ON public.agencies;
CREATE POLICY "Agency members and admins read agencies" ON public.agencies
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR public.is_agency_member(id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Authenticated users create own agency" ON public.agencies;
CREATE POLICY "Authenticated users create own agency" ON public.agencies
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND verification_status = 'pending'
  );

DROP POLICY IF EXISTS "Agency admins update own agency" ON public.agencies;
CREATE POLICY "Agency admins update own agency" ON public.agencies
  FOR UPDATE TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.is_agency_admin(id, auth.uid())
    OR public.is_admin(auth.uid())
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    OR public.is_agency_admin(id, auth.uid())
    OR public.is_admin(auth.uid())
  );

-- Agency Members: authorized strictly by agency membership or admin
DROP POLICY IF EXISTS "Agency members read roster" ON public.agency_members;
CREATE POLICY "Agency members read roster" ON public.agency_members
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      user_id = auth.uid()
      OR public.is_agency_member(agency_id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Agency admins manage roster" ON public.agency_members;
CREATE POLICY "Agency admins manage roster" ON public.agency_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_agency_admin(agency_id, auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.agencies a
      WHERE a.id = agency_id AND a.owner_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Agency admins update roster" ON public.agency_members;
CREATE POLICY "Agency admins update roster" ON public.agency_members
  FOR UPDATE TO authenticated
  USING (public.is_agency_admin(agency_id, auth.uid()) OR public.is_admin(auth.uid()))
  WITH CHECK (public.is_agency_admin(agency_id, auth.uid()) OR public.is_admin(auth.uid()));

-- Audit Logs: admin read-only, no client update/delete
DROP POLICY IF EXISTS "Admins read audit logs" ON public.audit_logs;
CREATE POLICY "Admins read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- Phase 2+ Tables: locked down by default until Phase 2 activation
DROP POLICY IF EXISTS "Owners and admins access draft properties" ON public.properties;
CREATE POLICY "Owners and admins access draft properties" ON public.properties
  FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Owners and admins access property media" ON public.property_media;
CREATE POLICY "Owners and admins access property media" ON public.property_media
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_id AND (p.owner_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Admins read listing moderations" ON public.listing_moderations;
CREATE POLICY "Admins read listing moderations" ON public.listing_moderations
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Operators and admins read guesthouses" ON public.guesthouses;
CREATE POLICY "Operators and admins read guesthouses" ON public.guesthouses
  FOR SELECT TO authenticated
  USING (operator_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Operators and admins read room types" ON public.room_types;
CREATE POLICY "Operators and admins read room types" ON public.room_types
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.guesthouses g
      WHERE g.id = guesthouse_id AND (g.operator_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Guests and admins read reservations" ON public.reservations;
CREATE POLICY "Guests and admins read reservations" ON public.reservations
  FOR SELECT TO authenticated
  USING (guest_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Participants read enquiries" ON public.enquiries;
CREATE POLICY "Participants read enquiries" ON public.enquiries
  FOR SELECT TO authenticated
  USING (sender_user_id = auth.uid() OR recipient_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Participants read messages" ON public.messages;
CREATE POLICY "Participants read messages" ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.enquiries e
      WHERE e.id = enquiry_id
        AND (e.sender_user_id = auth.uid() OR e.recipient_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Authors and admins read reviews" ON public.reviews;
CREATE POLICY "Authors and admins read reviews" ON public.reviews
  FOR SELECT TO authenticated
  USING (author_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Payers and admins read payments" ON public.payments;
CREATE POLICY "Payers and admins read payments" ON public.payments
  FOR SELECT TO authenticated
  USING (payer_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Subscribers and admins read subscriptions" ON public.subscriptions;
CREATE POLICY "Subscribers and admins read subscriptions" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (subscriber_user_id = auth.uid() OR public.is_admin(auth.uid()));
-- <<< END 202611260005_rls_policies_and_security_functions.sql

-- >>> BEGIN 202611260006_storage_buckets_and_policies.sql
-- Migration: 202611260006_storage_buckets_and_policies.sql
-- Purpose: Configure private/scoped Supabase Storage buckets for profile avatars and agency logos.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', FALSE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('agency-assets', 'agency-assets', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Users may read/upload/update only within their own user-ID folder: avatars/{auth.uid()}/*
DROP POLICY IF EXISTS "Users access own avatar folder" ON storage.objects;
CREATE POLICY "Users access own avatar folder"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
)
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

-- Agency admins may manage assets within agency-assets/{agency_id}/*
DROP POLICY IF EXISTS "Agency admins manage agency assets" ON storage.objects;
CREATE POLICY "Agency admins manage agency assets"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'agency-assets'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
)
WITH CHECK (
  bucket_id = 'agency-assets'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
);
-- <<< END 202611260006_storage_buckets_and_policies.sql

-- >>> BEGIN 202611280007_phase2_marketplace_schema.sql
-- Migration: 202611280007_phase2_marketplace_schema.sql
-- Purpose: Extend Phase 1 tables (properties, property_categories, enquiries) and create
-- Phase 2 marketplace tables (property_subcategories, property_images, amenities,
-- property_amenities, property_locations, saved_properties, recently_viewed_properties,
-- property_reports) with PostgreSQL search indexing and integer minor-unit money.

-- ============================================================================
-- 1. EXTEND PROPERTY CATEGORIES & ADD SUBCATEGORIES
-- ============================================================================

ALTER TABLE public.property_categories
  ADD COLUMN IF NOT EXISTS description_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_fr TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS icon_name TEXT NOT NULL DEFAULT 'home';

UPDATE public.property_categories
SET is_active = TRUE,
    description_en = CASE slug
      WHEN 'residential-rent' THEN 'Long-term houses, apartments, studios, villas, and duplexes.'
      WHEN 'guesthouse-short-stay' THEN 'Inspected guesthouses, furnished suites, and short-term stays.'
      WHEN 'residential-buy' THEN 'Residential homes, apartments, villas, and investment buildings.'
      WHEN 'land-buy' THEN 'Residential, commercial, agricultural, and development plots.'
      WHEN 'commercial-rent' THEN 'Shops, offices, warehouses, and business premises for rent.'
      WHEN 'commercial-buy' THEN 'Commercial buildings, offices, and retail assets for purchase.'
      ELSE description_en
    END,
    description_fr = CASE slug
      WHEN 'residential-rent' THEN 'Maisons, appartements, studios, villas et duplex longue duree.'
      WHEN 'guesthouse-short-stay' THEN 'Maisons d''hotes, residences meublees et courts sejours.'
      WHEN 'residential-buy' THEN 'Maisons, appartements, villas et immeubles residentiels.'
      WHEN 'land-buy' THEN 'Terrains residentiels, commerciaux, agricoles et a batir.'
      WHEN 'commercial-rent' THEN 'Boutiques, bureaux, entrepots et locaux professionnels.'
      WHEN 'commercial-buy' THEN 'Immeubles commerciaux, bureaux et locaux a acheter.'
      ELSE description_fr
    END,
    icon_name = CASE slug
      WHEN 'residential-rent' THEN 'home'
      WHEN 'guesthouse-short-stay' THEN 'hotel'
      WHEN 'residential-buy' THEN 'key'
      WHEN 'land-buy' THEN 'map'
      WHEN 'commercial-rent' THEN 'building'
      WHEN 'commercial-buy' THEN 'briefcase'
      ELSE 'home'
    END;

CREATE TABLE IF NOT EXISTS public.property_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_slug TEXT NOT NULL REFERENCES public.property_categories(slug) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_slug, slug)
);

INSERT INTO public.property_subcategories (category_slug, slug, name_en, name_fr, sort_order) VALUES
  -- Residential Rentals (9)
  ('residential-rent', 'house', 'Houses', 'Maisons', 1),
  ('residential-rent', 'apartment', 'Apartments', 'Appartements', 2),
  ('residential-rent', 'studio', 'Studios', 'Studios', 3),
  ('residential-rent', 'bedsitter', 'Bedsitters', 'Chambres modernes', 4),
  ('residential-rent', 'villa', 'Villas', 'Villas', 5),
  ('residential-rent', 'duplex', 'Duplexes', 'Duplex', 6),
  ('residential-rent', 'shared_accommodation', 'Shared accommodation', 'Colocation', 7),
  ('residential-rent', 'furnished_apartment', 'Furnished apartments', 'Appartements meubles', 8),
  ('residential-rent', 'unfurnished_apartment', 'Unfurnished apartments', 'Appartements non meubles', 9),
  -- Guesthouses & Short Stays (6)
  ('guesthouse-short-stay', 'guesthouse', 'Guesthouses', 'Maisons d''hotes', 1),
  ('guesthouse-short-stay', 'hotel_room', 'Hotel rooms', 'Chambres d''hotel', 2),
  ('guesthouse-short-stay', 'furnished_apartment', 'Furnished apartments', 'Appartements meubles', 3),
  ('guesthouse-short-stay', 'holiday_home', 'Holiday homes', 'Maisons de vacances', 4),
  ('guesthouse-short-stay', 'serviced_apartment', 'Serviced apartments', 'Residences hotelières', 5),
  ('guesthouse-short-stay', 'short_term_villa', 'Short-term villas', 'Villas court sejour', 6),
  -- Properties for Sale (6)
  ('residential-buy', 'house', 'Houses', 'Maisons', 1),
  ('residential-buy', 'apartment', 'Apartments', 'Appartements', 2),
  ('residential-buy', 'villa', 'Villas', 'Villas', 3),
  ('residential-buy', 'duplex', 'Duplexes', 'Duplex', 4),
  ('residential-buy', 'residential_building', 'Residential buildings', 'Immeubles residentiels', 5),
  ('residential-buy', 'investment_property', 'Investment properties', 'Biens d''investissement', 6),
  -- Land for Sale (4)
  ('land-buy', 'residential_plot', 'Residential plots', 'Terrains residentiels', 1),
  ('land-buy', 'commercial_plot', 'Commercial plots', 'Terrains commerciaux', 2),
  ('land-buy', 'agricultural_land', 'Agricultural land', 'Terrains agricoles', 3),
  ('land-buy', 'development_land', 'Development land', 'Terrains a lotir', 4),
  -- Commercial Rent (5)
  ('commercial-rent', 'shop', 'Shops', 'Boutiques', 1),
  ('commercial-rent', 'office', 'Offices', 'Bureaux', 2),
  ('commercial-rent', 'warehouse', 'Warehouses', 'Entrepots', 3),
  ('commercial-rent', 'commercial_building', 'Commercial buildings', 'Immeubles commerciaux', 4),
  ('commercial-rent', 'business_premises', 'Business premises', 'Locaux d''activite', 5),
  -- Commercial Buy (5)
  ('commercial-buy', 'shop', 'Shops', 'Boutiques', 1),
  ('commercial-buy', 'office', 'Offices', 'Bureaux', 2),
  ('commercial-buy', 'warehouse', 'Warehouses', 'Entrepots', 3),
  ('commercial-buy', 'commercial_building', 'Commercial buildings', 'Immeubles commerciaux', 4),
  ('commercial-buy', 'business_premises', 'Business premises', 'Locaux d''activite', 5)
ON CONFLICT (category_slug, slug) DO NOTHING;

-- ============================================================================
-- 2. EXTEND PROPERTIES TABLE WITH PHASE 2 MARKETPLACE COLUMNS & SEARCH INDEXES
-- ============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS property_type TEXT NOT NULL DEFAULT 'house',
  ADD COLUMN IF NOT EXISTS listing_type TEXT NOT NULL DEFAULT 'rent'
    CHECK (listing_type IN ('rent', 'short_stay', 'buy')),
  ADD COLUMN IF NOT EXISTS rental_period TEXT
    CHECK (rental_period IS NULL OR rental_period IN ('daily', 'weekly', 'monthly', 'yearly')),
  ADD COLUMN IF NOT EXISTS neighbourhood TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS bedrooms SMALLINT CHECK (bedrooms IS NULL OR bedrooms >= 0),
  ADD COLUMN IF NOT EXISTS bathrooms SMALLINT CHECK (bathrooms IS NULL OR bathrooms >= 0),
  ADD COLUMN IF NOT EXISTS toilets SMALLINT CHECK (toilets IS NULL OR toilets >= 0),
  ADD COLUMN IF NOT EXISTS land_size_sqm NUMERIC(12, 2) CHECK (land_size_sqm IS NULL OR land_size_sqm >= 0),
  ADD COLUMN IF NOT EXISTS building_size_sqm NUMERIC(12, 2) CHECK (building_size_sqm IS NULL OR building_size_sqm >= 0),
  ADD COLUMN IF NOT EXISTS furnished_status TEXT NOT NULL DEFAULT 'unfurnished'
    CHECK (furnished_status IN ('furnished', 'semi_furnished', 'unfurnished', 'not_applicable')),
  ADD COLUMN IF NOT EXISTS availability_status TEXT NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'unavailable', 'rented', 'sold', 'suspended')),
  ADD COLUMN IF NOT EXISTS featured_status BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS guesthouse_max_guests SMALLINT CHECK (guesthouse_max_guests IS NULL OR guesthouse_max_guests > 0),
  ADD COLUMN IF NOT EXISTS guesthouse_rooms_count SMALLINT CHECK (guesthouse_rooms_count IS NULL OR guesthouse_rooms_count > 0),
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

-- Generated full-text search vector across title, description, neighbourhood, and property_type
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS search_vector TSVECTOR
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', COALESCE(title, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(neighbourhood, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(property_type, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(description, '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_properties_public_discovery
  ON public.properties (moderation_status, availability_status, category_id, city_id, price_minor_units)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_featured
  ON public.properties (featured_status, published_at DESC)
  WHERE deleted_at IS NULL AND moderation_status = 'approved' AND availability_status = 'available';

CREATE INDEX IF NOT EXISTS idx_properties_owner
  ON public.properties (owner_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_agency
  ON public.properties (agency_id, created_at DESC)
  WHERE deleted_at IS NULL AND agency_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_search_vector
  ON public.properties USING GIN (search_vector);

DROP TRIGGER IF EXISTS trg_properties_updated_at ON public.properties;
CREATE TRIGGER trg_properties_updated_at BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. PROPERTY IMAGES, AMENITIES, LOCATIONS, SAVED, RECENTLY VIEWED & REPORTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.property_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  public_url TEXT,
  caption TEXT,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_images_property
  ON public.property_images (property_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS public.amenities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  category_scope TEXT NOT NULL DEFAULT 'all'
    CHECK (category_scope IN ('all', 'residential', 'guesthouse', 'land', 'commercial')),
  icon_name TEXT NOT NULL DEFAULT 'check',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.amenities (slug, name_en, name_fr, category_scope, icon_name) VALUES
  ('backup_generator', 'Backup Generator', 'Groupe electrogene', 'all', 'zap'),
  ('borehole_water', 'Borehole / Water Tank', 'Forage / Reserve d''eau', 'all', 'droplets'),
  ('air_conditioning', 'Air Conditioning', 'Climatisation', 'residential', 'wind'),
  ('wifi', 'High-Speed Wi-Fi', 'Wi-Fi haut debit', 'guesthouse', 'wifi'),
  ('security_guard', '24/7 Security Guard', 'Gardiennage 24/7', 'all', 'shield'),
  ('parking', 'Private Parking', 'Parking prive', 'all', 'car'),
  ('swimming_pool', 'Swimming Pool', 'Piscine', 'residential', 'waves'),
  ('balcony', 'Balcony / Terrace', 'Balcon / Terrasse', 'residential', 'sun'),
  ('equipped_kitchen', 'Equipped Kitchen', 'Cuisine equipee', 'residential', 'utensils'),
  ('paved_access', 'Paved Road Access', 'Acces bitume', 'all', 'route'),
  ('land_title', 'Registered Land Title (Titre Foncier)', 'Titre Foncier', 'land', 'file-check'),
  ('fiber_ready', 'Fiber Optic Ready', 'Fibre optique disponible', 'commercial', 'network')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.property_amenities (
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  amenity_id UUID NOT NULL REFERENCES public.amenities(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (property_id, amenity_id)
);

CREATE TABLE IF NOT EXISTS public.property_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES public.regions(id) ON DELETE RESTRICT,
  city_id UUID NOT NULL REFERENCES public.cities(id) ON DELETE RESTRICT,
  neighbourhood_name TEXT NOT NULL,
  slug TEXT NOT NULL,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (city_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_property_locations_city
  ON public.property_locations (city_id, is_popular) WHERE is_active = TRUE;

-- Seed authentic Cameroon neighbourhoods mapped to seeded cities
WITH c AS (SELECT id, country_id, region_id, slug FROM public.cities)
INSERT INTO public.property_locations (country_id, region_id, city_id, neighbourhood_name, slug, is_popular)
SELECT c.country_id, c.region_id, c.id, n.name, n.slug, n.popular
FROM c
JOIN (VALUES
  ('yaounde', 'Bastos', 'bastos', TRUE),
  ('yaounde', 'Golf', 'golf', TRUE),
  ('yaounde', 'Odza', 'odza', TRUE),
  ('yaounde', 'Omnisports', 'omnisports', TRUE),
  ('yaounde', 'Nlongkak', 'nlongkak', FALSE),
  ('douala', 'Bonapriso', 'bonapriso', TRUE),
  ('douala', 'Bonanjo', 'bonanjo', TRUE),
  ('douala', 'Akwa', 'akwa', TRUE),
  ('douala', 'Makepe', 'makepe', TRUE),
  ('douala', 'Logpom', 'logpom', FALSE),
  ('buea', 'Molyko', 'molyko', TRUE),
  ('buea', 'GRA Buea', 'gra-buea', TRUE),
  ('limbe', 'Down Beach', 'down-beach', TRUE),
  ('limbe', 'Mile 4', 'mile-4', FALSE),
  ('kribi', 'Mpangou', 'mpangou', TRUE),
  ('kribi', 'Ngoye', 'ngoye', TRUE),
  ('bamenda', 'Up Station', 'up-station', TRUE),
  ('bafoussam', 'Tamdja', 'tamdja', TRUE)
) AS n(city_slug, name, slug, popular)
  ON c.slug = n.city_slug
ON CONFLICT (city_id, slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.saved_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_properties_user
  ON public.saved_properties (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.recently_viewed_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_recently_viewed_user
  ON public.recently_viewed_properties (user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS public.property_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('inaccurate_info', 'suspected_fraud', 'already_taken', 'inappropriate_content', 'other')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Extend enquiries table from Phase 1 for Phase 2 Property Details contact/viewing/enquiry actions
ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS enquiry_type TEXT NOT NULL DEFAULT 'general'
    CHECK (enquiry_type IN ('general', 'rental', 'purchase', 'viewing', 'guesthouse_request')),
  ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '';

-- Storage bucket for property listing photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('property-images', 'property-images', TRUE, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_property_subcategories_updated_at ON public.property_subcategories;
CREATE TRIGGER trg_property_subcategories_updated_at BEFORE UPDATE ON public.property_subcategories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_property_images_updated_at ON public.property_images;
CREATE TRIGGER trg_property_images_updated_at BEFORE UPDATE ON public.property_images
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_property_locations_updated_at ON public.property_locations;
CREATE TRIGGER trg_property_locations_updated_at BEFORE UPDATE ON public.property_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_property_reports_updated_at ON public.property_reports;
CREATE TRIGGER trg_property_reports_updated_at BEFORE UPDATE ON public.property_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- <<< END 202611280007_phase2_marketplace_schema.sql

-- >>> BEGIN 202611280008_phase2_rls_and_moderation_security.sql
-- Migration: 202611280008_phase2_rls_and_moderation_security.sql
-- Purpose: Enforce Phase 2 Row Level Security across properties, images, amenities,
-- locations, saved_properties, recently_viewed_properties, reports, and enquiries.
-- Ensures pending, rejected, suspended, and expired listings NEVER leak publicly,
-- and prevents non-admins from altering moderation_status or featured_status.

-- ============================================================================
-- 1. ENABLE RLS ON ALL NEW PHASE 2 TABLES
-- ============================================================================

ALTER TABLE public.property_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amenities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_amenities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recently_viewed_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_reports ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. HELPER FUNCTION FOR PUBLIC VISIBILITY & PROPERTY OWNERSHIP
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_property_publicly_visible(target_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id = target_property_id
      AND p.deleted_at IS NULL
      AND p.moderation_status = 'approved'
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_property(target_property_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id = target_property_id
      AND p.deleted_at IS NULL
      AND (
        p.owner_user_id = target_user_id
        OR (p.agency_id IS NOT NULL AND public.is_agency_member(p.agency_id, target_user_id))
        OR public.is_admin(target_user_id)
      )
  );
$$;

-- ============================================================================
-- 3. MODERATION & FEATURED STATUS PROTECTION TRIGGER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_property_moderation_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.moderation_status NOT IN ('draft', 'pending_review') THEN
      RAISE EXCEPTION 'Clients cannot publish properties directly; listings require admin approval';
    END IF;
    IF NEW.featured_status IS TRUE THEN
      RAISE EXCEPTION 'Clients cannot set featured_status';
    END IF;
    NEW.published_at := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
       AND NEW.moderation_status NOT IN ('draft', 'pending_review', 'archived') THEN
      RAISE EXCEPTION 'Unauthorized modification of moderation_status';
    END IF;
    IF NEW.featured_status IS DISTINCT FROM OLD.featured_status THEN
      RAISE EXCEPTION 'Unauthorized modification of featured_status';
    END IF;
    IF NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Unauthorized modification of published_at';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_property_moderation_columns ON public.properties;
CREATE TRIGGER trg_guard_property_moderation_columns
  BEFORE INSERT OR UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.guard_property_moderation_columns();

-- Trusted admin moderation functions
CREATE OR REPLACE FUNCTION public.moderate_property_listing(
  target_property_id UUID,
  decision TEXT,
  moderation_notes TEXT DEFAULT NULL,
  set_featured BOOLEAN DEFAULT NULL
)
RETURNS public.properties
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_row public.properties;
  next_mod_status TEXT;
BEGIN
  IF uid IS NULL OR NOT public.is_admin(uid) THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required';
  END IF;

  IF decision NOT IN ('approved', 'rejected', 'changes_requested') THEN
    RAISE EXCEPTION 'Invalid moderation decision';
  END IF;

  next_mod_status := CASE
    WHEN decision = 'approved' THEN 'approved'
    WHEN decision = 'rejected' THEN 'rejected'
    ELSE 'pending_review'
  END;

  UPDATE public.properties
  SET moderation_status = next_mod_status,
      published_at = CASE WHEN decision = 'approved' AND published_at IS NULL THEN NOW() ELSE published_at END,
      featured_status = COALESCE(set_featured, featured_status),
      updated_at = NOW()
  WHERE id = target_property_id
  RETURNING * INTO updated_row;

  IF updated_row.id IS NULL THEN
    RAISE EXCEPTION 'Property not found';
  END IF;

  INSERT INTO public.listing_moderations (property_id, reviewer_user_id, decision, notes)
  VALUES (target_property_id, uid, decision, moderation_notes);

  INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
  VALUES (
    uid,
    'listing.moderated',
    'properties',
    target_property_id,
    'info',
    jsonb_build_object('decision', decision, 'featured', updated_row.featured_status)
  );

  RETURN updated_row;
END;
$$;

-- ============================================================================
-- 4. PROPERTIES & RELATED RLS POLICIES
-- ============================================================================

DROP POLICY IF EXISTS "Owners and admins access draft properties" ON public.properties;
DROP POLICY IF EXISTS "Owners and admins access property media" ON public.property_media;

-- Public approved + available + non-expired listings visible to anon & authenticated
DROP POLICY IF EXISTS "Public read approved available listings" ON public.properties;
CREATE POLICY "Public read approved available listings" ON public.properties
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND moderation_status = 'approved'
    AND availability_status = 'available'
    AND (expires_at IS NULL OR expires_at > NOW())
  );

-- Owners, agency members, and admins can read their own or agency properties in any status
DROP POLICY IF EXISTS "Owners agency members and admins read private listings" ON public.properties;
CREATE POLICY "Owners agency members and admins read private listings" ON public.properties
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

-- Authenticated owners or agency members can create listings (draft or pending_review only)
DROP POLICY IF EXISTS "Owners and agency members insert listings" ON public.properties;
CREATE POLICY "Owners and agency members insert listings" ON public.properties
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND (agency_id IS NULL OR public.is_agency_member(agency_id, auth.uid()))
    AND moderation_status IN ('draft', 'pending_review')
    AND featured_status = FALSE
  );

-- Owners, agency admins, and platform admins can update properties (trigger guards moderation fields)
DROP POLICY IF EXISTS "Owners agency admins and admins update listings" ON public.properties;
CREATE POLICY "Owners agency admins and admins update listings" ON public.properties
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_admin(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    OR (agency_id IS NOT NULL AND public.is_agency_admin(agency_id, auth.uid()))
    OR public.is_admin(auth.uid())
  );

-- Subcategories, amenities, locations: public read, admin manage
DROP POLICY IF EXISTS "Public read subcategories" ON public.property_subcategories;
CREATE POLICY "Public read subcategories" ON public.property_subcategories FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read amenities" ON public.amenities;
CREATE POLICY "Public read amenities" ON public.amenities FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Public read property_locations" ON public.property_locations;
CREATE POLICY "Public read property_locations" ON public.property_locations FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Admins manage regions" ON public.regions;
CREATE POLICY "Admins manage regions" ON public.regions
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins manage cities" ON public.cities;
CREATE POLICY "Admins manage cities" ON public.cities
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins manage property_locations" ON public.property_locations;
CREATE POLICY "Admins manage property_locations" ON public.property_locations
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Property images & amenities follow parent property visibility/management rules
DROP POLICY IF EXISTS "Public read approved property images" ON public.property_images;
CREATE POLICY "Public read approved property images" ON public.property_images
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers write property images" ON public.property_images;
CREATE POLICY "Managers write property images" ON public.property_images
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Public read approved property media" ON public.property_media;
CREATE POLICY "Public read approved property media" ON public.property_media
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Public read approved property amenities" ON public.property_amenities;
CREATE POLICY "Public read approved property amenities" ON public.property_amenities
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers write property amenities" ON public.property_amenities;
CREATE POLICY "Managers write property amenities" ON public.property_amenities
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

-- Saved properties: strictly private to authenticated user
DROP POLICY IF EXISTS "Users read own saved properties" ON public.saved_properties;
CREATE POLICY "Users read own saved properties" ON public.saved_properties
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own saved properties" ON public.saved_properties;
CREATE POLICY "Users insert own saved properties" ON public.saved_properties
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_property_publicly_visible(property_id));

DROP POLICY IF EXISTS "Users delete own saved properties" ON public.saved_properties;
CREATE POLICY "Users delete own saved properties" ON public.saved_properties
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Recently viewed properties: strictly private to authenticated user
DROP POLICY IF EXISTS "Users manage own recently viewed" ON public.recently_viewed_properties;
CREATE POLICY "Users manage own recently viewed" ON public.recently_viewed_properties
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND public.is_property_publicly_visible(property_id));

-- Property reports: authenticated reporters can create and view their own; admins read/manage all
DROP POLICY IF EXISTS "Users submit property reports" ON public.property_reports;
CREATE POLICY "Users submit property reports" ON public.property_reports
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_user_id AND public.is_property_publicly_visible(property_id));

DROP POLICY IF EXISTS "Reporters and admins read property reports" ON public.property_reports;
CREATE POLICY "Reporters and admins read property reports" ON public.property_reports
  FOR SELECT TO authenticated
  USING (reporter_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins update property reports" ON public.property_reports;
CREATE POLICY "Admins update property reports" ON public.property_reports
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Allow authenticated users to submit enquiries on publicly visible properties
DROP POLICY IF EXISTS "Authenticated users create enquiries" ON public.enquiries;
CREATE POLICY "Authenticated users create enquiries" ON public.enquiries
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND sender_user_id <> recipient_user_id
    AND public.is_property_publicly_visible(property_id)
  );

-- Storage policies for property-images/{user_id}/{property_id}/*
DROP POLICY IF EXISTS "Authenticated upload property images" ON storage.objects;
CREATE POLICY "Authenticated upload property images"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-images'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

DROP POLICY IF EXISTS "Owners delete own property images" ON storage.objects;
CREATE POLICY "Owners delete own property images"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'property-images'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);
-- <<< END 202611280008_phase2_rls_and_moderation_security.sql

-- >>> BEGIN 202611280009_phase3_listing_management_schema.sql
-- Migration: 202611280009_phase3_listing_management_schema.sql
-- Purpose: Phase 3 Property Submission, Owner Dashboard, Agency Listing Management,
-- Drafts, Status History, Submissions, In-App Notifications, and Private Storage Buckets.

-- ============================================================================
-- 1. EXTEND PROPERTIES LIFECYCLE & PHASE 3 DYNAMIC CATEGORY FIELDS
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'properties'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%moderation_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.properties DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.properties
  ADD CONSTRAINT properties_moderation_status_check
  CHECK (
    moderation_status IN (
      'draft',
      'pending_review',
      'approved',
      'published',
      'rejected',
      'needs_correction',
      'withdrawn',
      'suspended',
      'expired',
      'archived'
    )
  );

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS property_condition TEXT NOT NULL DEFAULT 'good'
    CHECK (property_condition IN ('new_build', 'excellent', 'good', 'needs_renovation', 'under_construction')),
  ADD COLUMN IF NOT EXISTS advertiser_role TEXT NOT NULL DEFAULT 'individual_owner'
    CHECK (advertiser_role IN ('individual_owner', 'independent_agent', 'agency_representative', 'guesthouse_operator')),
  ADD COLUMN IF NOT EXISTS assigned_agent_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS land_dimensions TEXT,
  ADD COLUMN IF NOT EXISTS zoning_type TEXT
    CHECK (zoning_type IS NULL OR zoning_type IN ('residential', 'commercial', 'mixed_use', 'agricultural', 'industrial')),
  ADD COLUMN IF NOT EXISTS land_documentation TEXT
    CHECK (land_documentation IS NULL OR land_documentation IN ('titre_foncier', 'land_certificate', 'customary_deed', 'allocation_letter', 'pending_title', 'other')),
  ADD COLUMN IF NOT EXISTS additional_notes TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS moderation_notes TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wizard_step SMALLINT NOT NULL DEFAULT 1 CHECK (wizard_step BETWEEN 1 AND 9),
  ADD COLUMN IF NOT EXISTS extra_details JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_properties_owner_idempotency
  ON public.properties (owner_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_assigned_agent
  ON public.properties (assigned_agent_user_id, created_at DESC)
  WHERE deleted_at IS NULL AND assigned_agent_user_id IS NOT NULL;

DROP INDEX IF EXISTS public.idx_properties_featured;
CREATE INDEX IF NOT EXISTS idx_properties_featured
  ON public.properties (featured_status, published_at DESC)
  WHERE deleted_at IS NULL AND moderation_status IN ('approved', 'published') AND availability_status = 'available';

-- ============================================================================
-- 2. EXTEND PROPERTY_IMAGES FOR PHOTO + VIDEO METADATA & SECURE BUCKET LINKS
-- ============================================================================

ALTER TABLE public.property_images
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'image'
    CHECK (media_type IN ('image', 'video')),
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT NOT NULL DEFAULT 'property-images'
    CHECK (storage_bucket IN ('property-images', 'property-videos')),
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  ADD COLUMN IF NOT EXISTS width INTEGER CHECK (width IS NULL OR width > 0),
  ADD COLUMN IF NOT EXISTS height INTEGER CHECK (height IS NULL OR height > 0),
  ADD COLUMN IF NOT EXISTS duration_seconds NUMERIC(8, 2) CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- ============================================================================
-- 3. EXTEND LISTING_MODERATIONS DECISIONS
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'listing_moderations'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%decision%'
  LOOP
    EXECUTE format('ALTER TABLE public.listing_moderations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.listing_moderations
  ADD CONSTRAINT listing_moderations_decision_check
  CHECK (decision IN ('pending', 'approved', 'rejected', 'changes_requested', 'suspended'));

-- ============================================================================
-- 4. PHASE 3 TABLES: DRAFTS, STATUS HISTORY, SUBMISSIONS & NOTIFICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.property_listing_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  category_slug TEXT,
  wizard_step SMALLINT NOT NULL DEFAULT 1 CHECK (wizard_step BETWEEN 1 AND 9),
  title_preview TEXT NOT NULL DEFAULT '',
  draft_payload JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_property_listing_drafts_owner
  ON public.property_listing_drafts (owner_user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.listing_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listing_status_history_property
  ON public.listing_status_history (property_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.listing_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  submitted_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  advertiser_role TEXT NOT NULL,
  submission_number INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listing_submissions_property
  ON public.listing_submissions (property_id, submission_number DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'enquiry_received'
    )
  ),
  title_en TEXT NOT NULL,
  title_fr TEXT NOT NULL,
  body_en TEXT NOT NULL,
  body_fr TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read, created_at DESC);

DROP TRIGGER IF EXISTS trg_property_listing_drafts_updated_at ON public.property_listing_drafts;
CREATE TRIGGER trg_property_listing_drafts_updated_at BEFORE UPDATE ON public.property_listing_drafts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. STORAGE BUCKETS: LOCK DOWN PUBLIC ACCESS & ADD PROPERTY VIDEOS BUCKET
-- ============================================================================

UPDATE storage.buckets
SET public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'property-images';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('property-videos', 'property-videos', FALSE, 52428800, ARRAY['video/mp4', 'video/webm', 'video/quicktime'])
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 52428800,
    allowed_mime_types = ARRAY['video/mp4', 'video/webm', 'video/quicktime'];
-- <<< END 202611280009_phase3_listing_management_schema.sql

-- >>> BEGIN 202611280010_phase3_rls_storage_and_workflow.sql
-- Migration: 202611280010_phase3_rls_storage_and_workflow.sql
-- Purpose: Enforce Phase 3 RLS policies, material-edit re-approval workflow,
-- status history triggers, agency member listing authorization, notifications,
-- and private storage access gated by listing approval status.

-- ============================================================================
-- 1. ENABLE RLS ON PHASE 3 TABLES
-- ============================================================================

ALTER TABLE public.property_listing_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. PUBLIC VISIBILITY & PROPERTY MANAGEMENT HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_property_publicly_visible(target_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id = target_property_id
      AND p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published')
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_property(target_property_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id = target_property_id
      AND p.deleted_at IS NULL
      AND (
        p.owner_user_id = target_user_id
        OR p.assigned_agent_user_id = target_user_id
        OR (p.agency_id IS NOT NULL AND public.is_agency_member(p.agency_id, target_user_id))
        OR public.is_admin(target_user_id)
      )
  );
$$;

-- ============================================================================
-- 3. MODERATION GUARD + MATERIAL-EDIT RE-APPROVAL TRIGGER + STATUS HISTORY
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_property_moderation_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  material_changed BOOLEAN := FALSE;
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.moderation_status NOT IN ('draft', 'pending_review') THEN
      RAISE EXCEPTION 'Clients cannot publish properties directly; listings require admin approval';
    END IF;
    IF NEW.featured_status IS TRUE THEN
      RAISE EXCEPTION 'Clients cannot set featured_status';
    END IF;
    IF NEW.agency_id IS NOT NULL AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS NOT NULL AND (
      NEW.agency_id IS NULL OR NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id)
    ) THEN
      RAISE EXCEPTION 'Assigned agent must be an active member of the listing agency';
    END IF;
    NEW.published_at := NULL;
    NEW.rejection_reason := NULL;
    NEW.moderation_notes := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'Unauthorized modification of owner_user_id';
    END IF;
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
       AND NEW.moderation_status NOT IN ('draft', 'pending_review', 'withdrawn', 'archived') THEN
      RAISE EXCEPTION 'Unauthorized modification of moderation_status';
    END IF;
    IF NEW.featured_status IS DISTINCT FROM OLD.featured_status THEN
      RAISE EXCEPTION 'Unauthorized modification of featured_status';
    END IF;
    IF NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Unauthorized modification of published_at';
    END IF;
    IF NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.moderation_notes IS DISTINCT FROM OLD.moderation_notes THEN
      RAISE EXCEPTION 'Unauthorized modification of administrator moderation notes';
    END IF;
    IF NEW.agency_id IS DISTINCT FROM OLD.agency_id
       AND NEW.agency_id IS NOT NULL
       AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS DISTINCT FROM OLD.assigned_agent_user_id
       AND NEW.assigned_agent_user_id IS NOT NULL THEN
      IF NEW.agency_id IS NULL OR NOT public.is_agency_admin(NEW.agency_id, auth.uid()) THEN
        RAISE EXCEPTION 'Only agency owners or managers can assign agency agents';
      END IF;
      IF NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id) THEN
        RAISE EXCEPTION 'Assigned agent must be an active member of the agency';
      END IF;
    END IF;

    -- Material-edit re-approval rule: editing an approved/published listing moves it back to pending_review
    material_changed := (
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.category_id IS DISTINCT FROM OLD.category_id
      OR NEW.property_type IS DISTINCT FROM OLD.property_type
      OR NEW.listing_type IS DISTINCT FROM OLD.listing_type
      OR NEW.price_minor_units IS DISTINCT FROM OLD.price_minor_units
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.rental_period IS DISTINCT FROM OLD.rental_period
      OR NEW.region_id IS DISTINCT FROM OLD.region_id
      OR NEW.city_id IS DISTINCT FROM OLD.city_id
      OR NEW.neighbourhood IS DISTINCT FROM OLD.neighbourhood
      OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.bedrooms IS DISTINCT FROM OLD.bedrooms
      OR NEW.bathrooms IS DISTINCT FROM OLD.bathrooms
      OR NEW.land_size_sqm IS DISTINCT FROM OLD.land_size_sqm
      OR NEW.building_size_sqm IS DISTINCT FROM OLD.building_size_sqm
      OR NEW.furnished_status IS DISTINCT FROM OLD.furnished_status
      OR NEW.property_condition IS DISTINCT FROM OLD.property_condition
      OR NEW.land_dimensions IS DISTINCT FROM OLD.land_dimensions
      OR NEW.zoning_type IS DISTINCT FROM OLD.zoning_type
      OR NEW.land_documentation IS DISTINCT FROM OLD.land_documentation
    );

    IF OLD.moderation_status IN ('approved', 'published')
       AND NEW.moderation_status NOT IN ('withdrawn', 'archived')
       AND material_changed THEN
      NEW.moderation_status := 'pending_review';
      NEW.published_at := NULL;
      NEW.submitted_at := NOW();
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_property_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_uid UUID := auth.uid();
  actor_role_label TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    actor_role_label := CASE
      WHEN auth.role() = 'service_role' THEN 'system'
      WHEN public.is_admin(actor_uid) THEN 'admin'
      ELSE NEW.advertiser_role
    END;

    INSERT INTO public.listing_status_history (property_id, from_status, to_status, actor_user_id, actor_role, notes)
    VALUES (NEW.id, NULL, NEW.moderation_status, COALESCE(actor_uid, NEW.owner_user_id), actor_role_label, 'Initial listing record created');
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
    actor_role_label := CASE
      WHEN auth.role() = 'service_role' THEN 'system'
      WHEN public.is_admin(actor_uid) THEN 'admin'
      ELSE NEW.advertiser_role
    END;

    INSERT INTO public.listing_status_history (
      property_id,
      from_status,
      to_status,
      actor_user_id,
      actor_role,
      reason,
      notes
    )
    VALUES (
      NEW.id,
      OLD.moderation_status,
      NEW.moderation_status,
      actor_uid,
      actor_role_label,
      NEW.rejection_reason,
      NEW.moderation_notes
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_property_status_transition ON public.properties;
CREATE TRIGGER trg_log_property_status_transition
  AFTER INSERT OR UPDATE OF moderation_status ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.log_property_status_transition();

-- ============================================================================
-- 4. UPGRADE MODERATE_PROPERTY_LISTING RPC WITH NOTIFICATIONS & SUSPENSION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.moderate_property_listing(
  target_property_id UUID,
  decision TEXT,
  moderation_notes TEXT DEFAULT NULL,
  set_featured BOOLEAN DEFAULT NULL
)
RETURNS public.properties
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_row public.properties;
  next_mod_status TEXT;
  notif_type TEXT;
  notif_title_en TEXT;
  notif_title_fr TEXT;
  notif_body_en TEXT;
  notif_body_fr TEXT;
BEGIN
  IF uid IS NULL OR NOT public.is_admin(uid) THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required';
  END IF;

  IF decision NOT IN ('approved', 'rejected', 'changes_requested', 'suspended') THEN
    RAISE EXCEPTION 'Invalid moderation decision';
  END IF;

  IF decision IN ('rejected', 'changes_requested', 'suspended')
     AND (moderation_notes IS NULL OR LENGTH(BTRIM(moderation_notes)) < 5) THEN
    RAISE EXCEPTION 'Reason or moderation notes are required for rejection, correction request, or suspension';
  END IF;

  next_mod_status := CASE
    WHEN decision = 'approved' THEN 'published'
    WHEN decision = 'rejected' THEN 'rejected'
    WHEN decision = 'changes_requested' THEN 'needs_correction'
    ELSE 'suspended'
  END;

  UPDATE public.properties
  SET moderation_status = next_mod_status,
      published_at = CASE WHEN decision = 'approved' THEN COALESCE(published_at, NOW()) ELSE NULL END,
      featured_status = COALESCE(set_featured, featured_status),
      rejection_reason = CASE WHEN decision IN ('rejected', 'suspended') THEN moderation_notes ELSE NULL END,
      moderation_notes = moderation_notes,
      updated_at = NOW()
  WHERE id = target_property_id
  RETURNING * INTO updated_row;

  IF updated_row.id IS NULL THEN
    RAISE EXCEPTION 'Property not found';
  END IF;

  INSERT INTO public.listing_moderations (property_id, reviewer_user_id, decision, notes)
  VALUES (target_property_id, uid, decision, moderation_notes);

  notif_type := CASE
    WHEN decision = 'approved' THEN 'listing_published'
    WHEN decision = 'rejected' THEN 'listing_rejected'
    WHEN decision = 'changes_requested' THEN 'listing_corrections_requested'
    ELSE 'listing_suspended'
  END;

  notif_title_en := CASE
    WHEN decision = 'approved' THEN 'Listing approved and published'
    WHEN decision = 'rejected' THEN 'Listing rejected'
    WHEN decision = 'changes_requested' THEN 'Corrections requested on listing'
    ELSE 'Listing suspended by administrator'
  END;

  notif_title_fr := CASE
    WHEN decision = 'approved' THEN 'Annonce approuvee et publiee'
    WHEN decision = 'rejected' THEN 'Annonce refusee'
    WHEN decision = 'changes_requested' THEN 'Corrections demandees sur l''annonce'
    ELSE 'Annonce suspendue par l''administration'
  END;

  notif_body_en := COALESCE(
    moderation_notes,
    format('Your listing "%s" is now %s.', updated_row.title, next_mod_status)
  );
  notif_body_fr := COALESCE(
    moderation_notes,
    format('Votre annonce "%s" est desormais au statut %s.', updated_row.title, next_mod_status)
  );

  INSERT INTO public.notifications (user_id, property_id, type, title_en, title_fr, body_en, body_fr)
  VALUES (updated_row.owner_user_id, updated_row.id, notif_type, notif_title_en, notif_title_fr, notif_body_en, notif_body_fr);

  INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
  VALUES (
    uid,
    'listing.moderated',
    'properties',
    target_property_id,
    'info',
    jsonb_build_object('decision', decision, 'moderation_status', next_mod_status, 'featured', updated_row.featured_status)
  );

  RETURN updated_row;
END;
$$;

-- ============================================================================
-- 5. UPDATE PROPERTIES & PHASE 3 TABLE RLS POLICIES
-- ============================================================================

DROP POLICY IF EXISTS "Public read approved available listings" ON public.properties;
CREATE POLICY "Public read approved available listings" ON public.properties
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND moderation_status IN ('approved', 'published')
    AND availability_status = 'available'
    AND (expires_at IS NULL OR expires_at > NOW())
  );

DROP POLICY IF EXISTS "Owners agency admins and admins update listings" ON public.properties;
DROP POLICY IF EXISTS "Owners agency members and admins update listings" ON public.properties;
CREATE POLICY "Owners agency members and admins update listings" ON public.properties
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR assigned_agent_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    OR assigned_agent_user_id = auth.uid()
    OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
    OR public.is_admin(auth.uid())
  );

-- Property listing drafts: strictly private to owner / active agency members / admins
DROP POLICY IF EXISTS "Owners and agency members manage listing drafts" ON public.property_listing_drafts;
CREATE POLICY "Owners and agency members manage listing drafts" ON public.property_listing_drafts
  FOR ALL TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    AND (agency_id IS NULL OR public.is_agency_member(agency_id, auth.uid()))
  );

-- Status history: readable by listing managers & admins (written via triggers/service_role only)
DROP POLICY IF EXISTS "Managers read listing status history" ON public.listing_status_history;
CREATE POLICY "Managers read listing status history" ON public.listing_status_history
  FOR SELECT TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()));

-- Listing submissions: readable by managers, insertable by managers submitting for themselves
DROP POLICY IF EXISTS "Managers read listing submissions" ON public.listing_submissions;
CREATE POLICY "Managers read listing submissions" ON public.listing_submissions
  FOR SELECT TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers insert listing submissions" ON public.listing_submissions;
CREATE POLICY "Managers insert listing submissions" ON public.listing_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND public.can_manage_property(property_id, auth.uid())
  );

-- Notifications: private per user_id
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users mark own notifications read" ON public.notifications;
CREATE POLICY "Users mark own notifications read" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- 6. PRIVATE STORAGE ACCESS POLICIES (NO PUBLIC ACCESS FOR PENDING MEDIA)
-- ============================================================================

DROP POLICY IF EXISTS "Authenticated upload property images" ON storage.objects;
DROP POLICY IF EXISTS "Owners delete own property images" ON storage.objects;
DROP POLICY IF EXISTS "Public read approved property storage media" ON storage.objects;
DROP POLICY IF EXISTS "Managers upload property storage media" ON storage.objects;
DROP POLICY IF EXISTS "Managers delete property storage media" ON storage.objects;

-- Object path layout: {uploader_user_id}/{property_id}/{filename}
DROP POLICY IF EXISTS "Public read approved property storage media" ON storage.objects;
CREATE POLICY "Public read approved property storage media"
ON storage.objects FOR SELECT TO anon, authenticated
USING (
  bucket_id IN ('property-images', 'property-videos')
  AND (
    (
      array_length(storage.foldername(name), 1) >= 2
      AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (
        public.is_property_publicly_visible(((storage.foldername(name))[2])::UUID)
        OR public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
      )
    )
    OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1] = auth.uid()::TEXT)
    OR public.is_admin(auth.uid())
  )
);

DROP POLICY IF EXISTS "Managers upload property storage media" ON storage.objects;
CREATE POLICY "Managers upload property storage media"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id IN ('property-images', 'property-videos')
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
  AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
);

DROP POLICY IF EXISTS "Managers delete property storage media" ON storage.objects;
CREATE POLICY "Managers delete property storage media"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id IN ('property-images', 'property-videos')
  AND (
    (storage.foldername(name))[1] = auth.uid()::TEXT
    OR (
      array_length(storage.foldername(name), 1) >= 2
      AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
    )
  )
);
-- <<< END 202611280010_phase3_rls_storage_and_workflow.sql

-- >>> BEGIN 202611280011_phase4_guesthouse_reservation_schema.sql
-- Migration: 202611280011_phase4_guesthouse_reservation_schema.sql
-- Purpose: Phase 4 Guesthouses, Short-Stay Accommodation, Room Types, Inventory,
-- Availability Calendar, Maintenance Blocks, Cancellation Policies & Reservations.
-- Reuses and extends Phase 1 tables (guesthouses, room_types, reservations, reviews, notifications)
-- and links bookable guesthouses directly to approved/published properties.

-- ============================================================================
-- 1. EXTEND PUBLIC.GUESTHOUSES & CREATE GUESTHOUSE_DETAILS
-- ============================================================================

ALTER TABLE public.guesthouses
  ADD COLUMN IF NOT EXISTS property_id UUID UNIQUE REFERENCES public.properties(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS guesthouse_type TEXT NOT NULL DEFAULT 'guesthouse'
    CHECK (
      guesthouse_type IN (
        'guesthouse',
        'short_stay_apartment',
        'furnished_studio',
        'villa_stay',
        'serviced_residence',
        'hotel_suite',
        'holiday_home',
        'bed_and_breakfast'
      )
    ),
  ADD COLUMN IF NOT EXISTS short_summary TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS neighbourhood TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7),
  ADD COLUMN IF NOT EXISTS default_currency CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_guesthouses_property
  ON public.guesthouses (property_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_guesthouses_location_active
  ON public.guesthouses (country_id, region_id, city_id, is_active)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.guesthouse_details (
  guesthouse_id UUID PRIMARY KEY REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  check_in_time TEXT NOT NULL DEFAULT '14:00',
  check_out_time TEXT NOT NULL DEFAULT '11:00',
  early_checkin_policy TEXT,
  late_checkout_policy TEXT,
  reception_hours TEXT DEFAULT '07:00 - 22:00',
  house_rules TEXT,
  quiet_hours TEXT DEFAULT '22:00 - 07:00',
  contact_phone TEXT,
  contact_email TEXT,
  whatsapp_contact TEXT,
  smoking_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  pets_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  events_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  breakfast_included BOOLEAN NOT NULL DEFAULT FALSE,
  instant_confirm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  hold_expiry_hours SMALLINT NOT NULL DEFAULT 24 CHECK (hold_expiry_hours BETWEEN 1 AND 168),
  service_fee_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (service_fee_minor_units >= 0),
  cleaning_fee_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (cleaning_fee_minor_units >= 0),
  amenities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_guesthouse_details_updated_at ON public.guesthouse_details;
CREATE TRIGGER trg_guesthouse_details_updated_at BEFORE UPDATE ON public.guesthouse_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. CANCELLATION POLICIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reservation_cancellation_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  policy_type TEXT NOT NULL DEFAULT 'moderate'
    CHECK (policy_type IN ('flexible', 'moderate', 'strict', 'non_refundable', 'custom')),
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  description_en TEXT NOT NULL,
  description_fr TEXT NOT NULL,
  free_cancellation_hours_before_checkin INTEGER NOT NULL DEFAULT 48
    CHECK (free_cancellation_hours_before_checkin >= 0 AND free_cancellation_hours_before_checkin <= 720),
  refund_percentage_before_cutoff SMALLINT NOT NULL DEFAULT 100
    CHECK (refund_percentage_before_cutoff BETWEEN 0 AND 100),
  refund_percentage_after_cutoff SMALLINT NOT NULL DEFAULT 0
    CHECK (refund_percentage_after_cutoff BETWEEN 0 AND 100),
  is_default BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cancellation_policies_default_per_guesthouse
  ON public.reservation_cancellation_policies (guesthouse_id)
  WHERE is_default = TRUE AND is_active = TRUE;

DROP TRIGGER IF EXISTS trg_reservation_cancellation_policies_updated_at ON public.reservation_cancellation_policies;
CREATE TRIGGER trg_reservation_cancellation_policies_updated_at
  BEFORE UPDATE ON public.reservation_cancellation_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. EXTEND ROOM_TYPES + CREATE ROOM_INVENTORY & ROOM_TYPE_IMAGES
-- ============================================================================

ALTER TABLE public.room_types
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS room_category TEXT NOT NULL DEFAULT 'standard'
    CHECK (room_category IN ('standard', 'deluxe', 'studio', 'suite', 'apartment_unit', 'family_room', 'villa_unit', 'executive')),
  ADD COLUMN IF NOT EXISTS max_adults SMALLINT NOT NULL DEFAULT 2 CHECK (max_adults BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS max_children SMALLINT NOT NULL DEFAULT 0 CHECK (max_children BETWEEN 0 AND 12),
  ADD COLUMN IF NOT EXISTS max_guests SMALLINT NOT NULL DEFAULT 2 CHECK (max_guests BETWEEN 1 AND 24),
  ADD COLUMN IF NOT EXISTS rooms_count INTEGER NOT NULL DEFAULT 1 CHECK (rooms_count >= 1 AND rooms_count <= 200),
  ADD COLUMN IF NOT EXISTS bed_configuration TEXT NOT NULL DEFAULT '1 Queen Bed',
  ADD COLUMN IF NOT EXISTS room_size_sqm INTEGER CHECK (room_size_sqm IS NULL OR room_size_sqm > 0),
  ADD COLUMN IF NOT EXISTS weekend_rate_minor_units BIGINT CHECK (weekend_rate_minor_units IS NULL OR weekend_rate_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS seasonal_pricing JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS min_stay_nights SMALLINT NOT NULL DEFAULT 1 CHECK (min_stay_nights >= 1 AND min_stay_nights <= 90),
  ADD COLUMN IF NOT EXISTS max_stay_nights SMALLINT NOT NULL DEFAULT 90 CHECK (max_stay_nights >= 1 AND max_stay_nights <= 365),
  ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS breakfast_included BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sort_order SMALLINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'room_types_stay_bounds_check'
  ) THEN
    ALTER TABLE public.room_types
      ADD CONSTRAINT room_types_stay_bounds_check CHECK (max_stay_nights >= min_stay_nights);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'room_types_guest_bounds_check'
  ) THEN
    ALTER TABLE public.room_types
      ADD CONSTRAINT room_types_guest_bounds_check CHECK (max_guests >= max_adults);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_room_types_guesthouse_active
  ON public.room_types (guesthouse_id, is_active, sort_order)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.room_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL,
  floor_label TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'inactive')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (room_type_id, unit_code)
);

CREATE INDEX IF NOT EXISTS idx_room_inventory_room_type
  ON public.room_inventory (room_type_id, status)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_room_inventory_updated_at ON public.room_inventory;
CREATE TRIGGER trg_room_inventory_updated_at BEFORE UPDATE ON public.room_inventory
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.room_type_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'property-images' CHECK (storage_bucket IN ('property-images')),
  storage_path TEXT NOT NULL,
  public_url TEXT,
  caption TEXT,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_type_images_room_type
  ON public.room_type_images (room_type_id, sort_order);

-- ============================================================================
-- 4. ROOM AVAILABILITY OVERRIDES & MAINTENANCE BLOCKS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.room_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  stay_date DATE NOT NULL,
  available_units_override INTEGER CHECK (available_units_override IS NULL OR available_units_override >= 0),
  custom_rate_minor_units BIGINT CHECK (custom_rate_minor_units IS NULL OR custom_rate_minor_units >= 0),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_type_id, stay_date)
);

CREATE INDEX IF NOT EXISTS idx_room_availability_lookup
  ON public.room_availability (room_type_id, stay_date);

DROP TRIGGER IF EXISTS trg_room_availability_updated_at ON public.room_availability;
CREATE TRIGGER trg_room_availability_updated_at BEFORE UPDATE ON public.room_availability
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.room_maintenance_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  room_inventory_id UUID REFERENCES public.room_inventory(id) ON DELETE SET NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date > start_date),
  units_blocked INTEGER NOT NULL DEFAULT 1 CHECK (units_blocked >= 1),
  reason_type TEXT NOT NULL DEFAULT 'maintenance'
    CHECK (reason_type IN ('maintenance', 'renovation', 'owner_hold', 'walk_in_offline', 'inspection', 'other')),
  reason_notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_maintenance_blocks_dates
  ON public.room_maintenance_blocks (room_type_id, start_date, end_date)
  WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_room_maintenance_blocks_updated_at ON public.room_maintenance_blocks;
CREATE TRIGGER trg_room_maintenance_blocks_updated_at BEFORE UPDATE ON public.room_maintenance_blocks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. EXTEND RESERVATIONS, GUESTS & RESERVATION STATUS HISTORY
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'reservations'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%status%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.reservations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_status_check
  CHECK (
    status IN (
      'pending',
      'accepted',
      'rejected',
      'confirmed',
      'cancelled',
      'expired',
      'completed',
      'no_show'
    )
  );

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS booking_reference TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS property_id UUID REFERENCES public.properties(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancellation_policy_id UUID REFERENCES public.reservation_cancellation_policies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS check_in_date DATE,
  ADD COLUMN IF NOT EXISTS check_out_date DATE,
  ADD COLUMN IF NOT EXISTS nights_count INTEGER CHECK (nights_count IS NULL OR nights_count >= 1),
  ADD COLUMN IF NOT EXISTS rooms_requested INTEGER NOT NULL DEFAULT 1 CHECK (rooms_requested >= 1 AND rooms_requested <= 20),
  ADD COLUMN IF NOT EXISTS adults_count INTEGER NOT NULL DEFAULT 1 CHECK (adults_count >= 1 AND adults_count <= 40),
  ADD COLUMN IF NOT EXISTS children_count INTEGER NOT NULL DEFAULT 0 CHECK (children_count >= 0 AND children_count <= 40),
  ADD COLUMN IF NOT EXISTS nightly_subtotal_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (nightly_subtotal_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS weekend_surcharge_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (weekend_surcharge_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS fees_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (fees_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS guest_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS guest_contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS guest_contact_email TEXT,
  ADD COLUMN IF NOT EXISTS arrival_time_note TEXT,
  ADD COLUMN IF NOT EXISTS special_requests TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid_phase4'
    CHECK (payment_status IN ('unpaid_phase4')),
  ADD COLUMN IF NOT EXISTS hold_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reservations_dates_order_check'
  ) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_dates_order_check
      CHECK (check_in_date IS NULL OR check_out_date IS NULL OR check_out_date > check_in_date);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_reservations_room_dates_active
  ON public.reservations (room_type_id, status, check_in_date, check_out_date)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_guest_created
  ON public.reservations (guest_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_guesthouse_status
  ON public.reservations (guesthouse_id, status, check_in_date)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reservations_guest_idempotency
  ON public.reservations (guest_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.reservation_guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  guest_type TEXT NOT NULL DEFAULT 'adult' CHECK (guest_type IN ('adult', 'child')),
  phone_number TEXT,
  email TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservation_guests_reservation
  ON public.reservation_guests (reservation_id);

CREATE TABLE IF NOT EXISTS public.reservation_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservation_status_history_reservation
  ON public.reservation_status_history (reservation_id, created_at DESC);

-- ============================================================================
-- 6. EXTEND REVIEWS & NOTIFICATIONS FOR RESERVATION LIFECYCLE
-- ============================================================================

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE CASCADE;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder'
    )
  );
-- <<< END 202611280011_phase4_guesthouse_reservation_schema.sql

-- >>> BEGIN 202611280012_phase4_availability_engine_rls_and_rpcs.sql
-- Migration: 202611280012_phase4_availability_engine_rls_and_rpcs.sql
-- Purpose: Phase 4 Row Level Security, Authorization Helpers, Anti-Overbooking Atomic
-- Reservation Creation RPC, Reservation State Machine & Hold Expiration, and Audit Guards.

-- ============================================================================
-- 1. ENABLE RLS ON ALL NEW PHASE 4 TABLES
-- ============================================================================

ALTER TABLE public.guesthouse_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_cancellation_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_type_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_maintenance_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_status_history ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. GUESTHOUSE AUTHORIZATION & BOOKABILITY HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_manage_guesthouse(
  target_guesthouse_id UUID,
  target_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.guesthouses g
    WHERE g.id = target_guesthouse_id
      AND g.deleted_at IS NULL
      AND (
        g.operator_user_id = target_user_id
        OR (g.agency_id IS NOT NULL AND public.is_agency_member(g.agency_id, target_user_id))
        OR (g.property_id IS NOT NULL AND public.can_manage_property(g.property_id, target_user_id))
        OR public.is_admin(target_user_id)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_guesthouse_bookable(target_guesthouse_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.guesthouses g
    JOIN public.properties p ON p.id = g.property_id
    WHERE g.id = target_guesthouse_id
      AND g.deleted_at IS NULL
      AND g.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published')
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
  );
$$;

-- ============================================================================
-- 3. HOLD EXPIRATION & DAILY AVAILABILITY SNAPSHOT ENGINE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.expire_stale_reservation_holds()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expired_rec RECORD;
  expired_count INTEGER := 0;
BEGIN
  FOR expired_rec IN
    SELECT r.id, r.status, r.guest_user_id, r.booking_reference, g.operator_user_id, g.name AS guesthouse_name
    FROM public.reservations r
    JOIN public.guesthouses g ON g.id = r.guesthouse_id
    WHERE r.deleted_at IS NULL
      AND r.status IN ('pending', 'accepted')
      AND r.hold_expires_at IS NOT NULL
      AND r.hold_expires_at <= NOW()
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    UPDATE public.reservations
    SET status = 'expired',
        expired_at = NOW(),
        updated_at = NOW()
    WHERE id = expired_rec.id;

    INSERT INTO public.reservation_status_history (
      reservation_id, from_status, to_status, actor_role, reason, notes
    )
    VALUES (
      expired_rec.id,
      expired_rec.status,
      'expired',
      'system',
      'hold_expired',
      'Pending reservation hold expired automatically and inventory was released.'
    );

    INSERT INTO public.notifications (
      user_id, reservation_id, type, title_en, title_fr, body_en, body_fr
    )
    VALUES (
      expired_rec.guest_user_id,
      expired_rec.id,
      'reservation_expired',
      'Reservation hold expired',
      'Demande de reservation expiree',
      format('Your booking request %s at %s expired because it was not finalized in time.', COALESCE(expired_rec.booking_reference, ''), expired_rec.guesthouse_name),
      format('Votre demande %s pour %s a expire avant finalisation.', COALESCE(expired_rec.booking_reference, ''), expired_rec.guesthouse_name)
    );

    expired_count := expired_count + 1;
  END LOOP;

  RETURN expired_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_room_availability_snapshot(
  target_room_type_id UUID,
  range_start DATE,
  range_end DATE
)
RETURNS TABLE (
  stay_date DATE,
  total_units INTEGER,
  blocked_units INTEGER,
  reserved_units INTEGER,
  available_units INTEGER,
  nightly_rate_minor_units BIGINT,
  is_closed BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rt RECORD;
  d DATE;
  base_total INTEGER;
  override_row RECORD;
  day_blocked INTEGER;
  day_reserved INTEGER;
  effective_total INTEGER;
  effective_available INTEGER;
  day_rate BIGINT;
  seasonal_item JSONB;
BEGIN
  IF range_end <= range_start THEN
    RAISE EXCEPTION 'range_end must be strictly after range_start';
  END IF;

  SELECT * INTO rt
  FROM public.room_types
  WHERE id = target_room_type_id
    AND deleted_at IS NULL
    AND is_active = TRUE;

  IF rt.id IS NULL THEN
    RETURN;
  END IF;

  base_total := GREATEST(COALESCE(rt.rooms_count, 1), 1);
  d := range_start;

  WHILE d < range_end LOOP
    SELECT * INTO override_row
    FROM public.room_availability ra
    WHERE ra.room_type_id = target_room_type_id
      AND ra.stay_date = d;

    SELECT COALESCE(SUM(mb.units_blocked), 0)::INTEGER INTO day_blocked
    FROM public.room_maintenance_blocks mb
    WHERE mb.room_type_id = target_room_type_id
      AND mb.is_active = TRUE
      AND mb.start_date <= d
      AND d < mb.end_date;

    SELECT COALESCE(SUM(res.rooms_requested), 0)::INTEGER INTO day_reserved
    FROM public.reservations res
    WHERE res.room_type_id = target_room_type_id
      AND res.deleted_at IS NULL
      AND res.check_in_date <= d
      AND d < res.check_out_date
      AND (
        res.status = 'confirmed'
        OR (
          res.status IN ('pending', 'accepted')
          AND (res.hold_expires_at IS NULL OR res.hold_expires_at > NOW())
        )
      );

    effective_total := COALESCE(override_row.available_units_override, base_total);
    IF COALESCE(override_row.is_closed, FALSE) THEN
      effective_available := 0;
    ELSE
      effective_available := GREATEST(effective_total - day_blocked - day_reserved, 0);
    END IF;

    day_rate := rt.nightly_rate_minor_units;
    IF rt.weekend_rate_minor_units IS NOT NULL AND EXTRACT(ISODOW FROM d) IN (5, 6) THEN
      day_rate := rt.weekend_rate_minor_units;
    END IF;

    IF jsonb_typeof(rt.seasonal_pricing) = 'array' THEN
      FOR seasonal_item IN SELECT * FROM jsonb_array_elements(rt.seasonal_pricing) LOOP
        IF (seasonal_item->>'startDate')::DATE <= d
           AND d <= (seasonal_item->>'endDate')::DATE
           AND (seasonal_item->>'nightlyRateMinorUnits') IS NOT NULL THEN
          day_rate := GREATEST((seasonal_item->>'nightlyRateMinorUnits')::BIGINT, 0);
        END IF;
      END LOOP;
    END IF;

    IF override_row.custom_rate_minor_units IS NOT NULL THEN
      day_rate := override_row.custom_rate_minor_units;
    END IF;

    stay_date := d;
    total_units := effective_total;
    blocked_units := day_blocked;
    reserved_units := day_reserved;
    available_units := effective_available;
    nightly_rate_minor_units := day_rate;
    is_closed := COALESCE(override_row.is_closed, FALSE);
    RETURN NEXT;

    d := d + 1;
  END LOOP;
END;
$$;

-- ============================================================================
-- 4. ATOMIC RESERVATION CREATION (CONCURRENCY-SAFE WITH FOR UPDATE LOCK)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
  p_guest_user_id UUID,
  p_guesthouse_id UUID,
  p_room_type_id UUID,
  p_check_in_date DATE,
  p_check_out_date DATE,
  p_rooms_requested INTEGER,
  p_adults_count INTEGER,
  p_children_count INTEGER,
  p_guest_contact_name TEXT,
  p_guest_contact_phone TEXT,
  p_guest_contact_email TEXT,
  p_arrival_time_note TEXT DEFAULT NULL,
  p_special_requests TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_extra_guests JSONB DEFAULT '[]'::JSONB
)
RETURNS public.reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rt public.room_types;
  gh public.guesthouses;
  gh_details public.guesthouse_details;
  policy_row public.reservation_cancellation_policies;
  existing_idem public.reservations;
  nights_total INTEGER;
  total_guests INTEGER;
  snap_rec RECORD;
  min_avail INTEGER := 2147483647;
  nights_subtotal BIGINT := 0;
  weekend_extra BIGINT := 0;
  fees_total BIGINT := 0;
  grand_total BIGINT := 0;
  breakdown_json JSONB := '[]'::JSONB;
  policy_snapshot JSONB := '{}'::JSONB;
  hold_hours INTEGER := 24;
  booking_ref TEXT;
  created_res public.reservations;
  guest_item JSONB;
BEGIN
  IF p_guest_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create a reservation';
  END IF;

  IF p_check_out_date <= p_check_in_date THEN
    RAISE EXCEPTION 'Check-out date must be strictly after check-in date';
  END IF;

  IF p_check_in_date < (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
    RAISE EXCEPTION 'Check-in date cannot be in the past';
  END IF;

  -- Idempotent replay protection
  IF p_idempotency_key IS NOT NULL AND LENGTH(BTRIM(p_idempotency_key)) > 0 THEN
    SELECT * INTO existing_idem
    FROM public.reservations
    WHERE guest_user_id = p_guest_user_id
      AND idempotency_key = p_idempotency_key
      AND deleted_at IS NULL
    LIMIT 1;
    IF existing_idem.id IS NOT NULL THEN
      RETURN existing_idem;
    END IF;
  END IF;

  -- Lock the room_type row to prevent simultaneous double-booking race conditions
  SELECT * INTO rt
  FROM public.room_types
  WHERE id = p_room_type_id
    AND guesthouse_id = p_guesthouse_id
    AND deleted_at IS NULL
    AND is_active = TRUE
  FOR UPDATE;

  IF rt.id IS NULL THEN
    RAISE EXCEPTION 'Selected room category is unavailable or does not belong to this guesthouse';
  END IF;

  SELECT * INTO gh
  FROM public.guesthouses
  WHERE id = p_guesthouse_id
    AND deleted_at IS NULL;

  IF gh.id IS NULL OR NOT public.is_guesthouse_bookable(p_guesthouse_id) THEN
    RAISE EXCEPTION 'Guesthouse must be approved and available before accepting reservations';
  END IF;

  IF gh.operator_user_id = p_guest_user_id THEN
    RAISE EXCEPTION 'Operators cannot submit guest reservations on their own guesthouse';
  END IF;

  PERFORM public.expire_stale_reservation_holds();

  nights_total := (p_check_out_date - p_check_in_date);
  IF nights_total < rt.min_stay_nights OR nights_total > rt.max_stay_nights THEN
    RAISE EXCEPTION 'Stay length (% nights) must be between % and % nights for this room type',
      nights_total, rt.min_stay_nights, rt.max_stay_nights;
  END IF;

  total_guests := p_adults_count + p_children_count;
  IF p_rooms_requested < 1 OR p_rooms_requested > rt.rooms_count THEN
    RAISE EXCEPTION 'Requested rooms (%) exceeds total room inventory (%)', p_rooms_requested, rt.rooms_count;
  END IF;

  IF p_adults_count < 1 OR total_guests > (rt.max_guests * p_rooms_requested) THEN
    RAISE EXCEPTION 'Guest count (%) exceeds room capacity (% guests across % room(s))',
      total_guests, (rt.max_guests * p_rooms_requested), p_rooms_requested;
  END IF;

  FOR snap_rec IN
    SELECT * FROM public.get_room_availability_snapshot(p_room_type_id, p_check_in_date, p_check_out_date)
  LOOP
    IF snap_rec.available_units < min_avail THEN
      min_avail := snap_rec.available_units;
    END IF;

    nights_subtotal := nights_subtotal + (snap_rec.nightly_rate_minor_units * p_rooms_requested);
    IF EXTRACT(ISODOW FROM snap_rec.stay_date) IN (5, 6)
      AND snap_rec.nightly_rate_minor_units > rt.nightly_rate_minor_units THEN
      weekend_extra := weekend_extra + ((snap_rec.nightly_rate_minor_units - rt.nightly_rate_minor_units) * p_rooms_requested);
    END IF;

    breakdown_json := breakdown_json || jsonb_build_array(
      jsonb_build_object(
        'stayDate', snap_rec.stay_date,
        'nightlyRateMinorUnits', snap_rec.nightly_rate_minor_units,
        'roomsRequested', p_rooms_requested,
        'lineTotalMinorUnits', snap_rec.nightly_rate_minor_units * p_rooms_requested,
        'isWeekend', (EXTRACT(ISODOW FROM snap_rec.stay_date) IN (5, 6))
      )
    );
  END LOOP;

  IF min_avail < p_rooms_requested OR min_avail = 2147483647 THEN
    RAISE EXCEPTION 'Insufficient availability: only % room(s) available for the selected dates',
      GREATEST(min_avail, 0);
  END IF;

  SELECT * INTO gh_details
  FROM public.guesthouse_details
  WHERE guesthouse_id = p_guesthouse_id;

  IF gh_details.guesthouse_id IS NOT NULL THEN
    hold_hours := COALESCE(gh_details.hold_expiry_hours, 24);
    fees_total := COALESCE(gh_details.cleaning_fee_minor_units, 0) + COALESCE(gh_details.service_fee_minor_units, 0);
  END IF;

  grand_total := nights_subtotal + fees_total;

  SELECT * INTO policy_row
  FROM public.reservation_cancellation_policies
  WHERE guesthouse_id = p_guesthouse_id
    AND is_active = TRUE
  ORDER BY is_default DESC, created_at DESC
  LIMIT 1;

  IF policy_row.id IS NOT NULL THEN
    policy_snapshot := jsonb_build_object(
      'policyId', policy_row.id,
      'policyType', policy_row.policy_type,
      'nameEn', policy_row.name_en,
      'nameFr', policy_row.name_fr,
      'descriptionEn', policy_row.description_en,
      'descriptionFr', policy_row.description_fr,
      'freeCancellationHoursBeforeCheckin', policy_row.free_cancellation_hours_before_checkin,
      'refundPercentageBeforeCutoff', policy_row.refund_percentage_before_cutoff,
      'refundPercentageAfterCutoff', policy_row.refund_percentage_after_cutoff
    );
  ELSE
    policy_snapshot := jsonb_build_object(
      'policyType', 'moderate',
      'nameEn', 'Moderate Cancellation',
      'nameFr', 'Annulation moderee',
      'descriptionEn', 'Free cancellation up to 48 hours before check-in.',
      'descriptionFr', 'Annulation gratuite jusqu''a 48 heures avant l''arrivee.',
      'freeCancellationHoursBeforeCheckin', 48,
      'refundPercentageBeforeCutoff', 100,
      'refundPercentageAfterCutoff', 0
    );
  END IF;

  booking_ref := format(
    'RC-%s-%s',
    TO_CHAR(NOW() AT TIME ZONE 'Africa/Douala', 'YYMMDD'),
    UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6))
  );

  INSERT INTO public.reservations (
    guest_user_id,
    guesthouse_id,
    property_id,
    room_type_id,
    cancellation_policy_id,
    booking_reference,
    check_in_date,
    check_out_date,
    nights_count,
    rooms_requested,
    adults_count,
    children_count,
    nightly_subtotal_minor_units,
    weekend_surcharge_minor_units,
    fees_minor_units,
    total_minor_units,
    currency_code,
    status,
    payment_status,
    pricing_breakdown,
    cancellation_policy_snapshot,
    guest_contact_name,
    guest_contact_phone,
    guest_contact_email,
    arrival_time_note,
    special_requests,
    hold_expires_at,
    idempotency_key
  )
  VALUES (
    p_guest_user_id,
    p_guesthouse_id,
    gh.property_id,
    p_room_type_id,
    policy_row.id,
    booking_ref,
    p_check_in_date,
    p_check_out_date,
    nights_total,
    p_rooms_requested,
    p_adults_count,
    p_children_count,
    nights_subtotal,
    weekend_extra,
    fees_total,
    grand_total,
    rt.currency_code,
    'pending',
    'unpaid_phase4',
    breakdown_json,
    policy_snapshot,
    p_guest_contact_name,
    p_guest_contact_phone,
    p_guest_contact_email,
    p_arrival_time_note,
    p_special_requests,
    NOW() + make_interval(hours => hold_hours),
    NULLIF(BTRIM(p_idempotency_key), '')
  )
  RETURNING * INTO created_res;

  INSERT INTO public.reservation_guests (
    reservation_id, full_name, guest_type, phone_number, email, is_primary
  )
  VALUES (
    created_res.id, p_guest_contact_name, 'adult', p_guest_contact_phone, p_guest_contact_email, TRUE
  );

  IF jsonb_typeof(p_extra_guests) = 'array' THEN
    FOR guest_item IN SELECT * FROM jsonb_array_elements(p_extra_guests) LOOP
      IF LENGTH(BTRIM(COALESCE(guest_item->>'fullName', ''))) >= 2 THEN
        INSERT INTO public.reservation_guests (
          reservation_id, full_name, guest_type, is_primary
        )
        VALUES (
          created_res.id,
          BTRIM(guest_item->>'fullName'),
          CASE WHEN guest_item->>'guestType' = 'child' THEN 'child' ELSE 'adult' END,
          FALSE
        );
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.reservation_status_history (
    reservation_id, from_status, to_status, actor_user_id, actor_role, notes
  )
  VALUES (
    created_res.id, NULL, 'pending', p_guest_user_id, 'guest',
    format('Reservation request %s submitted for %s night(s).', booking_ref, nights_total)
  );

  INSERT INTO public.notifications (
    user_id, property_id, reservation_id, type, title_en, title_fr, body_en, body_fr
  )
  VALUES
    (
      gh.operator_user_id,
      gh.property_id,
      created_res.id,
      'reservation_requested',
      'New reservation request received',
      'Nouvelle demande de reservation recue',
      format('%s requested %s room(s) (%s) from %s to %s.', p_guest_contact_name, p_rooms_requested, rt.name, p_check_in_date, p_check_out_date),
      format('%s a demande %s chambre(s) (%s) du %s au %s.', p_guest_contact_name, p_rooms_requested, rt.name, p_check_in_date, p_check_out_date)
    ),
    (
      p_guest_user_id,
      gh.property_id,
      created_res.id,
      'reservation_requested',
      'Reservation request submitted',
      'Demande de reservation envoyee',
      format('Your request %s at %s is awaiting operator review.', booking_ref, gh.name),
      format('Votre demande %s a %s est en attente de reponse de l''etablissement.', booking_ref, gh.name)
    );

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata
  )
  VALUES (
    p_guest_user_id,
    'regular_user',
    'reservation.created',
    'reservations',
    created_res.id,
    'info',
    jsonb_build_object(
      'bookingReference', booking_ref,
      'guesthouseId', p_guesthouse_id,
      'roomTypeId', p_room_type_id,
      'checkInDate', p_check_in_date,
      'checkOutDate', p_check_out_date,
      'totalMinorUnits', grand_total
    )
  );

  RETURN created_res;
END;
$$;

-- ============================================================================
-- 5. RESERVATION STATUS TRANSITION & CANCELLATION RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.transition_reservation_status(
  p_reservation_id UUID,
  p_actor_user_id UUID,
  p_next_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_is_admin_override BOOLEAN DEFAULT FALSE
)
RETURNS public.reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  res_row public.reservations;
  gh_row public.guesthouses;
  is_operator BOOLEAN := FALSE;
  is_guest BOOLEAN := FALSE;
  allowed_transition BOOLEAN := FALSE;
  prev_status TEXT;
  actor_role_label TEXT := 'guest';
  notif_type TEXT;
  notif_title_en TEXT;
  notif_title_fr TEXT;
  notif_body_en TEXT;
  notif_body_fr TEXT;
  target_notif_uid UUID;
BEGIN
  IF p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO res_row
  FROM public.reservations
  WHERE id = p_reservation_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF res_row.id IS NULL THEN
    RAISE EXCEPTION 'Reservation not found';
  END IF;

  prev_status := res_row.status;

  SELECT * INTO gh_row
  FROM public.guesthouses
  WHERE id = res_row.guesthouse_id;

  is_guest := (res_row.guest_user_id = p_actor_user_id);
  is_operator := public.can_manage_guesthouse(res_row.guesthouse_id, p_actor_user_id);

  IF NOT is_guest AND NOT is_operator AND NOT p_is_admin_override AND NOT public.is_admin(p_actor_user_id) THEN
    RAISE EXCEPTION 'Forbidden: you do not have permission to update this reservation';
  END IF;

  IF p_next_status IN ('accepted', 'rejected', 'confirmed', 'completed', 'no_show') THEN
    IF NOT is_operator AND NOT p_is_admin_override AND NOT public.is_admin(p_actor_user_id) THEN
      RAISE EXCEPTION 'Forbidden: only the guesthouse operator or administrator may set status %', p_next_status;
    END IF;
    actor_role_label := CASE WHEN p_is_admin_override OR public.is_admin(p_actor_user_id) THEN 'admin' ELSE 'operator' END;
  ELSIF p_next_status = 'cancelled' THEN
    actor_role_label := CASE
      WHEN is_guest THEN 'guest'
      WHEN is_operator THEN 'operator'
      ELSE 'admin'
    END;
  ELSE
    RAISE EXCEPTION 'Unsupported target reservation status: %', p_next_status;
  END IF;

  IF p_next_status = 'rejected' AND (p_reason IS NULL OR LENGTH(BTRIM(p_reason)) < 3) THEN
    RAISE EXCEPTION 'A rejection reason is required when rejecting a reservation';
  END IF;

  allowed_transition := (
    (res_row.status = 'pending' AND p_next_status IN ('accepted', 'rejected', 'confirmed', 'cancelled'))
    OR (res_row.status = 'accepted' AND p_next_status IN ('confirmed', 'rejected', 'cancelled'))
    OR (res_row.status = 'confirmed' AND p_next_status IN ('completed', 'no_show', 'cancelled'))
  );

  IF NOT allowed_transition THEN
    RAISE EXCEPTION 'Invalid reservation status transition from % to %', res_row.status, p_next_status;
  END IF;

  UPDATE public.reservations
  SET status = p_next_status,
      accepted_at = CASE WHEN p_next_status = 'accepted' THEN COALESCE(accepted_at, NOW()) ELSE accepted_at END,
      confirmed_at = CASE WHEN p_next_status = 'confirmed' THEN COALESCE(confirmed_at, NOW()) ELSE confirmed_at END,
      rejected_at = CASE WHEN p_next_status = 'rejected' THEN NOW() ELSE rejected_at END,
      cancelled_at = CASE WHEN p_next_status = 'cancelled' THEN NOW() ELSE cancelled_at END,
      completed_at = CASE WHEN p_next_status = 'completed' THEN NOW() ELSE completed_at END,
      rejection_reason = CASE WHEN p_next_status = 'rejected' THEN p_reason ELSE rejection_reason END,
      cancellation_reason = CASE WHEN p_next_status = 'cancelled' THEN p_reason ELSE cancellation_reason END,
      cancelled_by_user_id = CASE WHEN p_next_status = 'cancelled' THEN p_actor_user_id ELSE cancelled_by_user_id END,
      updated_at = NOW()
  WHERE id = p_reservation_id
  RETURNING * INTO res_row;

  INSERT INTO public.reservation_status_history (
    reservation_id, from_status, to_status, actor_user_id, actor_role, reason, notes
  )
  VALUES (
    p_reservation_id, prev_status, p_next_status, p_actor_user_id, actor_role_label, p_reason, p_notes
  );

  notif_type := CASE p_next_status
    WHEN 'accepted' THEN 'reservation_accepted'
    WHEN 'rejected' THEN 'reservation_rejected'
    WHEN 'confirmed' THEN 'reservation_confirmed'
    WHEN 'cancelled' THEN 'reservation_cancelled'
    WHEN 'completed' THEN 'reservation_completed'
    ELSE 'reservation_cancelled'
  END;

  target_notif_uid := CASE
    WHEN p_next_status = 'cancelled' AND is_guest THEN gh_row.operator_user_id
    ELSE res_row.guest_user_id
  END;

  notif_title_en := CASE p_next_status
    WHEN 'accepted' THEN 'Reservation request accepted'
    WHEN 'rejected' THEN 'Reservation request declined'
    WHEN 'confirmed' THEN 'Reservation confirmed'
    WHEN 'cancelled' THEN 'Reservation cancelled'
    WHEN 'completed' THEN 'Stay completed'
    WHEN 'no_show' THEN 'Reservation marked no-show'
    ELSE 'Reservation updated'
  END;

  notif_title_fr := CASE p_next_status
    WHEN 'accepted' THEN 'Demande de reservation acceptee'
    WHEN 'rejected' THEN 'Demande de reservation refusee'
    WHEN 'confirmed' THEN 'Reservation confirmee'
    WHEN 'cancelled' THEN 'Reservation annulee'
    WHEN 'completed' THEN 'Sejour termine'
    WHEN 'no_show' THEN 'Absence signalee'
    ELSE 'Reservation mise a jour'
  END;

  notif_body_en := format(
    'Booking %s at %s is now %s.%s',
    COALESCE(res_row.booking_reference, ''),
    gh_row.name,
    p_next_status,
    CASE WHEN p_reason IS NOT NULL THEN ' Reason: ' || p_reason ELSE '' END
  );

  notif_body_fr := format(
    'La reservation %s a %s est maintenant au statut %s.%s',
    COALESCE(res_row.booking_reference, ''),
    gh_row.name,
    p_next_status,
    CASE WHEN p_reason IS NOT NULL THEN ' Motif : ' || p_reason ELSE '' END
  );

  INSERT INTO public.notifications (
    user_id, property_id, reservation_id, type, title_en, title_fr, body_en, body_fr
  )
  VALUES (
    target_notif_uid, gh_row.property_id, res_row.id, notif_type,
    notif_title_en, notif_title_fr, notif_body_en, notif_body_fr
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, resource_type, resource_id, severity, metadata
  )
  VALUES (
    p_actor_user_id,
    'reservation.status_changed',
    'reservations',
    res_row.id,
    'info',
    jsonb_build_object('toStatus', p_next_status, 'reason', p_reason)
  );

  RETURN res_row;
END;
$$;

-- ============================================================================
-- 6. ANTI-TAMPER GUARD TRIGGER ON RESERVATIONS CLIENT MUTATIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_reservation_client_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.total_minor_units IS DISTINCT FROM OLD.total_minor_units
     OR NEW.nightly_subtotal_minor_units IS DISTINCT FROM OLD.nightly_subtotal_minor_units
     OR NEW.guest_user_id IS DISTINCT FROM OLD.guest_user_id
     OR NEW.guesthouse_id IS DISTINCT FROM OLD.guesthouse_id
     OR NEW.room_type_id IS DISTINCT FROM OLD.room_type_id
     OR NEW.check_in_date IS DISTINCT FROM OLD.check_in_date
     OR NEW.check_out_date IS DISTINCT FROM OLD.check_out_date
     OR NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    RAISE EXCEPTION 'Reservation status, dates, and pricing must be modified through trusted workflow RPCs';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_reservation_client_mutations ON public.reservations;
CREATE TRIGGER trg_guard_reservation_client_mutations
  BEFORE UPDATE ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_client_mutations();

-- ============================================================================
-- 7. PHASE 4 RLS POLICIES
-- ============================================================================

-- Guesthouses: public reads only approved + available bookable guesthouses; managers/admins read all own
DROP POLICY IF EXISTS "Operators and admins read guesthouses" ON public.guesthouses;
DROP POLICY IF EXISTS "Public read bookable guesthouses" ON public.guesthouses;
CREATE POLICY "Public read bookable guesthouses" ON public.guesthouses
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_guesthouse_bookable(id)
      OR public.can_manage_guesthouse(id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Operators manage own guesthouses" ON public.guesthouses;
CREATE POLICY "Operators manage own guesthouses" ON public.guesthouses
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(id, auth.uid()))
  WITH CHECK (
    operator_user_id = auth.uid()
    OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
    OR public.is_admin(auth.uid())
  );

-- Guesthouse details & Cancellation policies
DROP POLICY IF EXISTS "Public read bookable guesthouse details" ON public.guesthouse_details;
CREATE POLICY "Public read bookable guesthouse details" ON public.guesthouse_details
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

DROP POLICY IF EXISTS "Operators manage guesthouse details" ON public.guesthouse_details;
CREATE POLICY "Operators manage guesthouse details" ON public.guesthouse_details
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

DROP POLICY IF EXISTS "Public read cancellation policies" ON public.reservation_cancellation_policies;
CREATE POLICY "Public read cancellation policies" ON public.reservation_cancellation_policies
  FOR SELECT TO anon, authenticated
  USING (
    (is_active = TRUE AND public.is_guesthouse_bookable(guesthouse_id))
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

DROP POLICY IF EXISTS "Operators manage cancellation policies" ON public.reservation_cancellation_policies;
CREATE POLICY "Operators manage cancellation policies" ON public.reservation_cancellation_policies
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Room types & Room images
DROP POLICY IF EXISTS "Operators and admins read room types" ON public.room_types;
DROP POLICY IF EXISTS "Public read active room types of bookable guesthouses" ON public.room_types;
CREATE POLICY "Public read active room types of bookable guesthouses" ON public.room_types
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL AND (
      (is_active = TRUE AND public.is_guesthouse_bookable(guesthouse_id))
      OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "Operators manage own room types" ON public.room_types;
CREATE POLICY "Operators manage own room types" ON public.room_types
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

DROP POLICY IF EXISTS "Public read room type images" ON public.room_type_images;
CREATE POLICY "Public read room type images" ON public.room_type_images
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

DROP POLICY IF EXISTS "Operators manage room type images" ON public.room_type_images;
CREATE POLICY "Operators manage room type images" ON public.room_type_images
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Room inventory, availability & maintenance blocks
DROP POLICY IF EXISTS "Operators manage room inventory" ON public.room_inventory;
CREATE POLICY "Operators manage room inventory" ON public.room_inventory
  FOR ALL TO authenticated
  USING (deleted_at IS NULL AND public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

DROP POLICY IF EXISTS "Public read room availability overrides" ON public.room_availability;
CREATE POLICY "Public read room availability overrides" ON public.room_availability
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

DROP POLICY IF EXISTS "Operators manage room availability overrides" ON public.room_availability;
CREATE POLICY "Operators manage room availability overrides" ON public.room_availability
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

DROP POLICY IF EXISTS "Operators manage maintenance blocks" ON public.room_maintenance_blocks;
CREATE POLICY "Operators manage maintenance blocks" ON public.room_maintenance_blocks
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Reservations, Guests & History (strictly guest + operator + admin)
DROP POLICY IF EXISTS "Guests and admins read reservations" ON public.reservations;
DROP POLICY IF EXISTS "Guests operators and admins read reservations" ON public.reservations;
CREATE POLICY "Guests operators and admins read reservations" ON public.reservations
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      guest_user_id = auth.uid()
      OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Participants read reservation guests" ON public.reservation_guests;
CREATE POLICY "Participants read reservation guests" ON public.reservation_guests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.id = reservation_id
        AND (
          r.guest_user_id = auth.uid()
          OR public.can_manage_guesthouse(r.guesthouse_id, auth.uid())
          OR public.is_admin(auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "Participants read reservation status history" ON public.reservation_status_history;
CREATE POLICY "Participants read reservation status history" ON public.reservation_status_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.id = reservation_id
        AND (
          r.guest_user_id = auth.uid()
          OR public.can_manage_guesthouse(r.guesthouse_id, auth.uid())
          OR public.is_admin(auth.uid())
        )
    )
  );
-- <<< END 202611280012_phase4_availability_engine_rls_and_rpcs.sql

-- >>> BEGIN 202611280013_phase5_sales_land_commercial_transactions.sql
-- Migration: 202611280013_phase5_sales_land_commercial_transactions.sql
-- Purpose: Phase 5 Property Sales, Land Marketplace, Commercial Properties,
-- Supporting Private Documents, Buyer-Seller Conversations, Viewing Appointments,
-- Purchase Offers (+ History), Moderation History, and Report Triage Extensions.

-- ============================================================================
-- 1. EXTEND COMMERCIAL SUBCATEGORIES (HOTELS, RESTAURANTS, INDUSTRIAL)
-- ============================================================================

INSERT INTO public.property_subcategories (category_slug, slug, name_en, name_fr, sort_order) VALUES
  ('commercial-rent', 'hotel', 'Hotels & Hospitality', 'Hotels & Hebergements', 6),
  ('commercial-rent', 'restaurant', 'Restaurants & Cafes', 'Restaurants & Cafes', 7),
  ('commercial-rent', 'industrial_property', 'Industrial Properties', 'Biens industriels', 8),
  ('commercial-buy', 'hotel', 'Hotels & Hospitality', 'Hotels & Hebergements', 6),
  ('commercial-buy', 'restaurant', 'Restaurants & Cafes', 'Restaurants & Cafes', 7),
  ('commercial-buy', 'industrial_property', 'Industrial Properties', 'Biens industriels', 8)
ON CONFLICT (category_slug, slug) DO NOTHING;

-- ============================================================================
-- 2. EXTEND PROPERTIES LIFECYCLE & PHASE 5 SALES/LAND/COMMERCIAL COLUMNS
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'properties'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%moderation_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.properties DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.properties
  ADD CONSTRAINT properties_moderation_status_check
  CHECK (
    moderation_status IN (
      'draft',
      'pending_review',
      'approved',
      'published',
      'active',
      'under_offer',
      'sold',
      'rejected',
      'needs_correction',
      'withdrawn',
      'suspended',
      'expired',
      'archived'
    )
  );

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS view_count BIGINT NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  ADD COLUMN IF NOT EXISTS is_negotiable BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS price_per_sqm_minor_units BIGINT CHECK (price_per_sqm_minor_units IS NULL OR price_per_sqm_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS ready_for_occupation BOOLEAN,
  ADD COLUMN IF NOT EXISTS sold_declared_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sold_declared_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS title_verification_disclaimer_ack BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_properties_most_viewed
  ON public.properties (view_count DESC, published_at DESC)
  WHERE deleted_at IS NULL AND moderation_status IN ('approved', 'published', 'active', 'under_offer') AND availability_status = 'available';

CREATE INDEX IF NOT EXISTS idx_properties_land_size
  ON public.properties (land_size_sqm, price_minor_units)
  WHERE deleted_at IS NULL AND land_size_sqm IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_building_size
  ON public.properties (building_size_sqm, price_minor_units)
  WHERE deleted_at IS NULL AND building_size_sqm IS NOT NULL;

DROP INDEX IF EXISTS public.idx_properties_featured;
CREATE INDEX IF NOT EXISTS idx_properties_featured
  ON public.properties (featured_status, published_at DESC)
  WHERE deleted_at IS NULL AND moderation_status IN ('approved', 'published', 'active', 'under_offer') AND availability_status = 'available';

-- ============================================================================
-- 3. PROPERTY SALE DETAILS, LAND SPECIFICATIONS & COMMERCIAL SPECIFICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.property_sale_details (
  property_id UUID PRIMARY KEY REFERENCES public.properties(id) ON DELETE CASCADE,
  seller_type TEXT NOT NULL DEFAULT 'individual_owner'
    CHECK (seller_type IN ('individual_owner', 'independent_agent', 'agency_representative')),
  year_built SMALLINT CHECK (year_built IS NULL OR (year_built >= 1900 AND year_built <= 2100)),
  ready_for_occupation BOOLEAN NOT NULL DEFAULT TRUE,
  is_negotiable BOOLEAN NOT NULL DEFAULT FALSE,
  title_deed_available BOOLEAN NOT NULL DEFAULT FALSE,
  ownership_claim_type TEXT,
  legal_disclaimer_note TEXT NOT NULL DEFAULT 'Ownership and document indicators reflect seller declarations. RENTCAM does not verify legal title ownership unless explicitly marked.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.land_specifications (
  property_id UUID PRIMARY KEY REFERENCES public.properties(id) ON DELETE CASCADE,
  plot_size_sqm NUMERIC(12, 2) CHECK (plot_size_sqm IS NULL OR plot_size_sqm > 0),
  plot_size_hectares NUMERIC(10, 4) CHECK (plot_size_hectares IS NULL OR plot_size_hectares > 0),
  dimensions_label TEXT,
  road_access BOOLEAN NOT NULL DEFAULT TRUE,
  electricity_available BOOLEAN NOT NULL DEFAULT FALSE,
  water_available BOOLEAN NOT NULL DEFAULT FALSE,
  zoning_classification TEXT
    CHECK (zoning_classification IS NULL OR zoning_classification IN ('residential', 'commercial', 'mixed_use', 'agricultural', 'industrial')),
  title_status TEXT
    CHECK (title_status IS NULL OR title_status IN ('titre_foncier', 'land_certificate', 'customary_deed', 'allocation_letter', 'pending_title', 'other')),
  is_negotiable BOOLEAN NOT NULL DEFAULT FALSE,
  price_per_plot_minor_units BIGINT CHECK (price_per_plot_minor_units IS NULL OR price_per_plot_minor_units >= 0),
  price_per_sqm_minor_units BIGINT CHECK (price_per_sqm_minor_units IS NULL OR price_per_sqm_minor_units >= 0),
  seller_claim_disclaimer TEXT NOT NULL DEFAULT 'Land title status reflects the seller declaration; verify official records with MINDCAF / notary before transfer.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.commercial_specifications (
  property_id UUID PRIMARY KEY REFERENCES public.properties(id) ON DELETE CASCADE,
  commercial_subtype TEXT NOT NULL DEFAULT 'office'
    CHECK (commercial_subtype IN ('shop', 'office', 'warehouse', 'commercial_building', 'business_premises', 'hotel', 'restaurant', 'industrial_property')),
  transaction_mode TEXT NOT NULL DEFAULT 'rent'
    CHECK (transaction_mode IN ('rent', 'sale')),
  floor_area_sqm NUMERIC(12, 2) CHECK (floor_area_sqm IS NULL OR floor_area_sqm > 0),
  parking_spaces SMALLINT NOT NULL DEFAULT 0 CHECK (parking_spaces >= 0),
  floors_count SMALLINT NOT NULL DEFAULT 1 CHECK (floors_count >= 1),
  accessibility_notes TEXT,
  permitted_usage TEXT,
  facilities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  loading_bay BOOLEAN NOT NULL DEFAULT FALSE,
  three_phase_power BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_property_sale_details_updated_at ON public.property_sale_details;
CREATE TRIGGER trg_property_sale_details_updated_at BEFORE UPDATE ON public.property_sale_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_land_specifications_updated_at ON public.land_specifications;
CREATE TRIGGER trg_land_specifications_updated_at BEFORE UPDATE ON public.land_specifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_commercial_specifications_updated_at ON public.commercial_specifications;
CREATE TRIGGER trg_commercial_specifications_updated_at BEFORE UPDATE ON public.commercial_specifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. PRIVATE PROPERTY SUPPORTING DOCUMENTS & PRIVATE STORAGE BUCKET
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.property_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  document_type TEXT NOT NULL DEFAULT 'other'
    CHECK (document_type IN ('titre_foncier_scan', 'site_plan', 'building_permit', 'ownership_attestation', 'commercial_lease_template', 'other')),
  title TEXT NOT NULL,
  storage_bucket TEXT NOT NULL DEFAULT 'property-documents' CHECK (storage_bucket = 'property-documents'),
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  review_status TEXT NOT NULL DEFAULT 'seller_uploaded'
    CHECK (review_status IN ('seller_uploaded', 'admin_reviewed', 'flagged')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_property_documents_property
  ON public.property_documents (property_id, created_at DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_property_documents_updated_at ON public.property_documents;
CREATE TRIGGER trg_property_documents_updated_at BEFORE UPDATE ON public.property_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Strictly PRIVATE bucket (never public; only listing managers & verified admins via signed URL)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'property-documents',
  'property-documents',
  FALSE,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 15728640,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- ============================================================================
-- 5. BUYER-SELLER CONVERSATIONS & STRUCTURED THREAD MESSAGES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  assigned_agent_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  subject TEXT NOT NULL DEFAULT '',
  enquiry_type TEXT NOT NULL DEFAULT 'general'
    CHECK (enquiry_type IN ('general', 'rental', 'purchase', 'viewing', 'commercial_lease', 'land_enquiry')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'archived', 'closed')),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_message_preview TEXT NOT NULL DEFAULT '',
  buyer_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (buyer_unread_count >= 0),
  seller_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (seller_unread_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (buyer_user_id <> seller_user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_property_buyer_active
  ON public.conversations (property_id, buyer_user_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_buyer
  ON public.conversations (buyer_user_id, last_message_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_seller
  ON public.conversations (seller_user_id, last_message_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL DEFAULT 'buyer'
    CHECK (sender_role IN ('buyer', 'seller', 'agency', 'admin')),
  body TEXT NOT NULL CHECK (LENGTH(BTRIM(body)) >= 1 AND LENGTH(body) <= 4000),
  attachment_url TEXT,
  attachment_name TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_conversation_messages_thread
  ON public.conversation_messages (conversation_id, created_at ASC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_conversation_messages_updated_at ON public.conversation_messages;
CREATE TRIGGER trg_conversation_messages_updated_at BEFORE UPDATE ON public.conversation_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. VIEWING APPOINTMENTS (SCHEDULING, RESCHEDULING & DOUBLE-BOOKING PROTECTION)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.viewing_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  preferred_date DATE NOT NULL,
  preferred_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Africa/Douala',
  scheduled_start_at TIMESTAMPTZ NOT NULL,
  scheduled_end_at TIMESTAMPTZ NOT NULL,
  proposed_alternate_date DATE,
  proposed_alternate_time TEXT,
  proposed_alternate_at TIMESTAMPTZ,
  meeting_notes TEXT,
  seller_response_notes TEXT,
  cancellation_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'rescheduled', 'confirmed', 'cancelled')),
  responded_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (buyer_user_id <> seller_user_id),
  CHECK (scheduled_end_at > scheduled_start_at)
);

CREATE INDEX IF NOT EXISTS idx_viewing_appointments_property_slot
  ON public.viewing_appointments (property_id, scheduled_start_at, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_viewing_appointments_buyer
  ON public.viewing_appointments (buyer_user_id, scheduled_start_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_viewing_appointments_seller
  ON public.viewing_appointments (seller_user_id, scheduled_start_at DESC)
  WHERE deleted_at IS NULL;

-- Prevent overlapping confirmed/accepted viewing slots on the exact same property start slot
CREATE UNIQUE INDEX IF NOT EXISTS idx_viewing_no_double_confirm_slot
  ON public.viewing_appointments (property_id, scheduled_start_at)
  WHERE deleted_at IS NULL AND status IN ('accepted', 'confirmed');

DROP TRIGGER IF EXISTS trg_viewing_appointments_updated_at ON public.viewing_appointments;
CREATE TRIGGER trg_viewing_appointments_updated_at BEFORE UPDATE ON public.viewing_appointments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. PURCHASE OFFERS & IMMUTABLE OFFER HISTORY
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.purchase_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  offer_amount_minor_units BIGINT NOT NULL CHECK (offer_amount_minor_units > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  counter_amount_minor_units BIGINT CHECK (counter_amount_minor_units IS NULL OR counter_amount_minor_units > 0),
  message TEXT,
  seller_notes TEXT,
  financing_note TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'COUNTERED', 'WITHDRAWN', 'EXPIRED')),
  disclaimer_acknowledged BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  responded_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (buyer_user_id <> seller_user_id)
);

CREATE INDEX IF NOT EXISTS idx_purchase_offers_property_status
  ON public.purchase_offers (property_id, status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_purchase_offers_buyer
  ON public.purchase_offers (buyer_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_purchase_offers_seller
  ON public.purchase_offers (seller_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_offers_idempotency
  ON public.purchase_offers (buyer_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.purchase_offer_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id UUID NOT NULL REFERENCES public.purchase_offers(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  amount_minor_units BIGINT NOT NULL CHECK (amount_minor_units > 0),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_offer_history_offer
  ON public.purchase_offer_history (offer_id, created_at ASC);

DROP TRIGGER IF EXISTS trg_purchase_offers_updated_at ON public.purchase_offers;
CREATE TRIGGER trg_purchase_offers_updated_at BEFORE UPDATE ON public.purchase_offers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 8. REPORTS, MODERATION HISTORY & EXPANDED NOTIFICATIONS
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'property_reports'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%reason%'
  LOOP
    EXECUTE format('ALTER TABLE public.property_reports DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.property_reports
  ADD CONSTRAINT property_reports_reason_check
  CHECK (reason IN ('inaccurate_info', 'suspected_fraud', 'already_taken', 'inappropriate_content', 'duplicate_listing', 'misleading_pricing', 'other'));

ALTER TABLE public.property_reports
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolution_action TEXT
    CHECK (resolution_action IS NULL OR resolution_action IN ('no_action', 'listing_suspended', 'corrections_requested', 'marked_duplicate', 'dismissed')),
  ADD COLUMN IF NOT EXISTS resolution_notes TEXT,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.listing_moderation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  reviewer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listing_moderation_history_property
  ON public.listing_moderation_history (property_id, created_at DESC);

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'listing_under_offer',
      'listing_marked_sold',
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder',
      'message_received',
      'viewing_requested',
      'viewing_accepted',
      'viewing_rejected',
      'viewing_rescheduled',
      'viewing_confirmed',
      'viewing_cancelled',
      'offer_received',
      'offer_accepted',
      'offer_rejected',
      'offer_countered',
      'offer_withdrawn',
      'offer_expired',
      'property_reported'
    )
  );
-- <<< END 202611280013_phase5_sales_land_commercial_transactions.sql

-- >>> BEGIN 202611280014_phase5_rls_transitions_and_security.sql
-- Migration: 202611280014_phase5_rls_transitions_and_security.sql
-- Purpose: Enforce Row Level Security on all Phase 5 tables, lock down private
-- property-documents storage, enforce atomic offer & viewing transitions, and
-- allow safe view counting & seller sold/under_offer lifecycle declarations.

-- ============================================================================
-- 1. ENABLE RLS ON ALL PHASE 5 TABLES
-- ============================================================================

ALTER TABLE public.property_sale_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.land_specifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commercial_specifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viewing_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_offer_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_moderation_history ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. UPDATE VISIBILITY & MODERATION GUARD FOR PHASE 5 LIFECYCLE STATUSES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_property_publicly_visible(target_property_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties p
    WHERE p.id = target_property_id
      AND p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published', 'active', 'under_offer')
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
  );
$$;

DROP POLICY IF EXISTS "Public read approved available listings" ON public.properties;
CREATE POLICY "Public read approved available listings" ON public.properties
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND moderation_status IN ('approved', 'published', 'active', 'under_offer')
    AND availability_status = 'available'
    AND (expires_at IS NULL OR expires_at > NOW())
  );

-- Update moderation column guard to allow sellers to transition approved/published/active -> under_offer / sold
-- while strictly prohibiting self-approval or self-featuring.
CREATE OR REPLACE FUNCTION public.guard_property_moderation_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  material_changed BOOLEAN := FALSE;
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.moderation_status NOT IN ('draft', 'pending_review') THEN
      RAISE EXCEPTION 'Clients cannot publish properties directly; listings require admin approval';
    END IF;
    IF NEW.featured_status IS TRUE THEN
      RAISE EXCEPTION 'Clients cannot set featured_status';
    END IF;
    IF NEW.agency_id IS NOT NULL AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS NOT NULL AND (
      NEW.agency_id IS NULL OR NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id)
    ) THEN
      RAISE EXCEPTION 'Assigned agent must be an active member of the listing agency';
    END IF;
    NEW.published_at := NULL;
    NEW.rejection_reason := NULL;
    NEW.moderation_notes := NULL;
    NEW.view_count := 0;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'Unauthorized modification of owner_user_id';
    END IF;
    IF NEW.view_count IS DISTINCT FROM OLD.view_count THEN
      RAISE EXCEPTION 'Use increment_property_view_count RPC to update view counters';
    END IF;
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
      IF NEW.moderation_status IN ('under_offer', 'sold') THEN
        IF OLD.moderation_status NOT IN ('approved', 'published', 'active', 'under_offer') THEN
          RAISE EXCEPTION 'Only approved or active listings can be marked under_offer or sold';
        END IF;
      ELSIF OLD.moderation_status = 'under_offer' AND NEW.moderation_status IN ('approved', 'published', 'active') THEN
        NULL;
      ELSIF NEW.moderation_status NOT IN ('draft', 'pending_review', 'withdrawn', 'archived') THEN
        RAISE EXCEPTION 'Unauthorized modification of moderation_status';
      END IF;
    END IF;
    IF NEW.featured_status IS DISTINCT FROM OLD.featured_status THEN
      RAISE EXCEPTION 'Unauthorized modification of featured_status';
    END IF;
    IF NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Unauthorized modification of published_at';
    END IF;
    IF NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.moderation_notes IS DISTINCT FROM OLD.moderation_notes THEN
      RAISE EXCEPTION 'Unauthorized modification of administrator moderation notes';
    END IF;
    IF NEW.agency_id IS DISTINCT FROM OLD.agency_id
       AND NEW.agency_id IS NOT NULL
       AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS DISTINCT FROM OLD.assigned_agent_user_id
       AND NEW.assigned_agent_user_id IS NOT NULL THEN
      IF NEW.agency_id IS NULL OR NOT public.is_agency_admin(NEW.agency_id, auth.uid()) THEN
        RAISE EXCEPTION 'Only agency owners or managers can assign agency agents';
      END IF;
      IF NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id) THEN
        RAISE EXCEPTION 'Assigned agent must be an active member of the agency';
      END IF;
    END IF;

    material_changed := (
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.category_id IS DISTINCT FROM OLD.category_id
      OR NEW.property_type IS DISTINCT FROM OLD.property_type
      OR NEW.listing_type IS DISTINCT FROM OLD.listing_type
      OR NEW.price_minor_units IS DISTINCT FROM OLD.price_minor_units
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.rental_period IS DISTINCT FROM OLD.rental_period
      OR NEW.region_id IS DISTINCT FROM OLD.region_id
      OR NEW.city_id IS DISTINCT FROM OLD.city_id
      OR NEW.neighbourhood IS DISTINCT FROM OLD.neighbourhood
      OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.bedrooms IS DISTINCT FROM OLD.bedrooms
      OR NEW.bathrooms IS DISTINCT FROM OLD.bathrooms
      OR NEW.land_size_sqm IS DISTINCT FROM OLD.land_size_sqm
      OR NEW.building_size_sqm IS DISTINCT FROM OLD.building_size_sqm
      OR NEW.furnished_status IS DISTINCT FROM OLD.furnished_status
      OR NEW.property_condition IS DISTINCT FROM OLD.property_condition
      OR NEW.land_dimensions IS DISTINCT FROM OLD.land_dimensions
      OR NEW.zoning_type IS DISTINCT FROM OLD.zoning_type
      OR NEW.land_documentation IS DISTINCT FROM OLD.land_documentation
    );

    IF OLD.moderation_status IN ('approved', 'published', 'active', 'under_offer')
       AND NEW.moderation_status NOT IN ('withdrawn', 'archived', 'sold', 'under_offer')
       AND material_changed THEN
      NEW.moderation_status := 'pending_review';
      NEW.published_at := NULL;
      NEW.submitted_at := NOW();
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. RLS POLICIES FOR SPECS, PRIVATE DOCUMENTS, CONVERSATIONS, VIEWINGS, OFFERS
-- ============================================================================

-- Sale, Land, Commercial specifications: follow parent property public visibility + manager write
DROP POLICY IF EXISTS "Public read approved property sale details" ON public.property_sale_details;
CREATE POLICY "Public read approved property sale details" ON public.property_sale_details
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers write property sale details" ON public.property_sale_details;
CREATE POLICY "Managers write property sale details" ON public.property_sale_details
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Public read approved land specifications" ON public.land_specifications;
CREATE POLICY "Public read approved land specifications" ON public.land_specifications
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers write land specifications" ON public.land_specifications;
CREATE POLICY "Managers write land specifications" ON public.land_specifications
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Public read approved commercial specifications" ON public.commercial_specifications;
CREATE POLICY "Public read approved commercial specifications" ON public.commercial_specifications
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

DROP POLICY IF EXISTS "Managers write commercial specifications" ON public.commercial_specifications;
CREATE POLICY "Managers write commercial specifications" ON public.commercial_specifications
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

-- Private supporting documents: NEVER public! Strictly listing managers & admins only.
DROP POLICY IF EXISTS "Managers and admins read private property documents" ON public.property_documents;
CREATE POLICY "Managers and admins read private property documents" ON public.property_documents
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()))
  );

DROP POLICY IF EXISTS "Managers insert private property documents" ON public.property_documents;
CREATE POLICY "Managers insert private property documents" ON public.property_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND review_status = 'seller_uploaded'
    AND public.can_manage_property(property_id, auth.uid())
  );

DROP POLICY IF EXISTS "Managers and admins update private property documents" ON public.property_documents;
CREATE POLICY "Managers and admins update private property documents" ON public.property_documents
  FOR UPDATE TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()));

-- Lock down private property-documents storage bucket to owner/agency/admin ONLY
DROP POLICY IF EXISTS "Managers and admins read property documents storage" ON storage.objects;
CREATE POLICY "Managers and admins read property documents storage"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'property-documents'
  AND (
    (
      array_length(storage.foldername(name), 1) >= 2
      AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
    )
    OR public.is_admin(auth.uid())
  )
);

DROP POLICY IF EXISTS "Managers upload property documents storage" ON storage.objects;
CREATE POLICY "Managers upload property documents storage"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-documents'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
  AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
);

DROP POLICY IF EXISTS "Managers delete property documents storage" ON storage.objects;
CREATE POLICY "Managers delete property documents storage"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'property-documents'
  AND (
    (storage.foldername(name))[1] = auth.uid()::TEXT
    OR public.is_admin(auth.uid())
  )
);

-- Conversations: strictly buyer, seller/agency manager, or admin
DROP POLICY IF EXISTS "Participants read conversations" ON public.conversations;
CREATE POLICY "Participants read conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR assigned_agent_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Buyers initiate conversations on visible listings" ON public.conversations;
CREATE POLICY "Buyers initiate conversations on visible listings" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND public.is_property_publicly_visible(property_id)
  );

DROP POLICY IF EXISTS "Participants update conversations" ON public.conversations;
CREATE POLICY "Participants update conversations" ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

-- Conversation messages: strictly participants of parent conversation
DROP POLICY IF EXISTS "Participants read conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants read conversation messages" ON public.conversation_messages
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
        AND c.deleted_at IS NULL
        AND (
          c.buyer_user_id = auth.uid()
          OR c.seller_user_id = auth.uid()
          OR c.assigned_agent_user_id = auth.uid()
          OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, auth.uid()))
          OR public.is_admin(auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "Participants send conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants send conversation messages" ON public.conversation_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
        AND c.deleted_at IS NULL
        AND (
          c.buyer_user_id = auth.uid()
          OR c.seller_user_id = auth.uid()
          OR c.assigned_agent_user_id = auth.uid()
          OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, auth.uid()))
        )
    )
  );

DROP POLICY IF EXISTS "Participants mark conversation messages read" ON public.conversation_messages;
CREATE POLICY "Participants mark conversation messages read" ON public.conversation_messages
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_id
        AND (
          c.buyer_user_id = auth.uid()
          OR c.seller_user_id = auth.uid()
          OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, auth.uid()))
        )
    )
  );

-- Viewing appointments: strictly buyer, seller/agency manager, or admin
DROP POLICY IF EXISTS "Participants read viewing appointments" ON public.viewing_appointments;
CREATE POLICY "Participants read viewing appointments" ON public.viewing_appointments
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Buyers request viewing appointments on visible listings" ON public.viewing_appointments;
CREATE POLICY "Buyers request viewing appointments on visible listings" ON public.viewing_appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND status = 'pending'
    AND public.is_property_publicly_visible(property_id)
  );

DROP POLICY IF EXISTS "Participants update viewing appointments" ON public.viewing_appointments;
CREATE POLICY "Participants update viewing appointments" ON public.viewing_appointments
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

-- Purchase offers & immutable offer history
DROP POLICY IF EXISTS "Participants read purchase offers" ON public.purchase_offers;
CREATE POLICY "Participants read purchase offers" ON public.purchase_offers
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Buyers submit purchase offers on visible listings" ON public.purchase_offers;
CREATE POLICY "Buyers submit purchase offers on visible listings" ON public.purchase_offers
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND status = 'PENDING'
    AND public.is_property_publicly_visible(property_id)
  );

DROP POLICY IF EXISTS "Participants update purchase offers" ON public.purchase_offers;
CREATE POLICY "Participants update purchase offers" ON public.purchase_offers
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Participants read purchase offer history" ON public.purchase_offer_history;
CREATE POLICY "Participants read purchase offer history" ON public.purchase_offer_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.purchase_offers o
      WHERE o.id = offer_id
        AND (
          o.buyer_user_id = auth.uid()
          OR o.seller_user_id = auth.uid()
          OR (o.agency_id IS NOT NULL AND public.is_agency_member(o.agency_id, auth.uid()))
          OR public.is_admin(auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS "Admins and managers read listing moderation history" ON public.listing_moderation_history;
CREATE POLICY "Admins and managers read listing moderation history" ON public.listing_moderation_history
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()) OR public.can_manage_property(property_id, auth.uid()));

-- ============================================================================
-- 4. SERVER-ENFORCED RPCS (VIEW COUNT, OFFER STATE MACHINE, LIFECYCLE)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.increment_property_view_count(target_property_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_count BIGINT;
BEGIN
  UPDATE public.properties
  SET view_count = view_count + 1
  WHERE id = target_property_id
    AND deleted_at IS NULL
    AND moderation_status IN ('approved', 'published', 'active', 'under_offer')
    AND availability_status = 'available'
  RETURNING view_count INTO next_count;

  RETURN COALESCE(next_count, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_or_respond_offer_atomic(
  p_action TEXT,
  p_actor_user_id UUID,
  p_property_id UUID DEFAULT NULL,
  p_offer_id UUID DEFAULT NULL,
  p_amount_minor_units BIGINT DEFAULT NULL,
  p_counter_amount_minor_units BIGINT DEFAULT NULL,
  p_message TEXT DEFAULT NULL,
  p_financing_note TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS public.purchase_offers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  prop_rec public.properties;
  offer_rec public.purchase_offers;
  updated_offer public.purchase_offers;
  is_seller BOOLEAN := FALSE;
  is_buyer BOOLEAN := FALSE;
  prev_status TEXT;
  next_status TEXT;
  actor_role_label TEXT;
BEGIN
  IF p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_action = 'submit' THEN
    IF p_property_id IS NULL OR p_amount_minor_units IS NULL OR p_amount_minor_units <= 0 THEN
      RAISE EXCEPTION 'Valid property ID and positive XAF offer amount are required';
    END IF;

    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO offer_rec
      FROM public.purchase_offers
      WHERE buyer_user_id = p_actor_user_id AND idempotency_key = p_idempotency_key
      LIMIT 1;
      IF offer_rec.id IS NOT NULL THEN
        RETURN offer_rec;
      END IF;
    END IF;

    SELECT * INTO prop_rec
    FROM public.properties
    WHERE id = p_property_id AND deleted_at IS NULL
    FOR UPDATE;

    IF prop_rec.id IS NULL OR prop_rec.moderation_status NOT IN ('approved', 'published', 'active', 'under_offer')
       OR prop_rec.availability_status <> 'available' THEN
      RAISE EXCEPTION 'Listing is not open for purchase offers';
    END IF;

    IF prop_rec.owner_user_id = p_actor_user_id THEN
      RAISE EXCEPTION 'Sellers cannot submit offers on their own listings';
    END IF;

    INSERT INTO public.purchase_offers (
      property_id,
      buyer_user_id,
      seller_user_id,
      agency_id,
      offer_amount_minor_units,
      currency_code,
      message,
      financing_note,
      status,
      disclaimer_acknowledged,
      expires_at,
      idempotency_key
    )
    VALUES (
      prop_rec.id,
      p_actor_user_id,
      prop_rec.owner_user_id,
      prop_rec.agency_id,
      p_amount_minor_units,
      prop_rec.currency_code,
      p_message,
      p_financing_note,
      'PENDING',
      TRUE,
      NOW() + INTERVAL '14 days',
      p_idempotency_key
    )
    RETURNING * INTO updated_offer;

    INSERT INTO public.purchase_offer_history (
      offer_id, property_id, from_status, to_status, amount_minor_units, actor_user_id, actor_role, notes
    )
    VALUES (
      updated_offer.id, prop_rec.id, NULL, 'PENDING', p_amount_minor_units, p_actor_user_id, 'buyer', p_message
    );

    RETURN updated_offer;
  END IF;

  SELECT * INTO offer_rec
  FROM public.purchase_offers
  WHERE id = p_offer_id AND deleted_at IS NULL
  FOR UPDATE;

  IF offer_rec.id IS NULL THEN
    RAISE EXCEPTION 'Purchase offer not found';
  END IF;

  is_buyer := (offer_rec.buyer_user_id = p_actor_user_id);
  is_seller := (
    offer_rec.seller_user_id = p_actor_user_id
    OR (offer_rec.agency_id IS NOT NULL AND public.is_agency_member(offer_rec.agency_id, p_actor_user_id))
  );

  prev_status := offer_rec.status;

  IF p_action = 'withdraw' THEN
    IF NOT is_buyer THEN
      RAISE EXCEPTION 'Only the submitting buyer can withdraw an offer';
    END IF;
    IF prev_status NOT IN ('PENDING', 'COUNTERED') THEN
      RAISE EXCEPTION 'Offer in status % cannot be withdrawn', prev_status;
    END IF;
    next_status := 'WITHDRAWN';
    actor_role_label := 'buyer';
  ELSIF p_action = 'accept_counter' THEN
    IF NOT is_buyer OR prev_status <> 'COUNTERED' THEN
      RAISE EXCEPTION 'Only the buyer can accept a COUNTERED offer';
    END IF;
    next_status := 'ACCEPTED';
    actor_role_label := 'buyer';
  ELSIF p_action = 'accept' THEN
    IF NOT is_seller OR prev_status <> 'PENDING' THEN
      RAISE EXCEPTION 'Only the seller or agency can accept a PENDING offer';
    END IF;
    next_status := 'ACCEPTED';
    actor_role_label := 'seller';
  ELSIF p_action = 'reject' THEN
    IF NOT (is_seller OR is_buyer) OR prev_status NOT IN ('PENDING', 'COUNTERED') THEN
      RAISE EXCEPTION 'Offer in status % cannot be rejected', prev_status;
    END IF;
    next_status := 'REJECTED';
    actor_role_label := CASE WHEN is_seller THEN 'seller' ELSE 'buyer' END;
  ELSIF p_action = 'counter' THEN
    IF NOT is_seller OR prev_status <> 'PENDING' THEN
      RAISE EXCEPTION 'Only the seller or agency can counter a PENDING offer';
    END IF;
    IF p_counter_amount_minor_units IS NULL OR p_counter_amount_minor_units <= 0 THEN
      RAISE EXCEPTION 'Positive XAF counter-offer amount is required';
    END IF;
    next_status := 'COUNTERED';
    actor_role_label := 'seller';
  ELSE
    RAISE EXCEPTION 'Unsupported offer action: %', p_action;
  END IF;

  UPDATE public.purchase_offers
  SET status = next_status,
      counter_amount_minor_units = CASE WHEN next_status = 'COUNTERED' THEN p_counter_amount_minor_units ELSE counter_amount_minor_units END,
      seller_notes = CASE WHEN is_seller AND p_message IS NOT NULL THEN p_message ELSE seller_notes END,
      responded_by_user_id = p_actor_user_id,
      responded_at = NOW()
  WHERE id = offer_rec.id
  RETURNING * INTO updated_offer;

  INSERT INTO public.purchase_offer_history (
    offer_id, property_id, from_status, to_status, amount_minor_units, actor_user_id, actor_role, notes
  )
  VALUES (
    offer_rec.id,
    offer_rec.property_id,
    prev_status,
    next_status,
    CASE
      WHEN next_status = 'COUNTERED' THEN p_counter_amount_minor_units
      WHEN prev_status = 'COUNTERED' AND next_status = 'ACCEPTED' THEN COALESCE(offer_rec.counter_amount_minor_units, offer_rec.offer_amount_minor_units)
      ELSE offer_rec.offer_amount_minor_units
    END,
    p_actor_user_id,
    actor_role_label,
    p_message
  );

  RETURN updated_offer;
END;
$$;
-- <<< END 202611280014_phase5_rls_transitions_and_security.sql

-- >>> BEGIN 202611300015_phase6_maps_geolocation_privacy.sql
-- Migration: 202611300015_phase6_maps_geolocation_privacy.sql
-- Purpose: Phase 6 Advanced Maps, Geolocation, Coordinate Validation,
-- Location Privacy Controls, Cameroon Neighbourhood Coordinates, and Admin Location Audits.

-- ============================================================================
-- 1. EXTEND PROPERTIES WITH PHASE 6 GEOLOCATION, PRECISION & PRIVACY FIELDS
-- ============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS street_or_landmark TEXT,
  ADD COLUMN IF NOT EXISTS location_precision TEXT NOT NULL DEFAULT 'missing'
    CHECK (location_precision IN ('exact', 'approximate', 'city_only', 'missing')),
  ADD COLUMN IF NOT EXISTS location_visibility TEXT NOT NULL DEFAULT 'approximate'
    CHECK (location_visibility IN ('exact', 'approximate')),
  ADD COLUMN IF NOT EXISTS coordinate_status TEXT NOT NULL DEFAULT 'missing'
    CHECK (coordinate_status IN ('unverified', 'verified', 'invalid', 'missing', 'flagged')),
  ADD COLUMN IF NOT EXISTS coordinate_source TEXT NOT NULL DEFAULT 'none'
    CHECK (coordinate_source IN ('owner_pin', 'geocoded', 'admin_verified', 'city_centroid', 'none')),
  ADD COLUMN IF NOT EXISTS location_verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS location_verified_at TIMESTAMPTZ;

-- Enforce valid WGS84 latitude/longitude ranges and paired non-null coordinates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_lat_range_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_lat_range_check
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_lng_range_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_lng_range_check
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_coord_pair_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_coord_pair_check
      CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL));
  END IF;
END $$;

-- Normalize existing rows that already store coordinates
UPDATE public.properties
SET
  location_precision = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND location_precision = 'missing' THEN 'exact'
    ELSE location_precision
  END,
  coordinate_status = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_status = 'missing' THEN 'unverified'
    ELSE coordinate_status
  END,
  coordinate_source = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_source = 'none' THEN 'owner_pin'
    ELSE coordinate_source
  END;

-- Spatial bounding-box B-tree index & admin coordinate-status index
CREATE INDEX IF NOT EXISTS idx_properties_lat_lng
  ON public.properties (latitude, longitude)
  WHERE deleted_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_location_audit
  ON public.properties (coordinate_status, location_precision, city_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cities_lat_lng
  ON public.cities (latitude, longitude)
  WHERE is_active = TRUE AND latitude IS NOT NULL AND longitude IS NOT NULL;

-- ============================================================================
-- 2. SEED VERIFIED COORDINATES FOR POPULAR CAMEROON NEIGHBOURHOODS
-- ============================================================================

UPDATE public.property_locations pl
SET
  latitude = v.lat,
  longitude = v.lng
FROM (
  VALUES
    ('yaounde', 'bastos', 3.893800, 11.514300),
    ('yaounde', 'golf', 3.889100, 11.503400),
    ('yaounde', 'odza', 3.797500, 11.547200),
    ('yaounde', 'omnisports', 3.885600, 11.539800),
    ('yaounde', 'nlongkak', 3.881100, 11.522700),
    ('douala', 'bonapriso', 4.027900, 9.701600),
    ('douala', 'bonanjo', 4.043500, 9.687900),
    ('douala', 'akwa', 4.049600, 9.698700),
    ('douala', 'makepe', 4.079200, 9.744500),
    ('douala', 'logpom', 4.084600, 9.776400),
    ('buea', 'molyko', 4.158300, 9.286900),
    ('buea', 'gra-buea', 4.154400, 9.236700),
    ('limbe', 'down-beach', 4.014900, 9.208900),
    ('limbe', 'mile-4', 4.045100, 9.189200),
    ('kribi', 'mpangou', 2.943800, 9.910200),
    ('kribi', 'ngoye', 2.912500, 9.898400),
    ('bamenda', 'up-station', 5.952200, 10.152600),
    ('bafoussam', 'tamdja', 5.475400, 10.422300)
) AS v(city_slug, loc_slug, lat, lng)
JOIN public.cities c ON c.slug = v.city_slug
WHERE pl.city_id = c.id
  AND pl.slug = v.loc_slug
  AND (pl.latitude IS NULL OR pl.longitude IS NULL);

-- ============================================================================
-- 3. EXTEND REPORT REASONS WITH LOCATION-SPECIFIC ISSUES + AUDIT EVENTS TABLE
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'property_reports'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%reason%'
  LOOP
    EXECUTE format('ALTER TABLE public.property_reports DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.property_reports
  ADD CONSTRAINT property_reports_reason_check
  CHECK (
    reason IN (
      'inaccurate_info',
      'suspected_fraud',
      'already_taken',
      'inappropriate_content',
      'duplicate_listing',
      'misleading_pricing',
      'wrong_location',
      'inaccurate_coordinates',
      'other'
    )
  );

CREATE TABLE IF NOT EXISTS public.location_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous_latitude NUMERIC(9, 6),
  previous_longitude NUMERIC(9, 6),
  new_latitude NUMERIC(9, 6),
  new_longitude NUMERIC(9, 6),
  previous_precision TEXT,
  new_precision TEXT,
  previous_visibility TEXT,
  new_visibility TEXT,
  previous_status TEXT,
  new_status TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_location_audit_events_property
  ON public.location_audit_events (property_id, created_at DESC);
-- <<< END 202611300015_phase6_maps_geolocation_privacy.sql

-- >>> BEGIN 202611300016_phase6_spatial_rls_and_rpcs.sql
-- Migration: 202611300016_phase6_spatial_rls_and_rpcs.sql
-- Purpose: Phase 6 Row Level Security for location audits, moderation/location column guards,
-- pure PostgreSQL Haversine spatial calculations, deterministic privacy displacement,
-- and secure geospatial search RPCs.

-- ============================================================================
-- 1. ENABLE RLS ON LOCATION AUDIT EVENTS (ADMIN ONLY)
-- ============================================================================

ALTER TABLE public.location_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read location audit events" ON public.location_audit_events;
CREATE POLICY "Admins read location audit events" ON public.location_audit_events
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins insert location audit events" ON public.location_audit_events;
CREATE POLICY "Admins insert location audit events" ON public.location_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));

-- ============================================================================
-- 2. EXTEND PROPERTY GUARD TRIGGER TO PROTECT ADMIN LOCATION VERIFICATION FIELDS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_property_moderation_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  material_changed BOOLEAN := FALSE;
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.moderation_status NOT IN ('draft', 'pending_review') THEN
      RAISE EXCEPTION 'Clients cannot publish properties directly; listings require admin approval';
    END IF;
    IF NEW.featured_status IS TRUE THEN
      RAISE EXCEPTION 'Clients cannot set featured_status';
    END IF;
    IF NEW.agency_id IS NOT NULL AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS NOT NULL AND (
      NEW.agency_id IS NULL OR NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id)
    ) THEN
      RAISE EXCEPTION 'Assigned agent must be an active member of the listing agency';
    END IF;
    IF NEW.coordinate_status = 'verified' OR NEW.location_verified_by IS NOT NULL OR NEW.location_verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only administrators can verify property coordinates';
    END IF;
    IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
      IF NEW.coordinate_status = 'missing' THEN
        NEW.coordinate_status := 'unverified';
      END IF;
      IF NEW.location_precision = 'missing' THEN
        NEW.location_precision := CASE
          WHEN NEW.location_visibility = 'approximate' THEN 'approximate'
          ELSE 'exact'
        END;
      END IF;
    ELSE
      NEW.coordinate_status := 'missing';
      NEW.location_precision := 'missing';
      NEW.coordinate_source := 'none';
    END IF;
    NEW.published_at := NULL;
    NEW.rejection_reason := NULL;
    NEW.moderation_notes := NULL;
    NEW.view_count := 0;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'Unauthorized modification of owner_user_id';
    END IF;
    IF NEW.view_count IS DISTINCT FROM OLD.view_count THEN
      RAISE EXCEPTION 'Use increment_property_view_count RPC to update view counters';
    END IF;
    IF NEW.location_verified_by IS DISTINCT FROM OLD.location_verified_by
       OR NEW.location_verified_at IS DISTINCT FROM OLD.location_verified_at THEN
      RAISE EXCEPTION 'Only administrators can modify location verification metadata';
    END IF;
    IF NEW.coordinate_status IS DISTINCT FROM OLD.coordinate_status
       AND NEW.coordinate_status = 'verified' THEN
      RAISE EXCEPTION 'Only administrators can mark coordinates as verified';
    END IF;
    IF NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
      IF NEW.moderation_status IN ('under_offer', 'sold') THEN
        IF OLD.moderation_status NOT IN ('approved', 'published', 'active', 'under_offer') THEN
          RAISE EXCEPTION 'Only approved or active listings can be marked under_offer or sold';
        END IF;
      ELSIF OLD.moderation_status = 'under_offer' AND NEW.moderation_status IN ('approved', 'published', 'active') THEN
        NULL;
      ELSIF NEW.moderation_status NOT IN ('draft', 'pending_review', 'withdrawn', 'archived') THEN
        RAISE EXCEPTION 'Unauthorized modification of moderation_status';
      END IF;
    END IF;
    IF NEW.featured_status IS DISTINCT FROM OLD.featured_status THEN
      RAISE EXCEPTION 'Unauthorized modification of featured_status';
    END IF;
    IF NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Unauthorized modification of published_at';
    END IF;
    IF NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.moderation_notes IS DISTINCT FROM OLD.moderation_notes THEN
      RAISE EXCEPTION 'Unauthorized modification of administrator moderation notes';
    END IF;
    IF NEW.agency_id IS DISTINCT FROM OLD.agency_id
       AND NEW.agency_id IS NOT NULL
       AND NOT public.is_agency_member(NEW.agency_id, auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: caller is not an active member of the target agency';
    END IF;
    IF NEW.assigned_agent_user_id IS DISTINCT FROM OLD.assigned_agent_user_id
       AND NEW.assigned_agent_user_id IS NOT NULL THEN
      IF NEW.agency_id IS NULL OR NOT public.is_agency_admin(NEW.agency_id, auth.uid()) THEN
        RAISE EXCEPTION 'Only agency owners or managers can assign agency agents';
      END IF;
      IF NOT public.is_agency_member(NEW.agency_id, NEW.assigned_agent_user_id) THEN
        RAISE EXCEPTION 'Assigned agent must be an active member of the agency';
      END IF;
    END IF;

    -- Reset coordinate verification when owner changes coordinates
    IF NEW.latitude IS DISTINCT FROM OLD.latitude OR NEW.longitude IS DISTINCT FROM OLD.longitude THEN
      NEW.location_verified_by := NULL;
      NEW.location_verified_at := NULL;
      IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
        NEW.coordinate_status := 'missing';
        NEW.location_precision := 'missing';
        NEW.coordinate_source := 'none';
      ELSE
        NEW.coordinate_status := 'unverified';
      END IF;
    END IF;

    material_changed := (
      NEW.title IS DISTINCT FROM OLD.title
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.category_id IS DISTINCT FROM OLD.category_id
      OR NEW.property_type IS DISTINCT FROM OLD.property_type
      OR NEW.listing_type IS DISTINCT FROM OLD.listing_type
      OR NEW.price_minor_units IS DISTINCT FROM OLD.price_minor_units
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.rental_period IS DISTINCT FROM OLD.rental_period
      OR NEW.region_id IS DISTINCT FROM OLD.region_id
      OR NEW.city_id IS DISTINCT FROM OLD.city_id
      OR NEW.neighbourhood IS DISTINCT FROM OLD.neighbourhood
      OR NEW.address IS DISTINCT FROM OLD.address
      OR NEW.street_or_landmark IS DISTINCT FROM OLD.street_or_landmark
      OR NEW.latitude IS DISTINCT FROM OLD.latitude
      OR NEW.longitude IS DISTINCT FROM OLD.longitude
      OR NEW.bedrooms IS DISTINCT FROM OLD.bedrooms
      OR NEW.bathrooms IS DISTINCT FROM OLD.bathrooms
      OR NEW.land_size_sqm IS DISTINCT FROM OLD.land_size_sqm
      OR NEW.building_size_sqm IS DISTINCT FROM OLD.building_size_sqm
      OR NEW.furnished_status IS DISTINCT FROM OLD.furnished_status
      OR NEW.property_condition IS DISTINCT FROM OLD.property_condition
      OR NEW.land_dimensions IS DISTINCT FROM OLD.land_dimensions
      OR NEW.zoning_type IS DISTINCT FROM OLD.zoning_type
      OR NEW.land_documentation IS DISTINCT FROM OLD.land_documentation
    );

    IF OLD.moderation_status IN ('approved', 'published', 'active', 'under_offer')
       AND NEW.moderation_status NOT IN ('withdrawn', 'archived', 'sold', 'under_offer')
       AND material_changed THEN
      NEW.moderation_status := 'pending_review';
      NEW.published_at := NULL;
      NEW.submitted_at := NOW();
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. HAVERSINE DISTANCE & DETERMINISTIC APPROXIMATE-COORDINATE PRIVACY RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.haversine_distance_km(
  lat1 NUMERIC,
  lng1 NUMERIC,
  lat2 NUMERIC,
  lng2 NUMERIC
)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    CASE
      WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL
      ELSE ROUND(
        (
          6371.0 * 2.0 * ASIN(
            LEAST(
              1.0,
              SQRT(
                POWER(SIN(RADIANS(lat2 - lat1) / 2.0), 2)
                + COS(RADIANS(lat1)) * COS(RADIANS(lat2))
                * POWER(SIN(RADIANS(lng2 - lng1) / 2.0), 2)
              )
            )
          )
        )::NUMERIC,
        2
      )
    END;
$$;

CREATE OR REPLACE FUNCTION public.public_property_coordinates(
  prop_id UUID,
  raw_lat NUMERIC,
  raw_lng NUMERIC,
  visibility TEXT
)
RETURNS TABLE (public_latitude NUMERIC, public_longitude NUMERIC)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  hash_bytes BYTEA;
  angle_seed BIGINT;
  radius_seed BIGINT;
  angle_rad NUMERIC;
  offset_meters NUMERIC;
  delta_lat NUMERIC;
  delta_lng NUMERIC;
  cos_lat NUMERIC;
BEGIN
  IF raw_lat IS NULL OR raw_lng IS NULL THEN
    RETURN QUERY SELECT NULL::NUMERIC, NULL::NUMERIC;
    RETURN;
  END IF;

  IF visibility = 'exact' THEN
    RETURN QUERY SELECT ROUND(raw_lat, 6), ROUND(raw_lng, 6);
    RETURN;
  END IF;

  -- Deterministic ~420m-680m offset seeded by property UUID so public pins stay stable
  -- across requests without leaking exact home coordinates.
  hash_bytes := decode(md5(prop_id::TEXT), 'hex');
  angle_seed := (get_byte(hash_bytes, 0) * 256) + get_byte(hash_bytes, 1);
  radius_seed := (get_byte(hash_bytes, 2) * 256) + get_byte(hash_bytes, 3);
  angle_rad := ((ABS(angle_seed) % 360)::NUMERIC * PI()) / 180.0;
  offset_meters := 420.0 + (ABS(radius_seed) % 260)::NUMERIC;

  delta_lat := (offset_meters * COS(angle_rad)) / 111320.0;
  cos_lat := GREATEST(0.2, ABS(COS(RADIANS(raw_lat))));
  delta_lng := (offset_meters * SIN(angle_rad)) / (111320.0 * cos_lat);

  RETURN QUERY
  SELECT
    ROUND(GREATEST(-90.0, LEAST(90.0, raw_lat + delta_lat)), 6),
    ROUND(GREATEST(-180.0, LEAST(180.0, raw_lng + delta_lng)), 6);
END;
$$;

CREATE OR REPLACE FUNCTION public.search_properties_geo(
  center_lat NUMERIC DEFAULT NULL,
  center_lng NUMERIC DEFAULT NULL,
  radius_km NUMERIC DEFAULT NULL,
  bbox_south NUMERIC DEFAULT NULL,
  bbox_north NUMERIC DEFAULT NULL,
  bbox_west NUMERIC DEFAULT NULL,
  bbox_east NUMERIC DEFAULT NULL,
  max_results INTEGER DEFAULT 200
)
RETURNS TABLE (
  property_id UUID,
  public_latitude NUMERIC,
  public_longitude NUMERIC,
  distance_km NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      p.id,
      pc.public_latitude,
      pc.public_longitude
    FROM public.properties p
    CROSS JOIN LATERAL public.public_property_coordinates(
      p.id,
      p.latitude,
      p.longitude,
      p.location_visibility
    ) pc
    WHERE p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published', 'active', 'under_offer')
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
      AND p.latitude IS NOT NULL
      AND p.longitude IS NOT NULL
      AND p.coordinate_status <> 'invalid'
  ),
  filtered AS (
    SELECT
      b.id,
      b.public_latitude,
      b.public_longitude,
      public.haversine_distance_km(center_lat, center_lng, b.public_latitude, b.public_longitude) AS dist_km
    FROM base b
    WHERE (
      bbox_south IS NULL OR bbox_north IS NULL OR bbox_west IS NULL OR bbox_east IS NULL
      OR (
        b.public_latitude BETWEEN bbox_south AND bbox_north
        AND b.public_longitude BETWEEN bbox_west AND bbox_east
      )
    )
  )
  SELECT
    f.id AS property_id,
    f.public_latitude,
    f.public_longitude,
    f.dist_km AS distance_km
  FROM filtered f
  WHERE radius_km IS NULL OR center_lat IS NULL OR center_lng IS NULL OR f.dist_km <= radius_km
  ORDER BY f.dist_km ASC NULLS LAST
  LIMIT LEAST(GREATEST(COALESCE(max_results, 200), 1), 500);
$$;
-- <<< END 202611300016_phase6_spatial_rls_and_rpcs.sql

-- >>> BEGIN 202612020017_phase7_trust_verification_reviews_fraud.sql
-- Migration: 202612020017_phase7_trust_verification_reviews_fraud.sql
-- Purpose: Phase 7 Trust, Identity Verification, Agency Verification, Property Document Verification,
-- Genuine Experience-Gated Reviews & Ratings, Multi-Entity Fraud Reporting, Audit Trails & Data Retention.

-- ============================================================================
-- 1. COUNTRY-CONFIGURABLE VERIFICATION RULES & DATA RETENTION POLICIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.country_verification_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code TEXT NOT NULL,
  verification_scope TEXT NOT NULL CHECK (verification_scope IN ('individual', 'agency', 'property')),
  required_documents JSONB NOT NULL DEFAULT '[]'::JSONB,
  optional_documents JSONB NOT NULL DEFAULT '[]'::JSONB,
  guidance_en TEXT NOT NULL,
  guidance_fr TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_code, verification_scope)
);

DROP TRIGGER IF EXISTS trg_country_verification_rules_updated_at ON public.country_verification_rules;
CREATE TRIGGER trg_country_verification_rules_updated_at
  BEFORE UPDATE ON public.country_verification_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.country_verification_rules (
  country_code,
  verification_scope,
  required_documents,
  optional_documents,
  guidance_en,
  guidance_fr
)
VALUES
  (
    'CM',
    'individual',
    '["national_id", "passport", "drivers_license", "resident_permit"]'::JSONB,
    '["proof_of_address"]'::JSONB,
    'Upload a clear, uncropped photo or PDF of one valid Cameroon government ID (CNI, Passport, Driver''s License, or Resident Permit). Files are stored privately and visible only to authorized trust reviewers.',
    'Televersez une photo claire ou un PDF d''une piece d''identite officielle valide au Cameroun (CNI, Passeport, Permis de conduire ou Carte de sejour). Les fichiers restent strictement prives.'
  ),
  (
    'CM',
    'agency',
    '["rccm_certificate", "niu_tax_card", "authorized_rep_id"]'::JSONB,
    '["agency_mandate_letter", "office_lease_proof"]'::JSONB,
    'Provide your Cameroon RCCM (Trade Register) certificate, NIU Taxpayer Card, and an authorized representative ID. Verification confirms submitted business records were reviewed; it is not a legal guarantee.',
    'Fournissez votre registre de commerce (RCCM), carte de contribuable (NIU) et piece d''identite du representant autorise. La verification atteste de la revue des documents soumis.'
  ),
  (
    'CM',
    'property',
    '["ownership_or_mandate_evidence"]'::JSONB,
    '["titre_foncier_scan", "site_plan", "building_permit", "guesthouse_license"]'::JSONB,
    'Submit supporting authority documents (land title extract, ownership attestation, lease mandate, or hospitality permit). Reviewed listings display "Listing Reviewed" or "Documents Reviewed" — never "Legally Verified Title" without official registry verification.',
    'Soumettez vos justificatifs (extrait de titre foncier, attestation de propriete, mandat de gestion ou autorisation d''hebergement). La mention indique uniquement la revue des documents.'
  ),
  (
    'DEFAULT',
    'individual',
    '["national_id", "passport", "drivers_license"]'::JSONB,
    '["proof_of_address"]'::JSONB,
    'Upload one valid government-issued photo ID (National ID, Passport, or Driver''s License). Documents remain private and encrypted at rest.',
    'Televersez une piece d''identite officielle avec photo (CNI, Passeport ou Permis). Vos documents restent strictement prives.'
  ),
  (
    'DEFAULT',
    'agency',
    '["business_registration", "tax_registration", "authorized_rep_id"]'::JSONB,
    '["professional_license"]'::JSONB,
    'Upload official company registration, tax identification, and authorized representative verification documents for your jurisdiction.',
    'Televersez l''immatriculation de l''entreprise, l''identifiant fiscal et la piece du representant autorise.'
  ),
  (
    'DEFAULT',
    'property',
    '["ownership_or_mandate_evidence"]'::JSONB,
    '["title_deed", "management_mandate"]'::JSONB,
    'Upload property ownership or management authorization evidence for optional listing verification.',
    'Televersez un justificatif de propriete ou mandat de gestion pour la verification facultative de l''annonce.'
  )
ON CONFLICT (country_code, verification_scope) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.data_retention_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_key TEXT NOT NULL UNIQUE,
  label_en TEXT NOT NULL,
  label_fr TEXT NOT NULL,
  retention_days INTEGER NOT NULL CHECK (retention_days >= 0 AND retention_days <= 3650),
  auto_purge_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  description_en TEXT NOT NULL,
  description_fr TEXT NOT NULL,
  last_purge_run_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_data_retention_policies_updated_at ON public.data_retention_policies;
CREATE TRIGGER trg_data_retention_policies_updated_at
  BEFORE UPDATE ON public.data_retention_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.data_retention_policies (
  policy_key,
  label_en,
  label_fr,
  retention_days,
  auto_purge_enabled,
  description_en,
  description_fr
)
VALUES
  (
    'identity_approved_docs',
    'Approved Identity Verification Files',
    'Documents d''identite approuves',
    90,
    FALSE,
    'Private ID images may be purged 90 days after verification approval while preserving verified status and audit timestamp.',
    'Les justificatifs d''identite peuvent etre purges 90 jours apres approbation tout en conservant le statut verifie et le journal d''audit.'
  ),
  (
    'identity_rejected_or_expired_docs',
    'Rejected or Expired Identity Files',
    'Documents d''identite refuses ou expires',
    30,
    TRUE,
    'Rejected, withdrawn, or expired identity uploads are scheduled for purge after 30 days.',
    'Les fichiers d''identite refuses ou expires sont programmes pour suppression apres 30 jours.'
  ),
  (
    'agency_verification_docs',
    'Agency Business Registration Files',
    'Documents d''immatriculation d''agence',
    365,
    FALSE,
    'Corporate registration records are retained for 365 days or until manual administrator purge.',
    'Les justificatifs d''entreprise sont conserves 365 jours ou jusqu''a suppression manuelle par un administrateur.'
  ),
  (
    'property_verification_docs',
    'Property Authority & Title Files',
    'Justificatifs de propriete et mandats',
    365,
    FALSE,
    'Private property verification files remain private and may be purged upon listing archival or owner request.',
    'Les justificatifs immobiliers restent prives et peuvent etre supprimes lors de l''archivage de l''annonce.'
  )
ON CONFLICT (policy_key) DO NOTHING;

-- ============================================================================
-- 2. INDIVIDUAL IDENTITY VERIFICATION APPLICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.identity_verification_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL DEFAULT 'CM',
  legal_name TEXT NOT NULL CHECK (char_length(trim(legal_name)) >= 2 AND char_length(legal_name) <= 160),
  document_type TEXT NOT NULL
    CHECK (document_type IN ('national_id', 'passport', 'drivers_license', 'resident_permit', 'gov_id', 'other')),
  document_last4 TEXT CHECK (document_last4 IS NULL OR char_length(document_last4) <= 6),
  issuing_country_code TEXT NOT NULL DEFAULT 'CM',
  workflow_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (workflow_status IN (
      'NOT_SUBMITTED',
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED'
    )),
  applicant_notes TEXT,
  admin_feedback TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ,
  submission_count INTEGER NOT NULL DEFAULT 1,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_identity_verification_current_user
  ON public.identity_verification_applications (user_id)
  WHERE is_current = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_identity_verification_status
  ON public.identity_verification_applications (workflow_status, updated_at DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_identity_verification_applications_updated_at ON public.identity_verification_applications;
CREATE TRIGGER trg_identity_verification_applications_updated_at
  BEFORE UPDATE ON public.identity_verification_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. AGENCY VERIFICATION EXTENSIONS (REUSES & EXTENDS PUBLIC.AGENCIES)
-- ============================================================================

ALTER TABLE public.agencies
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT 'CM',
  ADD COLUMN IF NOT EXISTS authorized_representative_name TEXT,
  ADD COLUMN IF NOT EXISTS verification_workflow_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
    CHECK (verification_workflow_status IN (
      'NOT_SUBMITTED',
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED'
    )),
  ADD COLUMN IF NOT EXISTS verification_feedback TEXT,
  ADD COLUMN IF NOT EXISTS verification_expires_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.agency_verification_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES public.agencies(id) ON DELETE CASCADE,
  submitted_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  registered_business_name TEXT NOT NULL CHECK (char_length(trim(registered_business_name)) >= 2),
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) >= 2),
  registration_number TEXT NOT NULL CHECK (char_length(trim(registration_number)) >= 2),
  tax_identifier TEXT,
  country_code TEXT NOT NULL DEFAULT 'CM',
  business_address TEXT NOT NULL CHECK (char_length(trim(business_address)) >= 4),
  official_email CITEXT NOT NULL,
  official_phone TEXT NOT NULL CHECK (official_phone ~ '^\+[1-9][0-9]{7,14}$'),
  authorized_representative_name TEXT NOT NULL CHECK (char_length(trim(authorized_representative_name)) >= 2),
  authorized_representative_role TEXT NOT NULL DEFAULT 'Managing Director',
  workflow_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (workflow_status IN (
      'NOT_SUBMITTED',
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED'
    )),
  applicant_notes TEXT,
  admin_feedback TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  retention_expires_at TIMESTAMPTZ,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_verification_current
  ON public.agency_verification_applications (agency_id)
  WHERE is_current = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_agency_verification_status
  ON public.agency_verification_applications (workflow_status, updated_at DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_agency_verification_applications_updated_at ON public.agency_verification_applications;
CREATE TRIGGER trg_agency_verification_applications_updated_at
  BEFORE UPDATE ON public.agency_verification_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. PROPERTY LISTING VERIFICATION (SEPARATE FROM PUBLICATION APPROVAL)
-- ============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS property_verification_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
    CHECK (property_verification_status IN (
      'NOT_SUBMITTED',
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED'
    )),
  ADD COLUMN IF NOT EXISTS property_verification_scope TEXT NOT NULL DEFAULT 'none'
    CHECK (property_verification_scope IN ('none', 'documents_reviewed', 'ownership_evidenced', 'agency_authorized')),
  ADD COLUMN IF NOT EXISTS property_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS property_verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.property_verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  requested_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  claim_type TEXT NOT NULL DEFAULT 'owner_authority'
    CHECK (claim_type IN ('owner_authority', 'land_title_review', 'agency_mandate', 'guesthouse_permit')),
  verification_scope TEXT NOT NULL DEFAULT 'documents_reviewed'
    CHECK (verification_scope IN ('documents_reviewed', 'ownership_evidenced', 'agency_authorized')),
  workflow_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (workflow_status IN (
      'NOT_SUBMITTED',
      'PENDING',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED'
    )),
  supporting_document_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  applicant_notes TEXT,
  admin_feedback TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_property_verification_current
  ON public.property_verification_requests (property_id)
  WHERE is_current = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_property_verification_status
  ON public.property_verification_requests (workflow_status, updated_at DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_property_verification_requests_updated_at ON public.property_verification_requests;
CREATE TRIGGER trg_property_verification_requests_updated_at
  BEFORE UPDATE ON public.property_verification_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. PRIVATE VERIFICATION DOCUMENTS, BUCKET & ACCESS AUDIT LOGS
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'verification-documents',
  'verification-documents',
  FALSE,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

CREATE TABLE IF NOT EXISTS public.verification_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('identity', 'agency', 'property')),
  identity_application_id UUID REFERENCES public.identity_verification_applications(id) ON DELETE CASCADE,
  agency_application_id UUID REFERENCES public.agency_verification_applications(id) ON DELETE CASCADE,
  property_verification_request_id UUID REFERENCES public.property_verification_requests(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  document_label TEXT NOT NULL,
  storage_bucket TEXT NOT NULL DEFAULT 'verification-documents'
    CHECK (storage_bucket IN ('verification-documents', 'property-documents')),
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'reviewed', 'rejected', 'purged')),
  retention_expires_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ,
  purged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_verification_documents_owner
  ON public.verification_documents (owner_user_id, target_type, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_verification_documents_identity
  ON public.verification_documents (identity_application_id)
  WHERE identity_application_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_verification_documents_agency
  ON public.verification_documents (agency_application_id)
  WHERE agency_application_id IS NOT NULL AND deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_verification_documents_updated_at ON public.verification_documents;
CREATE TRIGGER trg_verification_documents_updated_at
  BEFORE UPDATE ON public.verification_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.verification_document_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.verification_documents(id) ON DELETE CASCADE,
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_role TEXT NOT NULL,
  access_reason TEXT NOT NULL DEFAULT 'admin_verification_review',
  signed_url_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verification_doc_access_doc
  ON public.verification_document_access_logs (document_id, created_at DESC);

-- ============================================================================
-- 6. GENUINE EXPERIENCE-GATED REVIEWS, SUB-RATINGS, RESPONSES & EDIT HISTORY
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'reviews'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%property_id IS NOT NULL%guesthouse_id IS NOT NULL%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%target_user_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.reviews DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS target_type TEXT NOT NULL DEFAULT 'property'
    CHECK (target_type IN ('property', 'guesthouse', 'owner', 'agency')),
  ADD COLUMN IF NOT EXISTS target_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS agency_id UUID REFERENCES public.agencies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS eligibility_type TEXT NOT NULL DEFAULT 'completed_stay'
    CHECK (eligibility_type IN ('completed_stay', 'verified_rental', 'verified_transaction', 'admin_verified_interaction')),
  ADD COLUMN IF NOT EXISTS eligibility_reference_id TEXT,
  ADD COLUMN IF NOT EXISTS communication_rating SMALLINT CHECK (communication_rating IS NULL OR communication_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS accuracy_rating SMALLINT CHECK (accuracy_rating IS NULL OR accuracy_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS professionalism_rating SMALLINT CHECK (professionalism_rating IS NULL OR professionalism_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS responsiveness_rating SMALLINT CHECK (responsiveness_rating IS NULL OR responsiveness_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS title TEXT CHECK (title IS NULL OR char_length(title) <= 140),
  ADD COLUMN IF NOT EXISTS comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 2500),
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'published'
    CHECK (moderation_status IN ('published', 'flagged', 'hidden', 'removed')),
  ADD COLUMN IF NOT EXISTS spam_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS spam_score SMALLINT NOT NULL DEFAULT 0 CHECK (spam_score >= 0),
  ADD COLUMN IF NOT EXISTS moderation_notes TEXT,
  ADD COLUMN IF NOT EXISTS moderated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS edit_count SMALLINT NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  ADD COLUMN IF NOT EXISTS edit_deadline_at TIMESTAMPTZ;

ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_target_anchor_check;

ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_target_anchor_check
  CHECK (
    property_id IS NOT NULL
    OR guesthouse_id IS NOT NULL
    OR target_user_id IS NOT NULL
    OR agency_id IS NOT NULL
  );

ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_no_self_review_check;

ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_no_self_review_check
  CHECK (target_user_id IS NULL OR author_user_id <> target_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_author_reservation
  ON public.reviews (author_user_id, reservation_id)
  WHERE reservation_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_unique_author_experience
  ON public.reviews (
    author_user_id,
    target_type,
    COALESCE(property_id, guesthouse_id, target_user_id, agency_id),
    COALESCE(eligibility_reference_id, '')
  )
  WHERE deleted_at IS NULL AND eligibility_reference_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reviews_public_lookup
  ON public.reviews (moderation_status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.review_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL UNIQUE REFERENCES public.reviews(id) ON DELETE CASCADE,
  responder_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (char_length(trim(body)) >= 3 AND char_length(body) <= 1500),
  moderation_status TEXT NOT NULL DEFAULT 'published'
    CHECK (moderation_status IN ('published', 'hidden', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

DROP TRIGGER IF EXISTS trg_review_responses_updated_at ON public.review_responses;
CREATE TRIGGER trg_review_responses_updated_at
  BEFORE UPDATE ON public.review_responses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.review_edit_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  editor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  previous_rating SMALLINT NOT NULL,
  new_rating SMALLINT NOT NULL,
  previous_comment TEXT,
  new_comment TEXT,
  edit_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_review_edit_history_review
  ON public.review_edit_history (review_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.verified_review_eligibilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reviewer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('property', 'guesthouse', 'owner', 'agency')),
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  guesthouse_id UUID REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  agency_id UUID REFERENCES public.agencies(id) ON DELETE CASCADE,
  eligibility_type TEXT NOT NULL CHECK (eligibility_type IN ('verified_rental', 'verified_transaction', 'admin_verified_interaction')),
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verified_review_eligibilities_user
  ON public.verified_review_eligibilities (reviewer_user_id, created_at DESC);

-- ============================================================================
-- 7. MULTI-ENTITY FRAUD REPORTS, MODERATION ACTIONS & EXPANDED NOTIFICATIONS
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'property_reports'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%reason%'
  LOOP
    EXECUTE format('ALTER TABLE public.property_reports DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.property_reports
  ADD CONSTRAINT property_reports_reason_check
  CHECK (
    reason IN (
      'inaccurate_info',
      'suspected_fraud',
      'suspected_scam',
      'fake_property',
      'unauthorized_listing',
      'suspicious_seller',
      'already_taken',
      'inappropriate_content',
      'duplicate_listing',
      'misleading_pricing',
      'wrong_location',
      'inaccurate_coordinates',
      'other'
    )
  );

CREATE TABLE IF NOT EXISTS public.trust_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('property', 'profile', 'agency', 'message', 'review')),
  entity_id UUID NOT NULL,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_agency_id UUID REFERENCES public.agencies(id) ON DELETE CASCADE,
  target_message_id UUID REFERENCES public.conversation_messages(id) ON DELETE CASCADE,
  target_review_id UUID REFERENCES public.reviews(id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (
    reason IN (
      'suspected_scam',
      'fake_property',
      'misleading_pricing',
      'already_taken',
      'unauthorized_listing',
      'suspicious_seller',
      'fake_agency',
      'abusive_behavior',
      'spam',
      'fake_review',
      'inaccurate_info',
      'wrong_location',
      'inappropriate_content',
      'other'
    )
  ),
  details TEXT CHECK (details IS NULL OR char_length(details) <= 2000),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'under_review', 'resolved', 'dismissed')),
  resolution_action TEXT CHECK (
    resolution_action IS NULL OR resolution_action IN (
      'no_action',
      'warning_issued',
      'listing_suspended',
      'listing_corrections_requested',
      'user_suspended',
      'agency_suspended',
      'review_hidden',
      'review_removed',
      'message_flagged',
      'dismissed'
    )
  ),
  resolution_notes TEXT,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trust_reports_status_created
  ON public.trust_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trust_reports_reporter
  ON public.trust_reports (reporter_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trust_reports_entity
  ON public.trust_reports (entity_type, entity_id);

DROP TRIGGER IF EXISTS trg_trust_reports_updated_at ON public.trust_reports;
CREATE TRIGGER trg_trust_reports_updated_at
  BEFORE UPDATE ON public.trust_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_type TEXT NOT NULL CHECK (
    target_type IN ('identity_verification', 'agency_verification', 'property_verification', 'property', 'profile', 'agency', 'review', 'trust_report', 'verification_document')
  ),
  target_id UUID NOT NULL,
  action TEXT NOT NULL,
  reason TEXT,
  notes TEXT,
  previous_state TEXT,
  new_state TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_moderation_actions_target
  ON public.moderation_actions (target_type, target_id, created_at DESC);

-- Expand notifications CHECK constraint cleanly for Phase 7 events (never includes PII or document numbers)
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'listing_under_offer',
      'listing_marked_sold',
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder',
      'message_received',
      'viewing_requested',
      'viewing_accepted',
      'viewing_rejected',
      'viewing_rescheduled',
      'viewing_confirmed',
      'viewing_cancelled',
      'offer_received',
      'offer_accepted',
      'offer_rejected',
      'offer_countered',
      'offer_withdrawn',
      'offer_expired',
      'property_reported',
      'identity_verification_submitted',
      'identity_verification_under_review',
      'identity_verification_approved',
      'identity_verification_rejected',
      'identity_verification_more_info',
      'agency_verification_submitted',
      'agency_verification_approved',
      'agency_verification_rejected',
      'agency_verification_more_info',
      'property_verification_submitted',
      'property_verification_approved',
      'property_verification_rejected',
      'property_verification_more_info',
      'review_received',
      'review_response_received',
      'trust_report_resolved'
    )
  );
-- <<< END 202612020017_phase7_trust_verification_reviews_fraud.sql

-- >>> BEGIN 202612020018_phase7_trust_rls_security_and_rpcs.sql
-- Migration: 202612020018_phase7_trust_rls_security_and_rpcs.sql
-- Purpose: Enable Row Level Security on all Phase 7 tables, protect sensitive verification
-- documents in private storage, block self-verification privilege escalation, and provide
-- safe public reputation & review summary functions.

-- ============================================================================
-- 1. ENABLE ROW LEVEL SECURITY ON ALL PHASE 7 TABLES
-- ============================================================================

ALTER TABLE public.country_verification_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verification_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_verification_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_document_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_edit_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verified_review_eligibilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trust_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 2. ANTI-SELF-VERIFICATION & INTEGRITY TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_identity_application_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.workflow_status IN ('UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'EXPIRED')
     AND (TG_OP = 'INSERT' OR NEW.workflow_status IS DISTINCT FROM OLD.workflow_status) THEN
    INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
    VALUES (
      auth.uid(),
      'security.identity_self_verification_blocked',
      'identity_verification_applications',
      COALESCE(NEW.id, auth.uid()),
      'critical',
      jsonb_build_object('attempted_status', NEW.workflow_status)
    );
    RAISE EXCEPTION 'Only authorized trust administrators may decide identity verification outcomes';
  END IF;

  IF NEW.reviewed_by IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only authorized administrators may set verification reviewer metadata';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_identity_application_columns ON public.identity_verification_applications;
CREATE TRIGGER trg_guard_identity_application_columns
  BEFORE INSERT OR UPDATE ON public.identity_verification_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_identity_application_columns();

CREATE OR REPLACE FUNCTION public.guard_agency_application_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.workflow_status IN ('UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'EXPIRED')
     AND (TG_OP = 'INSERT' OR NEW.workflow_status IS DISTINCT FROM OLD.workflow_status) THEN
    RAISE EXCEPTION 'Only authorized trust administrators may decide agency verification outcomes';
  END IF;

  IF NEW.reviewed_by IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Only authorized administrators may set agency reviewer metadata';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_agency_application_columns ON public.agency_verification_applications;
CREATE TRIGGER trg_guard_agency_application_columns
  BEFORE INSERT OR UPDATE ON public.agency_verification_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_agency_application_columns();

CREATE OR REPLACE FUNCTION public.guard_property_verification_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.property_verification_status IS DISTINCT FROM OLD.property_verification_status
     OR NEW.property_verification_scope IS DISTINCT FROM OLD.property_verification_scope
     OR NEW.property_verified_at IS DISTINCT FROM OLD.property_verified_at
     OR NEW.property_verified_by IS DISTINCT FROM OLD.property_verified_by THEN
    RAISE EXCEPTION 'Clients cannot directly verify property listings';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_property_verification_columns ON public.properties;
CREATE TRIGGER trg_guard_property_verification_columns
  BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.guard_property_verification_columns();

-- ============================================================================
-- 3. RLS POLICIES FOR PHASE 7 TABLES
-- ============================================================================

-- Country verification rules: public read active rules, admin write
DROP POLICY IF EXISTS "Public read active country verification rules" ON public.country_verification_rules;
CREATE POLICY "Public read active country verification rules"
  ON public.country_verification_rules FOR SELECT
  USING (is_active = TRUE OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins manage country verification rules" ON public.country_verification_rules;
CREATE POLICY "Admins manage country verification rules"
  ON public.country_verification_rules FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Data retention policies: authenticated read summary, admins manage
DROP POLICY IF EXISTS "Authenticated read data retention policies" ON public.data_retention_policies;
CREATE POLICY "Authenticated read data retention policies"
  ON public.data_retention_policies FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Admins manage data retention policies" ON public.data_retention_policies;
CREATE POLICY "Admins manage data retention policies"
  ON public.data_retention_policies FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Identity verification applications: strictly owner or admin (NEVER public)
DROP POLICY IF EXISTS "Users and admins read own identity verification" ON public.identity_verification_applications;
CREATE POLICY "Users and admins read own identity verification"
  ON public.identity_verification_applications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users submit own identity verification" ON public.identity_verification_applications;
CREATE POLICY "Users submit own identity verification"
  ON public.identity_verification_applications FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING'));

DROP POLICY IF EXISTS "Users update own pending identity verification" ON public.identity_verification_applications;
CREATE POLICY "Users update own pending identity verification"
  ON public.identity_verification_applications FOR UPDATE TO authenticated
  USING ((user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING', 'MORE_INFORMATION_REQUIRED', 'REJECTED')) OR public.is_admin(auth.uid()))
  WITH CHECK ((user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING')) OR public.is_admin(auth.uid()));

-- Agency verification applications: agency admins or platform admins
DROP POLICY IF EXISTS "Agency admins and platform admins read agency verification" ON public.agency_verification_applications;
CREATE POLICY "Agency admins and platform admins read agency verification"
  ON public.agency_verification_applications FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR public.is_agency_admin(agency_id, auth.uid())
    OR submitted_by_user_id = auth.uid()
  );

DROP POLICY IF EXISTS "Agency admins submit agency verification" ON public.agency_verification_applications;
CREATE POLICY "Agency admins submit agency verification"
  ON public.agency_verification_applications FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND (
      public.is_agency_admin(agency_id, auth.uid())
      OR EXISTS (SELECT 1 FROM public.agencies a WHERE a.id = agency_id AND a.owner_user_id = auth.uid())
    )
    AND workflow_status IN ('NOT_SUBMITTED', 'PENDING')
  );

DROP POLICY IF EXISTS "Agency admins and platform admins update agency verification" ON public.agency_verification_applications;
CREATE POLICY "Agency admins and platform admins update agency verification"
  ON public.agency_verification_applications FOR UPDATE TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR (public.is_agency_admin(agency_id, auth.uid()) AND workflow_status IN ('NOT_SUBMITTED', 'PENDING', 'MORE_INFORMATION_REQUIRED', 'REJECTED'))
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    OR (public.is_agency_admin(agency_id, auth.uid()) AND workflow_status IN ('NOT_SUBMITTED', 'PENDING'))
  );

-- Property verification requests: property managers or admins
DROP POLICY IF EXISTS "Property managers and admins read property verification requests" ON public.property_verification_requests;
CREATE POLICY "Property managers and admins read property verification requests"
  ON public.property_verification_requests FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR requested_by_user_id = auth.uid()
    OR public.can_manage_property(property_id, auth.uid())
  );

DROP POLICY IF EXISTS "Property managers submit property verification requests" ON public.property_verification_requests;
CREATE POLICY "Property managers submit property verification requests"
  ON public.property_verification_requests FOR INSERT TO authenticated
  WITH CHECK (
    requested_by_user_id = auth.uid()
    AND public.can_manage_property(property_id, auth.uid())
    AND workflow_status = 'PENDING'
  );

-- Verification documents: uploader or authorized admin ONLY (NEVER public)
DROP POLICY IF EXISTS "Owners and admins read verification document metadata" ON public.verification_documents;
CREATE POLICY "Owners and admins read verification document metadata"
  ON public.verification_documents FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Owners insert own verification document metadata" ON public.verification_documents;
CREATE POLICY "Owners insert own verification document metadata"
  ON public.verification_documents FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS "Admins update verification document metadata" ON public.verification_documents;
CREATE POLICY "Admins update verification document metadata"
  ON public.verification_documents FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Verification document access logs: admins only
DROP POLICY IF EXISTS "Admins read verification document access logs" ON public.verification_document_access_logs;
CREATE POLICY "Admins read verification document access logs"
  ON public.verification_document_access_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- Reviews: extend read policy so published non-deleted reviews are readable publicly
DROP POLICY IF EXISTS "Public read published reviews" ON public.reviews;
CREATE POLICY "Public read published reviews"
  ON public.reviews FOR SELECT
  USING (deleted_at IS NULL AND moderation_status = 'published');

DROP POLICY IF EXISTS "Eligible authors insert reviews" ON public.reviews;
CREATE POLICY "Eligible authors insert reviews"
  ON public.reviews FOR INSERT TO authenticated
  WITH CHECK (
    author_user_id = auth.uid()
    AND (target_user_id IS NULL OR target_user_id <> auth.uid())
  );

DROP POLICY IF EXISTS "Authors update own review within window or admins moderate" ON public.reviews;
CREATE POLICY "Authors update own review within window or admins moderate"
  ON public.reviews FOR UPDATE TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR (author_user_id = auth.uid() AND (edit_deadline_at IS NULL OR NOW() <= edit_deadline_at))
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    OR (author_user_id = auth.uid() AND moderation_status IN ('published', 'flagged'))
  );

-- Review responses: public read published, target owner/agency creates once
DROP POLICY IF EXISTS "Public read published review responses" ON public.review_responses;
CREATE POLICY "Public read published review responses"
  ON public.review_responses FOR SELECT
  USING (deleted_at IS NULL AND moderation_status = 'published');

DROP POLICY IF EXISTS "Authors and admins read review edit history" ON public.review_edit_history;
CREATE POLICY "Authors and admins read review edit history"
  ON public.review_edit_history FOR SELECT TO authenticated
  USING (editor_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users and admins read verified review eligibilities" ON public.verified_review_eligibilities;
CREATE POLICY "Users and admins read verified review eligibilities"
  ON public.verified_review_eligibilities FOR SELECT TO authenticated
  USING (reviewer_user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Trust reports: confidential — only reporter and admins may read
DROP POLICY IF EXISTS "Reporters and admins read trust reports" ON public.trust_reports;
CREATE POLICY "Reporters and admins read trust reports"
  ON public.trust_reports FOR SELECT TO authenticated
  USING (reporter_user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Authenticated users submit trust reports" ON public.trust_reports;
CREATE POLICY "Authenticated users submit trust reports"
  ON public.trust_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_user_id = auth.uid());

DROP POLICY IF EXISTS "Admins moderate trust reports" ON public.trust_reports;
CREATE POLICY "Admins moderate trust reports"
  ON public.trust_reports FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Moderation actions: admins read only
DROP POLICY IF EXISTS "Admins read moderation actions" ON public.moderation_actions;
CREATE POLICY "Admins read moderation actions"
  ON public.moderation_actions FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 4. PRIVATE STORAGE POLICIES FOR 'verification-documents' (NO PUBLIC ACCESS)
-- ============================================================================

DROP POLICY IF EXISTS "Users upload own private verification documents" ON storage.objects;
CREATE POLICY "Users upload own private verification documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Users and admins read private verification documents" ON storage.objects;
CREATE POLICY "Users and admins read private verification documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users and admins delete private verification documents" ON storage.objects;
CREATE POLICY "Users and admins delete private verification documents"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.is_admin(auth.uid())
    )
  );

-- ============================================================================
-- 5. SAFE PUBLIC REPUTATION & REVIEW SUMMARY RPC (NO PII OR DOC EXPOSURE)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_reputation_summary(
  p_target_type TEXT,
  p_target_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  res_json JSONB;
  avg_rating NUMERIC(3, 2);
  total_reviews INTEGER;
  active_listings INTEGER;
BEGIN
  IF p_target_type = 'owner' THEN
    SELECT
      COALESCE(ROUND(AVG(r.rating)::NUMERIC, 2), 0),
      COUNT(r.id)
    INTO avg_rating, total_reviews
    FROM public.reviews r
    WHERE r.deleted_at IS NULL
      AND r.moderation_status = 'published'
      AND (
        r.target_user_id = p_target_id
        OR r.property_id IN (SELECT id FROM public.properties WHERE owner_user_id = p_target_id AND deleted_at IS NULL)
      );

    SELECT COUNT(*)
    INTO active_listings
    FROM public.properties p
    WHERE p.owner_user_id = p_target_id
      AND p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published', 'active', 'under_offer')
      AND p.availability_status = 'available';

    SELECT jsonb_build_object(
      'targetType', 'owner',
      'targetId', p.id,
      'displayName', COALESCE(NULLIF(trim(p.full_name), ''), 'RENTCAM Member'),
      'avatarUrl', p.avatar_url,
      'memberSince', p.created_at,
      'accountCategory', p.primary_account_category,
      'identityVerified', (p.verification_status = 'verified'),
      'activeListingsCount', active_listings,
      'averageRating', CASE WHEN total_reviews > 0 THEN avg_rating ELSE NULL END,
      'reviewsCount', total_reviews
    )
    INTO res_json
    FROM public.profiles p
    WHERE p.id = p_target_id AND p.deleted_at IS NULL;

    RETURN res_json;
  ELSIF p_target_type = 'agency' THEN
    SELECT
      COALESCE(ROUND(AVG(r.rating)::NUMERIC, 2), 0),
      COUNT(r.id)
    INTO avg_rating, total_reviews
    FROM public.reviews r
    WHERE r.deleted_at IS NULL
      AND r.moderation_status = 'published'
      AND (
        r.agency_id = p_target_id
        OR r.property_id IN (SELECT id FROM public.properties WHERE agency_id = p_target_id AND deleted_at IS NULL)
      );

    SELECT COUNT(*)
    INTO active_listings
    FROM public.properties p
    WHERE p.agency_id = p_target_id
      AND p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published', 'active', 'under_offer')
      AND p.availability_status = 'available';

    SELECT jsonb_build_object(
      'targetType', 'agency',
      'targetId', a.id,
      'displayName', COALESCE(NULLIF(trim(a.display_name), ''), a.name),
      'avatarUrl', a.logo_url,
      'memberSince', a.created_at,
      'countryCode', a.country_code,
      'agencyVerified', (a.verification_status = 'verified'),
      'verifiedAt', a.verified_at,
      'activeListingsCount', active_listings,
      'averageRating', CASE WHEN total_reviews > 0 THEN avg_rating ELSE NULL END,
      'reviewsCount', total_reviews
    )
    INTO res_json
    FROM public.agencies a
    WHERE a.id = p_target_id AND a.deleted_at IS NULL;

    RETURN res_json;
  END IF;

  RETURN NULL;
END;
$$;
-- <<< END 202612020018_phase7_trust_rls_security_and_rpcs.sql

-- >>> BEGIN 202612030019_marketplace_visual_assets.sql
-- Migration: 202612030019_marketplace_visual_assets.sql
-- Purpose: Store RENTCAM generated marketplace photography in Supabase Storage
-- ('marketplace-assets' public bucket) and catalog metadata in public.marketplace_visual_assets
-- plus public.property_categories.cover_image_url.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketplace-assets',
  'marketplace-assets',
  TRUE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = TRUE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

CREATE TABLE IF NOT EXISTS public.marketplace_visual_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_key TEXT NOT NULL UNIQUE,
  asset_group TEXT NOT NULL CHECK (asset_group IN ('brand', 'onboarding', 'category', 'sector', 'destination')),
  home_card_id TEXT,
  category_slug TEXT REFERENCES public.property_categories(slug) ON DELETE SET NULL,
  destination_slug TEXT,
  storage_bucket TEXT NOT NULL DEFAULT 'marketplace-assets' CHECK (storage_bucket = 'marketplace-assets'),
  storage_path TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  alt_en TEXT NOT NULL,
  alt_fr TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_visual_assets_group
  ON public.marketplace_visual_assets (asset_group, asset_key);

DROP TRIGGER IF EXISTS trg_marketplace_visual_assets_updated_at ON public.marketplace_visual_assets;
CREATE TRIGGER trg_marketplace_visual_assets_updated_at
  BEFORE UPDATE ON public.marketplace_visual_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.property_categories
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

ALTER TABLE public.marketplace_visual_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read marketplace visual assets" ON public.marketplace_visual_assets;
CREATE POLICY "Public read marketplace visual assets"
  ON public.marketplace_visual_assets FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "Admins manage marketplace visual assets" ON public.marketplace_visual_assets;
CREATE POLICY "Admins manage marketplace visual assets"
  ON public.marketplace_visual_assets FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Public read marketplace assets storage" ON storage.objects;
CREATE POLICY "Public read marketplace assets storage"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'marketplace-assets');
-- <<< END 202612030019_marketplace_visual_assets.sql

-- >>> BEGIN 202612030020_phase8_messaging_notifications_support.sql
-- Migration: 202612030020_phase8_messaging_notifications_support.sql
-- Purpose: Phase 8 Real-Time Messaging, Central Notification Centre, Notification Preferences,
-- Private Message Attachments, Email Delivery Logs, Browser Push Subscriptions,
-- Customer Support Tickets, Admin Announcements & Scheduled Reminders.

-- ============================================================================
-- 1. EXTEND PUBLIC.NOTIFICATIONS (CATEGORIES, DEEP LINKS, ARCHIVE & IDEMPOTENCY)
-- ============================================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general'
    CHECK (
      category IN (
        'messages',
        'enquiries',
        'reservations',
        'viewings',
        'offers',
        'listings',
        'verification',
        'reviews',
        'announcements',
        'support',
        'security',
        'general'
      )
    ),
  ADD COLUMN IF NOT EXISTS action_url TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS resource_id UUID,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_idempotency
  ON public.notifications (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_active_feed
  ON public.notifications (user_id, is_read, category, created_at DESC)
  WHERE deleted_at IS NULL AND archived_at IS NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'listing_expired',
      'listing_under_offer',
      'listing_marked_sold',
      'listing_moderation_update',
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder',
      'reservation_checkout_reminder',
      'reservation_request_expiring',
      'reservation_hold_expiring',
      'message_received',
      'message_reported',
      'viewing_requested',
      'viewing_accepted',
      'viewing_rejected',
      'viewing_rescheduled',
      'viewing_confirmed',
      'viewing_cancelled',
      'viewing_reminder',
      'offer_received',
      'offer_accepted',
      'offer_rejected',
      'offer_countered',
      'offer_withdrawn',
      'offer_expired',
      'property_reported',
      'identity_verification_submitted',
      'identity_verification_under_review',
      'identity_verification_approved',
      'identity_verification_rejected',
      'identity_verification_more_info',
      'agency_verification_submitted',
      'agency_verification_approved',
      'agency_verification_rejected',
      'agency_verification_more_info',
      'property_verification_submitted',
      'property_verification_approved',
      'property_verification_rejected',
      'property_verification_more_info',
      'review_received',
      'review_response_received',
      'review_moderated',
      'trust_report_resolved',
      'admin_announcement',
      'support_ticket_created',
      'support_ticket_updated',
      'support_ticket_replied',
      'action_required_reminder',
      'account_registered',
      'account_security_alert'
    )
  );

-- Backfill category for any historical notification rows
UPDATE public.notifications
SET category = CASE
  WHEN type = 'message_received' THEN 'messages'
  WHEN type = 'enquiry_received' THEN 'enquiries'
  WHEN type LIKE 'reservation_%' THEN 'reservations'
  WHEN type LIKE 'viewing_%' THEN 'viewings'
  WHEN type LIKE 'offer_%' THEN 'offers'
  WHEN type LIKE 'listing_%' OR type = 'property_reported' THEN 'listings'
  WHEN type LIKE '%_verification_%' THEN 'verification'
  WHEN type LIKE 'review_%' THEN 'reviews'
  WHEN type = 'admin_announcement' THEN 'announcements'
  WHEN type LIKE 'support_ticket_%' THEN 'support'
  WHEN type LIKE 'account_%' THEN 'security'
  ELSE 'general'
END
WHERE category = 'general';

-- ============================================================================
-- 2. EXTEND CONVERSATIONS, CONVERSATION PARTICIPANTS & MESSAGES + ATTACHMENTS
-- ============================================================================

ALTER TABLE public.conversations
  ALTER COLUMN property_id DROP NOT NULL,
  ALTER COLUMN seller_user_id DROP NOT NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'conversations'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%buyer_user_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.conversations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.conversations
  ADD CONSTRAINT conversations_distinct_participants_check
  CHECK (seller_user_id IS NULL OR buyer_user_id <> seller_user_id);

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS conversation_type TEXT NOT NULL DEFAULT 'property_enquiry'
    CHECK (
      conversation_type IN (
        'property_enquiry',
        'property_purchase',
        'rental_enquiry',
        'guesthouse_reservation',
        'agency_communication',
        'general_support'
      )
    ),
  ADD COLUMN IF NOT EXISTS guesthouse_id UUID REFERENCES public.guesthouses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purchase_offer_id UUID REFERENCES public.purchase_offers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS viewing_appointment_id UUID REFERENCES public.viewing_appointments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS context_metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_reservation_unique
  ON public.conversations (reservation_id, buyer_user_id)
  WHERE deleted_at IS NULL AND reservation_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_agency_direct_unique
  ON public.conversations (agency_id, buyer_user_id)
  WHERE deleted_at IS NULL AND property_id IS NULL AND reservation_id IS NULL AND conversation_type = 'agency_communication' AND agency_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  participant_role TEXT NOT NULL DEFAULT 'buyer'
    CHECK (participant_role IN ('buyer', 'seller', 'agency_rep', 'guest', 'operator', 'support_agent', 'admin')),
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_read_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conversation_participants_user
  ON public.conversation_participants (user_id, is_archived, updated_at DESC);

DROP TRIGGER IF EXISTS trg_conversation_participants_updated_at ON public.conversation_participants;
CREATE TRIGGER trg_conversation_participants_updated_at
  BEFORE UPDATE ON public.conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Backfill existing conversations into conversation_participants
INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, unread_count)
SELECT c.id, c.buyer_user_id, 'buyer', c.buyer_unread_count
FROM public.conversations c
WHERE c.deleted_at IS NULL
ON CONFLICT (conversation_id, user_id) DO NOTHING;

INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, unread_count)
SELECT c.id, c.seller_user_id, CASE WHEN c.agency_id IS NOT NULL THEN 'agency_rep' ELSE 'seller' END, c.seller_unread_count
FROM public.conversations c
WHERE c.deleted_at IS NULL AND c.seller_user_id IS NOT NULL
ON CONFLICT (conversation_id, user_id) DO NOTHING;

-- Extend conversation_messages
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'conversation_messages'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%sender_role%'
  LOOP
    EXECUTE format('ALTER TABLE public.conversation_messages DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.conversation_messages
  ADD CONSTRAINT conversation_messages_sender_role_check
  CHECK (sender_role IN ('buyer', 'seller', 'agency', 'admin', 'guest', 'operator', 'support_agent', 'user'));

ALTER TABLE public.conversation_messages
  ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'sent'
    CHECK (delivery_status IN ('sent', 'delivered', 'read')),
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS edit_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_policy_reason TEXT,
  ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reply_to_message_id UUID REFERENCES public.conversation_messages(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.conversation_messages(id) ON DELETE CASCADE,
  uploader_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'message-attachments' CHECK (storage_bucket = 'message-attachments'),
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_message_attachments_conversation
  ON public.message_attachments (conversation_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_message_attachments_message
  ON public.message_attachments (message_id)
  WHERE message_id IS NOT NULL AND deleted_at IS NULL;

-- Strictly PRIVATE bucket for message attachments (images & safe docs only, never public)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-attachments',
  'message-attachments',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];

-- ============================================================================
-- 3. NOTIFICATION PREFERENCES, PUSH SUBSCRIPTIONS & EMAIL DELIVERY LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  new_messages BOOLEAN NOT NULL DEFAULT TRUE,
  reservation_updates BOOLEAN NOT NULL DEFAULT TRUE,
  viewing_appointments BOOLEAN NOT NULL DEFAULT TRUE,
  purchase_offers BOOLEAN NOT NULL DEFAULT TRUE,
  property_activity BOOLEAN NOT NULL DEFAULT TRUE,
  verification_updates BOOLEAN NOT NULL DEFAULT TRUE,
  support_updates BOOLEAN NOT NULL DEFAULT TRUE,
  marketing_announcements BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_consent_at TIMESTAMPTZ,
  marketing_consent_source TEXT,
  preferred_timezone TEXT NOT NULL DEFAULT 'Africa/Douala',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  user_agent TEXT,
  device_label TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count SMALLINT NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  last_sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON public.push_subscriptions (user_id, is_active);

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.email_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_message_id TEXT,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped_unconfigured', 'skipped_preference')),
  attempt_count SMALLINT NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_recipient
  ON public.email_delivery_logs (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status
  ON public.email_delivery_logs (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_email_delivery_logs_updated_at ON public.email_delivery_logs;
CREATE TRIGGER trg_email_delivery_logs_updated_at
  BEFORE UPDATE ON public.email_delivery_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. CUSTOMER SUPPORT CENTRE TICKETS & PRIVATE CONVERSATION THREADS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('account', 'listing', 'reservation', 'payment_readiness', 'safety_report', 'verification', 'technical', 'other')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED')),
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) >= 3 AND char_length(subject) <= 180),
  description TEXT NOT NULL CHECK (char_length(trim(description)) >= 10 AND char_length(description) <= 4000),
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  assigned_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_reply_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user
  ON public.support_tickets (user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_support_tickets_status
  ON public.support_tickets (status, priority, updated_at DESC)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_support_tickets_updated_at ON public.support_tickets;
CREATE TRIGGER trg_support_tickets_updated_at
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL DEFAULT 'user'
    CHECK (sender_role IN ('user', 'support_agent', 'admin')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) >= 1 AND char_length(body) <= 4000),
  is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket
  ON public.support_ticket_messages (ticket_id, created_at ASC);

DROP TRIGGER IF EXISTS trg_support_ticket_messages_updated_at ON public.support_ticket_messages;
CREATE TRIGGER trg_support_ticket_messages_updated_at
  BEFORE UPDATE ON public.support_ticket_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. ADMINISTRATIVE ANNOUNCEMENTS & SCHEDULED REMINDER LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_en TEXT NOT NULL CHECK (char_length(trim(title_en)) >= 3 AND char_length(title_en) <= 180),
  title_fr TEXT NOT NULL CHECK (char_length(trim(title_fr)) >= 3 AND char_length(title_fr) <= 180),
  body_en TEXT NOT NULL CHECK (char_length(trim(body_en)) >= 5 AND char_length(body_en) <= 4000),
  body_fr TEXT NOT NULL CHECK (char_length(trim(body_fr)) >= 5 AND char_length(body_fr) <= 4000),
  target_audience TEXT NOT NULL DEFAULT 'all_users'
    CHECK (target_audience IN ('all_users', 'property_owners', 'tenants_buyers', 'agencies', 'guesthouse_operators')),
  is_marketing BOOLEAN NOT NULL DEFAULT FALSE,
  is_essential_notice BOOLEAN NOT NULL DEFAULT FALSE,
  action_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'published', 'cancelled')),
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recipients_notified_count INTEGER NOT NULL DEFAULT 0 CHECK (recipients_notified_count >= 0),
  emails_queued_count INTEGER NOT NULL DEFAULT 0 CHECK (emails_queued_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_announcements_status_schedule
  ON public.admin_announcements (status, scheduled_for ASC, published_at DESC);

DROP TRIGGER IF EXISTS trg_admin_announcements_updated_at ON public.admin_announcements;
CREATE TRIGGER trg_admin_announcements_updated_at
  BEFORE UPDATE ON public.admin_announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.admin_announcement_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id UUID NOT NULL REFERENCES public.admin_announcements(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.scheduled_reminder_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_key TEXT NOT NULL UNIQUE,
  reminder_type TEXT NOT NULL,
  target_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  scheduled_for TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'skipped_preference', 'failed')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB
);

CREATE INDEX IF NOT EXISTS idx_scheduled_reminder_logs_type
  ON public.scheduled_reminder_logs (reminder_type, dispatched_at DESC);
-- <<< END 202612030020_phase8_messaging_notifications_support.sql

-- >>> BEGIN 202612030021_phase8_rls_realtime_and_security.sql
-- Migration: 202612030021_phase8_rls_realtime_and_security.sql
-- Purpose: Phase 8 Strict Row-Level Security Policies, Conversation Participation Guard,
-- Private Message Attachment Storage Rules & Idempotent Supabase Realtime Publication.

-- ============================================================================
-- 1. SECURITY DEFINER PARTICIPANT HELPER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = p_conversation_id
      AND c.deleted_at IS NULL
      AND (
        c.buyer_user_id = p_user_id
        OR c.seller_user_id = p_user_id
        OR c.assigned_agent_user_id = p_user_id
        OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, p_user_id))
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
  );
$$;

-- ============================================================================
-- 2. ENABLE ROW LEVEL SECURITY ON ALL PHASE 8 TABLES
-- ============================================================================

ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_announcement_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_reminder_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 3. CONVERSATIONS & PARTICIPANTS POLICIES (REPLACES PROPERTY-ONLY INSERT CHECK)
-- ============================================================================

DROP POLICY IF EXISTS "Participants read conversations" ON public.conversations;
CREATE POLICY "Participants read conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Buyers initiate conversations on visible listings" ON public.conversations;
DROP POLICY IF EXISTS "Authenticated initiate authorized conversations" ON public.conversations;
CREATE POLICY "Authenticated initiate authorized conversations" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND (seller_user_id IS NULL OR buyer_user_id <> seller_user_id)
    AND (
      property_id IS NULL
      OR public.is_property_publicly_visible(property_id)
      OR EXISTS (
        SELECT 1 FROM public.reservations r
        WHERE r.id = reservation_id AND r.guest_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Participants update conversations" ON public.conversations;
CREATE POLICY "Participants update conversations" ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  );

-- Conversation participants
DROP POLICY IF EXISTS "Users read own conversation participant rows" ON public.conversation_participants;
CREATE POLICY "Users read own conversation participant rows" ON public.conversation_participants
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Users update own participant preferences" ON public.conversation_participants;
CREATE POLICY "Users update own participant preferences" ON public.conversation_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Conversation messages & private attachments
DROP POLICY IF EXISTS "Participants read conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants read conversation messages" ON public.conversation_messages
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(conversation_id, auth.uid())
      OR (
        is_flagged = TRUE AND public.is_admin(auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Participants send conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants send conversation messages" ON public.conversation_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants mark conversation messages read" ON public.conversation_messages;
DROP POLICY IF EXISTS "Participants update or mark messages read" ON public.conversation_messages;
CREATE POLICY "Participants update or mark messages read" ON public.conversation_messages
  FOR UPDATE TO authenticated
  USING (
    public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants read message attachments" ON public.message_attachments;
CREATE POLICY "Participants read message attachments" ON public.message_attachments
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants attach files in own conversations" ON public.message_attachments;
CREATE POLICY "Participants attach files in own conversations" ON public.message_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploader_user_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

-- Strictly PRIVATE message-attachments storage bucket policies (never anon, participant only)
DROP POLICY IF EXISTS "Participants read private message attachments storage" ON storage.objects;
CREATE POLICY "Participants read private message attachments storage"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_conversation_participant(((storage.foldername(name))[1])::UUID, auth.uid())
);

DROP POLICY IF EXISTS "Participants upload private message attachments storage" ON storage.objects;
CREATE POLICY "Participants upload private message attachments storage"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND (storage.foldername(name))[2] = auth.uid()::TEXT
  AND public.is_conversation_participant(((storage.foldername(name))[1])::UUID, auth.uid())
);

-- ============================================================================
-- 4. NOTIFICATIONS, PREFERENCES, PUSH SUBSCRIPTIONS & EMAIL LOGS RLS
-- ============================================================================

DROP POLICY IF EXISTS "Users manage own notification preferences" ON public.notification_preferences;
CREATE POLICY "Users manage own notification preferences" ON public.notification_preferences
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users read own email delivery status and admins audit" ON public.email_delivery_logs;
CREATE POLICY "Users read own email delivery status and admins audit" ON public.email_delivery_logs
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Users can also delete/archive their own notifications cleanly
DROP POLICY IF EXISTS "Users delete own notifications" ON public.notifications;
CREATE POLICY "Users delete own notifications" ON public.notifications
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ============================================================================
-- 5. SUPPORT TICKETS, ANNOUNCEMENTS & REMINDER LOGS RLS
-- ============================================================================

DROP POLICY IF EXISTS "Users read own support tickets or admins read all" ON public.support_tickets;
CREATE POLICY "Users read own support tickets or admins read all" ON public.support_tickets
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (user_id = auth.uid() OR public.is_admin(auth.uid()))
  );

DROP POLICY IF EXISTS "Users create own support tickets" ON public.support_tickets;
CREATE POLICY "Users create own support tickets" ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'OPEN');

DROP POLICY IF EXISTS "Admins update support tickets or owners close" ON public.support_tickets;
CREATE POLICY "Admins update support tickets or owners close" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Ticket owners and admins read non-internal ticket messages" ON public.support_ticket_messages;
CREATE POLICY "Ticket owners and admins read non-internal ticket messages" ON public.support_ticket_messages
  FOR SELECT TO authenticated
  USING (
    (is_internal_note = FALSE OR public.is_admin(auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id
        AND t.deleted_at IS NULL
        AND (t.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Ticket owners and admins post ticket replies" ON public.support_ticket_messages;
CREATE POLICY "Ticket owners and admins post ticket replies" ON public.support_ticket_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND (is_internal_note = FALSE OR public.is_admin(auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id
        AND t.deleted_at IS NULL
        AND (t.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Authenticated read published announcements" ON public.admin_announcements;
CREATE POLICY "Authenticated read published announcements" ON public.admin_announcements
  FOR SELECT TO authenticated
  USING (
    status = 'published' OR public.is_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Admins manage announcements" ON public.admin_announcements;
CREATE POLICY "Admins manage announcements" ON public.admin_announcements
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users read own announcement delivery" ON public.admin_announcement_deliveries;
CREATE POLICY "Users read own announcement delivery" ON public.admin_announcement_deliveries
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins view scheduled reminder logs" ON public.scheduled_reminder_logs;
CREATE POLICY "Admins view scheduled reminder logs" ON public.scheduled_reminder_logs
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 6. ENABLE SUPABASE REALTIME FOR MESSAGING & NOTIFICATIONS (IDEMPOTENT)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
-- <<< END 202612030021_phase8_rls_realtime_and_security.sql

-- >>> BEGIN 202612090022_security_audit_hardening.sql
-- Migration: 202612090022_security_audit_hardening.sql
-- Purpose: Pre-Phase 9 Security Audit Hardening across PostgreSQL RLS helpers,
-- active-account checks for suspended/deleted accounts, backend-only SECURITY DEFINER
-- RPC privileges, storage UUID folder guards, and strict WITH CHECK update policies.

-- ============================================================================
-- 1. ACTIVE ACCOUNT HELPER & HARDENED AUTHORIZATION FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_account(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN target_user_id IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = target_user_id
        AND p.deleted_at IS NULL
        AND p.is_suspended = FALSE
    )
  END;
$$;

-- Hardened role checks: suspended or soft-deleted users immediately lose all RLS privileges
CREATE OR REPLACE FUNCTION public.has_role(target_user_id UUID, required_role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role = required_role
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role IN ('admin', 'super_admin')
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role = 'super_admin'
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_member(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    JOIN public.profiles p ON p.id = am.user_id
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.status = 'active'
      AND am.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_admin(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    JOIN public.profiles p ON p.id = am.user_id
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.member_role IN ('owner', 'manager')
      AND am.status = 'active'
      AND am.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_account(p_user_id) AND (
    EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = p_conversation_id
        AND c.deleted_at IS NULL
        AND (
          c.buyer_user_id = p_user_id
          OR c.seller_user_id = p_user_id
          OR c.assigned_agent_user_id = p_user_id
          OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, p_user_id))
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.conversation_participants cp
      WHERE cp.conversation_id = p_conversation_id
        AND cp.user_id = p_user_id
    )
  );
$$;

-- Hardened self-service account category adoption: blocks suspended/deleted accounts
CREATE OR REPLACE FUNCTION public.adopt_account_category(target_category public.account_category)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_profile public.profiles;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_active_account(uid) THEN
    RAISE EXCEPTION 'Forbidden: suspended or deleted accounts cannot modify account categories';
  END IF;

  IF target_category IN ('admin', 'super_admin') THEN
    INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
    VALUES (uid, 'security.privilege_escalation_attempt', 'user_roles', uid, 'critical',
            jsonb_build_object('attempted_category', target_category::TEXT));
    RAISE EXCEPTION 'Administrator roles can only be assigned by a trusted server operation';
  END IF;

  INSERT INTO public.user_roles (user_id, role, granted_by, granted_reason)
  VALUES (uid, target_category::TEXT::public.app_role, uid, 'Self-service marketplace category selection')
  ON CONFLICT (user_id, role) DO UPDATE SET is_active = TRUE, updated_at = NOW();

  UPDATE public.profiles
  SET primary_account_category = target_category,
      updated_at = NOW()
  WHERE id = uid
    AND deleted_at IS NULL
    AND is_suspended = FALSE
  RETURNING * INTO updated_profile;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (uid, target_category::TEXT::public.app_role, 'profile.category_adopted', 'profiles', uid, 'info',
          jsonb_build_object('category', target_category::TEXT));

  RETURN updated_profile;
END;
$$;

-- ============================================================================
-- 2. LOCK DOWN BACKEND-ONLY SECURITY DEFINER RPCS (NO PUBLIC/AUTH SPOOFING)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.expire_stale_reservation_holds()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expired_rec RECORD;
  expired_count INTEGER := 0;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: expire_stale_reservation_holds requires server service_role';
  END IF;

  FOR expired_rec IN
    SELECT r.id, r.status, r.guest_user_id, r.booking_reference, g.operator_user_id, g.name AS guesthouse_name
    FROM public.reservations r
    JOIN public.guesthouses g ON g.id = r.guesthouse_id
    WHERE r.deleted_at IS NULL
      AND r.status IN ('pending', 'accepted')
      AND r.hold_expires_at IS NOT NULL
      AND r.hold_expires_at <= NOW()
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    UPDATE public.reservations
    SET status = 'expired',
        expired_at = NOW(),
        updated_at = NOW()
    WHERE id = expired_rec.id;

    INSERT INTO public.reservation_status_history (
      reservation_id, from_status, to_status, actor_role, reason, notes
    )
    VALUES (
      expired_rec.id,
      expired_rec.status,
      'expired',
      'system',
      'hold_expired',
      'Pending reservation hold expired automatically and inventory was released.'
    );

    INSERT INTO public.notifications (
      user_id, reservation_id, type, title_en, title_fr, body_en, body_fr
    )
    VALUES (
      expired_rec.guest_user_id,
      expired_rec.id,
      'reservation_expired',
      'Reservation hold expired',
      'Demande de reservation expiree',
      format('Your booking request %s at %s expired because it was not finalized in time.', COALESCE(expired_rec.booking_reference, ''), expired_rec.guesthouse_name),
      format('Votre demande %s pour %s a expire avant finalisation.', COALESCE(expired_rec.booking_reference, ''), expired_rec.guesthouse_name)
    );

    expired_count := expired_count + 1;
  END LOOP;

  RETURN expired_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
  p_guest_user_id UUID,
  p_guesthouse_id UUID,
  p_room_type_id UUID,
  p_check_in_date DATE,
  p_check_out_date DATE,
  p_rooms_requested INTEGER,
  p_adults_count INTEGER,
  p_children_count INTEGER,
  p_guest_contact_name TEXT,
  p_guest_contact_phone TEXT,
  p_guest_contact_email TEXT,
  p_arrival_time_note TEXT DEFAULT NULL,
  p_special_requests TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_extra_guests JSONB DEFAULT '[]'::JSONB
)
RETURNS public.reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rt public.room_types;
  gh public.guesthouses;
  gh_details public.guesthouse_details;
  policy_row public.reservation_cancellation_policies;
  existing_idem public.reservations;
  nights_total INTEGER;
  total_guests INTEGER;
  snap_rec RECORD;
  min_avail INTEGER := 2147483647;
  nights_subtotal BIGINT := 0;
  weekend_extra BIGINT := 0;
  fees_total BIGINT := 0;
  grand_total BIGINT := 0;
  breakdown_json JSONB := '[]'::JSONB;
  policy_snapshot JSONB := '{}'::JSONB;
  hold_hours INTEGER := 24;
  booking_ref TEXT;
  created_res public.reservations;
  guest_item JSONB;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: create_reservation_atomic may only be invoked by the backend service_role';
  END IF;

  IF p_guest_user_id IS NULL OR NOT public.is_active_account(p_guest_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required to create a reservation';
  END IF;

  IF p_check_out_date <= p_check_in_date THEN
    RAISE EXCEPTION 'Check-out date must be strictly after check-in date';
  END IF;

  IF p_check_in_date < (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
    RAISE EXCEPTION 'Check-in date cannot be in the past';
  END IF;

  IF p_idempotency_key IS NOT NULL AND LENGTH(BTRIM(p_idempotency_key)) > 0 THEN
    SELECT * INTO existing_idem
    FROM public.reservations
    WHERE guest_user_id = p_guest_user_id
      AND idempotency_key = p_idempotency_key
      AND deleted_at IS NULL
    LIMIT 1;
    IF existing_idem.id IS NOT NULL THEN
      RETURN existing_idem;
    END IF;
  END IF;

  SELECT * INTO rt
  FROM public.room_types
  WHERE id = p_room_type_id
    AND guesthouse_id = p_guesthouse_id
    AND deleted_at IS NULL
    AND is_active = TRUE
  FOR UPDATE;

  IF rt.id IS NULL THEN
    RAISE EXCEPTION 'Selected room category is unavailable or does not belong to this guesthouse';
  END IF;

  SELECT * INTO gh
  FROM public.guesthouses
  WHERE id = p_guesthouse_id
    AND deleted_at IS NULL;

  IF gh.id IS NULL OR NOT public.is_guesthouse_bookable(p_guesthouse_id) THEN
    RAISE EXCEPTION 'Guesthouse must be approved and available before accepting reservations';
  END IF;

  IF gh.operator_user_id = p_guest_user_id THEN
    RAISE EXCEPTION 'Operators cannot submit guest reservations on their own guesthouse';
  END IF;

  PERFORM public.expire_stale_reservation_holds();

  nights_total := (p_check_out_date - p_check_in_date);
  IF nights_total < rt.min_stay_nights OR nights_total > rt.max_stay_nights THEN
    RAISE EXCEPTION 'Stay length (% nights) must be between % and % nights for this room type',
      nights_total, rt.min_stay_nights, rt.max_stay_nights;
  END IF;

  total_guests := p_adults_count + p_children_count;
  IF p_rooms_requested < 1 OR p_rooms_requested > rt.rooms_count THEN
    RAISE EXCEPTION 'Requested rooms (%) exceeds total room inventory (%)', p_rooms_requested, rt.rooms_count;
  END IF;

  IF p_adults_count < 1 OR total_guests > (rt.max_guests * p_rooms_requested) THEN
    RAISE EXCEPTION 'Guest count (%) exceeds room capacity (% guests across % room(s))',
      total_guests, (rt.max_guests * p_rooms_requested), p_rooms_requested;
  END IF;

  FOR snap_rec IN
    SELECT * FROM public.get_room_availability_snapshot(p_room_type_id, p_check_in_date, p_check_out_date)
  LOOP
    IF snap_rec.available_units < min_avail THEN
      min_avail := snap_rec.available_units;
    END IF;

    nights_subtotal := nights_subtotal + (snap_rec.nightly_rate_minor_units * p_rooms_requested);
    IF EXTRACT(ISODOW FROM snap_rec.stay_date) IN (5, 6)
      AND snap_rec.nightly_rate_minor_units > rt.nightly_rate_minor_units THEN
      weekend_extra := weekend_extra + ((snap_rec.nightly_rate_minor_units - rt.nightly_rate_minor_units) * p_rooms_requested);
    END IF;

    breakdown_json := breakdown_json || jsonb_build_array(
      jsonb_build_object(
        'stayDate', snap_rec.stay_date,
        'nightlyRateMinorUnits', snap_rec.nightly_rate_minor_units,
        'roomsRequested', p_rooms_requested,
        'lineTotalMinorUnits', snap_rec.nightly_rate_minor_units * p_rooms_requested,
        'isWeekend', (EXTRACT(ISODOW FROM snap_rec.stay_date) IN (5, 6))
      )
    );
  END LOOP;

  IF min_avail < p_rooms_requested OR min_avail = 2147483647 THEN
    RAISE EXCEPTION 'Insufficient availability: only % room(s) available for the selected dates',
      GREATEST(min_avail, 0);
  END IF;

  SELECT * INTO gh_details
  FROM public.guesthouse_details
  WHERE guesthouse_id = p_guesthouse_id;

  IF gh_details.guesthouse_id IS NOT NULL THEN
    hold_hours := COALESCE(gh_details.hold_expiry_hours, 24);
    fees_total := COALESCE(gh_details.cleaning_fee_minor_units, 0) + COALESCE(gh_details.service_fee_minor_units, 0);
  END IF;

  grand_total := nights_subtotal + fees_total;

  SELECT * INTO policy_row
  FROM public.reservation_cancellation_policies
  WHERE guesthouse_id = p_guesthouse_id
    AND is_active = TRUE
  ORDER BY is_default DESC, created_at DESC
  LIMIT 1;

  IF policy_row.id IS NOT NULL THEN
    policy_snapshot := jsonb_build_object(
      'policyId', policy_row.id,
      'policyType', policy_row.policy_type,
      'nameEn', policy_row.name_en,
      'nameFr', policy_row.name_fr,
      'descriptionEn', policy_row.description_en,
      'descriptionFr', policy_row.description_fr,
      'freeCancellationHoursBeforeCheckin', policy_row.free_cancellation_hours_before_checkin,
      'refundPercentageBeforeCutoff', policy_row.refund_percentage_before_cutoff,
      'refundPercentageAfterCutoff', policy_row.refund_percentage_after_cutoff
    );
  ELSE
    policy_snapshot := jsonb_build_object(
      'policyType', 'moderate',
      'nameEn', 'Moderate Cancellation',
      'nameFr', 'Annulation moderee',
      'descriptionEn', 'Free cancellation up to 48 hours before check-in.',
      'descriptionFr', 'Annulation gratuite jusqu''a 48 heures avant l''arrivee.',
      'freeCancellationHoursBeforeCheckin', 48,
      'refundPercentageBeforeCutoff', 100,
      'refundPercentageAfterCutoff', 0
    );
  END IF;

  booking_ref := format(
    'RC-%s-%s',
    TO_CHAR(NOW() AT TIME ZONE 'Africa/Douala', 'YYMMDD'),
    UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6))
  );

  INSERT INTO public.reservations (
    guest_user_id,
    guesthouse_id,
    property_id,
    room_type_id,
    cancellation_policy_id,
    booking_reference,
    check_in_date,
    check_out_date,
    nights_count,
    rooms_requested,
    adults_count,
    children_count,
    nightly_subtotal_minor_units,
    weekend_surcharge_minor_units,
    fees_minor_units,
    total_minor_units,
    currency_code,
    status,
    payment_status,
    pricing_breakdown,
    cancellation_policy_snapshot,
    guest_contact_name,
    guest_contact_phone,
    guest_contact_email,
    arrival_time_note,
    special_requests,
    hold_expires_at,
    idempotency_key
  )
  VALUES (
    p_guest_user_id,
    p_guesthouse_id,
    gh.property_id,
    p_room_type_id,
    policy_row.id,
    booking_ref,
    p_check_in_date,
    p_check_out_date,
    nights_total,
    p_rooms_requested,
    p_adults_count,
    p_children_count,
    nights_subtotal,
    weekend_extra,
    fees_total,
    grand_total,
    rt.currency_code,
    'pending',
    'unpaid_phase4',
    breakdown_json,
    policy_snapshot,
    p_guest_contact_name,
    p_guest_contact_phone,
    p_guest_contact_email,
    p_arrival_time_note,
    p_special_requests,
    NOW() + make_interval(hours => hold_hours),
    NULLIF(BTRIM(p_idempotency_key), '')
  )
  RETURNING * INTO created_res;

  INSERT INTO public.reservation_guests (
    reservation_id, full_name, guest_type, phone_number, email, is_primary
  )
  VALUES (
    created_res.id, p_guest_contact_name, 'adult', p_guest_contact_phone, p_guest_contact_email, TRUE
  );

  IF jsonb_typeof(p_extra_guests) = 'array' THEN
    FOR guest_item IN SELECT * FROM jsonb_array_elements(p_extra_guests) LOOP
      IF LENGTH(BTRIM(COALESCE(guest_item->>'fullName', ''))) >= 2 THEN
        INSERT INTO public.reservation_guests (
          reservation_id, full_name, guest_type, is_primary
        )
        VALUES (
          created_res.id,
          BTRIM(guest_item->>'fullName'),
          CASE WHEN guest_item->>'guestType' = 'child' THEN 'child' ELSE 'adult' END,
          FALSE
        );
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.reservation_status_history (
    reservation_id, from_status, to_status, actor_user_id, actor_role, notes
  )
  VALUES (
    created_res.id, NULL, 'pending', p_guest_user_id, 'guest',
    format('Reservation request %s submitted for %s night(s).', booking_ref, nights_total)
  );

  INSERT INTO public.notifications (
    user_id, property_id, reservation_id, type, title_en, title_fr, body_en, body_fr
  )
  VALUES
    (
      gh.operator_user_id,
      gh.property_id,
      created_res.id,
      'reservation_requested',
      'New reservation request received',
      'Nouvelle demande de reservation recue',
      format('%s requested %s room(s) (%s) from %s to %s.', p_guest_contact_name, p_rooms_requested, rt.name, p_check_in_date, p_check_out_date),
      format('%s a demande %s chambre(s) (%s) du %s au %s.', p_guest_contact_name, p_rooms_requested, rt.name, p_check_in_date, p_check_out_date)
    ),
    (
      p_guest_user_id,
      gh.property_id,
      created_res.id,
      'reservation_requested',
      'Reservation request submitted',
      'Demande de reservation envoyee',
      format('Your request %s at %s is awaiting operator review.', booking_ref, gh.name),
      format('Votre demande %s a %s est en attente de reponse de l''etablissement.', booking_ref, gh.name)
    );

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata
  )
  VALUES (
    p_guest_user_id,
    'regular_user',
    'reservation.created',
    'reservations',
    created_res.id,
    'info',
    jsonb_build_object(
      'bookingReference', booking_ref,
      'guesthouseId', p_guesthouse_id,
      'roomTypeId', p_room_type_id,
      'checkInDate', p_check_in_date,
      'checkOutDate', p_check_out_date,
      'totalMinorUnits', grand_total
    )
  );

  RETURN created_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_reservation_status(
  p_reservation_id UUID,
  p_actor_user_id UUID,
  p_next_status TEXT,
  p_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_is_admin_override BOOLEAN DEFAULT FALSE
)
RETURNS public.reservations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  res_row public.reservations;
  gh_row public.guesthouses;
  is_operator BOOLEAN := FALSE;
  is_guest BOOLEAN := FALSE;
  verified_admin BOOLEAN := FALSE;
  allowed_transition BOOLEAN := FALSE;
  prev_status TEXT;
  actor_role_label TEXT := 'guest';
  notif_type TEXT;
  notif_title_en TEXT;
  notif_title_fr TEXT;
  notif_body_en TEXT;
  notif_body_fr TEXT;
  target_notif_uid UUID;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: transition_reservation_status may only be invoked by the backend service_role';
  END IF;

  IF p_actor_user_id IS NULL OR NOT public.is_active_account(p_actor_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required';
  END IF;

  verified_admin := public.is_admin(p_actor_user_id);
  IF p_is_admin_override AND NOT verified_admin THEN
    RAISE EXCEPTION 'Forbidden: admin override requested by non-admin actor';
  END IF;

  SELECT * INTO res_row
  FROM public.reservations
  WHERE id = p_reservation_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF res_row.id IS NULL THEN
    RAISE EXCEPTION 'Reservation not found';
  END IF;

  prev_status := res_row.status;

  SELECT * INTO gh_row
  FROM public.guesthouses
  WHERE id = res_row.guesthouse_id;

  is_guest := (res_row.guest_user_id = p_actor_user_id);
  is_operator := public.can_manage_guesthouse(res_row.guesthouse_id, p_actor_user_id);

  IF NOT is_guest AND NOT is_operator AND NOT verified_admin THEN
    RAISE EXCEPTION 'Forbidden: you do not have permission to update this reservation';
  END IF;

  IF p_next_status IN ('accepted', 'rejected', 'confirmed', 'completed', 'no_show') THEN
    IF NOT is_operator AND NOT verified_admin THEN
      RAISE EXCEPTION 'Forbidden: only the guesthouse operator or administrator may set status %', p_next_status;
    END IF;
    actor_role_label := CASE WHEN verified_admin AND NOT is_operator THEN 'admin' ELSE 'operator' END;
  ELSIF p_next_status = 'cancelled' THEN
    actor_role_label := CASE
      WHEN is_guest THEN 'guest'
      WHEN is_operator THEN 'operator'
      ELSE 'admin'
    END;
  ELSE
    RAISE EXCEPTION 'Unsupported target reservation status: %', p_next_status;
  END IF;

  IF p_next_status = 'rejected' AND (p_reason IS NULL OR LENGTH(BTRIM(p_reason)) < 3) THEN
    RAISE EXCEPTION 'A rejection reason is required when rejecting a reservation';
  END IF;

  allowed_transition := (
    (res_row.status = 'pending' AND p_next_status IN ('accepted', 'rejected', 'confirmed', 'cancelled'))
    OR (res_row.status = 'accepted' AND p_next_status IN ('confirmed', 'rejected', 'cancelled'))
    OR (res_row.status = 'confirmed' AND p_next_status IN ('completed', 'no_show', 'cancelled'))
  );

  IF NOT allowed_transition THEN
    RAISE EXCEPTION 'Invalid reservation status transition from % to %', res_row.status, p_next_status;
  END IF;

  UPDATE public.reservations
  SET status = p_next_status,
      accepted_at = CASE WHEN p_next_status = 'accepted' THEN COALESCE(accepted_at, NOW()) ELSE accepted_at END,
      confirmed_at = CASE WHEN p_next_status = 'confirmed' THEN COALESCE(confirmed_at, NOW()) ELSE confirmed_at END,
      rejected_at = CASE WHEN p_next_status = 'rejected' THEN NOW() ELSE rejected_at END,
      cancelled_at = CASE WHEN p_next_status = 'cancelled' THEN NOW() ELSE cancelled_at END,
      completed_at = CASE WHEN p_next_status = 'completed' THEN NOW() ELSE completed_at END,
      rejection_reason = CASE WHEN p_next_status = 'rejected' THEN p_reason ELSE rejection_reason END,
      cancellation_reason = CASE WHEN p_next_status = 'cancelled' THEN p_reason ELSE cancellation_reason END,
      cancelled_by_user_id = CASE WHEN p_next_status = 'cancelled' THEN p_actor_user_id ELSE cancelled_by_user_id END,
      updated_at = NOW()
  WHERE id = p_reservation_id
  RETURNING * INTO res_row;

  INSERT INTO public.reservation_status_history (
    reservation_id, from_status, to_status, actor_user_id, actor_role, reason, notes
  )
  VALUES (
    p_reservation_id, prev_status, p_next_status, p_actor_user_id, actor_role_label, p_reason, p_notes
  );

  notif_type := CASE p_next_status
    WHEN 'accepted' THEN 'reservation_accepted'
    WHEN 'rejected' THEN 'reservation_rejected'
    WHEN 'confirmed' THEN 'reservation_confirmed'
    WHEN 'cancelled' THEN 'reservation_cancelled'
    WHEN 'completed' THEN 'reservation_completed'
    ELSE 'reservation_cancelled'
  END;

  target_notif_uid := CASE
    WHEN p_next_status = 'cancelled' AND is_guest THEN gh_row.operator_user_id
    ELSE res_row.guest_user_id
  END;

  notif_title_en := CASE p_next_status
    WHEN 'accepted' THEN 'Reservation request accepted'
    WHEN 'rejected' THEN 'Reservation request declined'
    WHEN 'confirmed' THEN 'Reservation confirmed'
    WHEN 'cancelled' THEN 'Reservation cancelled'
    WHEN 'completed' THEN 'Stay completed'
    WHEN 'no_show' THEN 'Reservation marked no-show'
    ELSE 'Reservation updated'
  END;

  notif_title_fr := CASE p_next_status
    WHEN 'accepted' THEN 'Demande de reservation acceptee'
    WHEN 'rejected' THEN 'Demande de reservation refusee'
    WHEN 'confirmed' THEN 'Reservation confirmee'
    WHEN 'cancelled' THEN 'Reservation annulee'
    WHEN 'completed' THEN 'Sejour termine'
    WHEN 'no_show' THEN 'Absence signalee'
    ELSE 'Reservation mise a jour'
  END;

  notif_body_en := format(
    'Booking %s at %s is now %s.%s',
    COALESCE(res_row.booking_reference, ''),
    gh_row.name,
    p_next_status,
    CASE WHEN p_reason IS NOT NULL THEN ' Reason: ' || p_reason ELSE '' END
  );

  notif_body_fr := format(
    'La reservation %s a %s est maintenant au statut %s.%s',
    COALESCE(res_row.booking_reference, ''),
    gh_row.name,
    p_next_status,
    CASE WHEN p_reason IS NOT NULL THEN ' Motif : ' || p_reason ELSE '' END
  );

  INSERT INTO public.notifications (
    user_id, property_id, reservation_id, type, title_en, title_fr, body_en, body_fr
  )
  VALUES (
    target_notif_uid, gh_row.property_id, res_row.id, notif_type,
    notif_title_en, notif_title_fr, notif_body_en, notif_body_fr
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, resource_type, resource_id, severity, metadata
  )
  VALUES (
    p_actor_user_id,
    'reservation.status_changed',
    'reservations',
    res_row.id,
    'info',
    jsonb_build_object('toStatus', p_next_status, 'reason', p_reason)
  );

  RETURN res_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_or_respond_offer_atomic(
  p_action TEXT,
  p_actor_user_id UUID,
  p_property_id UUID DEFAULT NULL,
  p_offer_id UUID DEFAULT NULL,
  p_amount_minor_units BIGINT DEFAULT NULL,
  p_counter_amount_minor_units BIGINT DEFAULT NULL,
  p_message TEXT DEFAULT NULL,
  p_financing_note TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS public.purchase_offers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  prop_rec public.properties;
  offer_rec public.purchase_offers;
  updated_offer public.purchase_offers;
  is_seller BOOLEAN := FALSE;
  is_buyer BOOLEAN := FALSE;
  prev_status TEXT;
  next_status TEXT;
  actor_role_label TEXT;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: submit_or_respond_offer_atomic may only be invoked by the backend service_role';
  END IF;

  IF p_actor_user_id IS NULL OR NOT public.is_active_account(p_actor_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required';
  END IF;

  IF p_action = 'submit' THEN
    IF p_property_id IS NULL OR p_amount_minor_units IS NULL OR p_amount_minor_units <= 0 THEN
      RAISE EXCEPTION 'Valid property ID and positive XAF offer amount are required';
    END IF;

    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO offer_rec
      FROM public.purchase_offers
      WHERE buyer_user_id = p_actor_user_id AND idempotency_key = p_idempotency_key
      LIMIT 1;
      IF offer_rec.id IS NOT NULL THEN
        RETURN offer_rec;
      END IF;
    END IF;

    SELECT * INTO prop_rec
    FROM public.properties
    WHERE id = p_property_id AND deleted_at IS NULL
    FOR UPDATE;

    IF prop_rec.id IS NULL OR prop_rec.moderation_status NOT IN ('approved', 'published', 'active', 'under_offer')
       OR prop_rec.availability_status <> 'available' THEN
      RAISE EXCEPTION 'Listing is not open for purchase offers';
    END IF;

    IF prop_rec.owner_user_id = p_actor_user_id THEN
      RAISE EXCEPTION 'Sellers cannot submit offers on their own listings';
    END IF;

    INSERT INTO public.purchase_offers (
      property_id,
      buyer_user_id,
      seller_user_id,
      agency_id,
      offer_amount_minor_units,
      currency_code,
      message,
      financing_note,
      status,
      disclaimer_acknowledged,
      expires_at,
      idempotency_key
    )
    VALUES (
      prop_rec.id,
      p_actor_user_id,
      prop_rec.owner_user_id,
      prop_rec.agency_id,
      p_amount_minor_units,
      prop_rec.currency_code,
      p_message,
      p_financing_note,
      'PENDING',
      TRUE,
      NOW() + INTERVAL '14 days',
      p_idempotency_key
    )
    RETURNING * INTO updated_offer;

    INSERT INTO public.purchase_offer_history (
      offer_id, property_id, from_status, to_status, amount_minor_units, actor_user_id, actor_role, notes
    )
    VALUES (
      updated_offer.id, prop_rec.id, NULL, 'PENDING', p_amount_minor_units, p_actor_user_id, 'buyer', p_message
    );

    RETURN updated_offer;
  END IF;

  SELECT * INTO offer_rec
  FROM public.purchase_offers
  WHERE id = p_offer_id AND deleted_at IS NULL
  FOR UPDATE;

  IF offer_rec.id IS NULL THEN
    RAISE EXCEPTION 'Purchase offer not found';
  END IF;

  is_buyer := (offer_rec.buyer_user_id = p_actor_user_id);
  is_seller := (
    offer_rec.seller_user_id = p_actor_user_id
    OR (offer_rec.agency_id IS NOT NULL AND public.is_agency_member(offer_rec.agency_id, p_actor_user_id))
  );

  prev_status := offer_rec.status;

  IF p_action = 'withdraw' THEN
    IF NOT is_buyer THEN
      RAISE EXCEPTION 'Only the submitting buyer can withdraw an offer';
    END IF;
    IF prev_status NOT IN ('PENDING', 'COUNTERED') THEN
      RAISE EXCEPTION 'Offer in status % cannot be withdrawn', prev_status;
    END IF;
    next_status := 'WITHDRAWN';
    actor_role_label := 'buyer';
  ELSIF p_action = 'accept_counter' THEN
    IF NOT is_buyer OR prev_status <> 'COUNTERED' THEN
      RAISE EXCEPTION 'Only the buyer can accept a COUNTERED offer';
    END IF;
    next_status := 'ACCEPTED';
    actor_role_label := 'buyer';
  ELSIF p_action = 'accept' THEN
    IF NOT is_seller OR prev_status <> 'PENDING' THEN
      RAISE EXCEPTION 'Only the seller or agency can accept a PENDING offer';
    END IF;
    next_status := 'ACCEPTED';
    actor_role_label := 'seller';
  ELSIF p_action = 'reject' THEN
    IF NOT (is_seller OR is_buyer) OR prev_status NOT IN ('PENDING', 'COUNTERED') THEN
      RAISE EXCEPTION 'Offer in status % cannot be rejected', prev_status;
    END IF;
    next_status := 'REJECTED';
    actor_role_label := CASE WHEN is_seller THEN 'seller' ELSE 'buyer' END;
  ELSIF p_action = 'counter' THEN
    IF NOT is_seller OR prev_status <> 'PENDING' THEN
      RAISE EXCEPTION 'Only the seller or agency can counter a PENDING offer';
    END IF;
    IF p_counter_amount_minor_units IS NULL OR p_counter_amount_minor_units <= 0 THEN
      RAISE EXCEPTION 'Positive XAF counter-offer amount is required';
    END IF;
    next_status := 'COUNTERED';
    actor_role_label := 'seller';
  ELSE
    RAISE EXCEPTION 'Unsupported offer action: %', p_action;
  END IF;

  UPDATE public.purchase_offers
  SET status = next_status,
      counter_amount_minor_units = CASE WHEN next_status = 'COUNTERED' THEN p_counter_amount_minor_units ELSE counter_amount_minor_units END,
      seller_notes = CASE WHEN is_seller AND p_message IS NOT NULL THEN p_message ELSE seller_notes END,
      responded_by_user_id = p_actor_user_id,
      responded_at = NOW()
  WHERE id = offer_rec.id
  RETURNING * INTO updated_offer;

  INSERT INTO public.purchase_offer_history (
    offer_id, property_id, from_status, to_status, amount_minor_units, actor_user_id, actor_role, notes
  )
  VALUES (
    offer_rec.id,
    offer_rec.property_id,
    prev_status,
    next_status,
    CASE
      WHEN next_status = 'COUNTERED' THEN p_counter_amount_minor_units
      WHEN prev_status = 'COUNTERED' AND next_status = 'ACCEPTED' THEN COALESCE(offer_rec.counter_amount_minor_units, offer_rec.offer_amount_minor_units)
      ELSE offer_rec.offer_amount_minor_units
    END,
    p_actor_user_id,
    actor_role_label,
    p_message
  );

  RETURN updated_offer;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_reservation_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_reservation_holds() TO service_role;

REVOKE ALL ON FUNCTION public.create_reservation_atomic(UUID, UUID, UUID, DATE, DATE, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(UUID, UUID, UUID, DATE, DATE, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.transition_reservation_status(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_reservation_status(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.submit_or_respond_offer_atomic(TEXT, UUID, UUID, UUID, BIGINT, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_or_respond_offer_atomic(TEXT, UUID, UUID, UUID, BIGINT, BIGINT, TEXT, TEXT, TEXT) TO service_role;

-- ============================================================================
-- 3. HARDEN STORAGE FOLDER UUID VALIDATION & SUPPORT TICKET INTEGRITY
-- ============================================================================

DROP POLICY IF EXISTS "Agency admins manage agency assets" ON storage.objects;
CREATE POLICY "Agency admins manage agency assets"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'agency-assets'
  AND array_length(storage.foldername(name), 1) >= 1
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
)
WITH CHECK (
  bucket_id = 'agency-assets'
  AND array_length(storage.foldername(name), 1) >= 1
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
);

-- Prevent non-admin users from altering ticket assignment, priority, ownership, or reopening closed tickets
CREATE OR REPLACE FUNCTION public.guard_support_ticket_client_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_active_account(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: suspended or deleted accounts cannot update support tickets';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number
     OR NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.assigned_admin_id IS DISTINCT FROM OLD.assigned_admin_id
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'Unauthorized modification of protected support ticket metadata';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'CLOSED' THEN
    RAISE EXCEPTION 'Customers may only close support tickets; administrative triage statuses require an administrator';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_support_ticket_client_columns ON public.support_tickets;
CREATE TRIGGER trg_guard_support_ticket_client_columns
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.guard_support_ticket_client_columns();

DROP POLICY IF EXISTS "Admins update support tickets or owners close" ON public.support_tickets;
CREATE POLICY "Admins update support tickets or owners close" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      (user_id = auth.uid() AND public.is_active_account(auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.is_active_account(auth.uid()) AND status = 'CLOSED')
    OR public.is_admin(auth.uid())
  );

-- ============================================================================
-- 4. TIGHTEN PROFILE, REVIEW, CONVERSATION, VIEWING & OFFER UPDATE RLS POLICIES
-- ============================================================================

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND deleted_at IS NULL AND is_suspended = FALSE)
  WITH CHECK (
    auth.uid() = id
    AND deleted_at IS NULL
    AND is_suspended = FALSE
    AND primary_account_category NOT IN ('admin', 'super_admin')
  );

DROP POLICY IF EXISTS "Eligible authors insert reviews" ON public.reviews;
CREATE POLICY "Eligible authors insert reviews"
  ON public.reviews FOR INSERT TO authenticated
  WITH CHECK (
    author_user_id = auth.uid()
    AND public.is_active_account(auth.uid())
    AND moderation_status IN ('published', 'flagged')
    AND (target_user_id IS NULL OR target_user_id <> auth.uid())
    AND (
      EXISTS (
        SELECT 1
        FROM public.reservations r
        WHERE r.id = reservation_id
          AND r.guest_user_id = auth.uid()
          AND r.status = 'completed'
          AND r.deleted_at IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM public.verified_review_eligibilities vre
        WHERE vre.reviewer_user_id = auth.uid()
          AND vre.target_type = reviews.target_type
          AND (vre.expires_at IS NULL OR vre.expires_at > NOW())
      )
    )
  );

DROP POLICY IF EXISTS "Participants update conversations" ON public.conversations;
CREATE POLICY "Participants update conversations" ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  )
  WITH CHECK (
    public.is_conversation_participant(id, auth.uid())
    OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
  );

DROP POLICY IF EXISTS "Participants update or mark messages read" ON public.conversation_messages;
CREATE POLICY "Participants update or mark messages read" ON public.conversation_messages
  FOR UPDATE TO authenticated
  USING (
    public.is_conversation_participant(conversation_id, auth.uid())
  )
  WITH CHECK (
    public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants update viewing appointments" ON public.viewing_appointments;
CREATE POLICY "Participants update viewing appointments" ON public.viewing_appointments
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Participants update purchase offers" ON public.purchase_offers;
CREATE POLICY "Participants update purchase offers" ON public.purchase_offers
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );
-- <<< END 202612090022_security_audit_hardening.sql

-- ============================================================================
-- BACKFILL EXISTING AUTH USERS + RELOAD POSTGREST SCHEMA CACHE
-- ============================================================================

WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM' LIMIT 1)
INSERT INTO public.profiles (id, email, full_name, country_id, preferred_language, primary_account_category)
SELECT
  u.id,
  COALESCE(u.email, u.id::TEXT || '@member.rentcam.local'),
  COALESCE(NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''), ''),
  cm.id,
  CASE
    WHEN u.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
    ELSE 'en'::public.supported_language
  END,
  'regular_user'::public.account_category
FROM auth.users u
CROSS JOIN cm
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_reason)
SELECT p.id, 'regular_user'::public.app_role, 'Schema backfill default role'
FROM public.profiles p
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.user_preferences (user_id, preferred_language, preferred_currency)
SELECT p.id, p.preferred_language, 'XAF'
FROM public.profiles p
ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
