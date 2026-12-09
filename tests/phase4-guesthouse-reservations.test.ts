import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  addDaysToDateOnly,
  buildStayQuote,
  computeRoomAvailabilityRange,
  createReservationSchema,
  dateRangesOverlapHalfOpen,
  enumerateStayNights,
  evaluateCancellationEligibility,
  getDoualaTodayDateString,
  isAllowedReservationTransition,
  isWeekendNight,
  resolveNightlyRateMinorUnits,
  roomTypeUpsertSchema,
} from '../shared/validation/guesthouse';
import type { RoomTypeRecord } from '../shared/types/guesthouse';

const SAMPLE_ROOM_TYPE: RoomTypeRecord = {
  id: '22222222-2222-4222-8222-222222222201',
  guesthouseId: '11111111-1111-4111-8111-111111111101',
  name: 'Deluxe Suite Bastos',
  slug: 'deluxe-suite-bastos',
  description: 'King bedroom with backup generator and breakfast.',
  roomCategory: 'suite',
  nightlyRateMinorUnits: 45_000,
  weekendRateMinorUnits: 55_000,
  seasonalPricing: [
    {
      label: 'December Peak',
      startDate: '2026-12-20',
      endDate: '2026-12-31',
      nightlyRateMinorUnits: 65_000,
    },
  ],
  currency: 'XAF',
  maxAdults: 2,
  maxChildren: 1,
  maxGuests: 3,
  roomsCount: 3,
  bedConfiguration: '1 King Bed',
  roomSizeSqm: 38,
  minStayNights: 1,
  maxStayNights: 30,
  amenities: ['wifi', 'air_conditioning', 'generator_backup'],
  breakfastIncluded: true,
  isActive: true,
  sortOrder: 0,
  images: [],
};

describe('Phase 4 Guesthouse SQL Migrations & Atomic Anti-Overbooking Schema', () => {
  const schemaMigration = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611280011_phase4_guesthouse_reservation_schema.sql'),
    'utf8',
  );
  const engineMigration = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/202611280012_phase4_availability_engine_rls_and_rpcs.sql'),
    'utf8',
  );

  it('creates all required Phase 4 hospitality tables and expands reservation workflow statuses', () => {
    for (const tableName of [
      'public.guesthouse_details',
      'public.reservation_cancellation_policies',
      'public.room_inventory',
      'public.room_type_images',
      'public.room_availability',
      'public.room_maintenance_blocks',
      'public.reservation_guests',
      'public.reservation_status_history',
    ]) {
      expect(schemaMigration).toContain(tableName);
    }

    for (const status of [
      'pending',
      'accepted',
      'rejected',
      'confirmed',
      'cancelled',
      'expired',
      'completed',
      'no_show',
    ]) {
      expect(schemaMigration).toContain(`'${status}'`);
    }
    expect(schemaMigration).toContain('unpaid_phase4');
  });

  it('enforces RLS, row-level FOR UPDATE anti-overbooking locks, and transition guards', () => {
    for (const tableName of [
      'public.guesthouse_details',
      'public.reservation_cancellation_policies',
      'public.room_inventory',
      'public.room_type_images',
      'public.room_availability',
      'public.room_maintenance_blocks',
      'public.reservation_guests',
      'public.reservation_status_history',
    ]) {
      expect(engineMigration).toContain(`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY`);
    }

    expect(engineMigration).toContain('CREATE OR REPLACE FUNCTION public.get_room_availability_snapshot');
    expect(engineMigration).toContain('CREATE OR REPLACE FUNCTION public.create_reservation_atomic');
    expect(engineMigration).toContain('FOR UPDATE');
    expect(engineMigration).toContain('CREATE OR REPLACE FUNCTION public.transition_reservation_status');
    expect(engineMigration).toContain('CREATE OR REPLACE FUNCTION public.expire_stale_reservation_holds');
    expect(engineMigration).toContain('CREATE OR REPLACE FUNCTION public.guard_reservation_client_mutations');
    expect(engineMigration).toContain("AT TIME ZONE 'Africa/Douala')::DATE");
  });
});

describe('Phase 4 Availability Engine, Cameroon Pricing & Reservation State Machine', () => {
  it('enforces half-open [check_in, check_out) date overlap and same-day turnover', () => {
    // Guest A stays Dec 10 -> Dec 12; Guest B checks in Dec 12 -> Dec 14 (allowed!)
    expect(dateRangesOverlapHalfOpen('2026-12-10', '2026-12-12', '2026-12-12', '2026-12-14')).toBe(false);
    // Guest C overlaps on Dec 11
    expect(dateRangesOverlapHalfOpen('2026-12-10', '2026-12-12', '2026-12-11', '2026-12-13')).toBe(true);
    expect(enumerateStayNights('2026-12-10', '2026-12-13')).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
    expect(addDaysToDateOnly('2026-12-30', 3)).toBe('2027-01-02');
    expect(getDoualaTodayDateString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('calculates base, Fri/Sat weekend, seasonal, and custom override XAF integer rates accurately', () => {
    // 2026-12-04 is a Friday, 2026-12-05 is Saturday, 2026-12-06 is Sunday
    expect(isWeekendNight('2026-12-04')).toBe(true);
    expect(isWeekendNight('2026-12-05')).toBe(true);
    expect(isWeekendNight('2026-12-06')).toBe(false);

    expect(
      resolveNightlyRateMinorUnits({
        stayDate: '2026-12-06',
        baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
        weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
        seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
      }),
    ).toBe(45_000);
    expect(
      resolveNightlyRateMinorUnits({
        stayDate: '2026-12-04',
        baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
        weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
        seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
      }),
    ).toBe(55_000);
    expect(
      resolveNightlyRateMinorUnits({
        stayDate: '2026-12-22',
        baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
        weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
        seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
      }),
    ).toBe(65_000);
    expect(
      resolveNightlyRateMinorUnits({
        stayDate: '2026-12-22',
        baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
        weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
        seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
        overrideRateMinorUnits: 72_000,
      }),
    ).toBe(72_000);

    const days = computeRoomAvailabilityRange({
      roomTypeId: SAMPLE_ROOM_TYPE.id,
      roomsCount: SAMPLE_ROOM_TYPE.roomsCount,
      baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
      weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
      seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
      startDate: '2026-12-04',
      endDate: '2026-12-07',
      overrides: [{ stayDate: '2026-12-06', customRateMinorUnits: 48_000 }],
    });

    const quote = buildStayQuote({
      roomTypeId: SAMPLE_ROOM_TYPE.id,
      roomTypeName: SAMPLE_ROOM_TYPE.name,
      baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
      maxGuests: SAMPLE_ROOM_TYPE.maxGuests,
      minStayNights: SAMPLE_ROOM_TYPE.minStayNights,
      maxStayNights: SAMPLE_ROOM_TYPE.maxStayNights,
      availabilityDays: days,
      checkInDate: '2026-12-04',
      checkOutDate: '2026-12-07',
      roomsRequested: 2,
      adultsCount: 2,
      childrenCount: 0,
      cleaningFeeMinorUnits: 5_000,
      serviceFeeMinorUnits: 2_500,
    });

    expect(quote.isAvailable).toBe(true);
    expect(quote.nightsCount).toBe(3);
    // 2 weekend nights (55k + 55k) + 1 custom Sunday (48k) = 158,000 per room * 2 rooms = 316,000
    expect(quote.nightlySubtotalMinorUnits).toBe(316_000);
    // Weekend surcharge over base 45k: (10k + 10k) * 2 rooms = 40,000
    expect(quote.weekendSurchargeMinorUnits).toBe(40_000);
    expect(quote.feesMinorUnits).toBe(7_500);
    expect(quote.totalMinorUnits).toBe(323_500);
  });

  it('prevents overbooking when active reservations, holds, and maintenance blocks exhaust inventory', () => {
    const days = computeRoomAvailabilityRange({
      roomTypeId: SAMPLE_ROOM_TYPE.id,
      roomsCount: SAMPLE_ROOM_TYPE.roomsCount, // 3 units total
      baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
      weekendRateMinorUnits: SAMPLE_ROOM_TYPE.weekendRateMinorUnits,
      seasonalPricing: SAMPLE_ROOM_TYPE.seasonalPricing,
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      maintenanceBlocks: [
        {
          startDate: '2026-12-11',
          endDate: '2026-12-13',
          unitsBlocked: 1,
        },
      ],
      reservations: [
        {
          checkInDate: '2026-12-10',
          checkOutDate: '2026-12-13',
          roomsRequested: 1,
          status: 'confirmed',
        },
        {
          checkInDate: '2026-12-11',
          checkOutDate: '2026-12-12',
          roomsRequested: 1,
          status: 'pending',
          holdExpiresAt: '2099-01-01T00:00:00.000Z',
        },
        {
          // Expired hold must NOT consume availability!
          checkInDate: '2026-12-10',
          checkOutDate: '2026-12-14',
          roomsRequested: 2,
          status: 'pending',
          holdExpiresAt: '2020-01-01T00:00:00.000Z',
        },
      ],
    });

    // On 2026-12-11: 3 total - 1 blocked - 1 confirmed - 1 active hold = 0 available
    const dec11 = days.find((d) => d.stayDate === '2026-12-11');
    expect(dec11?.availableUnits).toBe(0);

    const quoteOneRoom = buildStayQuote({
      roomTypeId: SAMPLE_ROOM_TYPE.id,
      roomTypeName: SAMPLE_ROOM_TYPE.name,
      baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
      maxGuests: SAMPLE_ROOM_TYPE.maxGuests,
      minStayNights: SAMPLE_ROOM_TYPE.minStayNights,
      maxStayNights: SAMPLE_ROOM_TYPE.maxStayNights,
      availabilityDays: days,
      checkInDate: '2026-12-10',
      checkOutDate: '2026-12-14',
      roomsRequested: 1,
      adultsCount: 2,
      childrenCount: 0,
    });
    expect(quoteOneRoom.isAvailable).toBe(false);
    expect(quoteOneRoom.availableUnitsForStay).toBe(0);

    // Same-day check-in starting Dec 13 (after block & confirmed reservation end Dec 13) has full 3 units
    const dec13Days = days.filter((d) => d.stayDate >= '2026-12-13' && d.stayDate < '2026-12-14');
    const dec13Quote = buildStayQuote({
      roomTypeId: SAMPLE_ROOM_TYPE.id,
      roomTypeName: SAMPLE_ROOM_TYPE.name,
      baseRateMinorUnits: SAMPLE_ROOM_TYPE.nightlyRateMinorUnits,
      maxGuests: SAMPLE_ROOM_TYPE.maxGuests,
      minStayNights: SAMPLE_ROOM_TYPE.minStayNights,
      maxStayNights: SAMPLE_ROOM_TYPE.maxStayNights,
      availabilityDays: dec13Days,
      checkInDate: '2026-12-13',
      checkOutDate: '2026-12-14',
      roomsRequested: 3,
      adultsCount: 2,
      childrenCount: 0,
    });
    expect(dec13Quote.isAvailable).toBe(true);
    expect(dec13Quote.availableUnitsForStay).toBe(3);
  });

  it('validates guest capacity, Cameroon phones, and reservation transition & cancellation rules', () => {
    expect(
      createReservationSchema.safeParse({
        guesthouseId: '11111111-1111-4111-8111-111111111101',
        roomTypeId: '22222222-2222-4222-8222-222222222201',
        checkInDate: '2026-12-15',
        checkOutDate: '2026-12-14',
        roomsRequested: 1,
        adultsCount: 2,
        childrenCount: 0,
        guestContactName: 'Paul Biya Jr',
        guestContactPhone: '+237 677 12 34 56',
        guestContactEmail: 'guest@rentcam.cm',
        acceptPolicies: true,
      }).success,
    ).toBe(false);

    expect(
      createReservationSchema.safeParse({
        guesthouseId: '11111111-1111-4111-8111-111111111101',
        roomTypeId: '22222222-2222-4222-8222-222222222201',
        checkInDate: '2026-12-15',
        checkOutDate: '2026-12-18',
        roomsRequested: 1,
        adultsCount: 2,
        childrenCount: 0,
        guestContactName: 'Marie Ngono',
        guestContactPhone: '+237677123456',
        guestContactEmail: 'marie@rentcam.cm',
        acceptPolicies: true,
      }).success,
    ).toBe(true);

    expect(
      roomTypeUpsertSchema.safeParse({
        guesthouseId: '11111111-1111-4111-8111-111111111101',
        name: 'Executive Room',
        roomCategory: 'executive',
        description: 'Quiet executive suite',
        nightlyRateMinorUnits: 45_000,
        maxAdults: 2,
        maxChildren: 1,
        maxGuests: 3,
        roomsCount: 4,
        bedConfiguration: '1 King Bed',
      }).success,
    ).toBe(true);

    expect(isAllowedReservationTransition('pending', 'accepted')).toBe(true);
    expect(isAllowedReservationTransition('pending', 'confirmed')).toBe(true);
    expect(isAllowedReservationTransition('pending', 'rejected')).toBe(true);
    expect(isAllowedReservationTransition('confirmed', 'completed')).toBe(true);
    expect(isAllowedReservationTransition('rejected', 'confirmed')).toBe(false);
    expect(isAllowedReservationTransition('completed', 'cancelled')).toBe(false);

    const elig = evaluateCancellationEligibility({
      status: 'confirmed',
      checkInDate: '2099-05-10',
      policy: {
        policyType: 'moderate',
        freeCancellationHoursBeforeCheckin: 48,
        refundPercentageBeforeCutoff: 100,
        refundPercentageAfterCutoff: 0,
      },
    });
    expect(elig.canCancel).toBe(true);
    expect(elig.withinFreeWindow).toBe(true);

    const closedElig = evaluateCancellationEligibility({
      status: 'completed',
      checkInDate: '2026-01-01',
    });
    expect(closedElig.canCancel).toBe(false);
  });
});

describe('Phase 4 Express API Endpoints & Authentication Enforcement', () => {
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

  it('reports Phase 4 on /api/health and serves public guesthouses discovery', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
    const healthJson = await health.json();
    expect(healthJson.phase).toBeGreaterThanOrEqual(4);

    const ghRes = await fetch(`${baseUrl}/api/guesthouses`);
    expect(ghRes.status).toBe(200);
    const ghJson = await ghRes.json();
    expect(Array.isArray(ghJson.items)).toBe(true);
  });

  it('rejects unauthenticated requests on every Phase 4 reservation, operator, and admin route with 401', async () => {
    const sampleId = '11111111-1111-4111-8111-111111111101';
    const protectedEndpoints = [
      { method: 'POST', path: '/api/reservations' },
      { method: 'GET', path: '/api/reservations/my' },
      { method: 'GET', path: `/api/reservations/${sampleId}` },
      { method: 'POST', path: `/api/reservations/${sampleId}/cancel` },
      { method: 'GET', path: '/api/operator/guesthouses' },
      { method: 'PUT', path: `/api/operator/guesthouses/${sampleId}/details` },
      { method: 'PUT', path: `/api/operator/guesthouses/${sampleId}/cancellation-policy` },
      { method: 'POST', path: '/api/operator/room-types' },
      { method: 'PATCH', path: `/api/operator/room-types/${sampleId}` },
      { method: 'DELETE', path: `/api/operator/room-types/${sampleId}` },
      { method: 'POST', path: `/api/operator/room-types/${sampleId}/images/signed-upload` },
      { method: 'POST', path: `/api/operator/room-types/${sampleId}/images` },
      { method: 'DELETE', path: `/api/operator/room-types/${sampleId}/images/${sampleId}` },
      { method: 'GET', path: `/api/operator/guesthouses/${sampleId}/calendar` },
      { method: 'POST', path: '/api/operator/maintenance-blocks' },
      { method: 'DELETE', path: `/api/operator/maintenance-blocks/${sampleId}` },
      { method: 'POST', path: '/api/operator/availability-overrides' },
      { method: 'GET', path: '/api/operator/reservations' },
      { method: 'POST', path: `/api/operator/reservations/${sampleId}/transition` },
      { method: 'POST', path: '/api/operator/reservations/expire-stale' },
      { method: 'GET', path: '/api/admin/guesthouses' },
      { method: 'GET', path: '/api/admin/reservations' },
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
