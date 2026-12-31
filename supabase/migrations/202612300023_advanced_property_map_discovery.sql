-- ============================================================================
-- RENTCAM — Advanced Interactive Property Map & Location Discovery Migration
-- Adds structured administrative address columns, quarter search bounding boxes,
-- expanded Cameroon neighbourhood coordinates, and fast location indexes.
-- Safe and idempotent: never overwrites existing admin-verified data.
-- ============================================================================

-- 1. Structured administrative & street location fields on public.properties
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS division TEXT,
  ADD COLUMN IF NOT EXISTS subdivision TEXT,
  ADD COLUMN IF NOT EXISTS street_name TEXT;

-- 2. Structured division/municipality & search bounding boxes on public.property_locations
ALTER TABLE public.property_locations
  ADD COLUMN IF NOT EXISTS division TEXT,
  ADD COLUMN IF NOT EXISTS municipality TEXT,
  ADD COLUMN IF NOT EXISTS bounds_north NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS bounds_south NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS bounds_east NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS bounds_west NUMERIC(9, 6);

-- 3. Helpful indexes for progressive location discovery & admin audits
CREATE INDEX IF NOT EXISTS idx_properties_city_neighbourhood
  ON public.properties (city_id, lower(neighbourhood))
  WHERE deleted_at IS NULL AND neighbourhood IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_division_subdivision
  ON public.properties (lower(division), lower(subdivision))
  WHERE deleted_at IS NULL AND (division IS NOT NULL OR subdivision IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_properties_verification_status
  ON public.properties (property_verification_status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_missing_coordinates
  ON public.properties (city_id, moderation_status)
  WHERE deleted_at IS NULL AND (latitude IS NULL OR longitude IS NULL);

CREATE INDEX IF NOT EXISTS idx_property_locations_lookup
  ON public.property_locations (city_id, lower(neighbourhood_name))
  WHERE is_active = TRUE;

-- 4. Seed expanded authentic Cameroon quarters with approximate centre coordinates
--    and quarter search bounding boxes (derived conservatively around known hubs).
WITH c AS (SELECT id, country_id, region_id, slug FROM public.cities)
INSERT INTO public.property_locations (
  country_id, region_id, city_id, neighbourhood_name, slug,
  division, municipality, latitude, longitude,
  bounds_north, bounds_south, bounds_east, bounds_west, is_popular
)
SELECT
  c.country_id,
  c.region_id,
  c.id,
  n.name,
  n.slug,
  n.division,
  n.municipality,
  n.lat,
  n.lng,
  ROUND((n.lat + n.half_deg)::NUMERIC, 6),
  ROUND((n.lat - n.half_deg)::NUMERIC, 6),
  ROUND((n.lng + n.half_deg)::NUMERIC, 6),
  ROUND((n.lng - n.half_deg)::NUMERIC, 6),
  n.popular
FROM c
JOIN (VALUES
  -- Yaounde (Mfoundi)
  ('yaounde', 'Bastos', 'bastos', 'Mfoundi', 'Yaounde I', 3.893800, 11.514300, 0.0150, TRUE),
  ('yaounde', 'Golf', 'golf', 'Mfoundi', 'Yaounde I', 3.889100, 11.503400, 0.0140, TRUE),
  ('yaounde', 'Nlongkak', 'nlongkak', 'Mfoundi', 'Yaounde I', 3.881100, 11.522700, 0.0140, TRUE),
  ('yaounde', 'Omnisports', 'omnisports', 'Mfoundi', 'Yaounde V', 3.885600, 11.539800, 0.0150, TRUE),
  ('yaounde', 'Etoa-Meki', 'etoa-meki', 'Mfoundi', 'Yaounde I', 3.876800, 11.526200, 0.0120, TRUE),
  ('yaounde', 'Essos', 'essos', 'Mfoundi', 'Yaounde V', 3.869200, 11.545300, 0.0160, TRUE),
  ('yaounde', 'Cite Verte', 'cite-verte', 'Mfoundi', 'Yaounde II', 3.872100, 11.491200, 0.0140, TRUE),
  ('yaounde', 'Melen', 'melen', 'Mfoundi', 'Yaounde VI', 3.862600, 11.495900, 0.0140, TRUE),
  ('yaounde', 'Biyem-Assi', 'biyem-assi', 'Mfoundi', 'Yaounde VI', 3.840700, 11.484600, 0.0180, TRUE),
  ('yaounde', 'Mendong', 'mendong', 'Mfoundi', 'Yaounde VI', 3.835700, 11.471800, 0.0160, FALSE),
  ('yaounde', 'Simbock', 'simbock', 'Mfoundi', 'Yaounde VI', 3.820400, 11.477400, 0.0160, FALSE),
  ('yaounde', 'Mvan', 'mvan', 'Mfoundi', 'Yaounde IV', 3.816900, 11.521800, 0.0160, FALSE),
  ('yaounde', 'Odza', 'odza', 'Mfoundi', 'Yaounde IV', 3.797500, 11.547200, 0.0200, TRUE),
  ('yaounde', 'Nsam', 'nsam', 'Mfoundi', 'Yaounde III', 3.830100, 11.509400, 0.0140, FALSE),
  ('yaounde', 'Mimboman', 'mimboman', 'Mfoundi', 'Yaounde IV', 3.874200, 11.564800, 0.0160, FALSE),
  ('yaounde', 'Emana', 'emana', 'Mfoundi', 'Yaounde I', 3.916300, 11.519400, 0.0160, FALSE),
  ('yaounde', 'Mvog-Mbi', 'mvog-mbi', 'Mfoundi', 'Yaounde IV', 3.854800, 11.522600, 0.0120, FALSE),
  -- Douala (Wouri)
  ('douala', 'Bonamoussadi', 'bonamoussadi', 'Wouri', 'Douala V', 4.088600, 9.736100, 0.0180, TRUE),
  ('douala', 'Bonapriso', 'bonapriso', 'Wouri', 'Douala I', 4.027900, 9.701600, 0.0150, TRUE),
  ('douala', 'Bonanjo', 'bonanjo', 'Wouri', 'Douala I', 4.043500, 9.687900, 0.0140, TRUE),
  ('douala', 'Akwa', 'akwa', 'Wouri', 'Douala I', 4.049600, 9.698700, 0.0140, TRUE),
  ('douala', 'Deido', 'deido', 'Wouri', 'Douala I', 4.064200, 9.709100, 0.0140, TRUE),
  ('douala', 'Bali', 'bali', 'Wouri', 'Douala I', 4.036500, 9.695200, 0.0120, TRUE),
  ('douala', 'Makepe', 'makepe', 'Wouri', 'Douala V', 4.079200, 9.744500, 0.0180, TRUE),
  ('douala', 'Logpom', 'logpom', 'Wouri', 'Douala V', 4.084600, 9.776400, 0.0180, TRUE),
  ('douala', 'Kotto', 'kotto', 'Wouri', 'Douala V', 4.093100, 9.748200, 0.0150, TRUE),
  ('douala', 'Bonaberi', 'bonaberi', 'Wouri', 'Douala IV', 4.076400, 9.658100, 0.0220, TRUE),
  ('douala', 'Bepanda', 'bepanda', 'Wouri', 'Douala V', 4.063100, 9.724800, 0.0150, FALSE),
  ('douala', 'Ndogbong', 'ndogbong', 'Wouri', 'Douala V', 4.059600, 9.746800, 0.0150, FALSE),
  ('douala', 'Ndokotti', 'ndokotti', 'Wouri', 'Douala III', 4.045800, 9.743200, 0.0150, FALSE),
  ('douala', 'Logbessou', 'logbessou', 'Wouri', 'Douala V', 4.089400, 9.791600, 0.0180, FALSE),
  -- Buea (Fako)
  ('buea', 'Molyko', 'molyko', 'Fako', 'Buea', 4.158300, 9.286900, 0.0160, TRUE),
  ('buea', 'GRA Buea', 'gra-buea', 'Fako', 'Buea', 4.154400, 9.236700, 0.0150, TRUE),
  ('buea', 'Bonduma', 'bonduma', 'Fako', 'Buea', 4.153600, 9.257100, 0.0120, FALSE),
  ('buea', 'Mile 16', 'mile-16', 'Fako', 'Buea', 4.142200, 9.298100, 0.0150, FALSE),
  -- Limbe (Fako)
  ('limbe', 'Down Beach', 'down-beach', 'Fako', 'Limbe I', 4.014900, 9.208900, 0.0140, TRUE),
  ('limbe', 'Mile 4', 'mile-4', 'Fako', 'Limbe II', 4.045100, 9.189200, 0.0160, FALSE),
  ('limbe', 'Mile 2', 'mile-2', 'Fako', 'Limbe I', 4.027300, 9.198600, 0.0130, FALSE),
  -- Kribi (Ocean)
  ('kribi', 'Mpangou', 'mpangou', 'Ocean', 'Kribi I', 2.943800, 9.910200, 0.0150, TRUE),
  ('kribi', 'Ngoye', 'ngoye', 'Ocean', 'Kribi II', 2.912500, 9.898400, 0.0160, TRUE),
  -- Bamenda (Mezam)
  ('bamenda', 'Up Station', 'up-station', 'Mezam', 'Bamenda I', 5.952200, 10.152600, 0.0160, TRUE),
  ('bamenda', 'Nkwen', 'nkwen', 'Mezam', 'Bamenda III', 5.974600, 10.179200, 0.0180, TRUE),
  ('bamenda', 'Commercial Avenue', 'commercial-avenue', 'Mezam', 'Bamenda II', 5.961200, 10.148600, 0.0120, FALSE),
  -- Bafoussam (Mifi)
  ('bafoussam', 'Tamdja', 'tamdja', 'Mifi', 'Bafoussam I', 5.475400, 10.422300, 0.0160, TRUE),
  ('bafoussam', 'Banengo', 'banengo', 'Mifi', 'Bafoussam II', 5.487200, 10.409800, 0.0160, FALSE),
  -- Northern & regional hubs
  ('garoua', 'Roumde Adjia', 'roumde-adjia', 'Benoue', 'Garoua I', 9.317900, 13.386500, 0.0180, TRUE),
  ('maroua', 'Domayo', 'domayo', 'Diamare', 'Maroua I', 10.596400, 14.324700, 0.0180, TRUE),
  ('ngaoundere', 'Baladji', 'baladji', 'Vina', 'Ngaoundere I', 7.326400, 13.588200, 0.0180, TRUE)
) AS n(city_slug, name, slug, division, municipality, lat, lng, half_deg, popular)
  ON c.slug = n.city_slug
ON CONFLICT (city_id, slug) DO UPDATE
SET
  division = COALESCE(public.property_locations.division, EXCLUDED.division),
  municipality = COALESCE(public.property_locations.municipality, EXCLUDED.municipality),
  latitude = COALESCE(public.property_locations.latitude, EXCLUDED.latitude),
  longitude = COALESCE(public.property_locations.longitude, EXCLUDED.longitude),
  bounds_north = COALESCE(public.property_locations.bounds_north, EXCLUDED.bounds_north),
  bounds_south = COALESCE(public.property_locations.bounds_south, EXCLUDED.bounds_south),
  bounds_east = COALESCE(public.property_locations.bounds_east, EXCLUDED.bounds_east),
  bounds_west = COALESCE(public.property_locations.bounds_west, EXCLUDED.bounds_west);

-- Reload PostgREST schema cache cleanly
NOTIFY pgrst, 'reload schema';
