-- Migration: 202612090022_security_audit_hardening.sql
-- Purpose: Pre-Phase 9 Security Audit Hardening across PostgreSQL RLS helpers,
-- active-account checks for suspended/deleted accounts, backend-only SECURITY DEFINER
-- RPC privileges, storage UUID folder guards, and strict WITH CHECK update policies.

-- ============================================================================
-- 1. ACTIVE ACCOUNT HELPER & HARDENED AUTHORIZATION FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_account(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN target_user_id IS NULL THEN FALSE
    ELSE EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = target_user_id
        AND p.deleted_at IS NULL
        AND p.is_suspended = FALSE
    )
  END;
$$;

-- Hardened role checks: suspended or soft-deleted users immediately lose all RLS privileges
CREATE OR REPLACE FUNCTION public.has_role(target_user_id UUID, required_role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role = required_role
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role IN ('admin', 'super_admin')
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role = 'super_admin'
      AND ur.is_active = TRUE
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_member(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    JOIN public.profiles p ON p.id = am.user_id
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.status = 'active'
      AND am.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_admin(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    JOIN public.profiles p ON p.id = am.user_id
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.member_role IN ('owner', 'manager')
      AND am.status = 'active'
      AND am.deleted_at IS NULL
      AND p.deleted_at IS NULL
      AND p.is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_account(p_user_id) AND (
    EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = p_conversation_id
        AND c.deleted_at IS NULL
        AND (
          c.buyer_user_id = p_user_id
          OR c.seller_user_id = p_user_id
          OR c.assigned_agent_user_id = p_user_id
          OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, p_user_id))
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.conversation_participants cp
      WHERE cp.conversation_id = p_conversation_id
        AND cp.user_id = p_user_id
    )
  );
$$;

-- Hardened self-service account category adoption: blocks suspended/deleted accounts
CREATE OR REPLACE FUNCTION public.adopt_account_category(target_category public.account_category)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_profile public.profiles;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_active_account(uid) THEN
    RAISE EXCEPTION 'Forbidden: suspended or deleted accounts cannot modify account categories';
  END IF;

  IF target_category IN ('admin', 'super_admin') THEN
    INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
    VALUES (uid, 'security.privilege_escalation_attempt', 'user_roles', uid, 'critical',
            jsonb_build_object('attempted_category', target_category::TEXT));
    RAISE EXCEPTION 'Administrator roles can only be assigned by a trusted server operation';
  END IF;

  INSERT INTO public.user_roles (user_id, role, granted_by, granted_reason)
  VALUES (uid, target_category::TEXT::public.app_role, uid, 'Self-service marketplace category selection')
  ON CONFLICT (user_id, role) DO UPDATE SET is_active = TRUE, updated_at = NOW();

  UPDATE public.profiles
  SET primary_account_category = target_category,
      updated_at = NOW()
  WHERE id = uid
    AND deleted_at IS NULL
    AND is_suspended = FALSE
  RETURNING * INTO updated_profile;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (uid, target_category::TEXT::public.app_role, 'profile.category_adopted', 'profiles', uid, 'info',
          jsonb_build_object('category', target_category::TEXT));

  RETURN updated_profile;
END;
$$;

-- ============================================================================
-- 2. LOCK DOWN BACKEND-ONLY SECURITY DEFINER RPCS (NO PUBLIC/AUTH SPOOFING)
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
  IF auth.role() <> 'service_role' AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: expire_stale_reservation_holds requires server service_role';
  END IF;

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
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: create_reservation_atomic may only be invoked by the backend service_role';
  END IF;

  IF p_guest_user_id IS NULL OR NOT public.is_active_account(p_guest_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required to create a reservation';
  END IF;

  IF p_check_out_date <= p_check_in_date THEN
    RAISE EXCEPTION 'Check-out date must be strictly after check-in date';
  END IF;

  IF p_check_in_date < (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
    RAISE EXCEPTION 'Check-in date cannot be in the past';
  END IF;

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
  verified_admin BOOLEAN := FALSE;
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
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: transition_reservation_status may only be invoked by the backend service_role';
  END IF;

  IF p_actor_user_id IS NULL OR NOT public.is_active_account(p_actor_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required';
  END IF;

  verified_admin := public.is_admin(p_actor_user_id);
  IF p_is_admin_override AND NOT verified_admin THEN
    RAISE EXCEPTION 'Forbidden: admin override requested by non-admin actor';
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

  IF NOT is_guest AND NOT is_operator AND NOT verified_admin THEN
    RAISE EXCEPTION 'Forbidden: you do not have permission to update this reservation';
  END IF;

  IF p_next_status IN ('accepted', 'rejected', 'confirmed', 'completed', 'no_show') THEN
    IF NOT is_operator AND NOT verified_admin THEN
      RAISE EXCEPTION 'Forbidden: only the guesthouse operator or administrator may set status %', p_next_status;
    END IF;
    actor_role_label := CASE WHEN verified_admin AND NOT is_operator THEN 'admin' ELSE 'operator' END;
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
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: submit_or_respond_offer_atomic may only be invoked by the backend service_role';
  END IF;

  IF p_actor_user_id IS NULL OR NOT public.is_active_account(p_actor_user_id) THEN
    RAISE EXCEPTION 'Active authenticated account required';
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

REVOKE ALL ON FUNCTION public.expire_stale_reservation_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_reservation_holds() TO service_role;

REVOKE ALL ON FUNCTION public.create_reservation_atomic(UUID, UUID, UUID, DATE, DATE, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(UUID, UUID, UUID, DATE, DATE, INTEGER, INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.transition_reservation_status(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_reservation_status(UUID, UUID, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

REVOKE ALL ON FUNCTION public.submit_or_respond_offer_atomic(TEXT, UUID, UUID, UUID, BIGINT, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_or_respond_offer_atomic(TEXT, UUID, UUID, UUID, BIGINT, BIGINT, TEXT, TEXT, TEXT) TO service_role;

-- ============================================================================
-- 3. HARDEN STORAGE FOLDER UUID VALIDATION & SUPPORT TICKET INTEGRITY
-- ============================================================================

DROP POLICY IF EXISTS "Agency admins manage agency assets" ON storage.objects;
CREATE POLICY "Agency admins manage agency assets"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'agency-assets'
  AND array_length(storage.foldername(name), 1) >= 1
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
)
WITH CHECK (
  bucket_id = 'agency-assets'
  AND array_length(storage.foldername(name), 1) >= 1
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
);

-- Prevent non-admin users from altering ticket assignment, priority, ownership, or reopening closed tickets
CREATE OR REPLACE FUNCTION public.guard_support_ticket_client_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_active_account(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: suspended or deleted accounts cannot update support tickets';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number
     OR NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.assigned_admin_id IS DISTINCT FROM OLD.assigned_admin_id
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'Unauthorized modification of protected support ticket metadata';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'CLOSED' THEN
    RAISE EXCEPTION 'Customers may only close support tickets; administrative triage statuses require an administrator';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_support_ticket_client_columns ON public.support_tickets;
CREATE TRIGGER trg_guard_support_ticket_client_columns
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.guard_support_ticket_client_columns();

DROP POLICY IF EXISTS "Admins update support tickets or owners close" ON public.support_tickets;
CREATE POLICY "Admins update support tickets or owners close" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      (user_id = auth.uid() AND public.is_active_account(auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.is_active_account(auth.uid()) AND status = 'CLOSED')
    OR public.is_admin(auth.uid())
  );

-- ============================================================================
-- 4. TIGHTEN PROFILE, REVIEW, CONVERSATION, VIEWING & OFFER UPDATE RLS POLICIES
-- ============================================================================

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND deleted_at IS NULL AND is_suspended = FALSE)
  WITH CHECK (
    auth.uid() = id
    AND deleted_at IS NULL
    AND is_suspended = FALSE
    AND primary_account_category NOT IN ('admin', 'super_admin')
  );

DROP POLICY IF EXISTS "Eligible authors insert reviews" ON public.reviews;
CREATE POLICY "Eligible authors insert reviews"
  ON public.reviews FOR INSERT TO authenticated
  WITH CHECK (
    author_user_id = auth.uid()
    AND public.is_active_account(auth.uid())
    AND moderation_status IN ('published', 'flagged')
    AND (target_user_id IS NULL OR target_user_id <> auth.uid())
    AND (
      EXISTS (
        SELECT 1
        FROM public.reservations r
        WHERE r.id = reservation_id
          AND r.guest_user_id = auth.uid()
          AND r.status = 'completed'
          AND r.deleted_at IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM public.verified_review_eligibilities vre
        WHERE vre.reviewer_user_id = auth.uid()
          AND vre.target_type = reviews.target_type
          AND (vre.expires_at IS NULL OR vre.expires_at > NOW())
      )
    )
  );

DROP POLICY IF EXISTS "Participants update conversations" ON public.conversations;
CREATE POLICY "Participants update conversations" ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  )
  WITH CHECK (
    public.is_conversation_participant(id, auth.uid())
    OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
  );

DROP POLICY IF EXISTS "Participants update or mark messages read" ON public.conversation_messages;
CREATE POLICY "Participants update or mark messages read" ON public.conversation_messages
  FOR UPDATE TO authenticated
  USING (
    public.is_conversation_participant(conversation_id, auth.uid())
  )
  WITH CHECK (
    public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants update viewing appointments" ON public.viewing_appointments;
CREATE POLICY "Participants update viewing appointments" ON public.viewing_appointments
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Participants update purchase offers" ON public.purchase_offers;
CREATE POLICY "Participants update purchase offers" ON public.purchase_offers
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  )
  WITH CHECK (
    public.is_active_account(auth.uid()) AND (
      buyer_user_id = auth.uid()
      OR seller_user_id = auth.uid()
      OR (agency_id IS NOT NULL AND public.is_agency_member(agency_id, auth.uid()))
      OR public.is_admin(auth.uid())
    )
  );
