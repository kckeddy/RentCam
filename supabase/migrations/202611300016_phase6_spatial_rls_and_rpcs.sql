-- Migration: 202611300016_phase6_spatial_rls_and_rpcs.sql
-- Purpose: Phase 6 Row Level Security for location audits, moderation/location column guards,
-- pure PostgreSQL Haversine spatial calculations, deterministic privacy displacement,
-- and secure geospatial search RPCs.

-- ============================================================================
-- 1. ENABLE RLS ON LOCATION AUDIT EVENTS (ADMIN ONLY)
-- ============================================================================

ALTER TABLE public.location_audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read location audit events" ON public.location_audit_events
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

CREATE POLICY "Admins insert location audit events" ON public.location_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));

-- ============================================================================
-- 2. EXTEND PROPERTY GUARD TRIGGER TO PROTECT ADMIN LOCATION VERIFICATION FIELDS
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
    IF NEW.coordinate_status = 'verified' OR NEW.location_verified_by IS NOT NULL OR NEW.location_verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only administrators can verify property coordinates';
    END IF;
    IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
      IF NEW.coordinate_status = 'missing' THEN
        NEW.coordinate_status := 'unverified';
      END IF;
      IF NEW.location_precision = 'missing' THEN
        NEW.location_precision := CASE
          WHEN NEW.location_visibility = 'approximate' THEN 'approximate'
          ELSE 'exact'
        END;
      END IF;
    ELSE
      NEW.coordinate_status := 'missing';
      NEW.location_precision := 'missing';
      NEW.coordinate_source := 'none';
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
    IF NEW.location_verified_by IS DISTINCT FROM OLD.location_verified_by
       OR NEW.location_verified_at IS DISTINCT FROM OLD.location_verified_at THEN
      RAISE EXCEPTION 'Only administrators can modify location verification metadata';
    END IF;
    IF NEW.coordinate_status IS DISTINCT FROM OLD.coordinate_status
       AND NEW.coordinate_status = 'verified' THEN
      RAISE EXCEPTION 'Only administrators can mark coordinates as verified';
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

    -- Reset coordinate verification when owner changes coordinates
    IF NEW.latitude IS DISTINCT FROM OLD.latitude OR NEW.longitude IS DISTINCT FROM OLD.longitude THEN
      NEW.location_verified_by := NULL;
      NEW.location_verified_at := NULL;
      IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
        NEW.coordinate_status := 'missing';
        NEW.location_precision := 'missing';
        NEW.coordinate_source := 'none';
      ELSE
        NEW.coordinate_status := 'unverified';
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
      OR NEW.street_or_landmark IS DISTINCT FROM OLD.street_or_landmark
      OR NEW.latitude IS DISTINCT FROM OLD.latitude
      OR NEW.longitude IS DISTINCT FROM OLD.longitude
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
-- 3. HAVERSINE DISTANCE & DETERMINISTIC APPROXIMATE-COORDINATE PRIVACY RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.haversine_distance_km(
  lat1 NUMERIC,
  lng1 NUMERIC,
  lat2 NUMERIC,
  lng2 NUMERIC
)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    CASE
      WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL
      ELSE ROUND(
        (
          6371.0 * 2.0 * ASIN(
            LEAST(
              1.0,
              SQRT(
                POWER(SIN(RADIANS(lat2 - lat1) / 2.0), 2)
                + COS(RADIANS(lat1)) * COS(RADIANS(lat2))
                * POWER(SIN(RADIANS(lng2 - lng1) / 2.0), 2)
              )
            )
          )
        )::NUMERIC,
        2
      )
    END;
$$;

CREATE OR REPLACE FUNCTION public.public_property_coordinates(
  prop_id UUID,
  raw_lat NUMERIC,
  raw_lng NUMERIC,
  visibility TEXT
)
RETURNS TABLE (public_latitude NUMERIC, public_longitude NUMERIC)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  hash_bytes BYTEA;
  angle_seed BIGINT;
  radius_seed BIGINT;
  angle_rad NUMERIC;
  offset_meters NUMERIC;
  delta_lat NUMERIC;
  delta_lng NUMERIC;
  cos_lat NUMERIC;
BEGIN
  IF raw_lat IS NULL OR raw_lng IS NULL THEN
    RETURN QUERY SELECT NULL::NUMERIC, NULL::NUMERIC;
    RETURN;
  END IF;

  IF visibility = 'exact' THEN
    RETURN QUERY SELECT ROUND(raw_lat, 6), ROUND(raw_lng, 6);
    RETURN;
  END IF;

  -- Deterministic ~420m-680m offset seeded by property UUID so public pins stay stable
  -- across requests without leaking exact home coordinates.
  hash_bytes := decode(md5(prop_id::TEXT), 'hex');
  angle_seed := (get_byte(hash_bytes, 0) * 256) + get_byte(hash_bytes, 1);
  radius_seed := (get_byte(hash_bytes, 2) * 256) + get_byte(hash_bytes, 3);
  angle_rad := ((ABS(angle_seed) % 360)::NUMERIC * PI()) / 180.0;
  offset_meters := 420.0 + (ABS(radius_seed) % 260)::NUMERIC;

  delta_lat := (offset_meters * COS(angle_rad)) / 111320.0;
  cos_lat := GREATEST(0.2, ABS(COS(RADIANS(raw_lat))));
  delta_lng := (offset_meters * SIN(angle_rad)) / (111320.0 * cos_lat);

  RETURN QUERY
  SELECT
    ROUND(GREATEST(-90.0, LEAST(90.0, raw_lat + delta_lat)), 6),
    ROUND(GREATEST(-180.0, LEAST(180.0, raw_lng + delta_lng)), 6);
END;
$$;

CREATE OR REPLACE FUNCTION public.search_properties_geo(
  center_lat NUMERIC DEFAULT NULL,
  center_lng NUMERIC DEFAULT NULL,
  radius_km NUMERIC DEFAULT NULL,
  bbox_south NUMERIC DEFAULT NULL,
  bbox_north NUMERIC DEFAULT NULL,
  bbox_west NUMERIC DEFAULT NULL,
  bbox_east NUMERIC DEFAULT NULL,
  max_results INTEGER DEFAULT 200
)
RETURNS TABLE (
  property_id UUID,
  public_latitude NUMERIC,
  public_longitude NUMERIC,
  distance_km NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      p.id,
      pc.public_latitude,
      pc.public_longitude
    FROM public.properties p
    CROSS JOIN LATERAL public.public_property_coordinates(
      p.id,
      p.latitude,
      p.longitude,
      p.location_visibility
    ) pc
    WHERE p.deleted_at IS NULL
      AND p.moderation_status IN ('approved', 'published', 'active', 'under_offer')
      AND p.availability_status = 'available'
      AND (p.expires_at IS NULL OR p.expires_at > NOW())
      AND p.latitude IS NOT NULL
      AND p.longitude IS NOT NULL
      AND p.coordinate_status <> 'invalid'
  ),
  filtered AS (
    SELECT
      b.id,
      b.public_latitude,
      b.public_longitude,
      public.haversine_distance_km(center_lat, center_lng, b.public_latitude, b.public_longitude) AS dist_km
    FROM base b
    WHERE (
      bbox_south IS NULL OR bbox_north IS NULL OR bbox_west IS NULL OR bbox_east IS NULL
      OR (
        b.public_latitude BETWEEN bbox_south AND bbox_north
        AND b.public_longitude BETWEEN bbox_west AND bbox_east
      )
    )
  )
  SELECT
    f.id AS property_id,
    f.public_latitude,
    f.public_longitude,
    f.dist_km AS distance_km
  FROM filtered f
  WHERE radius_km IS NULL OR center_lat IS NULL OR center_lng IS NULL OR f.dist_km <= radius_km
  ORDER BY f.dist_km ASC NULLS LAST
  LIMIT LEAST(GREATEST(COALESCE(max_results, 200), 1), 500);
$$;
