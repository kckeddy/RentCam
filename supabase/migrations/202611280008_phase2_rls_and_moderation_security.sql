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
CREATE POLICY "Public read approved available listings" ON public.properties
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL
    AND moderation_status = 'approved'
    AND availability_status = 'available'
    AND (expires_at IS NULL OR expires_at > NOW())
  );

-- Owners, agency members, and admins can read their own or agency properties in any status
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
CREATE POLICY "Owners and agency members insert listings" ON public.properties
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND (agency_id IS NULL OR public.is_agency_member(agency_id, auth.uid()))
    AND moderation_status IN ('draft', 'pending_review')
    AND featured_status = FALSE
  );

-- Owners, agency admins, and platform admins can update properties (trigger guards moderation fields)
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
CREATE POLICY "Public read subcategories" ON public.property_subcategories FOR SELECT USING (TRUE);
CREATE POLICY "Public read amenities" ON public.amenities FOR SELECT USING (TRUE);
CREATE POLICY "Public read property_locations" ON public.property_locations FOR SELECT USING (TRUE);

CREATE POLICY "Admins manage regions" ON public.regions
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Admins manage cities" ON public.cities
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Admins manage property_locations" ON public.property_locations
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Property images & amenities follow parent property visibility/management rules
CREATE POLICY "Public read approved property images" ON public.property_images
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers write property images" ON public.property_images
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Public read approved property media" ON public.property_media
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Public read approved property amenities" ON public.property_amenities
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers write property amenities" ON public.property_amenities
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

-- Saved properties: strictly private to authenticated user
CREATE POLICY "Users read own saved properties" ON public.saved_properties
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users insert own saved properties" ON public.saved_properties
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_property_publicly_visible(property_id));

CREATE POLICY "Users delete own saved properties" ON public.saved_properties
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Recently viewed properties: strictly private to authenticated user
CREATE POLICY "Users manage own recently viewed" ON public.recently_viewed_properties
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND public.is_property_publicly_visible(property_id));

-- Property reports: authenticated reporters can create and view their own; admins read/manage all
CREATE POLICY "Users submit property reports" ON public.property_reports
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_user_id AND public.is_property_publicly_visible(property_id));

CREATE POLICY "Reporters and admins read property reports" ON public.property_reports
  FOR SELECT TO authenticated
  USING (reporter_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Admins update property reports" ON public.property_reports
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Allow authenticated users to submit enquiries on publicly visible properties
CREATE POLICY "Authenticated users create enquiries" ON public.enquiries
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND sender_user_id <> recipient_user_id
    AND public.is_property_publicly_visible(property_id)
  );

-- Storage policies for property-images/{user_id}/{property_id}/*
CREATE POLICY "Authenticated upload property images"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-images'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

CREATE POLICY "Owners delete own property images"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'property-images'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);
