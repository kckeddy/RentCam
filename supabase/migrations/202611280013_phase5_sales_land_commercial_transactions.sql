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

CREATE TRIGGER trg_property_sale_details_updated_at BEFORE UPDATE ON public.property_sale_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_land_specifications_updated_at BEFORE UPDATE ON public.land_specifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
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

CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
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
