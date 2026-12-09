-- Migration: 202611300015_phase6_maps_geolocation_privacy.sql
-- Purpose: Phase 6 Advanced Maps, Geolocation, Coordinate Validation,
-- Location Privacy Controls, Cameroon Neighbourhood Coordinates, and Admin Location Audits.

-- ============================================================================
-- 1. EXTEND PROPERTIES WITH PHASE 6 GEOLOCATION, PRECISION & PRIVACY FIELDS
-- ============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS street_or_landmark TEXT,
  ADD COLUMN IF NOT EXISTS location_precision TEXT NOT NULL DEFAULT 'missing'
    CHECK (location_precision IN ('exact', 'approximate', 'city_only', 'missing')),
  ADD COLUMN IF NOT EXISTS location_visibility TEXT NOT NULL DEFAULT 'approximate'
    CHECK (location_visibility IN ('exact', 'approximate')),
  ADD COLUMN IF NOT EXISTS coordinate_status TEXT NOT NULL DEFAULT 'missing'
    CHECK (coordinate_status IN ('unverified', 'verified', 'invalid', 'missing', 'flagged')),
  ADD COLUMN IF NOT EXISTS coordinate_source TEXT NOT NULL DEFAULT 'none'
    CHECK (coordinate_source IN ('owner_pin', 'geocoded', 'admin_verified', 'city_centroid', 'none')),
  ADD COLUMN IF NOT EXISTS location_verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS location_verified_at TIMESTAMPTZ;

-- Enforce valid WGS84 latitude/longitude ranges and paired non-null coordinates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_lat_range_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_lat_range_check
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_lng_range_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_lng_range_check
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'properties_coord_pair_check' AND conrelid = 'public.properties'::regclass
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_coord_pair_check
      CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL));
  END IF;
END $$;

-- Normalize existing rows that already store coordinates
UPDATE public.properties
SET
  location_precision = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND location_precision = 'missing' THEN 'exact'
    ELSE location_precision
  END,
  coordinate_status = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_status = 'missing' THEN 'unverified'
    ELSE coordinate_status
  END,
  coordinate_source = CASE
    WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_source = 'none' THEN 'owner_pin'
    ELSE coordinate_source
  END;

-- Spatial bounding-box B-tree index & admin coordinate-status index
CREATE INDEX IF NOT EXISTS idx_properties_lat_lng
  ON public.properties (latitude, longitude)
  WHERE deleted_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_location_audit
  ON public.properties (coordinate_status, location_precision, city_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cities_lat_lng
  ON public.cities (latitude, longitude)
  WHERE is_active = TRUE AND latitude IS NOT NULL AND longitude IS NOT NULL;

-- ============================================================================
-- 2. SEED VERIFIED COORDINATES FOR POPULAR CAMEROON NEIGHBOURHOODS
-- ============================================================================

UPDATE public.property_locations pl
SET
  latitude = v.lat,
  longitude = v.lng
FROM (
  VALUES
    ('yaounde', 'bastos', 3.893800, 11.514300),
    ('yaounde', 'golf', 3.889100, 11.503400),
    ('yaounde', 'odza', 3.797500, 11.547200),
    ('yaounde', 'omnisports', 3.885600, 11.539800),
    ('yaounde', 'nlongkak', 3.881100, 11.522700),
    ('douala', 'bonapriso', 4.027900, 9.701600),
    ('douala', 'bonanjo', 4.043500, 9.687900),
    ('douala', 'akwa', 4.049600, 9.698700),
    ('douala', 'makepe', 4.079200, 9.744500),
    ('douala', 'logpom', 4.084600, 9.776400),
    ('buea', 'molyko', 4.158300, 9.286900),
    ('buea', 'gra-buea', 4.154400, 9.236700),
    ('limbe', 'down-beach', 4.014900, 9.208900),
    ('limbe', 'mile-4', 4.045100, 9.189200),
    ('kribi', 'mpangou', 2.943800, 9.910200),
    ('kribi', 'ngoye', 2.912500, 9.898400),
    ('bamenda', 'up-station', 5.952200, 10.152600),
    ('bafoussam', 'tamdja', 5.475400, 10.422300)
) AS v(city_slug, loc_slug, lat, lng)
JOIN public.cities c ON c.slug = v.city_slug
WHERE pl.city_id = c.id
  AND pl.slug = v.loc_slug
  AND (pl.latitude IS NULL OR pl.longitude IS NULL);

-- ============================================================================
-- 3. EXTEND REPORT REASONS WITH LOCATION-SPECIFIC ISSUES + AUDIT EVENTS TABLE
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
      'already_taken',
      'inappropriate_content',
      'duplicate_listing',
      'misleading_pricing',
      'wrong_location',
      'inaccurate_coordinates',
      'other'
    )
  );

CREATE TABLE IF NOT EXISTS public.location_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous_latitude NUMERIC(9, 6),
  previous_longitude NUMERIC(9, 6),
  new_latitude NUMERIC(9, 6),
  new_longitude NUMERIC(9, 6),
  previous_precision TEXT,
  new_precision TEXT,
  previous_visibility TEXT,
  new_visibility TEXT,
  previous_status TEXT,
  new_status TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_location_audit_events_property
  ON public.location_audit_events (property_id, created_at DESC);
