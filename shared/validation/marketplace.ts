import { z } from 'zod';
import type {
  PaginatedPropertiesResult,
  PropertyListing,
  PropertySearchFilters,
} from '../types/marketplace';
import { HOME_MARKETPLACE_CARDS } from '../constants/marketplace';
import {
  calculateHaversineDistanceKm,
  isValidCoordinatePair,
  isVerifiedListingOrAdvertiser,
  isWithinBoundingBox,
  normalizeGeoText,
} from '../geo/geospatial';

export const propertySearchQuerySchema = z.object({
  keyword: z.string().trim().max(120).optional(),
  homeCard: z
    .enum(['rent-home', 'guesthouses', 'short-stays', 'buy-house', 'buy-land', 'commercial'])
    .optional(),
  categorySlug: z
    .enum([
      'residential-rent',
      'guesthouse-short-stay',
      'residential-buy',
      'land-buy',
      'commercial-rent',
      'commercial-buy',
    ])
    .optional(),
  propertyType: z.string().trim().max(60).optional(),
  listingType: z.enum(['rent', 'short_stay', 'buy']).optional(),
  regionCode: z.string().trim().max(10).optional(),
  division: z.string().trim().max(100).optional(),
  subdivision: z.string().trim().max(100).optional(),
  citySlug: z.string().trim().max(80).optional(),
  neighbourhood: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  minBedrooms: z.coerce.number().int().min(0).max(50).optional(),
  minBathrooms: z.coerce.number().int().min(0).max(50).optional(),
  minLandSizeSqm: z.coerce.number().min(0).max(10_000_000).optional(),
  maxLandSizeSqm: z.coerce.number().min(0).max(10_000_000).optional(),
  minBuildingSizeSqm: z.coerce.number().min(0).max(1_000_000).optional(),
  maxBuildingSizeSqm: z.coerce.number().min(0).max(1_000_000).optional(),
  furnishedStatus: z
    .enum(['furnished', 'semi_furnished', 'unfurnished', 'not_applicable'])
    .optional(),
  propertyCondition: z
    .enum(['new_build', 'excellent', 'good', 'needs_renovation', 'under_construction'])
    .optional(),
  readyForOccupation: z.coerce.boolean().optional(),
  titleDeedOnly: z.coerce.boolean().optional(),
  verifiedOnly: z.coerce.boolean().optional(),
  sellerType: z.enum(['owner', 'agency']).optional(),
  commercialTransactionMode: z.enum(['rent', 'sale']).optional(),
  amenities: z.array(z.string().trim().max(60)).optional(),
  availabilityStatus: z
    .enum(['available', 'unavailable', 'rented', 'sold', 'suspended'])
    .optional(),
  featuredOnly: z.coerce.boolean().optional(),
  checkInDate: z.string().trim().max(30).optional(),
  checkOutDate: z.string().trim().max(30).optional(),
  guests: z.coerce.number().int().min(1).max(50).optional(),
  rooms: z.coerce.number().int().min(1).max(50).optional(),
  rentalPeriod: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
  north: z.coerce.number().min(-90).max(90).optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
  centerLat: z.coerce.number().min(-90).max(90).optional(),
  centerLng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(0.5).max(500).optional(),
  hasCoordinatesOnly: z.coerce.boolean().optional(),
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'most_viewed', 'featured', 'nearest'])
    .default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(12),
});

export const createPropertyListingSchema = z.object({
  title: z.string().trim().min(5, 'Title must be at least 5 characters').max(140),
  description: z.string().trim().min(20, 'Description must be at least 20 characters').max(4000),
  categorySlug: z.enum([
    'residential-rent',
    'guesthouse-short-stay',
    'residential-buy',
    'land-buy',
    'commercial-rent',
    'commercial-buy',
  ]),
  propertyType: z.string().trim().min(2).max(60),
  listingType: z.enum(['rent', 'short_stay', 'buy']),
  priceMinorUnits: z.number().int().positive('Price must be a positive integer in XAF'),
  currency: z.enum(['XAF', 'XOF', 'NGN', 'KES', 'GHS', 'USD', 'EUR']).default('XAF'),
  rentalPeriod: z.enum(['daily', 'weekly', 'monthly', 'yearly']).nullable().optional(),
  regionCode: z.string().trim().min(2).max(10),
  division: z.string().trim().max(120).optional(),
  subdivision: z.string().trim().max(120).optional(),
  citySlug: z.string().trim().min(2).max(80),
  neighbourhood: z.string().trim().max(120).optional(),
  streetName: z.string().trim().max(160).optional(),
  address: z.string().trim().max(240).optional(),
  streetOrLandmark: z.string().trim().max(240).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  locationVisibility: z.enum(['exact', 'approximate']).default('approximate'),
  locationPrecision: z.enum(['exact', 'approximate', 'city_only', 'missing']).optional(),
  coordinateSource: z
    .enum(['owner_pin', 'geocoded', 'admin_verified', 'city_centroid', 'none'])
    .optional(),
  bedrooms: z.number().int().min(0).max(50).nullable().optional(),
  bathrooms: z.number().int().min(0).max(50).nullable().optional(),
  toilets: z.number().int().min(0).max(50).nullable().optional(),
  landSizeSqm: z.number().min(0).max(10_000_000).nullable().optional(),
  buildingSizeSqm: z.number().min(0).max(1_000_000).nullable().optional(),
  furnishedStatus: z
    .enum(['furnished', 'semi_furnished', 'unfurnished', 'not_applicable'])
    .default('unfurnished'),
  amenities: z.array(z.string().trim().max(60)).max(20).default([]),
  guesthouseMaxGuests: z.number().int().min(1).max(100).nullable().optional(),
  guesthouseRoomsCount: z.number().int().min(1).max(200).nullable().optional(),
  agencyId: z.string().uuid().nullable().optional(),
  imageUrls: z.array(z.string().trim().url()).max(12).default([]),
}).superRefine((val, ctx) => {
  const hasLat = val.latitude !== null && val.latitude !== undefined;
  const hasLng = val.longitude !== null && val.longitude !== undefined;
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['latitude'],
      message: 'Provide both latitude and longitude together.',
    });
  } else if (hasLat && hasLng && !isValidCoordinatePair(val.latitude, val.longitude)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['latitude'],
      message: 'Coordinates must be valid WGS84 coordinates (excluding 0, 0).',
    });
  }
});

export const moderateListingSchema = z
  .object({
    decision: z.enum(['approved', 'rejected', 'changes_requested', 'suspended']),
    notes: z.string().trim().max(1000).optional(),
    featuredStatus: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (
      (val.decision === 'rejected' ||
        val.decision === 'changes_requested' ||
        val.decision === 'suspended') &&
      (!val.notes || val.notes.trim().length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'A clear reason or moderation note (min 5 characters) is required.',
      });
    }
  });

export const mediaDescriptorSchema = z
  .object({
    mediaType: z.enum(['image', 'video']),
    storageBucket: z.enum(['property-images', 'property-videos']),
    storagePath: z
      .string()
      .trim()
      .min(5)
      .max(500)
      .refine((p) => !p.includes('..') && !p.startsWith('/'), 'Invalid storage path'),
    mimeType: z.string().trim().min(3).max(80),
    fileSizeBytes: z.number().int().positive(),
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
    durationSeconds: z.number().min(0).max(600).nullable().optional(),
    isCover: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(50).default(0),
    caption: z.string().trim().max(200).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mediaType === 'image') {
      if (val.storageBucket !== 'property-images') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['storageBucket'], message: 'Images must target property-images bucket' });
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(val.mimeType)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Unsupported image MIME type' });
      }
      if (val.fileSizeBytes > 10 * 1024 * 1024) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fileSizeBytes'], message: 'Image exceeds 10 MB limit' });
      }
    } else {
      if (val.storageBucket !== 'property-videos') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['storageBucket'], message: 'Videos must target property-videos bucket' });
      }
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(val.mimeType)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Unsupported video MIME type' });
      }
      if (val.fileSizeBytes > 50 * 1024 * 1024) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fileSizeBytes'], message: 'Video exceeds 50 MB limit' });
      }
    }
  });

export const signedUploadRequestSchema = z
  .object({
    propertyId: z.string().uuid(),
    mediaType: z.enum(['image', 'video']),
    mimeType: z.string().trim().min(3).max(80),
    fileSizeBytes: z.number().int().positive(),
    fileName: z.string().trim().min(1).max(160),
  })
  .superRefine((val, ctx) => {
    if (val.mediaType === 'image') {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(val.mimeType)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Only JPEG, PNG, and WEBP images are supported.' });
      }
      if (val.fileSizeBytes > 10 * 1024 * 1024) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fileSizeBytes'], message: 'Image size must be 10 MB or less.' });
      }
    } else {
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(val.mimeType)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mimeType'], message: 'Only MP4, WEBM, and MOV videos are supported.' });
      }
      if (val.fileSizeBytes > 50 * 1024 * 1024) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fileSizeBytes'], message: 'Video size must be 50 MB or less.' });
      }
    }
  });

export const phase3PropertySubmissionSchema = z
  .object({
    propertyId: z.string().uuid().nullable().optional(),
    draftId: z.string().uuid().nullable().optional(),
    saveAsDraft: z.boolean().default(false),
    wizardStep: z.number().int().min(1).max(9).default(9),
    categorySlug: z.enum([
      'residential-rent',
      'guesthouse-short-stay',
      'residential-buy',
      'land-buy',
      'commercial-rent',
      'commercial-buy',
    ]),
    propertyType: z.string().trim().min(2).max(60),
    listingType: z.enum(['rent', 'short_stay', 'buy']),
    title: z.string().trim().min(5, 'Title must be at least 5 characters').max(140),
    description: z.string().trim().min(20, 'Description must be at least 20 characters').max(4000),
    propertyCondition: z
      .enum(['new_build', 'excellent', 'good', 'needs_renovation', 'under_construction'])
      .default('good'),
    bedrooms: z.number().int().min(0).max(50).nullable().optional(),
    bathrooms: z.number().int().min(0).max(50).nullable().optional(),
    toilets: z.number().int().min(0).max(50).nullable().optional(),
    buildingSizeSqm: z.number().min(0).max(1_000_000).nullable().optional(),
    landSizeSqm: z.number().min(0).max(10_000_000).nullable().optional(),
    furnishedStatus: z
      .enum(['furnished', 'semi_furnished', 'unfurnished', 'not_applicable'])
      .default('unfurnished'),
    landDimensions: z.string().trim().max(120).optional(),
    zoningType: z
      .enum(['residential', 'commercial', 'mixed_use', 'agricultural', 'industrial'])
      .nullable()
      .optional(),
    landDocumentation: z
      .enum(['titre_foncier', 'land_certificate', 'customary_deed', 'allocation_letter', 'pending_title', 'other'])
      .nullable()
      .optional(),
    isNegotiable: z.boolean().optional(),
    readyForOccupation: z.boolean().nullable().optional(),
    yearBuilt: z.number().int().min(1900).max(2100).nullable().optional(),
    roadAccess: z.boolean().optional(),
    electricityAvailable: z.boolean().optional(),
    waterAvailable: z.boolean().optional(),
    pricePerPlotMinorUnits: z.number().int().min(0).nullable().optional(),
    commercialFloorAreaSqm: z.number().min(0).max(1_000_000).nullable().optional(),
    commercialParkingSpaces: z.number().int().min(0).max(1000).nullable().optional(),
    commercialFloorsCount: z.number().int().min(1).max(200).nullable().optional(),
    commercialAccessibility: z.string().trim().max(400).optional(),
    commercialPermittedUsage: z.string().trim().max(400).optional(),
    commercialFacilities: z.array(z.string().trim().max(60)).max(20).optional(),
    commercialLoadingBay: z.boolean().optional(),
    commercialThreePhasePower: z.boolean().optional(),
    guesthouseMaxGuests: z.number().int().min(1).max(200).nullable().optional(),
    guesthouseRoomsCount: z.number().int().min(1).max(200).nullable().optional(),
    countryCode: z.string().trim().min(2).max(4).default('CM'),
    regionCode: z.string().trim().min(2).max(10),
    division: z.string().trim().max(120).optional(),
    subdivision: z.string().trim().max(120).optional(),
    citySlug: z.string().trim().min(2).max(80),
    neighbourhood: z.string().trim().max(120).optional(),
    streetName: z.string().trim().max(160).optional(),
    address: z.string().trim().max(240).optional(),
    streetOrLandmark: z.string().trim().max(240).optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    locationVisibility: z.enum(['exact', 'approximate']).default('approximate'),
    locationPrecision: z.enum(['exact', 'approximate', 'city_only', 'missing']).optional(),
    coordinateSource: z
      .enum(['owner_pin', 'geocoded', 'admin_verified', 'city_centroid', 'none'])
      .optional(),
    priceMinorUnits: z.number().int().positive('Price must be a positive integer in XAF'),
    currency: z.enum(['XAF', 'XOF', 'NGN', 'KES', 'GHS', 'USD', 'EUR']).default('XAF'),
    rentalPeriod: z.enum(['daily', 'weekly', 'monthly', 'yearly']).nullable().optional(),
    amenities: z.array(z.string().trim().max(60)).max(30).default([]),
    additionalNotes: z.string().trim().max(2000).optional(),
    advertiserRole: z
      .enum(['individual_owner', 'independent_agent', 'agency_representative', 'guesthouse_operator'])
      .default('individual_owner'),
    agencyId: z.string().uuid().nullable().optional(),
    assignedAgentUserId: z.string().uuid().nullable().optional(),
    media: z.array(mediaDescriptorSchema).max(18).default([]),
    imageUrls: z.array(z.string().trim().url()).max(15).default([]),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .superRefine((val, ctx) => {
    const hasLat = val.latitude !== null && val.latitude !== undefined;
    const hasLng = val.longitude !== null && val.longitude !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Provide both latitude and longitude together.',
      });
    } else if (hasLat && hasLng && !isValidCoordinatePair(val.latitude, val.longitude)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Coordinates must be valid WGS84 coordinates (excluding 0, 0).',
      });
    }
    if (!val.saveAsDraft) {
      if ((val.categorySlug === 'residential-rent' || val.categorySlug === 'commercial-rent' || val.categorySlug === 'guesthouse-short-stay') && !val.rentalPeriod) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rentalPeriod'],
          message: 'Select a billing period (daily, weekly, monthly, or yearly).',
        });
      }
      if (val.categorySlug === 'land-buy' && (!val.landSizeSqm || val.landSizeSqm <= 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['landSizeSqm'],
          message: 'Land area in m² is required for land listings.',
        });
      }
      if (val.advertiserRole === 'agency_representative' && !val.agencyId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['agencyId'],
          message: 'Select the verified agency you represent.',
        });
      }
    }
  });

export const listingDraftSaveSchema = z.object({
  draftId: z.string().uuid().nullable().optional(),
  propertyId: z.string().uuid().nullable().optional(),
  agencyId: z.string().uuid().nullable().optional(),
  categorySlug: z
    .enum([
      'residential-rent',
      'guesthouse-short-stay',
      'residential-buy',
      'land-buy',
      'commercial-rent',
      'commercial-buy',
    ])
    .nullable()
    .optional(),
  wizardStep: z.number().int().min(1).max(9).default(1),
  titlePreview: z.string().trim().max(140).default('Untitled draft'),
  draftPayload: z.record(z.string(), z.unknown()),
});

export const ownerListingActionSchema = z.object({
  action: z.enum([
    'withdraw',
    'mark_unavailable',
    'mark_available',
    'mark_under_offer',
    'declare_sold',
    'reopen_available',
    'duplicate',
    'resubmit',
    'delete_draft',
    'assign_agent',
  ]),
  assignedAgentUserId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().max(300).optional(),
});

export const submitEnquirySchema = z.object({
  propertyId: z.string().uuid(),
  enquiryType: z.enum(['general', 'rental', 'purchase', 'viewing', 'guesthouse_request']),
  message: z.string().trim().min(10, 'Message must be at least 10 characters').max(2000),
});

export const submitReportSchema = z.object({
  propertyId: z.string().uuid(),
  reason: z.enum([
    'inaccurate_info',
    'suspected_fraud',
    'already_taken',
    'inappropriate_content',
    'duplicate_listing',
    'misleading_pricing',
    'wrong_location',
    'inaccurate_coordinates',
    'other',
  ]),
  details: z.string().trim().max(1000).optional(),
});

export const createCountrySchema = z.object({
  isoCode: z
    .string()
    .trim()
    .min(2)
    .max(3)
    .regex(/^[A-Z]{2,3}$/, 'ISO code must be uppercase 2-3 letters (e.g., CM, CI, SN)'),
  nameEn: z.string().trim().min(2).max(100),
  nameFr: z.string().trim().min(2).max(100),
  defaultCurrency: z.string().trim().min(3).max(4).default('XAF'),
  phoneDialCode: z.string().trim().min(2).max(8).default('+237'),
  isLaunchMarket: z.boolean().default(false),
});

export const createRegionSchema = z.object({
  countryCode: z.string().trim().min(2).max(3).default('CM'),
  code: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .regex(/^[A-Z0-9_-]+$/, 'Region code must be uppercase alphanumeric'),
  nameEn: z.string().trim().min(2).max(100),
  nameFr: z.string().trim().min(2).max(100),
});

export const createCitySchema = z.object({
  countryCode: z.string().trim().min(2).max(3).default('CM'),
  regionCode: z.string().trim().min(2).max(10),
  nameEn: z.string().trim().min(2).max(100),
  nameFr: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase kebab-case'),
  isMajorHub: z.boolean().default(false),
});

export const adminLocationCorrectionSchema = z
  .object({
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    locationPrecision: z.enum(['exact', 'approximate', 'city_only', 'missing']).optional(),
    locationVisibility: z.enum(['exact', 'approximate']).optional(),
    coordinateStatus: z.enum(['unverified', 'verified', 'invalid', 'missing', 'flagged']),
    countryCode: z.string().trim().min(2).max(4).optional(),
    regionCode: z.string().trim().min(2).max(10).optional(),
    division: z.string().trim().max(120).nullable().optional(),
    subdivision: z.string().trim().max(120).nullable().optional(),
    citySlug: z.string().trim().min(2).max(80).optional(),
    neighbourhood: z.string().trim().max(120).nullable().optional(),
    streetName: z.string().trim().max(160).nullable().optional(),
    streetOrLandmark: z.string().trim().max(240).nullable().optional(),
    notes: z.string().trim().min(4, 'Audit note (min 4 characters) is required').max(1000),
  })
  .superRefine((val, ctx) => {
    const hasLat = val.latitude !== null && val.latitude !== undefined;
    const hasLng = val.longitude !== null && val.longitude !== undefined;
    if (hasLat !== hasLng) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Provide both latitude and longitude together.',
      });
    } else if (hasLat && hasLng && !isValidCoordinatePair(val.latitude, val.longitude)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Coordinates must be valid WGS84 coordinates (excluding 0, 0).',
      });
    }
    if (val.coordinateStatus === 'verified' && (!hasLat || !hasLng)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['coordinateStatus'],
        message: 'Cannot verify coordinates when latitude/longitude are empty.',
      });
    }
  });

/**
 * Enforces the mandatory public visibility rules:
 * approved, published, active, or under_offer, available, non-deleted, and non-expired.
 */
export function isPubliclyVisibleProperty(
  property: Pick<
    PropertyListing,
    'moderationStatus' | 'availabilityStatus' | 'expiresAt' | 'deletedAt'
  >,
  now: Date = new Date(),
): boolean {
  if (property.deletedAt !== null) return false;
  if (
    property.moderationStatus !== 'approved' &&
    property.moderationStatus !== 'published' &&
    property.moderationStatus !== 'active' &&
    property.moderationStatus !== 'under_offer'
  ) {
    return false;
  }
  if (property.availabilityStatus !== 'available') return false;
  if (property.expiresAt) {
    const exp = new Date(property.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
      return false;
    }
  }
  return true;
}

/**
 * Detects whether an edit to an existing published/approved listing alters material
 * public fields and therefore must return the listing to pending_review.
 */
export function hasMaterialListingChanges(
  existing: {
    title: string;
    description: string;
    categorySlug: string;
    propertyType: string;
    listingType: string;
    priceMinorUnits: number;
    currency: string;
    rentalPeriod: string | null;
    regionCode: string;
    citySlug: string;
    neighbourhood: string | null;
    address: string | null;
    bedrooms: number | null;
    bathrooms: number | null;
    landSizeSqm: number | null;
    buildingSizeSqm: number | null;
    furnishedStatus: string;
    propertyCondition?: string;
    landDimensions?: string | null;
    zoningType?: string | null;
    landDocumentation?: string | null;
    streetOrLandmark?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  },
  next: {
    title: string;
    description: string;
    categorySlug: string;
    propertyType: string;
    listingType: string;
    priceMinorUnits: number;
    currency: string;
    rentalPeriod?: string | null;
    regionCode: string;
    citySlug: string;
    neighbourhood?: string | null;
    address?: string | null;
    bedrooms?: number | null;
    bathrooms?: number | null;
    landSizeSqm?: number | null;
    buildingSizeSqm?: number | null;
    furnishedStatus: string;
    propertyCondition?: string;
    landDimensions?: string | null;
    zoningType?: string | null;
    landDocumentation?: string | null;
    streetOrLandmark?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  },
): boolean {
  return (
    existing.title !== next.title ||
    existing.description !== next.description ||
    existing.categorySlug !== next.categorySlug ||
    existing.propertyType !== next.propertyType ||
    existing.listingType !== next.listingType ||
    existing.priceMinorUnits !== next.priceMinorUnits ||
    existing.currency !== next.currency ||
    (existing.rentalPeriod ?? null) !== (next.rentalPeriod ?? null) ||
    existing.regionCode !== next.regionCode ||
    existing.citySlug !== next.citySlug ||
    (existing.neighbourhood ?? null) !== (next.neighbourhood ?? null) ||
    (existing.address ?? null) !== (next.address ?? null) ||
    (existing.streetOrLandmark ?? null) !== (next.streetOrLandmark ?? null) ||
    (existing.latitude ?? null) !== (next.latitude ?? null) ||
    (existing.longitude ?? null) !== (next.longitude ?? null) ||
    (existing.bedrooms ?? null) !== (next.bedrooms ?? null) ||
    (existing.bathrooms ?? null) !== (next.bathrooms ?? null) ||
    (existing.landSizeSqm ?? null) !== (next.landSizeSqm ?? null) ||
    (existing.buildingSizeSqm ?? null) !== (next.buildingSizeSqm ?? null) ||
    existing.furnishedStatus !== next.furnishedStatus ||
    (existing.propertyCondition ?? 'good') !== (next.propertyCondition ?? 'good') ||
    (existing.landDimensions ?? null) !== (next.landDimensions ?? null) ||
    (existing.zoningType ?? null) !== (next.zoningType ?? null) ||
    (existing.landDocumentation ?? null) !== (next.landDocumentation ?? null)
  );
}

/**
 * Deterministic filter, sort, and paginate helper aligned with backend SQL rules.
 */
export function filterAndSortProperties(
  listings: readonly PropertyListing[],
  filters: PropertySearchFilters,
  options: { includeNonPublic?: boolean; now?: Date } = {},
): PaginatedPropertiesResult {
  const now = options.now ?? new Date();
  const page = Math.max(filters.page ?? 1, 1);
  const pageSize = Math.min(Math.max(filters.pageSize ?? 12, 1), 200);

  const cardConfig = filters.homeCard
    ? HOME_MARKETPLACE_CARDS.find((c) => c.id === filters.homeCard)
    : undefined;

  const keyword = normalizeGeoText(filters.keyword);
  const neighbourhoodFilter = normalizeGeoText(filters.neighbourhood);
  const divisionFilter = normalizeGeoText(filters.division);
  const subdivisionFilter = normalizeGeoText(filters.subdivision);

  const hasCenter = isValidCoordinatePair(filters.centerLat, filters.centerLng);
  const hasBounds =
    typeof filters.north === 'number' &&
    typeof filters.south === 'number' &&
    typeof filters.east === 'number' &&
    typeof filters.west === 'number' &&
    Number.isFinite(filters.north) &&
    Number.isFinite(filters.south) &&
    Number.isFinite(filters.east) &&
    Number.isFinite(filters.west);
  const hasRadius = hasCenter && typeof filters.radiusKm === 'number' && filters.radiusKm > 0;

  const filteredWithDistance: PropertyListing[] = [];

  for (const item of listings) {
    if (!options.includeNonPublic && !isPubliclyVisibleProperty(item, now)) {
      continue;
    }

    if (filters.featuredOnly && !item.featuredStatus) continue;

    if (cardConfig) {
      if (cardConfig.id === 'commercial') {
        if (item.categorySlug !== 'commercial-rent' && item.categorySlug !== 'commercial-buy') {
          continue;
        }
      } else if (cardConfig.categorySlug && item.categorySlug !== cardConfig.categorySlug) {
        continue;
      }
      if (
        cardConfig.defaultPropertyTypes &&
        cardConfig.defaultPropertyTypes.length > 0 &&
        !cardConfig.defaultPropertyTypes.includes(item.propertyType)
      ) {
        continue;
      }
    }

    if (filters.categorySlug && item.categorySlug !== filters.categorySlug) continue;
    if (filters.commercialTransactionMode === 'rent' && item.categorySlug !== 'commercial-rent') continue;
    if (filters.commercialTransactionMode === 'sale' && item.categorySlug !== 'commercial-buy') continue;
    if (filters.propertyType && item.propertyType !== filters.propertyType) continue;
    if (filters.listingType && item.listingType !== filters.listingType) continue;
    if (filters.regionCode && item.regionCode !== filters.regionCode) continue;
    if (filters.citySlug && item.citySlug !== filters.citySlug) continue;
    if (filters.rentalPeriod && item.rentalPeriod !== filters.rentalPeriod) continue;
    if (filters.availabilityStatus && item.availabilityStatus !== filters.availabilityStatus) {
      continue;
    }
    if (filters.furnishedStatus && item.furnishedStatus !== filters.furnishedStatus) {
      continue;
    }
    if (filters.propertyCondition && item.propertyCondition !== filters.propertyCondition) {
      continue;
    }
    if (filters.readyForOccupation === true && item.readyForOccupation !== true && item.saleDetails?.readyForOccupation !== true) {
      continue;
    }
    if (filters.titleDeedOnly === true) {
      const doc = item.landDocumentation ?? item.landSpec?.titleStatus;
      if (doc !== 'titre_foncier' && doc !== 'land_certificate' && !item.amenities.includes('land_title')) {
        continue;
      }
    }
    if (filters.verifiedOnly === true && !isVerifiedListingOrAdvertiser(item)) {
      continue;
    }
    if (divisionFilter && !normalizeGeoText(item.division).includes(divisionFilter)) {
      continue;
    }
    if (subdivisionFilter && !normalizeGeoText(item.subdivision).includes(subdivisionFilter)) {
      continue;
    }
    if (filters.sellerType === 'agency' && !item.agencyId) continue;
    if (filters.sellerType === 'owner' && item.agencyId) continue;

    if (typeof filters.minPrice === 'number' && item.priceMinorUnits < filters.minPrice) {
      continue;
    }
    if (typeof filters.maxPrice === 'number' && item.priceMinorUnits > filters.maxPrice) {
      continue;
    }
    if (
      typeof filters.minBedrooms === 'number' &&
      (item.bedrooms ?? 0) < filters.minBedrooms
    ) {
      continue;
    }
    if (
      typeof filters.minBathrooms === 'number' &&
      (item.bathrooms ?? 0) < filters.minBathrooms
    ) {
      continue;
    }
    if (
      typeof filters.minLandSizeSqm === 'number' &&
      (item.landSizeSqm ?? 0) < filters.minLandSizeSqm
    ) {
      continue;
    }
    if (
      typeof filters.maxLandSizeSqm === 'number' &&
      (item.landSizeSqm ?? Number.MAX_SAFE_INTEGER) > filters.maxLandSizeSqm
    ) {
      continue;
    }
    if (
      typeof filters.minBuildingSizeSqm === 'number' &&
      (item.buildingSizeSqm ?? item.commercialSpec?.floorAreaSqm ?? 0) < filters.minBuildingSizeSqm
    ) {
      continue;
    }
    if (
      typeof filters.maxBuildingSizeSqm === 'number' &&
      (item.buildingSizeSqm ?? item.commercialSpec?.floorAreaSqm ?? Number.MAX_SAFE_INTEGER) > filters.maxBuildingSizeSqm
    ) {
      continue;
    }
    if (
      typeof filters.guests === 'number' &&
      item.guesthouseMaxGuests !== null &&
      item.guesthouseMaxGuests < filters.guests
    ) {
      continue;
    }
    if (
      typeof filters.rooms === 'number' &&
      item.guesthouseRoomsCount !== null &&
      item.guesthouseRoomsCount < filters.rooms
    ) {
      continue;
    }
    if (filters.amenities && filters.amenities.length > 0) {
      const hasAll = filters.amenities.every((a) => item.amenities.includes(a));
      if (!hasAll) continue;
    }
    if (neighbourhoodFilter) {
      const n = normalizeGeoText(item.neighbourhood);
      if (!n.includes(neighbourhoodFilter)) continue;
    }
    if (keyword) {
      const haystack = normalizeGeoText(
        `${item.title} ${item.description} ${item.cityName} ${item.neighbourhood ?? ''} ${item.division ?? ''} ${item.subdivision ?? ''} ${item.propertyType}`,
      );
      if (!haystack.includes(keyword)) continue;
    }

    const itemHasCoords = isValidCoordinatePair(item.latitude, item.longitude);

    if (filters.hasCoordinatesOnly && !itemHasCoords) {
      continue;
    }

    if (hasBounds) {
      if (!itemHasCoords) continue;
      const within = isWithinBoundingBox(item.latitude as number, item.longitude as number, {
        north: filters.north as number,
        south: filters.south as number,
        east: filters.east as number,
        west: filters.west as number,
      });
      if (!within) continue;
    }

    let distanceKm: number | null = item.distanceKm ?? null;
    if (hasCenter && itemHasCoords) {
      distanceKm = calculateHaversineDistanceKm(
        filters.centerLat as number,
        filters.centerLng as number,
        item.latitude as number,
        item.longitude as number,
      );
    }

    if (hasRadius) {
      if (!itemHasCoords || distanceKm === null || distanceKm > (filters.radiusKm as number)) {
        continue;
      }
    }

    filteredWithDistance.push(
      distanceKm !== null && distanceKm !== undefined ? { ...item, distanceKm } : item,
    );
  }

  const sorted = [...filteredWithDistance].sort((a, b) => {
    if (filters.sort === 'nearest') {
      const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
      const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
    }
    if (filters.sort === 'price_asc') return a.priceMinorUnits - b.priceMinorUnits;
    if (filters.sort === 'price_desc') return b.priceMinorUnits - a.priceMinorUnits;
    if (filters.sort === 'most_viewed') return (b.viewCount ?? 0) - (a.viewCount ?? 0);
    if (filters.sort === 'featured') {
      if (a.featuredStatus !== b.featuredStatus) return a.featuredStatus ? -1 : 1;
    }
    const aTime = new Date(a.publishedAt ?? a.createdAt).getTime();
    const bTime = new Date(b.publishedAt ?? b.createdAt).getTime();
    return bTime - aTime;
  });

  const total = sorted.length;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const start = (page - 1) * pageSize;

  return {
    items: sorted.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}
