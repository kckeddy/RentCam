-- Migration: 202611260002_locations_cameroon_seed.sql
-- Purpose: Multi-country location and currency foundation starting with Cameroon (CM) and XAF.

CREATE TABLE IF NOT EXISTS public.currencies (
  code CHAR(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  minor_units SMALLINT NOT NULL DEFAULT 0 CHECK (minor_units >= 0 AND minor_units <= 4),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.countries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  iso_code CHAR(2) NOT NULL UNIQUE CHECK (iso_code ~ '^[A-Z]{2}$'),
  iso3_code CHAR(3) NOT NULL UNIQUE CHECK (iso3_code ~ '^[A-Z]{3}$'),
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  phone_dial_code TEXT NOT NULL CHECK (phone_dial_code ~ '^\+[0-9]{1,4}$'),
  phone_regex TEXT NOT NULL,
  default_currency CHAR(3) NOT NULL REFERENCES public.currencies(code),
  default_language public.supported_language NOT NULL DEFAULT 'fr',
  is_launch_market BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  capital_city TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_id, code)
);

CREATE TABLE IF NOT EXISTS public.cities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id UUID NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
  region_id UUID NOT NULL REFERENCES public.regions(id) ON DELETE RESTRICT,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL,
  slug TEXT NOT NULL,
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  is_major_hub BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_regions_country ON public.regions(country_id);
CREATE INDEX IF NOT EXISTS idx_cities_country_region ON public.cities(country_id, region_id);
CREATE INDEX IF NOT EXISTS idx_cities_active ON public.cities(is_active) WHERE is_active = TRUE;

CREATE TRIGGER trg_currencies_updated_at BEFORE UPDATE ON public.currencies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_countries_updated_at BEFORE UPDATE ON public.countries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_regions_updated_at BEFORE UPDATE ON public.regions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_cities_updated_at BEFORE UPDATE ON public.cities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed currencies (XAF active for Cameroon; pan-African expansion currencies prepared)
INSERT INTO public.currencies (code, name, symbol, minor_units, is_active) VALUES
  ('XAF', 'Central African CFA franc', 'FCFA', 0, TRUE),
  ('XOF', 'West African CFA franc', 'FCFA', 0, FALSE),
  ('NGN', 'Nigerian Naira', 'NGN', 2, FALSE),
  ('KES', 'Kenyan Shilling', 'KES', 2, FALSE),
  ('GHS', 'Ghanaian Cedi', 'GHS', 2, FALSE),
  ('USD', 'US Dollar', 'USD', 2, FALSE),
  ('EUR', 'Euro', 'EUR', 2, FALSE)
ON CONFLICT (code) DO NOTHING;

-- Seed Cameroon as active launch country + future expansion countries (inactive)
INSERT INTO public.countries (iso_code, iso3_code, name_en, name_fr, phone_dial_code, phone_regex, default_currency, default_language, is_launch_market, is_active) VALUES
  ('CM', 'CMR', 'Cameroon', 'Cameroun', '+237', '^\+237[26][0-9]{8}$', 'XAF', 'fr', TRUE, TRUE),
  ('CI', 'CIV', 'Ivory Coast', 'Cote d''Ivoire', '+225', '^\+225[0-9]{10}$', 'XOF', 'fr', FALSE, FALSE),
  ('SN', 'SEN', 'Senegal', 'Senegal', '+221', '^\+2217[0-9]{8}$', 'XOF', 'fr', FALSE, FALSE),
  ('GA', 'GAB', 'Gabon', 'Gabon', '+241', '^\+241[0-9]{8}$', 'XAF', 'fr', FALSE, FALSE),
  ('NG', 'NGA', 'Nigeria', 'Nigeria', '+234', '^\+234[789][01][0-9]{8}$', 'NGN', 'en', FALSE, FALSE)
ON CONFLICT (iso_code) DO NOTHING;

-- Seed all 10 Regions of Cameroon
WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM')
INSERT INTO public.regions (country_id, code, name_en, name_fr, capital_city)
SELECT cm.id, r.code, r.name_en, r.name_fr, r.capital
FROM cm, (VALUES
  ('AD', 'Adamawa', 'Adamaoua', 'Ngaoundere'),
  ('CE', 'Centre', 'Centre', 'Yaounde'),
  ('EN', 'Far North', 'Extreme-Nord', 'Maroua'),
  ('ES', 'East', 'Est', 'Bertoua'),
  ('LT', 'Littoral', 'Littoral', 'Douala'),
  ('NO', 'North', 'Nord', 'Garoua'),
  ('NW', 'North-West', 'Nord-Ouest', 'Bamenda'),
  ('OU', 'West', 'Ouest', 'Bafoussam'),
  ('SU', 'South', 'Sud', 'Ebolowa'),
  ('SW', 'South-West', 'Sud-Ouest', 'Buea')
) AS r(code, name_en, name_fr, capital)
ON CONFLICT (country_id, code) DO NOTHING;

-- Seed key Cameroon cities mapped to their regions
WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM'),
reg AS (SELECT id, code FROM public.regions WHERE country_id = (SELECT id FROM cm))
INSERT INTO public.cities (country_id, region_id, name_en, name_fr, slug, latitude, longitude, is_major_hub)
SELECT cm.id, reg.id, c.name_en, c.name_fr, c.slug, c.lat, c.lng, c.hub
FROM cm
CROSS JOIN (VALUES
  ('LT', 'Douala', 'Douala', 'douala', 4.051056, 9.767869, TRUE),
  ('CE', 'Yaounde', 'Yaounde', 'yaounde', 3.848033, 11.502075, TRUE),
  ('OU', 'Bafoussam', 'Bafoussam', 'bafoussam', 5.477750, 10.417590, TRUE),
  ('NW', 'Bamenda', 'Bamenda', 'bamenda', 5.963051, 10.159121, TRUE),
  ('SW', 'Buea', 'Buea', 'buea', 4.155966, 9.263224, TRUE),
  ('SW', 'Limbe', 'Limbe', 'limbe', 4.023560, 9.206070, TRUE),
  ('SU', 'Kribi', 'Kribi', 'kribi', 2.937250, 9.907650, TRUE),
  ('SU', 'Ebolowa', 'Ebolowa', 'ebolowa', 2.900000, 11.150000, FALSE),
  ('NO', 'Garoua', 'Garoua', 'garoua', 9.301430, 13.397710, TRUE),
  ('EN', 'Maroua', 'Maroua', 'maroua', 10.590950, 14.315930, TRUE),
  ('AD', 'Ngaoundere', 'Ngaoundere', 'ngaoundere', 7.316670, 13.583330, TRUE),
  ('ES', 'Bertoua', 'Bertoua', 'bertoua', 4.577280, 13.684590, FALSE),
  ('LT', 'Edea', 'Edea', 'edea', 3.800000, 10.133330, FALSE),
  ('OU', 'Dschang', 'Dschang', 'dschang', 5.443970, 10.053320, FALSE)
) AS c(reg_code, name_en, name_fr, slug, lat, lng, hub)
JOIN reg ON reg.code = c.reg_code
ON CONFLICT (country_id, slug) DO NOTHING;
