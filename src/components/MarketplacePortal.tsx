import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Bath,
  BedDouble,
  Bookmark,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Home,
  Hotel,
  KeyRound,
  Landmark,
  LayoutGrid,
  List as ListIcon,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Navigation,
  Plus,
  Search,
  SlidersHorizontal,
  Trees,
  X,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  formatMinorUnitsMoney,
} from '../../shared/constants/cameroon';
import {
  CAMEROON_AMENITIES,
  CATEGORY_FILTER_CAPABILITIES,
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
  PROPERTY_CONDITIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
} from '../../shared/constants/marketplace';
import {
  CAMEROON_CITY_CENTROIDS,
  CAMEROON_DEFAULT_CENTER,
  formatApproxDistanceLabel,
  RADIUS_PRESETS_KM,
} from '../../shared/geo/geospatial';
import { getTranslations } from '../../shared/i18n/translations';
import {
  BRAND_VISUALS,
  CATEGORY_CARD_IMAGES,
  DESTINATION_IMAGES,
  PHASE5_SECTOR_IMAGES,
} from '../constants/visualAssets';
import { useSupabaseVisualAssets } from '../hooks/useSupabaseVisualAssets';
import { PropertyPhoto } from './PropertyMedia';
import { PropertyMapCanvas } from './PropertyMapCanvas';
import { OwnerDashboard } from './OwnerDashboard';
import { PropertySubmissionWizard } from './PropertySubmissionWizard';
import { GuesthouseMarketplace } from './GuesthouseMarketplace';
import { GuestReservationsPanel } from './GuestReservationsPanel';
import { PropertyDetailModal } from './PropertyDetailModal';
import { BuyerDashboard } from './BuyerDashboard';
import { VerificationCentre } from './VerificationCentre';
import { TrustBadgeBar } from './TrustBadgeBar';
import { CommunicationCentre, type StartConversationContext } from './CommunicationCentre';
import { NotificationCentre } from './NotificationCentre';
import { SupportCentre } from './SupportCentre';
import { PublicInfoView } from './PublicInfoView';
import {
  buildPublicPath,
  type ParsedPublicRoute,
  type PublicBuyerTab,
  type PublicInfoSlug,
  type PublicNotificationTab,
  type PublicOwnerWorkspace,
  type PublicPortalView,
} from '../../shared/navigation/navigationConfig';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  AgencyMembershipOption,
  FurnishedStatus,
  GeocodeSuggestion,
  HomeCategoryCardId,
  ListingDraftRecord,
  MapBoundingBox,
  MarketplaceCategorySlug,
  PropertyCondition,
  PropertyListing,
  PropertySortOption,
  RentalPeriod,
} from '../../shared/types/marketplace';

export type PortalView = PublicPortalView;

export interface PortalNavigationRequest {
  view: PortalView;
  categorySlug?: MarketplaceCategorySlug;
  activeHomeCard?: HomeCategoryCardId;
  exploreDisplayMode?: 'split' | 'map' | 'list';
  buyerTab?: PublicBuyerTab;
  ownerWorkspace?: PublicOwnerWorkspace;
  agencyFilterOnly?: boolean;
  notificationTab?: PublicNotificationTab;
  infoSlug?: PublicInfoSlug;
  conversationId?: string | null;
  startConversation?: StartConversationContext | null;
  ticketId?: string | null;
  nonce: number;
}

const CARD_ICONS: Record<HomeCategoryCardId, typeof Home> = {
  'rent-home': Home,
  guesthouses: Hotel,
  'short-stays': KeyRound,
  'buy-house': Landmark,
  'buy-land': Trees,
  commercial: Building2,
};

const CATEGORY_TABS: { slug: MarketplaceCategorySlug; en: string; fr: string }[] = [
  { slug: 'residential-rent', en: 'Rent a Home', fr: 'Location' },
  { slug: 'guesthouse-short-stay', en: 'Guesthouses & Short Stays', fr: 'Maisons d’hotes' },
  { slug: 'residential-buy', en: 'Buy a House', fr: 'Acheter maison' },
  { slug: 'land-buy', en: 'Buy Land', fr: 'Terrains' },
  { slug: 'commercial-rent', en: 'Commercial Rent', fr: 'Pro Location' },
  { slug: 'commercial-buy', en: 'Commercial Sale', fr: 'Pro Vente' },
];

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  yaounde: { lat: 3.848, lng: 11.5021 },
  douala: { lat: 4.0511, lng: 9.7679 },
  buea: { lat: 4.155, lng: 9.2435 },
  limbe: { lat: 4.0226, lng: 9.2063 },
  kribi: { lat: 2.9373, lng: 9.9077 },
  bafoussam: { lat: 5.4778, lng: 10.4176 },
  bamenda: { lat: 5.9631, lng: 10.1591 },
};

export function MarketplacePortal({
  language,
  session,
  onOpenAuth,
  autoStartWizard,
  onConsumedAutoWizard,
  navigationRequest,
  unreadNotificationsCount = 0,
  onUnreadNotificationsChange,
  onRouteStateChange,
  onSavedCountChange,
  onHasAgenciesChange,
  initialRoute,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  autoStartWizard?: boolean;
  onConsumedAutoWizard?: () => void;
  navigationRequest?: PortalNavigationRequest | null;
  unreadNotificationsCount?: number;
  onUnreadNotificationsChange?: (count: number) => void;
  onRouteStateChange?: (route: ParsedPublicRoute, path: string) => void;
  onSavedCountChange?: (count: number) => void;
  onHasAgenciesChange?: (hasAgencies: boolean) => void;
  initialRoute?: ParsedPublicRoute;
}) {
  const t = getTranslations(language);
  const { resolveAssetUrl, resolveHomeCardUrl, resolveDestinationUrl } = useSupabaseVisualAssets();
  const [view, setView] = useState<PortalView>(initialRoute?.view ?? 'home');

  // Location & Search state
  const [selectedCitySlug, setSelectedCitySlug] = useState<string>('yaounde');
  const [selectedRegionCode, setSelectedRegionCode] = useState<string>('CE');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // Explore Filters
  const [activeHomeCard, setActiveHomeCard] = useState<HomeCategoryCardId | undefined>(
    initialRoute?.activeHomeCard,
  );
  const [categorySlug, setCategorySlug] = useState<MarketplaceCategorySlug | undefined>(
    initialRoute?.categorySlug,
  );
  const [propertyType, setPropertyType] = useState<string | undefined>(undefined);
  const [filterRegion, setFilterRegion] = useState<string>('');
  const [filterCity, setFilterCity] = useState<string>('');
  const [filterNeighbourhood, setFilterNeighbourhood] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minBedrooms, setMinBedrooms] = useState('');
  const [minBathrooms, setMinBathrooms] = useState('');
  const [minLandSizeSqm, setMinLandSizeSqm] = useState('');
  const [maxLandSizeSqm, setMaxLandSizeSqm] = useState('');
  const [minBuildingSizeSqm, setMinBuildingSizeSqm] = useState('');
  const [maxBuildingSizeSqm, setMaxBuildingSizeSqm] = useState('');
  const [furnishedStatus, setFurnishedStatus] = useState<FurnishedStatus | ''>('');
  const [propertyCondition, setPropertyCondition] = useState<PropertyCondition | ''>('');
  const [readyForOccupation, setReadyForOccupation] = useState(false);
  const [titleDeedOnly, setTitleDeedOnly] = useState(false);
  const [sellerType, setSellerType] = useState<'owner' | 'agency' | ''>('');
  const [commercialTransactionMode, setCommercialTransactionMode] = useState<'rent' | 'sale' | ''>('');
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [checkInDate, setCheckInDate] = useState('');
  const [checkOutDate, setCheckOutDate] = useState('');
  const [guests, setGuests] = useState('');
  const [rooms, setRooms] = useState('');
  const [rentalPeriod, setRentalPeriod] = useState<RentalPeriod | ''>('');
  const [sort, setSort] = useState<PropertySortOption>('newest');
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Phase 6 Map, Geolocation, Radius & Location Autocomplete state
  const [exploreDisplayMode, setExploreDisplayMode] = useState<'split' | 'map' | 'list'>(
    initialRoute?.exploreDisplayMode ?? 'split',
  );
  const [mobileDrawerExpanded, setMobileDrawerExpanded] = useState(false);
  const [locationSuggestions, setLocationSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [nearMeCoords, setNearMeCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(10);
  const [customRadiusInput, setCustomRadiusInput] = useState<string>('');
  const [nearMePromptOpen, setNearMePromptOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(12);
  const [pendingBounds, setPendingBounds] = useState<MapBoundingBox | null>(null);
  const [activeBounds, setActiveBounds] = useState<MapBoundingBox | null>(null);
  const [mapItems, setMapItems] = useState<PropertyListing[]>([]);
  const [mapMissingCoordsCount, setMapMissingCoordsCount] = useState<number>(0);
  const [selectedMapProperty, setSelectedMapProperty] = useState<PropertyListing | null>(null);
  const [geoRecommendations, setGeoRecommendations] = useState<{
    guesthousesNearDestination: PropertyListing[];
    commercialBusinessHubs: PropertyListing[];
    landInRegion: PropertyListing[];
  }>({ guesthousesNearDestination: [], commercialBusinessHubs: [], landInRegion: [] });

  // Data collections
  const [featured, setFeatured] = useState<PropertyListing[]>([]);
  const [recentListings, setRecentListings] = useState<PropertyListing[]>([]);
  const [nearSelected, setNearSelected] = useState<PropertyListing[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<PropertyListing[]>([]);
  const [exploreItems, setExploreItems] = useState<PropertyListing[]>([]);
  const [exploreTotal, setExploreTotal] = useState(0);
  const [explorePages, setExplorePages] = useState(1);
  const [savedItems, setSavedItems] = useState<PropertyListing[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals: Property Detail + Submit Property
  const [selectedProperty, setSelectedProperty] = useState<PropertyListing | null>(null);

  const [editingProperty, setEditingProperty] = useState<PropertyListing | null>(null);
  const [resumingDraft, setResumingDraft] = useState<ListingDraftRecord | null>(null);
  const [userAgencies, setUserAgencies] = useState<AgencyMembershipOption[]>([]);
  const [wizardNotice, setWizardNotice] = useState<string | null>(null);
  const [selectedGuesthouseIdForBooking, setSelectedGuesthouseIdForBooking] = useState<string | null>(
    null,
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    initialRoute?.conversationId ?? null,
  );
  const [pendingStartConversation, setPendingStartConversation] =
    useState<StartConversationContext | null>(null);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(
    initialRoute?.ticketId ?? null,
  );
  const [buyerInitialTab, setBuyerInitialTab] = useState<PublicBuyerTab>(
    initialRoute?.buyerTab ?? 'offers',
  );
  const [ownerInitialWorkspace, setOwnerInitialWorkspace] = useState<PublicOwnerWorkspace>(
    initialRoute?.ownerWorkspace ?? 'listings',
  );
  const [ownerAgencyOnly, setOwnerAgencyOnly] = useState<boolean>(
    Boolean(initialRoute?.agencyFilterOnly),
  );
  const [notificationInitialTab, setNotificationInitialTab] = useState<PublicNotificationTab>(
    initialRoute?.notificationTab ?? 'feed',
  );
  const [infoSlug, setInfoSlug] = useState<PublicInfoSlug>(initialRoute?.infoSlug ?? 'about');
  const [subNavNonce, setSubNavNonce] = useState<number>(0);

  const navigateFromActionUrl = useCallback((actionUrl: string) => {
    try {
      const parsed = new URL(actionUrl, 'https://rentcam.local');
      const path = parsed.pathname;
      if (path.startsWith('/messages')) {
        setActiveConversationId(parsed.searchParams.get('conversation'));
        setView('messages');
        return;
      }
      if (path.startsWith('/reservations')) {
        setView('reservations');
        return;
      }
      if (path.startsWith('/buyer')) {
        setView('buyer');
        return;
      }
      if (path.startsWith('/owner')) {
        setView('owner');
        return;
      }
      if (path.startsWith('/verification')) {
        setView('verification');
        return;
      }
      if (path.startsWith('/support')) {
        setActiveTicketId(parsed.searchParams.get('ticket'));
        setView('support');
        return;
      }
      if (path.startsWith('/explore')) {
        setView('explore');
        return;
      }
      setView('notifications');
    } catch {
      setView('notifications');
    }
  }, []);

  const openRealtimeConversation = useCallback((context: StartConversationContext) => {
    setPendingStartConversation(context);
    setView('messages');
  }, []);

  useEffect(() => {
    if (!navigationRequest) return;
    if (navigationRequest.conversationId !== undefined) {
      setActiveConversationId(navigationRequest.conversationId ?? null);
    }
    if (navigationRequest.startConversation) {
      setPendingStartConversation(navigationRequest.startConversation);
    }
    if (navigationRequest.ticketId !== undefined) {
      setActiveTicketId(navigationRequest.ticketId ?? null);
    }
    if (navigationRequest.view === 'explore') {
      setCategorySlug(navigationRequest.categorySlug);
      setActiveHomeCard(navigationRequest.activeHomeCard);
      setPropertyType(undefined);
      setPage(1);
      if (navigationRequest.exploreDisplayMode) {
        setExploreDisplayMode(navigationRequest.exploreDisplayMode);
      } else {
        setExploreDisplayMode('split');
      }
    }
    if (navigationRequest.buyerTab) {
      setBuyerInitialTab(navigationRequest.buyerTab);
    }
    if (navigationRequest.ownerWorkspace) {
      setOwnerInitialWorkspace(navigationRequest.ownerWorkspace);
    }
    if (navigationRequest.agencyFilterOnly !== undefined) {
      setOwnerAgencyOnly(navigationRequest.agencyFilterOnly);
    }
    if (navigationRequest.notificationTab) {
      setNotificationInitialTab(navigationRequest.notificationTab);
    }
    if (navigationRequest.infoSlug) {
      setInfoSlug(navigationRequest.infoSlug);
    }
    setSubNavNonce(navigationRequest.nonce);
    setView(navigationRequest.view);
  }, [navigationRequest]);

  useEffect(() => {
    const route: ParsedPublicRoute = {
      view,
      categorySlug: view === 'explore' ? categorySlug : undefined,
      activeHomeCard: view === 'explore' ? activeHomeCard : undefined,
      exploreDisplayMode: view === 'explore' ? exploreDisplayMode : undefined,
      buyerTab: view === 'buyer' ? buyerInitialTab : undefined,
      ownerWorkspace: view === 'owner' ? ownerInitialWorkspace : undefined,
      agencyFilterOnly: view === 'owner' ? ownerAgencyOnly : undefined,
      notificationTab: view === 'notifications' ? notificationInitialTab : undefined,
      infoSlug: view === 'info' ? infoSlug : undefined,
      conversationId: view === 'messages' ? activeConversationId : undefined,
      ticketId: view === 'support' ? activeTicketId : undefined,
    };
    onRouteStateChange?.(route, buildPublicPath(route));
  }, [
    view,
    categorySlug,
    activeHomeCard,
    exploreDisplayMode,
    buyerInitialTab,
    ownerInitialWorkspace,
    ownerAgencyOnly,
    notificationInitialTab,
    infoSlug,
    activeConversationId,
    activeTicketId,
    onRouteStateChange,
  ]);

  useEffect(() => {
    onSavedCountChange?.(savedIds.length);
  }, [savedIds.length, onSavedCountChange]);

  useEffect(() => {
    onHasAgenciesChange?.(userAgencies.length > 0);
  }, [userAgencies.length, onHasAgenciesChange]);

  useEffect(() => {
    if (autoStartWizard && session) {
      setEditingProperty(null);
      setResumingDraft(null);
      setView('wizard');
      onConsumedAutoWizard?.();
    }
  }, [autoStartWizard, session, onConsumedAutoWizard]);

  useEffect(() => {
    if (!session?.access_token) {
      setUserAgencies([]);
      return;
    }
    fetch('/api/owner/dashboard', {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.agencies) setUserAgencies(d.agencies);
      })
      .catch(() => {});
  }, [session?.access_token]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const q = searchInput.trim();
    if (!q) {
      setLocationSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/geo/autocomplete?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : { suggestions: [] }))
        .then((json) => setLocationSuggestions(json.suggestions ?? []))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadHome = useCallback(async () => {
    setLoading(true);
    try {
      const [featRes, recRes, nearRes, geoRecRes] = await Promise.all([
        fetch('/api/marketplace/properties?featuredOnly=true&pageSize=6&sort=newest').then((r) =>
          r.json(),
        ),
        fetch('/api/marketplace/properties?pageSize=6&sort=newest').then((r) => r.json()),
        fetch(
          `/api/marketplace/properties?citySlug=${encodeURIComponent(selectedCitySlug)}&pageSize=6`,
        ).then((r) => r.json()),
        fetch(
          `/api/marketplace/recommendations?citySlug=${encodeURIComponent(selectedCitySlug)}&regionCode=${encodeURIComponent(selectedRegionCode)}`,
        )
          .then((r) => (r.ok ? r.json() : {}))
          .catch(() => ({})) as Promise<{
          guesthousesNearDestination?: PropertyListing[];
          commercialBusinessHubs?: PropertyListing[];
          landInRegion?: PropertyListing[];
        }>,
      ]);
      setFeatured(featRes.items ?? []);
      setRecentListings(recRes.items ?? []);
      setNearSelected(nearRes.items ?? []);
      setGeoRecommendations({
        guesthousesNearDestination: geoRecRes.guesthousesNearDestination ?? [],
        commercialBusinessHubs: geoRecRes.commercialBusinessHubs ?? [],
        landInRegion: geoRecRes.landInRegion ?? [],
      });

      if (session?.access_token) {
        const [savedRes, viewedRes] = await Promise.all([
          fetch('/api/marketplace/saved', {
            headers: { Authorization: `Bearer ${session.access_token}` },
          }).then((r) => (r.ok ? r.json() : { items: [] })),
          fetch('/api/marketplace/recently-viewed', {
            headers: { Authorization: `Bearer ${session.access_token}` },
          }).then((r) => (r.ok ? r.json() : { items: [] })),
        ]);
        const sItems: PropertyListing[] = savedRes.items ?? [];
        setSavedItems(sItems);
        setSavedIds(sItems.map((i) => i.id));
        setRecentlyViewed(viewedRes.items ?? []);
      } else {
        setSavedItems([]);
        setSavedIds([]);
        setRecentlyViewed([]);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedCitySlug, selectedRegionCode, session?.access_token]);

  const buildFilterQueryParams = useCallback(
    (includeBoundsAndPaging: boolean) => {
      const params = new URLSearchParams();
      if (debouncedKeyword.trim()) params.set('keyword', debouncedKeyword.trim());
      if (activeHomeCard && !categorySlug) params.set('homeCard', activeHomeCard);
      if (categorySlug) params.set('categorySlug', categorySlug);
      if (propertyType) params.set('propertyType', propertyType);
      if (filterRegion) params.set('regionCode', filterRegion);
      if (filterCity) params.set('citySlug', filterCity);
      if (filterNeighbourhood.trim()) params.set('neighbourhood', filterNeighbourhood.trim());
      if (minPrice) params.set('minPrice', minPrice);
      if (maxPrice) params.set('maxPrice', maxPrice);
      if (minBedrooms) params.set('minBedrooms', minBedrooms);
      if (minBathrooms) params.set('minBathrooms', minBathrooms);
      if (minLandSizeSqm) params.set('minLandSizeSqm', minLandSizeSqm);
      if (maxLandSizeSqm) params.set('maxLandSizeSqm', maxLandSizeSqm);
      if (minBuildingSizeSqm) params.set('minBuildingSizeSqm', minBuildingSizeSqm);
      if (maxBuildingSizeSqm) params.set('maxBuildingSizeSqm', maxBuildingSizeSqm);
      if (furnishedStatus) params.set('furnishedStatus', furnishedStatus);
      if (propertyCondition) params.set('propertyCondition', propertyCondition);
      if (readyForOccupation) params.set('readyForOccupation', 'true');
      if (titleDeedOnly) params.set('titleDeedOnly', 'true');
      if (sellerType) params.set('sellerType', sellerType);
      if (commercialTransactionMode) params.set('commercialTransactionMode', commercialTransactionMode);
      if (selectedAmenities.length > 0) params.set('amenities', selectedAmenities.join(','));
      if (checkInDate) params.set('checkInDate', checkInDate);
      if (checkOutDate) params.set('checkOutDate', checkOutDate);
      if (guests) params.set('guests', guests);
      if (rooms) params.set('rooms', rooms);
      if (rentalPeriod) params.set('rentalPeriod', rentalPeriod);
      if (nearMeCoords) {
        params.set('centerLat', String(nearMeCoords.lat));
        params.set('centerLng', String(nearMeCoords.lng));
        params.set('radiusKm', String(radiusKm));
      }
      if (activeBounds) {
        params.set('north', String(activeBounds.north));
        params.set('south', String(activeBounds.south));
        params.set('east', String(activeBounds.east));
        params.set('west', String(activeBounds.west));
      }
      params.set('sort', sort);
      if (includeBoundsAndPaging) {
        params.set('page', String(page));
        params.set('pageSize', '9');
      }
      return params;
    },
    [
      activeBounds,
      activeHomeCard,
      categorySlug,
      checkInDate,
      checkOutDate,
      commercialTransactionMode,
      debouncedKeyword,
      filterCity,
      filterNeighbourhood,
      filterRegion,
      furnishedStatus,
      guests,
      maxBuildingSizeSqm,
      maxLandSizeSqm,
      maxPrice,
      minBathrooms,
      minBedrooms,
      minBuildingSizeSqm,
      minLandSizeSqm,
      minPrice,
      nearMeCoords,
      page,
      propertyCondition,
      propertyType,
      radiusKm,
      readyForOccupation,
      rentalPeriod,
      rooms,
      selectedAmenities,
      sellerType,
      sort,
      titleDeedOnly,
    ],
  );

  const loadExplore = useCallback(async () => {
    setLoading(true);
    const listParams = buildFilterQueryParams(true);
    const mapParams = buildFilterQueryParams(false);
    mapParams.set('zoom', String(mapZoom));

    try {
      const [listRes, mapRes] = await Promise.all([
        fetch(`/api/marketplace/properties?${listParams.toString()}`).then((r) => r.json()),
        fetch(`/api/marketplace/map?${mapParams.toString()}`).then((r) => r.json()),
      ]);
      setExploreItems(listRes.items ?? []);
      setExploreTotal(listRes.total ?? 0);
      setExplorePages(listRes.totalPages ?? 1);
      setMapItems(mapRes.items ?? []);
      setMapMissingCoordsCount(mapRes.missingCoordinatesCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, [buildFilterQueryParams, mapZoom]);

  useEffect(() => {
    loadHome();
  }, [loadHome]);

  useEffect(() => {
    if (view === 'explore') {
      loadExplore();
    }
  }, [view, loadExplore]);

  const selectedCityObj =
    CAMEROON_CITIES.find((c) => c.slug === selectedCitySlug) ?? CAMEROON_CITIES[1];
  const capabilities = CATEGORY_FILTER_CAPABILITIES[categorySlug ?? 'residential-rent'];
  const subcategories = useMemo(
    () => (categorySlug ? PROPERTY_SUBCATEGORIES_BY_CATEGORY[categorySlug] : []),
    [categorySlug],
  );

  const handleToggleSave = async (propertyId: string) => {
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    const isSaved = savedIds.includes(propertyId);
    const res = await fetch(`/api/marketplace/saved/${propertyId}`, {
      method: isSaved ? 'DELETE' : 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      setSavedIds((prev) =>
        isSaved ? prev.filter((id) => id !== propertyId) : [propertyId, ...prev],
      );
      if (isSaved) {
        setSavedItems((prev) => prev.filter((item) => item.id !== propertyId));
      } else {
        loadHome();
      }
    }
  };

  const handleOpenProperty = async (prop: PropertyListing) => {
    setSelectedProperty(prop);
  };

  const handleDetectGps = (activateNearMeRadius = true) => {
    setGpsStatus(null);
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser. Choose a Cameroon city manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        let bestSlug = 'yaounde';
        let bestDist = Infinity;
        for (const [slug, coord] of Object.entries(CITY_COORDS)) {
          const d = Math.hypot(lat - coord.lat, lng - coord.lng);
          if (d < bestDist) {
            bestDist = d;
            bestSlug = slug;
          }
        }
        const city = CAMEROON_CITIES.find((c) => c.slug === bestSlug) ?? CAMEROON_CITIES[1];
        setSelectedCitySlug(city.slug);
        setSelectedRegionCode(city.regionCode);
        if (activateNearMeRadius) {
          setNearMeCoords({ lat, lng, label: `Near You (${city.nameEn})` });
          setMapCenter({ lat, lng });
          setMapZoom(12);
          setActiveBounds(null);
          setSort('nearest');
          setPage(1);
          setView('explore');
        }
        setGpsStatus(`Location aligned near ${city.nameEn}.`);
        setNearMePromptOpen(false);
        setLocationPickerOpen(false);
      },
      () => {
        setGpsStatus('Location permission declined. You can select any Cameroon city or neighbourhood manually.');
      },
      { timeout: 6000 },
    );
  };

  const handleSelectSuggestion = (s: GeocodeSuggestion) => {
    setShowSuggestions(false);
    setActiveBounds(null);
    setPage(1);
    if (s.regionCode) setFilterRegion(s.regionCode);
    if (s.citySlug) {
      setFilterCity(s.citySlug);
      setSelectedCitySlug(s.citySlug);
    }
    if (s.neighbourhood) {
      setFilterNeighbourhood(s.neighbourhood);
      setSearchInput(s.neighbourhood);
    } else {
      setFilterNeighbourhood('');
      setSearchInput(s.kind === 'geocoded' ? '' : s.label);
    }
    if (s.latitude !== null && s.longitude !== null) {
      setMapCenter({ lat: s.latitude, lng: s.longitude });
      setMapZoom(s.kind === 'region' ? 9 : s.kind === 'city' ? 12 : 14);
      if (s.kind === 'geocoded' || s.kind === 'neighbourhood') {
        setNearMeCoords({ lat: s.latitude, lng: s.longitude, label: s.label });
        setSort('nearest');
      }
    }
    setView('explore');
  };

  const handleStartListProperty = () => {
    if (!session) {
      onOpenAuth();
      return;
    }
    setEditingProperty(null);
    setResumingDraft(null);
    setWizardNotice(null);
    setView('wizard');
  };

  const renderPropertyCard = (prop: PropertyListing) => {
    const cover = prop.images.find((i) => i.isCover)?.publicUrl ?? prop.images[0]?.publicUrl ?? null;
    const isSaved = savedIds.includes(prop.id);
    const verified =
      prop.advertiser?.verificationStatus === 'verified' ||
      prop.advertiser?.agencyVerificationStatus === 'verified';

    return (
      <article
        key={prop.id}
        className="group overflow-hidden rounded-xl border border-[#E2DFD7] bg-white transition-all duration-200 hover:border-[#0F3D2E] hover:shadow-sm"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-[#EFECE6]">
          <button
            type="button"
            onClick={() => handleOpenProperty(prop)}
            aria-label={prop.title}
            className="block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-[#0F3D2E]"
          >
            <PropertyPhoto
              src={cover}
              alt={prop.title}
              categorySlug={prop.categorySlug}
              propertyType={prop.propertyType}
              language={language}
              className="transition-transform duration-500 group-hover:scale-105"
            />
          </button>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />
          <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#141A17]/80 px-2.5 py-1 text-[11px] font-semibold capitalize text-white backdrop-blur-xs">
            {prop.categorySlug.replace(/-/g, ' ')}
          </span>
          {prop.images.length > 1 && (
            <span className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
              1 / {prop.images.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => handleToggleSave(prop.id)}
            aria-label={isSaved ? t.marketplace.removeSaved : t.marketplace.saveProperty}
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#141A17] shadow-xs transition-transform hover:scale-105"
          >
            <Bookmark
              className={`h-4 w-4 ${isSaved ? 'fill-[#B68D40] text-[#B68D40]' : 'text-[#141A17]'}`}
            />
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleOpenProperty(prop)}
          className="block w-full p-4 text-left"
        >
          <p className="font-mono text-base font-bold tabular-nums text-[#0F3D2E]">
            {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
            {prop.rentalPeriod ? (
              <span className="font-sans text-xs font-medium text-[#4F5B54]">
                {' '}
                / {prop.rentalPeriod}
              </span>
            ) : null}
          </p>
          <h4 className="mt-1 line-clamp-1 font-display text-base font-semibold text-[#141A17]">
            {prop.title}
          </h4>
          <p className="mt-1 flex items-center justify-between gap-2 text-xs text-[#4F5B54]">
            <span className="flex min-w-0 items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F3D2E]" />
              <span className="truncate">
                {prop.neighbourhood ? `${prop.neighbourhood}, ` : ''}
                {prop.cityName}
              </span>
            </span>
            {formatApproxDistanceLabel(prop.distanceKm, language) && (
              <span className="shrink-0 font-mono text-[11px] font-semibold text-[#0F3D2E]">
                {formatApproxDistanceLabel(prop.distanceKm, language)}
              </span>
            )}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#EFECE6] pt-3 text-xs text-[#4F5B54]">
            {prop.bedrooms !== null && prop.bedrooms > 0 ? (
              <span className="flex items-center gap-1 tabular-nums">
                <BedDouble className="h-3.5 w-3.5" /> {prop.bedrooms}
              </span>
            ) : null}
            {prop.bathrooms !== null && prop.bathrooms > 0 ? (
              <span className="flex items-center gap-1 tabular-nums">
                <Bath className="h-3.5 w-3.5" /> {prop.bathrooms}
              </span>
            ) : null}
            {prop.landSizeSqm !== null && prop.landSizeSqm > 0 ? (
              <span className="flex items-center gap-1 tabular-nums">
                <Maximize2 className="h-3.5 w-3.5" /> {prop.landSizeSqm} m²
              </span>
            ) : null}
            {prop.moderationStatus === 'under_offer' ? (
              <span className="font-semibold text-[#B45309]">{t.transactions.underOfferBadge}</span>
            ) : null}
            {prop.trustBadges && prop.trustBadges.length > 0 ? (
              <div className="ml-auto">
                <TrustBadgeBar badges={prop.trustBadges} language={language} compact />
              </div>
            ) : verified ? (
              <span className="ml-auto flex items-center gap-1 font-semibold text-[#0F3D2E]">
                <CheckCircle2 className="h-3.5 w-3.5" /> {t.trust.identityVerified}
              </span>
            ) : null}
          </div>
        </button>
      </article>
    );
  };

  return (
    <div className="space-y-8">
      {/* Desktop Quick Sub-Navigation & Responsive Location / Listing Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-white p-3.5 sm:p-4">
        <div className="hidden flex-wrap items-center gap-2 md:flex">
          {(
            [
              { id: 'home', label: t.nav.home },
              { id: 'explore', label: t.nav.explore },
              { id: 'buy-sector', label: t.transactions.buyPropertiesTab },
              { id: 'land-sector', label: t.transactions.landMarketplaceTab },
              { id: 'commercial-sector', label: t.transactions.commercialTab },
              { id: 'guesthouses', label: t.hospitality.discoveryTab },
              { id: 'reservations', label: t.hospitality.myReservationsTab },
              { id: 'buyer', label: t.transactions.buyerDashboardTab },
              { id: 'saved', label: `${t.nav.saved} (${savedIds.length})` },
              { id: 'owner', label: t.owner.dashboardTitle },
              { id: 'verification', label: t.trust.verificationCentreTitle },
              { id: 'messages', label: t.communication.messagesTab },
              {
                id: 'notifications',
                label:
                  unreadNotificationsCount > 0
                    ? `${t.communication.notificationsTab} (${unreadNotificationsCount})`
                    : t.communication.notificationsTab,
              },
              { id: 'support', label: t.communication.supportTab },
            ] as const
          ).map((item) => {
            const isActive =
              (item.id === 'explore' && view === 'explore' && !categorySlug && !activeHomeCard) ||
              (item.id === 'buy-sector' && view === 'explore' && categorySlug === 'residential-buy') ||
              (item.id === 'land-sector' && view === 'explore' && categorySlug === 'land-buy') ||
              (item.id === 'commercial-sector' &&
                view === 'explore' &&
                (activeHomeCard === 'commercial' ||
                  categorySlug === 'commercial-rent' ||
                  categorySlug === 'commercial-buy')) ||
              view === item.id ||
              (view === 'wizard' && item.id === 'owner');

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'guesthouses') {
                    setSelectedGuesthouseIdForBooking(null);
                    setView('guesthouses');
                    return;
                  }
                  if (item.id === 'buy-sector') {
                    setActiveHomeCard(undefined);
                    setCategorySlug('residential-buy');
                    setPropertyType(undefined);
                    setPage(1);
                    setView('explore');
                    return;
                  }
                  if (item.id === 'land-sector') {
                    setActiveHomeCard(undefined);
                    setCategorySlug('land-buy');
                    setPropertyType(undefined);
                    setPage(1);
                    setView('explore');
                    return;
                  }
                  if (item.id === 'commercial-sector') {
                    setActiveHomeCard('commercial');
                    setCategorySlug(undefined);
                    setPropertyType(undefined);
                    setPage(1);
                    setView('explore');
                    return;
                  }
                  if (item.id === 'explore') {
                    setActiveHomeCard(undefined);
                    setCategorySlug(undefined);
                  }
                  setView(item.id);
                }}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#0F3D2E] text-white'
                    : 'bg-[#F7F6F2] text-[#4F5B54] hover:text-[#141A17]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLocationPickerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs font-semibold text-[#141A17]"
          >
            <MapPin className="h-3.5 w-3.5 text-[#0F3D2E]" />
            <span>
              {language === 'fr' ? selectedCityObj.nameFr : selectedCityObj.nameEn} ({selectedRegionCode})
            </span>
          </button>

          <button
            type="button"
            onClick={handleStartListProperty}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#B68D40] px-3.5 py-2 text-xs font-semibold text-[#141A17] hover:bg-[#c59d4f]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t.owner.listYourProperty}</span>
          </button>
        </div>
      </div>

      {wizardNotice && (
        <div className="rounded-xl border border-[#0F3D2E]/30 bg-[#EEF5F1] p-4 text-xs font-semibold text-[#0F3D2E]">
          {wizardNotice}
        </div>
      )}

      {/* Location Selector Drawer */}
      {locationPickerOpen && (
        <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#141A17]">
                {t.marketplace.selectLocation}
              </h3>
              <p className="mt-0.5 text-xs text-[#4F5B54]">{t.marketplace.gpsRationale}</p>
            </div>
            <button
              type="button"
              onClick={() => handleDetectGps()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs font-semibold text-[#0F3D2E]"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>{t.marketplace.useGps}</span>
            </button>
          </div>
          {gpsStatus && <p className="mt-2 text-xs text-[#B45309]">{gpsStatus}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {CAMEROON_CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                onClick={() => {
                  setSelectedCitySlug(city.slug);
                  setSelectedRegionCode(city.regionCode);
                  setLocationPickerOpen(false);
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  selectedCitySlug === city.slug
                    ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                    : 'border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17]'
                }`}
              >
                {language === 'fr' ? city.nameFr : city.nameEn}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar with Live Location Autocomplete & Near Me Trigger (Home & Explore) */}
      {(view === 'home' || view === 'explore') && (
        <div className="relative rounded-xl border border-[#E2DFD7] bg-white p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setShowSuggestions(false);
              if (searchInput.trim()) {
                setRecentSearches((prev) =>
                  [searchInput.trim(), ...prev.filter((s) => s !== searchInput.trim())].slice(0, 6),
                );
              }
              setView('explore');
            }}
            className="flex flex-wrap items-center gap-2.5"
          >
            <div className="relative flex min-w-[240px] flex-1 items-center gap-2 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3.5 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-[#4F5B54]" />
              <input
                type="text"
                value={searchInput}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder={t.geo.searchLocationPlaceholder}
                className="w-full bg-transparent text-sm text-[#141A17] focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setLocationSuggestions([]);
                  }}
                  aria-label={t.marketplace.clearSearch}
                  className="text-xs font-semibold text-[#4F5B54]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setNearMePromptOpen((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                nearMeCoords
                  ? 'border-[#0F3D2E] bg-[#EEF5F1] text-[#0F3D2E]'
                  : 'border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17] hover:border-[#0F3D2E]'
              }`}
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>{t.geo.nearMe}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setExploreDisplayMode('map');
                setView('explore');
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3.5 py-2.5 text-xs font-semibold text-[#0F3D2E] hover:border-[#0F3D2E]"
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>{t.geo.mapView}</span>
            </button>

            <button
              type="submit"
              className="shrink-0 whitespace-nowrap rounded-lg bg-[#0F3D2E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#195843]"
            >
              Search
            </button>
          </form>

          {/* Location Autocomplete Dropdown */}
          {showSuggestions && locationSuggestions.length > 0 && (
            <div className="mt-2 divide-y divide-[#EFECE6] rounded-xl border border-[#E2DFD7] bg-white shadow-lg">
              {locationSuggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectSuggestion(s)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs hover:bg-[#F7F6F2]"
                >
                  <span className="flex items-center gap-2 font-semibold text-[#141A17]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F3D2E]" />
                    <span>{s.label}</span>
                  </span>
                  <span className="text-[11px] text-[#78837C]">{s.subtitle}</span>
                </button>
              ))}
            </div>
          )}

          {/* Near Me Rationale & Radius Controls Drawer */}
          {nearMePromptOpen && (
            <div className="mt-3 rounded-xl border border-[#0F3D2E]/25 bg-[#F7F6F2] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#141A17]">
                    {language === 'fr' ? 'Decouverte de biens a proximite' : 'Discover Properties Near You'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#4F5B54]">{t.marketplace.gpsRationale}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDetectGps(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D2E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#195843]"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>{t.marketplace.useGps}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const c = CAMEROON_CITY_CENTROIDS[selectedCitySlug];
                      if (c) {
                        setNearMeCoords({ lat: c.lat, lng: c.lng, label: selectedCityObj.nameEn });
                        setMapCenter({ lat: c.lat, lng: c.lng });
                        setMapZoom(12);
                        setSort('nearest');
                        setNearMePromptOpen(false);
                        setView('explore');
                      }
                    }}
                    className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 text-xs font-semibold text-[#141A17]"
                  >
                    Search around {selectedCityObj.nameEn}
                  </button>
                </div>
              </div>
              {gpsStatus && <p className="text-xs font-medium text-[#B45309]">{gpsStatus}</p>}
            </div>
          )}

          {recentSearches.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#4F5B54]">
              <Clock className="h-3.5 w-3.5" />
              <span>{t.marketplace.recentSearches}:</span>
              {recentSearches.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setSearchInput(term);
                    setView('explore');
                  }}
                  className="rounded-md bg-[#F7F6F2] px-2.5 py-1 font-medium text-[#141A17] hover:bg-[#EFECE6]"
                >
                  {term}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* HOME VIEW */}
      {view === 'home' && (
        <div className="space-y-10">
          {/* 6 Category Cards (Photographic Priority) */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#141A17]">
                {t.home.categoriesTitle}
              </h2>
              <button
                type="button"
                onClick={() => setView('explore')}
                className="text-xs font-semibold text-[#0F3D2E] hover:underline"
              >
                {t.marketplace.exploreAllCta}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {HOME_MARKETPLACE_CARDS.map((card) => {
                const Icon = CARD_ICONS[card.id];
                const media = CATEGORY_CARD_IMAGES[card.id];
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      if (card.id === 'guesthouses' || card.id === 'short-stays') {
                        setSelectedGuesthouseIdForBooking(null);
                        setView('guesthouses');
                        return;
                      }
                      setActiveHomeCard(card.id);
                      setCategorySlug(card.categorySlug);
                      setPropertyType(undefined);
                      setPage(1);
                      setView('explore');
                    }}
                    className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#0F3D2E] text-left focus-visible:outline-2 focus-visible:outline-[#0F3D2E]"
                  >
                    <img
                      src={resolveHomeCardUrl(card.id, media.src)}
                      alt={language === 'fr' ? media.altFr : media.altEn}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
                    <div className="absolute left-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/25 bg-black/45 text-[#E5D3A8] backdrop-blur-xs">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-bold text-white">
                          {language === 'fr' ? card.titleFr : card.titleEn}
                        </h3>
                        <p className="mt-0.5 line-clamp-2 text-xs text-white/85">
                          {language === 'fr' ? card.subtitleFr : card.subtitleEn}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/95 text-[#0F3D2E] transition-transform duration-300 group-hover:translate-x-0.5">
                        <ChevronRight className="h-4 w-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Phase 5 Sales, Land & Commercial Sector Spotlight */}
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-[#141A17]">
                  {language === 'fr'
                    ? 'Ventes Residentielles, Terrains & Immobilier Pro'
                    : 'Property Sales, Land Plots & Commercial Spaces'}
                </h2>
                <p className="text-xs text-[#4F5B54]">
                  {language === 'fr'
                    ? 'Explorez les appartements a vendre, terrains titres, boutiques, bureaux et entrepots.'
                    : 'Dedicated sectors for houses & apartments for sale, titled land, offices, retail shops, and warehouses.'}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {(
                [
                  {
                    key: 'buyApartment',
                    assetKey: 'sector_buy_apartment',
                    titleEn: 'Apartments for Sale',
                    titleFr: 'Appartements a vendre',
                    cat: 'residential-buy' as MarketplaceCategorySlug,
                    type: 'apartment',
                    media: PHASE5_SECTOR_IMAGES.buyApartment,
                  },
                  {
                    key: 'buyHouse',
                    assetKey: 'category_buy_house',
                    titleEn: 'Villas & Houses',
                    titleFr: 'Villas & Maisons',
                    cat: 'residential-buy' as MarketplaceCategorySlug,
                    type: 'villa',
                    media: PHASE5_SECTOR_IMAGES.buyHouse,
                  },
                  {
                    key: 'buyLand',
                    assetKey: 'category_buy_land',
                    titleEn: 'Land & Plots',
                    titleFr: 'Terrains a vendre',
                    cat: 'land-buy' as MarketplaceCategorySlug,
                    type: undefined,
                    media: PHASE5_SECTOR_IMAGES.buyLand,
                  },
                  {
                    key: 'commercialShopOffice',
                    assetKey: 'sector_commercial_shop_office',
                    titleEn: 'Shops & Offices',
                    titleFr: 'Boutiques & Bureaux',
                    cat: 'commercial-rent' as MarketplaceCategorySlug,
                    type: 'office',
                    media: PHASE5_SECTOR_IMAGES.commercialShopOffice,
                  },
                  {
                    key: 'commercialWarehouse',
                    assetKey: 'sector_commercial_warehouse',
                    titleEn: 'Warehouses & Industrial',
                    titleFr: 'Entrepots & Industrie',
                    cat: 'commercial-buy' as MarketplaceCategorySlug,
                    type: 'warehouse',
                    media: PHASE5_SECTOR_IMAGES.commercialWarehouse,
                  },
                ] as const
              ).map((sector) => (
                <button
                  key={sector.key}
                  type="button"
                  onClick={() => {
                    setActiveHomeCard(undefined);
                    setCategorySlug(sector.cat);
                    setPropertyType(sector.type);
                    setPage(1);
                    setView('explore');
                  }}
                  className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#0F3D2E] text-left"
                >
                  <img
                    src={resolveAssetUrl(sector.assetKey, sector.media.src)}
                    alt={language === 'fr' ? sector.media.altFr : sector.media.altEn}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
                  <p className="absolute bottom-3 left-3 right-3 font-display text-sm font-bold text-white">
                    {language === 'fr' ? sector.titleFr : sector.titleEn}
                  </p>
                </button>
              ))}
            </div>
          </section>

          {/* Photographic Advertiser Promotional Banner */}
          <section className="relative overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#0F3D2E]">
            <img
              src={resolveAssetUrl('category_buy_house', BRAND_VISUALS.promoBanner)}
              alt={
                language === 'fr'
                  ? 'Architecture contemporaine de proprietes au Cameroun'
                  : 'Contemporary Cameroon residential architecture'
              }
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B2C21]/95 via-[#0F3D2E]/85 to-[#0F3D2E]/45" />
            <div className="relative flex flex-col items-start justify-between gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
              <div className="max-w-xl">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[#E5D3A8]">
                  RENTCAM · {language === 'fr' ? 'PROPRIETAIRES & AGENCES' : 'OWNERS & AGENCIES'}
                </span>
                <h2 className="mt-1.5 font-display text-2xl font-bold text-white">
                  {language === 'fr'
                    ? 'Publiez votre bien immobilier au Cameroun'
                    : 'Showcase your Cameroon property to verified seekers'}
                </h2>
                <p className="mt-1.5 text-sm text-[#DCE7E2]">
                  {language === 'fr'
                    ? 'Chaque annonce est verifiee par nos administrateurs avant publication publique.'
                    : 'Every submitted house, apartment, guesthouse, land plot, or commercial space receives administrator moderation before going live.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleStartListProperty}
                className="inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-xl bg-[#B68D40] px-5 py-3 text-sm font-bold text-[#141A17] transition-colors hover:bg-[#c59d4f]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.owner.listYourProperty}</span>
              </button>
            </div>
          </section>

          {/* Featured Properties */}
          <section>
            <h2 className="mb-4 font-display text-xl font-bold text-[#141A17]">
              {t.marketplace.featuredTitle}
            </h2>
            {loading ? (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {[1, 2, 3].map((k) => (
                  <div key={k} className="h-72 animate-pulse rounded-xl bg-[#EFECE6]" />
                ))}
              </div>
            ) : featured.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
                <p className="text-sm font-semibold text-[#141A17]">{t.marketplace.noListingsTitle}</p>
                <p className="mt-1 text-xs text-[#4F5B54]">{t.marketplace.noListingsBody}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {featured.map(renderPropertyCard)}
              </div>
            )}
          </section>

          {/* Recently Added */}
          <section>
            <h2 className="mb-4 font-display text-xl font-bold text-[#141A17]">
              {t.marketplace.recentlyAddedTitle}
            </h2>
            {recentListings.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-xs text-[#4F5B54]">
                {t.marketplace.noListingsBody}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {recentListings.map(renderPropertyCard)}
              </div>
            )}
          </section>

          {/* Popular Cameroon Locations (Photographic Destination Cards) */}
          <section>
            <h2 className="mb-4 font-display text-xl font-bold text-[#141A17]">
              {t.marketplace.popularLocationsTitle}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {POPULAR_CAMEROON_LOCATIONS.map((loc) => {
                const destImg = DESTINATION_IMAGES[loc.citySlug];
                return (
                  <button
                    key={loc.citySlug}
                    type="button"
                    onClick={() => {
                      setFilterCity(loc.citySlug);
                      setFilterRegion(loc.regionCode);
                      setView('explore');
                    }}
                    className="group relative h-44 overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#0F3D2E] text-left focus-visible:outline-2 focus-visible:outline-[#0F3D2E]"
                  >
                    {destImg && (
                      <img
                        src={resolveDestinationUrl(loc.citySlug, destImg.src)}
                        alt={language === 'fr' ? destImg.altFr : destImg.altEn}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />
                    <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-2">
                      <div>
                        <p className="font-display text-lg font-bold text-white">
                          {language === 'fr' ? loc.cityNameFr : loc.cityNameEn}
                        </p>
                        <p className="mt-0.5 text-xs text-white/85">
                          {loc.neighbourhoods.join(' · ')}
                        </p>
                      </div>
                      <Compass className="h-5 w-5 shrink-0 text-[#E5D3A8]" />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Near Selected Location & Location-Based Recommendations */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#141A17]">
                {t.marketplace.nearLocationTitle} ({selectedCityObj.nameEn})
              </h2>
              <button
                type="button"
                onClick={() => {
                  const c = CAMEROON_CITY_CENTROIDS[selectedCitySlug];
                  if (c) {
                    setMapCenter({ lat: c.lat, lng: c.lng });
                    setMapZoom(12);
                  }
                  setFilterCity(selectedCitySlug);
                  setExploreDisplayMode('split');
                  setView('explore');
                }}
                className="text-xs font-semibold text-[#0F3D2E] hover:underline"
              >
                {language === 'fr' ? 'Voir sur la carte' : `Explore ${selectedCityObj.nameEn} on Map`}
              </button>
            </div>
            {nearSelected.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-xs text-[#4F5B54]">
                No approved listings in {selectedCityObj.nameEn} yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {nearSelected.map(renderPropertyCard)}
              </div>
            )}

            {(geoRecommendations.guesthousesNearDestination.length > 0 ||
              geoRecommendations.commercialBusinessHubs.length > 0 ||
              geoRecommendations.landInRegion.length > 0) && (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-[#141A17]">
                    {t.geo.locationRecommendations} · {selectedCityObj.nameEn} & Region {selectedRegionCode}
                  </h3>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {geoRecommendations.guesthousesNearDestination.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCategorySlug('guesthouse-short-stay');
                          setFilterCity(selectedCitySlug);
                          setExploreDisplayMode('split');
                          setView('explore');
                        }}
                        className="rounded-lg bg-[#EEF5F1] px-3 py-1 font-semibold text-[#0F3D2E]"
                      >
                        {geoRecommendations.guesthousesNearDestination.length} Guesthouses in {selectedCityObj.nameEn}
                      </button>
                    )}
                    {geoRecommendations.commercialBusinessHubs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveHomeCard('commercial');
                          setExploreDisplayMode('split');
                          setView('explore');
                        }}
                        className="rounded-lg bg-[#FAF6EC] px-3 py-1 font-semibold text-[#6B4F12]"
                      >
                        {geoRecommendations.commercialBusinessHubs.length} Business Hubs
                      </button>
                    )}
                    {geoRecommendations.landInRegion.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCategorySlug('land-buy');
                          setFilterRegion(selectedRegionCode);
                          setExploreDisplayMode('split');
                          setView('explore');
                        }}
                        className="rounded-lg bg-[#F7F6F2] px-3 py-1 font-semibold text-[#141A17]"
                      >
                        {geoRecommendations.landInRegion.length} Land Plots in {selectedRegionCode}
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {[
                    ...geoRecommendations.guesthousesNearDestination.slice(0, 1),
                    ...geoRecommendations.commercialBusinessHubs.slice(0, 1),
                    ...geoRecommendations.landInRegion.slice(0, 1),
                  ].map(renderPropertyCard)}
                </div>
              </div>
            )}
          </section>

          {/* Recently Viewed (Authenticated users) */}
          {session && recentlyViewed.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-xl font-bold text-[#141A17]">
                {t.marketplace.recentlyViewedTitle}
              </h2>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                {recentlyViewed.map(renderPropertyCard)}
              </div>
            </section>
          )}
        </div>
      )}

      {/* EXPLORE VIEW */}
      {view === 'explore' && (
        <div className="space-y-6">
          {/* Category Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCategorySlug(undefined);
                setActiveHomeCard(undefined);
                setPropertyType(undefined);
                setPage(1);
              }}
              className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                !categorySlug
                  ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                  : 'border-[#E2DFD7] bg-white text-[#4F5B54]'
              }`}
            >
              All Categories
            </button>
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => {
                  setCategorySlug(cat.slug);
                  setActiveHomeCard(undefined);
                  setPropertyType(undefined);
                  setPage(1);
                }}
                className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                  categorySlug === cat.slug
                    ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                    : 'border-[#E2DFD7] bg-white text-[#4F5B54]'
                }`}
              >
                {language === 'fr' ? cat.fr : cat.en}
              </button>
            ))}

            <button
              type="button"
              onClick={handleStartListProperty}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#B68D40] px-3.5 py-2 text-xs font-semibold text-[#141A17]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.owner.listYourProperty}</span>
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F3D2E]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t.marketplace.filtersTitle}</span>
            </button>
          </div>

          {/* Subcategory Strip */}
          {subcategories.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPropertyType(undefined);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  !propertyType ? 'bg-[#195843] text-white' : 'bg-[#EFECE6] text-[#4F5B54]'
                }`}
              >
                All types
              </button>
              {subcategories.map((sub) => (
                <button
                  key={sub.slug}
                  type="button"
                  onClick={() => {
                    setPropertyType(sub.slug);
                    setPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    propertyType === sub.slug
                      ? 'bg-[#195843] text-white'
                      : 'bg-[#EFECE6] text-[#4F5B54]'
                  }`}
                >
                  {language === 'fr' ? sub.nameFr : sub.nameEn}
                </button>
              ))}
            </div>
          )}

          {/* Filter Panel */}
          {filtersOpen && (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <select
                  value={filterRegion}
                  onChange={(e) => {
                    setFilterRegion(e.target.value);
                    setFilterCity('');
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  <option value="">All Cameroon Regions</option>
                  {CAMEROON_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {language === 'fr' ? r.nameFr : r.nameEn}
                    </option>
                  ))}
                </select>

                <select
                  value={filterCity}
                  onChange={(e) => {
                    setFilterCity(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  <option value="">All Cities</option>
                  {(filterRegion
                    ? CAMEROON_CITIES.filter((c) => c.regionCode === filterRegion)
                    : CAMEROON_CITIES
                  ).map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {language === 'fr' ? c.nameFr : c.nameEn}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={filterNeighbourhood}
                  onChange={(e) => setFilterNeighbourhood(e.target.value)}
                  placeholder="Neighbourhood (e.g. Bastos)"
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                />

                <div className="flex gap-2">
                  <input
                    type="number"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    placeholder="Min XAF"
                    className="w-1/2 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 text-xs"
                  />
                  <input
                    type="number"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Max XAF"
                    className="w-1/2 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 text-xs"
                  />
                </div>

                {capabilities.showBedrooms && (
                  <input
                    type="number"
                    min={0}
                    value={minBedrooms}
                    onChange={(e) => setMinBedrooms(e.target.value)}
                    placeholder="Min Bedrooms"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                )}

                {capabilities.showBathrooms && (
                  <input
                    type="number"
                    min={0}
                    value={minBathrooms}
                    onChange={(e) => setMinBathrooms(e.target.value)}
                    placeholder="Min Bathrooms"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                )}

                {capabilities.showFurnished && (
                  <select
                    value={furnishedStatus}
                    onChange={(e) => setFurnishedStatus(e.target.value as FurnishedStatus | '')}
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  >
                    <option value="">Any Furnishing</option>
                    <option value="furnished">Furnished</option>
                    <option value="semi_furnished">Semi-furnished</option>
                    <option value="unfurnished">Unfurnished</option>
                  </select>
                )}

                {capabilities.showShortStayDates && (
                  <>
                    <input
                      type="date"
                      value={checkInDate}
                      onChange={(e) => setCheckInDate(e.target.value)}
                      aria-label="Check-in date"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                    <input
                      type="date"
                      value={checkOutDate}
                      onChange={(e) => setCheckOutDate(e.target.value)}
                      aria-label="Check-out date"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={guests}
                      onChange={(e) => setGuests(e.target.value)}
                      placeholder="Guests"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={rooms}
                      onChange={(e) => setRooms(e.target.value)}
                      placeholder="Rooms"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                    <select
                      value={rentalPeriod}
                      onChange={(e) => setRentalPeriod(e.target.value as RentalPeriod | '')}
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    >
                      <option value="">Daily / Weekly</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </>
                )}
                {(capabilities.showLandSize || !categorySlug) && (
                  <>
                    <input
                      type="number"
                      min={0}
                      value={minLandSizeSqm}
                      onChange={(e) => setMinLandSizeSqm(e.target.value)}
                      placeholder="Min Land m²"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      value={maxLandSizeSqm}
                      onChange={(e) => setMaxLandSizeSqm(e.target.value)}
                      placeholder="Max Land m²"
                      className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                    />
                  </>
                )}

                {(capabilities.showBuildingSize || !categorySlug) && (
                  <input
                    type="number"
                    min={0}
                    value={minBuildingSizeSqm}
                    onChange={(e) => setMinBuildingSizeSqm(e.target.value)}
                    placeholder="Min Floor / Building m²"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                )}

                <select
                  value={propertyCondition}
                  onChange={(e) => setPropertyCondition(e.target.value as PropertyCondition | '')}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  <option value="">Any Condition</option>
                  {PROPERTY_CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {language === 'fr' ? c.labelFr : c.labelEn}
                    </option>
                  ))}
                </select>

                <select
                  value={sellerType}
                  onChange={(e) => setSellerType(e.target.value as 'owner' | 'agency' | '')}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  <option value="">Owner & Agency</option>
                  <option value="owner">Individual Owner / Agent</option>
                  <option value="agency">Real-Estate Agency</option>
                </select>

                {(capabilities.showCommercialFilters || activeHomeCard === 'commercial') && (
                  <select
                    value={commercialTransactionMode}
                    onChange={(e) =>
                      setCommercialTransactionMode(e.target.value as 'rent' | 'sale' | '')
                    }
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  >
                    <option value="">Commercial Rent & Sale</option>
                    <option value="rent">Commercial For Rent</option>
                    <option value="sale">Commercial For Sale</option>
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-[#141A17]">
                <label className="inline-flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={titleDeedOnly}
                    onChange={(e) => setTitleDeedOnly(e.target.checked)}
                    className="h-4 w-4 accent-[#0F3D2E]"
                  />
                  <span>Declared Titre Foncier / Land Certificate Only</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={readyForOccupation}
                    onChange={(e) => setReadyForOccupation(e.target.checked)}
                    className="h-4 w-4 accent-[#0F3D2E]"
                  />
                  <span>Ready for Occupation Only</span>
                </label>
              </div>

              {capabilities.showShortStayDates && (
                <p className="rounded-lg bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                  {t.marketplace.shortStayAvailabilityNotice}
                </p>
              )}

              <div>
                <p className="mb-2 text-xs font-semibold text-[#4F5B54]">
                  {t.marketplace.amenities}
                </p>
                <div className="flex flex-wrap gap-2">
                  {CAMEROON_AMENITIES.map((am) => {
                    const active = selectedAmenities.includes(am.slug);
                    return (
                      <button
                        key={am.slug}
                        type="button"
                        onClick={() =>
                          setSelectedAmenities((prev) =>
                            prev.includes(am.slug)
                              ? prev.filter((s) => s !== am.slug)
                              : [...prev, am.slug],
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          active
                            ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                            : 'border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17]'
                        }`}
                      >
                        {language === 'fr' ? am.nameFr : am.nameEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCategorySlug(undefined);
                    setActiveHomeCard(undefined);
                    setPropertyType(undefined);
                    setFilterRegion('');
                    setFilterCity('');
                    setFilterNeighbourhood('');
                    setMinPrice('');
                    setMaxPrice('');
                    setMinBedrooms('');
                    setMinBathrooms('');
                    setMinLandSizeSqm('');
                    setMaxLandSizeSqm('');
                    setMinBuildingSizeSqm('');
                    setMaxBuildingSizeSqm('');
                    setFurnishedStatus('');
                    setPropertyCondition('');
                    setReadyForOccupation(false);
                    setTitleDeedOnly(false);
                    setSellerType('');
                    setCommercialTransactionMode('');
                    setSelectedAmenities([]);
                    setGuests('');
                    setRooms('');
                    setRentalPeriod('');
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E2DFD7] px-3.5 py-1.5 text-xs font-semibold text-[#4F5B54]"
                >
                  {t.marketplace.resetFilters}
                </button>
              </div>
            </div>
          )}

          {/* Active Radius & Sort & Map/List/Split Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-white p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#4F5B54]">
                {exploreTotal} approved listing(s)
              </span>

              {nearMeCoords && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#0F3D2E]/25 bg-[#EEF5F1] px-2.5 py-1 text-xs">
                  <Navigation className="h-3 w-3 text-[#0F3D2E]" />
                  <span className="font-semibold text-[#0F3D2E]">{nearMeCoords.label}</span>
                  <span className="text-[#4F5B54]">· {t.geo.radiusKm}:</span>
                  {RADIUS_PRESETS_KM.map((km) => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => {
                        setRadiusKm(km);
                        setCustomRadiusInput('');
                        setPage(1);
                      }}
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                        radiusKm === km
                          ? 'bg-[#0F3D2E] text-white'
                          : 'bg-white text-[#141A17]'
                      }`}
                    >
                      {km}km
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={customRadiusInput}
                    onChange={(e) => {
                      setCustomRadiusInput(e.target.value);
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 1 && v <= 300) {
                        setRadiusKm(v);
                        setPage(1);
                      }
                    }}
                    placeholder="km"
                    className="w-12 rounded border border-[#E2DFD7] bg-white px-1.5 py-0.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNearMeCoords(null);
                      if (sort === 'nearest') setSort('newest');
                      setPage(1);
                    }}
                    aria-label="Clear radius search"
                    className="ml-1 text-[#4F5B54] hover:text-[#141A17]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {activeBounds && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveBounds(null);
                    setPendingBounds(null);
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-[11px] font-semibold text-[#141A17]"
                >
                  <span>Clear map area filter</span>
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* View Switcher: Split / Map / List */}
              <div className="inline-flex rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-0.5">
                {(
                  [
                    { id: 'split', label: t.geo.splitView, icon: LayoutGrid },
                    { id: 'map', label: t.geo.mapView, icon: MapIcon },
                    { id: 'list', label: t.geo.listView, icon: ListIcon },
                  ] as const
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = exploreDisplayMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setExploreDisplayMode(mode.id)}
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active ? 'bg-[#0F3D2E] text-white' : 'text-[#4F5B54] hover:text-[#141A17]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>

              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as PropertySortOption);
                  setPage(1);
                }}
                className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17]"
              >
                {nearMeCoords && <option value="nearest">{t.geo.sortNearest}</option>}
                <option value="newest">{t.marketplace.sortNewest}</option>
                <option value="featured">Featured First</option>
                <option value="most_viewed">Most Viewed</option>
                <option value="price_asc">{t.marketplace.sortLowest}</option>
                <option value="price_desc">{t.marketplace.sortHighest}</option>
              </select>
            </div>
          </div>

          {mapMissingCoordsCount > 0 && exploreDisplayMode !== 'list' && (
            <p className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3.5 py-2 text-xs text-[#4F5B54]">
              {mapMissingCoordsCount}{' '}
              {language === 'fr'
                ? 'annonce(s) dans cette recherche n’ont pas encore de point carte et restent visibles en vue Liste.'
                : 'listing(s) matching your filters do not have map pins yet and remain available in List view.'}
            </p>
          )}

          {/* Synchronized Split / Map / List Content */}
          <div
            className={
              exploreDisplayMode === 'split'
                ? 'grid grid-cols-1 gap-5 lg:grid-cols-12'
                : 'space-y-5'
            }
          >
            {/* Interactive Map Pane */}
            {exploreDisplayMode !== 'list' && (
              <div
                className={
                  exploreDisplayMode === 'split'
                    ? 'lg:col-span-6 lg:sticky lg:top-4 lg:self-start space-y-2'
                    : 'space-y-3'
                }
              >
                <div className="relative">
                  <PropertyMapCanvas
                    listings={mapItems}
                    language={language}
                    heightClass={
                      exploreDisplayMode === 'map'
                        ? 'h-[500px] lg:h-[620px]'
                        : 'h-[380px] lg:h-[600px]'
                    }
                    center={
                      mapCenter ??
                      (filterCity && CAMEROON_CITY_CENTROIDS[filterCity]
                        ? CAMEROON_CITY_CENTROIDS[filterCity]
                        : CAMEROON_DEFAULT_CENTER)
                    }
                    zoom={mapCenter || filterCity ? mapZoom : CAMEROON_DEFAULT_CENTER.zoom}
                    selectedProperty={selectedMapProperty}
                    onSelectPropertyPin={(prop) => setSelectedMapProperty(prop)}
                    onOpenPropertyDetail={(prop) => handleOpenProperty(prop)}
                    onBoundsChange={(bounds, zoom) => {
                      setPendingBounds(bounds);
                      setMapZoom(zoom);
                    }}
                    searchCircle={
                      nearMeCoords
                        ? { lat: nearMeCoords.lat, lng: nearMeCoords.lng, radiusKm }
                        : null
                    }
                    showPrivacyCircleForSinglePin
                  />
                  {pendingBounds && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBounds(pendingBounds);
                        setPendingBounds(null);
                        setPage(1);
                      }}
                      className="absolute left-1/2 top-3 z-[410] -translate-x-1/2 whitespace-nowrap rounded-lg border border-[#0F3D2E] bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#0F3D2E] shadow-md hover:bg-[#EEF5F1]"
                    >
                      {t.geo.searchAreaAction}
                    </button>
                  )}
                </div>

                {/* Mobile expandable results drawer toggle when Map-only mode is active */}
                {exploreDisplayMode === 'map' && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-white p-3">
                    <button
                      type="button"
                      onClick={() => setMobileDrawerExpanded((v) => !v)}
                      className="flex w-full items-center justify-between text-xs font-semibold text-[#0F3D2E]"
                    >
                      <span>
                        {mobileDrawerExpanded ? 'Hide matching properties list' : `Show ${exploreItems.length} matching properties below map`}
                      </span>
                      <span>{mobileDrawerExpanded ? '▲' : '▼'}</span>
                    </button>
                    {mobileDrawerExpanded && (
                      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                        {exploreItems.map(renderPropertyCard)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* List Results Pane */}
            {exploreDisplayMode !== 'map' && (
              <div className={exploreDisplayMode === 'split' ? 'lg:col-span-6 space-y-5' : 'space-y-5'}>
                {loading ? (
                  <div
                    className={`grid grid-cols-1 gap-5 ${
                      exploreDisplayMode === 'split' ? 'md:grid-cols-2' : 'md:grid-cols-3'
                    }`}
                  >
                    {[1, 2, 3, 4].map((k) => (
                      <div key={k} className="h-72 animate-pulse rounded-xl bg-[#EFECE6]" />
                    ))}
                  </div>
                ) : exploreItems.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-white p-8">
                    <h3 className="font-display text-lg font-bold text-[#141A17]">
                      {t.marketplace.noListingsTitle}
                    </h3>
                    <p className="mt-1 text-sm text-[#4F5B54]">{t.marketplace.noListingsBody}</p>
                  </div>
                ) : (
                  <div
                    className={`grid grid-cols-1 gap-5 ${
                      exploreDisplayMode === 'split' ? 'md:grid-cols-2' : 'md:grid-cols-3'
                    }`}
                  >
                    {exploreItems.map(renderPropertyCard)}
                  </div>
                )}

                {explorePages > 1 && (
                  <div className="flex items-center justify-center gap-4">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-[#E2DFD7] bg-white p-2 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="font-mono text-xs font-semibold">
                      {page} / {explorePages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= explorePages}
                      onClick={() => setPage((p) => Math.min(explorePages, p + 1))}
                      className="rounded-lg border border-[#E2DFD7] bg-white p-2 disabled:opacity-40"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GUESTHOUSES & SHORT STAYS DISCOVERY + BOOKING VIEW */}
      {view === 'guesthouses' && (
        <GuesthouseMarketplace
          language={language}
          session={session}
          initialGuesthouseId={selectedGuesthouseIdForBooking}
          onClearInitialGuesthouse={() => setSelectedGuesthouseIdForBooking(null)}
          onOpenAuth={onOpenAuth}
          onOpenReservations={() => setView('reservations')}
          onStartGuesthouseChat={(gh) =>
            openRealtimeConversation({
              conversationType: 'guesthouse_reservation',
              guesthouseId: gh.id,
              recipientUserId: gh.operatorUserId,
              agencyId: gh.agencyId ?? undefined,
              subject: gh.name,
            })
          }
        />
      )}

      {/* GUEST RESERVATIONS DASHBOARD VIEW */}
      {view === 'reservations' && (
        <GuestReservationsPanel
          language={language}
          session={session}
          onOpenAuth={onOpenAuth}
          onBrowseGuesthouses={() => {
            setSelectedGuesthouseIdForBooking(null);
            setView('guesthouses');
          }}
          onMessageGuesthouse={(reservation) =>
            openRealtimeConversation({
              conversationType: 'guesthouse_reservation',
              guesthouseId: reservation.guesthouseId,
              reservationId: reservation.id,
              subject: `${reservation.guesthouseName} (${reservation.bookingReference ?? reservation.id.slice(0, 8)})`,
            })
          }
        />
      )}

      {/* SAVED VIEW */}
      {view === 'saved' && (
        <div>
          {!session ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-8">
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {t.marketplace.savedAuthTitle}
              </h3>
              <p className="mt-1 text-sm text-[#4F5B54]">{t.marketplace.savedAuthBody}</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-4 rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
              >
                {t.auth.signInCta}
              </button>
            </div>
          ) : savedItems.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-8">
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {t.marketplace.savedEmptyTitle}
              </h3>
              <p className="mt-1 text-sm text-[#4F5B54]">{t.marketplace.savedEmptyBody}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {savedItems.map(renderPropertyCard)}
            </div>
          )}
        </div>
      )}

      {/* BUYER HUB VIEW */}
      {view === 'buyer' && (
        <BuyerDashboard
          language={language}
          session={session}
          onOpenAuth={onOpenAuth}
          onSelectProperty={(prop) => setSelectedProperty(prop)}
          onOpenFullMessaging={(conversationId) => {
            setActiveConversationId(conversationId ?? null);
            setView('messages');
          }}
          initialTab={buyerInitialTab}
          navigationNonce={subNavNonce}
        />
      )}

      {/* PROPERTY DETAILS & TRANSACTIONS MODAL */}
      {selectedProperty && (
        <PropertyDetailModal
          property={selectedProperty}
          language={language}
          session={session}
          isSaved={savedIds.includes(selectedProperty.id)}
          onClose={() => setSelectedProperty(null)}
          onToggleSave={handleToggleSave}
          onOpenAuth={onOpenAuth}
          onSelectProperty={(prop) => setSelectedProperty(prop)}
          onOpenGuesthouseBooking={(id) => {
            setSelectedGuesthouseIdForBooking(id);
            setView('guesthouses');
          }}
          onOpenBuyerHub={() => setView('buyer')}
          onStartRealtimeChat={openRealtimeConversation}
        />
      )}

      {/* OWNER & AGENCY DASHBOARD VIEW */}
      {view === 'owner' && (
        <OwnerDashboard
          language={language}
          session={session}
          onStartNewListing={handleStartListProperty}
          onEditListing={(prop) => {
            setEditingProperty(prop);
            setResumingDraft(null);
            setWizardNotice(null);
            setView('wizard');
          }}
          onResumeDraft={(draft) => {
            setEditingProperty(null);
            setResumingDraft(draft);
            setWizardNotice(null);
            setView('wizard');
          }}
          onInspectProperty={(prop) => setSelectedProperty(prop)}
          onAgenciesLoaded={setUserAgencies}
          onOpenFullMessaging={(conversationId) => {
            setActiveConversationId(conversationId ?? null);
            setView('messages');
          }}
          initialWorkspace={ownerInitialWorkspace}
          agencyScopeOnly={ownerAgencyOnly}
          navigationNonce={subNavNonce}
        />
      )}

      {/* TRUST & VERIFICATION CENTRE VIEW */}
      {view === 'verification' && (
        <VerificationCentre
          language={language}
          session={session}
          agencies={userAgencies}
          onOpenAuth={onOpenAuth}
        />
      )}

      {/* PHASE 8: REAL-TIME COMMUNICATION CENTRE */}
      {view === 'messages' && (
        <CommunicationCentre
          language={language}
          session={session}
          onOpenAuth={onOpenAuth}
          initialConversationId={activeConversationId}
          pendingStartContext={pendingStartConversation}
          onConsumedStartContext={() => setPendingStartConversation(null)}
        />
      )}

      {/* PHASE 8: NOTIFICATION CENTRE & PREFERENCES */}
      {view === 'notifications' && (
        <NotificationCentre
          language={language}
          session={session}
          onOpenAuth={onOpenAuth}
          onNavigateActionUrl={(actionUrl) => navigateFromActionUrl(actionUrl)}
          onUnreadChanged={onUnreadNotificationsChange}
          initialTab={notificationInitialTab}
          navigationNonce={subNavNonce}
        />
      )}

      {/* PHASE 8: CUSTOMER SUPPORT & HELP CENTRE */}
      {view === 'support' && (
        <SupportCentre
          language={language}
          session={session}
          onOpenAuth={onOpenAuth}
          initialTicketId={activeTicketId}
        />
      )}

      {/* PUBLIC INFORMATION & POLICY PAGES */}
      {view === 'info' && (
        <PublicInfoView
          language={language}
          activeSlug={infoSlug}
          onSelectSlug={setInfoSlug}
          onOpenSupport={() => setView('support')}
          onExploreProperties={() => {
            setCategorySlug(undefined);
            setActiveHomeCard(undefined);
            setView('explore');
          }}
        />
      )}

      {/* 9-STEP PROPERTY SUBMISSION WIZARD */}
      {view === 'wizard' && session && (
        <PropertySubmissionWizard
          language={language}
          session={session}
          agencies={userAgencies}
          editingProperty={editingProperty}
          resumingDraft={resumingDraft}
          onCancel={() => {
            setEditingProperty(null);
            setResumingDraft(null);
            setView('owner');
          }}
          onCompleted={({ id, status, reapprovalRequired }) => {
            setEditingProperty(null);
            setResumingDraft(null);
            setWizardNotice(
              reapprovalRequired
                ? `Listing ${id} updated and returned to pending_review for administrator re-approval.`
                : `Listing ${id} submitted with status "${status}". An administrator will review it before public publication.`,
            );
            setView('owner');
          }}
        />
      )}
    </div>
  );
}
