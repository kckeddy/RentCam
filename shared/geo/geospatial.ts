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

export const CAMEROON_NEIGHBOURHOOD_CENTROIDS: Array<{
  citySlug: string;
  cityNameEn: string;
  regionCode: string;
  name: string;
  slug: string;
  lat: number;
  lng: number;
}> = [
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', name: 'Bastos', slug: 'bastos', lat: 3.8938, lng: 11.5143 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', name: 'Golf', slug: 'golf', lat: 3.8891, lng: 11.5034 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', name: 'Odza', slug: 'odza', lat: 3.7975, lng: 11.5472 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', name: 'Omnisports', slug: 'omnisports', lat: 3.8856, lng: 11.5398 },
  { citySlug: 'yaounde', cityNameEn: 'Yaounde', regionCode: 'CE', name: 'Nlongkak', slug: 'nlongkak', lat: 3.8811, lng: 11.5227 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', name: 'Bonapriso', slug: 'bonapriso', lat: 4.0279, lng: 9.7016 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', name: 'Bonanjo', slug: 'bonanjo', lat: 4.0435, lng: 9.6879 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', name: 'Akwa', slug: 'akwa', lat: 4.0496, lng: 9.6987 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', name: 'Makepe', slug: 'makepe', lat: 4.0792, lng: 9.7445 },
  { citySlug: 'douala', cityNameEn: 'Douala', regionCode: 'LT', name: 'Logpom', slug: 'logpom', lat: 4.0846, lng: 9.7764 },
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', name: 'Molyko', slug: 'molyko', lat: 4.1583, lng: 9.2869 },
  { citySlug: 'buea', cityNameEn: 'Buea', regionCode: 'SW', name: 'GRA Buea', slug: 'gra-buea', lat: 4.1544, lng: 9.2367 },
  { citySlug: 'limbe', cityNameEn: 'Limbe', regionCode: 'SW', name: 'Down Beach', slug: 'down-beach', lat: 4.0149, lng: 9.2089 },
  { citySlug: 'limbe', cityNameEn: 'Limbe', regionCode: 'SW', name: 'Mile 4', slug: 'mile-4', lat: 4.0451, lng: 9.1892 },
  { citySlug: 'kribi', cityNameEn: 'Kribi', regionCode: 'SU', name: 'Mpangou', slug: 'mpangou', lat: 2.9438, lng: 9.9102 },
  { citySlug: 'kribi', cityNameEn: 'Kribi', regionCode: 'SU', name: 'Ngoye', slug: 'ngoye', lat: 2.9125, lng: 9.8984 },
  { citySlug: 'bamenda', cityNameEn: 'Bamenda', regionCode: 'NW', name: 'Up Station', slug: 'up-station', lat: 5.9522, lng: 10.1526 },
  { citySlug: 'bafoussam', cityNameEn: 'Bafoussam', regionCode: 'OU', name: 'Tamdja', slug: 'tamdja', lat: 5.4754, lng: 10.4223 },
];

export const RADIUS_PRESETS_KM = [1, 5, 10, 25, 50] as const;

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
