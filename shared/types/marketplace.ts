import type { CurrencyCode, VerificationStatus } from './domain';
import type { PropertyVerificationScope, TrustBadgeDescriptor, VerificationWorkflowStatus } from './trust';

export type MarketplaceCategorySlug =
  | 'residential-rent'
  | 'guesthouse-short-stay'
  | 'residential-buy'
  | 'land-buy'
  | 'commercial-rent'
  | 'commercial-buy';

export type HomeCategoryCardId =
  | 'rent-home'
  | 'guesthouses'
  | 'short-stays'
  | 'buy-house'
  | 'buy-land'
  | 'commercial';

export type ListingIntent = 'rent' | 'short_stay' | 'buy';
export type RentalPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type FurnishedStatus = 'furnished' | 'semi_furnished' | 'unfurnished' | 'not_applicable';
export type AvailabilityStatus = 'available' | 'unavailable' | 'rented' | 'sold' | 'suspended';
export type ModerationStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'published'
  | 'active'
  | 'under_offer'
  | 'sold'
  | 'rejected'
  | 'needs_correction'
  | 'withdrawn'
  | 'suspended'
  | 'expired'
  | 'archived';

export type PropertySortOption =
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'most_viewed'
  | 'featured'
  | 'nearest';
export type LocationPrecision = 'exact' | 'approximate' | 'city_only' | 'missing';
export type LocationVisibility = 'exact' | 'approximate';
export type CoordinateStatus = 'unverified' | 'verified' | 'invalid' | 'missing' | 'flagged';
export type CoordinateSource = 'owner_pin' | 'geocoded' | 'admin_verified' | 'city_centroid' | 'none';
export type NearbyPlaceCategory =
  | 'schools'
  | 'hospitals'
  | 'markets'
  | 'shopping'
  | 'transport'
  | 'restaurants'
  | 'roads'
  | 'universities';

export interface MapBoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapClusterItem {
  id: string;
  latitude: number;
  longitude: number;
  count: number;
  propertyIds: string[];
  minPriceMinorUnits: number;
  sampleProperty: PropertyListing;
}

export interface GeocodeSuggestion {
  id: string;
  label: string;
  subtitle: string;
  kind: 'country' | 'region' | 'city' | 'neighbourhood' | 'landmark' | 'geocoded';
  countryCode: string;
  countryName?: string | null;
  regionCode?: string | null;
  citySlug?: string | null;
  cityName?: string | null;
  division?: string | null;
  subdivision?: string | null;
  neighbourhood?: string | null;
  streetName?: string | null;
  latitude: number | null;
  longitude: number | null;
  bounds?: MapBoundingBox | null;
  source: 'database' | 'reference' | 'geocoder' | 'external_geocoder';
}

export interface NearbyPlaceItem {
  id: string;
  name: string;
  category: NearbyPlaceCategory;
  latitude: number;
  longitude: number;
  distanceKm: number;
  address?: string | null;
}

export interface MapProviderConfig {
  provider: 'openstreetmap' | 'mapbox';
  tileUrl: string;
  attribution: string;
  geocoderProvider: 'nominatim' | 'mapbox' | 'locationiq' | 'database_only';
  externalGeocoderEnabled: boolean;
  nearbyPlacesEnabled: boolean;
}
export type PropertyCondition =
  | 'new_build'
  | 'excellent'
  | 'good'
  | 'needs_renovation'
  | 'under_construction';
export type AdvertiserRole =
  | 'individual_owner'
  | 'independent_agent'
  | 'agency_representative'
  | 'guesthouse_operator';
export type ZoningType =
  | 'residential'
  | 'commercial'
  | 'mixed_use'
  | 'agricultural'
  | 'industrial';
export type LandDocumentation =
  | 'titre_foncier'
  | 'land_certificate'
  | 'customary_deed'
  | 'allocation_letter'
  | 'pending_title'
  | 'other';
export type MediaType = 'image' | 'video';

export type PrivateDocumentType =
  | 'titre_foncier_scan'
  | 'site_plan'
  | 'building_permit'
  | 'ownership_attestation'
  | 'commercial_lease_template'
  | 'other';

export type ViewingAppointmentStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'rescheduled'
  | 'confirmed'
  | 'cancelled';

export type PurchaseOfferStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'COUNTERED'
  | 'WITHDRAWN'
  | 'EXPIRED';

export interface PropertyImage {
  id: string;
  propertyId: string;
  storagePath: string;
  publicUrl: string | null;
  caption: string | null;
  isCover: boolean;
  sortOrder: number;
  mediaType?: MediaType;
  storageBucket?: 'property-images' | 'property-videos';
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
}

export interface AmenityItem {
  id: string;
  slug: string;
  nameEn: string;
  nameFr: string;
  categoryScope: 'all' | 'residential' | 'guesthouse' | 'land' | 'commercial';
  iconName: string;
}

export interface PropertyAdvertiserSummary {
  id: string;
  fullName: string;
  accountCategory: string;
  verificationStatus: VerificationStatus;
  memberSince?: string | null;
  agencyId: string | null;
  agencyName: string | null;
  agencyVerificationStatus: VerificationStatus | null;
}

export interface SaleDetailsRecord {
  propertyId: string;
  sellerType: 'individual_owner' | 'independent_agent' | 'agency_representative';
  yearBuilt: number | null;
  readyForOccupation: boolean;
  isNegotiable: boolean;
  titleDeedAvailable: boolean;
  ownershipClaimType: string | null;
  legalDisclaimerNote: string;
}

export interface LandSpecificationRecord {
  propertyId: string;
  plotSizeSqm: number | null;
  plotSizeHectares: number | null;
  dimensionsLabel: string | null;
  roadAccess: boolean;
  electricityAvailable: boolean;
  waterAvailable: boolean;
  zoningClassification: ZoningType | null;
  titleStatus: LandDocumentation | null;
  isNegotiable: boolean;
  pricePerPlotMinorUnits: number | null;
  pricePerSqmMinorUnits: number | null;
  sellerClaimDisclaimer: string;
}

export interface CommercialSpecificationRecord {
  propertyId: string;
  commercialSubtype:
    | 'shop'
    | 'office'
    | 'warehouse'
    | 'commercial_building'
    | 'business_premises'
    | 'hotel'
    | 'restaurant'
    | 'industrial_property';
  transactionMode: 'rent' | 'sale';
  floorAreaSqm: number | null;
  parkingSpaces: number;
  floorsCount: number;
  accessibilityNotes: string | null;
  permittedUsage: string | null;
  facilities: string[];
  loadingBay: boolean;
  threePhasePower: boolean;
}

export interface PropertyDocumentRecord {
  id: string;
  propertyId: string;
  uploadedBy: string;
  documentType: PrivateDocumentType;
  title: string;
  storageBucket: 'property-documents';
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  reviewStatus: 'seller_uploaded' | 'admin_reviewed' | 'flagged';
  reviewNotes: string | null;
  signedUrl?: string | null;
  createdAt: string;
}

export interface PropertyListing {
  id: string;
  ownerId: string;
  agencyId: string | null;
  assignedAgentUserId?: string | null;
  assignedAgentName?: string | null;
  title: string;
  description: string;
  categorySlug: MarketplaceCategorySlug;
  propertyType: string;
  listingType: ListingIntent;
  priceMinorUnits: number;
  currency: CurrencyCode;
  rentalPeriod: RentalPeriod | null;
  countryCode: string;
  regionCode: string;
  division?: string | null;
  subdivision?: string | null;
  citySlug: string;
  cityName: string;
  neighbourhood: string | null;
  streetName?: string | null;
  address: string | null;
  streetOrLandmark?: string | null;
  latitude: number | null;
  longitude: number | null;
  locationPrecision?: LocationPrecision;
  locationVisibility?: LocationVisibility;
  coordinateStatus?: CoordinateStatus;
  coordinateSource?: CoordinateSource;
  locationVerifiedAt?: string | null;
  distanceKm?: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  landSizeSqm: number | null;
  buildingSizeSqm: number | null;
  furnishedStatus: FurnishedStatus;
  propertyCondition?: PropertyCondition;
  advertiserRole?: AdvertiserRole;
  landDimensions?: string | null;
  zoningType?: ZoningType | null;
  landDocumentation?: LandDocumentation | null;
  additionalNotes?: string | null;
  rejectionReason?: string | null;
  moderationNotes?: string | null;
  submittedAt?: string | null;
  wizardStep?: number;
  enquiriesCount?: number;
  viewCount?: number;
  isNegotiable?: boolean;
  pricePerSqmMinorUnits?: number | null;
  readyForOccupation?: boolean | null;
  soldDeclaredAt?: string | null;
  saleDetails?: SaleDetailsRecord | null;
  landSpec?: LandSpecificationRecord | null;
  commercialSpec?: CommercialSpecificationRecord | null;
  documentsCount?: number;
  amenities: string[];
  availabilityStatus: AvailabilityStatus;
  moderationStatus: ModerationStatus;
  featuredStatus: boolean;
  propertyVerificationStatus?: VerificationWorkflowStatus;
  propertyVerificationScope?: PropertyVerificationScope;
  propertyVerifiedAt?: string | null;
  trustBadges?: TrustBadgeDescriptor[];
  guesthouseMaxGuests: number | null;
  guesthouseRoomsCount: number | null;
  images: PropertyImage[];
  advertiser: PropertyAdvertiserSummary | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  expiresAt: string | null;
  deletedAt: string | null;
}

export interface PropertySearchFilters {
  keyword?: string;
  homeCard?: HomeCategoryCardId;
  categorySlug?: MarketplaceCategorySlug;
  propertyType?: string;
  listingType?: ListingIntent;
  regionCode?: string;
  division?: string;
  subdivision?: string;
  citySlug?: string;
  neighbourhood?: string;
  minPrice?: number;
  maxPrice?: number;
  minBedrooms?: number;
  minBathrooms?: number;
  minLandSizeSqm?: number;
  maxLandSizeSqm?: number;
  minBuildingSizeSqm?: number;
  maxBuildingSizeSqm?: number;
  furnishedStatus?: FurnishedStatus;
  propertyCondition?: PropertyCondition;
  readyForOccupation?: boolean;
  titleDeedOnly?: boolean;
  verifiedOnly?: boolean;
  sellerType?: 'owner' | 'agency';
  commercialTransactionMode?: 'rent' | 'sale';
  amenities?: string[];
  availabilityStatus?: AvailabilityStatus;
  featuredOnly?: boolean;
  checkInDate?: string;
  checkOutDate?: string;
  guests?: number;
  rooms?: number;
  rentalPeriod?: RentalPeriod;
  north?: number;
  south?: number;
  east?: number;
  west?: number;
  centerLat?: number;
  centerLng?: number;
  radiusKm?: number;
  hasCoordinatesOnly?: boolean;
  sort?: PropertySortOption;
  page?: number;
  pageSize?: number;
}

export interface PaginatedPropertiesResult {
  items: PropertyListing[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PopularLocationItem {
  citySlug: string;
  cityNameEn: string;
  cityNameFr: string;
  regionCode: string;
  neighbourhoods: string[];
}

export interface WizardMediaItem {
  localId: string;
  mediaType: MediaType;
  storageBucket: 'property-images' | 'property-videos';
  storagePath: string;
  previewUrl: string | null;
  mimeType: string;
  fileSizeBytes: number;
  width?: number | null;
  height?: number | null;
  durationSeconds?: number | null;
  isCover: boolean;
  sortOrder: number;
  caption?: string;
  uploadStatus: 'pending' | 'uploading' | 'uploaded' | 'error';
  progressPct?: number;
  errorMessage?: string;
}

export interface ListingWizardPayload {
  propertyId?: string | null;
  draftId?: string | null;
  wizardStep: number;
  categorySlug: MarketplaceCategorySlug;
  propertyType: string;
  listingType: ListingIntent;
  title: string;
  description: string;
  propertyCondition: PropertyCondition;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  buildingSizeSqm: number | null;
  landSizeSqm: number | null;
  furnishedStatus: FurnishedStatus;
  landDimensions: string;
  zoningType: ZoningType | '';
  landDocumentation: LandDocumentation | '';
  isNegotiable?: boolean;
  readyForOccupation?: boolean | null;
  yearBuilt?: number | null;
  roadAccess?: boolean;
  electricityAvailable?: boolean;
  waterAvailable?: boolean;
  pricePerPlotMinorUnits?: number | null;
  commercialFloorAreaSqm?: number | null;
  commercialParkingSpaces?: number | null;
  commercialFloorsCount?: number | null;
  commercialAccessibility?: string;
  commercialPermittedUsage?: string;
  commercialFacilities?: string[];
  commercialLoadingBay?: boolean;
  commercialThreePhasePower?: boolean;
  guesthouseMaxGuests: number | null;
  guesthouseRoomsCount: number | null;
  countryCode: string;
  regionCode: string;
  division?: string;
  subdivision?: string;
  citySlug: string;
  neighbourhood: string;
  streetName?: string;
  address: string;
  streetOrLandmark?: string;
  latitude: number | null;
  longitude: number | null;
  locationVisibility?: LocationVisibility;
  locationPrecision?: LocationPrecision;
  coordinateSource?: CoordinateSource;
  priceMinorUnits: number | null;
  currency: CurrencyCode;
  rentalPeriod: RentalPeriod | null;
  amenities: string[];
  additionalNotes: string;
  advertiserRole: AdvertiserRole;
  agencyId: string | null;
  assignedAgentUserId: string | null;
  media: WizardMediaItem[];
  idempotencyKey?: string;
}

export interface ListingDraftRecord {
  id: string;
  ownerUserId: string;
  agencyId: string | null;
  propertyId: string | null;
  categorySlug: MarketplaceCategorySlug | null;
  wizardStep: number;
  titlePreview: string;
  draftPayload: Partial<ListingWizardPayload>;
  createdAt: string;
  updatedAt: string;
}

export interface ListingStatusHistoryItem {
  id: string;
  propertyId: string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: string | null;
  actorRole: string | null;
  reason: string | null;
  notes: string | null;
  createdAt: string;
}

export type OwnerDashboardTab =
  | 'all'
  | 'published'
  | 'pending'
  | 'drafts'
  | 'rejected'
  | 'unavailable';

export interface OwnerDashboardStats {
  total: number;
  published: number;
  pending: number;
  drafts: number;
  rejected: number;
  unavailable: number;
  totalEnquiries: number;
}

export type OwnerListingAction =
  | 'view'
  | 'edit'
  | 'duplicate'
  | 'withdraw'
  | 'mark_unavailable'
  | 'mark_available'
  | 'mark_under_offer'
  | 'declare_sold'
  | 'reopen_available'
  | 'delete_draft'
  | 'resubmit'
  | 'assign_agent';

export interface AgencyMemberOption {
  userId: string;
  fullName: string;
  email: string;
  agencyRole: 'owner' | 'manager' | 'agent' | 'staff';
}

export interface AgencyMembershipOption {
  id: string;
  name: string;
  verificationStatus: VerificationStatus;
  memberRole: 'owner' | 'manager' | 'agent' | 'staff';
  canAssignAgents: boolean;
  members: AgencyMemberOption[];
}

export interface OwnerNotificationItem {
  id: string;
  userId: string;
  propertyId: string | null;
  reservationId?: string | null;
  type:
    | 'listing_submitted'
    | 'listing_approved'
    | 'listing_published'
    | 'listing_rejected'
    | 'listing_corrections_requested'
    | 'listing_suspended'
    | 'listing_expiring_soon'
    | 'listing_under_offer'
    | 'listing_marked_sold'
    | 'enquiry_received'
    | 'reservation_requested'
    | 'reservation_accepted'
    | 'reservation_rejected'
    | 'reservation_confirmed'
    | 'reservation_cancelled'
    | 'reservation_expired'
    | 'reservation_completed'
    | 'reservation_checkin_reminder'
    | 'message_received'
    | 'viewing_requested'
    | 'viewing_accepted'
    | 'viewing_rejected'
    | 'viewing_rescheduled'
    | 'viewing_confirmed'
    | 'viewing_cancelled'
    | 'offer_received'
    | 'offer_accepted'
    | 'offer_rejected'
    | 'offer_countered'
    | 'offer_withdrawn'
    | 'offer_expired'
    | 'property_reported';
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ConversationMessageRecord {
  id: string;
  conversationId: string;
  senderUserId: string;
  senderRole: 'buyer' | 'seller' | 'agency' | 'admin';
  body: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ConversationRecord {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyPriceMinorUnits: number;
  propertyCategorySlug: MarketplaceCategorySlug;
  buyerUserId: string;
  buyerName: string;
  sellerUserId: string;
  sellerName: string;
  agencyId: string | null;
  agencyName: string | null;
  subject: string;
  enquiryType: 'general' | 'rental' | 'purchase' | 'viewing' | 'commercial_lease' | 'land_enquiry';
  status: 'open' | 'archived' | 'closed';
  lastMessageAt: string;
  lastMessagePreview: string;
  buyerUnreadCount: number;
  sellerUnreadCount: number;
  createdAt: string;
  messages?: ConversationMessageRecord[];
}

export interface ViewingAppointmentRecord {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyCategorySlug: MarketplaceCategorySlug;
  conversationId: string | null;
  buyerUserId: string;
  buyerName: string;
  sellerUserId: string;
  sellerName: string;
  agencyId: string | null;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  proposedAlternateDate: string | null;
  proposedAlternateTime: string | null;
  proposedAlternateAt: string | null;
  meetingNotes: string | null;
  sellerResponseNotes: string | null;
  cancellationReason: string | null;
  status: ViewingAppointmentStatus;
  respondedAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface PurchaseOfferHistoryItem {
  id: string;
  offerId: string;
  propertyId: string;
  fromStatus: string | null;
  toStatus: PurchaseOfferStatus;
  amountMinorUnits: number;
  actorUserId: string | null;
  actorRole: string;
  notes: string | null;
  createdAt: string;
}

export interface PurchaseOfferRecord {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyAskingPriceMinorUnits: number;
  propertyCategorySlug: MarketplaceCategorySlug;
  propertyModerationStatus: ModerationStatus;
  conversationId: string | null;
  buyerUserId: string;
  buyerName: string;
  sellerUserId: string;
  sellerName: string;
  agencyId: string | null;
  offerAmountMinorUnits: number;
  currency: CurrencyCode;
  counterAmountMinorUnits: number | null;
  message: string | null;
  sellerNotes: string | null;
  financingNote: string | null;
  status: PurchaseOfferStatus;
  disclaimerAcknowledged: boolean;
  expiresAt: string | null;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
  history: PurchaseOfferHistoryItem[];
}

export interface BuyerDashboardSummary {
  savedProperties: PropertyListing[];
  recentlyViewed: PropertyListing[];
  conversations: ConversationRecord[];
  viewings: ViewingAppointmentRecord[];
  offers: PurchaseOfferRecord[];
  notifications: OwnerNotificationItem[];
}

export interface PropertyReportRecord {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  propertyModerationStatus: ModerationStatus;
  reporterUserId: string;
  reporterName: string;
  reason: string;
  details: string | null;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  resolutionAction: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface DuplicateClusterItem {
  clusterKey: string;
  citySlug: string;
  propertyType: string;
  listings: Array<{
    id: string;
    title: string;
    ownerId: string;
    ownerName: string;
    priceMinorUnits: number;
    moderationStatus: ModerationStatus;
    createdAt: string;
  }>;
}
