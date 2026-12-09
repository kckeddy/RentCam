import { z } from 'zod';
import { validateCountryPhoneNumber } from './cameroon';
import type {
  CancellationPolicyRecord,
  ReservationStatus,
  RoomAvailabilityDay,
  SeasonalRateRule,
  StayPricingLineItem,
  StayQuote,
} from '../types/guesthouse';

export const CAMEROON_TIMEZONE = 'Africa/Douala';

export const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Formats a Date into YYYY-MM-DD in Africa/Douala timezone without UTC day drift.
 */
export function getDoualaTodayDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMEROON_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function isValidDateOnlyString(value: string): boolean {
  if (!DATE_ONLY_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function addDaysToDateOnly(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffNightsDateOnly(checkIn: string, checkOut: string): number {
  if (!isValidDateOnlyString(checkIn) || !isValidDateOnlyString(checkOut)) return 0;
  const [y1, m1, d1] = checkIn.split('-').map(Number);
  const [y2, m2, d2] = checkOut.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / 86400000);
}

/**
 * Generates half-open hotel night stay dates: [checkIn, checkOut).
 * Check-out day itself is NOT occupied as a night, allowing same-day turnover.
 */
export function enumerateStayNights(checkIn: string, checkOut: string): string[] {
  const nights = diffNightsDateOnly(checkIn, checkOut);
  if (nights <= 0 || nights > 365) return [];
  const result: string[] = [];
  for (let i = 0; i < nights; i += 1) {
    result.push(addDaysToDateOnly(checkIn, i));
  }
  return result;
}

/**
 * Half-open date range overlap: [aStart, aEnd) overlaps [bStart, bEnd) iff aStart < bEnd && bStart < aEnd.
 */
export function dateRangesOverlapHalfOpen(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Cameroon hospitality weekend rule: Friday (5) and Saturday (6) nights.
 */
export function isWeekendNight(dateStr: string): boolean {
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 5 || day === 6;
}

export function resolveNightlyRateMinorUnits(params: {
  stayDate: string;
  baseRateMinorUnits: number;
  weekendRateMinorUnits?: number | null;
  seasonalPricing?: SeasonalRateRule[];
  overrideRateMinorUnits?: number | null;
}): number {
  let rate = Math.max(Math.trunc(params.baseRateMinorUnits), 0);

  if (
    params.weekendRateMinorUnits !== null &&
    params.weekendRateMinorUnits !== undefined &&
    isWeekendNight(params.stayDate)
  ) {
    rate = Math.max(Math.trunc(params.weekendRateMinorUnits), 0);
  }

  for (const rule of params.seasonalPricing ?? []) {
    if (rule.startDate <= params.stayDate && params.stayDate <= rule.endDate) {
      rate = Math.max(Math.trunc(rule.nightlyRateMinorUnits), 0);
    }
  }

  if (params.overrideRateMinorUnits !== null && params.overrideRateMinorUnits !== undefined) {
    rate = Math.max(Math.trunc(params.overrideRateMinorUnits), 0);
  }

  return rate;
}

export interface ComputeAvailabilityInput {
  roomTypeId: string;
  roomsCount: number;
  baseRateMinorUnits: number;
  weekendRateMinorUnits?: number | null;
  seasonalPricing?: SeasonalRateRule[];
  startDate: string;
  endDate: string;
  now?: Date;
  overrides?: Array<{
    stayDate: string;
    availableUnitsOverride?: number | null;
    customRateMinorUnits?: number | null;
    isClosed?: boolean;
  }>;
  maintenanceBlocks?: Array<{
    startDate: string;
    endDate: string;
    unitsBlocked: number;
    isActive?: boolean;
  }>;
  reservations?: Array<{
    checkInDate: string;
    checkOutDate: string;
    roomsRequested: number;
    status: ReservationStatus;
    holdExpiresAt?: string | null;
  }>;
}

export function computeRoomAvailabilityRange(input: ComputeAvailabilityInput): RoomAvailabilityDay[] {
  const nights = enumerateStayNights(input.startDate, input.endDate);
  const nowMs = (input.now ?? new Date()).getTime();
  const overrideMap = new Map(
    (input.overrides ?? []).map((o) => [o.stayDate, o]),
  );

  return nights.map((stayDate) => {
    const ov = overrideMap.get(stayDate);
    const totalUnits = Math.max(
      ov?.availableUnitsOverride ?? input.roomsCount,
      0,
    );

    const blockedUnits = (input.maintenanceBlocks ?? [])
      .filter((b) => b.isActive !== false && b.startDate <= stayDate && stayDate < b.endDate)
      .reduce((sum, b) => sum + Math.max(b.unitsBlocked, 0), 0);

    const reservedUnits = (input.reservations ?? [])
      .filter((r) => {
        if (!(r.checkInDate <= stayDate && stayDate < r.checkOutDate)) return false;
        if (r.status === 'confirmed') return true;
        if (r.status === 'pending' || r.status === 'accepted') {
          if (!r.holdExpiresAt) return true;
          return new Date(r.holdExpiresAt).getTime() > nowMs;
        }
        return false;
      })
      .reduce((sum, r) => sum + Math.max(r.roomsRequested, 0), 0);

    const isClosed = Boolean(ov?.isClosed);
    const availableUnits = isClosed
      ? 0
      : Math.max(totalUnits - blockedUnits - reservedUnits, 0);

    const nightlyRateMinorUnits = resolveNightlyRateMinorUnits({
      stayDate,
      baseRateMinorUnits: input.baseRateMinorUnits,
      weekendRateMinorUnits: input.weekendRateMinorUnits,
      seasonalPricing: input.seasonalPricing,
      overrideRateMinorUnits: ov?.customRateMinorUnits,
    });

    return {
      stayDate,
      totalUnits,
      blockedUnits,
      reservedUnits,
      availableUnits,
      nightlyRateMinorUnits,
      isClosed,
      isWeekend: isWeekendNight(stayDate),
    };
  });
}

export function buildStayQuote(params: {
  roomTypeId: string;
  roomTypeName: string;
  baseRateMinorUnits: number;
  maxGuests: number;
  minStayNights: number;
  maxStayNights: number;
  cleaningFeeMinorUnits?: number;
  serviceFeeMinorUnits?: number;
  checkInDate: string;
  checkOutDate: string;
  roomsRequested: number;
  adultsCount: number;
  childrenCount: number;
  availabilityDays: RoomAvailabilityDay[];
}): StayQuote {
  const nightsCount = diffNightsDateOnly(params.checkInDate, params.checkOutDate);
  const cleaningFeeMinorUnits = Math.max(Math.trunc(params.cleaningFeeMinorUnits ?? 0), 0);
  const serviceFeeMinorUnits = Math.max(Math.trunc(params.serviceFeeMinorUnits ?? 0), 0);
  const feesMinorUnits = cleaningFeeMinorUnits + serviceFeeMinorUnits;

  const breakdown: StayPricingLineItem[] = params.availabilityDays.map((d) => ({
    stayDate: d.stayDate,
    nightlyRateMinorUnits: d.nightlyRateMinorUnits,
    roomsRequested: params.roomsRequested,
    lineTotalMinorUnits: d.nightlyRateMinorUnits * params.roomsRequested,
    isWeekend: d.isWeekend,
  }));

  const nightlySubtotalMinorUnits = breakdown.reduce(
    (sum, item) => sum + item.lineTotalMinorUnits,
    0,
  );

  const weekendSurchargeMinorUnits = breakdown.reduce((sum, item) => {
    if (!item.isWeekend) return sum;
    const diff = item.nightlyRateMinorUnits - params.baseRateMinorUnits;
    return diff > 0 ? sum + diff * params.roomsRequested : sum;
  }, 0);

  const minAvailable =
    params.availabilityDays.length > 0
      ? Math.min(...params.availabilityDays.map((d) => d.availableUnits))
      : 0;

  let unavailableReason: string | null = null;
  if (nightsCount <= 0) {
    unavailableReason = 'Check-out date must be after check-in date.';
  } else if (nightsCount < params.minStayNights) {
    unavailableReason = `Minimum stay is ${params.minStayNights} night(s).`;
  } else if (nightsCount > params.maxStayNights) {
    unavailableReason = `Maximum stay is ${params.maxStayNights} night(s).`;
  } else if (params.adultsCount + params.childrenCount > params.maxGuests * params.roomsRequested) {
    unavailableReason = `Guest count exceeds capacity (${params.maxGuests * params.roomsRequested} max for ${params.roomsRequested} room(s)).`;
  } else if (minAvailable < params.roomsRequested) {
    unavailableReason =
      minAvailable === 0
        ? 'No rooms available for one or more selected nights.'
        : `Only ${minAvailable} room(s) remaining for all selected nights.`;
  }

  return {
    roomTypeId: params.roomTypeId,
    roomTypeName: params.roomTypeName,
    checkInDate: params.checkInDate,
    checkOutDate: params.checkOutDate,
    nightsCount,
    roomsRequested: params.roomsRequested,
    adultsCount: params.adultsCount,
    childrenCount: params.childrenCount,
    currency: 'XAF',
    availableUnitsForStay: minAvailable,
    isAvailable: unavailableReason === null,
    unavailableReason,
    nightlySubtotalMinorUnits,
    weekendSurchargeMinorUnits,
    cleaningFeeMinorUnits,
    serviceFeeMinorUnits,
    feesMinorUnits,
    totalMinorUnits: nightlySubtotalMinorUnits + feesMinorUnits,
    breakdown,
  };
}

export function evaluateCancellationEligibility(params: {
  status: ReservationStatus;
  checkInDate: string;
  checkInTime?: string;
  policy?: Partial<CancellationPolicyRecord> | null;
  now?: Date;
}): {
  canCancel: boolean;
  withinFreeWindow: boolean;
  applicableRefundPct: number;
  reasonIfBlocked?: string;
} {
  if (!['pending', 'accepted', 'confirmed'].includes(params.status)) {
    return {
      canCancel: false,
      withinFreeWindow: false,
      applicableRefundPct: 0,
      reasonIfBlocked: `Reservations with status "${params.status}" can no longer be cancelled.`,
    };
  }

  const now = params.now ?? new Date();
  const [y, m, d] = params.checkInDate.split('-').map(Number);
  const [hh, mm] = (params.checkInTime || '14:00').split(':').map((x) => Number(x) || 0);
  // Africa/Douala is UTC+1 year-round (no DST)
  const checkInUtcMs = Date.UTC(y, m - 1, d, hh - 1, mm);
  const hoursUntilCheckIn = (checkInUtcMs - now.getTime()) / 3600000;

  if (params.status === 'confirmed' && hoursUntilCheckIn < 0) {
    return {
      canCancel: false,
      withinFreeWindow: false,
      applicableRefundPct: 0,
      reasonIfBlocked: 'Confirmed reservations cannot be self-cancelled after check-in time has started.',
    };
  }

  const cutoffHours = params.policy?.freeCancellationHoursBeforeCheckin ?? 48;
  const beforePct = params.policy?.refundPercentageBeforeCutoff ?? 100;
  const afterPct = params.policy?.refundPercentageAfterCutoff ?? 0;

  if (params.policy?.policyType === 'non_refundable') {
    return {
      canCancel: true,
      withinFreeWindow: false,
      applicableRefundPct: 0,
    };
  }

  const withinFreeWindow = hoursUntilCheckIn >= cutoffHours;
  return {
    canCancel: true,
    withinFreeWindow,
    applicableRefundPct: withinFreeWindow ? beforePct : afterPct,
  };
}

export const ALLOWED_RESERVATION_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  pending: ['accepted', 'rejected', 'confirmed', 'cancelled', 'expired'],
  accepted: ['confirmed', 'rejected', 'cancelled', 'expired'],
  confirmed: ['completed', 'no_show', 'cancelled'],
  rejected: [],
  cancelled: [],
  expired: [],
  completed: [],
  no_show: [],
};

export function isAllowedReservationTransition(
  fromStatus: ReservationStatus,
  toStatus: ReservationStatus,
): boolean {
  return ALLOWED_RESERVATION_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

// ============================================================================
// ZOD VALIDATION SCHEMAS
// ============================================================================

const dateOnlySchema = z
  .string()
  .regex(DATE_ONLY_REGEX, 'Use YYYY-MM-DD date format.')
  .refine(isValidDateOnlyString, 'Invalid calendar date.');

export const guesthouseSearchSchema = z
  .object({
    destination: z.string().trim().max(120).optional(),
    citySlug: z.string().trim().max(60).optional(),
    regionCode: z.string().trim().max(10).optional(),
    guesthouseType: z
      .enum([
        'guesthouse',
        'short_stay_apartment',
        'furnished_studio',
        'villa_stay',
        'serviced_residence',
        'hotel_suite',
        'holiday_home',
        'bed_and_breakfast',
      ])
      .optional(),
    checkInDate: dateOnlySchema.optional(),
    checkOutDate: dateOnlySchema.optional(),
    adults: z.coerce.number().int().min(1).max(30).optional(),
    children: z.coerce.number().int().min(0).max(20).optional(),
    rooms: z.coerce.number().int().min(1).max(20).optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc']).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.checkInDate && val.checkOutDate) {
      if (val.checkOutDate <= val.checkInDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Check-out date must be after check-in date.',
          path: ['checkOutDate'],
        });
      }
    }
  });

export const createReservationSchema = z
  .object({
    guesthouseId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    checkInDate: dateOnlySchema,
    checkOutDate: dateOnlySchema,
    roomsRequested: z.number().int().min(1).max(20),
    adultsCount: z.number().int().min(1).max(40),
    childrenCount: z.number().int().min(0).max(40).default(0),
    guestContactName: z.string().trim().min(2, 'Guest full name is required.').max(120),
    guestContactPhone: z
      .string()
      .trim()
      .refine((v) => validateCountryPhoneNumber(v, 'CM').valid, {
        message: 'Enter a valid Cameroon phone number (+237...).',
      }),
    guestContactEmail: z.string().trim().email('Valid email address required.').max(160),
    arrivalTimeNote: z.string().trim().max(80).optional().nullable(),
    specialRequests: z.string().trim().max(800).optional().nullable(),
    extraGuests: z
      .array(
        z.object({
          fullName: z.string().trim().min(2).max(120),
          guestType: z.enum(['adult', 'child']),
        }),
      )
      .max(20)
      .default([]),
    acceptPolicies: z.literal(true, {
      message: 'Please acknowledge the house rules and cancellation policy.',
    }),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.checkOutDate <= val.checkInDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Check-out date must be strictly after check-in date.',
        path: ['checkOutDate'],
      });
    }
    const todayDouala = getDoualaTodayDateString();
    if (val.checkInDate < todayDouala) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Check-in date cannot be in the past.',
        path: ['checkInDate'],
      });
    }
  });

export const seasonalRuleSchema = z
  .object({
    label: z.string().trim().min(2).max(60),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
    nightlyRateMinorUnits: z.number().int().min(1000).max(50_000_000),
  })
  .refine((r) => r.endDate >= r.startDate, {
    message: 'Seasonal rule endDate must be on or after startDate.',
  });

export const roomTypeUpsertSchema = z
  .object({
    guesthouseId: z.string().uuid(),
    name: z.string().trim().min(2, 'Room category name is required.').max(100),
    description: z.string().trim().min(10, 'Add a helpful room description.').max(2000),
    roomCategory: z.enum([
      'standard',
      'deluxe',
      'studio',
      'suite',
      'apartment_unit',
      'family_room',
      'villa_unit',
      'executive',
    ]),
    nightlyRateMinorUnits: z.number().int().min(1000).max(50_000_000),
    weekendRateMinorUnits: z.number().int().min(1000).max(50_000_000).nullable().optional(),
    seasonalPricing: z.array(seasonalRuleSchema).max(12).default([]),
    maxAdults: z.number().int().min(1).max(20),
    maxChildren: z.number().int().min(0).max(12).default(0),
    maxGuests: z.number().int().min(1).max(24),
    roomsCount: z.number().int().min(1).max(200),
    bedConfiguration: z.string().trim().min(2).max(120),
    roomSizeSqm: z.number().int().min(6).max(2000).nullable().optional(),
    minStayNights: z.number().int().min(1).max(90).default(1),
    maxStayNights: z.number().int().min(1).max(365).default(90),
    amenities: z.array(z.string().trim()).max(30).default([]),
    breakfastIncluded: z.boolean().default(false),
    isActive: z.boolean().default(true),
    generateUnitsPrefix: z.string().trim().max(16).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.maxGuests < v.maxAdults) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Max total guests cannot be less than max adults.',
        path: ['maxGuests'],
      });
    }
    if (v.maxStayNights < v.minStayNights) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Max stay nights must be >= min stay nights.',
        path: ['maxStayNights'],
      });
    }
  });

export const guesthouseDetailsUpsertSchema = z.object({
  guesthouseType: z
    .enum([
      'guesthouse',
      'short_stay_apartment',
      'furnished_studio',
      'villa_stay',
      'serviced_residence',
      'hotel_suite',
      'holiday_home',
      'bed_and_breakfast',
    ])
    .optional(),
  shortSummary: z.string().trim().max(240).nullable().optional(),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format (e.g. 14:00).'),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format (e.g. 11:00).'),
  earlyCheckinPolicy: z.string().trim().max(300).nullable().optional(),
  lateCheckoutPolicy: z.string().trim().max(300).nullable().optional(),
  receptionHours: z.string().trim().max(120).nullable().optional(),
  houseRules: z.string().trim().max(2000).nullable().optional(),
  quietHours: z.string().trim().max(80).nullable().optional(),
  contactPhone: z
    .string()
    .trim()
    .refine((v) => !v || validateCountryPhoneNumber(v, 'CM').valid, {
      message: 'Invalid Cameroon phone number (+237...).',
    })
    .nullable()
    .optional(),
  contactEmail: z.string().trim().email().max(160).nullable().optional(),
  whatsappContact: z.string().trim().max(40).nullable().optional(),
  smokingAllowed: z.boolean().default(false),
  petsAllowed: z.boolean().default(false),
  eventsAllowed: z.boolean().default(false),
  breakfastIncluded: z.boolean().default(false),
  instantConfirmEnabled: z.boolean().default(false),
  holdExpiryHours: z.number().int().min(1).max(168).default(24),
  serviceFeeMinorUnits: z.number().int().min(0).max(5_000_000).default(0),
  cleaningFeeMinorUnits: z.number().int().min(0).max(5_000_000).default(0),
  amenities: z.array(z.string().trim()).max(30).default([]),
});

export const cancellationPolicyUpsertSchema = z.object({
  policyType: z.enum(['flexible', 'moderate', 'strict', 'non_refundable', 'custom']),
  nameEn: z.string().trim().min(2).max(100),
  nameFr: z.string().trim().min(2).max(100),
  descriptionEn: z.string().trim().min(5).max(500),
  descriptionFr: z.string().trim().min(5).max(500),
  freeCancellationHoursBeforeCheckin: z.number().int().min(0).max(720),
  refundPercentageBeforeCutoff: z.number().int().min(0).max(100),
  refundPercentageAfterCutoff: z.number().int().min(0).max(100),
});

export const maintenanceBlockCreateSchema = z
  .object({
    guesthouseId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    roomInventoryId: z.string().uuid().nullable().optional(),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
    unitsBlocked: z.number().int().min(1).max(200),
    reasonType: z.enum([
      'maintenance',
      'renovation',
      'owner_hold',
      'walk_in_offline',
      'inspection',
      'other',
    ]),
    reasonNotes: z.string().trim().max(400).nullable().optional(),
    forceAdminOverride: z.boolean().optional(),
  })
  .refine((v) => v.endDate > v.startDate, {
    message: 'Block end date must be after start date.',
    path: ['endDate'],
  });

export const availabilityOverrideSchema = z.object({
  guesthouseId: z.string().uuid(),
  roomTypeId: z.string().uuid(),
  stayDate: dateOnlySchema,
  availableUnitsOverride: z.number().int().min(0).max(200).nullable().optional(),
  customRateMinorUnits: z.number().int().min(1000).max(50_000_000).nullable().optional(),
  isClosed: z.boolean().default(false),
  note: z.string().trim().max(240).nullable().optional(),
});

export const reservationTransitionSchema = z
  .object({
    nextStatus: z.enum(['accepted', 'rejected', 'confirmed', 'cancelled', 'completed', 'no_show']),
    reason: z.string().trim().max(400).optional(),
    notes: z.string().trim().max(600).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.nextStatus === 'rejected' && (!v.reason || v.reason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A clear reason is required when declining a reservation request.',
        path: ['reason'],
      });
    }
  });
