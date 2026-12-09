import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  ADVERTISER_ROLES,
  getAllowedOwnerActions,
  LAND_DOCUMENTATION_TYPES,
  LISTING_STATUS_META,
  MEDIA_CONSTRAINTS,
  PROPERTY_CONDITIONS,
  WIZARD_STEPS,
  ZONING_TYPES,
} from '../shared/constants/marketplace';
import {
  hasMaterialListingChanges,
  isPubliclyVisibleProperty,
  listingDraftSaveSchema,
  mediaDescriptorSchema,
  moderateListingSchema,
  ownerListingActionSchema,
  phase3PropertySubmissionSchema,
  signedUploadRequestSchema,
} from '../shared/validation/marketplace';
import type { PropertyListing } from '../shared/types/marketplace';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readPhase3Sql(): string {
  return [
    '202611280009_phase3_listing_management_schema.sql',
    '202611280010_phase3_rls_storage_and_workflow.sql',
  ]
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
    .join('\n');
}

describe('Phase 3 PostgreSQL Schema, RLS, Storage Privacy & Re-Approval Triggers', () => {
  const sql = readPhase3Sql();

  const phase3Tables = [
    'property_listing_drafts',
    'listing_status_history',
    'listing_submissions',
    'notifications',
  ];

  it('creates all Phase 3 tables and enables Row Level Security on every table', () => {
    for (const table of phase3Tables) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i'));
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i'));
    }
  });

  it('keeps property-images and property-videos buckets private (public = FALSE) and gates public reads by approval', () => {
    expect(sql).toContain("id = 'property-images'");
    expect(sql).toContain("'property-videos'");
    expect(sql).toMatch(/public\s*=\s*FALSE/i);
    expect(sql).toContain('public.is_property_publicly_visible');
    expect(sql).toContain('public.can_manage_property');
    expect(sql).toContain('Managers upload property storage media');
    expect(sql).toContain('Public read approved property storage media');
  });

  it('enforces server-side moderation guard, material-edit re-approval, and extended admin decisions', () => {
    expect(sql).toContain('guard_property_moderation_columns');
    expect(sql).toContain('log_property_status_transition');
    expect(sql).toContain('moderate_property_listing');
    expect(sql).toContain('needs_correction');
    expect(sql).toContain('suspended');
    expect(sql).toContain('Clients cannot publish properties directly');
    expect(sql).toContain('Assigned agent must be an active member of the listing agency');
  });
});

describe('Phase 3 Wizard Steps, Constants, Validation & Re-Approval Logic', () => {
  it('defines all 9 wizard steps, conditions, advertiser roles, zoning, land docs, and media constraints', () => {
    expect(WIZARD_STEPS).toHaveLength(9);
    expect(PROPERTY_CONDITIONS.length).toBeGreaterThanOrEqual(4);
    expect(ADVERTISER_ROLES).toHaveLength(4);
    expect(ZONING_TYPES.length).toBeGreaterThanOrEqual(4);
    expect(LAND_DOCUMENTATION_TYPES.length).toBeGreaterThanOrEqual(4);
    expect(MEDIA_CONSTRAINTS.maxImageBytes).toBe(10 * 1024 * 1024);
    expect(MEDIA_CONSTRAINTS.maxVideoBytes).toBe(50 * 1024 * 1024);
    expect(LISTING_STATUS_META.published.tone).toBe('success');
    expect(LISTING_STATUS_META.needs_correction.tone).toBe('warning');
  });

  it('validates all 6 property categories and enforces category-specific constraints', () => {
    const validResidentialRent = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'residential-rent',
      propertyType: 'apartment',
      listingType: 'rent',
      title: 'Modern 3-Bedroom Apartment in Bastos',
      description: 'Spacious bright apartment in Bastos with backup generator and borehole.',
      propertyCondition: 'excellent',
      bedrooms: 3,
      bathrooms: 2,
      toilets: 3,
      buildingSizeSqm: 165,
      furnishedStatus: 'semi_furnished',
      countryCode: 'CM',
      regionCode: 'CE',
      citySlug: 'yaounde',
      neighbourhood: 'Bastos',
      priceMinorUnits: 350000,
      currency: 'XAF',
      rentalPeriod: 'monthly',
      amenities: ['backup_generator', 'borehole_water'],
      advertiserRole: 'individual_owner',
    });
    expect(validResidentialRent.success).toBe(true);

    const missingBillingPeriod = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'commercial-rent',
      propertyType: 'office',
      listingType: 'rent',
      title: 'Executive Office Floor in Bonanjo',
      description: 'Prime corporate office suite in Bonanjo business district with fiber optic.',
      regionCode: 'LT',
      citySlug: 'douala',
      priceMinorUnits: 800000,
      currency: 'XAF',
      rentalPeriod: null,
      advertiserRole: 'independent_agent',
    });
    expect(missingBillingPeriod.success).toBe(false);

    const missingLandArea = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'land-buy',
      propertyType: 'residential_plot',
      listingType: 'buy',
      title: 'Titled Land Plot in Odza Yaounde',
      description: 'Flat buildable residential plot with Titre Foncier and paved access.',
      regionCode: 'CE',
      citySlug: 'yaounde',
      priceMinorUnits: 25000000,
      currency: 'XAF',
      landSizeSqm: null,
      advertiserRole: 'individual_owner',
    });
    expect(missingLandArea.success).toBe(false);

    const validLand = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'land-buy',
      propertyType: 'residential_plot',
      listingType: 'buy',
      title: 'Titled Land Plot in Odza Yaounde',
      description: 'Flat buildable residential plot with Titre Foncier and paved access.',
      regionCode: 'CE',
      citySlug: 'yaounde',
      priceMinorUnits: 25000000,
      currency: 'XAF',
      landSizeSqm: 600,
      landDimensions: '20m x 30m',
      zoningType: 'residential',
      landDocumentation: 'titre_foncier',
      advertiserRole: 'individual_owner',
    });
    expect(validLand.success).toBe(true);

    const agencyWithoutAgencyId = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'residential-buy',
      propertyType: 'villa',
      listingType: 'buy',
      title: 'Contemporary Villa in Bonapriso Douala',
      description: 'Four bedroom contemporary villa with swimming pool and caretaker lodge.',
      regionCode: 'LT',
      citySlug: 'douala',
      priceMinorUnits: 185000000,
      currency: 'XAF',
      advertiserRole: 'agency_representative',
      agencyId: null,
    });
    expect(agencyWithoutAgencyId.success).toBe(false);
  });

  it('rejects negative/float prices, unsafe storage paths, oversized media, and empty rejection reasons', () => {
    const floatPrice = phase3PropertySubmissionSchema.safeParse({
      categorySlug: 'residential-buy',
      propertyType: 'house',
      listingType: 'buy',
      title: 'Family House in Molyko Buea',
      description: 'Well-maintained family home with mountain views and gated compound.',
      regionCode: 'SW',
      citySlug: 'buea',
      priceMinorUnits: 45000000.5,
      currency: 'XAF',
    });
    expect(floatPrice.success).toBe(false);

    expect(
      mediaDescriptorSchema.safeParse({
        mediaType: 'image',
        storageBucket: 'property-images',
        storagePath: '../secret/file.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 50000,
      }).success,
    ).toBe(false);

    expect(
      signedUploadRequestSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        mediaType: 'image',
        mimeType: 'image/jpeg',
        fileSizeBytes: 12 * 1024 * 1024, // > 10MB
        fileName: 'photo.jpg',
      }).success,
    ).toBe(false);

    expect(
      signedUploadRequestSchema.safeParse({
        propertyId: '11111111-1111-4111-8111-111111111101',
        mediaType: 'video',
        mimeType: 'video/mp4',
        fileSizeBytes: 55 * 1024 * 1024, // > 50MB
        fileName: 'tour.mp4',
      }).success,
    ).toBe(false);

    expect(moderateListingSchema.safeParse({ decision: 'rejected', notes: '' }).success).toBe(false);
    expect(
      moderateListingSchema.safeParse({
        decision: 'changes_requested',
        notes: 'Please add clearer living room photos and verify neighbourhood.',
      }).success,
    ).toBe(true);
    expect(
      moderateListingSchema.safeParse({
        decision: 'suspended',
        notes: 'Suspended pending ownership verification.',
      }).success,
    ).toBe(true);
  });

  it('detects material listing changes and restricts public visibility to approved/published available items', () => {
    const base = {
      title: 'Luxury Villa Bastos',
      description: 'Spacious 4-bedroom villa in Bastos Yaounde with pool.',
      categorySlug: 'residential-buy',
      propertyType: 'villa',
      listingType: 'buy',
      priceMinorUnits: 150000000,
      currency: 'XAF',
      rentalPeriod: null,
      regionCode: 'CE',
      citySlug: 'yaounde',
      neighbourhood: 'Bastos',
      address: 'Rue 1790',
      bedrooms: 4,
      bathrooms: 4,
      landSizeSqm: 700,
      buildingSizeSqm: 420,
      furnishedStatus: 'unfurnished',
      propertyCondition: 'excellent',
    };

    expect(hasMaterialListingChanges(base, { ...base })).toBe(false);
    expect(hasMaterialListingChanges(base, { ...base, priceMinorUnits: 165000000 })).toBe(true);
    expect(hasMaterialListingChanges(base, { ...base, citySlug: 'douala' })).toBe(true);

    const visibleStatuses: PropertyListing['moderationStatus'][] = ['approved', 'published'];
    const hiddenStatuses: PropertyListing['moderationStatus'][] = [
      'draft',
      'pending_review',
      'rejected',
      'needs_correction',
      'withdrawn',
      'suspended',
      'expired',
      'archived',
    ];

    for (const s of visibleStatuses) {
      expect(
        isPubliclyVisibleProperty({
          moderationStatus: s,
          availabilityStatus: 'available',
          expiresAt: null,
          deletedAt: null,
        }),
      ).toBe(true);
    }
    for (const s of hiddenStatuses) {
      expect(
        isPubliclyVisibleProperty({
          moderationStatus: s,
          availabilityStatus: 'available',
          expiresAt: null,
          deletedAt: null,
        }),
      ).toBe(false);
    }
  });

  it('gates allowed owner actions strictly by current moderation and availability status', () => {
    expect(getAllowedOwnerActions('draft', 'available')).toEqual([
      'view',
      'edit',
      'duplicate',
      'delete_draft',
    ]);
    expect(getAllowedOwnerActions('pending_review', 'available')).toEqual([
      'view',
      'edit',
      'duplicate',
      'withdraw',
    ]);
    expect(getAllowedOwnerActions('published', 'available')).toContain('mark_unavailable');
    expect(getAllowedOwnerActions('published', 'unavailable')).toContain('mark_available');
    expect(getAllowedOwnerActions('rejected', 'available')).toContain('resubmit');
    expect(getAllowedOwnerActions('needs_correction', 'available')).toContain('resubmit');
    expect(getAllowedOwnerActions('suspended', 'unavailable')).toEqual(['view', 'duplicate']);

    expect(listingDraftSaveSchema.safeParse({ wizardStep: 4, draftPayload: { title: 'Test' } }).success).toBe(true);
    expect(ownerListingActionSchema.safeParse({ action: 'withdraw' }).success).toBe(true);
  });
});

describe('Phase 3 Owner Dashboard & Media Express API Security', () => {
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

  it('reports Phase 3+ on /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.phase).toBeGreaterThanOrEqual(3);
  });

  it('rejects unauthenticated requests on every Phase 3 /api/owner/* endpoint with 401', async () => {
    const sampleId = '11111111-1111-4111-8111-111111111101';
    const protectedEndpoints = [
      { method: 'GET', path: '/api/owner/dashboard' },
      { method: 'GET', path: `/api/owner/properties/${sampleId}` },
      { method: 'POST', path: '/api/owner/drafts' },
      { method: 'DELETE', path: `/api/owner/drafts/${sampleId}` },
      { method: 'POST', path: '/api/owner/properties' },
      { method: 'PATCH', path: `/api/owner/properties/${sampleId}` },
      { method: 'POST', path: `/api/owner/properties/${sampleId}/actions` },
      { method: 'POST', path: '/api/owner/media/signed-upload' },
      { method: 'POST', path: `/api/owner/properties/${sampleId}/media` },
      { method: 'DELETE', path: `/api/owner/properties/${sampleId}/media/${sampleId}` },
      { method: 'GET', path: '/api/owner/notifications' },
      { method: 'POST', path: `/api/owner/notifications/${sampleId}/read` },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
      });
      expect(res.status).toBe(401);
    }
  });
});
