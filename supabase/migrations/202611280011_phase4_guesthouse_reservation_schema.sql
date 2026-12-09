-- Migration: 202611280011_phase4_guesthouse_reservation_schema.sql
-- Purpose: Phase 4 Guesthouses, Short-Stay Accommodation, Room Types, Inventory,
-- Availability Calendar, Maintenance Blocks, Cancellation Policies & Reservations.
-- Reuses and extends Phase 1 tables (guesthouses, room_types, reservations, reviews, notifications)
-- and links bookable guesthouses directly to approved/published properties.

-- ============================================================================
-- 1. EXTEND PUBLIC.GUESTHOUSES & CREATE GUESTHOUSE_DETAILS
-- ============================================================================

ALTER TABLE public.guesthouses
  ADD COLUMN IF NOT EXISTS property_id UUID UNIQUE REFERENCES public.properties(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS guesthouse_type TEXT NOT NULL DEFAULT 'guesthouse'
    CHECK (
      guesthouse_type IN (
        'guesthouse',
        'short_stay_apartment',
        'furnished_studio',
        'villa_stay',
        'serviced_residence',
        'hotel_suite',
        'holiday_home',
        'bed_and_breakfast'
      )
    ),
  ADD COLUMN IF NOT EXISTS short_summary TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS neighbourhood TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7),
  ADD COLUMN IF NOT EXISTS default_currency CHAR(3) NOT NULL DEFAULT 'XAF' REFERENCES public.currencies(code),
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_guesthouses_property
  ON public.guesthouses (property_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_guesthouses_location_active
  ON public.guesthouses (country_id, region_id, city_id, is_active)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.guesthouse_details (
  guesthouse_id UUID PRIMARY KEY REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  check_in_time TEXT NOT NULL DEFAULT '14:00',
  check_out_time TEXT NOT NULL DEFAULT '11:00',
  early_checkin_policy TEXT,
  late_checkout_policy TEXT,
  reception_hours TEXT DEFAULT '07:00 - 22:00',
  house_rules TEXT,
  quiet_hours TEXT DEFAULT '22:00 - 07:00',
  contact_phone TEXT,
  contact_email TEXT,
  whatsapp_contact TEXT,
  smoking_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  pets_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  events_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  breakfast_included BOOLEAN NOT NULL DEFAULT FALSE,
  instant_confirm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  hold_expiry_hours SMALLINT NOT NULL DEFAULT 24 CHECK (hold_expiry_hours BETWEEN 1 AND 168),
  service_fee_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (service_fee_minor_units >= 0),
  cleaning_fee_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (cleaning_fee_minor_units >= 0),
  amenities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_guesthouse_details_updated_at BEFORE UPDATE ON public.guesthouse_details
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. CANCELLATION POLICIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reservation_cancellation_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  policy_type TEXT NOT NULL DEFAULT 'moderate'
    CHECK (policy_type IN ('flexible', 'moderate', 'strict', 'non_refundable', 'custom')),
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  description_en TEXT NOT NULL,
  description_fr TEXT NOT NULL,
  free_cancellation_hours_before_checkin INTEGER NOT NULL DEFAULT 48
    CHECK (free_cancellation_hours_before_checkin >= 0 AND free_cancellation_hours_before_checkin <= 720),
  refund_percentage_before_cutoff SMALLINT NOT NULL DEFAULT 100
    CHECK (refund_percentage_before_cutoff BETWEEN 0 AND 100),
  refund_percentage_after_cutoff SMALLINT NOT NULL DEFAULT 0
    CHECK (refund_percentage_after_cutoff BETWEEN 0 AND 100),
  is_default BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cancellation_policies_default_per_guesthouse
  ON public.reservation_cancellation_policies (guesthouse_id)
  WHERE is_default = TRUE AND is_active = TRUE;

CREATE TRIGGER trg_reservation_cancellation_policies_updated_at
  BEFORE UPDATE ON public.reservation_cancellation_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. EXTEND ROOM_TYPES + CREATE ROOM_INVENTORY & ROOM_TYPE_IMAGES
-- ============================================================================

ALTER TABLE public.room_types
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS room_category TEXT NOT NULL DEFAULT 'standard'
    CHECK (room_category IN ('standard', 'deluxe', 'studio', 'suite', 'apartment_unit', 'family_room', 'villa_unit', 'executive')),
  ADD COLUMN IF NOT EXISTS max_adults SMALLINT NOT NULL DEFAULT 2 CHECK (max_adults BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS max_children SMALLINT NOT NULL DEFAULT 0 CHECK (max_children BETWEEN 0 AND 12),
  ADD COLUMN IF NOT EXISTS max_guests SMALLINT NOT NULL DEFAULT 2 CHECK (max_guests BETWEEN 1 AND 24),
  ADD COLUMN IF NOT EXISTS rooms_count INTEGER NOT NULL DEFAULT 1 CHECK (rooms_count >= 1 AND rooms_count <= 200),
  ADD COLUMN IF NOT EXISTS bed_configuration TEXT NOT NULL DEFAULT '1 Queen Bed',
  ADD COLUMN IF NOT EXISTS room_size_sqm INTEGER CHECK (room_size_sqm IS NULL OR room_size_sqm > 0),
  ADD COLUMN IF NOT EXISTS weekend_rate_minor_units BIGINT CHECK (weekend_rate_minor_units IS NULL OR weekend_rate_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS seasonal_pricing JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS min_stay_nights SMALLINT NOT NULL DEFAULT 1 CHECK (min_stay_nights >= 1 AND min_stay_nights <= 90),
  ADD COLUMN IF NOT EXISTS max_stay_nights SMALLINT NOT NULL DEFAULT 90 CHECK (max_stay_nights >= 1 AND max_stay_nights <= 365),
  ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS breakfast_included BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sort_order SMALLINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'room_types_stay_bounds_check'
  ) THEN
    ALTER TABLE public.room_types
      ADD CONSTRAINT room_types_stay_bounds_check CHECK (max_stay_nights >= min_stay_nights);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'room_types_guest_bounds_check'
  ) THEN
    ALTER TABLE public.room_types
      ADD CONSTRAINT room_types_guest_bounds_check CHECK (max_guests >= max_adults);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_room_types_guesthouse_active
  ON public.room_types (guesthouse_id, is_active, sort_order)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.room_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL,
  floor_label TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'inactive')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (room_type_id, unit_code)
);

CREATE INDEX IF NOT EXISTS idx_room_inventory_room_type
  ON public.room_inventory (room_type_id, status)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_room_inventory_updated_at BEFORE UPDATE ON public.room_inventory
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.room_type_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  property_id UUID REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'property-images' CHECK (storage_bucket IN ('property-images')),
  storage_path TEXT NOT NULL,
  public_url TEXT,
  caption TEXT,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  mime_type TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_type_images_room_type
  ON public.room_type_images (room_type_id, sort_order);

-- ============================================================================
-- 4. ROOM AVAILABILITY OVERRIDES & MAINTENANCE BLOCKS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.room_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  stay_date DATE NOT NULL,
  available_units_override INTEGER CHECK (available_units_override IS NULL OR available_units_override >= 0),
  custom_rate_minor_units BIGINT CHECK (custom_rate_minor_units IS NULL OR custom_rate_minor_units >= 0),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_type_id, stay_date)
);

CREATE INDEX IF NOT EXISTS idx_room_availability_lookup
  ON public.room_availability (room_type_id, stay_date);

CREATE TRIGGER trg_room_availability_updated_at BEFORE UPDATE ON public.room_availability
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.room_maintenance_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  guesthouse_id UUID NOT NULL REFERENCES public.guesthouses(id) ON DELETE CASCADE,
  room_type_id UUID NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  room_inventory_id UUID REFERENCES public.room_inventory(id) ON DELETE SET NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date > start_date),
  units_blocked INTEGER NOT NULL DEFAULT 1 CHECK (units_blocked >= 1),
  reason_type TEXT NOT NULL DEFAULT 'maintenance'
    CHECK (reason_type IN ('maintenance', 'renovation', 'owner_hold', 'walk_in_offline', 'inspection', 'other')),
  reason_notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_maintenance_blocks_dates
  ON public.room_maintenance_blocks (room_type_id, start_date, end_date)
  WHERE is_active = TRUE;

CREATE TRIGGER trg_room_maintenance_blocks_updated_at BEFORE UPDATE ON public.room_maintenance_blocks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. EXTEND RESERVATIONS, GUESTS & RESERVATION STATUS HISTORY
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
      AND rel.relname = 'reservations'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%status%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.reservations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_status_check
  CHECK (
    status IN (
      'pending',
      'accepted',
      'rejected',
      'confirmed',
      'cancelled',
      'expired',
      'completed',
      'no_show'
    )
  );

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS booking_reference TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS property_id UUID REFERENCES public.properties(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS cancellation_policy_id UUID REFERENCES public.reservation_cancellation_policies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS check_in_date DATE,
  ADD COLUMN IF NOT EXISTS check_out_date DATE,
  ADD COLUMN IF NOT EXISTS nights_count INTEGER CHECK (nights_count IS NULL OR nights_count >= 1),
  ADD COLUMN IF NOT EXISTS rooms_requested INTEGER NOT NULL DEFAULT 1 CHECK (rooms_requested >= 1 AND rooms_requested <= 20),
  ADD COLUMN IF NOT EXISTS adults_count INTEGER NOT NULL DEFAULT 1 CHECK (adults_count >= 1 AND adults_count <= 40),
  ADD COLUMN IF NOT EXISTS children_count INTEGER NOT NULL DEFAULT 0 CHECK (children_count >= 0 AND children_count <= 40),
  ADD COLUMN IF NOT EXISTS nightly_subtotal_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (nightly_subtotal_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS weekend_surcharge_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (weekend_surcharge_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS fees_minor_units BIGINT NOT NULL DEFAULT 0 CHECK (fees_minor_units >= 0),
  ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS guest_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS guest_contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS guest_contact_email TEXT,
  ADD COLUMN IF NOT EXISTS arrival_time_note TEXT,
  ADD COLUMN IF NOT EXISTS special_requests TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid_phase4'
    CHECK (payment_status IN ('unpaid_phase4')),
  ADD COLUMN IF NOT EXISTS hold_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reservations_dates_order_check'
  ) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_dates_order_check
      CHECK (check_in_date IS NULL OR check_out_date IS NULL OR check_out_date > check_in_date);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_reservations_room_dates_active
  ON public.reservations (room_type_id, status, check_in_date, check_out_date)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_guest_created
  ON public.reservations (guest_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_guesthouse_status
  ON public.reservations (guesthouse_id, status, check_in_date)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reservations_guest_idempotency
  ON public.reservations (guest_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.reservation_guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  guest_type TEXT NOT NULL DEFAULT 'adult' CHECK (guest_type IN ('adult', 'child')),
  phone_number TEXT,
  email TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservation_guests_reservation
  ON public.reservation_guests (reservation_id);

CREATE TABLE IF NOT EXISTS public.reservation_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  reason TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservation_status_history_reservation
  ON public.reservation_status_history (reservation_id, created_at DESC);

-- ============================================================================
-- 6. EXTEND REVIEWS & NOTIFICATIONS FOR RESERVATION LIFECYCLE
-- ============================================================================

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL;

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
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE CASCADE;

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
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder'
    )
  );
