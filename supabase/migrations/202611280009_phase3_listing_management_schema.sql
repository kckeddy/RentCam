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
