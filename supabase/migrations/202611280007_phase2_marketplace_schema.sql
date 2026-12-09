-- Migration: 202611280007_phase2_marketplace_schema.sql
-- Purpose: Extend Phase 1 tables (properties, property_categories, enquiries) and create
-- Phase 2 marketplace tables (property_subcategories, property_images, amenities,
-- property_amenities, property_locations, saved_properties, recently_viewed_properties,
-- property_reports) with PostgreSQL search indexing and integer minor-unit money.

-- ============================================================================
-- 1. EXTEND PROPERTY CATEGORIES & ADD SUBCATEGORIES
-- ============================================================================

ALTER TABLE public.property_categories
  ADD COLUMN IF NOT EXISTS description_en TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_fr TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS icon_name TEXT NOT NULL DEFAULT 'home';

UPDATE public.property_categories
SET is_active = TRUE,
    description_en = CASE slug
      WHEN 'residential-rent' THEN 'Long-term houses, apartments, studios, villas, and duplexes.'
      WHEN 'guesthouse-short-stay' THEN 'Inspected guesthouses, furnished suites, and short-term stays.'
      WHEN 'residential-buy' THEN 'Residential homes, apartments, villas, and investment buildings.'
      WHEN 'land-buy' THEN 'Residential, commercial, agricultural, and development plots.'
      WHEN 'commercial-rent' THEN 'Shops, offices, warehouses, and business premises for rent.'
      WHEN 'commercial-buy' THEN 'Commercial buildings, offices, and retail assets for purchase.'
      ELSE description_en
    END,
    description_fr = CASE slug
      WHEN 'residential-rent' THEN 'Maisons, appartements, studios, villas et duplex longue duree.'
      WHEN 'guesthouse-short-stay' THEN 'Maisons d''hotes, residences meublees et courts sejours.'
      WHEN 'residential-buy' THEN 'Maisons, appartements, villas et immeubles residentiels.'
      WHEN 'land-buy' THEN 'Terrains residentiels, commerciaux, agricoles et a batir.'
      WHEN 'commercial-rent' THEN 'Boutiques, bureaux, entrepots et locaux professionnels.'
      WHEN 'commercial-buy' THEN 'Immeubles commerciaux, bureaux et locaux a acheter.'
      ELSE description_fr
    END,
    icon_name = CASE slug
      WHEN 'residential-rent' THEN 'home'
      WHEN 'guesthouse-short-stay' THEN 'hotel'
      WHEN 'residential-buy' THEN 'key'
      WHEN 'land-buy' THEN 'map'
      WHEN 'commercial-rent' THEN 'building'
      WHEN 'commercial-buy' THEN 'briefcase'
      ELSE 'home'
    END;

CREATE TABLE IF NOT EXISTS public.property_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_slug TEXT NOT NULL REFERENCES public.property_categories(slug) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_slug, slug)
);

INSERT INTO public.property_subcategories (category_slug, slug, name_en, name_fr, sort_order) VALUES
  -- Residential Rentals (9)
  ('residential-rent', 'house', 'Houses', 'Maisons', 1),
  ('residential-rent', 'apartment', 'Apartments', 'Appartements', 2),
  ('residential-rent', 'studio', 'Studios', 'Studios', 3),
  ('residential-rent', 'bedsitter', 'Bedsitters', 'Chambres modernes', 4),
  ('residential-rent', 'villa', 'Villas', 'Villas', 5),
  ('residential-rent', 'duplex', 'Duplexes', 'Duplex', 6),
  ('residential-rent', 'shared_accommodation', 'Shared accommodation', 'Colocation', 7),
  ('residential-rent', 'furnished_apartment', 'Furnished apartments', 'Appartements meubles', 8),
  ('residential-rent', 'unfurnished_apartment', 'Unfurnished apartments', 'Appartements non meubles', 9),
  -- Guesthouses & Short Stays (6)
  ('guesthouse-short-stay', 'guesthouse', 'Guesthouses', 'Maisons d''hotes', 1),
  ('guesthouse-short-stay', 'hotel_room', 'Hotel rooms', 'Chambres d''hotel', 2),
  ('guesthouse-short-stay', 'furnished_apartment', 'Furnished apartments', 'Appartements meubles', 3),
  ('guesthouse-short-stay', 'holiday_home', 'Holiday homes', 'Maisons de vacances', 4),
  ('guesthouse-short-stay', 'serviced_apartment', 'Serviced apartments', 'Residences hotelières', 5),
  ('guesthouse-short-stay', 'short_term_villa', 'Short-term villas', 'Villas court sejour', 6),
  -- Properties for Sale (6)
  ('residential-buy', 'house', 'Houses', 'Maisons', 1),
  ('residential-buy', 'apartment', 'Apartments', 'Appartements', 2),
  ('residential-buy', 'villa', 'Villas', 'Villas', 3),
  ('residential-buy', 'duplex', 'Duplexes', 'Duplex', 4),
  ('residential-buy', 'residential_building', 'Residential buildings', 'Immeubles residentiels', 5),
  ('residential-buy', 'investment_property', 'Investment properties', 'Biens d''investissement', 6),
  -- Land for Sale (4)
  ('land-buy', 'residential_plot', 'Residential plots', 'Terrains residentiels', 1),
  ('land-buy', 'commercial_plot', 'Commercial plots', 'Terrains commerciaux', 2),
  ('land-buy', 'agricultural_land', 'Agricultural land', 'Terrains agricoles', 3),
  ('land-buy', 'development_land', 'Development land', 'Terrains a lotir', 4),
  -- Commercial Rent (5)
  ('commercial-rent', 'shop', 'Shops', 'Boutiques', 1),
  ('commercial-rent', 'office', 'Offices', 'Bureaux', 2),
  ('commercial-rent', 'warehouse', 'Warehouses', 'Entrepots', 3),
  ('commercial-rent', 'commercial_building', 'Commercial buildings', 'Immeubles commerciaux', 4),
  ('commercial-rent', 'business_premises', 'Business premises', 'Locaux d''activite', 5),
  -- Commercial Buy (5)
  ('commercial-buy', 'shop', 'Shops', 'Boutiques', 1),
  ('commercial-buy', 'office', 'Offices', 'Bureaux', 2),
  ('commercial-buy', 'warehouse', 'Warehouses', 'Entrepots', 3),
  ('commercial-buy', 'commercial_building', 'Commercial buildings', 'Immeubles commerciaux', 4),
  ('commercial-buy', 'business_premises', 'Business premises', 'Locaux d''activite', 5)
ON CONFLICT (category_slug, slug) DO NOTHING;

-- ============================================================================
-- 2. EXTEND PROPERTIES TABLE WITH PHASE 2 MARKETPLACE COLUMNS & SEARCH INDEXES
-- ============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS property_type TEXT NOT NULL DEFAULT 'house',
  ADD COLUMN IF NOT EXISTS listing_type TEXT NOT NULL DEFAULT 'rent'
    CHECK (listing_type IN ('rent', 'short_stay', 'buy')),
  ADD COLUMN IF NOT EXISTS rental_period TEXT
    CHECK (rental_period IS NULL OR rental_period IN ('daily', 'weekly', 'monthly', 'yearly')),
  ADD COLUMN IF NOT EXISTS neighbourhood TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS bedrooms SMALLINT CHECK (bedrooms IS NULL OR bedrooms >= 0),
  ADD COLUMN IF NOT EXISTS bathrooms SMALLINT CHECK (bathrooms IS NULL OR bathrooms >= 0),
  ADD COLUMN IF NOT EXISTS toilets SMALLINT CHECK (toilets IS NULL OR toilets >= 0),
  ADD COLUMN IF NOT EXISTS land_size_sqm NUMERIC(12, 2) CHECK (land_size_sqm IS NULL OR land_size_sqm >= 0),
  ADD COLUMN IF NOT EXISTS building_size_sqm NUMERIC(12, 2) CHECK (building_size_sqm IS NULL OR building_size_sqm >= 0),
  ADD COLUMN IF NOT EXISTS furnished_status TEXT NOT NULL DEFAULT 'unfurnished'
    CHECK (furnished_status IN ('furnished', 'semi_furnished', 'unfurnished', 'not_applicable')),
  ADD COLUMN IF NOT EXISTS availability_status TEXT NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'unavailable', 'rented', 'sold', 'suspended')),
  ADD COLUMN IF NOT EXISTS featured_status BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS guesthouse_max_guests SMALLINT CHECK (guesthouse_max_guests IS NULL OR guesthouse_max_guests > 0),
  ADD COLUMN IF NOT EXISTS guesthouse_rooms_count SMALLINT CHECK (guesthouse_rooms_count IS NULL OR guesthouse_rooms_count > 0),
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

-- Generated full-text search vector across title, description, neighbourhood, and property_type
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS search_vector TSVECTOR
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', COALESCE(title, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(neighbourhood, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(property_type, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(description, '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_properties_public_discovery
  ON public.properties (moderation_status, availability_status, category_id, city_id, price_minor_units)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_featured
  ON public.properties (featured_status, published_at DESC)
  WHERE deleted_at IS NULL AND moderation_status = 'approved' AND availability_status = 'available';

CREATE INDEX IF NOT EXISTS idx_properties_owner
  ON public.properties (owner_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_properties_agency
  ON public.properties (agency_id, created_at DESC)
  WHERE deleted_at IS NULL AND agency_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_properties_search_vector
  ON public.properties USING GIN (search_vector);

CREATE TRIGGER trg_properties_updated_at BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. PROPERTY IMAGES, AMENITIES, LOCATIONS, SAVED, RECENTLY VIEWED & REPORTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.property_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  public_url TEXT,
  caption TEXT,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_property_images_property
  ON public.property_images (property_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS public.amenities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  category_scope TEXT NOT NULL DEFAULT 'all'
    CHECK (category_scope IN ('all', 'residential', 'guesthouse', 'land', 'commercial')),
  icon_name TEXT NOT NULL DEFAULT 'check',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.amenities (slug, name_en, name_fr, category_scope, icon_name) VALUES
  ('backup_generator', 'Backup Generator', 'Groupe electrogene', 'all', 'zap'),
  ('borehole_water', 'Borehole / Water Tank', 'Forage / Reserve d''eau', 'all', 'droplets'),
  ('air_conditioning', 'Air Conditioning', 'Climatisation', 'residential', 'wind'),
  ('wifi', 'High-Speed Wi-Fi', 'Wi-Fi haut debit', 'guesthouse', 'wifi'),
  ('security_guard', '24/7 Security Guard', 'Gardiennage 24/7', 'all', 'shield'),
  ('parking', 'Private Parking', 'Parking prive', 'all', 'car'),
  ('swimming_pool', 'Swimming Pool', 'Piscine', 'residential', 'waves'),
  ('balcony', 'Balcony / Terrace', 'Balcon / Terrasse', 'residential', 'sun'),
  ('equipped_kitchen', 'Equipped Kitchen', 'Cuisine equipee', 'residential', 'utensils'),
  ('paved_access', 'Paved Road Access', 'Acces bitume', 'all', 'route'),
  ('land_title', 'Registered Land Title (Titre Foncier)', 'Titre Foncier', 'land', 'file-check'),
  ('fiber_ready', 'Fiber Optic Ready', 'Fibre optique disponible', 'commercial', 'network')
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.property_amenities (
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  amenity_id UUID NOT NULL REFERENCES public.amenities(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (property_id, amenity_id)
);

CREATE TABLE IF NOT EXISTS public.property_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES public.regions(id) ON DELETE RESTRICT,
  city_id UUID NOT NULL REFERENCES public.cities(id) ON DELETE RESTRICT,
  neighbourhood_name TEXT NOT NULL,
  slug TEXT NOT NULL,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (city_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_property_locations_city
  ON public.property_locations (city_id, is_popular) WHERE is_active = TRUE;

-- Seed authentic Cameroon neighbourhoods mapped to seeded cities
WITH c AS (SELECT id, country_id, region_id, slug FROM public.cities)
INSERT INTO public.property_locations (country_id, region_id, city_id, neighbourhood_name, slug, is_popular)
SELECT c.country_id, c.region_id, c.id, n.name, n.slug, n.popular
FROM c
JOIN (VALUES
  ('yaounde', 'Bastos', 'bastos', TRUE),
  ('yaounde', 'Golf', 'golf', TRUE),
  ('yaounde', 'Odza', 'odza', TRUE),
  ('yaounde', 'Omnisports', 'omnisports', TRUE),
  ('yaounde', 'Nlongkak', 'nlongkak', FALSE),
  ('douala', 'Bonapriso', 'bonapriso', TRUE),
  ('douala', 'Bonanjo', 'bonanjo', TRUE),
  ('douala', 'Akwa', 'akwa', TRUE),
  ('douala', 'Makepe', 'makepe', TRUE),
  ('douala', 'Logpom', 'logpom', FALSE),
  ('buea', 'Molyko', 'molyko', TRUE),
  ('buea', 'GRA Buea', 'gra-buea', TRUE),
  ('limbe', 'Down Beach', 'down-beach', TRUE),
  ('limbe', 'Mile 4', 'mile-4', FALSE),
  ('kribi', 'Mpangou', 'mpangou', TRUE),
  ('kribi', 'Ngoye', 'ngoye', TRUE),
  ('bamenda', 'Up Station', 'up-station', TRUE),
  ('bafoussam', 'Tamdja', 'tamdja', TRUE)
) AS n(city_slug, name, slug, popular)
  ON c.slug = n.city_slug
ON CONFLICT (city_id, slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.saved_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_properties_user
  ON public.saved_properties (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.recently_viewed_properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, property_id)
);

CREATE INDEX IF NOT EXISTS idx_recently_viewed_user
  ON public.recently_viewed_properties (user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS public.property_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('inaccurate_info', 'suspected_fraud', 'already_taken', 'inappropriate_content', 'other')),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Extend enquiries table from Phase 1 for Phase 2 Property Details contact/viewing/enquiry actions
ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS enquiry_type TEXT NOT NULL DEFAULT 'general'
    CHECK (enquiry_type IN ('general', 'rental', 'purchase', 'viewing', 'guesthouse_request')),
  ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '';

-- Storage bucket for property listing photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('property-images', 'property-images', TRUE, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER trg_property_subcategories_updated_at BEFORE UPDATE ON public.property_subcategories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_property_images_updated_at BEFORE UPDATE ON public.property_images
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_property_locations_updated_at BEFORE UPDATE ON public.property_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_property_reports_updated_at BEFORE UPDATE ON public.property_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
