import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { MEDIA_CONSTRAINTS } from '../../../shared/constants/marketplace';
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
  isValidDateOnlyString,
  maintenanceBlockCreateSchema,
  roomTypeUpsertSchema,
} from '../../../shared/validation/guesthouse';
import type { CurrencyCode, VerificationStatus } from '../../../shared/types/domain';
import type {
  CancellationPolicyRecord,
  GuesthouseDetailsRecord,
  GuesthouseReviewAggregate,
  GuesthouseSummary,
  GuesthouseType,
  ReservationRecord,
  ReservationStatus,
  RoomAvailabilityDay,
  RoomInventoryUnit,
  RoomMaintenanceBlock,
  RoomTypeImage,
  RoomTypeRecord,
  SeasonalRateRule,
  StayQuote,
} from '../../../shared/types/guesthouse';
import type { MobilePickMediaAsset } from './ownerListings';

const MOBILE_GH_SELECT = `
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

async function signStoragePath(bucket: string, path: string, fallback?: string | null): Promise<string | null> {
  if (fallback && /^https?:\/\//i.test(fallback)) return fallback;
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  if (!supabase) return fallback ?? null;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  return data?.signedUrl ?? fallback ?? null;
}

function mapDetails(row: Record<string, unknown> | undefined | null): GuesthouseDetailsRecord | null {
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

function mapPolicy(row: Record<string, unknown> | undefined | null): CancellationPolicyRecord | null {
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

function mapRoomType(
  row: Record<string, unknown>,
  images: RoomTypeImage[],
  inventoryUnits?: RoomInventoryUnit[],
): RoomTypeRecord {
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
    roomsCount: Number(row.rooms_count ?? 1),
    bedConfiguration: row.bed_configuration ? String(row.bed_configuration) : null,
    roomSizeSqm:
      row.room_size_sqm !== null && row.room_size_sqm !== undefined ? Number(row.room_size_sqm) : null,
    minStayNights: Number(row.min_stay_nights ?? 1),
    maxStayNights: Number(row.max_stay_nights ?? 90),
    amenities: Array.isArray(row.amenities) ? row.amenities.map(String) : [],
    breakfastIncluded: Boolean(row.breakfast_included),
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0),
    images,
    inventoryUnits,
  };
}

async function hydrateMobileGuesthouses(
  rows: Array<Record<string, unknown>>,
  opts: { includeInactiveRooms?: boolean; includeInventory?: boolean } = {},
): Promise<GuesthouseSummary[]> {
  if (!supabase || rows.length === 0) return [];
  const ghIds = rows.map((r) => String(r.id));
  const propIds = rows.map((r) => r.property_id).filter(Boolean).map(String);

  const [detailsRes, policiesRes, rtRes, reviewsRes, propImgRes] = await Promise.all([
    supabase.from('guesthouse_details').select('*').in('guesthouse_id', ghIds),
    supabase
      .from('reservation_cancellation_policies')
      .select('*')
      .in('guesthouse_id', ghIds)
      .eq('is_active', true)
      .order('is_default', { ascending: false }),
    supabase
      .from('room_types')
      .select('*')
      .in('guesthouse_id', ghIds)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true }),
    supabase.from('reviews').select('guesthouse_id, rating').in('guesthouse_id', ghIds),
    propIds.length > 0
      ? supabase
          .from('property_images')
          .select('id, property_id, storage_bucket, storage_path, public_url, is_cover, sort_order, media_type')
          .in('property_id', propIds)
          .eq('media_type', 'image')
          .order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const rtRows = (rtRes.data ?? []) as Array<Record<string, unknown>>;
  const filteredRt = opts.includeInactiveRooms ? rtRows : rtRows.filter((r) => r.is_active !== false);
  const rtIds = filteredRt.map((r) => String(r.id));

  const [rtImgRes, invRes] = await Promise.all([
    rtIds.length > 0
      ? supabase
          .from('room_type_images')
          .select('*')
          .in('room_type_id', rtIds)
          .order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    opts.includeInventory && rtIds.length > 0
      ? supabase
          .from('room_inventory')
          .select('*')
          .in('room_type_id', rtIds)
          .is('deleted_at', null)
          .order('unit_code', { ascending: true })
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const rtImgByRt = new Map<string, RoomTypeImage[]>();
  for (const img of (rtImgRes.data ?? []) as Array<Record<string, unknown>>) {
    const rtId = String(img.room_type_id);
    const bucket = String(img.storage_bucket ?? 'property-images');
    const storagePath = String(img.storage_path ?? '');
    const publicUrl = await signStoragePath(bucket, storagePath, img.public_url ? String(img.public_url) : null);
    const list = rtImgByRt.get(rtId) ?? [];
    list.push({
      id: String(img.id),
      roomTypeId: rtId,
      storageBucket: bucket,
      storagePath,
      publicUrl,
      caption: img.caption ? String(img.caption) : null,
      isCover: Boolean(img.is_cover),
      sortOrder: Number(img.sort_order ?? 0),
    });
    rtImgByRt.set(rtId, list);
  }

  const invByRt = new Map<string, RoomInventoryUnit[]>();
  for (const u of (invRes.data ?? []) as Array<Record<string, unknown>>) {
    const rtId = String(u.room_type_id);
    const list = invByRt.get(rtId) ?? [];
    list.push({
      id: String(u.id),
      roomTypeId: rtId,
      guesthouseId: String(u.guesthouse_id),
      unitCode: String(u.unit_code),
      floorLabel: u.floor_label ? String(u.floor_label) : null,
      status: String(u.status ?? 'active') as RoomInventoryUnit['status'],
      notes: u.notes ? String(u.notes) : null,
    });
    invByRt.set(rtId, list);
  }

  const detailsByGh = new Map<string, GuesthouseDetailsRecord>();
  for (const d of (detailsRes.data ?? []) as Array<Record<string, unknown>>) {
    const mapped = mapDetails(d);
    if (mapped) detailsByGh.set(mapped.guesthouseId, mapped);
  }

  const policyByGh = new Map<string, CancellationPolicyRecord>();
  for (const p of (policiesRes.data ?? []) as Array<Record<string, unknown>>) {
    const mapped = mapPolicy(p);
    if (mapped && (!policyByGh.has(mapped.guesthouseId) || mapped.isDefault)) {
      policyByGh.set(mapped.guesthouseId, mapped);
    }
  }

  const reviewsByGh = new Map<string, number[]>();
  for (const rv of (reviewsRes.data ?? []) as Array<Record<string, unknown>>) {
    const ghId = String(rv.guesthouse_id ?? '');
    if (!ghId) continue;
    const arr = reviewsByGh.get(ghId) ?? [];
    arr.push(Number(rv.rating ?? 0));
    reviewsByGh.set(ghId, arr);
  }

  const propGalleryByProp = new Map<string, string[]>();
  for (const img of (propImgRes.data ?? []) as Array<Record<string, unknown>>) {
    const pid = String(img.property_id);
    const bucket = String(img.storage_bucket ?? 'property-images');
    const storagePath = String(img.storage_path ?? '');
    const signed = await signStoragePath(bucket, storagePath, img.public_url ? String(img.public_url) : null);
    if (!signed) continue;
    const list = propGalleryByProp.get(pid) ?? [];
    list.push(signed);
    propGalleryByProp.set(pid, list);
  }

  return rows.map((row) => {
    const ghId = String(row.id);
    const propRel = row.properties as Record<string, unknown> | null;
    const propId = row.property_id ? String(row.property_id) : propRel?.id ? String(propRel.id) : null;
    const cityRel = row.cities as { slug?: string; name_en?: string } | null;
    const regRel = row.regions as { code?: string } | null;
    const countryRel = row.countries as { iso_code?: string } | null;
    const opRel = row.profiles as {
      id?: string;
      full_name?: string;
      primary_account_category?: string;
      verification_status?: string;
    } | null;
    const agRel = row.agencies as { id?: string; name?: string; verification_status?: string } | null;

    const roomsForGh = filteredRt
      .filter((r) => String(r.guesthouse_id) === ghId)
      .map((r) => mapRoomType(r, rtImgByRt.get(String(r.id)) ?? [], invByRt.get(String(r.id))));

    const ratings = reviewsByGh.get(ghId) ?? [];
    const reviewSummary: GuesthouseReviewAggregate | null =
      ratings.length > 0
        ? {
            reviewCount: ratings.length,
            averageRating: Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2)),
          }
        : null;

    const propPhotos = propId ? propGalleryByProp.get(propId) ?? [] : [];
    const roomPhotos = roomsForGh
      .flatMap((rt) => rt.images.map((i) => i.publicUrl))
      .filter((u): u is string => Boolean(u));
    const galleryUrls = Array.from(new Set([...propPhotos, ...roomPhotos]));
    const coverImageUrl = galleryUrls[0] ?? null;

    const activeRates = roomsForGh.filter((r) => r.isActive).map((r) => r.nightlyRateMinorUnits);
    const startingNightlyRateMinorUnits =
      activeRates.length > 0
        ? Math.min(...activeRates)
        : propRel?.price_minor_units !== undefined && propRel?.price_minor_units !== null
          ? Number(propRel.price_minor_units)
          : null;

    return {
      id: ghId,
      propertyId: propId,
      operatorUserId: String(row.operator_user_id),
      agencyId: row.agency_id ? String(row.agency_id) : null,
      name: String(row.name || propRel?.title || 'Guesthouse'),
      slug: row.slug ? String(row.slug) : null,
      guesthouseType: (row.guesthouse_type ?? 'guesthouse') as GuesthouseType,
      shortSummary: String(row.short_summary ?? ''),
      description: String(row.description || propRel?.description || ''),
      countryCode: countryRel?.iso_code ?? 'CM',
      regionCode: regRel?.code ?? 'CE',
      citySlug: cityRel?.slug ?? 'yaounde',
      cityName: cityRel?.name_en ?? 'Yaounde',
      neighbourhood: row.neighbourhood
        ? String(row.neighbourhood)
        : propRel?.neighbourhood
          ? String(propRel.neighbourhood)
          : null,
      address: row.address ? String(row.address) : propRel?.address ? String(propRel.address) : null,
      latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
      longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
      defaultCurrency: (row.default_currency ?? 'XAF') as CurrencyCode,
      verificationStatus: (row.verification_status ?? 'unverified') as VerificationStatus,
      propertyModerationStatus: (propRel?.moderation_status ?? 'pending_review') as GuesthouseSummary['propertyModerationStatus'],
      isActive: row.is_active !== false,
      coverImageUrl,
      galleryUrls,
      startingNightlyRateMinorUnits,
      details: detailsByGh.get(ghId) ?? null,
      cancellationPolicy: policyByGh.get(ghId) ?? null,
      roomTypes: roomsForGh,
      reviewSummary,
      operator: opRel
        ? {
            id: String(opRel.id ?? row.operator_user_id),
            fullName: String(opRel.full_name ?? 'Host'),
            accountCategory: String(opRel.primary_account_category ?? 'guesthouse_operator'),
            verificationStatus: (opRel.verification_status ?? 'unverified') as VerificationStatus,
            agencyName: agRel?.name ?? null,
            agencyVerificationStatus: (agRel?.verification_status ?? null) as VerificationStatus | null,
          }
        : undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

export async function fetchMobileGuesthouses(filters: {
  destination?: string;
  citySlug?: string;
  guesthouseType?: GuesthouseType | '';
  checkInDate?: string;
  checkOutDate?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  sort?: 'newest' | 'price_asc' | 'price_desc';
}): Promise<GuesthouseSummary[]> {
  if (!supabase) return [];
  await supabase.rpc('expire_stale_reservation_holds');

  const nowIso = new Date().toISOString();
  let query = supabase
    .from('guesthouses')
    .select(MOBILE_GH_SELECT)
    .is('deleted_at', null)
    .eq('is_active', true)
    .is('properties.deleted_at', null)
    .in('properties.moderation_status', ['approved', 'published'])
    .eq('properties.availability_status', 'available')
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`, { foreignTable: 'properties' });

  if (filters.guesthouseType) {
    query = query.eq('guesthouse_type', filters.guesthouseType);
  }
  if (filters.citySlug) {
    const { data: cityRow } = await supabase
      .from('cities')
      .select('id')
      .eq('slug', filters.citySlug)
      .maybeSingle();
    if (cityRow) query = query.eq('city_id', cityRow.id);
  }

  const { data } = await query.order('created_at', { ascending: false }).limit(50);
  let items = await hydrateMobileGuesthouses((data ?? []) as unknown as Array<Record<string, unknown>>);

  if (filters.destination?.trim()) {
    const q = filters.destination.trim().toLowerCase();
    items = items.filter(
      (gh) =>
        gh.name.toLowerCase().includes(q) ||
        gh.cityName.toLowerCase().includes(q) ||
        (gh.neighbourhood?.toLowerCase().includes(q) ?? false) ||
        gh.description.toLowerCase().includes(q),
    );
  }

  const roomsReq = Math.max(filters.rooms ?? 1, 1);
  const totalGuestsReq = Math.max((filters.adults ?? 1) + (filters.children ?? 0), 1);

  if (filters.checkInDate && filters.checkOutDate && filters.checkOutDate > filters.checkInDate) {
    const filtered: GuesthouseSummary[] = [];
    for (const gh of items) {
      const availableRooms: RoomTypeRecord[] = [];
      for (const rt of gh.roomTypes) {
        if (!rt.isActive || rt.roomsCount < roomsReq || rt.maxGuests * roomsReq < totalGuestsReq) {
          continue;
        }
        const days = await fetchMobileRoomAvailabilitySnapshot(
          rt,
          filters.checkInDate,
          filters.checkOutDate,
        );
        const quote = buildStayQuote({
          roomType: rt,
          days,
          checkInDate: filters.checkInDate,
          checkOutDate: filters.checkOutDate,
          roomsRequested: roomsReq,
          cleaningFeeMinorUnits: gh.details?.cleaningFeeMinorUnits ?? 0,
          serviceFeeMinorUnits: gh.details?.serviceFeeMinorUnits ?? 0,
        });
        if (quote.isAvailable) {
          availableRooms.push({
            ...rt,
            minAvailableUnitsForDates: quote.minAvailableUnits,
            quotedNightlyRateMinorUnits: Math.round(
              quote.nightlySubtotalMinorUnits / Math.max(quote.nightsCount, 1),
            ),
            quotedTotalMinorUnits: quote.totalMinorUnits,
          });
        }
      }
      if (availableRooms.length > 0) {
        filtered.push({
          ...gh,
          roomTypes: availableRooms,
          startingNightlyRateMinorUnits: Math.min(...availableRooms.map((r) => r.nightlyRateMinorUnits)),
        });
      }
    }
    items = filtered;
  } else {
    items = items.filter((gh) =>
      gh.roomTypes.some(
        (rt) => rt.isActive && rt.roomsCount >= roomsReq && rt.maxGuests * roomsReq >= totalGuestsReq,
      ),
    );
  }

  if (filters.sort === 'price_asc') {
    items.sort((a, b) => (a.startingNightlyRateMinorUnits ?? 0) - (b.startingNightlyRateMinorUnits ?? 0));
  } else if (filters.sort === 'price_desc') {
    items.sort((a, b) => (b.startingNightlyRateMinorUnits ?? 0) - (a.startingNightlyRateMinorUnits ?? 0));
  }

  return items;
}

export async function fetchMobileRoomAvailabilitySnapshot(
  rt: RoomTypeRecord,
  startDate: string,
  endDate: string,
): Promise<RoomAvailabilityDay[]> {
  if (!supabase) return [];
  const { data } = await supabase.rpc('get_room_availability_snapshot', {
    p_room_type_id: rt.id,
    p_start_date: startDate,
    p_end_date: endDate,
  });

  if (Array.isArray(data) && data.length > 0) {
    return data.map((row: Record<string, unknown>) => ({
      stayDate: String(row.stay_date),
      totalUnits: Number(row.total_units ?? rt.roomsCount),
      blockedUnits: Number(row.blocked_units ?? 0),
      reservedUnits: Number(row.reserved_units ?? 0),
      availableUnits: Number(row.available_units ?? 0),
      effectiveRateMinorUnits: Number(row.effective_rate_minor_units ?? rt.nightlyRateMinorUnits),
      isWeekend: Boolean(row.is_weekend),
      isClosed: Boolean(row.is_closed),
    }));
  }

  return computeRoomAvailabilityRange({
    roomType: rt,
    startDate,
    endDate,
  });
}

export async function fetchMobileGuesthouseDetail(
  id: string,
): Promise<{ guesthouse: GuesthouseSummary | null; roomCalendars: Record<string, RoomAvailabilityDay[]> }> {
  if (!supabase || !id) return { guesthouse: null, roomCalendars: {} };
  await supabase.rpc('expire_stale_reservation_holds');

  const nowIso = new Date().toISOString();
  const { data: ghRow } = await supabase
    .from('guesthouses')
    .select(MOBILE_GH_SELECT)
    .or(`id.eq.${id},property_id.eq.${id}`)
    .is('deleted_at', null)
    .eq('is_active', true)
    .is('properties.deleted_at', null)
    .in('properties.moderation_status', ['approved', 'published'])
    .eq('properties.availability_status', 'available')
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`, { foreignTable: 'properties' })
    .maybeSingle();

  if (!ghRow) return { guesthouse: null, roomCalendars: {} };

  const [guesthouse] = await hydrateMobileGuesthouses([ghRow as unknown as Record<string, unknown>]);
  const today = getDoualaTodayDateString();
  const end = addDaysToDateOnly(today, 21);
  const roomCalendars: Record<string, RoomAvailabilityDay[]> = {};
  for (const rt of guesthouse.roomTypes) {
    roomCalendars[rt.id] = await fetchMobileRoomAvailabilitySnapshot(rt, today, end);
  }
  return { guesthouse, roomCalendars };
}

export async function getMobileRoomQuote(
  gh: GuesthouseSummary,
  rt: RoomTypeRecord,
  checkInDate: string,
  checkOutDate: string,
  roomsRequested: number,
): Promise<{ days: RoomAvailabilityDay[]; quote: StayQuote }> {
  const days = await fetchMobileRoomAvailabilitySnapshot(rt, checkInDate, checkOutDate);
  const quote = buildStayQuote({
    roomType: rt,
    days,
    checkInDate,
    checkOutDate,
    roomsRequested,
    cleaningFeeMinorUnits: gh.details?.cleaningFeeMinorUnits ?? 0,
    serviceFeeMinorUnits: gh.details?.serviceFeeMinorUnits ?? 0,
  });
  return { days, quote };
}

async function mapMobileReservations(rows: Array<Record<string, unknown>>): Promise<ReservationRecord[]> {
  if (!supabase || rows.length === 0) return [];
  const resIds = rows.map((r) => String(r.id));
  const ghIds = Array.from(new Set(rows.map((r) => String(r.guesthouse_id))));

  const [guestsRes, histRes, detailsRes] = await Promise.all([
    supabase.from('reservation_guests').select('*').in('reservation_id', resIds),
    supabase
      .from('reservation_status_history')
      .select('*')
      .in('reservation_id', resIds)
      .order('created_at', { ascending: false }),
    supabase
      .from('guesthouse_details')
      .select('guesthouse_id, contact_phone, contact_email')
      .in('guesthouse_id', ghIds),
  ]);

  const guestsMap = new Map<string, ReservationRecord['guests']>();
  for (const g of (guestsRes.data ?? []) as Array<Record<string, unknown>>) {
    const rid = String(g.reservation_id);
    const list = guestsMap.get(rid) ?? [];
    list.push({
      id: String(g.id),
      fullName: String(g.full_name),
      guestType: (g.guest_type ?? 'adult') as 'adult' | 'child',
      phoneNumber: g.phone_number ? String(g.phone_number) : null,
      email: g.email ? String(g.email) : null,
      isPrimary: Boolean(g.is_primary),
    });
    guestsMap.set(rid, list);
  }

  const histMap = new Map<string, ReservationRecord['statusHistory']>();
  for (const h of (histRes.data ?? []) as Array<Record<string, unknown>>) {
    const rid = String(h.reservation_id);
    const list = histMap.get(rid) ?? [];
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
    histMap.set(rid, list);
  }

  const contactMap = new Map<string, { phone: string | null; email: string | null }>();
  for (const d of (detailsRes.data ?? []) as Array<Record<string, unknown>>) {
    contactMap.set(String(d.guesthouse_id), {
      phone: d.contact_phone ? String(d.contact_phone) : null,
      email: d.contact_email ? String(d.contact_email) : null,
    });
  }

  return rows.map((row) => {
    const rid = String(row.id);
    const ghId = String(row.guesthouse_id);
    const ghRel = row.guesthouses as {
      name?: string;
      neighbourhood?: string | null;
      cities?: { name_en?: string } | null;
    } | null;
    const rtRel = row.room_types as { name?: string } | null;
    const contact = contactMap.get(ghId);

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
      guests: guestsMap.get(rid) ?? [],
      statusHistory: histMap.get(rid) ?? [],
      operatorContactPhone: contact?.phone ?? null,
      operatorContactEmail: contact?.email ?? null,
    };
  });
}

export async function createMobileReservation(
  userId: string,
  payload: unknown,
): Promise<{ reservation?: ReservationRecord; error?: string }> {
  if (!supabase || !userId) return { error: 'Sign in required to submit a reservation.' };
  const parsed = createReservationSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid reservation details.' };
  }

  const d = parsed.data;
  const { data: created, error } = await supabase.rpc('create_reservation_atomic', {
    p_guest_user_id: userId,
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
    return { error: error?.message ?? 'Reservation could not be created.' };
  }

  const { data: row } = await supabase
    .from('reservations')
    .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
    .eq('id', created.id)
    .single();

  if (!row) return { error: 'Reservation created but could not reload summary.' };
  const [reservation] = await mapMobileReservations([row as unknown as Record<string, unknown>]);
  return { reservation };
}

export async function fetchGuestMobileReservations(userId: string): Promise<ReservationRecord[]> {
  if (!supabase || !userId) return [];
  await supabase.rpc('expire_stale_reservation_holds');
  const { data } = await supabase
    .from('reservations')
    .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
    .eq('guest_user_id', userId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  return mapMobileReservations((data ?? []) as unknown as Array<Record<string, unknown>>);
}

export async function cancelGuestMobileReservation(
  userId: string,
  res: ReservationRecord,
  reason: string,
): Promise<{ error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  const elig = evaluateCancellationEligibility({
    status: res.status,
    checkInDate: res.checkInDate,
    policy: res.cancellationPolicySnapshot ?? undefined,
  });
  if (!elig.canCancel) {
    return { error: elig.reasonIfBlocked ?? 'Cancellation window closed.' };
  }

  const { error } = await supabase.rpc('transition_reservation_status', {
    p_reservation_id: res.id,
    p_actor_user_id: userId,
    p_next_status: 'cancelled',
    p_reason: reason.trim() || 'Cancelled by guest',
    p_notes: null,
    p_is_admin_override: false,
  });

  return error ? { error: error.message } : {};
}

// ============================================================================
// OPERATOR MANAGEMENT SERVICES (SYNC + ROOMS + PHOTOS + CALENDAR + RESERVATIONS)
// ============================================================================
export async function syncMobileShortStayProperties(userId: string, agencyIds: string[]) {
  if (!supabase) return;
  let propsQuery = supabase
    .from('properties')
    .select(
      'id, owner_user_id, agency_id, country_id, region_id, city_id, title, description, property_type, price_minor_units, currency_code, neighbourhood, address, latitude, longitude, guesthouse_max_guests, guesthouse_rooms_count, property_categories!inner(slug)',
    )
    .eq('property_categories.slug', 'guesthouse-short-stay')
    .is('deleted_at', null);

  if (agencyIds.length > 0) {
    propsQuery = propsQuery.or(
      `owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
    );
  } else {
    propsQuery = propsQuery.eq('owner_user_id', userId);
  }

  const { data: props } = await propsQuery;
  if (!props || props.length === 0) return;

  const propIds = props.map((p) => String(p.id));
  const { data: existing } = await supabase
    .from('guesthouses')
    .select('property_id')
    .in('property_id', propIds)
    .is('deleted_at', null);

  const existingSet = new Set((existing ?? []).map((e) => String(e.property_id)));

  for (const prop of props) {
    if (existingSet.has(String(prop.id))) continue;
    const slug = `${String(prop.title || 'guesthouse')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 44)}-${String(prop.id).slice(0, 6)}`;

    const { data: insertedGh } = await supabase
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
        guesthouse_type: 'guesthouse',
        short_summary: String(prop.description ?? '').slice(0, 200),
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
      supabase.from('guesthouse_details').upsert({
        guesthouse_id: insertedGh.id,
        check_in_time: '14:00',
        check_out_time: '11:00',
      }),
      supabase.from('reservation_cancellation_policies').insert({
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
      supabase.from('room_types').insert({
        guesthouse_id: insertedGh.id,
        name: 'Standard Room',
        slug: 'standard-room',
        description: String(prop.description || 'Furnished short-stay room category.'),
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
      }),
    ]);
  }
}

export async function fetchOperatorMobileData(userId: string): Promise<{
  guesthouses: GuesthouseSummary[];
  reservations: ReservationRecord[];
}> {
  if (!supabase || !userId) return { guesthouses: [], reservations: [] };
  await supabase.rpc('expire_stale_reservation_holds');

  const { data: memberRows } = await supabase
    .from('agency_members')
    .select('agency_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);

  const agencyIds = (memberRows ?? []).map((m) => String(m.agency_id));
  await syncMobileShortStayProperties(userId, agencyIds);

  let ghQuery = supabase
    .from('guesthouses')
    .select(MOBILE_GH_SELECT)
    .is('deleted_at', null)
    .is('properties.deleted_at', null)
    .order('created_at', { ascending: false });

  if (agencyIds.length > 0) {
    ghQuery = ghQuery.or(`operator_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
  } else {
    ghQuery = ghQuery.eq('operator_user_id', userId);
  }

  const { data: ghRows } = await ghQuery;
  const guesthouses = await hydrateMobileGuesthouses(
    (ghRows ?? []) as unknown as Array<Record<string, unknown>>,
    { includeInactiveRooms: true, includeInventory: true },
  );

  const ghIds = guesthouses.map((g) => g.id);
  if (ghIds.length === 0) return { guesthouses, reservations: [] };

  const { data: resRows } = await supabase
    .from('reservations')
    .select('*, guesthouses(name, neighbourhood, cities(name_en)), room_types(name)')
    .in('guesthouse_id', ghIds)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);

  const reservations = await mapMobileReservations(
    (resRows ?? []) as unknown as Array<Record<string, unknown>>,
  );

  return { guesthouses, reservations };
}

export async function fetchOperatorGuesthouseBlocks(guesthouseId: string): Promise<RoomMaintenanceBlock[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('room_maintenance_blocks')
    .select('*')
    .eq('guesthouse_id', guesthouseId)
    .is('deleted_at', null)
    .order('start_date', { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((b) => ({
    id: String(b.id),
    guesthouseId: String(b.guesthouse_id),
    roomTypeId: String(b.room_type_id),
    roomInventoryId: b.room_inventory_id ? String(b.room_inventory_id) : null,
    startDate: String(b.start_date),
    endDate: String(b.end_date),
    unitsBlocked: Number(b.units_blocked ?? 1),
    reason: String(b.reason ?? 'maintenance') as RoomMaintenanceBlock['reason'],
    notes: b.notes ? String(b.notes) : null,
    createdAt: String(b.created_at),
  }));
}

export async function createMobileRoomType(payload: unknown): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const parsed = roomTypeUpsertSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid room category.' };

  const d = parsed.data;
  const slug = `${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 38)}-${Date.now().toString(36)}`;
  const { data: created, error } = await supabase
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
      min_stay_nights: d.minStayNights,
      max_stay_nights: d.maxStayNights,
      amenities: d.amenities,
      breakfast_included: d.breakfastIncluded,
      is_active: d.isActive,
    })
    .select('id')
    .single();

  if (error || !created) return { error: error?.message ?? 'Failed to create room type.' };

  const prefix = (d.generateUnitsPrefix || 'RM').toUpperCase();
  const units = Array.from({ length: d.roomsCount }, (_, idx) => ({
    room_type_id: created.id,
    guesthouse_id: d.guesthouseId,
    unit_code: `${prefix}-${101 + idx}`,
    status: 'active',
  }));
  await supabase.from('room_inventory').insert(units);
  return {};
}

export async function toggleMobileRoomActive(roomTypeId: string, isActive: boolean): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const { error } = await supabase
    .from('room_types')
    .update({ is_active: isActive })
    .eq('id', roomTypeId);
  return error ? { error: error.message } : {};
}

export async function uploadMobileRoomTypePhoto(
  userId: string,
  propertyFolderId: string,
  roomTypeId: string,
  asset: MobilePickMediaAsset,
): Promise<{ error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  if (!MEDIA_CONSTRAINTS.allowedImageMimeTypes.includes(asset.mimeType as never)) {
    return { error: 'Unsupported image format. Use JPEG, PNG, or WEBP.' };
  }

  let body: Blob;
  if (asset.file) {
    body = asset.file;
  } else if (asset.uri) {
    const resp = await fetch(asset.uri);
    body = await resp.blob();
  } else {
    return { error: 'No image selected.' };
  }

  if (body.size > MEDIA_CONSTRAINTS.maxImageBytes) {
    return { error: 'Room photo must be under 10 MB.' };
  }

  const ext = asset.mimeType === 'image/png' ? 'png' : asset.mimeType === 'image/webp' ? 'webp' : 'jpg';
  const storagePath = `${userId}/${propertyFolderId}/room-${roomTypeId}-${Date.now()}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('property-images')
    .upload(storagePath, body, { contentType: asset.mimeType, upsert: false });

  if (uploadErr) return { error: uploadErr.message };

  const { error: insertErr } = await supabase.from('room_type_images').insert({
    room_type_id: roomTypeId,
    storage_bucket: 'property-images',
    storage_path: storagePath,
    mime_type: asset.mimeType,
    file_size_bytes: body.size,
    is_cover: false,
  });

  return insertErr ? { error: insertErr.message } : {};
}

export async function createMobileMaintenanceBlock(
  userId: string,
  payload: unknown,
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const parsed = maintenanceBlockCreateSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid block dates.' };

  const d = parsed.data;
  const { data: rt } = await supabase
    .from('room_types')
    .select('rooms_count')
    .eq('id', d.roomTypeId)
    .single();
  const totalUnits = Number(rt?.rooms_count ?? 1);

  const { data: activeRes } = await supabase
    .from('reservations')
    .select('check_in_date, check_out_date, rooms_requested')
    .eq('room_type_id', d.roomTypeId)
    .is('deleted_at', null)
    .in('status', ['pending', 'accepted', 'confirmed'])
    .lt('check_in_date', d.endDate)
    .gt('check_out_date', d.startDate);

  let maxReserved = 0;
  for (const r of activeRes ?? []) {
    if (dateRangesOverlapHalfOpen(d.startDate, d.endDate, String(r.check_in_date), String(r.check_out_date))) {
      maxReserved += Number(r.rooms_requested ?? 1);
    }
  }
  if (d.unitsBlocked + maxReserved > totalUnits) {
    return {
      error: `Cannot block ${d.unitsBlocked} unit(s): ${maxReserved} unit(s) already reserved in this range.`,
    };
  }

  const { error } = await supabase.from('room_maintenance_blocks').insert({
    guesthouse_id: d.guesthouseId,
    room_type_id: d.roomTypeId,
    start_date: d.startDate,
    end_date: d.endDate,
    units_blocked: d.unitsBlocked,
    reason: d.reason,
    notes: d.notes ?? null,
    created_by: userId,
  });
  return error ? { error: error.message } : {};
}

export async function deleteMobileMaintenanceBlock(blockId: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const { error } = await supabase
    .from('room_maintenance_blocks')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', blockId);
  return error ? { error: error.message } : {};
}

export async function upsertMobileAvailabilityOverride(
  userId: string,
  payload: unknown,
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const parsed = availabilityOverrideSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Invalid override.' };
  const d = parsed.data;
  const { error } = await supabase.from('room_availability').upsert(
    {
      room_type_id: d.roomTypeId,
      guesthouse_id: d.guesthouseId,
      stay_date: d.stayDate,
      available_units_override: d.availableUnitsOverride ?? null,
      custom_rate_minor_units: d.customRateMinorUnits ?? null,
      is_closed: d.isClosed,
      note: d.note ?? null,
      updated_by: userId,
    },
    { onConflict: 'room_type_id,stay_date' },
  );
  return error ? { error: error.message } : {};
}

export async function saveMobileGuesthouseDetailsAndPolicy(
  guesthouseId: string,
  detailsPayload: unknown,
  policyPayload: unknown,
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Database unavailable.' };
  const dParsed = guesthouseDetailsUpsertSchema.safeParse(detailsPayload);
  const pParsed = cancellationPolicyUpsertSchema.safeParse(policyPayload);
  if (!dParsed.success) return { error: dParsed.error.issues[0]?.message ?? 'Invalid details.' };
  if (!pParsed.success) return { error: pParsed.error.issues[0]?.message ?? 'Invalid policy.' };

  const d = dParsed.data;
  const p = pParsed.data;

  const { error: dErr } = await supabase.from('guesthouse_details').upsert(
    {
      guesthouse_id: guesthouseId,
      check_in_time: d.checkInTime,
      check_out_time: d.checkOutTime,
      house_rules: d.houseRules ?? null,
      contact_phone: d.contactPhone ?? null,
      contact_email: d.contactEmail ?? null,
      cleaning_fee_minor_units: d.cleaningFeeMinorUnits,
      hold_expiry_hours: d.holdExpiryHours,
      breakfast_included: d.breakfastIncluded,
      smoking_allowed: d.smokingAllowed,
      pets_allowed: d.petsAllowed,
      events_allowed: d.eventsAllowed,
    },
    { onConflict: 'guesthouse_id' },
  );
  if (dErr) return { error: dErr.message };

  await supabase
    .from('reservation_cancellation_policies')
    .update({ is_default: false, is_active: false })
    .eq('guesthouse_id', guesthouseId)
    .eq('is_default', true);

  const { error: pErr } = await supabase.from('reservation_cancellation_policies').insert({
    guesthouse_id: guesthouseId,
    policy_type: p.policyType,
    name_en: p.nameEn,
    name_fr: p.nameFr,
    description_en: p.descriptionEn,
    description_fr: p.descriptionFr,
    free_cancellation_hours_before_checkin: p.freeCancellationHoursBeforeCheckin,
    refund_percentage_before_cutoff: p.refundPercentageBeforeCutoff,
    refund_percentage_after_cutoff: p.refundPercentageAfterCutoff,
    is_default: true,
    is_active: true,
  });

  return pErr ? { error: pErr.message } : {};
}

export async function transitionMobileOperatorReservation(
  actorUserId: string,
  reservationId: string,
  nextStatus: ReservationStatus,
  reason?: string,
): Promise<{ error?: string }> {
  if (!supabase || !actorUserId) return { error: 'Authentication required.' };
  const { error } = await supabase.rpc('transition_reservation_status', {
    p_reservation_id: reservationId,
    p_actor_user_id: actorUserId,
    p_next_status: nextStatus,
    p_reason: reason?.trim() || null,
    p_notes: null,
    p_is_admin_override: false,
  });
  return error ? { error: error.message } : {};
}

export { Platform };
