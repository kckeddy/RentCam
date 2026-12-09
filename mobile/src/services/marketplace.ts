import { supabase } from '../lib/supabase';
import { CAMEROON_CITIES } from '../../../shared/constants/cameroon';
import { HOME_MARKETPLACE_CARDS, POPULAR_CAMEROON_LOCATIONS } from '../../../shared/constants/marketplace';
import {
  createPropertyListingSchema,
  isPubliclyVisibleProperty,
  submitEnquirySchema,
  submitReportSchema,
} from '../../../shared/validation/marketplace';
import {
  calculateHaversineDistanceKm,
  isValidCoordinatePair,
  sanitizePublicPropertyLocation,
} from '../../../shared/geo/geospatial';
import { derivePublicTrustBadges } from '../../../shared/validation/trust';
import type { PropertyVerificationScope, VerificationWorkflowStatus } from '../../../shared/types/trust';
import type {
  CommercialSpecificationRecord,
  LandSpecificationRecord,
  PaginatedPropertiesResult,
  PropertyListing,
  PropertySearchFilters,
  SaleDetailsRecord,
} from '../../../shared/types/marketplace';

export const MOBILE_PROPERTY_SELECT = `
  id, owner_user_id, agency_id, assigned_agent_user_id, title, description, property_type, listing_type,
  price_minor_units, currency_code, rental_period, neighbourhood, address, street_or_landmark,
  latitude, longitude, location_precision, location_visibility, coordinate_status, coordinate_source,
  bedrooms, bathrooms, toilets, land_size_sqm, building_size_sqm,
  furnished_status, property_condition, advertiser_role, land_dimensions, zoning_type,
  land_documentation, additional_notes, rejection_reason, moderation_notes, submitted_at, wizard_step,
  availability_status, moderation_status, featured_status,
  property_verification_status, property_verification_scope, property_verified_at,
  view_count, is_negotiable, price_per_sqm_minor_units, ready_for_occupation, sold_declared_at,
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

export function mapMobileRowToPropertyListing(row: Record<string, unknown>): PropertyListing {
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
  const amenitiesRaw =
    (row.property_amenities as Array<{ amenities?: { slug?: string } | null }> | null) ?? [];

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
        yearBuilt:
          saleRaw.year_built !== null && saleRaw.year_built !== undefined
            ? Number(saleRaw.year_built)
            : null,
        readyForOccupation: Boolean(saleRaw.ready_for_occupation),
        isNegotiable: Boolean(saleRaw.is_negotiable),
        titleDeedAvailable: Boolean(saleRaw.title_deed_available),
        ownershipClaimType: saleRaw.ownership_claim_type
          ? String(saleRaw.ownership_claim_type)
          : null,
        legalDisclaimerNote: String(saleRaw.legal_disclaimer_note ?? ''),
      }
    : null;

  const landSpec: LandSpecificationRecord | null = landRaw
    ? {
        propertyId: String(landRaw.property_id ?? row.id),
        plotSizeSqm:
          landRaw.plot_size_sqm !== null && landRaw.plot_size_sqm !== undefined
            ? Number(landRaw.plot_size_sqm)
            : null,
        plotSizeHectares:
          landRaw.plot_size_hectares !== null && landRaw.plot_size_hectares !== undefined
            ? Number(landRaw.plot_size_hectares)
            : null,
        dimensionsLabel: landRaw.dimensions_label ? String(landRaw.dimensions_label) : null,
        roadAccess: Boolean(landRaw.road_access),
        electricityAvailable: Boolean(landRaw.electricity_available),
        waterAvailable: Boolean(landRaw.water_available),
        zoningClassification: (landRaw.zoning_classification ??
          null) as LandSpecificationRecord['zoningClassification'],
        titleStatus: (landRaw.title_status ?? null) as LandSpecificationRecord['titleStatus'],
        isNegotiable: Boolean(landRaw.is_negotiable),
        pricePerPlotMinorUnits:
          landRaw.price_per_plot_minor_units !== null &&
          landRaw.price_per_plot_minor_units !== undefined
            ? Number(landRaw.price_per_plot_minor_units)
            : null,
        pricePerSqmMinorUnits:
          landRaw.price_per_sqm_minor_units !== null &&
          landRaw.price_per_sqm_minor_units !== undefined
            ? Number(landRaw.price_per_sqm_minor_units)
            : null,
        sellerClaimDisclaimer: String(landRaw.seller_claim_disclaimer ?? ''),
      }
    : null;

  const commercialSpec: CommercialSpecificationRecord | null = commRaw
    ? {
        propertyId: String(commRaw.property_id ?? row.id),
        commercialSubtype: (commRaw.commercial_subtype ??
          'office') as CommercialSpecificationRecord['commercialSubtype'],
        transactionMode: (commRaw.transaction_mode ??
          'rent') as CommercialSpecificationRecord['transactionMode'],
        floorAreaSqm:
          commRaw.floor_area_sqm !== null && commRaw.floor_area_sqm !== undefined
            ? Number(commRaw.floor_area_sqm)
            : null,
        parkingSpaces: Number(commRaw.parking_spaces ?? 0),
        floorsCount: Number(commRaw.floors_count ?? 1),
        accessibilityNotes: commRaw.accessibility_notes
          ? String(commRaw.accessibility_notes)
          : null,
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
    citySlug: cityRel?.slug ?? 'yaounde',
    cityName: cityRel?.name_en ?? 'Yaounde',
    neighbourhood: row.neighbourhood ? String(row.neighbourhood) : null,
    address: row.address ? String(row.address) : null,
    streetOrLandmark: row.street_or_landmark ? String(row.street_or_landmark) : null,
    latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
    longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    locationPrecision: (row.location_precision ?? undefined) as PropertyListing['locationPrecision'],
    locationVisibility: (row.location_visibility ?? 'approximate') as PropertyListing['locationVisibility'],
    coordinateStatus: (row.coordinate_status ?? undefined) as PropertyListing['coordinateStatus'],
    coordinateSource: (row.coordinate_source ?? undefined) as PropertyListing['coordinateSource'],
    bedrooms: row.bedrooms !== null && row.bedrooms !== undefined ? Number(row.bedrooms) : null,
    bathrooms: row.bathrooms !== null && row.bathrooms !== undefined ? Number(row.bathrooms) : null,
    toilets: row.toilets !== null && row.toilets !== undefined ? Number(row.toilets) : null,
    landSizeSqm:
      row.land_size_sqm !== null && row.land_size_sqm !== undefined ? Number(row.land_size_sqm) : null,
    buildingSizeSqm:
      row.building_size_sqm !== null && row.building_size_sqm !== undefined
        ? Number(row.building_size_sqm)
        : null,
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
    wizardStep: row.wizard_step !== null && row.wizard_step !== undefined ? Number(row.wizard_step) : 9,
    viewCount: row.view_count !== null && row.view_count !== undefined ? Number(row.view_count) : 0,
    isNegotiable: Boolean(
      row.is_negotiable ?? saleDetails?.isNegotiable ?? landSpec?.isNegotiable,
    ),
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
        mediaType: (img.media_type === 'video' ? 'video' : 'image') as 'image' | 'video',
        storageBucket: (img.storage_bucket === 'property-videos'
          ? 'property-videos'
          : 'property-images') as 'property-images' | 'property-videos',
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
          fullName: String(ownerRel.full_name ?? 'Member'),
          accountCategory: String(ownerRel.primary_account_category ?? 'property_owner'),
          verificationStatus: (ownerRel.verification_status ?? 'unverified') as NonNullable<
            PropertyListing['advertiser']
          >['verificationStatus'],
          agencyId: agencyRel?.id ? String(agencyRel.id) : null,
          agencyName: agencyRel?.name ? String(agencyRel.name) : null,
          agencyVerificationStatus: (agencyRel?.verification_status ?? null) as NonNullable<
            PropertyListing['advertiser']
          >['agencyVerificationStatus'],
          memberSince: ownerRel.created_at ? String(ownerRel.created_at) : null,
        }
      : null,
    propertyVerificationStatus: (row.property_verification_status ?? 'NOT_SUBMITTED') as VerificationWorkflowStatus,
    propertyVerificationScope: (row.property_verification_scope ?? 'none') as PropertyVerificationScope,
    propertyVerifiedAt: row.property_verified_at ? String(row.property_verified_at) : null,
    trustBadges: derivePublicTrustBadges({
      identityVerified: ownerRel?.verification_status === 'verified',
      agencyVerified: agencyRel?.verification_status === 'verified',
      propertyVerificationStatus: (row.property_verification_status ?? 'NOT_SUBMITTED') as VerificationWorkflowStatus,
      moderationStatus: String(row.moderation_status ?? ''),
      ownerCreatedAt: ownerRel?.created_at ? String(ownerRel.created_at) : null,
    }),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    publishedAt: row.published_at ? String(row.published_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

export async function resolveMobileSignedMedia(listings: PropertyListing[]): Promise<PropertyListing[]> {
  if (!supabase) return listings;
  const resolved = await Promise.all(
    listings.map(async (item) => {
      if (item.images.length === 0) return item;
      const nextImages = await Promise.all(
        item.images.map(async (img) => {
          if (img.publicUrl && /^https?:\/\//i.test(img.publicUrl)) return img;
          if (!img.storagePath || /^https?:\/\//i.test(img.storagePath)) {
            return { ...img, publicUrl: img.storagePath || img.publicUrl };
          }
          const bucket = img.storageBucket ?? (img.mediaType === 'video' ? 'property-videos' : 'property-images');
          const { data } = await supabase.storage.from(bucket).createSignedUrl(img.storagePath, 3600);
          return {
            ...img,
            publicUrl: data?.signedUrl ?? img.publicUrl,
          };
        }),
      );
      return { ...item, images: nextImages };
    }),
  );
  return resolved;
}

export async function fetchMarketplaceProperties(
  filters: PropertySearchFilters = {},
): Promise<PaginatedPropertiesResult> {
  const page = Math.max(filters.page ?? 1, 1);
  const pageSize = Math.min(Math.max(filters.pageSize ?? 12, 1), 50);

  if (!supabase) {
    return { items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const nowIso = new Date().toISOString();
  let query = supabase
    .from('properties')
    .select(MOBILE_PROPERTY_SELECT, { count: 'exact' })
    .is('deleted_at', null)
    .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
    .eq('availability_status', 'available')
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`);

  if (filters.featuredOnly) {
    query = query.eq('featured_status', true);
  }

  if (filters.homeCard) {
    const card = HOME_MARKETPLACE_CARDS.find((c) => c.id === filters.homeCard);
    if (card?.id === 'commercial') {
      const { data: catRows } = await supabase
        .from('property_categories')
        .select('id')
        .in('slug', ['commercial-rent', 'commercial-buy']);
      const ids = (catRows ?? []).map((r) => r.id);
      if (ids.length > 0) query = query.in('category_id', ids);
    } else if (card?.categorySlug) {
      const { data: catRow } = await supabase
        .from('property_categories')
        .select('id')
        .eq('slug', card.categorySlug)
        .maybeSingle();
      if (catRow) query = query.eq('category_id', catRow.id);
    }
    if (card?.defaultPropertyTypes && card.defaultPropertyTypes.length > 0) {
      query = query.in('property_type', card.defaultPropertyTypes);
    }
  }

  if (filters.categorySlug) {
    const { data: catRow } = await supabase
      .from('property_categories')
      .select('id')
      .eq('slug', filters.categorySlug)
      .maybeSingle();
    if (catRow) query = query.eq('category_id', catRow.id);
  }

  if (filters.commercialTransactionMode === 'rent' || filters.commercialTransactionMode === 'sale') {
    const modeSlug =
      filters.commercialTransactionMode === 'sale' ? 'commercial-buy' : 'commercial-rent';
    const { data: catRow } = await supabase
      .from('property_categories')
      .select('id')
      .eq('slug', modeSlug)
      .maybeSingle();
    if (catRow) query = query.eq('category_id', catRow.id);
  }

  if (filters.propertyType) query = query.eq('property_type', filters.propertyType);
  if (filters.listingType) query = query.eq('listing_type', filters.listingType);
  if (filters.rentalPeriod) query = query.eq('rental_period', filters.rentalPeriod);
  if (filters.furnishedStatus) query = query.eq('furnished_status', filters.furnishedStatus);
  if (filters.propertyCondition) query = query.eq('property_condition', filters.propertyCondition);
  if (filters.readyForOccupation === true) query = query.eq('ready_for_occupation', true);
  if (filters.sellerType === 'agency') query = query.not('agency_id', 'is', null);
  if (filters.sellerType === 'owner') query = query.is('agency_id', null);
  if (typeof filters.minPrice === 'number') query = query.gte('price_minor_units', filters.minPrice);
  if (typeof filters.maxPrice === 'number') query = query.lte('price_minor_units', filters.maxPrice);
  if (typeof filters.minBedrooms === 'number') query = query.gte('bedrooms', filters.minBedrooms);
  if (typeof filters.minBathrooms === 'number') query = query.gte('bathrooms', filters.minBathrooms);
  if (typeof filters.minLandSizeSqm === 'number') query = query.gte('land_size_sqm', filters.minLandSizeSqm);
  if (typeof filters.maxLandSizeSqm === 'number') query = query.lte('land_size_sqm', filters.maxLandSizeSqm);
  if (typeof filters.guests === 'number') query = query.gte('guesthouse_max_guests', filters.guests);
  if (typeof filters.rooms === 'number') query = query.gte('guesthouse_rooms_count', filters.rooms);

  if (filters.regionCode) {
    const { data: regRow } = await supabase
      .from('regions')
      .select('id')
      .eq('code', filters.regionCode)
      .maybeSingle();
    if (regRow) query = query.eq('region_id', regRow.id);
  }

  if (filters.citySlug) {
    const { data: cityRow } = await supabase
      .from('cities')
      .select('id')
      .eq('slug', filters.citySlug)
      .maybeSingle();
    if (cityRow) query = query.eq('city_id', cityRow.id);
  }

  if (filters.neighbourhood) {
    const clean = filters.neighbourhood.replace(/[%_]/g, '');
    query = query.ilike('neighbourhood', `%${clean}%`);
  }

  if (filters.keyword) {
    const cleanKw = filters.keyword.replace(/[,%()]/g, ' ').trim();
    if (cleanKw) {
      query = query.or(
        `title.ilike.%${cleanKw}%,description.ilike.%${cleanKw}%,neighbourhood.ilike.%${cleanKw}%`,
      );
    }
  }

  if (filters.sort === 'price_asc') {
    query = query.order('price_minor_units', { ascending: true });
  } else if (filters.sort === 'price_desc') {
    query = query.order('price_minor_units', { ascending: false });
  } else if (filters.sort === 'most_viewed') {
    query = query
      .order('view_count', { ascending: false })
      .order('published_at', { ascending: false, nullsFirst: false });
  } else if (filters.sort === 'featured') {
    query = query
      .order('featured_status', { ascending: false })
      .order('published_at', { ascending: false, nullsFirst: false });
  } else {
    query = query
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
  }

  const hasGeoCenter = isValidCoordinatePair(filters.centerLat, filters.centerLng);
  const needsInMemoryGeo =
    hasGeoCenter ||
    typeof filters.radiusKm === 'number' ||
    filters.sort === 'nearest';

  const start = needsInMemoryGeo ? 0 : (page - 1) * pageSize;
  const end = needsInMemoryGeo ? 149 : start + pageSize - 1;
  const { data, error, count } = await query.range(start, end);

  if (error || !data) {
    return { items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  let items = data
    .map((row) => mapMobileRowToPropertyListing(row as Record<string, unknown>))
    .filter((item) => isPubliclyVisibleProperty(item))
    .map((item) => sanitizePublicPropertyLocation(item));

  if (filters.titleDeedOnly === true) {
    items = items.filter((item) => {
      const doc = item.landDocumentation ?? item.landSpec?.titleStatus;
      return (
        doc === 'titre_foncier' ||
        doc === 'land_certificate' ||
        item.amenities.includes('land_title')
      );
    });
  }

  if (typeof filters.minBuildingSizeSqm === 'number') {
    items = items.filter(
      (item) => (item.buildingSizeSqm ?? item.commercialSpec?.floorAreaSqm ?? 0) >= filters.minBuildingSizeSqm!,
    );
  }

  if (typeof filters.maxBuildingSizeSqm === 'number') {
    items = items.filter(
      (item) =>
        (item.buildingSizeSqm ?? item.commercialSpec?.floorAreaSqm ?? Number.MAX_SAFE_INTEGER) <=
        filters.maxBuildingSizeSqm!,
    );
  }

  if (filters.amenities && filters.amenities.length > 0) {
    items = items.filter((item) => filters.amenities!.every((slug) => item.amenities.includes(slug)));
  }

  if (hasGeoCenter) {
    items = items.map((item) => ({
      ...item,
      distanceKm: isValidCoordinatePair(item.latitude, item.longitude)
        ? calculateHaversineDistanceKm(
            filters.centerLat as number,
            filters.centerLng as number,
            item.latitude as number,
            item.longitude as number,
          )
        : null,
    }));

    if (typeof filters.radiusKm === 'number' && filters.radiusKm > 0) {
      items = items.filter(
        (item) => typeof item.distanceKm === 'number' && item.distanceKm <= (filters.radiusKm as number),
      );
    }

    if (filters.sort === 'nearest') {
      items.sort((a, b) => (a.distanceKm ?? 999999) - (b.distanceKm ?? 999999));
    }
  }

  const total = needsInMemoryGeo ? items.length : count ?? items.length;
  const pagedItems = needsInMemoryGeo
    ? items.slice((page - 1) * pageSize, page * pageSize)
    : items;

  const resolvedItems = await resolveMobileSignedMedia(pagedItems);

  return {
    items: resolvedItems,
    total,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  };
}

export async function fetchPropertyById(propertyId: string): Promise<PropertyListing | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('properties')
    .select(MOBILE_PROPERTY_SELECT)
    .eq('id', propertyId)
    .maybeSingle();

  if (error || !data) return null;
  const mapped = mapMobileRowToPropertyListing(data as Record<string, unknown>);
  if (!isPubliclyVisibleProperty(mapped)) return null;
  const sanitized = sanitizePublicPropertyLocation(mapped);
  const [withUrls] = await resolveMobileSignedMedia([sanitized]);
  return withUrls;
}

export async function fetchSavedProperties(userId: string): Promise<PropertyListing[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from('saved_properties')
    .select(`property_id, created_at, properties(${MOBILE_PROPERTY_SELECT})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  const mapped = data
    .map((row) => {
      const prop = row.properties as unknown as Record<string, unknown> | null;
      return prop ? mapMobileRowToPropertyListing(prop) : null;
    })
    .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)))
    .map((p) => sanitizePublicPropertyLocation(p));
  return resolveMobileSignedMedia(mapped);
}

export async function fetchSavedPropertyIds(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data } = await supabase
    .from('saved_properties')
    .select('property_id')
    .eq('user_id', userId);
  return (data ?? []).map((row) => String(row.property_id));
}

export async function toggleSaveProperty(
  userId: string,
  propertyId: string,
  currentlySaved: boolean,
): Promise<{ saved: boolean; error?: string }> {
  if (!supabase) return { saved: currentlySaved, error: 'Supabase not configured.' };

  if (currentlySaved) {
    const { error } = await supabase
      .from('saved_properties')
      .delete()
      .eq('user_id', userId)
      .eq('property_id', propertyId);
    if (error) return { saved: currentlySaved, error: error.message };
    return { saved: false };
  }

  const { error } = await supabase
    .from('saved_properties')
    .upsert({ user_id: userId, property_id: propertyId }, { onConflict: 'user_id,property_id' });
  if (error) return { saved: currentlySaved, error: error.message };
  return { saved: true };
}

export async function fetchRecentlyViewedProperties(userId: string): Promise<PropertyListing[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from('recently_viewed_properties')
    .select(`property_id, viewed_at, properties(${MOBILE_PROPERTY_SELECT})`)
    .eq('user_id', userId)
    .order('viewed_at', { ascending: false })
    .limit(8);

  if (error || !data) return [];
  const mapped = data
    .map((row) => {
      const prop = row.properties as unknown as Record<string, unknown> | null;
      return prop ? mapMobileRowToPropertyListing(prop) : null;
    })
    .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)))
    .map((p) => sanitizePublicPropertyLocation(p));
  return resolveMobileSignedMedia(mapped);
}

export async function recordRecentlyViewed(userId: string, propertyId: string): Promise<void> {
  if (!supabase || !userId) return;
  await supabase
    .from('recently_viewed_properties')
    .upsert(
      { user_id: userId, property_id: propertyId, viewed_at: new Date().toISOString() },
      { onConflict: 'user_id,property_id' },
    );
}

export async function submitPropertyEnquiry(
  userId: string,
  recipientUserId: string,
  payload: {
    propertyId: string;
    enquiryType: 'general' | 'rental' | 'purchase' | 'viewing' | 'guesthouse_request';
    message: string;
  },
): Promise<{ error?: string }> {
  const parsed = submitEnquirySchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid enquiry fields.' };
  }
  if (!supabase) return { error: 'Supabase not configured.' };
  if (userId === recipientUserId) {
    return { error: 'You cannot enquire on your own property listing.' };
  }

  const { error } = await supabase.from('enquiries').insert({
    property_id: parsed.data.propertyId,
    sender_user_id: userId,
    recipient_user_id: recipientUserId,
    enquiry_type: parsed.data.enquiryType,
    message: parsed.data.message,
    status: 'open',
  });

  return error ? { error: error.message } : {};
}

export async function submitPropertyReport(
  userId: string,
  payload: {
    propertyId: string;
    reason:
      | 'inaccurate_info'
      | 'suspected_fraud'
      | 'already_taken'
      | 'inappropriate_content'
      | 'duplicate_listing'
      | 'misleading_pricing'
      | 'wrong_location'
      | 'inaccurate_coordinates'
      | 'other';
    details?: string;
  },
): Promise<{ error?: string }> {
  const parsed = submitReportSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid report fields.' };
  }
  if (!supabase) return { error: 'Supabase not configured.' };

  const { error } = await supabase.from('property_reports').insert({
    property_id: parsed.data.propertyId,
    reporter_user_id: userId,
    reason: parsed.data.reason,
    details: parsed.data.details ?? null,
  });

  return error ? { error: error.message } : {};
}

export async function submitPropertyListing(
  userId: string,
  payload: unknown,
): Promise<{ id?: string; error?: string }> {
  const parsed = createPropertyListingSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid listing details.' };
  }
  if (!supabase) return { error: 'Supabase not configured.' };

  const data = parsed.data;
  const [{ data: catRow }, { data: cmRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
    supabase.from('property_categories').select('id').eq('slug', data.categorySlug).maybeSingle(),
    supabase.from('countries').select('id').eq('iso_code', 'CM').maybeSingle(),
    supabase.from('regions').select('id').eq('code', data.regionCode).maybeSingle(),
    supabase.from('cities').select('id').eq('slug', data.citySlug).maybeSingle(),
  ]);

  if (!catRow || !cmRow || !regRow || !cityRow) {
    return { error: 'Invalid category, region, or city selection.' };
  }

  const { data: inserted, error } = await supabase
    .from('properties')
    .insert({
      owner_user_id: userId,
      agency_id: data.agencyId ?? null,
      category_id: catRow.id,
      country_id: cmRow.id,
      region_id: regRow.id,
      city_id: cityRow.id,
      title: data.title,
      description: data.description,
      property_type: data.propertyType,
      listing_type: data.listingType,
      price_minor_units: data.priceMinorUnits,
      currency_code: data.currency,
      rental_period: data.rentalPeriod ?? null,
      neighbourhood: data.neighbourhood ?? null,
      address: data.address ?? null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      bedrooms: data.bedrooms ?? null,
      bathrooms: data.bathrooms ?? null,
      toilets: data.toilets ?? null,
      land_size_sqm: data.landSizeSqm ?? null,
      building_size_sqm: data.buildingSizeSqm ?? null,
      furnished_status: data.furnishedStatus,
      availability_status: 'available',
      moderation_status: 'pending_review',
      featured_status: false,
      guesthouse_max_guests: data.guesthouseMaxGuests ?? null,
      guesthouse_rooms_count: data.guesthouseRoomsCount ?? null,
    })
    .select('id')
    .single();

  if (error || !inserted) {
    return { error: error?.message ?? 'Unable to create listing.' };
  }

  if (data.imageUrls.length > 0) {
    await supabase.from('property_images').insert(
      data.imageUrls.map((url, idx) => ({
        property_id: inserted.id,
        storage_path: url,
        public_url: url,
        is_cover: idx === 0,
        sort_order: idx,
      })),
    );
  }

  if (data.amenities.length > 0) {
    const { data: amenityRows } = await supabase
      .from('amenities')
      .select('id')
      .in('slug', data.amenities);
    if (amenityRows && amenityRows.length > 0) {
      await supabase.from('property_amenities').insert(
        amenityRows.map((a) => ({ property_id: inserted.id, amenity_id: a.id })),
      );
    }
  }

  return { id: inserted.id };
}

export interface SearchSuggestion {
  label: string;
  type: 'city' | 'neighbourhood';
  citySlug: string;
  regionCode: string;
  neighbourhood?: string;
}

export function buildLocalSearchSuggestions(keyword: string, lang: 'en' | 'fr'): SearchSuggestion[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return [];

  const results: SearchSuggestion[] = [];
  for (const city of CAMEROON_CITIES) {
    const cityName = lang === 'fr' ? city.nameFr : city.nameEn;
    if (cityName.toLowerCase().includes(q) || city.slug.includes(q)) {
      results.push({
        label: cityName,
        type: 'city',
        citySlug: city.slug,
        regionCode: city.regionCode,
      });
    }
  }

  for (const loc of POPULAR_CAMEROON_LOCATIONS) {
    for (const n of loc.neighbourhoods) {
      if (n.toLowerCase().includes(q)) {
        results.push({
          label: `${n}, ${lang === 'fr' ? loc.cityNameFr : loc.cityNameEn}`,
          type: 'neighbourhood',
          citySlug: loc.citySlug,
          regionCode: loc.regionCode,
          neighbourhood: n,
        });
      }
    }
  }

  return results.slice(0, 6);
}
