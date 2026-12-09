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
CREATE POLICY "Public read bookable guesthouses" ON public.guesthouses
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_guesthouse_bookable(id)
      OR public.can_manage_guesthouse(id, auth.uid())
    )
  );

CREATE POLICY "Operators manage own guesthouses" ON public.guesthouses
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(id, auth.uid()))
  WITH CHECK (
    operator_user_id = auth.uid()
    OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
    OR public.is_admin(auth.uid())
  );

-- Guesthouse details & Cancellation policies
CREATE POLICY "Public read bookable guesthouse details" ON public.guesthouse_details
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

CREATE POLICY "Operators manage guesthouse details" ON public.guesthouse_details
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

CREATE POLICY "Public read cancellation policies" ON public.reservation_cancellation_policies
  FOR SELECT TO anon, authenticated
  USING (
    (is_active = TRUE AND public.is_guesthouse_bookable(guesthouse_id))
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

CREATE POLICY "Operators manage cancellation policies" ON public.reservation_cancellation_policies
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Room types & Room images
DROP POLICY IF EXISTS "Operators and admins read room types" ON public.room_types;
CREATE POLICY "Public read active room types of bookable guesthouses" ON public.room_types
  FOR SELECT TO anon, authenticated
  USING (
    deleted_at IS NULL AND (
      (is_active = TRUE AND public.is_guesthouse_bookable(guesthouse_id))
      OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
    )
  );

CREATE POLICY "Operators manage own room types" ON public.room_types
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

CREATE POLICY "Public read room type images" ON public.room_type_images
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

CREATE POLICY "Operators manage room type images" ON public.room_type_images
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Room inventory, availability & maintenance blocks
CREATE POLICY "Operators manage room inventory" ON public.room_inventory
  FOR ALL TO authenticated
  USING (deleted_at IS NULL AND public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

CREATE POLICY "Public read room availability overrides" ON public.room_availability
  FOR SELECT TO anon, authenticated
  USING (
    public.is_guesthouse_bookable(guesthouse_id)
    OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
  );

CREATE POLICY "Operators manage room availability overrides" ON public.room_availability
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

CREATE POLICY "Operators manage maintenance blocks" ON public.room_maintenance_blocks
  FOR ALL TO authenticated
  USING (public.can_manage_guesthouse(guesthouse_id, auth.uid()))
  WITH CHECK (public.can_manage_guesthouse(guesthouse_id, auth.uid()));

-- Reservations, Guests & History (strictly guest + operator + admin)
DROP POLICY IF EXISTS "Guests and admins read reservations" ON public.reservations;
CREATE POLICY "Guests operators and admins read reservations" ON public.reservations
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      guest_user_id = auth.uid()
      OR public.can_manage_guesthouse(guesthouse_id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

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
