import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  SUPPORTED_COUNTRIES,
} from '../shared/constants/cameroon';
import { HOME_MARKETPLACE_CARDS } from '../shared/constants/marketplace';
import {
  calculateHaversineDistanceKm,
  CAMEROON_CITY_CENTROIDS,
  CAMEROON_COUNTRY_BOUNDS,
  CAMEROON_DEFAULT_CENTER,
  CAMEROON_NEIGHBOURHOOD_CENTROIDS,
  clusterPropertiesForMap,
  computeBoundingBoxFromCenter,
  detectDuplicateCoordinatePairs,
  detectSuspiciousCoordinates,
  getNeighbourhoodBounds,
  getQuarterSearchArea,
  isValidCoordinatePair,
  isVerifiedListingOrAdvertiser,
  isWithinBoundingBox,
  normalizeGeoText,
  parseLocationQuery,
  resolveEffectiveLocationPrecision,
  sanitizePublicPropertyLocation,
} from '../shared/geo/geospatial';
import type { AppRole } from '../shared/types/domain';
import type {
  GeocodeSuggestion,
  MapBoundingBox,
  NearbyPlaceCategory,
  NearbyPlaceItem,
  PropertyListing,
} from '../shared/types/marketplace';
import {
  adminLocationCorrectionSchema,
  createCountrySchema,
  createRegionSchema,
  isPubliclyVisibleProperty,
  propertySearchQuerySchema,
} from '../shared/validation/marketplace';
import {
  executePropertyQueryWithExtendedFallback,
  getPropertySelectQuery,
  mapSupabasePropertyRow,
  PROPERTY_SELECT_QUERY,
  resolvePropertySignedMedia,
} from './marketplaceRoutes';
import {
  FRIENDLY_SCHEMA_PENDING_MESSAGE,
  isMissingSchemaColumnError,
  isMissingSchemaTableError,
  isSchemaFeatureAvailable,
  markSchemaFeatureMissing,
  stripExtendedLocationColumns,
} from './schemaUtils';

interface AuthRequest extends Request {
  authUserId?: string;
  authRoles?: AppRole[];
  schemaPending?: boolean;
}

interface Phase6Deps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: AuthRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: AuthRequest, res: Response, next: NextFunction) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nearbyPlacesQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusMeters: z.coerce.number().int().min(300).max(5000).default(2000),
  categories: z.string().trim().max(300).default('schools,hospitals,markets,transport'),
});

const ALLOWED_NEARBY_CATEGORIES: ReadonlySet<NearbyPlaceCategory> = new Set([
  'schools',
  'hospitals',
  'markets',
  'shopping',
  'transport',
  'restaurants',
  'roads',
  'universities',
]);

interface CachedNearbyEntry {
  expiresAt: number;
  items: NearbyPlaceItem[];
}

const nearbyPlacesCache = new Map<string, CachedNearbyEntry>();
const NEARBY_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedGeocodeEntry {
  expiresAt: number;
  payload: Record<string, unknown>;
}

const geocodeCache = new Map<string, CachedGeocodeEntry>();
const GEOCODE_CACHE_TTL_MS = 15 * 60 * 1000;

const ipRateWindow = new Map<string, { count: number; resetAt: number }>();
const GEOCODE_RATE_LIMIT_MAX = 20;
const GEOCODE_RATE_WINDOW_MS = 60 * 1000;

function checkGeocodeRateLimit(req: Request): boolean {
  const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
  const now = Date.now();
  const entry = ipRateWindow.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipRateWindow.set(ip, { count: 1, resetAt: now + GEOCODE_RATE_WINDOW_MS });
    if (ipRateWindow.size > 500) {
      for (const [k, v] of ipRateWindow.entries()) {
        if (v.resetAt <= now) ipRateWindow.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= GEOCODE_RATE_LIMIT_MAX) return false;
  entry.count += 1;
  return true;
}

const geocodeQuerySchema = z.object({
  country: z.string().trim().max(80).default('Cameroon'),
  countryCode: z.string().trim().max(4).default('CM'),
  region: z.string().trim().max(80).optional(),
  division: z.string().trim().max(100).optional(),
  subdivision: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  citySlug: z.string().trim().max(80).optional(),
  neighbourhood: z.string().trim().max(120).optional(),
  street: z.string().trim().max(160).optional(),
  address: z.string().trim().max(240).optional(),
});

const reverseGeocodeQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

function parseNominatimBbox(bbox?: string[] | null): MapBoundingBox | null {
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  const south = Number(bbox[0]);
  const north = Number(bbox[1]);
  const west = Number(bbox[2]);
  const east = Number(bbox[3]);
  if (
    Number.isFinite(south) &&
    Number.isFinite(north) &&
    Number.isFinite(west) &&
    Number.isFinite(east)
  ) {
    return { north, south, east, west };
  }
  return null;
}

function resolveCitySlugByName(name: string | null | undefined): string | null {
  const norm = normalizeGeoText(name);
  if (!norm) return null;
  for (const [slug, info] of Object.entries(CAMEROON_CITY_CENTROIDS)) {
    if (slug === norm || normalizeGeoText(info.nameEn) === norm || normalizeGeoText(info.nameFr) === norm) {
      return slug;
    }
  }
  return null;
}

function buildOverpassTagFilters(categories: NearbyPlaceCategory[]): string[] {
  const filters: string[] = [];
  for (const cat of categories) {
    switch (cat) {
      case 'schools':
        filters.push('node["amenity"="school"]');
        filters.push('way["amenity"="school"]');
        break;
      case 'universities':
        filters.push('node["amenity"~"^(university|college)$"]');
        filters.push('way["amenity"~"^(university|college)$"]');
        break;
      case 'hospitals':
        filters.push('node["amenity"~"^(hospital|clinic|pharmacy)$"]');
        filters.push('way["amenity"~"^(hospital|clinic)$"]');
        break;
      case 'markets':
        filters.push('node["amenity"="marketplace"]');
        filters.push('way["amenity"="marketplace"]');
        break;
      case 'shopping':
        filters.push('node["shop"~"^(supermarket|mall|convenience)$"]');
        break;
      case 'transport':
        filters.push('node["highway"="bus_stop"]');
        filters.push('node["amenity"~"^(bus_station|taxi)$"]');
        filters.push('node["public_transport"="station"]');
        break;
      case 'restaurants':
        filters.push('node["amenity"~"^(restaurant|cafe)$"]');
        break;
      case 'roads':
        filters.push('way["highway"~"^(primary|trunk|secondary)$"]["name"]');
        break;
    }
  }
  return filters;
}

function classifyOverpassElement(tags: Record<string, string>): NearbyPlaceCategory | null {
  if (tags.amenity === 'school') return 'schools';
  if (tags.amenity === 'university' || tags.amenity === 'college') return 'universities';
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic' || tags.amenity === 'pharmacy') {
    return 'hospitals';
  }
  if (tags.amenity === 'marketplace') return 'markets';
  if (tags.shop === 'supermarket' || tags.shop === 'mall' || tags.shop === 'convenience') {
    return 'shopping';
  }
  if (tags.highway === 'bus_stop' || tags.amenity === 'bus_station' || tags.amenity === 'taxi' || tags.public_transport === 'station') {
    return 'transport';
  }
  if (tags.amenity === 'restaurant' || tags.amenity === 'cafe') return 'restaurants';
  if (tags.highway && tags.name) return 'roads';
  return null;
}

export function createPhase6GeoRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: Phase6Deps) {
  const router = Router();

  // ============================================================================
  // 1. PROVIDER-INDEPENDENT MAP CONFIGURATION
  // ============================================================================
  router.get('/geo/config', (_req, res) => {
    const providerRaw = (process.env.GEOCODER_PROVIDER || 'nominatim').toLowerCase();
    const hasMapbox = Boolean(process.env.MAPBOX_ACCESS_TOKEN);
    const hasLocationIq = Boolean(process.env.LOCATIONIQ_API_KEY);
    const activeGeocoder =
      providerRaw === 'mapbox' && hasMapbox
        ? 'mapbox'
        : providerRaw === 'locationiq' && hasLocationIq
          ? 'locationiq'
          : 'nominatim';

    res.json({
      provider: 'openstreetmap',
      tileUrlTemplate:
        process.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: process.env.VITE_MAP_ATTRIBUTION || '© OpenStreetMap contributors',
      defaultCenter: CAMEROON_DEFAULT_CENTER,
      geocodingEnabled: true,
      geocoderMode: activeGeocoder,
      nearbyPlacesEnabled: true,
    });
  });

  // ============================================================================
  // 2. LOCATION SEARCH & AUTOCOMPLETE (DB + EXPANDED CENTROIDS + BOUNDING BOXES)
  // ============================================================================
  router.get('/geo/autocomplete', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const countryCode =
      typeof req.query.countryCode === 'string' ? req.query.countryCode.trim().toUpperCase().slice(0, 3) : 'CM';
    const parsedQuery = parseLocationQuery(q);
    const qNorm = parsedQuery.normalized;

    const suggestions: GeocodeSuggestion[] = [];
    const seenIds = new Set<string>();

    const addSuggestion = (item: GeocodeSuggestion) => {
      if (seenIds.has(item.id)) return;
      seenIds.add(item.id);
      suggestions.push(item);
    };

    const serviceClient = createServiceClient();
    if (serviceClient) {
      try {
        const searchTerm = (parsedQuery.neighbourhood ?? q.split(',')[0] ?? q).replace(/[%_]/g, '').trim();
        const fetchAutocompleteLocs = async () => {
          const runQuery = (useExtended: boolean) => {
            const selectCols = useExtended
              ? 'neighbourhood_name, slug, division, municipality, latitude, longitude, bounds_north, bounds_south, bounds_east, bounds_west, cities(slug, name_en, regions(code))'
              : 'neighbourhood_name, slug, latitude, longitude, cities(slug, name_en, regions(code))';
            return searchTerm.length >= 1
              ? serviceClient
                  .from('property_locations')
                  .select(selectCols)
                  .eq('is_active', true)
                  .ilike('neighbourhood_name', `%${searchTerm}%`)
                  .limit(20)
              : serviceClient
                  .from('property_locations')
                  .select(selectCols)
                  .eq('is_active', true)
                  .eq('is_popular', true)
                  .limit(14);
          };
          const tryExtended = isSchemaFeatureAvailable('property_locations_0023');
          const first = await runQuery(tryExtended);
          if (tryExtended && first.error && isMissingSchemaColumnError(first.error)) {
            markSchemaFeatureMissing('property_locations_0023');
            return await runQuery(false);
          }
          return first;
        };

        const [{ data: dbCities }, { data: dbLocs }] = await Promise.all([
          serviceClient
            .from('cities')
            .select('slug, name_en, name_fr, regions(code, name_en)')
            .eq('is_active', true)
            .limit(40),
          fetchAutocompleteLocs(),
        ]);

        const locRows = (dbLocs ?? []) as unknown as Array<Record<string, unknown>>;
        for (const loc of locRows) {
          const cityRel = loc.cities as { slug?: string; name_en?: string; regions?: { code?: string } | null } | null;
          const citySlug = cityRel?.slug;
          if (parsedQuery.citySlug && citySlug && citySlug !== parsedQuery.citySlug) {
            continue;
          }
          const centroid = citySlug ? CAMEROON_CITY_CENTROIDS[citySlug] : undefined;
          const lat =
            loc.latitude !== null && loc.latitude !== undefined
              ? Number(loc.latitude)
              : centroid?.lat ?? null;
          const lng =
            loc.longitude !== null && loc.longitude !== undefined
              ? Number(loc.longitude)
              : centroid?.lng ?? null;
          const locName = String(loc.neighbourhood_name ?? '');
          if (!locName || lat === null || lng === null) continue;

          const bounds: MapBoundingBox =
            loc.bounds_north != null &&
            loc.bounds_south != null &&
            loc.bounds_east != null &&
            loc.bounds_west != null
              ? {
                  north: Number(loc.bounds_north),
                  south: Number(loc.bounds_south),
                  east: Number(loc.bounds_east),
                  west: Number(loc.bounds_west),
                }
              : computeBoundingBoxFromCenter(lat, lng, 1.8);

          addSuggestion({
            id: `loc-${citySlug ?? 'cm'}-${loc.slug}`,
            label: `${locName}, ${cityRel?.name_en ?? 'Cameroon'}`,
            subtitle: [loc.municipality, 'Quarter · Cameroon'].filter(Boolean).join(' · '),
            kind: 'neighbourhood',
            countryCode: 'CM',
            countryName: 'Cameroon',
            regionCode: cityRel?.regions?.code ?? centroid?.regionCode ?? null,
            citySlug: citySlug ?? null,
            cityName: cityRel?.name_en ?? null,
            division: loc.division ? String(loc.division) : null,
            subdivision: loc.municipality ? String(loc.municipality) : null,
            neighbourhood: locName,
            latitude: lat,
            longitude: lng,
            bounds,
            source: 'database',
          });
        }

        for (const city of dbCities ?? []) {
          const slug = String(city.slug);
          const nameEn = String(city.name_en);
          const nameFr = String(city.name_fr);
          if (
            qNorm &&
            !normalizeGeoText(nameEn).includes(qNorm) &&
            !normalizeGeoText(nameFr).includes(qNorm) &&
            !slug.includes(qNorm) &&
            parsedQuery.citySlug !== slug
          ) {
            continue;
          }
          const regRel = city.regions as { code?: string; name_en?: string } | null;
          const centroid = CAMEROON_CITY_CENTROIDS[slug];
          if (!centroid) continue;
          addSuggestion({
            id: `city-${slug}`,
            label: `${nameEn}`,
            subtitle: `${regRel?.name_en ?? centroid.regionCode} Region · City`,
            kind: 'city',
            countryCode: 'CM',
            countryName: 'Cameroon',
            regionCode: regRel?.code ?? centroid.regionCode,
            citySlug: slug,
            cityName: nameEn,
            neighbourhood: null,
            latitude: centroid.lat,
            longitude: centroid.lng,
            bounds: computeBoundingBoxFromCenter(centroid.lat, centroid.lng, 11),
            source: 'database',
          });
        }
      } catch {
        // Fallback to built-in reference centroids seamlessly
      }
    }

    // Prioritize exact/compound parsed quarter hit first (e.g. "Bastos, Yaoundé", "Bonamoussadi, Douala")
    if (parsedQuery.matchedKind === 'neighbourhood' && parsedQuery.neighbourhood && parsedQuery.citySlug) {
      const refArea = getQuarterSearchArea(parsedQuery.neighbourhood, parsedQuery.citySlug);
      if (refArea) {
        addSuggestion({
          id: `loc-${refArea.ref.citySlug}-${refArea.ref.slug}`,
          label: `${refArea.ref.name}, ${refArea.ref.cityNameEn}`,
          subtitle: [refArea.ref.subdivision, 'Quarter · Cameroon'].filter(Boolean).join(' · '),
          kind: 'neighbourhood',
          countryCode: 'CM',
          countryName: 'Cameroon',
          regionCode: refArea.ref.regionCode,
          citySlug: refArea.ref.citySlug,
          cityName: refArea.ref.cityNameEn,
          division: refArea.ref.division ?? null,
          subdivision: refArea.ref.subdivision ?? null,
          neighbourhood: refArea.ref.name,
          latitude: refArea.lat,
          longitude: refArea.lng,
          bounds: refArea.bounds,
          source: 'reference',
        });
      }
    }

    // Built-in Cameroon neighbourhoods (accent-insensitive & compound-aware)
    for (const hood of CAMEROON_NEIGHBOURHOOD_CENTROIDS) {
      const hoodNorm = normalizeGeoText(hood.name);
      const cityNorm = normalizeGeoText(hood.cityNameEn);
      const combinedNorm = `${hoodNorm} ${cityNorm}`;
      const matchesCity = parsedQuery.citySlug ? hood.citySlug === parsedQuery.citySlug : true;
      if (
        qNorm &&
        !(
          hoodNorm.includes(qNorm) ||
          cityNorm.includes(qNorm) ||
          combinedNorm.includes(qNorm) ||
          (parsedQuery.neighbourhood && hoodNorm === normalizeGeoText(parsedQuery.neighbourhood) && matchesCity) ||
          (matchesCity && parsedQuery.tokens.length > 0 && parsedQuery.tokens.every((t) => combinedNorm.includes(t)))
        )
      ) {
        continue;
      }
      addSuggestion({
        id: `loc-${hood.citySlug}-${hood.slug}`,
        label: `${hood.name}, ${hood.cityNameEn}`,
        subtitle: [hood.subdivision, 'Quarter · Cameroon'].filter(Boolean).join(' · '),
        kind: 'neighbourhood',
        countryCode: 'CM',
        countryName: 'Cameroon',
        regionCode: hood.regionCode,
        citySlug: hood.citySlug,
        cityName: hood.cityNameEn,
        division: hood.division ?? null,
        subdivision: hood.subdivision ?? null,
        neighbourhood: hood.name,
        latitude: hood.lat,
        longitude: hood.lng,
        bounds: getNeighbourhoodBounds(hood),
        source: 'reference',
      });
    }

    for (const city of CAMEROON_CITIES) {
      const cityNorm = normalizeGeoText(city.nameEn);
      if (
        qNorm &&
        !cityNorm.includes(qNorm) &&
        !normalizeGeoText(city.nameFr).includes(qNorm) &&
        parsedQuery.citySlug !== city.slug
      ) {
        continue;
      }
      const centroid = CAMEROON_CITY_CENTROIDS[city.slug];
      if (!centroid) continue;
      addSuggestion({
        id: `city-${city.slug}`,
        label: city.nameEn,
        subtitle: `${city.regionCode} Region · Cameroon`,
        kind: 'city',
        countryCode: 'CM',
        countryName: 'Cameroon',
        regionCode: city.regionCode,
        citySlug: city.slug,
        cityName: city.nameEn,
        neighbourhood: null,
        latitude: centroid.lat,
        longitude: centroid.lng,
        bounds: computeBoundingBoxFromCenter(centroid.lat, centroid.lng, 11),
        source: 'reference',
      });
    }

    for (const region of CAMEROON_REGIONS) {
      if (
        !qNorm ||
        normalizeGeoText(region.nameEn).includes(qNorm) ||
        normalizeGeoText(region.nameFr).includes(qNorm) ||
        normalizeGeoText(region.capitalCity).includes(qNorm)
      ) {
        const capSlug = normalizeGeoText(region.capitalCity).replace(/\s+/g, '-');
        const centroid = CAMEROON_CITY_CENTROIDS[capSlug] ?? CAMEROON_DEFAULT_CENTER;
        addSuggestion({
          id: `region-${region.code}`,
          label: `${region.nameEn} Region`,
          subtitle: `Capital: ${region.capitalCity}`,
          kind: 'region',
          countryCode: 'CM',
          countryName: 'Cameroon',
          regionCode: region.code,
          citySlug: null,
          neighbourhood: null,
          latitude: centroid.lat,
          longitude: centroid.lng,
          bounds: computeBoundingBoxFromCenter(centroid.lat, centroid.lng, 45),
          source: 'reference',
        });
      }
    }

    if (!qNorm || qNorm === 'cameroon' || qNorm === 'cameroun') {
      addSuggestion({
        id: 'country-CM',
        label: 'Cameroon',
        subtitle: 'Country · All regions',
        kind: 'country',
        countryCode: 'CM',
        countryName: 'Cameroon',
        regionCode: null,
        citySlug: null,
        neighbourhood: null,
        latitude: CAMEROON_DEFAULT_CENTER.lat,
        longitude: CAMEROON_DEFAULT_CENTER.lng,
        bounds: CAMEROON_COUNTRY_BOUNDS,
        source: 'reference',
      });
    }

    // Optional server-side external geocoder proxy (cached + rate-limited, only when local matches are sparse)
    if (
      q.length >= 3 &&
      suggestions.length < 5 &&
      process.env.DISABLE_EXTERNAL_GEOCODER !== '1' &&
      checkGeocodeRateLimit(req)
    ) {
      const cacheKey = `auto:${countryCode}:${qNorm}`;
      const cached = geocodeCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() && Array.isArray(cached.payload.items)) {
        for (const item of cached.payload.items as GeocodeSuggestion[]) {
          addSuggestion(item);
        }
      } else {
        const fetchedExt: GeocodeSuggestion[] = [];
        try {
          const provider = (process.env.GEOCODER_PROVIDER || 'nominatim').toLowerCase();
          if (provider === 'mapbox' && process.env.MAPBOX_ACCESS_TOKEN) {
            const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?country=${encodeURIComponent(countryCode)}&limit=4&access_token=${encodeURIComponent(process.env.MAPBOX_ACCESS_TOKEN)}`;
            const resp = await fetch(url, { signal: AbortSignal.timeout(3000) });
            if (resp.ok) {
              const payload = (await resp.json()) as {
                features?: Array<{ id?: string; place_name?: string; center?: [number, number] }>;
              };
              for (const f of payload.features ?? []) {
                if (Array.isArray(f.center) && f.center.length === 2) {
                  const lat = Number(f.center[1]);
                  const lng = Number(f.center[0]);
                  if (isValidCoordinatePair(lat, lng)) {
                    fetchedExt.push({
                      id: `ext-${f.id ?? f.place_name}`,
                      label: String(f.place_name ?? q),
                      subtitle: 'Geocoded address / landmark',
                      kind: 'geocoded',
                      countryCode,
                      regionCode: null,
                      citySlug: null,
                      neighbourhood: null,
                      latitude: lat,
                      longitude: lng,
                      bounds: computeBoundingBoxFromCenter(lat, lng, 1.5),
                      source: 'external_geocoder',
                    });
                  }
                }
              }
            }
          } else {
            const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&q=${encodeURIComponent(q)}&countrycodes=${encodeURIComponent(countryCode.toLowerCase())}&limit=4`;
            const resp = await fetch(nominatimUrl, {
              headers: {
                'User-Agent': process.env.NOMINATIM_USER_AGENT || 'RENTCAM-Marketplace/1.0',
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(3000),
            });
            if (resp.ok) {
              const rows = (await resp.json()) as Array<{
                place_id?: number;
                display_name?: string;
                lat?: string;
                lon?: string;
                boundingbox?: string[];
                address?: {
                  suburb?: string;
                  neighbourhood?: string;
                  city?: string;
                  town?: string;
                  road?: string;
                };
              }>;
              for (const row of rows) {
                const lat = Number(row.lat);
                const lng = Number(row.lon);
                if (isValidCoordinatePair(lat, lng)) {
                  const cityName = row.address?.city ?? row.address?.town ?? null;
                  fetchedExt.push({
                    id: `osm-${row.place_id ?? `${lat}-${lng}`}`,
                    label: String(row.display_name ?? q).split(',').slice(0, 3).join(', '),
                    subtitle: 'OpenStreetMap place / landmark',
                    kind: 'geocoded',
                    countryCode,
                    regionCode: null,
                    citySlug: resolveCitySlugByName(cityName),
                    cityName,
                    neighbourhood: row.address?.suburb ?? row.address?.neighbourhood ?? null,
                    streetName: row.address?.road ?? null,
                    latitude: lat,
                    longitude: lng,
                    bounds: parseNominatimBbox(row.boundingbox) ?? computeBoundingBoxFromCenter(lat, lng, 1.5),
                    source: 'external_geocoder',
                  });
                }
              }
            }
          }
          if (fetchedExt.length > 0) {
            geocodeCache.set(cacheKey, {
              expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS,
              payload: { items: fetchedExt },
            });
            for (const item of fetchedExt) addSuggestion(item);
          }
        } catch {
          // Honest fallback: return local DB + reference suggestions only
        }
      }
    }

    res.json({
      query: q,
      parsed: {
        citySlug: parsedQuery.citySlug ?? null,
        cityName: parsedQuery.cityName ?? null,
        neighbourhood: parsedQuery.neighbourhood ?? null,
        bounds: parsedQuery.bounds ?? null,
        matchedKind: parsedQuery.matchedKind ?? null,
      },
      suggestions: suggestions.slice(0, 14),
    });
  });

  // ============================================================================
  // 2B. PROGRESSIVE QUARTER DIRECTORY (COUNTRY -> CITY -> QUARTER)
  // ============================================================================
  router.get('/geo/quarters', async (req, res) => {
    const citySlugFilter =
      typeof req.query.citySlug === 'string' ? req.query.citySlug.trim().toLowerCase() : '';

    const byCity = new Map<
      string,
      {
        citySlug: string;
        cityName: string;
        regionCode: string;
        center: { lat: number; lng: number };
        bounds: MapBoundingBox;
        quarters: Array<{
          name: string;
          slug: string;
          division: string | null;
          subdivision: string | null;
          latitude: number;
          longitude: number;
          bounds: MapBoundingBox;
        }>;
      }
    >();

    for (const [slug, info] of Object.entries(CAMEROON_CITY_CENTROIDS)) {
      if (citySlugFilter && slug !== citySlugFilter) continue;
      byCity.set(slug, {
        citySlug: slug,
        cityName: info.nameEn,
        regionCode: info.regionCode,
        center: { lat: info.lat, lng: info.lng },
        bounds: computeBoundingBoxFromCenter(info.lat, info.lng, 11),
        quarters: [],
      });
    }

    const pushQuarter = (
      citySlug: string,
      qItem: {
        name: string;
        slug: string;
        division: string | null;
        subdivision: string | null;
        latitude: number;
        longitude: number;
        bounds: MapBoundingBox;
      },
    ) => {
      const city = byCity.get(citySlug);
      if (!city) return;
      if (city.quarters.some((existing) => normalizeGeoText(existing.name) === normalizeGeoText(qItem.name))) {
        return;
      }
      city.quarters.push(qItem);
    };

    const serviceClient = createServiceClient();
    if (serviceClient) {
      try {
        const runQuartersQuery = (useExtended: boolean) =>
          serviceClient
            .from('property_locations')
            .select(
              useExtended
                ? 'neighbourhood_name, slug, division, municipality, latitude, longitude, bounds_north, bounds_south, bounds_east, bounds_west, cities(slug)'
                : 'neighbourhood_name, slug, latitude, longitude, cities(slug)',
            )
            .eq('is_active', true)
            .order('neighbourhood_name');

        const tryExtendedLocs = isSchemaFeatureAvailable('property_locations_0023');
        let quartersRes = await runQuartersQuery(tryExtendedLocs);
        if (tryExtendedLocs && quartersRes.error && isMissingSchemaColumnError(quartersRes.error)) {
          markSchemaFeatureMissing('property_locations_0023');
          quartersRes = await runQuartersQuery(false);
        }

        const quarterRows = (quartersRes.data ?? []) as unknown as Array<Record<string, unknown>>;
        for (const loc of quarterRows) {
          const cityRel = loc.cities as { slug?: string } | null;
          const slug = cityRel?.slug;
          if (!slug || (citySlugFilter && slug !== citySlugFilter)) continue;
          const centroid = CAMEROON_CITY_CENTROIDS[slug];
          const lat = loc.latitude != null ? Number(loc.latitude) : centroid?.lat;
          const lng = loc.longitude != null ? Number(loc.longitude) : centroid?.lng;
          if (!isValidCoordinatePair(lat, lng)) continue;
          const bounds: MapBoundingBox =
            loc.bounds_north != null &&
            loc.bounds_south != null &&
            loc.bounds_east != null &&
            loc.bounds_west != null
              ? {
                  north: Number(loc.bounds_north),
                  south: Number(loc.bounds_south),
                  east: Number(loc.bounds_east),
                  west: Number(loc.bounds_west),
                }
              : computeBoundingBoxFromCenter(lat, lng, 1.8);
          pushQuarter(slug, {
            name: String(loc.neighbourhood_name),
            slug: String(loc.slug),
            division: loc.division ? String(loc.division) : null,
            subdivision: loc.municipality ? String(loc.municipality) : null,
            latitude: lat,
            longitude: lng,
            bounds,
          });
        }
      } catch {
        // Continue with reference quarters cleanly
      }
    }

    for (const hood of CAMEROON_NEIGHBOURHOOD_CENTROIDS) {
      if (citySlugFilter && hood.citySlug !== citySlugFilter) continue;
      pushQuarter(hood.citySlug, {
        name: hood.name,
        slug: hood.slug,
        division: hood.division ?? null,
        subdivision: hood.subdivision ?? null,
        latitude: hood.lat,
        longitude: hood.lng,
        bounds: getNeighbourhoodBounds(hood),
      });
    }

    res.json({
      country: { code: 'CM', name: 'Cameroon', bounds: CAMEROON_COUNTRY_BOUNDS },
      cities: Array.from(byCity.values()),
    });
  });

  // ============================================================================
  // 2C. SERVER-SIDE STRUCTURED FORWARD GEOCODING (WITH HONEST FALLBACK)
  // ============================================================================
  router.get('/geo/geocode', async (req, res) => {
    const parsed = geocodeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid geocode query.' });
      return;
    }

    const input = parsed.data;
    const parts = [
      input.street,
      input.address,
      input.neighbourhood,
      input.subdivision,
      input.division,
      input.city,
      input.region,
      input.country,
    ]
      .map((s) => (s ?? '').trim())
      .filter(Boolean);

    if (parts.length === 0) {
      res.status(400).json({ error: 'Provide at least a city, quarter, or address to geocode.' });
      return;
    }

    const fullQuery = parts.join(', ');
    const cacheKey = `fwd:${input.countryCode.toUpperCase()}:${normalizeGeoText(fullQuery)}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...cached.payload, cached: true });
      return;
    }

    // 1. Try external open-source/configured geocoder for exact street-level placement
    if (process.env.DISABLE_EXTERNAL_GEOCODER !== '1' && checkGeocodeRateLimit(req)) {
      try {
        const provider = (process.env.GEOCODER_PROVIDER || 'nominatim').toLowerCase();
        if (provider === 'mapbox' && process.env.MAPBOX_ACCESS_TOKEN) {
          const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(fullQuery)}.json?country=${encodeURIComponent(input.countryCode)}&limit=1&access_token=${encodeURIComponent(process.env.MAPBOX_ACCESS_TOKEN)}`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
          if (resp.ok) {
            const payload = (await resp.json()) as {
              features?: Array<{ place_name?: string; center?: [number, number] }>;
            };
            const first = payload.features?.[0];
            if (first?.center && first.center.length === 2) {
              const lat = Number(first.center[1]);
              const lng = Number(first.center[0]);
              if (isValidCoordinatePair(lat, lng)) {
                const body = {
                  found: true,
                  precision: input.street || input.address ? 'exact_address' : 'quarter',
                  source: 'mapbox',
                  latitude: Math.round(lat * 1_000_000) / 1_000_000,
                  longitude: Math.round(lng * 1_000_000) / 1_000_000,
                  displayName: String(first.place_name ?? fullQuery),
                  bounds: computeBoundingBoxFromCenter(lat, lng, 0.8),
                };
                geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
                res.json(body);
                return;
              }
            }
          }
        } else {
          const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&q=${encodeURIComponent(fullQuery)}&countrycodes=${encodeURIComponent(input.countryCode.toLowerCase())}&limit=1`;
          const resp = await fetch(nominatimUrl, {
            headers: {
              'User-Agent': process.env.NOMINATIM_USER_AGENT || 'RENTCAM-Marketplace/1.0',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(3500),
          });
          if (resp.ok) {
            const rows = (await resp.json()) as Array<{
              display_name?: string;
              lat?: string;
              lon?: string;
              boundingbox?: string[];
              address?: { road?: string; suburb?: string; neighbourhood?: string };
            }>;
            const first = rows[0];
            if (first) {
              const lat = Number(first.lat);
              const lng = Number(first.lon);
              if (isValidCoordinatePair(lat, lng)) {
                const precision = first.address?.road
                  ? 'exact_address'
                  : first.address?.suburb || first.address?.neighbourhood
                    ? 'quarter'
                    : 'city';
                const body = {
                  found: true,
                  precision,
                  source: 'nominatim',
                  latitude: Math.round(lat * 1_000_000) / 1_000_000,
                  longitude: Math.round(lng * 1_000_000) / 1_000_000,
                  displayName: String(first.display_name ?? fullQuery),
                  bounds: parseNominatimBbox(first.boundingbox) ?? computeBoundingBoxFromCenter(lat, lng, 1.2),
                };
                geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
                res.json(body);
                return;
              }
            }
          }
        }
      } catch {
        // Fall through cleanly to verified quarter/city reference fallback
      }
    }

    // 2. Honest built-in quarter centroid fallback (never claims exact street accuracy!)
    const resolvedCitySlug = input.citySlug || resolveCitySlugByName(input.city);
    if (input.neighbourhood) {
      const quarterArea = getQuarterSearchArea(input.neighbourhood, resolvedCitySlug);
      if (quarterArea) {
        const body = {
          found: true,
          precision: 'quarter',
          source: 'reference',
          latitude: quarterArea.lat,
          longitude: quarterArea.lng,
          displayName: `${quarterArea.ref.name}, ${quarterArea.ref.cityNameEn}, Cameroon`,
          bounds: quarterArea.bounds,
          message:
            'Matched quarter centre — drag the pin on the map to position the property accurately.',
        };
        geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
        res.json(body);
        return;
      }
    }

    // 3. Honest built-in city centroid fallback
    if (resolvedCitySlug && CAMEROON_CITY_CENTROIDS[resolvedCitySlug]) {
      const c = CAMEROON_CITY_CENTROIDS[resolvedCitySlug];
      const body = {
        found: true,
        precision: 'city',
        source: 'reference',
        latitude: c.lat,
        longitude: c.lng,
        displayName: `${c.nameEn}, Cameroon`,
        bounds: computeBoundingBoxFromCenter(c.lat, c.lng, 8),
        message:
          'Exact address could not be geocoded; centered on the city. Please position the marker manually.',
      };
      geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
      res.json(body);
      return;
    }

    res.json({
      found: false,
      precision: 'not_found',
      source: 'unavailable',
      latitude: null,
      longitude: null,
      displayName: null,
      bounds: null,
      message: 'Address could not be located automatically. Please position the marker manually on the map.',
    });
  });

  // ============================================================================
  // 2D. REVERSE GEOCODING (MAP PIN -> QUARTER / CITY / STREET HINT)
  // ============================================================================
  router.get('/geo/reverse', async (req, res) => {
    const parsed = reverseGeocodeQuerySchema.safeParse(req.query);
    if (!parsed.success || !isValidCoordinatePair(parsed.data.lat, parsed.data.lng)) {
      res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
      return;
    }

    const { lat, lng } = parsed.data;
    const cacheKey = `rev:${lat.toFixed(4)}:${lng.toFixed(4)}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...cached.payload, cached: true });
      return;
    }

    if (process.env.DISABLE_EXTERNAL_GEOCODER !== '1' && checkGeocodeRateLimit(req)) {
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&addressdetails=1`;
        const resp = await fetch(url, {
          headers: {
            'User-Agent': process.env.NOMINATIM_USER_AGENT || 'RENTCAM-Marketplace/1.0',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(3500),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            display_name?: string;
            address?: {
              road?: string;
              suburb?: string;
              neighbourhood?: string;
              quarter?: string;
              city?: string;
              town?: string;
              county?: string;
              state?: string;
              country_code?: string;
            };
          };
          const addr = data.address ?? {};
          const cityName = addr.city ?? addr.town ?? null;
          const body = {
            found: true,
            source: 'nominatim',
            displayName: data.display_name ?? null,
            countryCode: (addr.country_code ?? 'cm').toUpperCase(),
            cityName,
            citySlug: resolveCitySlugByName(cityName),
            division: addr.county ?? null,
            neighbourhood: addr.neighbourhood ?? addr.suburb ?? addr.quarter ?? null,
            streetName: addr.road ?? null,
          };
          geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
          res.json(body);
          return;
        }
      } catch {
        // Fallback to nearest known quarter reference
      }
    }

    // Nearest reference quarter within 6km (never invents street addresses!)
    let nearestHood: (typeof CAMEROON_NEIGHBOURHOOD_CENTROIDS)[number] | null = null;
    let bestDist = Infinity;
    for (const hood of CAMEROON_NEIGHBOURHOOD_CENTROIDS) {
      const dist = calculateHaversineDistanceKm(lat, lng, hood.lat, hood.lng);
      if (dist < bestDist) {
        bestDist = dist;
        nearestHood = hood;
      }
    }
    if (nearestHood && bestDist <= 6) {
      const body = {
        found: true,
        source: 'reference',
        displayName: `${nearestHood.name}, ${nearestHood.cityNameEn}, Cameroon`,
        countryCode: 'CM',
        cityName: nearestHood.cityNameEn,
        citySlug: nearestHood.citySlug,
        division: nearestHood.division ?? null,
        subdivision: nearestHood.subdivision ?? null,
        neighbourhood: nearestHood.name,
        streetName: null,
        distanceFromQuarterCenterKm: bestDist,
      };
      geocodeCache.set(cacheKey, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload: body });
      res.json(body);
      return;
    }

    res.json({
      found: false,
      source: 'unavailable',
      displayName: null,
      streetName: null,
      neighbourhood: null,
      citySlug: null,
    });
  });

  // ============================================================================
  // 3. OPTIONAL NEARBY PLACES PROXY (OVERPASS / OSM, NO FABRICATED POIs)
  // ============================================================================
  router.get('/geo/nearby-places', async (req, res) => {
    const parsed = nearbyPlacesQuerySchema.safeParse(req.query);
    if (!parsed.success || !isValidCoordinatePair(parsed.data.lat, parsed.data.lng)) {
      res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
      return;
    }

    const { lat, lng, radiusMeters } = parsed.data;
    const requestedCats = parsed.data.categories
      .split(',')
      .map((s) => s.trim().toLowerCase() as NearbyPlaceCategory)
      .filter((cat) => ALLOWED_NEARBY_CATEGORIES.has(cat));

    if (requestedCats.length === 0) {
      res.json({ items: [], source: 'empty', categories: [] });
      return;
    }

    const cacheKey = `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusMeters}:${requestedCats.sort().join(',')}`;
    const cached = nearbyPlacesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ items: cached.items, source: 'cache', categories: requestedCats });
      return;
    }

    if (process.env.DISABLE_EXTERNAL_GEOCODER === '1') {
      res.json({
        items: [],
        source: 'unconfigured',
        categories: requestedCats,
        message: 'Nearby amenities live lookup is disabled in offline mode.',
      });
      return;
    }

    const overpassUrl = process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter';
    const tagFilters = buildOverpassTagFilters(requestedCats);
    const aroundClauses = tagFilters.map((f) => `${f}(around:${radiusMeters},${lat},${lng});`).join('');
    const queryBody = `[out:json][timeout:6];(${aroundClauses});out center 35;`;

    try {
      const resp = await fetch(overpassUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': process.env.NOMINATIM_USER_AGENT || 'RENTCAM-Marketplace/1.0',
        },
        body: `data=${encodeURIComponent(queryBody)}`,
        signal: AbortSignal.timeout(4500),
      });

      if (!resp.ok) {
        res.json({
          items: [],
          source: 'unavailable',
          categories: requestedCats,
          message: 'Nearby places provider temporarily returned an error.',
        });
        return;
      }

      const data = (await resp.json()) as {
        elements?: Array<{
          id: number;
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };

      const items: NearbyPlaceItem[] = [];
      const seenNames = new Set<string>();

      for (const el of data.elements ?? []) {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        const tags = el.tags ?? {};
        const name = tags.name || tags['name:en'] || tags['name:fr'];
        if (!name || !isValidCoordinatePair(elLat, elLng)) continue;

        const category = classifyOverpassElement(tags);
        if (!category || !requestedCats.includes(category)) continue;

        const dedupeKey = `${category}:${name.toLowerCase()}`;
        if (seenNames.has(dedupeKey)) continue;
        seenNames.add(dedupeKey);

        items.push({
          id: `${el.type}-${el.id}`,
          name,
          category,
          latitude: Number(elLat),
          longitude: Number(elLng),
          distanceKm: calculateHaversineDistanceKm(lat, lng, Number(elLat), Number(elLng)),
        });
      }

      items.sort((a, b) => a.distanceKm - b.distanceKm);
      const trimmed = items.slice(0, 32);
      nearbyPlacesCache.set(cacheKey, { expiresAt: Date.now() + NEARBY_CACHE_TTL_MS, items: trimmed });

      res.json({
        items: trimmed,
        source: 'overpass',
        categories: requestedCats,
      });
    } catch {
      res.json({
        items: [],
        source: 'unavailable',
        categories: requestedCats,
        message: 'Nearby OpenStreetMap amenity lookup timed out; property map remains available.',
      });
    }
  });

  // ============================================================================
  // 4. DEDICATED INTERACTIVE PROPERTY MAP ENDPOINT (SANITIZED & CLUSTERED)
  // ============================================================================
  router.get('/marketplace/map', async (req, res) => {
    const rawAmenities =
      typeof req.query.amenities === 'string' && req.query.amenities.length > 0
        ? req.query.amenities.split(',').map((s) => s.trim())
        : undefined;

    const zoomParsed = z.coerce.number().int().min(2).max(20).default(12).safeParse(req.query.zoom);
    const zoom = zoomParsed.success ? zoomParsed.data : 12;

    const parsed = propertySearchQuerySchema.safeParse({
      ...req.query,
      amenities: rawAmenities,
      pageSize: 200,
    });

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid map filter parameters.' });
      return;
    }

    const filters = parsed.data;
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({
        items: [],
        clusters: [],
        totalWithCoordinates: 0,
        missingCoordinatesCount: 0,
        source: 'unconfigured',
      });
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const [
        commercialCatRows,
        homeCardCatRow,
        selectedCatRow,
        commercialModeCatRow,
        regRow,
        cityRow,
      ] = await Promise.all([
        (() => {
          const card = filters.homeCard
            ? HOME_MARKETPLACE_CARDS.find((c) => c.id === filters.homeCard)
            : undefined;
          if (card?.id !== 'commercial') return Promise.resolve(null);
          return serviceClient
            .from('property_categories')
            .select('id')
            .in('slug', ['commercial-rent', 'commercial-buy'])
            .then((r) => (r.data ?? []).map((row) => row.id));
        })(),
        (() => {
          const card = filters.homeCard
            ? HOME_MARKETPLACE_CARDS.find((c) => c.id === filters.homeCard)
            : undefined;
          if (!card || card.id === 'commercial' || !card.categorySlug) return Promise.resolve(null);
          return serviceClient
            .from('property_categories')
            .select('id')
            .eq('slug', card.categorySlug)
            .maybeSingle()
            .then((r) => r.data ?? null);
        })(),
        filters.categorySlug
          ? serviceClient
              .from('property_categories')
              .select('id')
              .eq('slug', filters.categorySlug)
              .maybeSingle()
              .then((r) => r.data ?? null)
          : Promise.resolve(null),
        filters.commercialTransactionMode
          ? serviceClient
              .from('property_categories')
              .select('id')
              .eq(
                'slug',
                filters.commercialTransactionMode === 'rent' ? 'commercial-rent' : 'commercial-buy',
              )
              .maybeSingle()
              .then((r) => r.data ?? null)
          : Promise.resolve(null),
        filters.regionCode
          ? serviceClient
              .from('regions')
              .select('id')
              .eq('code', filters.regionCode)
              .maybeSingle()
              .then((r) => r.data ?? null)
          : Promise.resolve(null),
        filters.citySlug
          ? serviceClient
              .from('cities')
              .select('id')
              .eq('slug', filters.citySlug)
              .maybeSingle()
              .then((r) => r.data ?? null)
          : Promise.resolve(null),
      ]);

      const { data, error } = await executePropertyQueryWithExtendedFallback((useExtended) => {
        let query = serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .is('deleted_at', null)
          .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
          .eq('availability_status', 'available')
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .limit(400);

        if (filters.featuredOnly) query = query.eq('featured_status', true);

        if (filters.homeCard) {
          const card = HOME_MARKETPLACE_CARDS.find((c) => c.id === filters.homeCard);
          if (commercialCatRows && commercialCatRows.length > 0) {
            query = query.in('category_id', commercialCatRows);
          } else if (homeCardCatRow) {
            query = query.eq('category_id', homeCardCatRow.id);
          }
          if (card?.defaultPropertyTypes && card.defaultPropertyTypes.length > 0) {
            query = query.in('property_type', card.defaultPropertyTypes);
          }
        }

        if (selectedCatRow) query = query.eq('category_id', selectedCatRow.id);
        if (commercialModeCatRow) query = query.eq('category_id', commercialModeCatRow.id);

        if (filters.propertyType) query = query.eq('property_type', filters.propertyType);
        if (filters.listingType) query = query.eq('listing_type', filters.listingType);
        if (filters.rentalPeriod) query = query.eq('rental_period', filters.rentalPeriod);
        if (filters.furnishedStatus) query = query.eq('furnished_status', filters.furnishedStatus);
        if (filters.propertyCondition) query = query.eq('property_condition', filters.propertyCondition);
        if (filters.readyForOccupation === true) query = query.eq('ready_for_occupation', true);
        if (filters.titleDeedOnly === true) {
          query = query.in('land_documentation', ['titre_foncier', 'land_certificate']);
        }
        if (filters.sellerType === 'agency') query = query.not('agency_id', 'is', null);
        else if (filters.sellerType === 'owner') query = query.is('agency_id', null);

        if (typeof filters.minPrice === 'number') query = query.gte('price_minor_units', filters.minPrice);
        if (typeof filters.maxPrice === 'number') query = query.lte('price_minor_units', filters.maxPrice);
        if (typeof filters.minBedrooms === 'number') query = query.gte('bedrooms', filters.minBedrooms);
        if (typeof filters.minBathrooms === 'number') query = query.gte('bathrooms', filters.minBathrooms);
        if (typeof filters.guests === 'number') query = query.gte('guesthouse_max_guests', filters.guests);
        if (typeof filters.rooms === 'number') query = query.gte('guesthouse_rooms_count', filters.rooms);

        if (regRow) query = query.eq('region_id', regRow.id);
        if (cityRow) query = query.eq('city_id', cityRow.id);

        if (useExtended && filters.division) {
          const cleanDiv = filters.division.replace(/[%_]/g, '');
          query = query.ilike('division', `%${cleanDiv}%`);
        }
        if (useExtended && filters.subdivision) {
          const cleanSub = filters.subdivision.replace(/[%_]/g, '');
          query = query.ilike('subdivision', `%${cleanSub}%`);
        }
        if (filters.neighbourhood) {
          const cleanN = filters.neighbourhood.replace(/[%_]/g, '');
          query = query.ilike('neighbourhood', `%${cleanN}%`);
        }
        if (filters.keyword) {
          const cleanKw = filters.keyword.replace(/[,%()]/g, ' ').trim();
          if (cleanKw) {
            query = query.or(`title.ilike.%${cleanKw}%,description.ilike.%${cleanKw}%,neighbourhood.ilike.%${cleanKw}%`);
          }
        }

        return query;
      });

      if (error) {
        if (isMissingSchemaTableError(error)) {
          res.json({
            items: [],
            clusters: [],
            totalWithCoordinates: 0,
            missingCoordinatesCount: 0,
            schemaPending: true,
            message: error.message,
          });
          return;
        }
        res.status(500).json({ error: error.message });
        return;
      }

      let sanitized = ((data ?? []) as unknown as Array<Record<string, unknown>>)
        .map((row) => mapSupabasePropertyRow(row))
        .filter((item) => isPubliclyVisibleProperty(item))
        .map((item) => sanitizePublicPropertyLocation(item));

      if (filters.amenities && filters.amenities.length > 0) {
        sanitized = sanitized.filter((p) => filters.amenities!.every((a) => p.amenities.includes(a)));
      }
      if (filters.verifiedOnly === true) {
        sanitized = sanitized.filter((p) => isVerifiedListingOrAdvertiser(p));
      }

      const missingCoordinatesCount = sanitized.filter(
        (item) => !isValidCoordinatePair(item.latitude, item.longitude),
      ).length;

      let mapCandidates = sanitized.filter((item) => isValidCoordinatePair(item.latitude, item.longitude));

      const hasCenter = isValidCoordinatePair(filters.centerLat, filters.centerLng);
      if (hasCenter) {
        mapCandidates = mapCandidates.map((item) => ({
          ...item,
          distanceKm: calculateHaversineDistanceKm(
            filters.centerLat as number,
            filters.centerLng as number,
            item.latitude as number,
            item.longitude as number,
          ),
        }));
      }

      if (
        typeof filters.north === 'number' &&
        typeof filters.south === 'number' &&
        typeof filters.east === 'number' &&
        typeof filters.west === 'number'
      ) {
        mapCandidates = mapCandidates.filter((item) =>
          isWithinBoundingBox(item.latitude as number, item.longitude as number, {
            north: filters.north as number,
            south: filters.south as number,
            east: filters.east as number,
            west: filters.west as number,
          }),
        );
      }

      if (hasCenter && typeof filters.radiusKm === 'number' && filters.radiusKm > 0) {
        mapCandidates = mapCandidates.filter(
          (item) => typeof item.distanceKm === 'number' && item.distanceKm <= (filters.radiusKm as number),
        );
      }

      if (filters.sort === 'nearest') {
        mapCandidates.sort((a, b) => (a.distanceKm ?? 999999) - (b.distanceKm ?? 999999));
      } else if (filters.sort === 'price_asc') {
        mapCandidates.sort((a, b) => a.priceMinorUnits - b.priceMinorUnits);
      } else if (filters.sort === 'price_desc') {
        mapCandidates.sort((a, b) => b.priceMinorUnits - a.priceMinorUnits);
      }

      const sliced = mapCandidates.slice(0, 150);
      const withMedia = await Promise.all(sliced.map((p) => resolvePropertySignedMedia(serviceClient, p)));
      const clusters = clusterPropertiesForMap(withMedia, zoom);

      res.json({
        items: withMedia,
        clusters,
        totalWithCoordinates: withMedia.length,
        missingCoordinatesCount,
        source: 'supabase',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load property map.' });
    }
  });

  // ============================================================================
  // 5. LOCATION-BASED RECOMMENDATIONS (ZERO PRECISE GPS REQUIRED)
  // ============================================================================
  router.get('/marketplace/recommendations', async (req, res) => {
    const citySlug = typeof req.query.citySlug === 'string' ? req.query.citySlug.trim() : '';
    const regionCode = typeof req.query.regionCode === 'string' ? req.query.regionCode.trim() : '';
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const hasCenter = isValidCoordinatePair(lat, lng);

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({
        nearSelectedLocation: [],
        guesthousesNearDestination: [],
        commercialBusinessHubs: [],
        landInRegion: [],
        source: 'unconfigured',
      });
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await serviceClient
        .from('properties')
        .select(PROPERTY_SELECT_QUERY)
        .is('deleted_at', null)
        .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
        .eq('availability_status', 'available')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('featured_status', { ascending: false })
        .order('published_at', { ascending: false })
        .limit(80);

      if (error) {
        res.json({
          nearSelectedLocation: [],
          guesthousesNearDestination: [],
          commercialBusinessHubs: [],
          landInRegion: [],
          schemaPending: true,
        });
        return;
      }

      let pool = (data ?? [])
        .map((r) => mapSupabasePropertyRow(r as Record<string, unknown>))
        .filter((p) => isPubliclyVisibleProperty(p))
        .map((p) => sanitizePublicPropertyLocation(p));

      if (hasCenter) {
        pool = pool.map((p) => ({
          ...p,
          distanceKm: isValidCoordinatePair(p.latitude, p.longitude)
            ? calculateHaversineDistanceKm(lat as number, lng as number, p.latitude as number, p.longitude as number)
            : null,
        }));
      }

      const pickSubset = async (predicate: (p: PropertyListing) => boolean) => {
        const subset = pool.filter(predicate);
        if (hasCenter) {
          subset.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
        }
        return Promise.all(subset.slice(0, 4).map((p) => resolvePropertySignedMedia(serviceClient, p)));
      };

      const targetCity = citySlug || 'yaounde';
      const targetRegion =
        regionCode || CAMEROON_CITY_CENTROIDS[targetCity]?.regionCode || 'CE';

      const [nearSelectedLocation, guesthousesNearDestination, commercialBusinessHubs, landInRegion] =
        await Promise.all([
          pickSubset((p) =>
            hasCenter
              ? typeof p.distanceKm === 'number' && p.distanceKm <= 40
              : p.citySlug === targetCity || p.regionCode === targetRegion,
          ),
          pickSubset(
            (p) =>
              p.categorySlug === 'guesthouse-short-stay' &&
              (!citySlug || p.citySlug === targetCity || p.regionCode === targetRegion),
          ),
          pickSubset(
            (p) => p.categorySlug === 'commercial-rent' || p.categorySlug === 'commercial-buy',
          ),
          pickSubset(
            (p) => p.categorySlug === 'land-buy' && (!regionCode || p.regionCode === targetRegion),
          ),
        ]);

      res.json({
        context: { citySlug: targetCity, regionCode: targetRegion, usedCoordinates: hasCenter },
        nearSelectedLocation,
        guesthousesNearDestination,
        commercialBusinessHubs,
        landInRegion,
        source: 'supabase',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load location recommendations.' });
    }
  });

  // ============================================================================
  // 6. ADMIN LOCATION MANAGEMENT, COORDINATE AUDIT & GEOGRAPHY EXPANSION
  // ============================================================================
  router.get('/admin/locations/audit', requireAuthenticatedUser, requireAdmin, async (req: AuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({
        summary: { total: 0, verified: 0, unverified: 0, missing: 0, invalid: 0, flagged: 0, mismatch: 0 },
        listings: [],
        reports: [],
        auditEvents: [],
        countries: SUPPORTED_COUNTRIES,
        regions: CAMEROON_REGIONS,
        cities: CAMEROON_CITIES,
        schemaPending: true,
        message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
      });
      return;
    }

    const [propsRes, reportsRes, eventsRes, countriesRes, regionsRes, citiesRes] = await Promise.all([
      executePropertyQueryWithExtendedFallback((useExtended) =>
        serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .is('deleted_at', null)
          .order('updated_at', { ascending: false })
          .limit(200),
      ),
      serviceClient
        .from('property_reports')
        .select('id, property_id, reporter_user_id, reason, details, status, created_at')
        .in('reason', ['wrong_location', 'inaccurate_coordinates'])
        .order('created_at', { ascending: false })
        .limit(50),
      serviceClient
        .from('location_audit_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40),
      serviceClient.from('countries').select('*').order('name_en'),
      serviceClient.from('regions').select('id, code, name_en, name_fr, capital_city, is_active').order('name_en'),
      serviceClient.from('cities').select('id, slug, name_en, name_fr, is_major_hub, is_active, region_id').order('name_en'),
    ]);

    if (propsRes.error) {
      if (isMissingSchemaTableError(propsRes.error)) {
        res.json({
          summary: { total: 0, verified: 0, unverified: 0, missing: 0, invalid: 0, flagged: 0, mismatch: 0 },
          listings: [],
          reports: [],
          auditEvents: [],
          countries: SUPPORTED_COUNTRIES,
          regions: CAMEROON_REGIONS,
          cities: CAMEROON_CITIES,
          schemaPending: true,
          message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
        });
        return;
      }
      res.status(500).json({ error: propsRes.error.message });
      return;
    }

    const citySlugFilter =
      typeof req.query.citySlug === 'string' ? req.query.citySlug.trim().toLowerCase() : '';
    const quarterFilter =
      typeof req.query.quarter === 'string' ? normalizeGeoText(req.query.quarter) : '';
    const coordStatusFilter =
      typeof req.query.coordinateStatus === 'string' ? req.query.coordinateStatus.trim().toLowerCase() : '';
    const listingStatusFilter =
      typeof req.query.listingStatus === 'string' ? req.query.listingStatus.trim().toLowerCase() : '';

    const allMapped = ((propsRes.data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => {
      const listing = mapSupabasePropertyRow(row);
      const auditFinding = detectSuspiciousCoordinates(listing);
      return {
        ...listing,
        auditFinding,
      };
    });

    const mappedListings = allMapped.filter((item) => {
      if (citySlugFilter && item.citySlug !== citySlugFilter) return false;
      if (quarterFilter && !normalizeGeoText(item.neighbourhood).includes(quarterFilter)) return false;
      if (coordStatusFilter) {
        if (coordStatusFilter === 'mismatch') {
          if (
            item.auditFinding?.issueCode !== 'city_mismatch' &&
            item.auditFinding?.issueCode !== 'outside_country_bounds'
          ) {
            return false;
          }
        } else if (coordStatusFilter === 'missing') {
          if (item.coordinateStatus !== 'missing' && item.latitude !== null) return false;
        } else if (item.coordinateStatus !== coordStatusFilter) {
          return false;
        }
      }
      if (listingStatusFilter && item.moderationStatus !== listingStatusFilter) return false;
      return true;
    });

    const duplicateCoordinateClusters = detectDuplicateCoordinatePairs(allMapped);

    const summary = {
      total: allMapped.length,
      verified: allMapped.filter((p) => p.coordinateStatus === 'verified').length,
      unverified: allMapped.filter((p) => p.coordinateStatus === 'unverified').length,
      missing: allMapped.filter((p) => p.coordinateStatus === 'missing' || p.latitude === null).length,
      invalid: allMapped.filter((p) => p.coordinateStatus === 'invalid' || p.auditFinding?.issueCode === 'invalid_coordinates').length,
      flagged: allMapped.filter((p) => p.coordinateStatus === 'flagged').length,
      mismatch: allMapped.filter(
        (p) => p.auditFinding?.issueCode === 'city_mismatch' || p.auditFinding?.issueCode === 'outside_country_bounds',
      ).length,
      duplicates: duplicateCoordinateClusters.reduce((s, g) => s + g.listings.length, 0),
    };

    res.json({
      summary,
      listings: mappedListings,
      duplicateCoordinateClusters,
      reports: reportsRes.data ?? [],
      auditEvents: eventsRes.error ? [] : eventsRes.data ?? [],
      countries: countriesRes.data && countriesRes.data.length > 0 ? countriesRes.data : SUPPORTED_COUNTRIES,
      regions: regionsRes.data && regionsRes.data.length > 0 ? regionsRes.data : CAMEROON_REGIONS,
      cities: citiesRes.data && citiesRes.data.length > 0 ? citiesRes.data : CAMEROON_CITIES,
    });
  });

  router.patch('/admin/locations/listings/:id', requireAuthenticatedUser, requireAdmin, async (req: AuthRequest, res) => {
    const propertyId = req.params.id;
    const parsed = adminLocationCorrectionSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(propertyId)) {
      res.status(400).json({
        error: parsed.success ? 'Invalid property UUID.' : (parsed.error.issues[0]?.message ?? 'Invalid location update payload.'),
      });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing, error: fetchErr } = await serviceClient
      .from('properties')
      .select('id, latitude, longitude, location_precision, location_visibility, coordinate_status, neighbourhood, street_or_landmark, city_id, region_id, country_id')
      .eq('id', propertyId)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const input = parsed.data;
    const nextLat = input.latitude === undefined ? existing.latitude : input.latitude;
    const nextLng = input.longitude === undefined ? existing.longitude : input.longitude;
    const nextVisibility = (input.locationVisibility ?? existing.location_visibility ?? 'approximate') as 'exact' | 'approximate';
    const nextPrecision =
      input.locationPrecision ??
      resolveEffectiveLocationPrecision(
        nextLat !== null ? Number(nextLat) : null,
        nextLng !== null ? Number(nextLng) : null,
        nextVisibility,
      );

    const updateFields: Record<string, unknown> = {
      latitude: nextLat,
      longitude: nextLng,
      location_visibility: nextVisibility,
      location_precision: nextPrecision,
      coordinate_status: input.coordinateStatus,
      coordinate_source: 'admin_verified',
    };

    if (input.division !== undefined) updateFields.division = input.division || null;
    if (input.subdivision !== undefined) updateFields.subdivision = input.subdivision || null;
    if (input.neighbourhood !== undefined) updateFields.neighbourhood = input.neighbourhood || null;
    if (input.streetName !== undefined) updateFields.street_name = input.streetName || null;
    if (input.streetOrLandmark !== undefined) updateFields.street_or_landmark = input.streetOrLandmark || null;

    if (input.coordinateStatus === 'verified') {
      updateFields.location_verified_by = req.authUserId;
      updateFields.location_verified_at = new Date().toISOString();
    } else if (input.coordinateStatus === 'invalid' || input.coordinateStatus === 'flagged' || input.coordinateStatus === 'missing') {
      updateFields.location_verified_by = null;
      updateFields.location_verified_at = null;
    }

    if (input.countryCode) {
      const { data: c } = await serviceClient.from('countries').select('id').eq('iso_code', input.countryCode.toUpperCase()).maybeSingle();
      if (c) updateFields.country_id = c.id;
    }
    if (input.regionCode) {
      const { data: r } = await serviceClient.from('regions').select('id').eq('code', input.regionCode).maybeSingle();
      if (r) updateFields.region_id = r.id;
    }
    if (input.citySlug) {
      const { data: ci } = await serviceClient.from('cities').select('id').eq('slug', input.citySlug).maybeSingle();
      if (ci) updateFields.city_id = ci.id;
    }

    const { error: updateErr } = await executePropertyQueryWithExtendedFallback((useExtended) =>
      serviceClient
        .from('properties')
        .update(useExtended ? updateFields : stripExtendedLocationColumns(updateFields))
        .eq('id', propertyId),
    );
    if (updateErr) {
      res.status(400).json({ error: updateErr.message });
      return;
    }

    const actionName =
      input.coordinateStatus === 'verified'
        ? 'verify_coordinates'
        : input.coordinateStatus === 'flagged'
          ? 'flag_coordinates'
          : input.coordinateStatus === 'invalid'
            ? 'invalidate_coordinates'
            : 'correct_coordinates';

    await Promise.all([
      serviceClient.from('location_audit_events').insert({
        property_id: propertyId,
        actor_user_id: req.authUserId,
        action: actionName,
        previous_latitude: existing.latitude,
        previous_longitude: existing.longitude,
        new_latitude: nextLat,
        new_longitude: nextLng,
        previous_status: existing.coordinate_status,
        new_status: input.coordinateStatus,
        notes: input.notes,
      }),
      serviceClient.from('audit_logs').insert({
        actor_user_id: req.authUserId,
        action: `location.${actionName}`,
        resource_type: 'properties',
        resource_id: propertyId,
        severity: input.coordinateStatus === 'invalid' ? 'warning' : 'info',
        metadata: {
          previousStatus: existing.coordinate_status,
          newStatus: input.coordinateStatus,
          notes: input.notes,
        },
      }),
    ]);

    res.json({
      ok: true,
      propertyId,
      coordinateStatus: input.coordinateStatus,
      locationPrecision: nextPrecision,
      locationVisibility: nextVisibility,
      latitude: nextLat,
      longitude: nextLng,
    });
  });

  router.post('/admin/locations/countries', requireAuthenticatedUser, requireAdmin, async (req: AuthRequest, res) => {
    const parsed = createCountrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid country payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('countries')
      .insert({
        iso_code: parsed.data.isoCode,
        name_en: parsed.data.nameEn,
        name_fr: parsed.data.nameFr,
        default_currency: parsed.data.defaultCurrency,
        phone_dial_code: parsed.data.phoneDialCode,
        is_launch_market: parsed.data.isLaunchMarket,
        is_active: true,
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'location.country_added',
      resource_type: 'countries',
      resource_id: data.id,
      severity: 'info',
      metadata: { isoCode: parsed.data.isoCode },
    });

    res.status(201).json({ country: data });
  });

  router.post('/admin/locations/regions', requireAuthenticatedUser, requireAdmin, async (req: AuthRequest, res) => {
    const parsed = createRegionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid region payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: countryRow } = await serviceClient
      .from('countries')
      .select('id')
      .eq('iso_code', parsed.data.countryCode.toUpperCase())
      .maybeSingle();

    if (!countryRow) {
      res.status(400).json({ error: `Country ${parsed.data.countryCode} not found.` });
      return;
    }

    const { data, error } = await serviceClient
      .from('regions')
      .insert({
        country_id: countryRow.id,
        code: parsed.data.code,
        name_en: parsed.data.nameEn,
        name_fr: parsed.data.nameFr,
        is_active: true,
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'location.region_added',
      resource_type: 'regions',
      resource_id: data.id,
      severity: 'info',
      metadata: { code: parsed.data.code, countryCode: parsed.data.countryCode },
    });

    res.status(201).json({ region: data });
  });

  return router;
}
