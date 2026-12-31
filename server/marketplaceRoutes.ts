import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchPlatformNotification } from './notificationService';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
} from '../shared/constants/cameroon';
import {
  CAMEROON_AMENITIES,
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
} from '../shared/constants/marketplace';
import {
  createCitySchema,
  createPropertyListingSchema,
  isPubliclyVisibleProperty,
  moderateListingSchema,
  propertySearchQuerySchema,
  submitEnquirySchema,
  submitReportSchema,
} from '../shared/validation/marketplace';
import type { AppRole } from '../shared/types/domain';
import type {
  CommercialSpecificationRecord,
  LandSpecificationRecord,
  PropertyListing,
  SaleDetailsRecord,
} from '../shared/types/marketplace';
import {
  calculateHaversineDistanceKm,
  isValidCoordinatePair,
  isWithinBoundingBox,
  resolveEffectiveCoordinateStatus,
  resolveEffectiveLocationPrecision,
  sanitizePublicPropertyLocation,
} from '../shared/geo/geospatial';
import { derivePublicTrustBadges } from '../shared/validation/trust';
import {
  FRIENDLY_SCHEMA_PENDING_MESSAGE,
  isMissingSchemaColumnError,
  isMissingSchemaTableError,
  isSchemaFeatureAvailable,
  markSchemaFeatureMissing,
  stripExtendedLocationColumns,
} from './schemaUtils';

export interface MarketplaceAuthRequest extends Request {
  authUserId?: string;
  authRoles?: AppRole[];
  schemaPending?: boolean;
}

interface RouteDeps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
}

export function mapSupabasePropertyRow(row: Record<string, unknown>): PropertyListing {
  const catRel = row.property_categories as { slug?: string } | null;
  const regRel = row.regions as { code?: string } | null;
  const cityRel = row.cities as { slug?: string; name_en?: string } | null;
  const countryRel = row.countries as { iso_code?: string } | null;
  const ownerRel = row.profiles as {
    id?: string;
    full_name?: string;
    primary_account_category?: string;
    verification_status?: string;
    created_at?: string;
  } | null;
  const agencyRel = row.agencies as {
    id?: string;
    name?: string;
    verification_status?: string;
  } | null;

  const imagesRaw = (row.property_images as Array<Record<string, unknown>> | null) ?? [];
  const amenitiesRaw = (row.property_amenities as Array<{ amenities?: { slug?: string } | null }> | null) ?? [];

  const saleRaw = Array.isArray(row.property_sale_details)
    ? (row.property_sale_details[0] as Record<string, unknown> | undefined)
    : (row.property_sale_details as Record<string, unknown> | null | undefined);
  const landRaw = Array.isArray(row.land_specifications)
    ? (row.land_specifications[0] as Record<string, unknown> | undefined)
    : (row.land_specifications as Record<string, unknown> | null | undefined);
  const commRaw = Array.isArray(row.commercial_specifications)
    ? (row.commercial_specifications[0] as Record<string, unknown> | undefined)
    : (row.commercial_specifications as Record<string, unknown> | null | undefined);

  const saleDetails: SaleDetailsRecord | null = saleRaw
    ? {
        propertyId: String(saleRaw.property_id ?? row.id),
        sellerType: (saleRaw.seller_type ?? 'individual_owner') as SaleDetailsRecord['sellerType'],
        yearBuilt: saleRaw.year_built !== null && saleRaw.year_built !== undefined ? Number(saleRaw.year_built) : null,
        readyForOccupation: Boolean(saleRaw.ready_for_occupation),
        isNegotiable: Boolean(saleRaw.is_negotiable),
        titleDeedAvailable: Boolean(saleRaw.title_deed_available),
        ownershipClaimType: saleRaw.ownership_claim_type ? String(saleRaw.ownership_claim_type) : null,
        legalDisclaimerNote: String(saleRaw.legal_disclaimer_note ?? ''),
      }
    : null;

  const landSpec: LandSpecificationRecord | null = landRaw
    ? {
        propertyId: String(landRaw.property_id ?? row.id),
        plotSizeSqm: landRaw.plot_size_sqm !== null && landRaw.plot_size_sqm !== undefined ? Number(landRaw.plot_size_sqm) : null,
        plotSizeHectares:
          landRaw.plot_size_hectares !== null && landRaw.plot_size_hectares !== undefined
            ? Number(landRaw.plot_size_hectares)
            : null,
        dimensionsLabel: landRaw.dimensions_label ? String(landRaw.dimensions_label) : null,
        roadAccess: Boolean(landRaw.road_access),
        electricityAvailable: Boolean(landRaw.electricity_available),
        waterAvailable: Boolean(landRaw.water_available),
        zoningClassification: (landRaw.zoning_classification ?? null) as LandSpecificationRecord['zoningClassification'],
        titleStatus: (landRaw.title_status ?? null) as LandSpecificationRecord['titleStatus'],
        isNegotiable: Boolean(landRaw.is_negotiable),
        pricePerPlotMinorUnits:
          landRaw.price_per_plot_minor_units !== null && landRaw.price_per_plot_minor_units !== undefined
            ? Number(landRaw.price_per_plot_minor_units)
            : null,
        pricePerSqmMinorUnits:
          landRaw.price_per_sqm_minor_units !== null && landRaw.price_per_sqm_minor_units !== undefined
            ? Number(landRaw.price_per_sqm_minor_units)
            : null,
        sellerClaimDisclaimer: String(landRaw.seller_claim_disclaimer ?? ''),
      }
    : null;

  const commercialSpec: CommercialSpecificationRecord | null = commRaw
    ? {
        propertyId: String(commRaw.property_id ?? row.id),
        commercialSubtype: (commRaw.commercial_subtype ?? 'office') as CommercialSpecificationRecord['commercialSubtype'],
        transactionMode: (commRaw.transaction_mode ?? 'rent') as CommercialSpecificationRecord['transactionMode'],
        floorAreaSqm:
          commRaw.floor_area_sqm !== null && commRaw.floor_area_sqm !== undefined
            ? Number(commRaw.floor_area_sqm)
            : null,
        parkingSpaces: Number(commRaw.parking_spaces ?? 0),
        floorsCount: Number(commRaw.floors_count ?? 1),
        accessibilityNotes: commRaw.accessibility_notes ? String(commRaw.accessibility_notes) : null,
        permittedUsage: commRaw.permitted_usage ? String(commRaw.permitted_usage) : null,
        facilities: Array.isArray(commRaw.facilities) ? commRaw.facilities.map(String) : [],
        loadingBay: Boolean(commRaw.loading_bay),
        threePhasePower: Boolean(commRaw.three_phase_power),
      }
    : null;

  return {
    id: String(row.id),
    ownerId: String(row.owner_user_id),
    agencyId: row.agency_id ? String(row.agency_id) : null,
    assignedAgentUserId: row.assigned_agent_user_id ? String(row.assigned_agent_user_id) : null,
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    categorySlug: (catRel?.slug ?? 'residential-rent') as PropertyListing['categorySlug'],
    propertyType: String(row.property_type ?? 'house'),
    listingType: (row.listing_type ?? 'rent') as PropertyListing['listingType'],
    priceMinorUnits: Number(row.price_minor_units ?? 0),
    currency: (row.currency_code ?? 'XAF') as PropertyListing['currency'],
    rentalPeriod: (row.rental_period ?? null) as PropertyListing['rentalPeriod'],
    countryCode: countryRel?.iso_code ?? 'CM',
    regionCode: regRel?.code ?? 'CE',
    division: row.division ? String(row.division) : null,
    subdivision: row.subdivision ? String(row.subdivision) : null,
    citySlug: cityRel?.slug ?? 'yaounde',
    cityName: cityRel?.name_en ?? 'Yaounde',
    neighbourhood: row.neighbourhood ? String(row.neighbourhood) : null,
    streetName: row.street_name ? String(row.street_name) : null,
    address: row.address ? String(row.address) : null,
    streetOrLandmark: row.street_or_landmark ? String(row.street_or_landmark) : null,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    locationPrecision: (row.location_precision ??
      (row.latitude !== null && row.latitude !== undefined ? 'approximate' : 'missing')) as PropertyListing['locationPrecision'],
    locationVisibility: (row.location_visibility ?? 'approximate') as PropertyListing['locationVisibility'],
    coordinateStatus: (row.coordinate_status ??
      (row.latitude !== null && row.latitude !== undefined ? 'unverified' : 'missing')) as PropertyListing['coordinateStatus'],
    coordinateSource: (row.coordinate_source ??
      (row.latitude !== null && row.latitude !== undefined ? 'owner_pin' : 'none')) as PropertyListing['coordinateSource'],
    locationVerifiedAt: row.location_verified_at ? String(row.location_verified_at) : null,
    bedrooms: row.bedrooms !== null && row.bedrooms !== undefined ? Number(row.bedrooms) : null,
    bathrooms: row.bathrooms !== null && row.bathrooms !== undefined ? Number(row.bathrooms) : null,
    toilets: row.toilets !== null && row.toilets !== undefined ? Number(row.toilets) : null,
    landSizeSqm: row.land_size_sqm !== null && row.land_size_sqm !== undefined ? Number(row.land_size_sqm) : null,
    buildingSizeSqm:
      row.building_size_sqm !== null && row.building_size_sqm !== undefined ? Number(row.building_size_sqm) : null,
    furnishedStatus: (row.furnished_status ?? 'unfurnished') as PropertyListing['furnishedStatus'],
    propertyCondition: (row.property_condition ?? 'good') as PropertyListing['propertyCondition'],
    advertiserRole: (row.advertiser_role ?? 'individual_owner') as PropertyListing['advertiserRole'],
    landDimensions: row.land_dimensions ? String(row.land_dimensions) : null,
    zoningType: (row.zoning_type ?? null) as PropertyListing['zoningType'],
    landDocumentation: (row.land_documentation ?? null) as PropertyListing['landDocumentation'],
    additionalNotes: row.additional_notes ? String(row.additional_notes) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    moderationNotes: row.moderation_notes ? String(row.moderation_notes) : null,
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    wizardStep: row.wizard_step ? Number(row.wizard_step) : 1,
    viewCount: row.view_count !== null && row.view_count !== undefined ? Number(row.view_count) : 0,
    isNegotiable: Boolean(row.is_negotiable ?? saleDetails?.isNegotiable ?? landSpec?.isNegotiable),
    pricePerSqmMinorUnits:
      row.price_per_sqm_minor_units !== null && row.price_per_sqm_minor_units !== undefined
        ? Number(row.price_per_sqm_minor_units)
        : landSpec?.pricePerSqmMinorUnits ?? null,
    readyForOccupation:
      row.ready_for_occupation !== null && row.ready_for_occupation !== undefined
        ? Boolean(row.ready_for_occupation)
        : saleDetails?.readyForOccupation ?? null,
    soldDeclaredAt: row.sold_declared_at ? String(row.sold_declared_at) : null,
    saleDetails,
    landSpec,
    commercialSpec,
    amenities: amenitiesRaw.map((a) => a.amenities?.slug).filter((s): s is string => Boolean(s)),
    availabilityStatus: (row.availability_status ?? 'available') as PropertyListing['availabilityStatus'],
    moderationStatus: (row.moderation_status ?? 'pending_review') as PropertyListing['moderationStatus'],
    featuredStatus: Boolean(row.featured_status),
    propertyVerificationStatus: (row.property_verification_status ?? 'NOT_SUBMITTED') as PropertyListing['propertyVerificationStatus'],
    propertyVerificationScope: (row.property_verification_scope ?? 'none') as PropertyListing['propertyVerificationScope'],
    propertyVerifiedAt: row.property_verified_at ? String(row.property_verified_at) : null,
    trustBadges: derivePublicTrustBadges({
      identityVerified: ownerRel?.verification_status === 'verified',
      agencyVerified: agencyRel?.verification_status === 'verified',
      moderationStatus: row.moderation_status ? String(row.moderation_status) : null,
      propertyVerificationStatus: row.property_verification_status ? String(row.property_verification_status) : null,
      ownerCreatedAt: ownerRel?.created_at ? String(ownerRel.created_at) : null,
    }),
    guesthouseMaxGuests:
      row.guesthouse_max_guests !== null && row.guesthouse_max_guests !== undefined
        ? Number(row.guesthouse_max_guests)
        : null,
    guesthouseRoomsCount:
      row.guesthouse_rooms_count !== null && row.guesthouse_rooms_count !== undefined
        ? Number(row.guesthouse_rooms_count)
        : null,
    images: imagesRaw
      .map((img) => ({
        id: String(img.id),
        propertyId: String(img.property_id ?? row.id),
        storagePath: String(img.storage_path ?? ''),
        publicUrl: img.public_url ? String(img.public_url) : null,
        caption: img.caption ? String(img.caption) : null,
        isCover: Boolean(img.is_cover),
        sortOrder: Number(img.sort_order ?? 0),
        mediaType: (img.media_type ?? 'image') as 'image' | 'video',
        storageBucket: (img.storage_bucket ?? 'property-images') as 'property-images' | 'property-videos',
        mimeType: img.mime_type ? String(img.mime_type) : null,
        fileSizeBytes: img.file_size_bytes !== null && img.file_size_bytes !== undefined ? Number(img.file_size_bytes) : null,
        width: img.width !== null && img.width !== undefined ? Number(img.width) : null,
        height: img.height !== null && img.height !== undefined ? Number(img.height) : null,
        durationSeconds:
          img.duration_seconds !== null && img.duration_seconds !== undefined
            ? Number(img.duration_seconds)
            : null,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder),
    advertiser: ownerRel
      ? {
          id: String(ownerRel.id ?? row.owner_user_id),
          fullName: String(ownerRel.full_name ?? 'Verified Member'),
          accountCategory: String(ownerRel.primary_account_category ?? 'property_owner'),
          verificationStatus: (ownerRel.verification_status ?? 'unverified') as NonNullable<
            PropertyListing['advertiser']
          >['verificationStatus'],
          memberSince: ownerRel.created_at ? String(ownerRel.created_at) : null,
          agencyId: agencyRel?.id ? String(agencyRel.id) : null,
          agencyName: agencyRel?.name ? String(agencyRel.name) : null,
          agencyVerificationStatus: (agencyRel?.verification_status ?? null) as NonNullable<
            PropertyListing['advertiser']
          >['agencyVerificationStatus'],
        }
      : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    publishedAt: row.published_at ? String(row.published_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

export async function resolvePropertySignedMedia(
  serviceClient: SupabaseClient,
  listing: PropertyListing,
): Promise<PropertyListing> {
  if (!listing.images || listing.images.length === 0) return listing;
  const resolvedImages = await Promise.all(
    listing.images.map(async (img) => {
      if (!img.storagePath || img.storagePath.startsWith('http://') || img.storagePath.startsWith('https://')) {
        return img;
      }
      const bucket = img.storageBucket ?? (img.mediaType === 'video' ? 'property-videos' : 'property-images');
      const { data } = await serviceClient.storage.from(bucket).createSignedUrl(img.storagePath, 3600);
      return {
        ...img,
        publicUrl: data?.signedUrl ?? img.publicUrl,
      };
    }),
  );
  return { ...listing, images: resolvedImages };
}

export const PROPERTY_SELECT_QUERY = `
  id, owner_user_id, agency_id, assigned_agent_user_id, title, description, property_type, listing_type,
  property_condition, advertiser_role, land_dimensions, zoning_type, land_documentation,
  additional_notes, rejection_reason, moderation_notes, submitted_at, wizard_step,
  view_count, is_negotiable, price_per_sqm_minor_units, ready_for_occupation, sold_declared_at,
  price_minor_units, currency_code, rental_period, neighbourhood, address, street_or_landmark,
  latitude, longitude, location_precision, location_visibility, coordinate_status, coordinate_source, location_verified_at,
  bedrooms, bathrooms, toilets, land_size_sqm, building_size_sqm,
  furnished_status, availability_status, moderation_status, featured_status,
  property_verification_status, property_verification_scope, property_verified_at,
  guesthouse_max_guests, guesthouse_rooms_count, created_at, updated_at,
  published_at, expires_at, deleted_at,
  property_categories(slug),
  countries(iso_code),
  regions(code),
  cities(slug, name_en),
  profiles!properties_owner_user_id_fkey(id, full_name, primary_account_category, verification_status, created_at),
  agencies(id, name, verification_status),
  property_images(id, property_id, storage_path, public_url, caption, is_cover, sort_order, media_type, storage_bucket, mime_type, file_size_bytes, width, height, duration_seconds),
  property_amenities(amenities(slug)),
  property_sale_details(*),
  land_specifications(*),
  commercial_specifications(*)
`;

export const PROPERTY_SELECT_QUERY_EXTENDED = `
  id, owner_user_id, agency_id, assigned_agent_user_id, title, description, property_type, listing_type,
  property_condition, advertiser_role, land_dimensions, zoning_type, land_documentation,
  additional_notes, rejection_reason, moderation_notes, submitted_at, wizard_step,
  view_count, is_negotiable, price_per_sqm_minor_units, ready_for_occupation, sold_declared_at,
  price_minor_units, currency_code, rental_period, division, subdivision, neighbourhood, street_name, address, street_or_landmark,
  latitude, longitude, location_precision, location_visibility, coordinate_status, coordinate_source, location_verified_at,
  bedrooms, bathrooms, toilets, land_size_sqm, building_size_sqm,
  furnished_status, availability_status, moderation_status, featured_status,
  property_verification_status, property_verification_scope, property_verified_at,
  guesthouse_max_guests, guesthouse_rooms_count, created_at, updated_at,
  published_at, expires_at, deleted_at,
  property_categories(slug),
  countries(iso_code),
  regions(code),
  cities(slug, name_en),
  profiles!properties_owner_user_id_fkey(id, full_name, primary_account_category, verification_status, created_at),
  agencies(id, name, verification_status),
  property_images(id, property_id, storage_path, public_url, caption, is_cover, sort_order, media_type, storage_bucket, mime_type, file_size_bytes, width, height, duration_seconds),
  property_amenities(amenities(slug)),
  property_sale_details(*),
  land_specifications(*),
  commercial_specifications(*)
`;

export function getPropertySelectQuery(useExtended: boolean): string {
  return useExtended ? PROPERTY_SELECT_QUERY_EXTENDED : PROPERTY_SELECT_QUERY;
}

function logListingDiagnostic(payload: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'production' || process.env.VITEST) return;
  console.info('[RENTCAM:DEV:LISTINGS]', JSON.stringify(payload));
}

export async function executePropertyQueryWithExtendedFallback<T extends { error: unknown }>(
  run: (useExtended: boolean) => PromiseLike<T>,
  onMeta?: (meta: { usedExtended: boolean; fallbackTriggered: boolean }) => void,
): Promise<T> {
  const tryExtended = isSchemaFeatureAvailable('properties_location_0023');
  const firstResult = await run(tryExtended);
  if (tryExtended && firstResult.error && isMissingSchemaColumnError(firstResult.error)) {
    markSchemaFeatureMissing('properties_location_0023');
    onMeta?.({ usedExtended: false, fallbackTriggered: true });
    return await run(false);
  }
  onMeta?.({ usedExtended: tryExtended, fallbackTriggered: false });
  return firstResult;
}

export function createMarketplaceRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: RouteDeps) {
  const router = Router();

  router.get('/marketplace/categories', (_req, res) => {
    res.json({
      homeCards: HOME_MARKETPLACE_CARDS,
      subcategories: PROPERTY_SUBCATEGORIES_BY_CATEGORY,
      amenities: CAMEROON_AMENITIES,
      popularLocations: POPULAR_CAMEROON_LOCATIONS,
      regions: CAMEROON_REGIONS,
      cities: CAMEROON_CITIES,
    });
  });

  // Public paginated search & discovery (strictly approved/published/active/under_offer + available + non-expired)
  router.get('/marketplace/properties', async (req, res) => {
    const rawAmenities =
      typeof req.query.amenities === 'string' && req.query.amenities.length > 0
        ? req.query.amenities.split(',').map((s) => s.trim())
        : undefined;

    const parsed = propertySearchQuerySchema.safeParse({
      ...req.query,
      amenities: rawAmenities,
    });

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search parameters.' });
      return;
    }

    const filters = parsed.data;
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({
        items: [],
        total: 0,
        page: filters.page,
        pageSize: filters.pageSize,
        totalPages: 1,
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

      const hasCenter = isValidCoordinatePair(filters.centerLat, filters.centerLng);
      const hasBounds =
        typeof filters.north === 'number' &&
        typeof filters.south === 'number' &&
        typeof filters.east === 'number' &&
        typeof filters.west === 'number';
      const hasRadius = hasCenter && typeof filters.radiusKm === 'number' && filters.radiusKm > 0;
      const needsPostSanitizeGeoFilter =
        hasBounds ||
        hasRadius ||
        Boolean(filters.hasCoordinatesOnly) ||
        Boolean(filters.verifiedOnly) ||
        filters.sort === 'nearest';

      const start = (filters.page - 1) * filters.pageSize;
      const end = start + filters.pageSize - 1;

      let queryMeta = { usedExtended: true, fallbackTriggered: false };
      const { data, error, count } = await executePropertyQueryWithExtendedFallback(
        (useExtended) => {
          let query = serviceClient
            .from('properties')
            .select(getPropertySelectQuery(useExtended), {
              count: 'exact',
            })
            .is('deleted_at', null)
            .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
            .eq('availability_status', 'available')
            .or(`expires_at.is.null,expires_at.gt.${nowIso}`);

        if (filters.featuredOnly) {
          query = query.eq('featured_status', true);
        }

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
        if (filters.sellerType === 'agency') {
          query = query.not('agency_id', 'is', null);
        } else if (filters.sellerType === 'owner') {
          query = query.is('agency_id', null);
        }
        if (typeof filters.minPrice === 'number') query = query.gte('price_minor_units', filters.minPrice);
        if (typeof filters.maxPrice === 'number') query = query.lte('price_minor_units', filters.maxPrice);
        if (typeof filters.minBedrooms === 'number') query = query.gte('bedrooms', filters.minBedrooms);
        if (typeof filters.minBathrooms === 'number') query = query.gte('bathrooms', filters.minBathrooms);
        if (typeof filters.minLandSizeSqm === 'number') query = query.gte('land_size_sqm', filters.minLandSizeSqm);
        if (typeof filters.maxLandSizeSqm === 'number') query = query.lte('land_size_sqm', filters.maxLandSizeSqm);
        if (typeof filters.minBuildingSizeSqm === 'number') query = query.gte('building_size_sqm', filters.minBuildingSizeSqm);
        if (typeof filters.maxBuildingSizeSqm === 'number') query = query.lte('building_size_sqm', filters.maxBuildingSizeSqm);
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
          const cleanNeighbourhood = filters.neighbourhood.replace(/[%_]/g, '');
          query = query.ilike('neighbourhood', `%${cleanNeighbourhood}%`);
        }

        if (filters.keyword) {
          const cleanKw = filters.keyword.replace(/[,%()]/g, ' ').trim();
          if (cleanKw) {
            query = query.or(`title.ilike.%${cleanKw}%,description.ilike.%${cleanKw}%,neighbourhood.ilike.%${cleanKw}%`);
          }
        }

        if (filters.sort === 'price_asc') {
          query = query.order('price_minor_units', { ascending: true });
        } else if (filters.sort === 'price_desc') {
          query = query.order('price_minor_units', { ascending: false });
        } else if (filters.sort === 'most_viewed') {
          query = query.order('view_count', { ascending: false }).order('published_at', { ascending: false });
        } else if (filters.sort === 'featured') {
          query = query.order('featured_status', { ascending: false }).order('published_at', { ascending: false });
        } else {
          query = query.order('published_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
        }

        return needsPostSanitizeGeoFilter ? query.range(0, 499) : query.range(start, end);
      }, (meta) => { queryMeta = meta; });

      if (error) {
        logListingDiagnostic({
          route: 'GET /api/marketplace/properties',
          status: isMissingSchemaTableError(error) ? 200 : 500,
          ...queryMeta,
          appliedFilters: {
            categorySlug: filters.categorySlug ?? null,
            homeCard: filters.homeCard ?? null,
            citySlug: filters.citySlug ?? null,
            featuredOnly: Boolean(filters.featuredOnly),
            page: filters.page,
            pageSize: filters.pageSize,
            sort: filters.sort,
          },
          dbRowCount: 0,
          returnedCount: 0,
          propertyIds: [],
          errorCode: (error as { code?: string }).code ?? null,
          errorMessage: error.message,
        });
        if (isMissingSchemaTableError(error)) {
          res.json({
            items: [],
            total: 0,
            page: filters.page,
            pageSize: filters.pageSize,
            totalPages: 1,
            schemaPending: true,
            message: error.message,
          });
          return;
        }
        res.status(500).json({ error: error.message });
        return;
      }

      let mapped = ((data ?? []) as unknown as Array<Record<string, unknown>>)
        .map((row) => mapSupabasePropertyRow(row))
        .filter((item) => isPubliclyVisibleProperty(item))
        .map((item) => sanitizePublicPropertyLocation(item));

      if (filters.amenities && filters.amenities.length > 0) {
        mapped = mapped.filter((p) => filters.amenities!.every((a) => p.amenities.includes(a)));
      }
      if (filters.verifiedOnly === true) {
        mapped = mapped.filter(
          (p) =>
            p.propertyVerificationStatus === 'VERIFIED' ||
            p.advertiser?.verificationStatus === 'verified' ||
            p.advertiser?.agencyVerificationStatus === 'verified',
        );
      }

      if (hasCenter) {
        mapped = mapped.map((item) => {
          if (!isValidCoordinatePair(item.latitude, item.longitude)) {
            return { ...item, distanceKm: null };
          }
          return {
            ...item,
            distanceKm: calculateHaversineDistanceKm(
              filters.centerLat as number,
              filters.centerLng as number,
              item.latitude as number,
              item.longitude as number,
            ),
          };
        });
      }

      if (needsPostSanitizeGeoFilter) {
        if (filters.hasCoordinatesOnly) {
          mapped = mapped.filter((item) => isValidCoordinatePair(item.latitude, item.longitude));
        }
        if (hasBounds) {
          mapped = mapped.filter(
            (item) =>
              isValidCoordinatePair(item.latitude, item.longitude) &&
              isWithinBoundingBox(item.latitude as number, item.longitude as number, {
                north: filters.north as number,
                south: filters.south as number,
                east: filters.east as number,
                west: filters.west as number,
              }),
          );
        }
        if (hasRadius) {
          mapped = mapped.filter(
            (item) => typeof item.distanceKm === 'number' && item.distanceKm <= (filters.radiusKm as number),
          );
        }
        if (filters.sort === 'nearest') {
          mapped = [...mapped].sort((a, b) => {
            const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
            const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
            return da - db;
          });
        }

        const total = mapped.length;
        const pageItems = mapped.slice(start, start + filters.pageSize);
        const withMedia = await Promise.all(
          pageItems.map((item) => resolvePropertySignedMedia(serviceClient, item)),
        );

        res.json({
          items: withMedia,
          total,
          page: filters.page,
          pageSize: filters.pageSize,
          totalPages: Math.max(Math.ceil(total / filters.pageSize), 1),
          source: 'supabase',
        });
        return;
      }

      mapped = await Promise.all(
        mapped.map((item) => resolvePropertySignedMedia(serviceClient, item)),
      );

      const total = count ?? mapped.length;
      logListingDiagnostic({
        route: 'GET /api/marketplace/properties',
        status: 200,
        ...queryMeta,
        appliedFilters: {
          categorySlug: filters.categorySlug ?? null,
          homeCard: filters.homeCard ?? null,
          citySlug: filters.citySlug ?? null,
          featuredOnly: Boolean(filters.featuredOnly),
          page: filters.page,
          pageSize: filters.pageSize,
          sort: filters.sort,
        },
        dbRowCount: data?.length ?? 0,
        returnedCount: mapped.length,
        propertyIds: mapped.map((item) => item.id),
      });
      res.json({
        items: mapped,
        total,
        page: filters.page,
        pageSize: filters.pageSize,
        totalPages: Math.max(Math.ceil(total / filters.pageSize), 1),
        source: 'supabase',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed.' });
    }
  });

  // Public single property detail + seller's other listings + similar listings
  router.get('/marketplace/properties/:id', async (req, res) => {
    const propertyId = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({ error: 'Invalid property UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(404).json({ error: 'Property not found.' });
      return;
    }

    let detailMeta = { usedExtended: true, fallbackTriggered: false };
    const { data, error } = await executePropertyQueryWithExtendedFallback(
      (useExtended) =>
        serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .eq('id', propertyId)
          .maybeSingle(),
      (meta) => { detailMeta = meta; },
    );

    if (error) {
      logListingDiagnostic({
        route: 'GET /api/marketplace/properties/:id',
        propertyId,
        status: isMissingSchemaTableError(error) ? 404 : 500,
        ...detailMeta,
        errorCode: (error as { code?: string }).code ?? null,
        errorMessage: error.message,
      });
      if (isMissingSchemaTableError(error)) {
        res.status(404).json({ error: 'Property not found.' });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    if (!data) {
      logListingDiagnostic({
        route: 'GET /api/marketplace/properties/:id',
        propertyId,
        status: 404,
        ...detailMeta,
        dbRowCount: 0,
      });
      res.status(404).json({ error: 'Property not found.' });
      return;
    }

    const mapped = mapSupabasePropertyRow(data as unknown as Record<string, unknown>);
    if (!isPubliclyVisibleProperty(mapped)) {
      logListingDiagnostic({
        route: 'GET /api/marketplace/properties/:id',
        propertyId,
        status: 404,
        ...detailMeta,
        dbRowCount: 1,
        moderationStatus: mapped.moderationStatus,
        availabilityStatus: mapped.availabilityStatus,
        deleted: mapped.deletedAt !== null,
        reason: 'not_publicly_visible',
      });
      res.status(404).json({ error: 'Listing is not publicly available.' });
      return;
    }
    logListingDiagnostic({
      route: 'GET /api/marketplace/properties/:id',
      propertyId,
      status: 200,
      ...detailMeta,
      dbRowCount: 1,
      moderationStatus: mapped.moderationStatus,
      availabilityStatus: mapped.availabilityStatus,
    });

    const nowIso = new Date().toISOString();
    const [{ count: docsCount }, sameSellerRes, similarRes] = await Promise.all([
      serviceClient
        .from('property_documents')
        .select('id', { count: 'exact', head: true })
        .eq('property_id', propertyId)
        .is('deleted_at', null),
      executePropertyQueryWithExtendedFallback((useExtended) =>
        serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .is('deleted_at', null)
          .neq('id', propertyId)
          .eq('owner_user_id', mapped.ownerId)
          .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
          .eq('availability_status', 'available')
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .order('published_at', { ascending: false })
          .limit(4),
      ),
      executePropertyQueryWithExtendedFallback((useExtended) =>
        serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .is('deleted_at', null)
          .neq('id', propertyId)
          .eq('listing_type', mapped.listingType)
          .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
          .eq('availability_status', 'available')
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .order('featured_status', { ascending: false })
          .limit(4),
      ),
    ]);

    mapped.documentsCount = docsCount ?? 0;

    const [withSignedMedia, sameSellerProperties, similarProperties] = await Promise.all([
      resolvePropertySignedMedia(serviceClient, sanitizePublicPropertyLocation(mapped)),
      Promise.all(
        ((sameSellerRes.data ?? []) as unknown as Array<Record<string, unknown>>)
          .map((r) => mapSupabasePropertyRow(r))
          .filter((p) => isPubliclyVisibleProperty(p))
          .map((p) => resolvePropertySignedMedia(serviceClient, sanitizePublicPropertyLocation(p))),
      ),
      Promise.all(
        ((similarRes.data ?? []) as unknown as Array<Record<string, unknown>>)
          .map((r) => mapSupabasePropertyRow(r))
          .filter((p) => isPubliclyVisibleProperty(p))
          .map((p) => resolvePropertySignedMedia(serviceClient, sanitizePublicPropertyLocation(p))),
      ),
    ]);

    res.json({
      property: withSignedMedia,
      sameSellerProperties,
      similarProperties,
    });
  });

  // Public view counter increment for approved visible properties
  router.post('/marketplace/properties/:id/view', async (req, res) => {
    const propertyId = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({ error: 'Invalid property UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({ ok: true, viewCount: 0 });
      return;
    }

    const { data, error } = await serviceClient.rpc('increment_property_view_count', {
      target_property_id: propertyId,
    });

    if (error) {
      res.json({ ok: false, viewCount: 0 });
      return;
    }

    res.json({ ok: true, viewCount: Number(data ?? 0) });
  });

  // Authenticated property submission (forces pending_review & featured_status = false)
  router.post('/marketplace/properties', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = createPropertyListingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid listing payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const payload = parsed.data;

    if (payload.agencyId) {
      const { data: member } = await serviceClient
        .from('agency_members')
        .select('id')
        .eq('agency_id', payload.agencyId)
        .eq('user_id', req.authUserId)
        .eq('status', 'active')
        .is('deleted_at', null)
        .maybeSingle();

      if (!member) {
        res.status(403).json({ error: 'Forbidden: you are not an active member of this agency.' });
        return;
      }
    }

    const [{ data: catRow }, { data: cmRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
      serviceClient.from('property_categories').select('id').eq('slug', payload.categorySlug).maybeSingle(),
      serviceClient.from('countries').select('id').eq('iso_code', 'CM').maybeSingle(),
      serviceClient.from('regions').select('id').eq('code', payload.regionCode).maybeSingle(),
      serviceClient.from('cities').select('id').eq('slug', payload.citySlug).maybeSingle(),
    ]);

    if (!catRow || !cmRow || !regRow || !cityRow) {
      res.status(400).json({ error: 'Invalid category, region, or city reference.' });
      return;
    }

    const insertPayload: Record<string, unknown> = {
      owner_user_id: req.authUserId,
      agency_id: payload.agencyId ?? null,
      category_id: catRow.id,
      country_id: cmRow.id,
      region_id: regRow.id,
      city_id: cityRow.id,
      title: payload.title,
      description: payload.description,
      property_type: payload.propertyType,
      listing_type: payload.listingType,
      price_minor_units: payload.priceMinorUnits,
      currency_code: payload.currency,
      rental_period: payload.rentalPeriod ?? null,
      division: payload.division ?? null,
      subdivision: payload.subdivision ?? null,
      neighbourhood: payload.neighbourhood ?? null,
      street_name: payload.streetName ?? null,
      address: payload.address ?? null,
      street_or_landmark: payload.streetOrLandmark ?? null,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      location_visibility: payload.locationVisibility,
      location_precision: resolveEffectiveLocationPrecision(
        payload.latitude,
        payload.longitude,
        payload.locationVisibility,
      ),
      coordinate_status: resolveEffectiveCoordinateStatus(payload.latitude, payload.longitude),
      coordinate_source:
        payload.coordinateSource ??
        (payload.latitude !== null && payload.latitude !== undefined ? 'owner_pin' : 'none'),
      bedrooms: payload.bedrooms ?? null,
      bathrooms: payload.bathrooms ?? null,
      toilets: payload.toilets ?? null,
      land_size_sqm: payload.landSizeSqm ?? null,
      building_size_sqm: payload.buildingSizeSqm ?? null,
      furnished_status: payload.furnishedStatus,
      availability_status: 'available',
      moderation_status: 'pending_review',
      featured_status: false,
      guesthouse_max_guests: payload.guesthouseMaxGuests ?? null,
      guesthouse_rooms_count: payload.guesthouseRoomsCount ?? null,
    };

    const { data: inserted, error } = await executePropertyQueryWithExtendedFallback((useExtended) =>
      serviceClient
        .from('properties')
        .insert(useExtended ? insertPayload : stripExtendedLocationColumns(insertPayload))
        .select('id, moderation_status')
        .single(),
    );

    if (error || !inserted) {
      res.status(400).json({ error: error?.message ?? 'Failed to submit listing.' });
      return;
    }

    if (payload.imageUrls.length > 0) {
      await serviceClient.from('property_images').insert(
        payload.imageUrls.map((url, idx) => ({
          property_id: inserted.id,
          storage_path: url,
          public_url: url,
          is_cover: idx === 0,
          sort_order: idx,
        })),
      );
    }

    if (payload.amenities.length > 0) {
      const { data: amenityRows } = await serviceClient
        .from('amenities')
        .select('id, slug')
        .in('slug', payload.amenities);

      if (amenityRows && amenityRows.length > 0) {
        await serviceClient.from('property_amenities').insert(
          amenityRows.map((a) => ({ property_id: inserted.id, amenity_id: a.id })),
        );
      }
    }

    res.status(201).json({
      id: inserted.id,
      moderationStatus: inserted.moderation_status,
    });
  });

  // Saved Properties (Authenticated only)
  router.get('/marketplace/saved', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ items: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const { data, error } = await serviceClient
      .from('saved_properties')
      .select(`property_id, created_at, properties(${PROPERTY_SELECT_QUERY})`)
      .eq('user_id', req.authUserId)
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ items: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const items = (data ?? [])
      .map((row) => {
        const prop = row.properties as unknown as Record<string, unknown> | null;
        return prop ? mapSupabasePropertyRow(prop) : null;
      })
      .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)))
      .map((p) => sanitizePublicPropertyLocation(p));

    res.json({ items });
  });

  router.post('/marketplace/saved/:propertyId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    const propertyId = req.params.propertyId;
    if (!serviceClient || !req.authUserId || !/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    const { data: prop } = await serviceClient
      .from('properties')
      .select('id, moderation_status, availability_status, expires_at, deleted_at')
      .eq('id', propertyId)
      .maybeSingle();

    if (!prop) {
      res.status(404).json({ error: 'Property not found.' });
      return;
    }

    const visible = isPubliclyVisibleProperty({
      moderationStatus: prop.moderation_status,
      availabilityStatus: prop.availability_status,
      expiresAt: prop.expires_at,
      deletedAt: prop.deleted_at,
    });

    if (!visible) {
      res.status(403).json({ error: 'Cannot save unapproved or unavailable listings.' });
      return;
    }

    const { error } = await serviceClient
      .from('saved_properties')
      .upsert({ user_id: req.authUserId, property_id: propertyId }, { onConflict: 'user_id,property_id' });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ ok: true, propertyId });
  });

  router.delete('/marketplace/saved/:propertyId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    const propertyId = req.params.propertyId;
    if (!serviceClient || !req.authUserId || !/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    const { error } = await serviceClient
      .from('saved_properties')
      .delete()
      .eq('user_id', req.authUserId)
      .eq('property_id', propertyId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ ok: true, propertyId });
  });

  // Recently Viewed Properties (Authenticated only)
  router.get('/marketplace/recently-viewed', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ items: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const { data, error } = await serviceClient
      .from('recently_viewed_properties')
      .select(`property_id, viewed_at, properties(${PROPERTY_SELECT_QUERY})`)
      .eq('user_id', req.authUserId)
      .order('viewed_at', { ascending: false })
      .limit(10);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ items: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const items = (data ?? [])
      .map((row) => {
        const prop = row.properties as unknown as Record<string, unknown> | null;
        return prop ? mapSupabasePropertyRow(prop) : null;
      })
      .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)))
      .map((p) => sanitizePublicPropertyLocation(p));

    res.json({ items });
  });

  router.post('/marketplace/recently-viewed/:propertyId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    const propertyId = req.params.propertyId;
    if (!serviceClient || !req.authUserId || !/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    await serviceClient
      .from('recently_viewed_properties')
      .upsert(
        { user_id: req.authUserId, property_id: propertyId, viewed_at: new Date().toISOString() },
        { onConflict: 'user_id,property_id' },
      );

    res.json({ ok: true });
  });

  // Enquiries & Reports (Authenticated only)
  router.post('/marketplace/enquiries', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = submitEnquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid enquiry payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: prop } = await serviceClient
      .from('properties')
      .select('id, owner_user_id, agency_id, title, moderation_status, availability_status, expires_at, deleted_at')
      .eq('id', parsed.data.propertyId)
      .maybeSingle();

    if (
      !prop ||
      !['approved', 'published', 'active', 'under_offer'].includes(prop.moderation_status) ||
      prop.availability_status !== 'available' ||
      prop.deleted_at
    ) {
      res.status(404).json({ error: 'Approved property not found.' });
      return;
    }

    if (prop.owner_user_id === req.authUserId) {
      res.status(400).json({ error: 'You cannot send an enquiry to your own listing.' });
      return;
    }

    const { error } = await serviceClient.from('enquiries').insert({
      property_id: parsed.data.propertyId,
      sender_user_id: req.authUserId,
      recipient_user_id: prop.owner_user_id,
      enquiry_type: parsed.data.enquiryType,
      message: parsed.data.message,
      status: 'open',
    });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await dispatchPlatformNotification(serviceClient, {
      userId: prop.owner_user_id,
      propertyId: parsed.data.propertyId,
      type: 'enquiry_received',
      titleEn: 'New enquiry on your listing',
      titleFr: 'Nouvelle demande sur votre annonce',
      bodyEn: `A buyer/tenant sent a ${parsed.data.enquiryType} enquiry for "${prop.title}".`,
      bodyFr: `Un utilisateur a envoye une demande (${parsed.data.enquiryType}) pour "${prop.title}".`,
      metadata: { enquiryType: parsed.data.enquiryType },
      sendEmail: true,
      sendPush: true,
    });

    res.status(201).json({ ok: true });
  });

  router.post('/marketplace/reports', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = submitReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { error } = await serviceClient.from('property_reports').insert({
      property_id: parsed.data.propertyId,
      reporter_user_id: req.authUserId,
      reason: parsed.data.reason,
      details: parsed.data.details ?? null,
    });

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ ok: true });
  });

  // ============================================================================
  // ADMIN LISTING MODERATION & LOCATION EXPANSION
  // ============================================================================

  router.get('/admin/listings', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ listings: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const categoryFilter = typeof req.query.categorySlug === 'string' ? req.query.categorySlug : 'all';
    const includeDeleted = req.query.includeDeleted === 'true';

    let categoryId: string | null = null;
    if (categoryFilter !== 'all') {
      const { data: catRow } = await serviceClient
        .from('property_categories')
        .select('id')
        .eq('slug', categoryFilter)
        .maybeSingle();
      if (catRow) {
        categoryId = catRow.id;
      }
    }

    let adminMeta = { usedExtended: true, fallbackTriggered: false };
    const { data, error } = await executePropertyQueryWithExtendedFallback(
      (useExtended) => {
        let query = serviceClient
          .from('properties')
          .select(getPropertySelectQuery(useExtended))
          .order('created_at', { ascending: false })
          .limit(150);

        if (statusFilter === 'deleted') {
          query = query.not('deleted_at', 'is', null);
        } else if (!includeDeleted) {
          query = query.is('deleted_at', null);
        }

        if (statusFilter !== 'all' && statusFilter !== 'deleted') {
          if (statusFilter === 'approved' || statusFilter === 'published' || statusFilter === 'active') {
            query = query.in('moderation_status', ['approved', 'published', 'active']);
          } else {
            query = query.eq('moderation_status', statusFilter);
          }
        }

        if (categoryId) {
          query = query.eq('category_id', categoryId);
        }

        return query;
      },
      (meta) => { adminMeta = meta; },
    );

    if (error) {
      logListingDiagnostic({
        route: 'GET /api/admin/listings',
        status: isMissingSchemaTableError(error) ? 200 : 500,
        ...adminMeta,
        appliedFilters: { statusFilter, categoryFilter, includeDeleted },
        dbRowCount: 0,
        returnedCount: 0,
        errorCode: (error as { code?: string }).code ?? null,
        errorMessage: error.message,
      });
      if (isMissingSchemaTableError(error)) {
        res.json({ listings: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const listings = await Promise.all(
      ((data ?? []) as unknown as Array<Record<string, unknown>>).map((row) =>
        resolvePropertySignedMedia(serviceClient, mapSupabasePropertyRow(row)),
      ),
    );

    logListingDiagnostic({
      route: 'GET /api/admin/listings',
      status: 200,
      ...adminMeta,
      appliedFilters: { statusFilter, categoryFilter, includeDeleted },
      dbRowCount: data?.length ?? 0,
      returnedCount: listings.length,
      propertyIds: listings.map((l) => l.id),
      statuses: listings.map((l) => l.moderationStatus),
    });

    res.json({ listings });
  });

  router.post('/admin/listings/:id/moderate', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const parsed = moderateListingSchema.safeParse(req.body);
    const propertyId = req.params.id;
    if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(propertyId)) {
      res.status(400).json({
        error: parsed.success ? 'Invalid property UUID.' : (parsed.error.issues[0]?.message ?? 'Invalid moderation payload.'),
      });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existingProp } = await serviceClient
      .from('properties')
      .select('id, owner_user_id, title, moderation_status')
      .eq('id', propertyId)
      .maybeSingle();

    if (!existingProp) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const nextModStatus =
      parsed.data.decision === 'approved'
        ? 'published'
        : parsed.data.decision === 'rejected'
          ? 'rejected'
          : parsed.data.decision === 'changes_requested'
            ? 'needs_correction'
            : 'suspended';

    const updateFields: Record<string, unknown> = {
      moderation_status: nextModStatus,
      moderation_notes: parsed.data.notes ?? null,
    };
    if (parsed.data.decision === 'approved') {
      updateFields.published_at = new Date().toISOString();
      updateFields.availability_status = 'available';
      updateFields.rejection_reason = null;
    } else {
      updateFields.published_at = null;
      if (parsed.data.decision === 'rejected' || parsed.data.decision === 'suspended') {
        updateFields.rejection_reason = parsed.data.notes ?? null;
      }
    }
    if (typeof parsed.data.featuredStatus === 'boolean') {
      updateFields.featured_status = parsed.data.featuredStatus;
    }

    const { error } = await serviceClient.from('properties').update(updateFields).eq('id', propertyId);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const notifMeta =
      parsed.data.decision === 'approved'
        ? {
            type: 'listing_published',
            title_en: 'Listing approved and published',
            title_fr: 'Annonce approuvee et publiee',
            body_en: `Your listing "${existingProp.title}" is now live on RENTCAM.`,
            body_fr: `Votre annonce "${existingProp.title}" est maintenant publiee sur RENTCAM.`,
          }
        : parsed.data.decision === 'rejected'
          ? {
              type: 'listing_rejected',
              title_en: 'Listing rejected',
              title_fr: 'Annonce refusee',
              body_en: parsed.data.notes ?? `Your listing "${existingProp.title}" was rejected.`,
              body_fr: parsed.data.notes ?? `Votre annonce "${existingProp.title}" a ete refusee.`,
            }
          : parsed.data.decision === 'changes_requested'
            ? {
                type: 'listing_corrections_requested',
                title_en: 'Corrections requested on your listing',
                title_fr: 'Corrections demandees sur votre annonce',
                body_en: parsed.data.notes ?? `Please update "${existingProp.title}" and resubmit.`,
                body_fr: parsed.data.notes ?? `Veuillez corriger "${existingProp.title}" et soumettre a nouveau.`,
              }
            : {
                type: 'listing_suspended',
                title_en: 'Listing suspended by administrator',
                title_fr: 'Annonce suspendue par l’administration',
                body_en: parsed.data.notes ?? `Your listing "${existingProp.title}" has been suspended.`,
                body_fr: parsed.data.notes ?? `Votre annonce "${existingProp.title}" a ete suspendue.`,
              };

    await Promise.all([
      serviceClient.from('listing_moderations').insert({
        property_id: propertyId,
        reviewer_user_id: req.authUserId,
        decision: parsed.data.decision,
        notes: parsed.data.notes ?? null,
      }),
      serviceClient.from('listing_moderation_history').insert({
        property_id: propertyId,
        reviewer_user_id: req.authUserId,
        action: parsed.data.decision,
        from_status: existingProp.moderation_status,
        to_status: nextModStatus,
        notes: parsed.data.notes ?? null,
      }),
      dispatchPlatformNotification(serviceClient, {
        userId: existingProp.owner_user_id,
        propertyId,
        type: notifMeta.type,
        titleEn: notifMeta.title_en,
        titleFr: notifMeta.title_fr,
        bodyEn: notifMeta.body_en,
        bodyFr: notifMeta.body_fr,
        sendEmail: true,
        sendPush: true,
      }),
      serviceClient.from('audit_logs').insert({
        actor_user_id: req.authUserId,
        action: 'listing.moderated',
        resource_type: 'properties',
        resource_id: propertyId,
        severity: parsed.data.decision === 'suspended' ? 'warning' : 'info',
        metadata: {
          decision: parsed.data.decision,
          moderationStatus: nextModStatus,
          featured: parsed.data.featuredStatus ?? null,
        },
      }),
    ]);

    res.json({ ok: true, propertyId, moderationStatus: nextModStatus });
  });

  router.post('/admin/locations/cities', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const parsed = createCitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid city payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const [{ data: cm }, { data: reg }] = await Promise.all([
      serviceClient.from('countries').select('id').eq('iso_code', 'CM').maybeSingle(),
      serviceClient.from('regions').select('id').eq('code', parsed.data.regionCode).maybeSingle(),
    ]);

    if (!cm || !reg) {
      res.status(400).json({ error: 'Invalid region code.' });
      return;
    }

    const { data: city, error } = await serviceClient
      .from('cities')
      .insert({
        country_id: cm.id,
        region_id: reg.id,
        name_en: parsed.data.nameEn,
        name_fr: parsed.data.nameFr,
        slug: parsed.data.slug,
        is_major_hub: parsed.data.isMajorHub,
        is_active: true,
      })
      .select('id, slug, name_en, name_fr')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ city });
  });

  return router;
}
