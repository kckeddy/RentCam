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
