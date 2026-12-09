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
CREATE POLICY "Public read approved property sale details" ON public.property_sale_details
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers write property sale details" ON public.property_sale_details
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Public read approved land specifications" ON public.land_specifications
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers write land specifications" ON public.land_specifications
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Public read approved commercial specifications" ON public.commercial_specifications
  FOR SELECT TO anon, authenticated
  USING (public.is_property_publicly_visible(property_id) OR public.can_manage_property(property_id, auth.uid()));

CREATE POLICY "Managers write commercial specifications" ON public.commercial_specifications
  FOR ALL TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()));

-- Private supporting documents: NEVER public! Strictly listing managers & admins only.
CREATE POLICY "Managers and admins read private property documents" ON public.property_documents
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()))
  );

CREATE POLICY "Managers insert private property documents" ON public.property_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND review_status = 'seller_uploaded'
    AND public.can_manage_property(property_id, auth.uid())
  );

CREATE POLICY "Managers and admins update private property documents" ON public.property_documents
  FOR UPDATE TO authenticated
  USING (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()))
  WITH CHECK (public.can_manage_property(property_id, auth.uid()) OR public.is_admin(auth.uid()));

-- Lock down private property-documents storage bucket to owner/agency/admin ONLY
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

CREATE POLICY "Managers upload property documents storage"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'property-documents'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
  AND (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.can_manage_property(((storage.foldername(name))[2])::UUID, auth.uid())
);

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

CREATE POLICY "Buyers initiate conversations on visible listings" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND public.is_property_publicly_visible(property_id)
  );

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

CREATE POLICY "Buyers request viewing appointments on visible listings" ON public.viewing_appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND status = 'pending'
    AND public.is_property_publicly_visible(property_id)
  );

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

CREATE POLICY "Buyers submit purchase offers on visible listings" ON public.purchase_offers
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND buyer_user_id <> seller_user_id
    AND status = 'PENDING'
    AND public.is_property_publicly_visible(property_id)
  );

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
