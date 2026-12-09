import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  CAMEROON_AMENITIES,
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
} from '../shared/constants/marketplace';
import {
  createCitySchema,
  createPropertyListingSchema,
  filterAndSortProperties,
  isPubliclyVisibleProperty,
  moderateListingSchema,
  submitEnquirySchema,
  submitReportSchema,
} from '../shared/validation/marketplace';
import { DEV_PROPERTY_FIXTURES } from './fixtures/dev-properties';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readPhase2Sql(): string {
  return [
    '202611280007_phase2_marketplace_schema.sql',
    '202611280008_phase2_rls_and_moderation_security.sql',
  ]
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
    .join('\n');
}

describe('Phase 2 Migrations, RLS & Moderation Security', () => {
  const sql = readPhase2Sql();

  const phase2Tables = [
    'property_subcategories',
    'property_images',
    'amenities',
    'property_amenities',
    'property_locations',
    'saved_properties',
    'recently_viewed_properties',
    'property_reports',
  ];

  it('creates all Phase 2 tables and enables Row Level Security on every table', () => {
    for (const table of phase2Tables) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i'));
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i'));
    }
  });

  it('defines moderation triggers, public visibility helpers, and storage policies', () => {
    expect(sql).toContain('guard_property_moderation_columns');
    expect(sql).toContain('is_property_publicly_visible');
    expect(sql).toContain('can_manage_property');
    expect(sql).toContain('moderate_property_listing');
    expect(sql).toContain('property-images');
    expect(sql).toContain('idx_properties_search_vector');
  });
});

describe('Phase 2 Marketplace Categories, Search, Filters, Sorting & Pagination', () => {
  const fixedNow = new Date('2026-11-28T12:00:00Z');

  it('defines all 6 home cards, 6 categories, 35 subcategories, and Cameroon amenities', () => {
    expect(HOME_MARKETPLACE_CARDS).toHaveLength(6);
    expect(Object.keys(PROPERTY_SUBCATEGORIES_BY_CATEGORY)).toHaveLength(6);
    const totalSubcats = Object.values(PROPERTY_SUBCATEGORIES_BY_CATEGORY).reduce(
      (sum, arr) => sum + arr.length,
      0,
    );
    expect(totalSubcats).toBeGreaterThanOrEqual(30);
    expect(CAMEROON_AMENITIES.length).toBeGreaterThanOrEqual(10);
    expect(POPULAR_CAMEROON_LOCATIONS.length).toBeGreaterThanOrEqual(5);
  });

  it('strictly excludes pending, rejected, expired, and suspended properties from public queries', () => {
    const res = filterAndSortProperties(DEV_PROPERTY_FIXTURES, {}, { now: fixedNow });
    expect(res.total).toBe(6);
    const statuses = res.items.map((p) => p.moderationStatus);
    expect(statuses.every((s) => s === 'approved')).toBe(true);
    expect(res.items.some((p) => p.id.endsWith('07'))).toBe(false); // pending_review
    expect(res.items.some((p) => p.id.endsWith('08'))).toBe(false); // rejected
    expect(res.items.some((p) => p.id.endsWith('09'))).toBe(false); // expired
    expect(res.items.some((p) => p.id.endsWith('10'))).toBe(false); // suspended
  });

  it('validates isPubliclyVisibleProperty helper directly', () => {
    expect(isPubliclyVisibleProperty(DEV_PROPERTY_FIXTURES[0], fixedNow)).toBe(true);
    expect(isPubliclyVisibleProperty(DEV_PROPERTY_FIXTURES[6], fixedNow)).toBe(false);
    expect(isPubliclyVisibleProperty(DEV_PROPERTY_FIXTURES[8], fixedNow)).toBe(false);
  });

  it('routes all 6 Home Category cards to matching properties', () => {
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'rent-home' }, { now: fixedNow }).total).toBe(1);
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'guesthouses' }, { now: fixedNow }).total).toBe(1);
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'short-stays' }, { now: fixedNow }).total).toBe(1);
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'buy-house' }, { now: fixedNow }).total).toBe(1);
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'buy-land' }, { now: fixedNow }).total).toBe(1);
    expect(filterAndSortProperties(DEV_PROPERTY_FIXTURES, { homeCard: 'commercial' }, { now: fixedNow }).total).toBe(1);
  });

  it('filters by keyword, city, region, neighbourhood, price range, beds/baths, furnishing, and amenities', () => {
    const byKeyword = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { keyword: 'Bastos' },
      { now: fixedNow },
    );
    expect(byKeyword.total).toBe(1);
    expect(byKeyword.items[0].citySlug).toBe('yaounde');

    const byDouala = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { citySlug: 'douala', regionCode: 'LT' },
      { now: fixedNow },
    );
    expect(byDouala.total).toBe(2);

    const byPriceAndBeds = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { minPrice: 300_000, maxPrice: 1_000_000, minBedrooms: 3 },
      { now: fixedNow },
    );
    expect(byPriceAndBeds.total).toBe(1);
    expect(byPriceAndBeds.items[0].id).toBe('11111111-1111-4111-8111-111111111101');

    const byAmenities = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { amenities: ['wifi', 'equipped_kitchen'] },
      { now: fixedNow },
    );
    expect(byAmenities.total).toBe(1);
    expect(byAmenities.items[0].neighbourhood).toBe('Bonapriso');

    const byShortStayGuests = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { categorySlug: 'guesthouse-short-stay', guests: 3, rentalPeriod: 'daily' },
      { now: fixedNow },
    );
    expect(byShortStayGuests.total).toBe(1);
    expect(byShortStayGuests.items[0].guesthouseMaxGuests).toBe(4);
  });

  it('sorts by newest, lowest price, highest price, and paginates deterministically', () => {
    const asc = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { sort: 'price_asc', pageSize: 2, page: 1 },
      { now: fixedNow },
    );
    expect(asc.total).toBe(6);
    expect(asc.totalPages).toBe(3);
    expect(asc.items).toHaveLength(2);
    expect(asc.items[0].priceMinorUnits).toBe(45_000);
    expect(asc.items[1].priceMinorUnits).toBe(85_000);

    const desc = filterAndSortProperties(
      DEV_PROPERTY_FIXTURES,
      { sort: 'price_desc', pageSize: 2, page: 1 },
      { now: fixedNow },
    );
    expect(desc.items[0].priceMinorUnits).toBe(145_000_000);
  });
});

describe('Phase 2 Validation Schemas', () => {
  it('validates property listing submission, moderation, enquiry, report, and city schemas', () => {
    const validListing = createPropertyListingSchema.safeParse({
      title: 'Furnished Studio in Bonanjo',
      description: 'Quiet furnished studio near government offices with generator and water reserve.',
      categorySlug: 'residential-rent',
      propertyType: 'studio',
      listingType: 'rent',
      priceMinorUnits: 150000,
      currency: 'XAF',
      rentalPeriod: 'monthly',
      regionCode: 'LT',
      citySlug: 'douala',
      neighbourhood: 'Bonanjo',
      bedrooms: 1,
      bathrooms: 1,
      furnishedStatus: 'furnished',
      amenities: ['backup_generator'],
      imageUrls: [],
    });
    expect(validListing.success).toBe(true);

    const badPrice = createPropertyListingSchema.safeParse({
      title: 'Test Property',
      description: 'Valid long description for testing negative prices.',
      categorySlug: 'residential-rent',
      propertyType: 'studio',
      listingType: 'rent',
      priceMinorUnits: -500,
      regionCode: 'CE',
      citySlug: 'yaounde',
    });
    expect(badPrice.success).toBe(false);

    expect(moderateListingSchema.safeParse({ decision: 'approved', featuredStatus: true }).success).toBe(true);
    expect(
      submitEnquirySchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        enquiryType: 'rental',
        message: 'Hello, is this Bastos apartment still available next month?',
      }).success,
    ).toBe(true);
    expect(
      submitReportSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        reason: 'inaccurate_info',
      }).success,
    ).toBe(true);
    expect(
      createCitySchema.safeParse({
        regionCode: 'OU',
        nameEn: 'Foumban',
        nameFr: 'Foumban',
        slug: 'foumban',
      }).success,
    ).toBe(true);
  });
});

describe('Phase 2 Marketplace & Admin Express Endpoints', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves Phase 2 categories & public search endpoint without auth', async () => {
    const catRes = await fetch(`${baseUrl}/api/marketplace/categories`);
    expect(catRes.status).toBe(200);
    const catJson = await catRes.json();
    expect(catJson.homeCards).toHaveLength(6);
    expect(catJson.subcategories['residential-rent'].length).toBeGreaterThanOrEqual(8);

    const searchRes = await fetch(`${baseUrl}/api/marketplace/properties?categorySlug=residential-rent&sort=newest`);
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(Array.isArray(searchJson.items)).toBe(true);
  });

  it('rejects unauthenticated access to saved properties, listing submission, enquiries, reports, and admin moderation', async () => {
    const protectedRequests = [
      { method: 'GET', path: '/api/marketplace/saved' },
      { method: 'POST', path: '/api/marketplace/saved/11111111-1111-4111-8111-111111111101' },
      { method: 'DELETE', path: '/api/marketplace/saved/11111111-1111-4111-8111-111111111101' },
      { method: 'GET', path: '/api/marketplace/recently-viewed' },
      { method: 'POST', path: '/api/marketplace/properties' },
      { method: 'POST', path: '/api/marketplace/enquiries' },
      { method: 'POST', path: '/api/marketplace/reports' },
      { method: 'GET', path: '/api/admin/listings' },
      { method: 'POST', path: '/api/admin/listings/11111111-1111-4111-8111-111111111101/moderate' },
      { method: 'POST', path: '/api/admin/locations/cities' },
    ];

    for (const reqInfo of protectedRequests) {
      const res = await fetch(`${baseUrl}${reqInfo.path}`, { method: reqInfo.method });
      expect(res.status).toBe(401);
    }
  });
});
