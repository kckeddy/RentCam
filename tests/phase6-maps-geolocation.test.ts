import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  calculateHaversineDistanceKm,
  CAMEROON_CITY_CENTROIDS,
  clusterPropertiesForMap,
  computeDeterministicPrivacyOffset,
  detectDuplicateCoordinatePairs,
  detectSuspiciousCoordinates,
  formatApproxDistanceLabel,
  getQuarterSearchArea,
  isValidCoordinatePair,
  isWithinBoundingBox,
  isWithinCameroonBounds,
  normalizeGeoText,
  parseLocationQuery,
  sanitizePublicPropertyLocation,
} from '../shared/geo/geospatial';
import {
  adminLocationCorrectionSchema,
  createCountrySchema,
  createPropertyListingSchema,
  createRegionSchema,
  filterAndSortProperties,
  isPubliclyVisibleProperty,
  submitReportSchema,
} from '../shared/validation/marketplace';
import { DEV_PROPERTY_FIXTURES } from './fixtures/dev-properties';

describe('Phase 6 Geospatial Math, Privacy Shield, Validation & Clustering', () => {
  const fixedNow = new Date('2026-11-28T12:00:00Z');

  it('validates WGS84 coordinates and rejects Null Island (0, 0) and invalid bounds', () => {
    expect(isValidCoordinatePair(3.8938, 11.5143)).toBe(true);
    expect(isValidCoordinatePair(0, 0)).toBe(false);
    expect(isValidCoordinatePair(0.00001, -0.00001)).toBe(false);
    expect(isValidCoordinatePair(95, 11.5)).toBe(false);
    expect(isValidCoordinatePair(3.8, 190)).toBe(false);
    expect(isValidCoordinatePair(null, 11.5)).toBe(false);
    expect(isValidCoordinatePair(Number.NaN, 11.5)).toBe(false);

    expect(isWithinCameroonBounds(3.8938, 11.5143)).toBe(true);
    expect(isWithinCameroonBounds(48.8566, 2.3522)).toBe(false);
  });

  it('computes accurate Haversine distances across Cameroon cities', () => {
    const yaounde = CAMEROON_CITY_CENTROIDS.yaounde;
    const douala = CAMEROON_CITY_CENTROIDS.douala;
    const dist = calculateHaversineDistanceKm(yaounde.lat, yaounde.lng, douala.lat, douala.lng);
    // Yaounde <-> Douala straight-line distance is ~194 km
    expect(dist).toBeGreaterThan(185);
    expect(dist).toBeLessThan(205);

    expect(formatApproxDistanceLabel(0.42, 'en')).toBe('~400 m away');
    expect(formatApproxDistanceLabel(3.24, 'fr')).toBe('~3.2 km');
  });

  it('deterministically obfuscates approximate public listings (~420–680 m) and redacts street/address', () => {
    const base = {
      ...DEV_PROPERTY_FIXTURES[0],
      locationVisibility: 'approximate' as const,
      streetOrLandmark: 'Opposite Total Station Bastos',
    };

    const sanitizedA = sanitizePublicPropertyLocation(base);
    const sanitizedB = sanitizePublicPropertyLocation(base);

    // Deterministic displacement so map pins do not jump on reload
    expect(sanitizedA.latitude).toBe(sanitizedB.latitude);
    expect(sanitizedA.longitude).toBe(sanitizedB.longitude);
    expect(sanitizedA.address).toBeNull();
    expect(sanitizedA.streetOrLandmark).toBeNull();
    expect(sanitizedA.locationPrecision).toBe('approximate');

    const offsetKm = calculateHaversineDistanceKm(
      base.latitude!,
      base.longitude!,
      sanitizedA.latitude!,
      sanitizedA.longitude!,
    );
    expect(offsetKm).toBeGreaterThanOrEqual(0.35);
    expect(offsetKm).toBeLessThanOrEqual(0.75);

    // Exact listings preserve their coordinates when explicitly chosen
    const exactBase = {
      ...base,
      locationVisibility: 'exact' as const,
    };
    const sanitizedExact = sanitizePublicPropertyLocation(exactBase);
    expect(sanitizedExact.latitude).toBe(base.latitude);
    expect(sanitizedExact.longitude).toBe(base.longitude);
    expect(sanitizedExact.locationPrecision).toBe('exact');
  });

  it('supports radius search (1–50 km), nearest sorting, bounding box filter, and triangulation safety', () => {
    const center = { lat: 3.8842, lng: 11.5097 }; // Bastos, Yaounde
    const sanitizedFixtures = DEV_PROPERTY_FIXTURES.map((p) =>
      sanitizePublicPropertyLocation({ ...p, locationVisibility: 'approximate' }),
    );

    const nearby10km = filterAndSortProperties(
      sanitizedFixtures,
      {
        centerLat: center.lat,
        centerLng: center.lng,
        radiusKm: 10,
        sort: 'nearest',
      },
      { now: fixedNow },
    );

    expect(nearby10km.total).toBe(2);
    expect(nearby10km.items.every((p) => p.citySlug === 'yaounde')).toBe(true);
    expect(nearby10km.items[0].distanceKm!).toBeLessThanOrEqual(nearby10km.items[1].distanceKm!);
    // Distance must reflect sanitized public pin, not hidden exact coords (anti-triangulation)
    const expectedPublicDist = calculateHaversineDistanceKm(
      center.lat,
      center.lng,
      nearby10km.items[0].latitude!,
      nearby10km.items[0].longitude!,
    );
    expect(nearby10km.items[0].distanceKm).toBe(expectedPublicDist);

    // Bounding box around Douala should match approved Douala listings (Bonapriso + Commercial Akwa)
    const doualaBox = { north: 4.15, south: 3.95, east: 9.85, west: 9.60 };
    const inDoualaBox = filterAndSortProperties(
      sanitizedFixtures,
      { ...doualaBox, hasCoordinatesOnly: true },
      { now: fixedNow },
    );
    expect(inDoualaBox.total).toBe(2);
    expect(
      inDoualaBox.items.every((p) => isWithinBoundingBox(p.latitude!, p.longitude!, doualaBox)),
    ).toBe(true);
  });

  it('excludes listings missing coordinates from map/radius results while retaining them in regular list search', () => {
    const noPinListing = {
      ...DEV_PROPERTY_FIXTURES[0],
      id: '11111111-1111-4111-8111-111111111199',
      latitude: null,
      longitude: null,
      locationPrecision: 'missing' as const,
      coordinateStatus: 'missing' as const,
    };
    const pool = [...DEV_PROPERTY_FIXTURES, noPinListing];

    const standardList = filterAndSortProperties(pool, {}, { now: fixedNow });
    expect(standardList.items.some((p) => p.id === noPinListing.id)).toBe(true);

    const mapOnly = filterAndSortProperties(pool, { hasCoordinatesOnly: true }, { now: fixedNow });
    expect(mapOnly.items.some((p) => p.id === noPinListing.id)).toBe(false);

    const radiusFiltered = filterAndSortProperties(
      pool,
      { centerLat: 3.8842, centerLng: 11.5097, radiusKm: 50 },
      { now: fixedNow },
    );
    expect(radiusFiltered.items.some((p) => p.id === noPinListing.id)).toBe(false);

    // Pending/rejected/expired listings still excluded even with valid coordinates
    expect(isPubliclyVisibleProperty(DEV_PROPERTY_FIXTURES[6], fixedNow)).toBe(false);
    expect(isPubliclyVisibleProperty(DEV_PROPERTY_FIXTURES[7], fixedNow)).toBe(false);
  });

  it('clusters nearby listings at city zoom and expands into individual pins at street zoom', () => {
    const approvedWithCoords = DEV_PROPERTY_FIXTURES.filter((p) =>
      isPubliclyVisibleProperty(p, fixedNow),
    );
    const cityZoomClusters = clusterPropertiesForMap(approvedWithCoords, 10);
    const streetZoomPins = clusterPropertiesForMap(approvedWithCoords, 16);

    expect(cityZoomClusters.length).toBeLessThanOrEqual(approvedWithCoords.length);
    expect(streetZoomPins).toHaveLength(approvedWithCoords.length);
    expect(streetZoomPins.every((c) => c.count === 1)).toBe(true);
  });

  it('flags missing, invalid, out-of-country, and >65 km city-mismatched coordinates for admin audit', () => {
    expect(
      detectSuspiciousCoordinates({
        latitude: null,
        longitude: null,
        citySlug: 'yaounde',
        countryCode: 'CM',
        coordinateStatus: 'missing',
      })?.issueCode,
    ).toBe('missing_coordinates');

    expect(
      detectSuspiciousCoordinates({
        latitude: 0,
        longitude: 0,
        citySlug: 'douala',
        countryCode: 'CM',
        coordinateStatus: 'unverified',
      })?.issueCode,
    ).toBe('invalid_coordinates');

    expect(
      detectSuspiciousCoordinates({
        latitude: 48.8566,
        longitude: 2.3522,
        citySlug: 'yaounde',
        countryCode: 'CM',
        coordinateStatus: 'unverified',
      })?.issueCode,
    ).toBe('outside_country_bounds');

    // Douala coordinates placed on a listing claiming Yaounde (>190 km mismatch)
    expect(
      detectSuspiciousCoordinates({
        latitude: 4.051,
        longitude: 9.767,
        citySlug: 'yaounde',
        countryCode: 'CM',
        coordinateStatus: 'unverified',
      })?.issueCode,
    ).toBe('city_mismatch');

    // Valid Bastos pin in Yaounde has no anomaly
    expect(
      detectSuspiciousCoordinates({
        latitude: 3.8938,
        longitude: 11.5143,
        citySlug: 'yaounde',
        countryCode: 'CM',
        coordinateStatus: 'verified',
      }),
    ).toBeNull();
  });

  it('validates Phase 6 coordinate pairs, location report reasons, and admin geo schemas', () => {
    // Rejects lat without lng
    const partialCoords = createPropertyListingSchema.safeParse({
      title: 'Apartment with incomplete pin',
      description: 'Testing coordinate pair refinement requires both latitude and longitude.',
      categorySlug: 'residential-rent',
      propertyType: 'apartment',
      listingType: 'rent',
      priceMinorUnits: 250_000,
      regionCode: 'CE',
      citySlug: 'yaounde',
      latitude: 3.89,
    });
    expect(partialCoords.success).toBe(false);

    expect(
      submitReportSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        reason: 'wrong_location',
        details: 'Pin appears in another district',
      }).success,
    ).toBe(true);

    expect(
      adminLocationCorrectionSchema.safeParse({
        latitude: 3.8938,
        longitude: 11.5143,
        coordinateStatus: 'verified',
        locationVisibility: 'approximate',
        notes: 'Confirmed Bastos coordinates against cadastral map',
      }).success,
    ).toBe(true);

    // Cannot mark verified without coordinates
    expect(
      adminLocationCorrectionSchema.safeParse({
        latitude: null,
        longitude: null,
        coordinateStatus: 'verified',
        notes: 'Missing coords should fail verification',
      }).success,
    ).toBe(false);

    expect(
      createCountrySchema.safeParse({
        isoCode: 'CI',
        nameEn: "Cote d'Ivoire",
        nameFr: "Cote d'Ivoire",
        defaultCurrency: 'XOF',
        phoneDialCode: '+225',
      }).success,
    ).toBe(true);

    expect(
      createRegionSchema.safeParse({
        countryCode: 'CI',
        code: 'ABJ',
        nameEn: 'Abidjan',
        nameFr: 'Abidjan',
      }).success,
    ).toBe(true);

    // Direct check of computeDeterministicPrivacyOffset helper
    const pt = computeDeterministicPrivacyOffset('test-seed-123', 4.0279, 9.7016);
    expect(isValidCoordinatePair(pt.lat, pt.lng)).toBe(true);
  });
});

describe('Phase 6 Express Geo & Map Endpoints', () => {
  let server: http.Server;
  let baseUrl = '';
  const prevDisableExt = process.env.DISABLE_EXTERNAL_GEOCODER;

  beforeAll(async () => {
    process.env.DISABLE_EXTERNAL_GEOCODER = '1';
    const app = createApiApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    process.env.DISABLE_EXTERNAL_GEOCODER = prevDisableExt;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns Phase 6 health, OSM map config, and Cameroon location autocomplete', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.phase).toBeGreaterThanOrEqual(6);

    const cfgRes = await fetch(`${baseUrl}/api/geo/config`);
    expect(cfgRes.status).toBe(200);
    const cfgJson = await cfgRes.json();
    expect(cfgJson.provider).toBe('openstreetmap');
    expect(cfgJson.tileUrlTemplate).toContain('openstreetmap.org');

    const autoRes = await fetch(`${baseUrl}/api/geo/autocomplete?q=Bastos`);
    expect(autoRes.status).toBe(200);
    const autoJson = await autoRes.json();
    expect(Array.isArray(autoJson.suggestions)).toBe(true);
    expect(autoJson.suggestions.some((s: { label: string }) => s.label.includes('Bastos'))).toBe(true);
  });

  it('validates nearby-places coordinates and falls back honestly without inventing POIs', async () => {
    const badRes = await fetch(`${baseUrl}/api/geo/nearby-places?lat=0&lng=0`);
    expect(badRes.status).toBe(400);

    const offlineRes = await fetch(`${baseUrl}/api/geo/nearby-places?lat=3.8938&lng=11.5143&categories=schools,hospitals`);
    expect(offlineRes.status).toBe(200);
    const offlineJson = await offlineRes.json();
    expect(offlineJson.items).toEqual([]);
    expect(offlineJson.source).toBe('unconfigured');
  });

  it('serves /api/marketplace/map and /api/marketplace/recommendations without auth', async () => {
    const mapRes = await fetch(`${baseUrl}/api/marketplace/map?zoom=12&citySlug=yaounde`);
    expect(mapRes.status).toBe(200);
    const mapJson = await mapRes.json();
    expect(Array.isArray(mapJson.items)).toBe(true);
    expect(Array.isArray(mapJson.clusters)).toBe(true);

    const recRes = await fetch(`${baseUrl}/api/marketplace/recommendations?citySlug=douala&regionCode=LT`);
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(Array.isArray(recJson.nearSelectedLocation)).toBe(true);
    expect(Array.isArray(recJson.guesthousesNearDestination)).toBe(true);
    expect(Array.isArray(recJson.commercialBusinessHubs)).toBe(true);
    expect(Array.isArray(recJson.landInRegion)).toBe(true);
  });

  it('blocks unauthenticated requests to all Phase 6 admin location management endpoints', async () => {
    const protectedEndpoints = [
      { method: 'GET', path: '/api/admin/locations/audit' },
      { method: 'PATCH', path: '/api/admin/locations/listings/11111111-1111-4111-8111-111111111101' },
      { method: 'POST', path: '/api/admin/locations/countries' },
      { method: 'POST', path: '/api/admin/locations/regions' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, { method: ep.method });
      expect(res.status).toBe(401);
    }
  });

  it('parses compound quarter queries accent-insensitively with search bounds (Bastos, Yaoundé & Bonamoussadi, Douala)', () => {
    expect(normalizeGeoText('Yaoundé')).toBe('yaounde');
    expect(normalizeGeoText('Cité Verte')).toBe('cite verte');

    const bastos = parseLocationQuery('Bastos, Yaoundé');
    expect(bastos.matchedKind).toBe('neighbourhood');
    expect(bastos.citySlug).toBe('yaounde');
    expect(bastos.neighbourhood).toBe('Bastos');
    expect(bastos.bounds).toBeTruthy();
    expect(bastos.bounds!.north).toBeGreaterThan(bastos.bounds!.south);

    const bonamoussadi = parseLocationQuery('Bonamoussadi, Douala');
    expect(bonamoussadi.matchedKind).toBe('neighbourhood');
    expect(bonamoussadi.citySlug).toBe('douala');
    expect(bonamoussadi.neighbourhood).toBe('Bonamoussadi');
    expect(bonamoussadi.bounds).toBeTruthy();

    const area = getQuarterSearchArea('bonamoussadi', 'douala');
    expect(area?.ref.division).toBe('Wouri');
    expect(area?.ref.subdivision).toBe('Douala V');
  });

  it('redacts streetName on approximate public listings and supports verifiedOnly filtering', () => {
    const privateListing = {
      ...DEV_PROPERTY_FIXTURES[0],
      locationVisibility: 'approximate' as const,
      streetName: 'Rue 1780 Private',
      streetOrLandmark: 'Gate B',
      address: 'House 42',
    };
    const sanitized = sanitizePublicPropertyLocation(privateListing);
    expect(sanitized.streetName).toBeNull();
    expect(sanitized.streetOrLandmark).toBeNull();
    expect(sanitized.address).toBeNull();

    const verifiedItem = {
      ...DEV_PROPERTY_FIXTURES[0],
      id: 'verified-1',
      propertyVerificationStatus: 'VERIFIED' as const,
    };
    const unverifiedItem = {
      ...DEV_PROPERTY_FIXTURES[1],
      id: 'unverified-1',
      propertyVerificationStatus: 'NOT_SUBMITTED' as const,
      advertiser: DEV_PROPERTY_FIXTURES[1].advertiser
        ? {
            ...DEV_PROPERTY_FIXTURES[1].advertiser,
            verificationStatus: 'unverified' as const,
            agencyVerificationStatus: null,
          }
        : null,
    };
    const filtered = filterAndSortProperties([verifiedItem, unverifiedItem], {
      verifiedOnly: true,
    });
    expect(filtered.items.map((i) => i.id)).toContain('verified-1');
    expect(filtered.items.map((i) => i.id)).not.toContain('unverified-1');
  });

  it('detects suspicious duplicate coordinate pairs within 35 meters in the same city', () => {
    const a = {
      ...DEV_PROPERTY_FIXTURES[0],
      id: 'dup-a',
      citySlug: 'douala',
      latitude: 4.0886,
      longitude: 9.7361,
    };
    const b = {
      ...DEV_PROPERTY_FIXTURES[1],
      id: 'dup-b',
      citySlug: 'douala',
      latitude: 4.08865,
      longitude: 9.73612,
    };
    const far = {
      ...DEV_PROPERTY_FIXTURES[2],
      id: 'far-c',
      citySlug: 'douala',
      latitude: 4.0279,
      longitude: 9.7016,
    };
    const groups = detectDuplicateCoordinatePairs([a, b, far], 35);
    expect(groups.length).toBe(1);
    expect(groups[0].listings.map((l) => l.id).sort()).toEqual(['dup-a', 'dup-b']);
  });

  it('serves /api/geo/quarters, compound /api/geo/autocomplete, /api/geo/geocode, and /api/geo/reverse honestly offline', async () => {
    const compoundRes = await fetch(`${baseUrl}/api/geo/autocomplete?q=${encodeURIComponent('Bonamoussadi, Douala')}`);
    expect(compoundRes.status).toBe(200);
    const compoundJson = await compoundRes.json();
    expect(compoundJson.parsed?.neighbourhood).toBe('Bonamoussadi');
    expect(compoundJson.parsed?.citySlug).toBe('douala');
    expect(compoundJson.suggestions.some((s: { neighbourhood?: string; bounds?: unknown }) => s.neighbourhood === 'Bonamoussadi' && Boolean(s.bounds))).toBe(true);

    const quartersRes = await fetch(`${baseUrl}/api/geo/quarters?citySlug=douala`);
    expect(quartersRes.status).toBe(200);
    const quartersJson = await quartersRes.json();
    expect(quartersJson.cities[0].quarters.some((q: { name: string }) => q.name === 'Bonamoussadi')).toBe(true);

    const geoRes = await fetch(`${baseUrl}/api/geo/geocode?city=Douala&citySlug=douala&neighbourhood=Bonamoussadi&street=Rue+123`);
    expect(geoRes.status).toBe(200);
    const geoJson = await geoRes.json();
    expect(geoJson.found).toBe(true);
    expect(geoJson.precision).toBe('quarter');
    expect(geoJson.source).toBe('reference');

    const badRevRes = await fetch(`${baseUrl}/api/geo/reverse?lat=0&lng=0`);
    expect(badRevRes.status).toBe(400);

    const revRes = await fetch(`${baseUrl}/api/geo/reverse?lat=4.0886&lng=9.7361`);
    expect(revRes.status).toBe(200);
    const revJson = await revRes.json();
    expect(revJson.found).toBe(true);
    expect(revJson.neighbourhood).toBe('Bonamoussadi');
    expect(revJson.streetName).toBeNull();
  });
});
