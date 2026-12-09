import crypto from 'node:crypto';
import { Router, type NextFunction, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchPlatformNotification } from './notificationService';
import {
  addDaysToDateOnly,
  availabilityOverrideSchema,
  buildStayQuote,
  cancellationPolicyUpsertSchema,
  computeRoomAvailabilityRange,
  createReservationSchema,
  dateRangesOverlapHalfOpen,
  evaluateCancellationEligibility,
  getDoualaTodayDateString,
  guesthouseDetailsUpsertSchema,
  guesthouseSearchSchema,
  isValidDateOnlyString,
  maintenanceBlockCreateSchema,
  reservationTransitionSchema,
  roomTypeUpsertSchema,
} from '../shared/validation/guesthouse';
import { MEDIA_CONSTRAINTS } from '../shared/constants/marketplace';
import type {
  CancellationPolicyRecord,
  GuesthouseDetailsRecord,
  GuesthouseReviewAggregate,
  GuesthouseSummary,
  ReservationRecord,
  ReservationStatus,
  RoomAvailabilityDay,
  RoomInventoryUnit,
  RoomMaintenanceBlock,
  RoomTypeImage,
  RoomTypeRecord,
  SeasonalRateRule,
} from '../shared/types/guesthouse';
import type { CurrencyCode, VerificationStatus } from '../shared/types/domain';
import type { MarketplaceAuthRequest } from './marketplaceRoutes';

interface Phase4RouteDeps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extensionFromImageMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'jpg';
  }
}

async function resolveStorageSignedUrl(
  serviceClient: SupabaseClient,
  bucket: string,
  storagePath: string,
  fallbackPublicUrl?: string | null,
): Promise<string | null> {
  if (fallbackPublicUrl && /^https?:\/\//i.test(fallbackPublicUrl)) {
    return fallbackPublicUrl;
  }
  if (!storagePath) return null;
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  const { data } = await serviceClient.storage.from(bucket).createSignedUrl(storagePath, 3600);
  return data?.signedUrl ?? fallbackPublicUrl ?? null;
}

async function canUserManageGuesthouse(
  serviceClient: SupabaseClient,
  guesthouseId: string,
  userId: string,
  isAdminUser = false,
): Promise<{ allowed: boolean; guesthouseRow?: Record<string, unknown> }> {
  const { data: gh } = await serviceClient
    .from('guesthouses')
    .select('*, properties(id, owner_user_id, agency_id, assigned_agent_user_id, moderation_status, availability_status, title)')
    .eq('id', guesthouseId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!gh) return { allowed: false };
  if (isAdminUser) return { allowed: true, guesthouseRow: gh as unknown as Record<string, unknown> };

  if (String(gh.operator_user_id) === userId) {
    return { allowed: true, guesthouseRow: gh as unknown as Record<string, unknown> };
  }

  const propRel = gh.properties as unknown as {
    owner_user_id?: string;
    assigned_agent_user_id?: string | null;
    agency_id?: string | null;
  } | null;

  if (propRel?.owner_user_id === userId || propRel?.assigned_agent_user_id === userId) {
    return { allowed: true, guesthouseRow: gh as unknown as Record<string, unknown> };
  }

  const agencyId = gh.agency_id ? String(gh.agency_id) : propRel?.agency_id ? String(propRel.agency_id) : null;
  if (agencyId) {
    const { data: member } = await serviceClient
      .from('agency_members')
      .select('id')
      .eq('agency_id', agencyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .is('deleted_at', null)
      .maybeSingle();
    if (member) {
      return { allowed: true, guesthouseRow: gh as unknown as Record<string, unknown> };
    }
  }

  return { allowed: false };
}

/**
 * Ensures any `guesthouse-short-stay` property has a linked `guesthouses` record,
 * `guesthouse_details`, default cancellation policy, and initial `room_types` row
 * so Phase 3 short-stay listings integrate seamlessly with Phase 4 without duplicating data.
 */
async function syncOperatorShortStayProperties(
  serviceClient: SupabaseClient,
  userId: string,
  agencyIds: string[],
): Promise<void> {
  const { data: catRow } = await serviceClient
    .from('property_categories')
    .select('id')
    .eq('slug', 'guesthouse-short-stay')
    .maybeSingle();

  if (!catRow?.id) return;

  let propQuery = serviceClient
    .from('properties')
    .select(
      'id, owner_user_id, agency_id, country_id, region_id, city_id, title, description, property_type, price_minor_units, currency_code, neighbourhood, address, latitude, longitude, guesthouse_max_guests, guesthouse_rooms_count',
    )
    .eq('category_id', catRow.id)
    .is('deleted_at', null);

  if (agencyIds.length > 0) {
    propQuery = propQuery.or(
      `owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
    );
  } else {
    propQuery = propQuery.or(`owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId}`);
  }

  const { data: propRows } = await propQuery;
  if (!propRows || propRows.length === 0) return;

  const propIds = propRows.map((p) => String(p.id));
  const { data: existingGhs } = await serviceClient
    .from('guesthouses')
    .select('id, property_id')
    .in('property_id', propIds)
    .is('deleted_at', null);

  const existingPropSet = new Set((existingGhs ?? []).map((g) => String(g.property_id)));

  for (const prop of propRows) {
    if (existingPropSet.has(String(prop.id))) continue;

    const slugBase = String(prop.title || 'guesthouse')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const slug = `${slugBase || 'stay'}-${String(prop.id).slice(0, 6)}`;

    const mappedType =
      prop.property_type === 'furnished_apartment'
        ? 'short_stay_apartment'
        : prop.property_type === 'studio'
          ? 'furnished_studio'
          : prop.property_type === 'villa_stay'
            ? 'villa_stay'
            : prop.property_type === 'hotel_suite'
              ? 'hotel_suite'
              : 'guesthouse';

    const { data: insertedGh } = await serviceClient
      .from('guesthouses')
      .insert({
        property_id: prop.id,
        operator_user_id: prop.owner_user_id,
        agency_id: prop.agency_id ?? null,
        country_id: prop.country_id,
        region_id: prop.region_id,
        city_id: prop.city_id,
        name: prop.title,
        slug,
        guesthouse_type: mappedType,
        short_summary: String(prop.description ?? '').slice(0, 220),
        description: prop.description ?? '',
        neighbourhood: prop.neighbourhood ?? null,
        address: prop.address ?? null,
        latitude: prop.latitude ?? null,
        longitude: prop.longitude ?? null,
        default_currency: prop.currency_code || 'XAF',
        is_active: true,
      })
      .select('id')
      .maybeSingle();

    if (!insertedGh?.id) continue;

    await Promise.all([
      serviceClient.from('guesthouse_details').upsert({
        guesthouse_id: insertedGh.id,
        check_in_time: '14:00',
        check_out_time: '11:00',
      }),
      serviceClient.from('reservation_cancellation_policies').insert({
        guesthouse_id: insertedGh.id,
        policy_type: 'moderate',
        name_en: 'Moderate Cancellation',
        name_fr: 'Annulation moderee',
        description_en: 'Free cancellation up to 48 hours before check-in.',
        description_fr: 'Annulation gratuite jusqu’a 48 heures avant l’arrivee.',
        free_cancellation_hours_before_checkin: 48,
        refund_percentage_before_cutoff: 100,
        refund_percentage_after_cutoff: 0,
        is_default: true,
        is_active: true,
      }),
      serviceClient.from('room_types').insert({
        guesthouse_id: insertedGh.id,
        name: 'Standard Room',
        slug: 'standard-room',
        description: String(prop.description || 'Well-appointed short-stay accommodation unit.'),
        room_category: 'standard',
        nightly_rate_minor_units: Math.max(Number(prop.price_minor_units ?? 25000), 1000),
        currency_code: prop.currency_code || 'XAF',
        max_adults: Math.max(Number(prop.guesthouse_max_guests ?? 2), 1),
        max_children: 1,
        max_guests: Math.max(Number(prop.guesthouse_max_guests ?? 2), 1),
        rooms_count: Math.max(Number(prop.guesthouse_rooms_count ?? 1), 1),
        bed_configuration: '1 Queen Bed',
        min_stay_nights: 1,
        max_stay_nights: 90,
        is_active: true,
        sort_order: 0,
      }),
    ]);
  }
}

function mapRoomTypeRow(row: Record<string, unknown>, signedImages: RoomTypeImage[], inventoryUnits?: RoomInventoryUnit[]): RoomTypeRecord {
  const seasonalRaw = Array.isArray(row.seasonal_pricing) ? row.seasonal_pricing : [];
  const seasonalPricing: SeasonalRateRule[] = seasonalRaw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      label: String(item.label ?? 'Seasonal rate'),
      startDate: String(item.startDate ?? ''),
      endDate: String(item.endDate ?? ''),
      nightlyRateMinorUnits: Number(item.nightlyRateMinorUnits ?? row.nightly_rate_minor_units ?? 0),
    }))
    .filter((item) => isValidDateOnlyString(item.startDate) && isValidDateOnlyString(item.endDate));

  return {
    id: String(row.id),
    guesthouseId: String(row.guesthouse_id),
    name: String(row.name ?? 'Room'),
    slug: row.slug ? String(row.slug) : null,
    description: String(row.description ?? ''),
    roomCategory: (row.room_category ?? 'standard') as RoomTypeRecord['roomCategory'],
    nightlyRateMinorUnits: Number(row.nightly_rate_minor_units ?? 0),
    weekendRateMinorUnits:
      row.weekend_rate_minor_units !== null && row.weekend_rate_minor_units !== undefined
        ? Number(row.weekend_rate_minor_units)
        : null,
    seasonalPricing,
    currency: (row.currency_code ?? 'XAF') as CurrencyCode,
    maxAdults: Number(row.max_adults ?? 2),
    maxChildren: Number(row.max_children ?? 0),
    maxGuests: Number(row.max_guests ?? 2),
    roomsCount: Math.max(Number(row.rooms_count ?? 1), 1),
    bedConfiguration: String(row.bed_configuration ?? '1 Queen Bed'),
    roomSizeSqm:
      row.room_size_sqm !== null && row.room_size_sqm !== undefined ? Number(row.room_size_sqm) : null,
    minStayNights: Number(row.min_stay_nights ?? 1),
    maxStayNights: Number(row.max_stay_nights ?? 90),
    amenities: Array.isArray(row.amenities) ? row.amenities.map(String) : [],
    breakfastIncluded: Boolean(row.breakfast_included),
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0),
    images: signedImages.sort((a, b) => a.sortOrder - b.sortOrder),
    inventoryUnits,
  };
}

function mapDetailsRow(row: Record<string, unknown> | null): GuesthouseDetailsRecord | null {
  if (!row) return null;
  return {
    guesthouseId: String(row.guesthouse_id),
    checkInTime: String(row.check_in_time ?? '14:00'),
    checkOutTime: String(row.check_out_time ?? '11:00'),
    earlyCheckinPolicy: row.early_checkin_policy ? String(row.early_checkin_policy) : null,
    lateCheckoutPolicy: row.late_checkout_policy ? String(row.late_checkout_policy) : null,
    receptionHours: row.reception_hours ? String(row.reception_hours) : null,
    houseRules: row.house_rules ? String(row.house_rules) : null,
    quietHours: row.quiet_hours ? String(row.quiet_hours) : null,
    contactPhone: row.contact_phone ? String(row.contact_phone) : null,
    contactEmail: row.contact_email ? String(row.contact_email) : null,
    whatsappContact: row.whatsapp_contact ? String(row.whatsapp_contact) : null,
    smokingAllowed: Boolean(row.smoking_allowed),
    petsAllowed: Boolean(row.pets_allowed),
    eventsAllowed: Boolean(row.events_allowed),
    breakfastIncluded: Boolean(row.breakfast_included),
    instantConfirmEnabled: Boolean(row.instant_confirm_enabled),
    holdExpiryHours: Number(row.hold_expiry_hours ?? 24),
    serviceFeeMinorUnits: Number(row.service_fee_minor_units ?? 0),
    cleaningFeeMinorUnits: Number(row.cleaning_fee_minor_units ?? 0),
    amenities: Array.isArray(row.amenities) ? row.amenities.map(String) : [],
  };
}

function mapCancellationPolicyRow(row: Record<string, unknown> | null): CancellationPolicyRecord | null {
  if (!row) return null;
  return {
    id: String(row.id),
    guesthouseId: String(row.guesthouse_id),
    policyType: (row.policy_type ?? 'moderate') as CancellationPolicyRecord['policyType'],
    nameEn: String(row.name_en ?? 'Moderate Cancellation'),
    nameFr: String(row.name_fr ?? 'Annulation moderee'),
    descriptionEn: String(row.description_en ?? ''),
    descriptionFr: String(row.description_fr ?? ''),
    freeCancellationHoursBeforeCheckin: Number(row.free_cancellation_hours_before_checkin ?? 48),
    refundPercentageBeforeCutoff: Number(row.refund_percentage_before_cutoff ?? 100),
    refundPercentageAfterCutoff: Number(row.refund_percentage_after_cutoff ?? 0),
    isDefault: Boolean(row.is_default),
    isActive: Boolean(row.is_active),
  };
}

async function hydrateGuesthouseList(
  serviceClient: SupabaseClient,
  ghRows: Array<Record<string, unknown>>,
  options: {
    includeInactiveRooms?: boolean;
    includeInventory?: boolean;
  } = {},
): Promise<GuesthouseSummary[]> {
  if (ghRows.length === 0) return [];

  const ghIds = ghRows.map((g) => String(g.id));
  const propIds = ghRows
    .map((g) => (g.property_id ? String(g.property_id) : null))
    .filter((id): id is string => Boolean(id));

  let rtQuery = serviceClient
    .from('room_types')
    .select('*')
    .in('guesthouse_id', ghIds)
    .is('deleted_at', null)
    .order('sort_order', { ascending: true });
  if (!options.includeInactiveRooms) {
    rtQuery = rtQuery.eq('is_active', true);
  }

  const [
    { data: detailsRows },
    { data: policyRows },
    { data: roomTypeRows },
    { data: roomImgRows },
    { data: propImgRows },
    { data: reviewRows },
    { data: invRows },
  ] = await Promise.all([
    serviceClient.from('guesthouse_details').select('*').in('guesthouse_id', ghIds),
    serviceClient
      .from('reservation_cancellation_policies')
      .select('*')
      .in('guesthouse_id', ghIds)
      .eq('is_active', true)
      .order('is_default', { ascending: false }),
    rtQuery,
    serviceClient
      .from('room_type_images')
      .select('*')
      .in('guesthouse_id', ghIds)
      .order('sort_order', { ascending: true }),
    propIds.length > 0
      ? serviceClient
          .from('property_images')
          .select('*')
          .in('property_id', propIds)
          .eq('media_type', 'image')
          .order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    serviceClient
      .from('reviews')
      .select('guesthouse_id, property_id, rating')
      .is('deleted_at', null)
      .or(
        propIds.length > 0
          ? `guesthouse_id.in.(${ghIds.join(',')}),property_id.in.(${propIds.join(',')})`
          : `guesthouse_id.in.(${ghIds.join(',')})`,
      ),
    options.includeInventory
      ? serviceClient
          .from('room_inventory')
          .select('*')
          .in('guesthouse_id', ghIds)
          .is('deleted_at', null)
          .order('unit_code', { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const detailsByGh = new Map<string, GuesthouseDetailsRecord>();
  for (const d of detailsRows ?? []) {
    const mapped = mapDetailsRow(d as Record<string, unknown>);
    if (mapped) detailsByGh.set(mapped.guesthouseId, mapped);
  }

  const policyByGh = new Map<string, CancellationPolicyRecord>();
  for (const p of policyRows ?? []) {
    const ghId = String(p.guesthouse_id);
    if (!policyByGh.has(ghId)) {
      const mapped = mapCancellationPolicyRow(p as Record<string, unknown>);
      if (mapped) policyByGh.set(ghId, mapped);
    }
  }

  // Resolve signed URLs for property photos and room photos
  const signedRoomImgsByRt = new Map<string, RoomTypeImage[]>();
  await Promise.all(
    (roomImgRows ?? []).map(async (img) => {
      const url = await resolveStorageSignedUrl(
        serviceClient,
        String(img.storage_bucket || 'property-images'),
        String(img.storage_path || ''),
        img.public_url ? String(img.public_url) : null,
      );
      const item: RoomTypeImage = {
        id: String(img.id),
        roomTypeId: String(img.room_type_id),
        storageBucket: 'property-images',
        storagePath: String(img.storage_path || ''),
        publicUrl: url,
        caption: img.caption ? String(img.caption) : null,
        isCover: Boolean(img.is_cover),
        sortOrder: Number(img.sort_order ?? 0),
      };
      const arr = signedRoomImgsByRt.get(item.roomTypeId) ?? [];
      arr.push(item);
      signedRoomImgsByRt.set(item.roomTypeId, arr);
    }),
  );

  const signedPropPhotosByProp = new Map<string, string[]>();
  await Promise.all(
    (propImgRows ?? []).map(async (img) => {
      const url = await resolveStorageSignedUrl(
        serviceClient,
        String(img.storage_bucket || 'property-images'),
        String(img.storage_path || ''),
        img.public_url ? String(img.public_url) : null,
      );
      if (!url) return;
      const pid = String(img.property_id);
      const arr = signedPropPhotosByProp.get(pid) ?? [];
      arr.push(url);
      signedPropPhotosByProp.set(pid, arr);
    }),
  );

  const invByRt = new Map<string, RoomInventoryUnit[]>();
  for (const unit of invRows ?? []) {
    const rtId = String(unit.room_type_id);
    const arr = invByRt.get(rtId) ?? [];
    arr.push({
      id: String(unit.id),
      roomTypeId: rtId,
      guesthouseId: String(unit.guesthouse_id),
      unitCode: String(unit.unit_code),
      floorLabel: unit.floor_label ? String(unit.floor_label) : null,
      status: (unit.status ?? 'active') as RoomInventoryUnit['status'],
      notes: unit.notes ? String(unit.notes) : null,
    });
    invByRt.set(rtId, arr);
  }

  const roomsByGh = new Map<string, RoomTypeRecord[]>();
  for (const rt of roomTypeRows ?? []) {
    const rtId = String(rt.id);
    const ghId = String(rt.guesthouse_id);
    const mapped = mapRoomTypeRow(
      rt as Record<string, unknown>,
      signedRoomImgsByRt.get(rtId) ?? [],
      options.includeInventory ? invByRt.get(rtId) ?? [] : undefined,
    );
    const arr = roomsByGh.get(ghId) ?? [];
    arr.push(mapped);
    roomsByGh.set(ghId, arr);
  }

  // Genuine reviews only (zero fabricated scores)
  const ratingsByGh = new Map<string, number[]>();
  for (const rev of reviewRows ?? []) {
    const ghId = rev.guesthouse_id ? String(rev.guesthouse_id) : null;
    const propId = rev.property_id ? String(rev.property_id) : null;
    const matchingGhs = ghRows.filter(
      (g) => (ghId && String(g.id) === ghId) || (propId && String(g.property_id) === propId),
    );
    for (const g of matchingGhs) {
      const id = String(g.id);
      const arr = ratingsByGh.get(id) ?? [];
      arr.push(Number(rev.rating));
      ratingsByGh.set(id, arr);
    }
  }

  return ghRows.map((gh) => {
    const id = String(gh.id);
    const propId = gh.property_id ? String(gh.property_id) : null;
    const propRel = gh.properties as unknown as {
      id?: string;
      title?: string;
      description?: string;
      moderation_status?: string;
      availability_status?: string;
      expires_at?: string | null;
      neighbourhood?: string | null;
      address?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      price_minor_units?: number;
      owner_user_id?: string;
    } | null;

    const regRel = gh.regions as unknown as { code?: string } | null;
    const cityRel = gh.cities as unknown as { slug?: string; name_en?: string } | null;
    const countryRel = gh.countries as unknown as { iso_code?: string } | null;
    const ownerRel = gh.profiles as unknown as {
      id?: string;
      full_name?: string;
      primary_account_category?: string;
      verification_status?: string;
    } | null;
    const agencyRel = gh.agencies as unknown as {
      id?: string;
      name?: string;
      verification_status?: string;
    } | null;

    const details = detailsByGh.get(id) ?? null;
    const policy = policyByGh.get(id) ?? null;
    const roomTypes = roomsByGh.get(id) ?? [];
    const propPhotos = propId ? signedPropPhotosByProp.get(propId) ?? [] : [];
    const roomPhotos = roomTypes.flatMap((rt) =>
      rt.images.map((im) => im.publicUrl).filter((u): u is string => Boolean(u)),
    );
    const galleryPhotos = Array.from(new Set([...propPhotos, ...roomPhotos]));
    const coverPhotoUrl = galleryPhotos[0] ?? null;

    const rates = roomTypes
      .filter((r) => r.isActive)
      .map((r) => r.nightlyRateMinorUnits)
      .filter((r) => r > 0);
    const startingRate =
      rates.length > 0
        ? Math.min(...rates)
        : propRel?.price_minor_units
          ? Number(propRel.price_minor_units)
          : null;

    const ratings = ratingsByGh.get(id) ?? [];
    const reviewSummary: GuesthouseReviewAggregate | null =
      ratings.length > 0
        ? {
            reviewCount: ratings.length,
            averageRating: Number(
              (ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(2),
            ),
          }
        : null;

    return {
      id,
      propertyId: propId,
      operatorUserId: String(gh.operator_user_id),
      agencyId: gh.agency_id ? String(gh.agency_id) : null,
      name: String(gh.name || propRel?.title || 'Guesthouse'),
      slug: gh.slug ? String(gh.slug) : null,
      guesthouseType: (gh.guesthouse_type ?? 'guesthouse') as GuesthouseSummary['guesthouseType'],
      shortSummary: gh.short_summary ? String(gh.short_summary) : null,
      description: gh.description ? String(gh.description) : propRel?.description ? String(propRel.description) : null,
      verificationStatus: (gh.verification_status ?? 'pending') as VerificationStatus,
      countryCode: countryRel?.iso_code ?? 'CM',
      regionCode: regRel?.code ?? 'CE',
      citySlug: cityRel?.slug ?? 'yaounde',
      cityName: cityRel?.name_en ?? 'Yaounde',
      neighbourhood: gh.neighbourhood ? String(gh.neighbourhood) : propRel?.neighbourhood ?? null,
      address: gh.address ? String(gh.address) : propRel?.address ?? null,
      latitude:
        gh.latitude !== null && gh.latitude !== undefined
          ? Number(gh.latitude)
          : propRel?.latitude ?? null,
      longitude:
        gh.longitude !== null && gh.longitude !== undefined
          ? Number(gh.longitude)
          : propRel?.longitude ?? null,
      defaultCurrency: (gh.default_currency ?? 'XAF') as CurrencyCode,
      isActive: gh.is_active !== false,
      moderationStatus: propRel?.moderation_status ?? null,
      availabilityStatus: propRel?.availability_status ?? null,
      startingNightlyRateMinorUnits: startingRate,
      maxRoomGuests: roomTypes.reduce((max, r) => Math.max(max, r.maxGuests), 0),
      totalRoomUnits: roomTypes.reduce((sum, r) => sum + r.roomsCount, 0),
      roomTypesCount: roomTypes.length,
      coverPhotoUrl,
      galleryPhotos,
      amenities: Array.from(
        new Set([...(details?.amenities ?? []), ...roomTypes.flatMap((r) => r.amenities)]),
      ),
      details,
      cancellationPolicy: policy,
      advertiser: ownerRel
        ? {
            id: String(ownerRel.id ?? gh.operator_user_id),
            fullName: String(ownerRel.full_name ?? 'Hospitality Operator'),
            accountCategory: String(ownerRel.primary_account_category ?? 'guesthouse_operator'),
            verificationStatus: (ownerRel.verification_status ?? 'unverified') as VerificationStatus,
            agencyId: agencyRel?.id ? String(agencyRel.id) : null,
            agencyName: agencyRel?.name ? String(agencyRel.name) : null,
            agencyVerificationStatus: (agencyRel?.verification_status ?? null) as VerificationStatus | null,
          }
        : null,
      reviewSummary,
      roomTypes,
    };
  });
}

async function computeRoomTypeAvailabilityFromDb(
  serviceClient: SupabaseClient,
  roomType: RoomTypeRecord,
  startDate: string,
  endDate: string,
): Promise<RoomAvailabilityDay[]> {
  const [{ data: overrideRows }, { data: blockRows }, { data: resRows }] = await Promise.all([
    serviceClient
      .from('room_availability')
      .select('stay_date, available_units_override, custom_rate_minor_units, is_closed')
      .eq('room_type_id', roomType.id)
      .gte('stay_date', startDate)
      .lt('stay_date', endDate),
    serviceClient
      .from('room_maintenance_blocks')
      .select('start_date, end_date, units_blocked, is_active')
      .eq('room_type_id', roomType.id)
      .eq('is_active', true)
      .lt('start_date', endDate)
      .gt('end_date', startDate),
    serviceClient
      .from('reservations')
      .select('check_in_date, check_out_date, rooms_requested, status, hold_expires_at')
      .eq('room_type_id', roomType.id)
      .is('deleted_at', null)
      .in('status', ['pending', 'accepted', 'confirmed'])
      .lt('check_in_date', endDate)
      .gt('check_out_date', startDate),
  ]);

  return computeRoomAvailabilityRange({
    roomTypeId: roomType.id,
    roomsCount: roomType.roomsCount,
    baseRateMinorUnits: roomType.nightlyRateMinorUnits,
    weekendRateMinorUnits: roomType.weekendRateMinorUnits,
    seasonalPricing: roomType.seasonalPricing,
    startDate,
    endDate,
    overrides: (overrideRows ?? []).map((o) => ({
      stayDate: String(o.stay_date),
      availableUnitsOverride:
        o.available_units_override !== null && o.available_units_override !== undefined
          ? Number(o.available_units_override)
          : null,
      customRateMinorUnits:
        o.custom_rate_minor_units !== null && o.custom_rate_minor_units !== undefined
          ? Number(o.custom_rate_minor_units)
          : null,
      isClosed: Boolean(o.is_closed),
    })),
    maintenanceBlocks: (blockRows ?? []).map((b) => ({
      startDate: String(b.start_date),
      endDate: String(b.end_date),
      unitsBlocked: Number(b.units_blocked ?? 1),
      isActive: Boolean(b.is_active),
    })),
    reservations: (resRows ?? []).map((r) => ({
      checkInDate: String(r.check_in_date),
      checkOutDate: String(r.check_out_date),
      roomsRequested: Number(r.rooms_requested ?? 1),
      status: String(r.status) as ReservationStatus,
      holdExpiresAt: r.hold_expires_at ? String(r.hold_expires_at) : null,
    })),
  });
}

async function mapReservationRows(
  serviceClient: SupabaseClient,
  rows: Array<Record<string, unknown>>,
): Promise<ReservationRecord[]> {
  if (rows.length === 0) return [];
  const resIds = rows.map((r) => String(r.id));
  const ghIds = Array.from(new Set(rows.map((r) => String(r.guesthouse_id))));

  const [{ data: guestsRows }, { data: historyRows }, { data: detailsRows }] = await Promise.all([
    serviceClient.from('reservation_guests').select('*').in('reservation_id', resIds),
    serviceClient
      .from('reservation_status_history')
      .select('*')
      .in('reservation_id', resIds)
      .order('created_at', { ascending: false }),
    serviceClient
      .from('guesthouse_details')
      .select('guesthouse_id, contact_phone, contact_email')
      .in('guesthouse_id', ghIds),
  ]);

  const guestsByRes = new Map<string, ReservationRecord['guests']>();
  for (const g of guestsRows ?? []) {
    const rid = String(g.reservation_id);
    const list = guestsByRes.get(rid) ?? [];
    list.push({
      id: String(g.id),
      reservationId: rid,
      fullName: String(g.full_name),
      guestType: (g.guest_type === 'child' ? 'child' : 'adult') as 'adult' | 'child',
      phoneNumber: g.phone_number ? String(g.phone_number) : null,
      email: g.email ? String(g.email) : null,
      isPrimary: Boolean(g.is_primary),
    });
    guestsByRes.set(rid, list);
  }

  const historyByRes = new Map<string, ReservationRecord['statusHistory']>();
  for (const h of historyRows ?? []) {
    const rid = String(h.reservation_id);
    const list = historyByRes.get(rid) ?? [];
    list.push({
      id: String(h.id),
      reservationId: rid,
      fromStatus: h.from_status ? (String(h.from_status) as ReservationStatus) : null,
      toStatus: String(h.to_status) as ReservationStatus,
      actorUserId: h.actor_user_id ? String(h.actor_user_id) : null,
      actorRole: h.actor_role ? String(h.actor_role) : null,
      reason: h.reason ? String(h.reason) : null,
      notes: h.notes ? String(h.notes) : null,
      createdAt: String(h.created_at),
    });
    historyByRes.set(rid, list);
  }

  const contactByGh = new Map<string, { phone: string | null; email: string | null }>();
  for (const d of detailsRows ?? []) {
    contactByGh.set(String(d.guesthouse_id), {
      phone: d.contact_phone ? String(d.contact_phone) : null,
      email: d.contact_email ? String(d.contact_email) : null,
    });
  }

  return rows.map((row) => {
    const rid = String(row.id);
    const ghId = String(row.guesthouse_id);
    const ghRel = row.guesthouses as unknown as {
      name?: string;
      neighbourhood?: string | null;
      cities?: { name_en?: string } | null;
    } | null;
    const rtRel = row.room_types as unknown as { name?: string } | null;
    const contact = contactByGh.get(ghId);

    return {
      id: rid,
      bookingReference: row.booking_reference ? String(row.booking_reference) : null,
      guestUserId: String(row.guest_user_id),
      guesthouseId: ghId,
      propertyId: row.property_id ? String(row.property_id) : null,
      roomTypeId: String(row.room_type_id),
      guesthouseName: String(ghRel?.name ?? 'Guesthouse'),
      guesthouseCity: String(ghRel?.cities?.name_en ?? 'Yaounde'),
      guesthouseNeighbourhood: ghRel?.neighbourhood ? String(ghRel.neighbourhood) : null,
      guesthouseCoverUrl: null,
      roomTypeName: String(rtRel?.name ?? 'Room'),
      checkInDate: String(row.check_in_date ?? ''),
      checkOutDate: String(row.check_out_date ?? ''),
      nightsCount: Number(row.nights_count ?? 1),
      roomsRequested: Number(row.rooms_requested ?? 1),
      adultsCount: Number(row.adults_count ?? 1),
      childrenCount: Number(row.children_count ?? 0),
      nightlySubtotalMinorUnits: Number(row.nightly_subtotal_minor_units ?? 0),
      weekendSurchargeMinorUnits: Number(row.weekend_surcharge_minor_units ?? 0),
      feesMinorUnits: Number(row.fees_minor_units ?? 0),
      totalMinorUnits: Number(row.total_minor_units ?? 0),
      currency: (row.currency_code ?? 'XAF') as CurrencyCode,
      status: String(row.status) as ReservationStatus,
      paymentStatus: 'unpaid_phase4',
      pricingBreakdown: Array.isArray(row.pricing_breakdown)
        ? (row.pricing_breakdown as ReservationRecord['pricingBreakdown'])
        : [],
      cancellationPolicySnapshot: (row.cancellation_policy_snapshot ?? null) as ReservationRecord['cancellationPolicySnapshot'],
      guestContactName: row.guest_contact_name ? String(row.guest_contact_name) : null,
      guestContactPhone: row.guest_contact_phone ? String(row.guest_contact_phone) : null,
      guestContactEmail: row.guest_contact_email ? String(row.guest_contact_email) : null,
      arrivalTimeNote: row.arrival_time_note ? String(row.arrival_time_note) : null,
      specialRequests: row.special_requests ? String(row.special_requests) : null,
      holdExpiresAt: row.hold_expires_at ? String(row.hold_expires_at) : null,
      acceptedAt: row.accepted_at ? String(row.accepted_at) : null,
      confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
      rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
      cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
      expiredAt: row.expired_at ? String(row.expired_at) : null,
      completedAt: row.completed_at ? String(row.completed_at) : null,
      rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
      cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      guests: guestsByRes.get(rid) ?? [],
      statusHistory: historyByRes.get(rid) ?? [],
      operatorContactPhone: contact?.phone ?? null,
      operatorContactEmail: contact?.email ?? null,
    };
  });
}

const GUESTHOUSE_SELECT = `
  id, property_id, operator_user_id, agency_id, country_id, region_id, city_id,
  name, slug, guesthouse_type, short_summary, description, neighbourhood, address,
  latitude, longitude, default_currency, verification_status, is_active, created_at, updated_at,
  countries(iso_code),
  regions(code),
  cities(slug, name_en),
  profiles!guesthouses_operator_user_id_fkey(id, full_name, primary_account_category, verification_status),
  agencies(id, name, verification_status),
  properties!inner(id, title, description, moderation_status, availability_status, expires_at, deleted_at, neighbourhood, address, latitude, longitude, price_minor_units, owner_user_id)
`;

export function createPhase4GuesthouseRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: Phase4RouteDeps) {
  const router = Router();

  // ============================================================================
  // 1. PUBLIC GUESTHOUSE DISCOVERY & REAL AVAILABILITY SEARCH
  // ============================================================================
  router.get('/guesthouses', async (req, res) => {
    const parsed = guesthouseSearchSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search parameters.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({ items: [], total: 0, source: 'unconfigured' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    const filters = parsed.data;
    const nowIso = new Date().toISOString();

    let query = serviceClient
      .from('guesthouses')
      .select(GUESTHOUSE_SELECT)
      .is('deleted_at', null)
      .eq('is_active', true)
      .is('properties.deleted_at', null)
      .in('properties.moderation_status', ['approved', 'published'])
      .eq('properties.availability_status', 'available')
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`, { foreignTable: 'properties' });

    if (filters.guesthouseType) {
      query = query.eq('guesthouse_type', filters.guesthouseType);
    }

    if (filters.regionCode) {
      const { data: regRow } = await serviceClient
        .from('regions')
        .select('id')
        .eq('code', filters.regionCode)
        .maybeSingle();
      if (regRow) query = query.eq('region_id', regRow.id);
    }

    if (filters.citySlug) {
      const { data: cityRow } = await serviceClient
        .from('cities')
        .select('id')
        .eq('slug', filters.citySlug)
        .maybeSingle();
      if (cityRow) query = query.eq('city_id', cityRow.id);
    }

    if (filters.destination?.trim()) {
      const kw = filters.destination.trim().replace(/[,%()]/g, ' ');
      query = query.or(
        `name.ilike.%${kw}%,neighbourhood.ilike.%${kw}%,short_summary.ilike.%${kw}%`,
      );
    }

    const { data: rawRows, error } = await query.order('created_at', { ascending: false }).limit(60);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    let items = await hydrateGuesthouseList(
      serviceClient,
      (rawRows ?? []) as unknown as Array<Record<string, unknown>>,
    );

    const hasDateQuery = Boolean(filters.checkInDate && filters.checkOutDate);
    const totalGuestsReq = (filters.adults ?? 1) + (filters.children ?? 0);
    const roomsReq = filters.rooms ?? 1;

    if (hasDateQuery && filters.checkInDate && filters.checkOutDate) {
      const filteredWithAvailability: GuesthouseSummary[] = [];

      for (const gh of items) {
        const availableRoomTypes: RoomTypeRecord[] = [];
        for (const rt of gh.roomTypes ?? []) {
          if (!rt.isActive) continue;
          if (totalGuestsReq > rt.maxGuests * roomsReq) continue;
          if (roomsReq > rt.roomsCount) continue;

          const days = await computeRoomTypeAvailabilityFromDb(
            serviceClient,
            rt,
            filters.checkInDate,
            filters.checkOutDate,
          );
          const quote = buildStayQuote({
            roomTypeId: rt.id,
            roomTypeName: rt.name,
            baseRateMinorUnits: rt.nightlyRateMinorUnits,
            maxGuests: rt.maxGuests,
            minStayNights: rt.minStayNights,
            maxStayNights: rt.maxStayNights,
            cleaningFeeMinorUnits: gh.details?.cleaningFeeMinorUnits ?? 0,
            serviceFeeMinorUnits: gh.details?.serviceFeeMinorUnits ?? 0,
            checkInDate: filters.checkInDate,
            checkOutDate: filters.checkOutDate,
            roomsRequested: roomsReq,
            adultsCount: filters.adults ?? 1,
            childrenCount: filters.children ?? 0,
            availabilityDays: days,
          });

          if (quote.isAvailable) {
            availableRoomTypes.push({
              ...rt,
              minAvailableUnits: quote.availableUnitsForStay,
              quotedNightlyAvgMinorUnits: Math.round(
                quote.nightlySubtotalMinorUnits / Math.max(quote.nightsCount, 1),
              ),
              quotedTotalMinorUnits: quote.totalMinorUnits,
            });
          }
        }

        if (availableRoomTypes.length > 0) {
          filteredWithAvailability.push({
            ...gh,
            roomTypes: availableRoomTypes,
            startingNightlyRateMinorUnits: Math.min(
              ...availableRoomTypes.map((r) => r.nightlyRateMinorUnits),
            ),
          });
        }
      }
      items = filteredWithAvailability;
    } else if (filters.adults || filters.children || filters.rooms) {
      items = items.filter((gh) =>
        (gh.roomTypes ?? []).some(
          (rt) => rt.isActive && rt.roomsCount >= roomsReq && rt.maxGuests * roomsReq >= totalGuestsReq,
        ),
      );
    }

    if (typeof filters.minPrice === 'number') {
      items = items.filter(
        (gh) => (gh.startingNightlyRateMinorUnits ?? 0) >= filters.minPrice!,
      );
    }
    if (typeof filters.maxPrice === 'number') {
      items = items.filter(
        (gh) => (gh.startingNightlyRateMinorUnits ?? Number.MAX_SAFE_INTEGER) <= filters.maxPrice!,
      );
    }

    if (filters.sort === 'price_asc') {
      items.sort(
        (a, b) => (a.startingNightlyRateMinorUnits ?? 0) - (b.startingNightlyRateMinorUnits ?? 0),
      );
    } else if (filters.sort === 'price_desc') {
      items.sort(
        (a, b) => (b.startingNightlyRateMinorUnits ?? 0) - (a.startingNightlyRateMinorUnits ?? 0),
      );
    }

    res.json({ items, total: items.length, source: 'supabase' });
  });

  // ============================================================================
  // 2. PUBLIC GUESTHOUSE DETAIL & ROOM AVAILABILITY / PRICING QUOTE
  // ============================================================================
  router.get('/guesthouses/:id', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid guesthouse UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(404).json({ error: 'Guesthouse not found.' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    const nowIso = new Date().toISOString();
    const { data: ghRow, error } = await serviceClient
      .from('guesthouses')
      .select(GUESTHOUSE_SELECT)
      .or(`id.eq.${id},property_id.eq.${id}`)
      .is('deleted_at', null)
      .eq('is_active', true)
      .is('properties.deleted_at', null)
      .in('properties.moderation_status', ['approved', 'published'])
      .eq('properties.availability_status', 'available')
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`, { foreignTable: 'properties' })
      .maybeSingle();

    if (error || !ghRow) {
      res.status(404).json({ error: 'Guesthouse not found or not yet approved for public booking.' });
      return;
    }

    const [guesthouse] = await hydrateGuesthouseList(serviceClient, [
      ghRow as unknown as Record<string, unknown>,
    ]);

    const today = getDoualaTodayDateString();
    const defaultEnd = addDaysToDateOnly(today, 30);

    const roomCalendars: Record<string, RoomAvailabilityDay[]> = {};
    for (const rt of guesthouse.roomTypes ?? []) {
      roomCalendars[rt.id] = await computeRoomTypeAvailabilityFromDb(
        serviceClient,
        rt,
        today,
        defaultEnd,
      );
    }

    res.json({ guesthouse, roomCalendars });
  });

  router.get('/guesthouses/:id/availability', async (req, res) => {
    const guesthouseId = req.params.id;
    const roomTypeId = typeof req.query.roomTypeId === 'string' ? req.query.roomTypeId : '';
    const checkInDate = typeof req.query.checkInDate === 'string' ? req.query.checkInDate : '';
    const checkOutDate = typeof req.query.checkOutDate === 'string' ? req.query.checkOutDate : '';
    const roomsRequested = Math.max(Number(req.query.rooms) || 1, 1);
    const adultsCount = Math.max(Number(req.query.adults) || 1, 1);
    const childrenCount = Math.max(Number(req.query.children) || 0, 0);

    if (!UUID_RE.test(guesthouseId) || !UUID_RE.test(roomTypeId)) {
      res.status(400).json({ error: 'Invalid guesthouseId or roomTypeId.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: ghRow } = await serviceClient
      .from('guesthouses')
      .select(GUESTHOUSE_SELECT)
      .eq('id', guesthouseId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .in('properties.moderation_status', ['approved', 'published'])
      .eq('properties.availability_status', 'available')
      .maybeSingle();

    if (!ghRow) {
      res.status(404).json({ error: 'Bookable guesthouse not found.' });
      return;
    }

    const [guesthouse] = await hydrateGuesthouseList(serviceClient, [
      ghRow as unknown as Record<string, unknown>,
    ]);
    const roomType = (guesthouse.roomTypes ?? []).find((r) => r.id === roomTypeId);
    if (!roomType) {
      res.status(404).json({ error: 'Room type not found in this guesthouse.' });
      return;
    }

    const startDate = isValidDateOnlyString(checkInDate) ? checkInDate : getDoualaTodayDateString();
    const endDate =
      isValidDateOnlyString(checkOutDate) && checkOutDate > startDate
        ? checkOutDate
        : addDaysToDateOnly(startDate, 30);

    const days = await computeRoomTypeAvailabilityFromDb(
      serviceClient,
      roomType,
      startDate,
      endDate,
    );

    const quote =
      isValidDateOnlyString(checkInDate) && isValidDateOnlyString(checkOutDate)
        ? buildStayQuote({
            roomTypeId: roomType.id,
            roomTypeName: roomType.name,
            baseRateMinorUnits: roomType.nightlyRateMinorUnits,
            maxGuests: roomType.maxGuests,
            minStayNights: roomType.minStayNights,
            maxStayNights: roomType.maxStayNights,
            cleaningFeeMinorUnits: guesthouse.details?.cleaningFeeMinorUnits ?? 0,
            serviceFeeMinorUnits: guesthouse.details?.serviceFeeMinorUnits ?? 0,
            checkInDate,
            checkOutDate,
            roomsRequested,
            adultsCount,
            childrenCount,
            availabilityDays: days,
          })
        : null;

    res.json({ roomType, days, quote });
  });

  // ============================================================================
  // 3. GUEST RESERVATIONS (CREATE ATOMIC, MY HISTORY, DETAIL, CANCEL)
  // ============================================================================
  router.post('/reservations', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = createReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reservation payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const d = parsed.data;
    const { data: created, error } = await serviceClient.rpc('create_reservation_atomic', {
      p_guest_user_id: req.authUserId,
      p_guesthouse_id: d.guesthouseId,
      p_room_type_id: d.roomTypeId,
      p_check_in_date: d.checkInDate,
      p_check_out_date: d.checkOutDate,
      p_rooms_requested: d.roomsRequested,
      p_adults_count: d.adultsCount,
      p_children_count: d.childrenCount,
      p_guest_contact_name: d.guestContactName,
      p_guest_contact_phone: d.guestContactPhone,
      p_guest_contact_email: d.guestContactEmail,
      p_arrival_time_note: d.arrivalTimeNote ?? null,
      p_special_requests: d.specialRequests ?? null,
      p_idempotency_key: d.idempotencyKey ?? null,
      p_extra_guests: d.extraGuests,
    });

    if (error || !created) {
      const msg = error?.message ?? 'Unable to submit reservation.';
      const status = /Insufficient availability|exceeds|must be|cannot|approved/i.test(msg) ? 409 : 400;
      res.status(status).json({ error: msg });
      return;
    }

    const { data: hydratedRow } = await serviceClient
      .from('reservations')
      .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
      .eq('id', created.id)
      .single();

    const [reservation] = hydratedRow
      ? await mapReservationRows(serviceClient, [hydratedRow as unknown as Record<string, unknown>])
      : [];

    const { data: ghOwnerRow } = await serviceClient
      .from('guesthouses')
      .select('owner_user_id, name')
      .eq('id', d.guesthouseId)
      .maybeSingle();

    if (ghOwnerRow?.owner_user_id && String(ghOwnerRow.owner_user_id) !== req.authUserId) {
      await dispatchPlatformNotification(serviceClient, {
        userId: String(ghOwnerRow.owner_user_id),
        guesthouseId: d.guesthouseId,
        reservationId: String(created.id),
        type: 'reservation_requested',
        titleEn: 'New short-stay reservation request',
        titleFr: 'Nouvelle demande de reservation',
        bodyEn: `${d.guestContactName} requested ${d.roomsRequested} room(s) at ${String(ghOwnerRow.name ?? 'your guesthouse')} (${d.checkInDate} → ${d.checkOutDate}).`,
        bodyFr: `${d.guestContactName} a demande ${d.roomsRequested} chambre(s) a ${String(ghOwnerRow.name ?? 'votre residence')} (${d.checkInDate} → ${d.checkOutDate}).`,
        sendEmail: true,
        sendPush: true,
      });
    }

    res.status(201).json({ reservation });
  });

  router.get('/reservations/my', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    const { data, error } = await serviceClient
      .from('reservations')
      .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
      .eq('guest_user_id', req.authUserId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const reservations = await mapReservationRows(
      serviceClient,
      (data ?? []) as unknown as Array<Record<string, unknown>>,
    );

    res.json({ reservations });
  });

  router.get('/reservations/:id', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid reservation UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('reservations')
      .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();

    if (error || !data) {
      res.status(404).json({ error: 'Reservation not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const isGuest = String(data.guest_user_id) === req.authUserId;
    const opAccess = await canUserManageGuesthouse(
      serviceClient,
      String(data.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );

    if (!isGuest && !opAccess.allowed) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this reservation.' });
      return;
    }

    const [reservation] = await mapReservationRows(serviceClient, [
      data as unknown as Record<string, unknown>,
    ]);
    res.json({ reservation });
  });

  router.post('/reservations/:id/cancel', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({ error: 'Invalid reservation UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('reservations')
      .select('*, guesthouse_details:guesthouses(guesthouse_details(check_in_time))')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Reservation not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const isGuest = String(existing.guest_user_id) === req.authUserId;
    const opAccess = await canUserManageGuesthouse(
      serviceClient,
      String(existing.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );

    if (!isGuest && !opAccess.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot cancel another guest reservation.' });
      return;
    }

    if (isGuest && !opAccess.allowed) {
      const eligibility = evaluateCancellationEligibility({
        status: String(existing.status) as ReservationStatus,
        checkInDate: String(existing.check_in_date),
        policy: existing.cancellation_policy_snapshot as Partial<CancellationPolicyRecord>,
      });
      if (!eligibility.canCancel) {
        res.status(409).json({ error: eligibility.reasonIfBlocked ?? 'Cancellation window closed.' });
        return;
      }
    }

    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 300)
        : isGuest
          ? 'Cancelled by guest'
          : 'Cancelled by guesthouse operator';

    const { error: rpcErr } = await serviceClient.rpc('transition_reservation_status', {
      p_reservation_id: id,
      p_actor_user_id: req.authUserId,
      p_next_status: 'cancelled',
      p_reason: reason,
      p_notes: null,
      p_is_admin_override: isAdminUser,
    });

    if (rpcErr) {
      res.status(400).json({ error: rpcErr.message });
      return;
    }

    const { data: ghRow } = await serviceClient
      .from('guesthouses')
      .select('owner_user_id, name')
      .eq('id', existing.guesthouse_id)
      .maybeSingle();

    const targetNotifyUserId =
      isGuest && ghRow?.owner_user_id && String(ghRow.owner_user_id) !== req.authUserId
        ? String(ghRow.owner_user_id)
        : !isGuest && String(existing.guest_user_id) !== req.authUserId
          ? String(existing.guest_user_id)
          : null;

    if (targetNotifyUserId) {
      await dispatchPlatformNotification(serviceClient, {
        userId: targetNotifyUserId,
        guesthouseId: String(existing.guesthouse_id),
        reservationId: id,
        type: 'reservation_cancelled',
        titleEn: 'Reservation cancelled',
        titleFr: 'Reservation annulee',
        bodyEn: `Reservation at ${String(ghRow?.name ?? 'Guesthouse')} (${existing.check_in_date} → ${existing.check_out_date}) was cancelled: ${reason}.`,
        bodyFr: `La reservation a ${String(ghRow?.name ?? 'la residence')} (${existing.check_in_date} → ${existing.check_out_date}) a ete annulee : ${reason}.`,
        sendEmail: true,
        sendPush: true,
      });
    }

    res.json({ ok: true, status: 'cancelled' });
  });

  // ============================================================================
  // 4. OPERATOR HOSPITALITY MANAGEMENT ROUTES
  // ============================================================================
  router.get('/operator/guesthouses', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const { data: memberRows } = await serviceClient
      .from('agency_members')
      .select('agency_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .is('deleted_at', null);

    const agencyIds = (memberRows ?? []).map((m) => String(m.agency_id));

    await syncOperatorShortStayProperties(serviceClient, userId, agencyIds);

    let ghQuery = serviceClient
      .from('guesthouses')
      .select(GUESTHOUSE_SELECT)
      .is('deleted_at', null)
      .is('properties.deleted_at', null)
      .order('created_at', { ascending: false });

    if (agencyIds.length > 0) {
      ghQuery = ghQuery.or(`operator_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
    } else {
      ghQuery = ghQuery.eq('operator_user_id', userId);
    }

    const { data: ghRows, error } = await ghQuery;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const guesthouses = await hydrateGuesthouseList(
      serviceClient,
      (ghRows ?? []) as unknown as Array<Record<string, unknown>>,
      { includeInactiveRooms: true, includeInventory: true },
    );

    res.json({ guesthouses });
  });

  router.put('/operator/guesthouses/:id/details', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const guesthouseId = req.params.id;
    const parsed = guesthouseDetailsUpsertSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(guesthouseId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid guesthouse ID.' : (parsed.error.issues[0]?.message ?? 'Invalid details payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: you do not manage this guesthouse.' });
      return;
    }

    const d = parsed.data;
    if (d.guesthouseType || d.shortSummary !== undefined) {
      await serviceClient
        .from('guesthouses')
        .update({
          ...(d.guesthouseType ? { guesthouse_type: d.guesthouseType } : {}),
          ...(d.shortSummary !== undefined ? { short_summary: d.shortSummary } : {}),
        })
        .eq('id', guesthouseId);
    }

    const { data: details, error } = await serviceClient
      .from('guesthouse_details')
      .upsert(
        {
          guesthouse_id: guesthouseId,
          check_in_time: d.checkInTime,
          check_out_time: d.checkOutTime,
          early_checkin_policy: d.earlyCheckinPolicy ?? null,
          late_checkout_policy: d.lateCheckoutPolicy ?? null,
          reception_hours: d.receptionHours ?? null,
          house_rules: d.houseRules ?? null,
          quiet_hours: d.quietHours ?? null,
          contact_phone: d.contactPhone ?? null,
          contact_email: d.contactEmail ?? null,
          whatsapp_contact: d.whatsappContact ?? null,
          smoking_allowed: d.smokingAllowed,
          pets_allowed: d.petsAllowed,
          events_allowed: d.eventsAllowed,
          breakfast_included: d.breakfastIncluded,
          instant_confirm_enabled: d.instantConfirmEnabled,
          hold_expiry_hours: d.holdExpiryHours,
          service_fee_minor_units: d.serviceFeeMinorUnits,
          cleaning_fee_minor_units: d.cleaningFeeMinorUnits,
          amenities: d.amenities,
        },
        { onConflict: 'guesthouse_id' },
      )
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ details: mapDetailsRow(details as Record<string, unknown>) });
  });

  router.put('/operator/guesthouses/:id/cancellation-policy', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const guesthouseId = req.params.id;
    const parsed = cancellationPolicyUpsertSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(guesthouseId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid guesthouse ID.' : (parsed.error.issues[0]?.message ?? 'Invalid policy payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const d = parsed.data;
    await serviceClient
      .from('reservation_cancellation_policies')
      .update({ is_default: false, is_active: false })
      .eq('guesthouse_id', guesthouseId)
      .eq('is_default', true);

    const { data: policy, error } = await serviceClient
      .from('reservation_cancellation_policies')
      .insert({
        guesthouse_id: guesthouseId,
        policy_type: d.policyType,
        name_en: d.nameEn,
        name_fr: d.nameFr,
        description_en: d.descriptionEn,
        description_fr: d.descriptionFr,
        free_cancellation_hours_before_checkin: d.freeCancellationHoursBeforeCheckin,
        refund_percentage_before_cutoff: d.refundPercentageBeforeCutoff,
        refund_percentage_after_cutoff: d.refundPercentageAfterCutoff,
        is_default: true,
        is_active: true,
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ policy: mapCancellationPolicyRow(policy as Record<string, unknown>) });
  });

  router.post('/operator/room-types', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = roomTypeUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid room type payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const d = parsed.data;
    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, d.guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: you do not manage this guesthouse.' });
      return;
    }

    const slug = `${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${crypto.randomUUID().slice(0, 4)}`;
    const { data: created, error } = await serviceClient
      .from('room_types')
      .insert({
        guesthouse_id: d.guesthouseId,
        name: d.name,
        slug,
        description: d.description,
        room_category: d.roomCategory,
        nightly_rate_minor_units: d.nightlyRateMinorUnits,
        weekend_rate_minor_units: d.weekendRateMinorUnits ?? null,
        seasonal_pricing: d.seasonalPricing,
        currency_code: 'XAF',
        max_adults: d.maxAdults,
        max_children: d.maxChildren,
        max_guests: d.maxGuests,
        rooms_count: d.roomsCount,
        bed_configuration: d.bedConfiguration,
        room_size_sqm: d.roomSizeSqm ?? null,
        min_stay_nights: d.minStayNights,
        max_stay_nights: d.maxStayNights,
        amenities: d.amenities,
        breakfast_included: d.breakfastIncluded,
        is_active: d.isActive,
      })
      .select('*')
      .single();

    if (error || !created) {
      res.status(400).json({ error: error?.message ?? 'Unable to create room category.' });
      return;
    }

    // Generate individual room inventory units
    const prefix = (d.generateUnitsPrefix || 'RM').toUpperCase();
    const unitRows = Array.from({ length: d.roomsCount }, (_, idx) => ({
      room_type_id: created.id,
      guesthouse_id: d.guesthouseId,
      unit_code: `${prefix}-${101 + idx}`,
      floor_label: idx < 10 ? 'Ground' : `Floor ${Math.floor(idx / 10)}`,
      status: 'active',
    }));
    await serviceClient.from('room_inventory').insert(unitRows);

    res.status(201).json({
      roomType: mapRoomTypeRow(created as Record<string, unknown>, []),
    });
  });

  router.patch('/operator/room-types/:roomTypeId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const roomTypeId = req.params.roomTypeId;
    const parsed = roomTypeUpsertSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(roomTypeId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid room type ID.' : (parsed.error.issues[0]?.message ?? 'Invalid room type payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const d = parsed.data;
    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, d.guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { data: updated, error } = await serviceClient
      .from('room_types')
      .update({
        name: d.name,
        description: d.description,
        room_category: d.roomCategory,
        nightly_rate_minor_units: d.nightlyRateMinorUnits,
        weekend_rate_minor_units: d.weekendRateMinorUnits ?? null,
        seasonal_pricing: d.seasonalPricing,
        max_adults: d.maxAdults,
        max_children: d.maxChildren,
        max_guests: d.maxGuests,
        rooms_count: d.roomsCount,
        bed_configuration: d.bedConfiguration,
        room_size_sqm: d.roomSizeSqm ?? null,
        min_stay_nights: d.minStayNights,
        max_stay_nights: d.maxStayNights,
        amenities: d.amenities,
        breakfast_included: d.breakfastIncluded,
        is_active: d.isActive,
      })
      .eq('id', roomTypeId)
      .eq('guesthouse_id', d.guesthouseId)
      .select('*')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message ?? 'Unable to update room category.' });
      return;
    }

    res.json({ roomType: mapRoomTypeRow(updated as Record<string, unknown>, []) });
  });

  router.delete('/operator/room-types/:roomTypeId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const roomTypeId = req.params.roomTypeId;
    if (!UUID_RE.test(roomTypeId)) {
      res.status(400).json({ error: 'Invalid roomTypeId.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: rt } = await serviceClient
      .from('room_types')
      .select('id, guesthouse_id')
      .eq('id', roomTypeId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!rt) {
      res.status(404).json({ error: 'Room category not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(
      serviceClient,
      String(rt.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const today = getDoualaTodayDateString();
    const { count: activeBookingCount } = await serviceClient
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('room_type_id', roomTypeId)
      .is('deleted_at', null)
      .in('status', ['pending', 'accepted', 'confirmed'])
      .gt('check_out_date', today);

    if ((activeBookingCount ?? 0) > 0) {
      res.status(409).json({
        error: 'Cannot delete room category with active or upcoming reservations. Disable it instead.',
      });
      return;
    }

    await serviceClient
      .from('room_types')
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq('id', roomTypeId);

    res.json({ ok: true });
  });

  // Room photos signed upload + attachment inside private property-images bucket
  router.post('/operator/room-types/:roomTypeId/images/signed-upload', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const roomTypeId = req.params.roomTypeId;
    const mimeType = String(req.body?.mimeType || '');
    const fileSizeBytes = Number(req.body?.fileSizeBytes || 0);

    if (!UUID_RE.test(roomTypeId)) {
      res.status(400).json({ error: 'Invalid roomTypeId.' });
      return;
    }
    if (!MEDIA_CONSTRAINTS.allowedImageMimeTypes.includes(mimeType as never)) {
      res.status(400).json({ error: 'Unsupported image format. Use JPEG, PNG, or WEBP.' });
      return;
    }
    if (fileSizeBytes <= 0 || fileSizeBytes > MEDIA_CONSTRAINTS.maxImageBytes) {
      res.status(400).json({ error: 'Room photo must be under 10 MB.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Storage service unavailable.' });
      return;
    }

    const { data: rt } = await serviceClient
      .from('room_types')
      .select('id, guesthouse_id, guesthouses(property_id)')
      .eq('id', roomTypeId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!rt) {
      res.status(404).json({ error: 'Room category not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(
      serviceClient,
      String(rt.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const ghRel = rt.guesthouses as unknown as { property_id?: string | null } | null;
    const folderId = ghRel?.property_id ?? String(rt.guesthouse_id);
    const ext = extensionFromImageMime(mimeType);
    const storagePath = `${req.authUserId}/${folderId}/room-${roomTypeId}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;

    const { data: signed, error } = await serviceClient.storage
      .from('property-images')
      .createSignedUploadUrl(storagePath);

    if (error || !signed) {
      res.status(400).json({ error: error?.message ?? 'Could not issue upload URL.' });
      return;
    }

    res.json({
      bucket: 'property-images',
      storagePath,
      token: signed.token,
      signedUrl: signed.signedUrl,
    });
  });

  router.post('/operator/room-types/:roomTypeId/images', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const roomTypeId = req.params.roomTypeId;
    const storagePath = String(req.body?.storagePath || '').trim();
    const mimeType = req.body?.mimeType ? String(req.body.mimeType) : 'image/jpeg';
    const fileSizeBytes = Number(req.body?.fileSizeBytes || 0);
    const caption = req.body?.caption ? String(req.body.caption).slice(0, 140) : null;
    const isCover = Boolean(req.body?.isCover);

    if (!UUID_RE.test(roomTypeId) || !storagePath || storagePath.includes('..')) {
      res.status(400).json({ error: 'Invalid room photo descriptor.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: rt } = await serviceClient
      .from('room_types')
      .select('id, guesthouse_id, guesthouses(property_id)')
      .eq('id', roomTypeId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!rt) {
      res.status(404).json({ error: 'Room category not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(
      serviceClient,
      String(rt.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const ghRel = rt.guesthouses as unknown as { property_id?: string | null } | null;
    const { data: inserted, error } = await serviceClient
      .from('room_type_images')
      .insert({
        room_type_id: roomTypeId,
        guesthouse_id: rt.guesthouse_id,
        property_id: ghRel?.property_id ?? null,
        storage_bucket: 'property-images',
        storage_path: storagePath,
        caption,
        is_cover: isCover,
        mime_type: mimeType,
        file_size_bytes: fileSizeBytes,
        uploaded_by: req.authUserId,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      res.status(400).json({ error: error?.message ?? 'Unable to save room photo.' });
      return;
    }

    const signedUrl = await resolveStorageSignedUrl(
      serviceClient,
      'property-images',
      storagePath,
      null,
    );

    res.status(201).json({
      image: {
        id: String(inserted.id),
        roomTypeId,
        storageBucket: 'property-images',
        storagePath,
        publicUrl: signedUrl,
        caption,
        isCover,
        sortOrder: Number(inserted.sort_order ?? 0),
      },
    });
  });

  router.delete('/operator/room-types/:roomTypeId/images/:imageId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const { roomTypeId, imageId } = req.params;
    if (!UUID_RE.test(roomTypeId) || !UUID_RE.test(imageId)) {
      res.status(400).json({ error: 'Invalid identifiers.' });
      return;
    }
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: img } = await serviceClient
      .from('room_type_images')
      .select('id, guesthouse_id, storage_path')
      .eq('id', imageId)
      .eq('room_type_id', roomTypeId)
      .maybeSingle();

    if (!img) {
      res.status(404).json({ error: 'Photo not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(
      serviceClient,
      String(img.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    await serviceClient.from('room_type_images').delete().eq('id', imageId);
    res.json({ ok: true });
  });

  // ============================================================================
  // 5. OPERATOR AVAILABILITY CALENDAR, OVERRIDES & MAINTENANCE BLOCKS
  // ============================================================================
  router.get('/operator/guesthouses/:id/calendar', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const guesthouseId = req.params.id;
    if (!UUID_RE.test(guesthouseId)) {
      res.status(400).json({ error: 'Invalid guesthouse ID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    const startDate =
      typeof req.query.startDate === 'string' && isValidDateOnlyString(req.query.startDate)
        ? req.query.startDate
        : getDoualaTodayDateString();
    const endDate =
      typeof req.query.endDate === 'string' &&
      isValidDateOnlyString(req.query.endDate) &&
      req.query.endDate > startDate
        ? req.query.endDate
        : addDaysToDateOnly(startDate, 30);

    const [{ data: rtRows }, { data: blockRows }, { data: resRows }] = await Promise.all([
      serviceClient
        .from('room_types')
        .select('*')
        .eq('guesthouse_id', guesthouseId)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true }),
      serviceClient
        .from('room_maintenance_blocks')
        .select('*')
        .eq('guesthouse_id', guesthouseId)
        .eq('is_active', true)
        .lt('start_date', endDate)
        .gt('end_date', startDate)
        .order('start_date', { ascending: true }),
      serviceClient
        .from('reservations')
        .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
        .eq('guesthouse_id', guesthouseId)
        .is('deleted_at', null)
        .in('status', ['pending', 'accepted', 'confirmed'])
        .lt('check_in_date', endDate)
        .gt('check_out_date', startDate)
        .order('check_in_date', { ascending: true }),
    ]);

    const roomTypes = (rtRows ?? []).map((r) => mapRoomTypeRow(r as Record<string, unknown>, []));
    const calendarsByRoomType: Record<string, RoomAvailabilityDay[]> = {};
    for (const rt of roomTypes) {
      calendarsByRoomType[rt.id] = await computeRoomTypeAvailabilityFromDb(
        serviceClient,
        rt,
        startDate,
        endDate,
      );
    }

    const maintenanceBlocks: RoomMaintenanceBlock[] = (blockRows ?? []).map((b) => ({
      id: String(b.id),
      guesthouseId: String(b.guesthouse_id),
      roomTypeId: String(b.room_type_id),
      roomInventoryId: b.room_inventory_id ? String(b.room_inventory_id) : null,
      startDate: String(b.start_date),
      endDate: String(b.end_date),
      unitsBlocked: Number(b.units_blocked ?? 1),
      reasonType: String(b.reason_type) as RoomMaintenanceBlock['reasonType'],
      reasonNotes: b.reason_notes ? String(b.reason_notes) : null,
      isActive: Boolean(b.is_active),
      createdAt: String(b.created_at),
    }));

    const activeReservations = await mapReservationRows(
      serviceClient,
      (resRows ?? []) as unknown as Array<Record<string, unknown>>,
    );

    res.json({
      startDate,
      endDate,
      roomTypes,
      calendarsByRoomType,
      maintenanceBlocks,
      activeReservations,
    });
  });

  router.post('/operator/maintenance-blocks', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = maintenanceBlockCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid block payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const d = parsed.data;
    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, d.guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { data: rt } = await serviceClient
      .from('room_types')
      .select('*')
      .eq('id', d.roomTypeId)
      .eq('guesthouse_id', d.guesthouseId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!rt) {
      res.status(404).json({ error: 'Room category not found.' });
      return;
    }

    // Prevent blocking rooms already committed to confirmed reservations unless admin override
    const { data: confirmedRes } = await serviceClient
      .from('reservations')
      .select('id, booking_reference, check_in_date, check_out_date, rooms_requested')
      .eq('room_type_id', d.roomTypeId)
      .eq('status', 'confirmed')
      .is('deleted_at', null)
      .lt('check_in_date', d.endDate)
      .gt('check_out_date', d.startDate);

    const mappedRt = mapRoomTypeRow(rt as Record<string, unknown>, []);
    const currentDays = await computeRoomTypeAvailabilityFromDb(
      serviceClient,
      mappedRt,
      d.startDate,
      d.endDate,
    );

    const conflictDay = currentDays.find((day) => day.availableUnits < d.unitsBlocked);
    if (conflictDay && !(isAdminUser && d.forceAdminOverride)) {
      const refs = (confirmedRes ?? [])
        .filter((r) =>
          dateRangesOverlapHalfOpen(
            String(r.check_in_date),
            String(r.check_out_date),
            d.startDate,
            d.endDate,
          ),
        )
        .map((r) => r.booking_reference || r.id);
      res.status(409).json({
        error: `Cannot block ${d.unitsBlocked} room(s) on ${conflictDay.stayDate}: only ${conflictDay.availableUnits} free unit(s) remain${refs.length > 0 ? ` (confirmed bookings: ${refs.join(', ')})` : ''}.`,
      });
      return;
    }

    const { data: block, error } = await serviceClient
      .from('room_maintenance_blocks')
      .insert({
        guesthouse_id: d.guesthouseId,
        room_type_id: d.roomTypeId,
        room_inventory_id: d.roomInventoryId ?? null,
        start_date: d.startDate,
        end_date: d.endDate,
        units_blocked: d.unitsBlocked,
        reason_type: d.reasonType,
        reason_notes: d.reasonNotes ?? null,
        created_by: req.authUserId,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !block) {
      res.status(400).json({ error: error?.message ?? 'Unable to create block.' });
      return;
    }

    res.status(201).json({ block });
  });

  router.delete('/operator/maintenance-blocks/:blockId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const blockId = req.params.blockId;
    if (!UUID_RE.test(blockId)) {
      res.status(400).json({ error: 'Invalid block ID.' });
      return;
    }
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('room_maintenance_blocks')
      .select('id, guesthouse_id')
      .eq('id', blockId)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Block not found.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(
      serviceClient,
      String(existing.guesthouse_id),
      req.authUserId,
      isAdminUser,
    );
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    await serviceClient
      .from('room_maintenance_blocks')
      .update({ is_active: false })
      .eq('id', blockId);

    res.json({ ok: true });
  });

  router.post('/operator/availability-overrides', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = availabilityOverrideSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid availability override.' });
      return;
    }
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const d = parsed.data;
    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );
    const access = await canUserManageGuesthouse(serviceClient, d.guesthouseId, req.authUserId, isAdminUser);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('room_availability')
      .upsert(
        {
          room_type_id: d.roomTypeId,
          guesthouse_id: d.guesthouseId,
          stay_date: d.stayDate,
          available_units_override: d.availableUnitsOverride ?? null,
          custom_rate_minor_units: d.customRateMinorUnits ?? null,
          is_closed: d.isClosed,
          note: d.note ?? null,
          updated_by: req.authUserId,
        },
        { onConflict: 'room_type_id,stay_date' },
      )
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ override: data });
  });

  // ============================================================================
  // 6. OPERATOR RESERVATION QUEUE, STATUS WORKFLOW & STALE HOLD EXPIRATION
  // ============================================================================
  router.get('/operator/reservations', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    const userId = req.authUserId;
    const { data: memberRows } = await serviceClient
      .from('agency_members')
      .select('agency_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .is('deleted_at', null);

    const agencyIds = (memberRows ?? []).map((m) => String(m.agency_id));

    let ghQuery = serviceClient.from('guesthouses').select('id').is('deleted_at', null);
    if (agencyIds.length > 0) {
      ghQuery = ghQuery.or(`operator_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
    } else {
      ghQuery = ghQuery.eq('operator_user_id', userId);
    }

    const { data: ghs } = await ghQuery;
    const ghIds = (ghs ?? []).map((g) => String(g.id));
    if (ghIds.length === 0) {
      res.json({ reservations: [] });
      return;
    }

    let resQuery = serviceClient
      .from('reservations')
      .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
      .in('guesthouse_id', ghIds)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (typeof req.query.status === 'string' && req.query.status !== 'all') {
      resQuery = resQuery.eq('status', req.query.status);
    }
    if (typeof req.query.guesthouseId === 'string' && UUID_RE.test(req.query.guesthouseId)) {
      resQuery = resQuery.eq('guesthouse_id', req.query.guesthouseId);
    }

    const { data, error } = await resQuery.limit(120);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const reservations = await mapReservationRows(
      serviceClient,
      (data ?? []) as unknown as Array<Record<string, unknown>>,
    );
    res.json({ reservations });
  });

  router.post('/operator/reservations/:id/transition', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const id = req.params.id;
    const parsed = reservationTransitionSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(id)) {
      res.status(400).json({ error: parsed.success ? 'Invalid reservation ID.' : (parsed.error.issues[0]?.message ?? 'Invalid transition payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const isAdminUser = Boolean(
      req.authRoles?.includes('admin') || req.authRoles?.includes('super_admin'),
    );

    const { data: updated, error } = await serviceClient.rpc('transition_reservation_status', {
      p_reservation_id: id,
      p_actor_user_id: req.authUserId,
      p_next_status: parsed.data.nextStatus,
      p_reason: parsed.data.reason ?? null,
      p_notes: parsed.data.notes ?? null,
      p_is_admin_override: isAdminUser,
    });

    if (error || !updated) {
      const msg = error?.message ?? 'Unable to transition reservation status.';
      const status = /Forbidden/i.test(msg) ? 403 : /Invalid reservation status/i.test(msg) ? 409 : 400;
      res.status(status).json({ error: msg });
      return;
    }

    const updatedRec = updated as Record<string, unknown>;
    const guestUserId = typeof updatedRec.guest_user_id === 'string' ? updatedRec.guest_user_id : null;
    if (guestUserId && guestUserId !== req.authUserId) {
      const nextStatus = parsed.data.nextStatus;
      const notifType = `reservation_${nextStatus}`;
      await dispatchPlatformNotification(serviceClient, {
        userId: guestUserId,
        guesthouseId: typeof updatedRec.guesthouse_id === 'string' ? updatedRec.guesthouse_id : null,
        reservationId: id,
        type: notifType,
        titleEn: `Reservation ${nextStatus.replace(/_/g, ' ')}`,
        titleFr: `Reservation : ${nextStatus.replace(/_/g, ' ')}`,
        bodyEn: `Your short-stay reservation status has been updated to ${nextStatus.replace(/_/g, ' ')}.${parsed.data.reason ? ` Note: ${parsed.data.reason}` : ''}`,
        bodyFr: `Le statut de votre reservation a ete mis a jour : ${nextStatus.replace(/_/g, ' ')}.${parsed.data.reason ? ` Note : ${parsed.data.reason}` : ''}`,
        sendEmail: true,
        sendPush: true,
      });
    }

    res.json({ reservation: updated });
  });

  router.post('/operator/reservations/expire-stale', requireAuthenticatedUser, async (_req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    const { data, error } = await serviceClient.rpc('expire_stale_reservation_holds');
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ expiredCount: Number(data ?? 0) });
  });

  // ============================================================================
  // 7. ADMIN GUESTHOUSE & RESERVATION OVERSIGHT
  // ============================================================================
  router.get('/admin/guesthouses', requireAuthenticatedUser, requireAdmin, async (_req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('guesthouses')
      .select(GUESTHOUSE_SELECT)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const guesthouses = await hydrateGuesthouseList(
      serviceClient,
      (data ?? []) as unknown as Array<Record<string, unknown>>,
      { includeInactiveRooms: true },
    );
    res.json({ guesthouses });
  });

  router.get('/admin/reservations', requireAuthenticatedUser, requireAdmin, async (req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    await serviceClient.rpc('expire_stale_reservation_holds');

    let query = serviceClient
      .from('reservations')
      .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (typeof req.query.status === 'string' && req.query.status !== 'all') {
      query = query.eq('status', req.query.status);
    }

    const { data, error } = await query.limit(120);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const reservations = await mapReservationRows(
      serviceClient,
      (data ?? []) as unknown as Array<Record<string, unknown>>,
    );
    res.json({ reservations });
  });

  return router;
}
