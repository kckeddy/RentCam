import type { CurrencyCode, VerificationStatus } from './domain';
import type { PropertyAdvertiserSummary } from './marketplace';

export type GuesthouseType =
  | 'guesthouse'
  | 'short_stay_apartment'
  | 'furnished_studio'
  | 'villa_stay'
  | 'serviced_residence'
  | 'hotel_suite'
  | 'holiday_home'
  | 'bed_and_breakfast';

export type RoomCategorySlug =
  | 'standard'
  | 'deluxe'
  | 'studio'
  | 'suite'
  | 'apartment_unit'
  | 'family_room'
  | 'villa_unit'
  | 'executive';

export type ReservationStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'confirmed'
  | 'cancelled'
  | 'expired'
  | 'completed'
  | 'no_show';

export type CancellationPolicyType =
  | 'flexible'
  | 'moderate'
  | 'strict'
  | 'non_refundable'
  | 'custom';

export type MaintenanceBlockReason =
  | 'maintenance'
  | 'renovation'
  | 'owner_hold'
  | 'walk_in_offline'
  | 'inspection'
  | 'other';

export interface SeasonalRateRule {
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD inclusive
  nightlyRateMinorUnits: number;
}

export interface RoomTypeImage {
  id: string;
  roomTypeId: string;
  storageBucket: 'property-images';
  storagePath: string;
  publicUrl: string | null;
  caption: string | null;
  isCover: boolean;
  sortOrder: number;
}

export interface RoomInventoryUnit {
  id: string;
  roomTypeId: string;
  guesthouseId: string;
  unitCode: string;
  floorLabel: string | null;
  status: 'active' | 'maintenance' | 'inactive';
  notes: string | null;
}

export interface RoomTypeRecord {
  id: string;
  guesthouseId: string;
  name: string;
  slug: string | null;
  description: string;
  roomCategory: RoomCategorySlug;
  nightlyRateMinorUnits: number;
  weekendRateMinorUnits: number | null;
  seasonalPricing: SeasonalRateRule[];
  currency: CurrencyCode;
  maxAdults: number;
  maxChildren: number;
  maxGuests: number;
  roomsCount: number;
  bedConfiguration: string;
  roomSizeSqm: number | null;
  minStayNights: number;
  maxStayNights: number;
  amenities: string[];
  breakfastIncluded: boolean;
  isActive: boolean;
  sortOrder: number;
  images: RoomTypeImage[];
  inventoryUnits?: RoomInventoryUnit[];
  // Populated during date-filtered availability queries
  minAvailableUnits?: number;
  quotedNightlyAvgMinorUnits?: number;
  quotedTotalMinorUnits?: number;
}

export interface CancellationPolicyRecord {
  id: string;
  guesthouseId: string;
  policyType: CancellationPolicyType;
  nameEn: string;
  nameFr: string;
  descriptionEn: string;
  descriptionFr: string;
  freeCancellationHoursBeforeCheckin: number;
  refundPercentageBeforeCutoff: number;
  refundPercentageAfterCutoff: number;
  isDefault: boolean;
  isActive: boolean;
}

export interface GuesthouseDetailsRecord {
  guesthouseId: string;
  checkInTime: string;
  checkOutTime: string;
  earlyCheckinPolicy: string | null;
  lateCheckoutPolicy: string | null;
  receptionHours: string | null;
  houseRules: string | null;
  quietHours: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  whatsappContact: string | null;
  smokingAllowed: boolean;
  petsAllowed: boolean;
  eventsAllowed: boolean;
  breakfastIncluded: boolean;
  instantConfirmEnabled: boolean;
  holdExpiryHours: number;
  serviceFeeMinorUnits: number;
  cleaningFeeMinorUnits: number;
  amenities: string[];
}

export interface GuesthouseReviewAggregate {
  reviewCount: number;
  averageRating: number;
}

export interface GuesthouseSummary {
  id: string;
  propertyId: string | null;
  operatorUserId: string;
  agencyId: string | null;
  name: string;
  slug: string | null;
  guesthouseType: GuesthouseType;
  shortSummary: string | null;
  description: string | null;
  verificationStatus: VerificationStatus;
  countryCode: string;
  regionCode: string;
  citySlug: string;
  cityName: string;
  neighbourhood: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  defaultCurrency: CurrencyCode;
  isActive: boolean;
  moderationStatus: string | null;
  availabilityStatus: string | null;
  startingNightlyRateMinorUnits: number | null;
  maxRoomGuests: number;
  totalRoomUnits: number;
  roomTypesCount: number;
  coverPhotoUrl: string | null;
  galleryPhotos: string[];
  amenities: string[];
  details: GuesthouseDetailsRecord | null;
  cancellationPolicy: CancellationPolicyRecord | null;
  advertiser: PropertyAdvertiserSummary | null;
  // Strictly omitted/null unless genuine reviews exist
  reviewSummary: GuesthouseReviewAggregate | null;
  roomTypes?: RoomTypeRecord[];
}

export interface RoomAvailabilityDay {
  stayDate: string; // YYYY-MM-DD (Africa/Douala)
  totalUnits: number;
  blockedUnits: number;
  reservedUnits: number;
  availableUnits: number;
  nightlyRateMinorUnits: number;
  isClosed: boolean;
  isWeekend: boolean;
}

export interface StayPricingLineItem {
  stayDate: string;
  nightlyRateMinorUnits: number;
  roomsRequested: number;
  lineTotalMinorUnits: number;
  isWeekend: boolean;
}

export interface StayQuote {
  roomTypeId: string;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  roomsRequested: number;
  adultsCount: number;
  childrenCount: number;
  currency: CurrencyCode;
  availableUnitsForStay: number;
  isAvailable: boolean;
  unavailableReason: string | null;
  nightlySubtotalMinorUnits: number;
  weekendSurchargeMinorUnits: number;
  cleaningFeeMinorUnits: number;
  serviceFeeMinorUnits: number;
  feesMinorUnits: number;
  totalMinorUnits: number;
  breakdown: StayPricingLineItem[];
}

export interface ReservationGuestRecord {
  id: string;
  reservationId: string;
  fullName: string;
  guestType: 'adult' | 'child';
  phoneNumber: string | null;
  email: string | null;
  isPrimary: boolean;
}

export interface ReservationStatusHistoryItem {
  id: string;
  reservationId: string;
  fromStatus: ReservationStatus | null;
  toStatus: ReservationStatus;
  actorUserId: string | null;
  actorRole: string | null;
  reason: string | null;
  notes: string | null;
  createdAt: string;
}

export interface ReservationRecord {
  id: string;
  bookingReference: string | null;
  guestUserId: string;
  guesthouseId: string;
  propertyId: string | null;
  roomTypeId: string;
  guesthouseName: string;
  guesthouseCity: string;
  guesthouseNeighbourhood: string | null;
  guesthouseCoverUrl: string | null;
  roomTypeName: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  roomsRequested: number;
  adultsCount: number;
  childrenCount: number;
  nightlySubtotalMinorUnits: number;
  weekendSurchargeMinorUnits: number;
  feesMinorUnits: number;
  totalMinorUnits: number;
  currency: CurrencyCode;
  status: ReservationStatus;
  paymentStatus: 'unpaid_phase4';
  pricingBreakdown: StayPricingLineItem[];
  cancellationPolicySnapshot: Partial<CancellationPolicyRecord> | null;
  guestContactName: string | null;
  guestContactPhone: string | null;
  guestContactEmail: string | null;
  arrivalTimeNote: string | null;
  specialRequests: string | null;
  holdExpiresAt: string | null;
  acceptedAt: string | null;
  confirmedAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  guests?: ReservationGuestRecord[];
  statusHistory?: ReservationStatusHistoryItem[];
  operatorContactPhone?: string | null;
  operatorContactEmail?: string | null;
}

export interface RoomMaintenanceBlock {
  id: string;
  guesthouseId: string;
  roomTypeId: string;
  roomInventoryId: string | null;
  startDate: string;
  endDate: string;
  unitsBlocked: number;
  reasonType: MaintenanceBlockReason;
  reasonNotes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface GuesthouseSearchFilters {
  destination?: string;
  citySlug?: string;
  regionCode?: string;
  guesthouseType?: GuesthouseType;
  checkInDate?: string;
  checkOutDate?: string;
  adults?: number;
  children?: number;
  rooms?: number;
  minPrice?: number;
  maxPrice?: number;
  amenities?: string[];
  sort?: 'newest' | 'price_asc' | 'price_desc';
}
