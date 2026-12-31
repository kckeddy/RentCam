import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createMarketplaceRouter,
  PROPERTY_SELECT_QUERY,
  PROPERTY_SELECT_QUERY_EXTENDED,
  type MarketplaceAuthRequest,
} from '../server/marketplaceRoutes';
import { createPhase6GeoRouter } from '../server/phase6GeoRoutes';
import {
  isMissingSchemaColumnError,
  isMissingSchemaTableError,
  resetSchemaFeatureCache,
  stripExtendedLocationColumns,
} from '../server/schemaUtils';

interface MockPropertyRow {
  id: string;
  owner_user_id: string;
  agency_id: string | null;
  assigned_agent_user_id: string | null;
  category_id: string;
  country_id: string;
  region_id: string;
  city_id: string;
  title: string;
  description: string;
  property_type: string;
  listing_type: string;
  property_condition: string;
  advertiser_role: string;
  price_minor_units: number;
  currency_code: string;
  rental_period: string | null;
  neighbourhood: string | null;
  address: string | null;
  street_or_landmark: string | null;
  latitude: number | null;
  longitude: number | null;
  location_precision: string;
  location_visibility: string;
  coordinate_status: string;
  coordinate_source: string;
  location_verified_at: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  land_size_sqm: number | null;
  building_size_sqm: number | null;
  furnished_status: string;
  availability_status: string;
  moderation_status: string;
  featured_status: boolean;
  property_verification_status: string;
  property_verification_scope: string;
  property_verified_at: string | null;
  guesthouse_max_guests: number | null;
  guesthouse_rooms_count: number | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  expires_at: string | null;
  deleted_at: string | null;
  property_categories: { slug: string };
  countries: { iso_code: string };
  regions: { code: string };
  cities: { slug: string; name_en: string };
  profiles: {
    id: string;
    full_name: string;
    primary_account_category: string;
    verification_status: string;
    created_at: string;
  };
  agencies: null;
  property_images: Array<Record<string, unknown>>;
  property_amenities: Array<{ amenities: { slug: string } }>;
  property_sale_details: null;
  land_specifications: null;
  commercial_specifications: null;
}

const PUB_ID = '11111111-1111-4111-8111-111111111111';
const PENDING_ID = '22222222-2222-4222-8222-222222222222';
const REJECTED_ID = '33333333-3333-4333-8333-333333333333';
const DRAFT_ID = '44444444-4444-4444-8444-444444444444';
const DELETED_ID = '55555555-5555-4555-8555-555555555555';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeRow(overrides: Partial<MockPropertyRow>): MockPropertyRow {
  return {
    id: PUB_ID,
    owner_user_id: OWNER_ID,
    agency_id: null,
    assigned_agent_user_id: null,
    category_id: 'cat-rent',
    country_id: 'country-cm',
    region_id: 'reg-ce',
    city_id: 'city-yde',
    title: 'Modern 3BR Apartment in Bastos',
    description: 'Bright residence with secure parking near the embassy district.',
    property_type: 'apartment',
    listing_type: 'rent',
    property_condition: 'good',
    advertiser_role: 'individual_owner',
    price_minor_units: 350000,
    currency_code: 'XAF',
    rental_period: 'monthly',
    neighbourhood: 'Bastos',
    address: 'Rue 1.792 Bastos, Yaounde',
    street_or_landmark: 'Near Bastos Roundabout',
    latitude: 3.8915,
    longitude: 11.5122,
    location_precision: 'approximate',
    location_visibility: 'approximate',
    coordinate_status: 'verified',
    coordinate_source: 'owner_pin',
    location_verified_at: '2026-10-01T10:00:00.000Z',
    bedrooms: 3,
    bathrooms: 2,
    toilets: 3,
    land_size_sqm: null,
    building_size_sqm: 140,
    furnished_status: 'semi_furnished',
    availability_status: 'available',
    moderation_status: 'published',
    featured_status: false,
    property_verification_status: 'NOT_SUBMITTED',
    property_verification_scope: 'none',
    property_verified_at: null,
    guesthouse_max_guests: null,
    guesthouse_rooms_count: null,
    created_at: '2026-10-01T08:00:00.000Z',
    updated_at: '2026-10-01T09:00:00.000Z',
    published_at: '2026-10-01T10:00:00.000Z',
    expires_at: null,
    deleted_at: null,
    property_categories: { slug: 'residential-rent' },
    countries: { iso_code: 'CM' },
    regions: { code: 'CE' },
    cities: { slug: 'yaounde', name_en: 'Yaounde' },
    profiles: {
      id: OWNER_ID,
      full_name: 'Jean Dupont',
      primary_account_category: 'property_owner',
      verification_status: 'verified',
      created_at: '2026-09-01T00:00:00.000Z',
    },
    agencies: null,
    property_images: [
      {
        id: 'img-1',
        property_id: PUB_ID,
        storage_path: 'https://cdn.example.com/bastos-1.jpg',
        public_url: 'https://cdn.example.com/bastos-1.jpg',
        caption: 'Living room',
        is_cover: true,
        sort_order: 0,
        media_type: 'image',
        storage_bucket: 'property-images',
      },
    ],
    property_amenities: [{ amenities: { slug: 'wifi' } }],
    property_sale_details: null,
    land_specifications: null,
    commercial_specifications: null,
    ...overrides,
  };
}

const DB_ROWS: MockPropertyRow[] = [
  makeRow({ id: PUB_ID, moderation_status: 'published', title: 'Published Bastos Apartment' }),
  makeRow({ id: PENDING_ID, moderation_status: 'pending_review', published_at: null, title: 'Pending Bonapriso Duplex' }),
  makeRow({ id: REJECTED_ID, moderation_status: 'rejected', published_at: null, title: 'Rejected Old Listing' }),
  makeRow({ id: DRAFT_ID, moderation_status: 'draft', published_at: null, title: 'Unpublished Draft Studio' }),
  makeRow({
    id: DELETED_ID,
    moderation_status: 'approved',
    deleted_at: '2026-10-15T12:00:00.000Z',
    title: 'Soft Deleted Villa',
  }),
];

function createPre0023MockSupabase(options?: {
  forceUnexpectedError?: boolean;
  capturedWrites?: Array<Record<string, unknown>>;
}): SupabaseClient {
  const capturedWrites = options?.capturedWrites ?? [];
  const hasExtendedSelect = (cols: string | undefined) =>
    Boolean(cols && /\b(division|subdivision|street_name|municipality|bounds_north)\b/.test(cols));
  const hasExtendedKeys = (payload: Record<string, unknown> | undefined) =>
    Boolean(payload && ('division' in payload || 'subdivision' in payload || 'street_name' in payload));

  const missingPropColError = {
    code: 'PGRST204',
    message: "Could not find the 'division' column of 'properties' in the schema cache",
  };
  const missingLocColError = {
    code: '42703',
    message: 'column property_locations.division does not exist',
  };

  return {
    storage: {
      from: () => ({
        createSignedUrl: async () => ({ data: null, error: null }),
      }),
    },
    from: (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let selectedCols = '';
      let isMaybeSingle = false;
      let isSingle = false;
      let writeMode: 'none' | 'insert' | 'update' = 'none';
      let writePayload: Record<string, unknown> | undefined;

      const execute = async () => {
        if (options?.forceUnexpectedError && table === 'properties') {
          return {
            data: null,
            error: { code: '08006', message: 'connection failure' },
            count: null,
          };
        }

        if (table === 'properties') {
          if (writeMode === 'insert') {
            if (hasExtendedKeys(writePayload)) {
              return { data: null, error: missingPropColError, count: null };
            }
            if (writePayload) capturedWrites.push(writePayload);
            return {
              data: { id: '99999999-9999-4999-8999-999999999999', moderation_status: 'pending_review' },
              error: null,
              count: 1,
            };
          }
          if (writeMode === 'update') {
            if (hasExtendedKeys(writePayload)) {
              return { data: null, error: missingPropColError, count: null };
            }
            if (writePayload) capturedWrites.push(writePayload);
            return { data: null, error: null, count: 1 };
          }
          if (hasExtendedSelect(selectedCols)) {
            return { data: null, error: missingPropColError, count: null };
          }
          const matched = DB_ROWS.filter((r) =>
            filters.every((fn) => fn(r as unknown as Record<string, unknown>)),
          );
          if (isMaybeSingle) return { data: matched[0] ?? null, error: null, count: matched.length };
          if (isSingle) return { data: matched[0] ?? null, error: matched[0] ? null : { message: 'Not found' }, count: matched.length };
          return { data: matched, error: null, count: matched.length };
        }

        if (table === 'property_locations') {
          if (hasExtendedSelect(selectedCols)) {
            return { data: null, error: missingLocColError, count: null };
          }
          return {
            data: [
              {
                neighbourhood_name: 'Bastos',
                slug: 'bastos',
                latitude: 3.8915,
                longitude: 11.5122,
                cities: { slug: 'yaounde', name_en: 'Yaounde', regions: { code: 'CE' } },
              },
            ],
            error: null,
            count: 1,
          };
        }

        if (table === 'property_categories') {
          return {
            data: isMaybeSingle ? { id: 'cat-rent', slug: 'residential-rent' } : [{ id: 'cat-rent', slug: 'residential-rent' }],
            error: null,
          };
        }
        if (table === 'countries') {
          return {
            data: isMaybeSingle ? { id: 'country-cm', iso_code: 'CM' } : [{ id: 'country-cm', iso_code: 'CM', name_en: 'Cameroon' }],
            error: null,
          };
        }
        if (table === 'regions') {
          return {
            data: isMaybeSingle ? { id: 'reg-ce', code: 'CE' } : [{ id: 'reg-ce', code: 'CE', name_en: 'Centre' }],
            error: null,
          };
        }
        if (table === 'cities') {
          return {
            data: isMaybeSingle ? { id: 'city-yde', slug: 'yaounde' } : [{ id: 'city-yde', slug: 'yaounde', name_en: 'Yaounde', name_fr: 'Yaoundé', regions: { code: 'CE', name_en: 'Centre' } }],
            error: null,
          };
        }
        if (table === 'property_documents') {
          return { data: [], error: null, count: 0 };
        }
        return { data: isMaybeSingle ? null : [], error: null, count: 0 };
      };

      const builder: Record<string, unknown> = {
        select: (cols: string) => {
          selectedCols = cols;
          return builder;
        },
        insert: (payload: Record<string, unknown>) => {
          writeMode = 'insert';
          writePayload = payload;
          return builder;
        },
        update: (payload: Record<string, unknown>) => {
          writeMode = 'update';
          writePayload = payload;
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return builder;
        },
        neq: (col: string, val: unknown) => {
          filters.push((r) => r[col] !== val);
          return builder;
        },
        is: (col: string, val: unknown) => {
          if (val === null) filters.push((r) => r[col] === null || r[col] === undefined);
          else filters.push((r) => r[col] === val);
          return builder;
        },
        not: (col: string, op: string, val: unknown) => {
          if (op === 'is' && val === null) {
            filters.push((r) => r[col] !== null && r[col] !== undefined);
          }
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        or: () => builder,
        ilike: () => builder,
        gte: () => builder,
        lte: () => builder,
        order: () => builder,
        limit: () => builder,
        range: () => builder,
        maybeSingle: () => {
          isMaybeSingle = true;
          return execute();
        },
        single: () => {
          isSingle = true;
          return execute();
        },
        then: (
          onFulfilled?: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) => execute().then(onFulfilled, onRejected),
      };

      return builder;
    },
  } as unknown as SupabaseClient;
}

describe('Schema error classification & base select query safety', () => {
  it('distinguishes PGRST204/42703 missing columns from missing tables even when schema cache is mentioned', () => {
    const pgrst204 = {
      code: 'PGRST204',
      message: "Could not find the 'division' column of 'properties' in the schema cache",
    };
    const pg42703 = {
      code: '42703',
      message: 'column properties.division does not exist',
    };
    const missingTable = {
      code: 'PGRST205',
      message: "Could not find the table 'public.properties' in the schema cache",
    };

    expect(isMissingSchemaColumnError(pgrst204)).toBe(true);
    expect(isMissingSchemaTableError(pgrst204)).toBe(false);
    expect(isMissingSchemaColumnError(pg42703)).toBe(true);
    expect(isMissingSchemaTableError(pg42703)).toBe(false);
    expect(isMissingSchemaTableError(missingTable)).toBe(true);
    expect(isMissingSchemaColumnError(missingTable)).toBe(false);
  });

  it('keeps base PROPERTY_SELECT_QUERY free of unmigrated 0023 columns while extended query retains them', () => {
    expect(PROPERTY_SELECT_QUERY).not.toMatch(/\b(division|subdivision|street_name)\b/);
    expect(PROPERTY_SELECT_QUERY_EXTENDED).toContain('division');
    expect(PROPERTY_SELECT_QUERY_EXTENDED).toContain('subdivision');
    expect(PROPERTY_SELECT_QUERY_EXTENDED).toContain('street_name');
  });

  it('strips only extended location columns without mutating the source object', () => {
    const input = { title: 'Test', division: 'Mfoundi', subdivision: 'Yaounde 1', street_name: 'Rue X', neighbourhood: 'Bastos' };
    const stripped = stripExtendedLocationColumns(input);
    expect(stripped).toEqual({ title: 'Test', neighbourhood: 'Bastos' });
    expect(input.division).toBe('Mfoundi');
  });
});

describe('Property retrieval & write resilience against pre-0023 Supabase database', () => {
  let server: http.Server;
  let baseUrl = '';
  const capturedWrites: Array<Record<string, unknown>> = [];
  let forceUnexpectedError = false;

  const makeMockClient = () =>
    createPre0023MockSupabase({
      forceUnexpectedError,
      capturedWrites,
    });

  const requireAuthenticatedUser = (req: Request, _res: Response, next: NextFunction) => {
    (req as MarketplaceAuthRequest).authUserId = OWNER_ID;
    (req as MarketplaceAuthRequest).authRoles = ['super_admin'];
    next();
  };

  const requireAdmin = (_req: Request, _res: Response, next: NextFunction) => {
    next();
  };

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createMarketplaceRouter({
        createServiceClient: makeMockClient,
        requireAuthenticatedUser,
        requireAdmin,
      }),
    );
    app.use(
      '/api',
      createPhase6GeoRouter({
        createServiceClient: makeMockClient,
        requireAuthenticatedUser,
        requireAdmin,
      }),
    );
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(() => {
    resetSchemaFeatureCache();
    capturedWrites.length = 0;
    forceUnexpectedError = false;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns only eligible published listings with images, price, and address on public search', async () => {
    const res = await fetch(`${baseUrl}/api/marketplace/properties?division=Mfoundi`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.schemaPending).toBeUndefined();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(PUB_ID);
    expect(body.items[0].priceMinorUnits).toBe(350000);
    expect(body.items[0].images).toHaveLength(1);
    expect(body.items[0].neighbourhood).toBe('Bastos');
    // Approximate visibility must not leak exact street address publicly
    expect(body.items[0].address).toBeNull();
  });

  it('returns existing published property detail instead of 404 on pre-0023 schema', async () => {
    const res = await fetch(`${baseUrl}/api/marketplace/properties/${PUB_ID}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.property.id).toBe(PUB_ID);
    expect(body.property.title).toBe('Published Bastos Apartment');
    expect(body.property.images).toHaveLength(1);
  });

  it('returns map pins on pre-0023 schema', async () => {
    const res = await fetch(`${baseUrl}/api/marketplace/map`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(PUB_ID);
  });

  it('returns all non-deleted statuses for Super Admin and soft-deleted records when requested', async () => {
    const allRes = await fetch(`${baseUrl}/api/admin/listings?status=all`);
    expect(allRes.status).toBe(200);
    const allBody = await allRes.json();
    expect(allBody.listings.map((l: { id: string }) => l.id).sort()).toEqual(
      [PUB_ID, PENDING_ID, REJECTED_ID, DRAFT_ID].sort(),
    );

    const delRes = await fetch(`${baseUrl}/api/admin/listings?status=deleted`);
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.listings).toHaveLength(1);
    expect(delBody.listings[0].id).toBe(DELETED_ID);
    expect(delBody.listings[0].deletedAt).toBe('2026-10-15T12:00:00.000Z');
  });

  it('returns existing listings in admin location audit instead of empty array', async () => {
    const res = await fetch(`${baseUrl}/api/admin/locations/audit`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.listings).toHaveLength(4);
  });

  it('falls back cleanly when creating a property or patching admin location on pre-0023 schema', async () => {
    const createRes = await fetch(`${baseUrl}/api/marketplace/properties`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Clean Test Listing in Bastos',
        description: 'Well-lit apartment close to main road with water and security.',
        categorySlug: 'residential-rent',
        propertyType: 'apartment',
        listingType: 'rent',
        priceMinorUnits: 250000,
        currency: 'XAF',
        rentalPeriod: 'monthly',
        regionCode: 'CE',
        citySlug: 'yaounde',
        division: 'Mfoundi',
        subdivision: 'Yaounde 1',
        neighbourhood: 'Bastos',
        streetName: 'Rue 1.792',
        locationVisibility: 'approximate',
        furnishedStatus: 'furnished',
        imageUrls: [],
        amenities: [],
      }),
    });
    expect(createRes.status).toBe(201);
    expect(capturedWrites).toHaveLength(1);
    expect(capturedWrites[0]).not.toHaveProperty('division');
    expect(capturedWrites[0]).not.toHaveProperty('subdivision');
    expect(capturedWrites[0]).not.toHaveProperty('street_name');

    resetSchemaFeatureCache();
    const patchRes = await fetch(`${baseUrl}/api/admin/locations/listings/${PUB_ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        division: 'Mfoundi',
        subdivision: 'Yaounde 1',
        streetName: 'Rue 1.792',
        coordinateStatus: 'verified',
        latitude: 3.8915,
        longitude: 11.5122,
        notes: 'Verified pin location against street map.',
      }),
    });
    expect(patchRes.status).toBe(200);
    expect(capturedWrites).toHaveLength(2);
    expect(capturedWrites[1]).not.toHaveProperty('division');
    expect(capturedWrites[1]).not.toHaveProperty('street_name');
  });

  it('falls back cleanly for geo quarters and autocomplete on pre-0023 property_locations', async () => {
    const qRes = await fetch(`${baseUrl}/api/geo/quarters?citySlug=yaounde`);
    expect(qRes.status).toBe(200);
    const qBody = await qRes.json();
    expect(Array.isArray(qBody.cities)).toBe(true);
    expect(qBody.cities.length).toBeGreaterThan(0);

    resetSchemaFeatureCache();
    const aRes = await fetch(`${baseUrl}/api/geo/autocomplete?q=Bastos`);
    expect(aRes.status).toBe(200);
    const aBody = await aRes.json();
    expect(aBody.suggestions.some((s: { neighbourhood?: string | null }) => s.neighbourhood === 'Bastos')).toBe(true);
  });

  it('returns HTTP 500 instead of silently disguising real database failures as empty results', async () => {
    forceUnexpectedError = true;
    const [pubRes, mapRes, auditRes] = await Promise.all([
      fetch(`${baseUrl}/api/marketplace/properties`),
      fetch(`${baseUrl}/api/marketplace/map`),
      fetch(`${baseUrl}/api/admin/locations/audit`),
    ]);
    expect(pubRes.status).toBe(500);
    expect(mapRes.status).toBe(500);
    expect(auditRes.status).toBe(500);
  });
});
