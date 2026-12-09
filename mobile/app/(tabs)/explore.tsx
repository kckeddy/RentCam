import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, ChevronRight, LocateFixed, Plus, SlidersHorizontal, Search, X } from 'lucide-react-native';
import { CAMEROON_CITIES, CAMEROON_REGIONS } from '../../../shared/constants/cameroon';
import {
  CAMEROON_AMENITIES,
  CATEGORY_FILTER_CAPABILITIES,
  HOME_MARKETPLACE_CARDS,
  PROPERTY_CONDITIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
} from '../../../shared/constants/marketplace';
import {
  CAMEROON_CITY_CENTROIDS,
  RADIUS_PRESETS_KM,
} from '../../../shared/geo/geospatial';
import type {
  FurnishedStatus,
  HomeCategoryCardId,
  MarketplaceCategorySlug,
  PropertyCondition,
  PropertyListing,
  PropertySearchFilters,
  PropertySortOption,
  RentalPeriod,
} from '../../../shared/types/marketplace';
import { PropertyCard, PropertyCardSkeleton } from '../../src/components/PropertyCard';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  RentcamModal,
  ScreenContainer,
} from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { useMarketplace } from '../../src/contexts/MarketplaceContext';
import { fetchMarketplaceProperties } from '../../src/services/marketplace';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

const CATEGORY_OPTIONS: { slug: MarketplaceCategorySlug; en: string; fr: string }[] = [
  { slug: 'residential-rent', en: 'Rent Home', fr: 'Location' },
  { slug: 'guesthouse-short-stay', en: 'Guesthouses & Stays', fr: 'Maisons d’hotes' },
  { slug: 'residential-buy', en: 'Buy House', fr: 'Achat Maison' },
  { slug: 'land-buy', en: 'Buy Land', fr: 'Terrains' },
  { slug: 'commercial-rent', en: 'Commercial Rent', fr: 'Pro Location' },
  { slug: 'commercial-buy', en: 'Commercial Sale', fr: 'Pro Vente' },
];

export default function ExploreScreen() {
  const params = useLocalSearchParams<{
    keyword?: string;
    homeCard?: HomeCategoryCardId;
    categorySlug?: MarketplaceCategorySlug;
    citySlug?: string;
    regionCode?: string;
    neighbourhood?: string;
    featuredOnly?: string;
  }>();

  const { user, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();
  const { savedIds, toggleSave, addRecentSearch } = useMarketplace();

  const [keyword, setKeyword] = useState(params.keyword ?? '');
  const [debouncedKeyword, setDebouncedKeyword] = useState(params.keyword ?? '');
  const [homeCard, setHomeCard] = useState<HomeCategoryCardId | undefined>(params.homeCard);
  const [categorySlug, setCategorySlug] = useState<MarketplaceCategorySlug | undefined>(
    params.categorySlug,
  );
  const [propertyType, setPropertyType] = useState<string | undefined>(undefined);
  const [regionCode, setRegionCode] = useState<string | undefined>(params.regionCode);
  const [citySlug, setCitySlug] = useState<string | undefined>(params.citySlug);
  const [neighbourhood, setNeighbourhood] = useState<string>(params.neighbourhood ?? '');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minBedrooms, setMinBedrooms] = useState<number | undefined>(undefined);
  const [minBathrooms, setMinBathrooms] = useState<number | undefined>(undefined);
  const [minLandSizeSqm, setMinLandSizeSqm] = useState('');
  const [maxLandSizeSqm, setMaxLandSizeSqm] = useState('');
  const [minBuildingSizeSqm, setMinBuildingSizeSqm] = useState('');
  const [propertyCondition, setPropertyCondition] = useState<PropertyCondition | undefined>(undefined);
  const [readyForOccupation, setReadyForOccupation] = useState(false);
  const [titleDeedOnly, setTitleDeedOnly] = useState(false);
  const [sellerType, setSellerType] = useState<'owner' | 'agency' | undefined>(undefined);
  const [commercialTransactionMode, setCommercialTransactionMode] = useState<'rent' | 'sale' | undefined>(undefined);
  const [furnishedStatus, setFurnishedStatus] = useState<FurnishedStatus | undefined>(undefined);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [rentalPeriod, setRentalPeriod] = useState<RentalPeriod | undefined>(undefined);
  const [guests, setGuests] = useState('');
  const [rooms, setRooms] = useState('');
  const [checkInDate, setCheckInDate] = useState('');
  const [checkOutDate, setCheckOutDate] = useState('');
  const [sort, setSort] = useState<PropertySortOption>('newest');
  const [page, setPage] = useState(1);

  // Phase 6: Near Me & Radius Discovery
  const [nearMeCenter, setNearMeCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(10);
  const [showNearMeRationale, setShowNearMeRationale] = useState(false);
  const [nearMeLoading, setNearMeLoading] = useState(false);
  const [nearMeNotice, setNearMeNotice] = useState<string | null>(null);

  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<PropertyListing[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    if (params.homeCard) {
      setHomeCard(params.homeCard);
      const card = HOME_MARKETPLACE_CARDS.find((c) => c.id === params.homeCard);
      if (card?.categorySlug) setCategorySlug(card.categorySlug);
    }
    if (params.categorySlug) setCategorySlug(params.categorySlug);
    if (params.citySlug) setCitySlug(params.citySlug);
    if (params.regionCode) setRegionCode(params.regionCode);
    if (params.neighbourhood) setNeighbourhood(params.neighbourhood);
    if (params.keyword) {
      setKeyword(params.keyword);
      setDebouncedKeyword(params.keyword);
    }
    setPage(1);
  }, [
    params.categorySlug,
    params.citySlug,
    params.homeCard,
    params.keyword,
    params.neighbourhood,
    params.regionCode,
  ]);

  // Debounce keyword input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(keyword);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [keyword]);

  const activeCategoryForCapabilities: MarketplaceCategorySlug =
    categorySlug ?? 'residential-rent';
  const capabilities = CATEGORY_FILTER_CAPABILITIES[activeCategoryForCapabilities];
  const subcategories = useMemo(
    () => (categorySlug ? PROPERTY_SUBCATEGORIES_BY_CATEGORY[categorySlug] : []),
    [categorySlug],
  );

  const runSearch = useCallback(async () => {
    setLoading(true);
    const filters: PropertySearchFilters = {
      keyword: debouncedKeyword || undefined,
      homeCard: !categorySlug ? homeCard : undefined,
      categorySlug,
      propertyType,
      regionCode,
      citySlug,
      neighbourhood: neighbourhood || undefined,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      minBedrooms,
      minBathrooms,
      minLandSizeSqm: minLandSizeSqm ? Number(minLandSizeSqm) : undefined,
      maxLandSizeSqm: maxLandSizeSqm ? Number(maxLandSizeSqm) : undefined,
      minBuildingSizeSqm: minBuildingSizeSqm ? Number(minBuildingSizeSqm) : undefined,
      propertyCondition,
      readyForOccupation: readyForOccupation || undefined,
      titleDeedOnly: titleDeedOnly || undefined,
      sellerType,
      commercialTransactionMode,
      furnishedStatus,
      amenities: selectedAmenities.length > 0 ? selectedAmenities : undefined,
      rentalPeriod,
      guests: guests ? Number(guests) : undefined,
      rooms: rooms ? Number(rooms) : undefined,
      checkInDate: checkInDate || undefined,
      checkOutDate: checkOutDate || undefined,
      featuredOnly: params.featuredOnly === 'true',
      centerLat: nearMeCenter?.lat,
      centerLng: nearMeCenter?.lng,
      radiusKm: nearMeCenter ? radiusKm : undefined,
      sort,
      page,
      pageSize: 10,
    };

    const res = await fetchMarketplaceProperties(filters);
    setResults(res.items);
    setTotal(res.total);
    setTotalPages(res.totalPages);
    setLoading(false);
  }, [
    categorySlug,
    checkInDate,
    checkOutDate,
    citySlug,
    commercialTransactionMode,
    debouncedKeyword,
    furnishedStatus,
    guests,
    homeCard,
    maxLandSizeSqm,
    maxPrice,
    minBathrooms,
    minBedrooms,
    minBuildingSizeSqm,
    minLandSizeSqm,
    minPrice,
    nearMeCenter,
    neighbourhood,
    page,
    params.featuredOnly,
    propertyCondition,
    propertyType,
    radiusKm,
    readyForOccupation,
    regionCode,
    rentalPeriod,
    rooms,
    selectedAmenities,
    sellerType,
    sort,
    titleDeedOnly,
  ]);

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  const requestNearMeLocation = () => {
    setNearMeNotice(null);
    const geo = (globalThis as { navigator?: { geolocation?: { getCurrentPosition: Function } } }).navigator?.geolocation;
    if (!geo) {
      const fallbackSlug = citySlug || 'yaounde';
      const fallback = CAMEROON_CITY_CENTROIDS[fallbackSlug] ?? CAMEROON_CITY_CENTROIDS.yaounde;
      setNearMeCenter({ lat: fallback.lat, lng: fallback.lng });
      setSort('nearest');
      setShowNearMeRationale(false);
      setNearMeNotice(t.geo.locationPermissionDenied);
      setPage(1);
      return;
    }

    setNearMeLoading(true);
    geo.getCurrentPosition(
      (pos: { coords: { latitude: number; longitude: number } }) => {
        setNearMeLoading(false);
        setShowNearMeRationale(false);
        setNearMeCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setSort('nearest');
        setPage(1);
      },
      () => {
        setNearMeLoading(false);
        setShowNearMeRationale(false);
        const fallbackSlug = citySlug || 'yaounde';
        const fallback = CAMEROON_CITY_CENTROIDS[fallbackSlug] ?? CAMEROON_CITY_CENTROIDS.yaounde;
        setNearMeCenter({ lat: fallback.lat, lng: fallback.lng });
        setSort('nearest');
        setNearMeNotice(t.geo.locationPermissionDenied);
        setPage(1);
      },
      { enableHighAccuracy: false, timeout: 7000 },
    );
  };

  const handleResetFilters = () => {
    setKeyword('');
    setDebouncedKeyword('');
    setHomeCard(undefined);
    setCategorySlug(undefined);
    setPropertyType(undefined);
    setRegionCode(undefined);
    setCitySlug(undefined);
    setNeighbourhood('');
    setMinPrice('');
    setMaxPrice('');
    setMinBedrooms(undefined);
    setMinBathrooms(undefined);
    setMinLandSizeSqm('');
    setMaxLandSizeSqm('');
    setMinBuildingSizeSqm('');
    setPropertyCondition(undefined);
    setReadyForOccupation(false);
    setTitleDeedOnly(false);
    setSellerType(undefined);
    setCommercialTransactionMode(undefined);
    setFurnishedStatus(undefined);
    setSelectedAmenities([]);
    setRentalPeriod(undefined);
    setGuests('');
    setRooms('');
    setCheckInDate('');
    setCheckOutDate('');
    setNearMeCenter(null);
    setNearMeNotice(null);
    setSort('newest');
    setPage(1);
  };

  const toggleAmenity = (slug: string) => {
    setSelectedAmenities((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
    setPage(1);
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.topRow}>
          <Text style={styles.title}>{t.nav.explore}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={() => {
                if (user) {
                  router.push('/submit-listing');
                } else {
                  setPostAuthRedirect('/submit-listing');
                  router.push({ pathname: '/(auth)/login', params: { redirect: '/submit-listing' } });
                }
              }}
              accessibilityRole="button"
              style={styles.filterBtn}
            >
              <Plus size={15} color={colors.primary} />
              <Text style={styles.filterBtnText}>{t.owner.listYourProperty}</Text>
            </Pressable>
            <Pressable
              onPress={() => setFilterModalOpen(true)}
              accessibilityRole="button"
              style={styles.filterBtn}
            >
              <SlidersHorizontal size={16} color={colors.primary} />
              <Text style={styles.filterBtnText}>{t.marketplace.filtersTitle}</Text>
            </Pressable>
          </View>
        </View>

        {/* Search Field */}
        <View style={styles.searchBox}>
          <Search size={17} color={colors.textSecondary} />
          <TextInput
            value={keyword}
            onChangeText={setKeyword}
            onSubmitEditing={() => {
              if (keyword.trim()) addRecentSearch(keyword.trim());
            }}
            placeholder={t.marketplace.searchPlaceholder}
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
          {keyword.length > 0 ? (
            <Pressable
              onPress={() => setKeyword('')}
              accessibilityLabel={t.marketplace.clearSearch}
            >
              <X size={16} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        {/* Category Selector Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
          <View style={styles.chipRow}>
            <Pressable
              onPress={() => {
                setCategorySlug(undefined);
                setHomeCard(undefined);
                setPropertyType(undefined);
                setPage(1);
              }}
              style={[styles.chip, !categorySlug && styles.chipActive]}
            >
              <Text style={[styles.chipText, !categorySlug && styles.chipTextActive]}>
                {language === 'fr' ? 'Tous' : 'All'}
              </Text>
            </Pressable>
            {CATEGORY_OPTIONS.map((cat) => {
              const active = categorySlug === cat.slug;
              return (
                <Pressable
                  key={cat.slug}
                  onPress={() => {
                    setCategorySlug(cat.slug);
                    setHomeCard(undefined);
                    setPropertyType(undefined);
                    setPage(1);
                  }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {language === 'fr' ? cat.fr : cat.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        {/* Subcategory Strip */}
        {subcategories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => {
                  setPropertyType(undefined);
                  setPage(1);
                }}
                style={[styles.subChip, !propertyType && styles.subChipActive]}
              >
                <Text style={[styles.subChipText, !propertyType && styles.subChipTextActive]}>
                  {language === 'fr' ? 'Tous types' : 'All types'}
                </Text>
              </Pressable>
              {subcategories.map((sub) => {
                const active = propertyType === sub.slug;
                return (
                  <Pressable
                    key={sub.slug}
                    onPress={() => {
                      setPropertyType(sub.slug);
                      setPage(1);
                    }}
                    style={[styles.subChip, active && styles.subChipActive]}
                  >
                    <Text style={[styles.subChipText, active && styles.subChipTextActive]}>
                      {language === 'fr' ? sub.nameFr : sub.nameEn}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        ) : null}

        {/* Short-stay disclaimer & direct booking discovery CTA when guesthouse/short-stay active */}
        {capabilities.showShortStayDates && categorySlug === 'guesthouse-short-stay' ? (
          <RentcamCard style={styles.disclaimerCard}>
            <Text style={styles.disclaimerText}>{t.marketplace.shortStayAvailabilityNotice}</Text>
            <View style={{ marginTop: 8 }}>
              <RentcamButton
                label={t.hospitality.checkAvailabilityCta}
                onPress={() => router.push('/guesthouses')}
              />
            </View>
          </RentcamCard>
        ) : null}

        {/* Near Me & Radius Bar */}
        <View style={styles.nearMeBar}>
          <Pressable
            onPress={() => {
              if (nearMeCenter) {
                setNearMeCenter(null);
                setNearMeNotice(null);
                if (sort === 'nearest') setSort('newest');
                setPage(1);
              } else {
                setShowNearMeRationale((v) => !v);
              }
            }}
            accessibilityRole="button"
            style={[styles.nearMeBtn, nearMeCenter && styles.nearMeBtnActive]}
          >
            <LocateFixed size={15} color={nearMeCenter ? '#FFFFFF' : colors.primary} />
            <Text style={[styles.nearMeBtnText, nearMeCenter && { color: '#FFFFFF' }]}>
              {nearMeCenter ? t.geo.clearNearMe : t.geo.nearMe}
            </Text>
          </Pressable>

          {nearMeCenter ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortRow}>
              {RADIUS_PRESETS_KM.map((r) => (
                <Pressable
                  key={r}
                  onPress={() => {
                    setRadiusKm(r);
                    setPage(1);
                  }}
                  style={[styles.sortChip, radiusKm === r && styles.sortChipActive]}
                >
                  <Text style={[styles.sortText, radiusKm === r && styles.sortTextActive]}>
                    {r} km
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </View>

        {showNearMeRationale && !nearMeCenter ? (
          <RentcamCard style={styles.disclaimerCard}>
            <Text style={[styles.disclaimerText, { fontWeight: '700' }]}>
              {t.geo.nearMePermissionTitle}
            </Text>
            <Text style={styles.disclaimerText}>{t.geo.nearMeRationale}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <RentcamButton
                label={nearMeLoading ? t.geo.detectingLocation : t.geo.allowLocationCta}
                onPress={requestNearMeLocation}
              />
              <RentcamButton
                label={t.common.cancel}
                variant="secondary"
                onPress={() => setShowNearMeRationale(false)}
              />
            </View>
          </RentcamCard>
        ) : null}

        {nearMeNotice ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>{nearMeNotice}</Text>
          </RentcamCard>
        ) : null}

        {/* Sort & Result Count Bar */}
        <View style={styles.sortBar}>
          <Text style={styles.resultCount}>
            {total} {language === 'fr' ? 'resultat(s)' : 'listing(s)'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortRow}>
            {(
              [
                ...(nearMeCenter ? [{ id: 'nearest' as const, label: t.geo.sortNearest }] : []),
                { id: 'newest', label: t.marketplace.sortNewest },
                { id: 'price_asc', label: t.marketplace.sortLowest },
                { id: 'price_desc', label: t.marketplace.sortHighest },
                { id: 'most_viewed', label: language === 'fr' ? 'Plus vus' : 'Most viewed' },
                { id: 'featured', label: language === 'fr' ? 'En vedette' : 'Featured' },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.id}
                onPress={() => {
                  setSort(item.id);
                  setPage(1);
                }}
                style={[styles.sortChip, sort === item.id && styles.sortChipActive]}
              >
                <Text style={[styles.sortText, sort === item.id && styles.sortTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {authNotice ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>{authNotice}</Text>
            <RentcamButton
              label={t.auth.signInCta}
              variant="secondary"
              onPress={() => {
                setAuthNotice(null);
                router.push('/(auth)/login');
              }}
            />
          </RentcamCard>
        ) : null}

        {/* Listings Result Grid / Stack */}
        {loading ? (
          <View style={styles.listStack}>
            <PropertyCardSkeleton />
            <PropertyCardSkeleton />
          </View>
        ) : results.length === 0 ? (
          <RentcamCard style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{t.marketplace.noListingsTitle}</Text>
            <Text style={styles.emptyBody}>{t.marketplace.noListingsBody}</Text>
            <View style={styles.emptyActions}>
              <RentcamButton label={t.marketplace.resetFilters} variant="secondary" onPress={handleResetFilters} />
              <RentcamButton
                label={t.owner.listYourProperty}
                onPress={() => {
                  if (user) {
                    router.push('/submit-listing');
                  } else {
                    setPostAuthRedirect('/submit-listing');
                    router.push({ pathname: '/(auth)/login', params: { redirect: '/submit-listing' } });
                  }
                }}
              />
            </View>
          </RentcamCard>
        ) : (
          <View style={styles.listStack}>
            {results.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={async () => {
                  const res = await toggleSave(prop.id);
                  if (res.requiresAuth) setAuthNotice(t.marketplace.savedAuthBody);
                }}
              />
            ))}
          </View>
        )}

        {/* Pagination */}
        {totalPages > 1 ? (
          <View style={styles.paginationRow}>
            <Pressable
              disabled={page <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
            >
              <ChevronLeft size={16} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.pageLabel}>
              {page} / {totalPages}
            </Text>
            <Pressable
              disabled={page >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.pageBtn, page >= totalPages && styles.pageBtnDisabled]}
            >
              <ChevronRight size={16} color={colors.textPrimary} />
            </Pressable>
          </View>
        ) : null}
      </AnimatedEntrance>

      {/* Filter Modal */}
      <RentcamModal
        visible={filterModalOpen}
        title={t.marketplace.filtersTitle}
        onClose={() => setFilterModalOpen(false)}
      >
        <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
          <Text style={styles.filterGroupLabel}>{t.profileSetup.regionLabel}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => {
                  setRegionCode(undefined);
                  setCitySlug(undefined);
                }}
                style={[styles.chip, !regionCode && styles.chipActive]}
              >
                <Text style={[styles.chipText, !regionCode && styles.chipTextActive]}>All CM</Text>
              </Pressable>
              {CAMEROON_REGIONS.map((reg) => (
                <Pressable
                  key={reg.code}
                  onPress={() => {
                    setRegionCode(reg.code);
                    setCitySlug(undefined);
                  }}
                  style={[styles.chip, regionCode === reg.code && styles.chipActive]}
                >
                  <Text style={[styles.chipText, regionCode === reg.code && styles.chipTextActive]}>
                    {language === 'fr' ? reg.nameFr : reg.nameEn}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <Text style={styles.filterGroupLabel}>{t.profileSetup.cityLabel}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
            <View style={styles.chipRow}>
              {(regionCode ? CAMEROON_CITIES.filter((c) => c.regionCode === regionCode) : CAMEROON_CITIES).map(
                (city) => (
                  <Pressable
                    key={city.id}
                    onPress={() => setCitySlug(citySlug === city.slug ? undefined : city.slug)}
                    style={[styles.chip, citySlug === city.slug && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, citySlug === city.slug && styles.chipTextActive]}>
                      {language === 'fr' ? city.nameFr : city.nameEn}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
          </ScrollView>

          <Text style={styles.filterGroupLabel}>Neighbourhood</Text>
          <TextInput
            value={neighbourhood}
            onChangeText={setNeighbourhood}
            placeholder="e.g. Bastos, Bonapriso, Molyko"
            placeholderTextColor={colors.textMuted}
            style={styles.modalInput}
          />

          <Text style={styles.filterGroupLabel}>Price Range (XAF)</Text>
          <View style={styles.priceRow}>
            <TextInput
              value={minPrice}
              onChangeText={setMinPrice}
              keyboardType="numeric"
              placeholder="Min XAF"
              placeholderTextColor={colors.textMuted}
              style={[styles.modalInput, styles.halfInput]}
            />
            <TextInput
              value={maxPrice}
              onChangeText={setMaxPrice}
              keyboardType="numeric"
              placeholder="Max XAF"
              placeholderTextColor={colors.textMuted}
              style={[styles.modalInput, styles.halfInput]}
            />
          </View>

          {capabilities.showBedrooms ? (
            <>
              <Text style={styles.filterGroupLabel}>Minimum {t.marketplace.bedrooms}</Text>
              <View style={styles.chipRow}>
                {[undefined, 1, 2, 3, 4].map((num) => (
                  <Pressable
                    key={String(num)}
                    onPress={() => setMinBedrooms(num)}
                    style={[styles.chip, minBedrooms === num && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, minBedrooms === num && styles.chipTextActive]}>
                      {num === undefined ? 'Any' : `${num}+`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          {capabilities.showBathrooms ? (
            <>
              <Text style={styles.filterGroupLabel}>Minimum {t.marketplace.bathrooms}</Text>
              <View style={styles.chipRow}>
                {[undefined, 1, 2, 3].map((num) => (
                  <Pressable
                    key={String(num)}
                    onPress={() => setMinBathrooms(num)}
                    style={[styles.chip, minBathrooms === num && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, minBathrooms === num && styles.chipTextActive]}>
                      {num === undefined ? 'Any' : `${num}+`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          {capabilities.showFurnished ? (
            <>
              <Text style={styles.filterGroupLabel}>{t.marketplace.furnished}</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { id: undefined, label: 'Any' },
                    { id: 'furnished', label: 'Furnished' },
                    { id: 'semi_furnished', label: 'Semi' },
                    { id: 'unfurnished', label: 'Unfurnished' },
                  ] as const
                ).map((f) => (
                  <Pressable
                    key={String(f.id)}
                    onPress={() => setFurnishedStatus(f.id)}
                    style={[styles.chip, furnishedStatus === f.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, furnishedStatus === f.id && styles.chipTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          {capabilities.showLandSize ? (
            <>
              <Text style={styles.filterGroupLabel}>{t.marketplace.landSize} (m²)</Text>
              <View style={styles.priceRow}>
                <TextInput
                  value={minLandSizeSqm}
                  onChangeText={setMinLandSizeSqm}
                  keyboardType="numeric"
                  placeholder="Min m²"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
                <TextInput
                  value={maxLandSizeSqm}
                  onChangeText={setMaxLandSizeSqm}
                  keyboardType="numeric"
                  placeholder="Max m²"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
              </View>
            </>
          ) : null}

          {capabilities.showBuildingSize ? (
            <>
              <Text style={styles.filterGroupLabel}>
                {language === 'fr' ? 'Surface batie / plancher min (m²)' : 'Min Building / Floor Area (m²)'}
              </Text>
              <TextInput
                value={minBuildingSizeSqm}
                onChangeText={setMinBuildingSizeSqm}
                keyboardType="numeric"
                placeholder="e.g. 120"
                placeholderTextColor={colors.textMuted}
                style={styles.modalInput}
              />
            </>
          ) : null}

          {capabilities.showCommercialFilters || homeCard === 'commercial' ? (
            <>
              <Text style={styles.filterGroupLabel}>
                {language === 'fr' ? 'Mode commercial' : 'Commercial Mode'}
              </Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { id: undefined, label: language === 'fr' ? 'Tous' : 'All' },
                    { id: 'rent', label: language === 'fr' ? 'Location' : 'For Rent' },
                    { id: 'sale', label: language === 'fr' ? 'Vente' : 'For Sale' },
                  ] as const
                ).map((mode) => (
                  <Pressable
                    key={String(mode.id)}
                    onPress={() => setCommercialTransactionMode(mode.id)}
                    style={[styles.chip, commercialTransactionMode === mode.id && styles.chipActive]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        commercialTransactionMode === mode.id && styles.chipTextActive,
                      ]}
                    >
                      {mode.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          {capabilities.showLandTitleFilter ? (
            <>
              <Text style={styles.filterGroupLabel}>
                {language === 'fr' ? 'Documentation fonciere' : 'Land Title Filter'}
              </Text>
              <Pressable
                onPress={() => setTitleDeedOnly((v) => !v)}
                style={[styles.chip, titleDeedOnly && styles.chipActive, { alignSelf: 'flex-start' }]}
              >
                <Text style={[styles.chipText, titleDeedOnly && styles.chipTextActive]}>
                  {language === 'fr'
                    ? 'Titre Foncier / Certificat declare uniquement'
                    : 'Titre Foncier / Land Certificate Declared Only'}
                </Text>
              </Pressable>
            </>
          ) : null}

          <Text style={styles.filterGroupLabel}>
            {language === 'fr' ? 'Etat du bien' : 'Property Condition'}
          </Text>
          <View style={styles.chipRow}>
            <Pressable
              onPress={() => setPropertyCondition(undefined)}
              style={[styles.chip, !propertyCondition && styles.chipActive]}
            >
              <Text style={[styles.chipText, !propertyCondition && styles.chipTextActive]}>
                {language === 'fr' ? 'Tous' : 'Any'}
              </Text>
            </Pressable>
            {PROPERTY_CONDITIONS.map((cond) => (
              <Pressable
                key={cond.value}
                onPress={() => setPropertyCondition(cond.value)}
                style={[styles.chip, propertyCondition === cond.value && styles.chipActive]}
              >
                <Text style={[styles.chipText, propertyCondition === cond.value && styles.chipTextActive]}>
                  {language === 'fr' ? cond.labelFr : cond.labelEn}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.filterGroupLabel}>
            {language === 'fr' ? 'Type de vendeur & disponibilite' : 'Seller & Readiness'}
          </Text>
          <View style={styles.chipRow}>
            {(
              [
                { id: undefined, label: language === 'fr' ? 'Tous vendeurs' : 'All Sellers' },
                { id: 'owner', label: language === 'fr' ? 'Proprietaire direct' : 'Direct Owner' },
                { id: 'agency', label: language === 'fr' ? 'Agence immobiliere' : 'Agency' },
              ] as const
            ).map((s) => (
              <Pressable
                key={String(s.id)}
                onPress={() => setSellerType(s.id)}
                style={[styles.chip, sellerType === s.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, sellerType === s.id && styles.chipTextActive]}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setReadyForOccupation((v) => !v)}
              style={[styles.chip, readyForOccupation && styles.chipActive]}
            >
              <Text style={[styles.chipText, readyForOccupation && styles.chipTextActive]}>
                {language === 'fr' ? 'Pret a occuper' : 'Ready to Occupy'}
              </Text>
            </Pressable>
          </View>

          {capabilities.showShortStayDates ? (
            <>
              <Text style={styles.filterGroupLabel}>Short Stay Dates & Capacity</Text>
              <View style={styles.priceRow}>
                <TextInput
                  value={checkInDate}
                  onChangeText={setCheckInDate}
                  placeholder="Check-in YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
                <TextInput
                  value={checkOutDate}
                  onChangeText={setCheckOutDate}
                  placeholder="Check-out YYYY-MM-DD"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
              </View>
              <View style={styles.priceRow}>
                <TextInput
                  value={guests}
                  onChangeText={setGuests}
                  keyboardType="numeric"
                  placeholder="Guests"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
                <TextInput
                  value={rooms}
                  onChangeText={setRooms}
                  keyboardType="numeric"
                  placeholder="Rooms"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.modalInput, styles.halfInput]}
                />
              </View>
              <View style={styles.chipRow}>
                {(['daily', 'weekly'] as const).map((period) => (
                  <Pressable
                    key={period}
                    onPress={() => setRentalPeriod(rentalPeriod === period ? undefined : period)}
                    style={[styles.chip, rentalPeriod === period && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, rentalPeriod === period && styles.chipTextActive]}>
                      {period === 'daily' ? 'Daily rate' : 'Weekly rate'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          <Text style={styles.filterGroupLabel}>{t.marketplace.amenities}</Text>
          <View style={styles.amenitiesWrap}>
            {CAMEROON_AMENITIES.map((am) => {
              const active = selectedAmenities.includes(am.slug);
              return (
                <Pressable
                  key={am.slug}
                  onPress={() => toggleAmenity(am.slug)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {language === 'fr' ? am.nameFr : am.nameEn}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.modalFooter}>
          <RentcamButton
            label={t.marketplace.resetFilters}
            variant="secondary"
            onPress={() => {
              handleResetFilters();
              setFilterModalOpen(false);
            }}
          />
          <RentcamButton
            label="Apply Filters"
            onPress={() => {
              setPage(1);
              setFilterModalOpen(false);
            }}
          />
        </View>
      </RentcamModal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  title: {
    ...typography.display,
    color: colors.textPrimary,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    gap: 8,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  chipScroll: {
    marginBottom: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  subChipActive: {
    backgroundColor: '#195843',
  },
  subChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  subChipTextActive: {
    color: '#FFFFFF',
  },
  disclaimerCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    marginBottom: spacing.sm,
  },
  disclaimerText: {
    fontSize: 12,
    color: '#92400E',
    lineHeight: 17,
  },
  nearMeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.sm,
  },
  nearMeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  nearMeBtnActive: {
    backgroundColor: colors.primary,
  },
  nearMeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  sortBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  resultCount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sortRow: {
    flexDirection: 'row',
    gap: 6,
  },
  sortChip: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sortChipActive: {
    borderColor: colors.primary,
    backgroundColor: '#EEF5F1',
  },
  sortText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sortTextActive: {
    color: colors.primary,
  },
  noticeCard: {
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  noticeText: {
    fontSize: 13,
    color: colors.textPrimary,
  },
  listStack: {
    gap: spacing.md,
  },
  emptyCard: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.heading,
    color: colors.textPrimary,
  },
  emptyBody: {
    ...typography.body,
    color: colors.textSecondary,
  },
  emptyActions: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  pageBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageBtnDisabled: {
    opacity: 0.4,
  },
  pageLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modalScroll: {
    maxHeight: 390,
  },
  filterGroupLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: 6,
  },
  modalInput: {
    minHeight: 42,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    paddingHorizontal: 10,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 8,
  },
  priceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  halfInput: {
    flex: 1,
  },
  amenitiesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.md,
  },
  modalFooter: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
});
