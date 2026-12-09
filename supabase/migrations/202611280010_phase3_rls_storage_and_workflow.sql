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
CREATE POLICY "Managers read listing status history" ON public.listing_status_history
  FOR SELECT TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()));

-- Listing submissions: readable by managers, insertable by managers submitting for themselves
CREATE POLICY "Managers read listing submissions" ON public.listing_submissions
  FOR SELECT TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers insert listing submissions" ON public.listing_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND public.can_manage_property(property_id, auth.uid())
  );

-- Notifications: private per user_id
CREATE POLICY "Users read own notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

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

CREATE POLICY "Managers upload property storage media"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id IN ('property-images', 'property-videos')
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
  AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
);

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
