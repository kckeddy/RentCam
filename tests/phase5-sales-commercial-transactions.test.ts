import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  getAllowedOwnerActions,
  LEGAL_DISCLAIMER_EN,
  LEGAL_DISCLAIMER_FR,
} from '../shared/constants/marketplace';
import {
  filterAndSortProperties,
  isPubliclyVisibleProperty,
} from '../shared/validation/marketplace';
import {
  buildDoualaViewingWindowIso,
  computePricePerSqmMinorUnits,
  convertHectaresToSqm,
  convertSqmToHectares,
  detectDuplicateListingClusters,
  hasViewingSlotConflict,
  isAllowedOfferTransition,
  privateDocumentUploadSchema,
  resolveViewingTransition,
  submitOfferSchema,
} from '../shared/validation/transactions';
import type { PropertyListing } from '../shared/types/marketplace';

function makeSampleProperty(overrides: Partial<PropertyListing>): PropertyListing {
  return {
    id: '11111111-1111-4111-8111-111111111101',
    ownerId: 'owner-1',
    agencyId: null,
    title: 'Sample Property',
    description: 'Clean sample property description for Cameroon marketplace testing.',
    categorySlug: 'residential-buy',
    propertyType: 'villa',
    listingType: 'buy',
    priceMinorUnits: 85_000_000,
    currency: 'XAF',
    rentalPeriod: null,
    countryCode: 'CM',
    regionCode: 'CE',
    citySlug: 'yaounde',
    cityName: 'Yaounde',
    neighbourhood: 'Bastos',
    address: 'Rue 1780',
    latitude: null,
    longitude: null,
    bedrooms: 4,
    bathrooms: 3,
    toilets: 4,
    landSizeSqm: 600,
    buildingSizeSqm: 320,
    furnishedStatus: 'unfurnished',
    amenities: ['paved_access', 'borehole_water'],
    availabilityStatus: 'available',
    moderationStatus: 'published',
    featuredStatus: false,
    viewCount: 10,
    guesthouseMaxGuests: null,
    guesthouseRoomsCount: null,
    images: [],
    advertiser: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    publishedAt: '2026-11-02T10:00:00.000Z',
    expiresAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('Phase 5 SQL Migrations, Private Bucket Security & Atomic RPCs', () => {
  const schemaMigration = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611280013_phase5_sales_land_commercial_transactions.sql'),
    'utf8',
  );
  const rlsMigration = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611280014_phase5_rls_transitions_and_security.sql'),
    'utf8',
  );

  it('provisions all Phase 5 sales, land, commercial, documents, messaging, viewing, and offer tables', () => {
    for (const tableName of [
      'public.property_sale_details',
      'public.land_specifications',
      'public.commercial_specifications',
      'public.property_documents',
      'public.conversations',
      'public.conversation_messages',
      'public.viewing_appointments',
      'public.purchase_offers',
      'public.purchase_offer_history',
      'public.listing_moderation_history',
    ]) {
      expect(schemaMigration).toContain(tableName);
    }

    for (const sub of ['hotel', 'restaurant', 'industrial_property']) {
      expect(schemaMigration).toContain(`'${sub}'`);
    }

    expect(schemaMigration).toContain("'property-documents'");
    expect(schemaMigration).toContain('SET public = FALSE');
    expect(schemaMigration).toContain('idx_viewing_no_double_confirm_slot');
  });

  it('enforces strict RLS on private documents, conversations, offers, and atomic RPCs', () => {
    for (const tableName of [
      'public.property_sale_details',
      'public.land_specifications',
      'public.commercial_specifications',
      'public.property_documents',
      'public.conversations',
      'public.conversation_messages',
      'public.viewing_appointments',
      'public.purchase_offers',
      'public.purchase_offer_history',
      'public.listing_moderation_history',
    ]) {
      expect(rlsMigration).toContain(`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY`);
    }

    expect(rlsMigration).toContain('Managers and admins read private property documents');
    expect(rlsMigration).toContain('Managers and admins read property documents storage');
    expect(rlsMigration).toContain('CREATE OR REPLACE FUNCTION public.increment_property_view_count');
    expect(rlsMigration).toContain('CREATE OR REPLACE FUNCTION public.submit_or_respond_offer_atomic');
    expect(rlsMigration).toContain('FOR UPDATE');
    expect(rlsMigration).toContain("NEW.moderation_status IN ('under_offer', 'sold')");
    expect(rlsMigration).toContain("OLD.moderation_status = 'under_offer'");
  });
});

describe('Phase 5 Land Conversions, Marketplace Filtering, Lifecycle & Duplicate Clustering', () => {
  it('converts between m² and hectares and computes integer XAF price per m²', () => {
    expect(convertSqmToHectares(500)).toBe(0.05);
    expect(convertSqmToHectares(10_000)).toBe(1);
    expect(convertSqmToHectares(0)).toBeNull();
    expect(convertHectaresToSqm(2.5)).toBe(25_000);
    expect(convertHectaresToSqm(0.05)).toBe(500);
    expect(computePricePerSqmMinorUnits(15_000_000, 500)).toBe(30_000);
    expect(computePricePerSqmMinorUnits(15_000_000, null)).toBeNull();
  });

  it('enforces under_offer visibility, sold exclusion, Phase 5 filters, and sort modes', () => {
    const residentialUnderOffer = makeSampleProperty({
      id: 'prop-under-offer',
      categorySlug: 'residential-buy',
      moderationStatus: 'under_offer',
      readyForOccupation: true,
      viewCount: 180,
      featuredStatus: true,
    });
    const soldListing = makeSampleProperty({
      id: 'prop-sold',
      categorySlug: 'residential-buy',
      moderationStatus: 'sold',
      availabilityStatus: 'sold',
    });
    const landWithTitle = makeSampleProperty({
      id: 'prop-land',
      categorySlug: 'land-buy',
      propertyType: 'residential_plot',
      landSizeSqm: 1200,
      buildingSizeSqm: null,
      bedrooms: null,
      bathrooms: null,
      landDocumentation: 'titre_foncier',
      priceMinorUnits: 24_000_000,
      viewCount: 95,
    });
    const commercialForSale = makeSampleProperty({
      id: 'prop-comm-buy',
      categorySlug: 'commercial-buy',
      propertyType: 'warehouse',
      agencyId: 'agency-1',
      buildingSizeSqm: 900,
      priceMinorUnits: 320_000_000,
      viewCount: 240,
    });

    expect(isPubliclyVisibleProperty(residentialUnderOffer)).toBe(true);
    expect(isPubliclyVisibleProperty(soldListing)).toBe(false);

    const allPublic = filterAndSortProperties(
      [residentialUnderOffer, soldListing, landWithTitle, commercialForSale],
      { sort: 'most_viewed' },
    );
    expect(allPublic.items.map((p) => p.id)).toEqual([
      'prop-comm-buy',
      'prop-under-offer',
      'prop-land',
    ]);

    const titledLand = filterAndSortProperties(
      [residentialUnderOffer, soldListing, landWithTitle, commercialForSale],
      { categorySlug: 'land-buy', minLandSizeSqm: 1000, titleDeedOnly: true },
    );
    expect(titledLand.items.map((p) => p.id)).toEqual(['prop-land']);

    const commercialSaleOnly = filterAndSortProperties(
      [residentialUnderOffer, landWithTitle, commercialForSale],
      { commercialTransactionMode: 'sale', sellerType: 'agency', minBuildingSizeSqm: 500 },
    );
    expect(commercialSaleOnly.items.map((p) => p.id)).toEqual(['prop-comm-buy']);
  });

  it('exposes Phase 5 owner lifecycle actions for sale listings and includes legal disclaimers', () => {
    const buyActive = getAllowedOwnerActions('published', 'available', 'buy');
    expect(buyActive).toContain('mark_under_offer');
    expect(buyActive).toContain('declare_sold');

    const buyUnderOffer = getAllowedOwnerActions('under_offer', 'available', 'buy');
    expect(buyUnderOffer).toContain('reopen_available');
    expect(buyUnderOffer).toContain('declare_sold');

    const rentActive = getAllowedOwnerActions('published', 'available', 'rent');
    expect(rentActive).not.toContain('mark_under_offer');
    expect(rentActive).not.toContain('declare_sold');

    expect(LEGAL_DISCLAIMER_EN).toContain('MINDCAF');
    expect(LEGAL_DISCLAIMER_FR).toContain('MINDCAF');
  });

  it('detects suspected duplicate listing clusters while keeping distinct listings separate', () => {
    const clusters = detectDuplicateListingClusters([
      {
        id: 'aaaaaaaa-0001',
        title: 'Modern 4 bedroom villa in Bastos Yaounde',
        citySlug: 'yaounde',
        propertyType: 'villa',
        priceMinorUnits: 120_000_000,
        ownerId: 'u1',
        ownerName: 'Jean Paul',
        moderationStatus: 'published',
        createdAt: '2026-11-20T00:00:00Z',
      },
      {
        id: 'bbbbbbbb-0002',
        title: 'Modern 4 bedroom villa Bastos Yaounde with pool',
        citySlug: 'yaounde',
        propertyType: 'villa',
        priceMinorUnits: 125_000_000,
        ownerId: 'u2',
        ownerName: 'Agency Alpha',
        moderationStatus: 'pending_review',
        createdAt: '2026-11-21T00:00:00Z',
      },
      {
        id: 'cccccccc-0003',
        title: 'Commercial Warehouse Bonaberi Douala',
        citySlug: 'douala',
        propertyType: 'warehouse',
        priceMinorUnits: 90_000_000,
        ownerId: 'u3',
        ownerName: 'Douala Logistics',
        moderationStatus: 'published',
        createdAt: '2026-11-22T00:00:00Z',
      },
    ]);

    expect(clusters).toHaveLength(1);
    expect(clusters[0].listings.map((l) => l.id)).toEqual(['aaaaaaaa-0001', 'bbbbbbbb-0002']);
  });
});

describe('Phase 5 Viewing Appointments, Purchase Offers & Document Validation', () => {
  it('computes Africa/Douala viewing windows and blocks double-booked confirmed slots', () => {
    const win = buildDoualaViewingWindowIso('2026-12-15', '10:30');
    // Africa/Douala is UTC+1 -> 10:30 WAT = 09:30 UTC
    expect(win.scheduledStartAt).toBe('2026-12-15T09:30:00.000Z');
    expect(win.scheduledEndAt).toBe('2026-12-15T10:30:00.000Z');

    const existing = [
      {
        id: 'v-1',
        propertyId: 'prop-1',
        scheduledStartAt: '2026-12-15T09:30:00.000Z',
        scheduledEndAt: '2026-12-15T10:30:00.000Z',
        status: 'confirmed' as const,
      },
      {
        id: 'v-2',
        propertyId: 'prop-1',
        scheduledStartAt: '2026-12-15T13:00:00.000Z',
        scheduledEndAt: '2026-12-15T14:00:00.000Z',
        status: 'cancelled' as const,
      },
    ];

    expect(
      hasViewingSlotConflict(existing, {
        propertyId: 'prop-1',
        scheduledStartAt: '2026-12-15T10:00:00.000Z',
        scheduledEndAt: '2026-12-15T11:00:00.000Z',
      }),
    ).toBe(true);

    // Cancelled appointment should not block the slot
    expect(
      hasViewingSlotConflict(existing, {
        propertyId: 'prop-1',
        scheduledStartAt: '2026-12-15T13:00:00.000Z',
        scheduledEndAt: '2026-12-15T14:00:00.000Z',
      }),
    ).toBe(false);

    expect(resolveViewingTransition('pending', 'reschedule', 'seller')).toEqual({
      allowed: true,
      nextStatus: 'rescheduled',
    });
    expect(resolveViewingTransition('rescheduled', 'confirm', 'buyer')).toEqual({
      allowed: true,
      nextStatus: 'confirmed',
    });
    expect(resolveViewingTransition('rescheduled', 'confirm', 'seller').allowed).toBe(false);
  });

  it('enforces purchase offer state transitions, disclaimer requirement, and private doc rules', () => {
    expect(isAllowedOfferTransition('PENDING', 'counter', 'seller')).toEqual({
      allowed: true,
      nextStatus: 'COUNTERED',
    });
    expect(isAllowedOfferTransition('COUNTERED', 'accept_counter', 'buyer')).toEqual({
      allowed: true,
      nextStatus: 'ACCEPTED',
    });
    expect(isAllowedOfferTransition('PENDING', 'accept', 'buyer').allowed).toBe(false);
    expect(isAllowedOfferTransition('ACCEPTED', 'withdraw', 'buyer').allowed).toBe(false);

    expect(
      submitOfferSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        offerAmountMinorUnits: 75_000_000,
        disclaimerAcknowledged: false,
      }).success,
    ).toBe(false);

    expect(
      submitOfferSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        offerAmountMinorUnits: 75_000_000,
        disclaimerAcknowledged: true,
      }).success,
    ).toBe(true);

    expect(
      privateDocumentUploadSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        documentType: 'titre_foncier_scan',
        title: 'Titre Foncier 1234',
        mimeType: 'application/pdf',
        fileSizeBytes: 2_500_000,
        fileName: 'titre.pdf',
      }).success,
    ).toBe(true);

    expect(
      privateDocumentUploadSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        documentType: 'titre_foncier_scan',
        title: 'Executable script',
        mimeType: 'application/x-sh',
        fileSizeBytes: 1024,
        fileName: 'bad.sh',
      }).success,
    ).toBe(false);
  });
});

describe('Phase 5 Express API Endpoints & Auth Enforcement', () => {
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

  it('reports Phase 5 on /api/health and exposes expanded commercial subcategories', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
    const healthJson = await health.json();
    expect(healthJson.phase).toBeGreaterThanOrEqual(5);

    const catRes = await fetch(`${baseUrl}/api/marketplace/categories`);
    expect(catRes.status).toBe(200);
    const catJson = await catRes.json();
    const commBuySubs = (catJson.subcategories?.['commercial-buy'] ?? []).map(
      (s: { slug: string }) => s.slug,
    );
    expect(commBuySubs).toContain('hotel');
    expect(commBuySubs).toContain('restaurant');
    expect(commBuySubs).toContain('industrial_property');
  });

  it('rejects unauthenticated requests on all Phase 5 transaction, document, and admin routes with 401', async () => {
    const sampleId = '11111111-1111-4111-8111-111111111101';
    const protectedEndpoints = [
      { method: 'GET', path: '/api/transactions/conversations' },
      { method: 'POST', path: '/api/transactions/conversations' },
      { method: 'GET', path: `/api/transactions/conversations/${sampleId}/messages` },
      { method: 'POST', path: `/api/transactions/conversations/${sampleId}/messages` },
      { method: 'GET', path: '/api/transactions/viewings' },
      { method: 'POST', path: '/api/transactions/viewings' },
      { method: 'POST', path: `/api/transactions/viewings/${sampleId}/respond` },
      { method: 'GET', path: '/api/transactions/offers' },
      { method: 'POST', path: '/api/transactions/offers' },
      { method: 'POST', path: `/api/transactions/offers/${sampleId}/respond` },
      { method: 'GET', path: '/api/buyer/dashboard' },
      { method: 'GET', path: `/api/owner/properties/${sampleId}/documents` },
      { method: 'POST', path: '/api/owner/documents/signed-upload' },
      { method: 'POST', path: `/api/owner/properties/${sampleId}/documents` },
      { method: 'GET', path: '/api/admin/reports' },
      { method: 'POST', path: `/api/admin/reports/${sampleId}/resolve` },
      { method: 'GET', path: '/api/admin/listings/duplicates' },
      { method: 'GET', path: `/api/admin/listings/${sampleId}/history` },
      { method: 'POST', path: `/api/admin/accounts/${sampleId}/review` },
      { method: 'POST', path: `/api/admin/agencies/${sampleId}/review` },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        body: ep.method === 'GET' ? undefined : JSON.stringify({}),
      });
      expect(res.status).toBe(401);
    }
  });
});
