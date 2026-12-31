import type {
  CoordinateStatus,
  LocationPrecision,
  LocationVisibility,
  MapBoundingBox,
  MapClusterItem,
  PropertyListing,
} from '../types/marketplace';

export const CAMEROON_DEFAULT_CENTER = {
  lat: 5.2,
  lng: 11.4,
  zoom: 6,
} as const;

export const CAMEROON_CITY_CENTROIDS: Record<
  string,
  { lat: number; lng: number; regionCode: string; nameEn: string; nameFr: string }
> = {
  douala: { lat: 4.051056, lng: 9.767869, regionCode: 'LT', nameEn: 'Douala', nameFr: 'Douala' },
  yaounde: { lat: 3.848033, lng: 11.502075, regionCode: 'CE', nameEn: 'Yaounde', nameFr: 'Yaounde' },
  bafoussam: { lat: 5.47775, lng: 10.41759, regionCode: 'OU', nameEn: 'Bafoussam', nameFr: 'Bafoussam' },
  bamenda: { lat: 5.963051, lng: 10.159121, regionCode: 'NW', nameEn: 'Bamenda', nameFr: 'Bamenda' },
  buea: { lat: 4.155966, lng: 9.263224, regionCode: 'SW', nameEn: 'Buea', nameFr: 'Buea' },
  limbe: { lat: 4.02356, lng: 9.20607, regionCode: 'SW', nameEn: 'Limbe', nameFr: 'Limbe' },
  kribi: { lat: 2.93725, lng: 9.90765, regionCode: 'SU', nameEn: 'Kribi', nameFr: 'Kribi' },
  ebolowa: { lat: 2.9, lng: 11.15, regionCode: 'SU', nameEn: 'Ebolowa', nameFr: 'Ebolowa' },
  garoua: { lat: 9.30143, lng: 13.39771, regionCode: 'NO', nameEn: 'Garoua', nameFr: 'Garoua' },
  maroua: { lat: 10.59095, lng: 14.31593, regionCode: 'EN', nameEn: 'Maroua', nameFr: 'Maroua' },
  ngaoundere: { lat: 7.31667, lng: 13.58333, regionCode: 'AD', nameEn: 'Ngaoundere', nameFr: 'Ngaoundere' },
  bertoua: { lat: 4.57728, lng: 13.68459, regionCode: 'ES', nameEn: 'Bertoua', nameFr: 'Bertoua' },
  edea: { lat: 3.8, lng: 10.13333, regionCode: 'LT', nameEn: 'Edea', nameFr: 'Edea' },
  dschang: { lat: 5.44397, lng: 10.05332, regionCode: 'OU', nameEn: 'Dschang', nameFr: 'Dschang' },
};

export interface CameroonNeighbourhoodReference {
  citySlug: string;
  cityNameEn: string;
  regionCode: string;
  division?: string;
  subdivision?: string;
  name: string;
  slug: string;
  lat: number;
  lng: number;
  halfDeg?: number;
}

export const CAMEROON_NEIGHBOURHOOD_CENTROIDS: CameroonNeighbourhoodReference[] = [
  // Yaounde (Mfoundi)
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde I', name: 'Bastos', slug: 'bastos', lat: 3.8938, lng: 11.5143, halfDeg: 0.015 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde I', name: 'Golf', slug: 'golf', lat: 3.8891, lng: 11.5034, halfDeg: 0.014 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde IV', name: 'Odza', slug: 'odza', lat: 3.7975, lng: 11.5472, halfDeg: 0.02 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde V', name: 'Omnisports', slug: 'omnisports', lat: 3.8856, lng: 11.5398, halfDeg: 0.015 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde I', name: 'Nlongkak', slug: 'nlongkak', lat: 3.8811, lng: 11.5227, halfDeg: 0.014 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde I', name: 'Etoa-Meki', slug: 'etoa-meki', lat: 3.8768, lng: 11.5262, halfDeg: 0.012 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde V', name: 'Essos', slug: 'essos', lat: 3.8692, lng: 11.5453, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde II', name: 'Cite Verte', slug: 'cite-verte', lat: 3.8721, lng: 11.4912, halfDeg: 0.014 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde VI', name: 'Melen', slug: 'melen', lat: 3.8626, lng: 11.4959, halfDeg: 0.014 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde VI', name: 'Biyem-Assi', slug: 'biyem-assi', lat: 3.8407, lng: 11.4846, halfDeg: 0.018 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde VI', name: 'Mendong', slug: 'mendong', lat: 3.8357, lng: 11.4718, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde VI', name: 'Simbock', slug: 'simbock', lat: 3.8204, lng: 11.4774, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde IV', name: 'Mvan', slug: 'mvan', lat: 3.8169, lng: 11.5218, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde III', name: 'Nsam', slug: 'nsam', lat: 3.8301, lng: 11.5094, halfDeg: 0.014 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde IV', name: 'Mimboman', slug: 'mimboman', lat: 3.8742, lng: 11.5648, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde I', name: 'Emana', slug: 'emana', lat: 3.9163, lng: 11.5194, halfDeg: 0.016 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', division: 'Mfoundi', subdivision: 'Yaounde IV', name: 'Mvog-Mbi', slug: 'mvog-mbi', lat: 3.8548, lng: 11.5226, halfDeg: 0.012 },
  // Douala (Wouri)
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Bonamoussadi', slug: 'bonamoussadi', lat: 4.0886, lng: 9.7361, halfDeg: 0.018 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala I', name: 'Bonapriso', slug: 'bonapriso', lat: 4.0279, lng: 9.7016, halfDeg: 0.015 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala I', name: 'Bonanjo', slug: 'bonanjo', lat: 4.0435, lng: 9.6879, halfDeg: 0.014 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala I', name: 'Akwa', slug: 'akwa', lat: 4.0496, lng: 9.6987, halfDeg: 0.014 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala I', name: 'Deido', slug: 'deido', lat: 4.0642, lng: 9.7091, halfDeg: 0.014 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala I', name: 'Bali', slug: 'bali', lat: 4.0365, lng: 9.6952, halfDeg: 0.012 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Makepe', slug: 'makepe', lat: 4.0792, lng: 9.7445, halfDeg: 0.018 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Logpom', slug: 'logpom', lat: 4.0846, lng: 9.7764, halfDeg: 0.018 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Kotto', slug: 'kotto', lat: 4.0931, lng: 9.7482, halfDeg: 0.015 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala IV', name: 'Bonaberi', slug: 'bonaberi', lat: 4.0764, lng: 9.6581, halfDeg: 0.022 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Bepanda', slug: 'bepanda', lat: 4.0631, lng: 9.7248, halfDeg: 0.015 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Ndogbong', slug: 'ndogbong', lat: 4.0596, lng: 9.7468, halfDeg: 0.015 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala III', name: 'Ndokotti', slug: 'ndokotti', lat: 4.0458, lng: 9.7432, halfDeg: 0.015 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', division: 'Wouri', subdivision: 'Douala V', name: 'Logbessou', slug: 'logbessou', lat: 4.0894, lng: 9.7916, halfDeg: 0.018 },
  // Buea (Fako)
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', division: 'Fako', subdivision: 'Buea', name: 'Molyko', slug: 'molyko', lat: 4.1583, lng: 9.2869, halfDeg: 0.016 },
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', division: 'Fako', subdivision: 'Buea', name: 'GRA Buea', slug: 'gra-buea', lat: 4.1544, lng: 9.2367, halfDeg: 0.015 },
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', division: 'Fako', subdivision: 'Buea', name: 'Bonduma', slug: 'bonduma', lat: 4.1536, lng: 9.2571, halfDeg: 0.012 },
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', division: 'Fako', subdivision: 'Buea', name: 'Mile 16', slug: 'mile-16', lat: 4.1422, lng: 9.2981, halfDeg: 0.015 },
  // Limbe (Fako)
  { citySlug: 'limbe', cityNameEn: 'Limbe', regionCode: 'SW', division: 'Fako', subdivision: 'Limbe I', name: 'Down Beach', slug: 'down-beach', lat: 4.0149, lng: 9.2089, halfDeg: 0.014 },
  { citySlug: 'limbe', cityNameEn: 'Limbe', regionCode: 'SW', division: 'Fako', subdivision: 'Limbe II', name: 'Mile 4', slug: 'mile-4', lat: 4.0451, lng: 9.1892, halfDeg: 0.016 },
  { citySlug: 'limbe', cityNameEn: 'Limbe', regionCode: 'SW', division: 'Fako', subdivision: 'Limbe I', name: 'Mile 2', slug: 'mile-2', lat: 4.0273, lng: 9.1986, halfDeg: 0.013 },
  // Kribi (Ocean)
  { citySlug: 'kribi', cityNameEn: 'Kribi', regionCode: 'SU', division: 'Ocean', subdivision: 'Kribi I', name: 'Mpangou', slug: 'mpangou', lat: 2.9438, lng: 9.9102, halfDeg: 0.015 },
  { citySlug: 'kribi', cityNameEn: 'Kribi', regionCode: 'SU', division: 'Ocean', subdivision: 'Kribi II', name: 'Ngoye', slug: 'ngoye', lat: 2.9125, lng: 9.8984, halfDeg: 0.016 },
  // Bamenda (Mezam)
  { citySlug: 'bamenda', cityNameEn: 'Bamenda', regionCode: 'NW', division: 'Mezam', subdivision: 'Bamenda I', name: 'Up Station', slug: 'up-station', lat: 5.9522, lng: 10.1526, halfDeg: 0.016 },
  { citySlug: 'bamenda', cityNameEn: 'Bamenda', regionCode: 'NW', division: 'Mezam', subdivision: 'Bamenda III', name: 'Nkwen', slug: 'nkwen', lat: 5.9746, lng: 10.1792, halfDeg: 0.018 },
  { citySlug: 'bamenda', cityNameEn: 'Bamenda', regionCode: 'NW', division: 'Mezam', subdivision: 'Bamenda II', name: 'Commercial Avenue', slug: 'commercial-avenue', lat: 5.9612, lng: 10.1486, halfDeg: 0.012 },
  // Bafoussam (Mifi)
  { citySlug: 'bafoussam', cityNameEn: 'Bafoussam', regionCode: 'OU', division: 'Mifi', subdivision: 'Bafoussam I', name: 'Tamdja', slug: 'tamdja', lat: 5.4754, lng: 10.4223, halfDeg: 0.016 },
  { citySlug: 'bafoussam', cityNameEn: 'Bafoussam', regionCode: 'OU', division: 'Mifi', subdivision: 'Bafoussam II', name: 'Banengo', slug: 'banengo', lat: 5.4872, lng: 10.4098, halfDeg: 0.016 },
  // Northern & regional hubs
  { citySlug: 'garoua', cityNameEn: 'Garoua', regionCode: 'NO', division: 'Benoue', subdivision: 'Garoua I', name: 'Roumde Adjia', slug: 'roumde-adjia', lat: 9.3179, lng: 13.3865, halfDeg: 0.018 },
  { citySlug: 'maroua', cityNameEn: 'Maroua', regionCode: 'EN', division: 'Diamare', subdivision: 'Maroua I', name: 'Domayo', slug: 'domayo', lat: 10.5964, lng: 14.3247, halfDeg: 0.018 },
  { citySlug: 'ngaoundere', cityNameEn: 'Ngaoundere', regionCode: 'AD', division: 'Vina', subdivision: 'Ngaoundere I', name: 'Baladji', slug: 'baladji', lat: 7.3264, lng: 13.5882, halfDeg: 0.018 },
];

export const CAMEROON_COUNTRY_BOUNDS: MapBoundingBox = {
  north: 13.08,
  south: 1.65,
  east: 16.2,
  west: 8.49,
};

export const RADIUS_PRESETS_KM = [1, 5, 10, 25, 50] as const;

export function normalizeGeoText(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeBoundingBoxFromCenter(
  lat: number,
  lng: number,
  radiusKm: number,
): MapBoundingBox {
  const safeRadius = Math.max(0.2, Math.min(500, radiusKm));
  const dLat = safeRadius / 111.32;
  const cosLat = Math.max(0.2, Math.abs(Math.cos(toRadians(lat))));
  const dLng = safeRadius / (111.32 * cosLat);
  return {
    north: Math.round(Math.min(90, lat + dLat) * 1_000_000) / 1_000_000,
    south: Math.round(Math.max(-90, lat - dLat) * 1_000_000) / 1_000_000,
    east: Math.round(Math.min(180, lng + dLng) * 1_000_000) / 1_000_000,
    west: Math.round(Math.max(-180, lng - dLng) * 1_000_000) / 1_000_000,
  };
}

export function getNeighbourhoodBounds(ref: CameroonNeighbourhoodReference): MapBoundingBox {
  const half = ref.halfDeg ?? 0.015;
  return {
    north: Math.round((ref.lat + half) * 1_000_000) / 1_000_000,
    south: Math.round((ref.lat - half) * 1_000_000) / 1_000_000,
    east: Math.round((ref.lng + half) * 1_000_000) / 1_000_000,
    west: Math.round((ref.lng - half) * 1_000_000) / 1_000_000,
  };
}

export interface ParsedLocationQuery {
  raw: string;
  normalized: string;
  tokens: string[];
  neighbourhood?: string | null;
  citySlug?: string | null;
  cityName?: string | null;
  regionCode?: string | null;
  countryCode?: string | null;
  division?: string | null;
  subdivision?: string | null;
  center?: { lat: number; lng: number } | null;
  bounds?: MapBoundingBox | null;
  matchedKind?: 'neighbourhood' | 'city' | 'country' | null;
}

/**
 * Parses natural & compound hierarchical queries such as:
 * - "Bastos, Yaoundé"
 * - "Bonamoussadi, Douala"
 * - "Douala"
 * - "Cameroon" / "Cameroun"
 * Handles accents (Yaoundé === Yaounde) and ordering without fabricating coordinates.
 */
export function parseLocationQuery(raw: string): ParsedLocationQuery {
  const trimmed = raw.trim();
  const normalized = normalizeGeoText(trimmed);
  const parts = trimmed
    .split(/[,;/]+/)
    .map((p) => normalizeGeoText(p))
    .filter(Boolean);

  const result: ParsedLocationQuery = {
    raw: trimmed,
    normalized,
    tokens: normalized ? normalized.split(' ') : [],
  };

  if (!normalized) return result;

  if (normalized === 'cameroon' || normalized === 'cameroun' || normalized === 'cm') {
    return {
      ...result,
      countryCode: 'CM',
      center: { lat: CAMEROON_DEFAULT_CENTER.lat, lng: CAMEROON_DEFAULT_CENTER.lng },
      bounds: CAMEROON_COUNTRY_BOUNDS,
      matchedKind: 'country',
    };
  }

  // First attempt: exact or prefix match on a neighbourhood paired with optional city hint
  let matchedCitySlug: string | null = null;
  for (const [slug, info] of Object.entries(CAMEROON_CITY_CENTROIDS)) {
    const cityNorm = normalizeGeoText(info.nameEn);
    if (parts.some((p) => p === cityNorm || p === slug) || normalized === cityNorm || normalized === slug) {
      matchedCitySlug = slug;
      break;
    }
  }
  if (!matchedCitySlug) {
    for (const [slug, info] of Object.entries(CAMEROON_CITY_CENTROIDS)) {
      const cityNorm = normalizeGeoText(info.nameEn);
      if (normalized.includes(cityNorm) && cityNorm.length >= 4) {
        matchedCitySlug = slug;
        break;
      }
    }
  }

  const candidateHoods = matchedCitySlug
    ? CAMEROON_NEIGHBOURHOOD_CENTROIDS.filter((h) => h.citySlug === matchedCitySlug)
    : CAMEROON_NEIGHBOURHOOD_CENTROIDS;

  const findHood = (pool: CameroonNeighbourhoodReference[]) => {
    for (const h of pool) {
      const hNorm = normalizeGeoText(h.name);
      if (parts.some((p) => p === hNorm || p === normalizeGeoText(h.slug))) return h;
    }
    for (const h of pool) {
      const hNorm = normalizeGeoText(h.name);
      if (hNorm.length >= 3 && normalized.includes(hNorm)) return h;
    }
    for (const h of pool) {
      const hNorm = normalizeGeoText(h.name);
      if (parts.length > 0 && parts[0].length >= 3 && hNorm.startsWith(parts[0])) return h;
    }
    return null;
  };

  const hood = findHood(candidateHoods) ?? (matchedCitySlug ? findHood(CAMEROON_NEIGHBOURHOOD_CENTROIDS) : null);

  if (hood) {
    return {
      ...result,
      countryCode: 'CM',
      regionCode: hood.regionCode,
      citySlug: hood.citySlug,
      cityName: hood.cityNameEn,
      division: hood.division ?? null,
      subdivision: hood.subdivision ?? null,
      neighbourhood: hood.name,
      center: { lat: hood.lat, lng: hood.lng },
      bounds: getNeighbourhoodBounds(hood),
      matchedKind: 'neighbourhood',
    };
  }

  if (matchedCitySlug) {
    const cityInfo = CAMEROON_CITY_CENTROIDS[matchedCitySlug];
    return {
      ...result,
      countryCode: 'CM',
      regionCode: cityInfo.regionCode,
      citySlug: matchedCitySlug,
      cityName: cityInfo.nameEn,
      center: { lat: cityInfo.lat, lng: cityInfo.lng },
      bounds: computeBoundingBoxFromCenter(cityInfo.lat, cityInfo.lng, 11),
      matchedKind: 'city',
    };
  }

  return result;
}

export function getQuarterSearchArea(
  neighbourhoodName: string | null | undefined,
  citySlug?: string | null,
): { lat: number; lng: number; bounds: MapBoundingBox; ref: CameroonNeighbourhoodReference } | null {
  const norm = normalizeGeoText(neighbourhoodName);
  if (!norm) return null;
  const cityNorm = citySlug ? normalizeGeoText(citySlug) : null;
  const match = CAMEROON_NEIGHBOURHOOD_CENTROIDS.find((h) => {
    const nameMatch = normalizeGeoText(h.name) === norm || normalizeGeoText(h.slug) === norm;
    if (!nameMatch) return false;
    return cityNorm ? normalizeGeoText(h.citySlug) === cityNorm : true;
  });
  if (!match) return null;
  return {
    lat: match.lat,
    lng: match.lng,
    bounds: getNeighbourhoodBounds(match),
    ref: match,
  };
}

export function isVerifiedListingOrAdvertiser(
  property: Pick<PropertyListing, 'propertyVerificationStatus' | 'advertiser'>,
): boolean {
  return (
    property.propertyVerificationStatus === 'VERIFIED' ||
    property.advertiser?.verificationStatus === 'verified' ||
    property.advertiser?.agencyVerificationStatus === 'verified'
  );
}

export function isValidCoordinatePair(
  lat: number | null | undefined,
  lng: number | null | undefined,
): lat is number {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  // Reject "Null Island" (0,0) accidental defaults
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

export function isWithinCameroonBounds(lat: number, lng: number): boolean {
  return lat >= 1.5 && lat <= 13.5 && lng >= 8.0 && lng <= 16.6;
}

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers (rounded to 2 decimal places).
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return Math.round(R * c * 100) / 100;
}

export function formatApproxDistanceLabel(
  distanceKm: number | null | undefined,
  language: 'en' | 'fr' = 'en',
): string | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return null;
  }
  if (distanceKm < 1) {
    const meters = Math.max(50, Math.round((distanceKm * 1000) / 50) * 50);
    return language === 'fr' ? `~${meters} m` : `~${meters} m away`;
  }
  const roundedKm = distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm).toString();
  return language === 'fr' ? `~${roundedKm} km` : `~${roundedKm} km away`;
}

export function isWithinBoundingBox(
  lat: number,
  lng: number,
  bounds: MapBoundingBox,
): boolean {
  if (lat < bounds.south || lat > bounds.north) return false;
  if (bounds.west <= bounds.east) {
    return lng >= bounds.west && lng <= bounds.east;
  }
  // Antimeridian wrap safety
  return lng >= bounds.west || lng <= bounds.east;
}

/**
 * Deterministic 32-bit FNV-1a hash used to displace approximate coordinates stably
 * per property ID (~420m–680m circle) without exposing the true house location.
 */
function hashStringSeed(input: string): [number, number] {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return [h1, h2];
}

export function computeDeterministicPrivacyOffset(
  propertyId: string,
  rawLat: number,
  rawLng: number,
): { lat: number; lng: number } {
  const [seedA, seedB] = hashStringSeed(propertyId || 'rentcam-default-seed');
  const angleRad = ((seedA % 360) * Math.PI) / 180;
  const offsetMeters = 420 + (seedB % 260); // 420m to 679m displacement
  const deltaLat = (offsetMeters * Math.cos(angleRad)) / 111320;
  const cosLat = Math.max(0.2, Math.abs(Math.cos(toRadians(rawLat))));
  const deltaLng = (offsetMeters * Math.sin(angleRad)) / (111320 * cosLat);

  const displacedLat = Math.max(-90, Math.min(90, rawLat + deltaLat));
  const displacedLng = Math.max(-180, Math.min(180, rawLng + deltaLng));

  return {
    lat: Math.round(displacedLat * 1_000_000) / 1_000_000,
    lng: Math.round(displacedLng * 1_000_000) / 1_000_000,
  };
}

/**
 * Server-side location privacy sanitizer for public API responses.
 * - Never exposes invalid coordinates (`coordinateStatus === 'invalid'`)
 * - When `locationVisibility === 'approximate'`, redacts exact `address` and `streetOrLandmark`
 *   and displaces `latitude`/`longitude` deterministically so private residences cannot be pinned
 *   or triangulated via distance queries.
 */
export function sanitizePublicPropertyLocation<
  T extends Pick<
    PropertyListing,
    | 'id'
    | 'address'
    | 'streetOrLandmark'
    | 'streetName'
    | 'latitude'
    | 'longitude'
    | 'locationPrecision'
    | 'locationVisibility'
    | 'coordinateStatus'
  >,
>(property: T): T {
  const hasValidCoords =
    isValidCoordinatePair(property.latitude, property.longitude) &&
    property.coordinateStatus !== 'invalid';

  if (!hasValidCoords) {
    return {
      ...property,
      address: property.locationVisibility === 'approximate' ? null : property.address,
      streetName: property.locationVisibility === 'approximate' ? null : property.streetName ?? null,
      streetOrLandmark:
        property.locationVisibility === 'approximate' ? null : property.streetOrLandmark ?? null,
      latitude: null,
      longitude: null,
      locationPrecision: property.locationPrecision === 'missing' ? 'missing' : 'city_only',
    };
  }

  const visibility: LocationVisibility = property.locationVisibility ?? 'approximate';
  if (visibility === 'approximate') {
    const displaced = computeDeterministicPrivacyOffset(
      property.id,
      property.latitude as number,
      property.longitude as number,
    );
    return {
      ...property,
      address: null,
      streetName: null,
      streetOrLandmark: null,
      latitude: displaced.lat,
      longitude: displaced.lng,
      locationPrecision: 'approximate',
      locationVisibility: 'approximate',
    };
  }

  return {
    ...property,
    locationPrecision: property.locationPrecision ?? 'exact',
    locationVisibility: 'exact',
  };
}

export function resolveEffectiveLocationPrecision(
  lat: number | null | undefined,
  lng: number | null | undefined,
  visibility: LocationVisibility,
): LocationPrecision {
  if (!isValidCoordinatePair(lat, lng)) return 'missing';
  return visibility === 'approximate' ? 'approximate' : 'exact';
}

export function resolveEffectiveCoordinateStatus(
  lat: number | null | undefined,
  lng: number | null | undefined,
  currentStatus?: CoordinateStatus,
): CoordinateStatus {
  if (lat === null || lat === undefined || lng === null || lng === undefined) {
    return 'missing';
  }
  if (!isValidCoordinatePair(lat, lng)) {
    return 'invalid';
  }
  if (currentStatus === 'verified' || currentStatus === 'flagged') {
    return currentStatus;
  }
  return 'unverified';
}

export interface CoordinateAuditFinding {
  issueCode: 'missing_coordinates' | 'invalid_coordinates' | 'outside_country_bounds' | 'city_mismatch' | 'flagged';
  severity: 'warning' | 'critical';
  message: string;
  distanceFromCityKm?: number;
}

export function detectSuspiciousCoordinates(
  property: Pick<
    PropertyListing,
    'latitude' | 'longitude' | 'citySlug' | 'countryCode' | 'coordinateStatus'
  >,
): CoordinateAuditFinding | null {
  if (property.coordinateStatus === 'flagged') {
    return {
      issueCode: 'flagged',
      severity: 'warning',
      message: 'Listing coordinates flagged for administrator verification.',
    };
  }

  if (property.latitude === null || property.longitude === null) {
    return {
      issueCode: 'missing_coordinates',
      severity: 'warning',
      message: 'Listing has no map coordinates yet (still shown in list search).',
    };
  }

  if (!isValidCoordinatePair(property.latitude, property.longitude)) {
    return {
      issueCode: 'invalid_coordinates',
      severity: 'critical',
      message: 'Coordinates fail WGS84 bounds or point to Null Island (0, 0).',
    };
  }

  if (
    (property.countryCode || 'CM') === 'CM' &&
    !isWithinCameroonBounds(property.latitude, property.longitude)
  ) {
    return {
      issueCode: 'outside_country_bounds',
      severity: 'critical',
      message: 'Coordinates fall outside Cameroon geographical bounds.',
    };
  }

  const cityCentroid = CAMEROON_CITY_CENTROIDS[property.citySlug];
  if (cityCentroid) {
    const dist = calculateHaversineDistanceKm(
      property.latitude,
      property.longitude,
      cityCentroid.lat,
      cityCentroid.lng,
    );
    if (dist > 65) {
      return {
        issueCode: 'city_mismatch',
        severity: 'warning',
        message: `Coordinates are ${dist.toFixed(1)} km from ${cityCentroid.nameEn} city center.`,
        distanceFromCityKm: dist,
      };
    }
  }

  return null;
}

/**
 * Spatial grid clustering helper used for deterministic server/client cluster summaries
 * and unit tests without requiring DOM canvas.
 */
export function clusterPropertiesForMap(
  listings: readonly PropertyListing[],
  zoom = 12,
): MapClusterItem[] {
  const validListings = listings.filter((item) =>
    isValidCoordinatePair(item.latitude, item.longitude),
  );
  if (validListings.length === 0) return [];

  // At high zoom (>= 15), keep individual pins unclustered
  if (zoom >= 15) {
    return validListings.map((item) => ({
      id: `pin-${item.id}`,
      latitude: item.latitude as number,
      longitude: item.longitude as number,
      count: 1,
      propertyIds: [item.id],
      minPriceMinorUnits: item.priceMinorUnits,
      sampleProperty: item,
    }));
  }

  const cellDeg = zoom <= 7 ? 0.45 : zoom <= 10 ? 0.12 : zoom <= 12 ? 0.035 : 0.012;
  const buckets = new Map<string, PropertyListing[]>();

  for (const item of validListings) {
    const lat = item.latitude as number;
    const lng = item.longitude as number;
    const key = `${Math.floor(lat / cellDeg)}:${Math.floor(lng / cellDeg)}`;
    const group = buckets.get(key) ?? [];
    group.push(item);
    buckets.set(key, group);
  }

  const clusters: MapClusterItem[] = [];
  for (const [key, group] of buckets.entries()) {
    const avgLat = group.reduce((s, i) => s + (i.latitude as number), 0) / group.length;
    const avgLng = group.reduce((s, i) => s + (i.longitude as number), 0) / group.length;
    const minPrice = Math.min(...group.map((i) => i.priceMinorUnits));
    clusters.push({
      id: group.length === 1 ? `pin-${group[0].id}` : `cluster-${key}`,
      latitude: Math.round(avgLat * 1_000_000) / 1_000_000,
      longitude: Math.round(avgLng * 1_000_000) / 1_000_000,
      count: group.length,
      propertyIds: group.map((i) => i.id),
      minPriceMinorUnits: minPrice,
      sampleProperty: group[0],
    });
  }

  return clusters;
}

export interface DuplicateCoordinateGroup {
  groupKey: string;
  latitude: number;
  longitude: number;
  citySlug: string;
  maxDistanceMeters: number;
  listings: Array<{
    id: string;
    title: string;
    neighbourhood: string | null;
    citySlug: string;
    coordinateStatus?: CoordinateStatus;
    moderationStatus?: PropertyListing['moderationStatus'];
    latitude: number;
    longitude: number;
  }>;
}

/**
 * Flags listings placed at identical or near-identical coordinates (within `maxDistanceMeters`,
 * default 35m) in the same city so admins can spot duplicate submissions or city-centroid spam.
 */
export function detectDuplicateCoordinatePairs(
  listings: ReadonlyArray<
    Pick<
      PropertyListing,
      'id' | 'title' | 'neighbourhood' | 'citySlug' | 'coordinateStatus' | 'moderationStatus' | 'latitude' | 'longitude'
    >
  >,
  maxDistanceMeters = 35,
): DuplicateCoordinateGroup[] {
  const valid = listings.filter((l) => isValidCoordinatePair(l.latitude, l.longitude));
  const visited = new Set<string>();
  const groups: DuplicateCoordinateGroup[] = [];

  for (let i = 0; i < valid.length; i++) {
    const seed = valid[i];
    if (visited.has(seed.id)) continue;
    const members = [seed];
    let maxDistM = 0;

    for (let j = i + 1; j < valid.length; j++) {
      const candidate = valid[j];
      if (visited.has(candidate.id)) continue;
      if (candidate.citySlug !== seed.citySlug) continue;
      const distKm = calculateHaversineDistanceKm(
        seed.latitude as number,
        seed.longitude as number,
        candidate.latitude as number,
        candidate.longitude as number,
      );
      const distM = distKm * 1000;
      if (distM <= maxDistanceMeters) {
        members.push(candidate);
        visited.add(candidate.id);
        if (distM > maxDistM) maxDistM = distM;
      }
    }

    if (members.length >= 2) {
      visited.add(seed.id);
      const avgLat = members.reduce((s, m) => s + (m.latitude as number), 0) / members.length;
      const avgLng = members.reduce((s, m) => s + (m.longitude as number), 0) / members.length;
      groups.push({
        groupKey: `dup-${seed.citySlug}-${avgLat.toFixed(5)}-${avgLng.toFixed(5)}`,
        latitude: Math.round(avgLat * 1_000_000) / 1_000_000,
        longitude: Math.round(avgLng * 1_000_000) / 1_000_000,
        citySlug: seed.citySlug,
        maxDistanceMeters: Math.round(maxDistM),
        listings: members.map((m) => ({
          id: m.id,
          title: m.title,
          neighbourhood: m.neighbourhood,
          citySlug: m.citySlug,
          coordinateStatus: m.coordinateStatus,
          moderationStatus: m.moderationStatus,
          latitude: m.latitude as number,
          longitude: m.longitude as number,
        })),
      });
    }
  }

  return groups;
}
