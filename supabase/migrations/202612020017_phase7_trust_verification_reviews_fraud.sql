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
