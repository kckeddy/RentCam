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
CREATE POLICY "Public read active country verification rules"
  ON public.country_verification_rules FOR SELECT
  USING (is_active = TRUE OR public.is_admin(auth.uid()));

CREATE POLICY "Admins manage country verification rules"
  ON public.country_verification_rules FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Data retention policies: authenticated read summary, admins manage
CREATE POLICY "Authenticated read data retention policies"
  ON public.data_retention_policies FOR SELECT TO authenticated
  USING (TRUE);

CREATE POLICY "Admins manage data retention policies"
  ON public.data_retention_policies FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Identity verification applications: strictly owner or admin (NEVER public)
CREATE POLICY "Users and admins read own identity verification"
  ON public.identity_verification_applications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Users submit own identity verification"
  ON public.identity_verification_applications FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING'));

CREATE POLICY "Users update own pending identity verification"
  ON public.identity_verification_applications FOR UPDATE TO authenticated
  USING ((user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING', 'MORE_INFORMATION_REQUIRED', 'REJECTED')) OR public.is_admin(auth.uid()))
  WITH CHECK ((user_id = auth.uid() AND workflow_status IN ('NOT_SUBMITTED', 'PENDING')) OR public.is_admin(auth.uid()));

-- Agency verification applications: agency admins or platform admins
CREATE POLICY "Agency admins and platform admins read agency verification"
  ON public.agency_verification_applications FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR public.is_agency_admin(agency_id, auth.uid())
    OR submitted_by_user_id = auth.uid()
  );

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
CREATE POLICY "Property managers and admins read property verification requests"
  ON public.property_verification_requests FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR requested_by_user_id = auth.uid()
    OR public.can_manage_property(property_id, auth.uid())
  );

CREATE POLICY "Property managers submit property verification requests"
  ON public.property_verification_requests FOR INSERT TO authenticated
  WITH CHECK (
    requested_by_user_id = auth.uid()
    AND public.can_manage_property(property_id, auth.uid())
    AND workflow_status = 'PENDING'
  );

-- Verification documents: uploader or authorized admin ONLY (NEVER public)
CREATE POLICY "Owners and admins read verification document metadata"
  ON public.verification_documents FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR public.is_admin(auth.uid())
    )
  );

CREATE POLICY "Owners insert own verification document metadata"
  ON public.verification_documents FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY "Admins update verification document metadata"
  ON public.verification_documents FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Verification document access logs: admins only
CREATE POLICY "Admins read verification document access logs"
  ON public.verification_document_access_logs FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- Reviews: extend read policy so published non-deleted reviews are readable publicly
CREATE POLICY "Public read published reviews"
  ON public.reviews FOR SELECT
  USING (deleted_at IS NULL AND moderation_status = 'published');

CREATE POLICY "Eligible authors insert reviews"
  ON public.reviews FOR INSERT TO authenticated
  WITH CHECK (
    author_user_id = auth.uid()
    AND (target_user_id IS NULL OR target_user_id <> auth.uid())
  );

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
CREATE POLICY "Public read published review responses"
  ON public.review_responses FOR SELECT
  USING (deleted_at IS NULL AND moderation_status = 'published');

CREATE POLICY "Authors and admins read review edit history"
  ON public.review_edit_history FOR SELECT TO authenticated
  USING (editor_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Users and admins read verified review eligibilities"
  ON public.verified_review_eligibilities FOR SELECT TO authenticated
  USING (reviewer_user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Trust reports: confidential — only reporter and admins may read
CREATE POLICY "Reporters and admins read trust reports"
  ON public.trust_reports FOR SELECT TO authenticated
  USING (reporter_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Authenticated users submit trust reports"
  ON public.trust_reports FOR INSERT TO authenticated
  WITH CHECK (reporter_user_id = auth.uid());

CREATE POLICY "Admins moderate trust reports"
  ON public.trust_reports FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Moderation actions: admins read only
CREATE POLICY "Admins read moderation actions"
  ON public.moderation_actions FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 4. PRIVATE STORAGE POLICIES FOR 'verification-documents' (NO PUBLIC ACCESS)
-- ============================================================================

CREATE POLICY "Users upload own private verification documents"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

CREATE POLICY "Users and admins read private verification documents"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.is_admin(auth.uid())
    )
  );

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
