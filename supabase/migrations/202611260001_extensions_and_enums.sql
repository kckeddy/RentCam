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
