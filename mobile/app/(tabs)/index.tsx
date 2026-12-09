import React, { useCallback, useEffect, useState } from 'react';
import {
  ImageBackground,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import {
  Bell,
  Building2,
  ChevronDown,
  Clock,
  Compass,
  Home,
  Hotel,
  KeyRound,
  Landmark,
  MapPin,
  Plus,
  Search,
  Trees,
  User,
  X,
} from 'lucide-react-native';
import {
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
} from '../../../shared/constants/marketplace';
import type { HomeCategoryCardId, PropertyListing } from '../../../shared/types/marketplace';
import { LocationSelectorModal } from '../../src/components/LocationSelectorModal';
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
import {
  buildLocalSearchSuggestions,
  fetchMarketplaceProperties,
  fetchRecentlyViewedProperties,
} from '../../src/services/marketplace';
import {
  CATEGORY_CARD_IMAGES,
  DESTINATION_IMAGES,
  PHASE5_SECTOR_IMAGES,
  PROMO_BANNER_IMAGE,
} from '../../src/constants/visualAssets';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

const CARD_ICONS: Record<HomeCategoryCardId, typeof Home> = {
  'rent-home': Home,
  guesthouses: Hotel,
  'short-stays': KeyRound,
  'buy-house': Landmark,
  'buy-land': Trees,
  commercial: Building2,
};

export default function HomeScreen() {
  const { user, profile, reduceMotion } = useAuth();
  const { language, t } = useI18n();
  const {
    selectedLocation,
    recentSearches,
    addRecentSearch,
    clearRecentSearches,
    savedIds,
    toggleSave,
  } = useMarketplace();

  const [searchInput, setSearchInput] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [featured, setFeatured] = useState<PropertyListing[]>([]);
  const [recentListings, setRecentListings] = useState<PropertyListing[]>([]);
  const [nearLocation, setNearLocation] = useState<PropertyListing[]>([]);
  const [recommended, setRecommended] = useState<PropertyListing[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<PropertyListing[]>([]);

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    const [featuredRes, recentRes, nearRes, recRes, viewedRes] = await Promise.all([
      fetchMarketplaceProperties({ featuredOnly: true, pageSize: 6, sort: 'newest' }),
      fetchMarketplaceProperties({ pageSize: 6, sort: 'newest' }),
      fetchMarketplaceProperties({ citySlug: selectedLocation.citySlug, pageSize: 6, sort: 'newest' }),
      fetchMarketplaceProperties({ regionCode: selectedLocation.regionCode, pageSize: 6, sort: 'newest' }),
      user?.id ? fetchRecentlyViewedProperties(user.id) : Promise.resolve([]),
    ]);

    setFeatured(featuredRes.items);
    setRecentListings(recentRes.items);
    setNearLocation(nearRes.items);
    setRecommended(recRes.items.length > 0 ? recRes.items : recentRes.items.slice(0, 4));
    setRecentlyViewed(viewedRes);
    setLoading(false);
  }, [selectedLocation.citySlug, selectedLocation.regionCode, user?.id]);

  useEffect(() => {
    loadHomeData();
  }, [loadHomeData]);

  const suggestions = buildLocalSearchSuggestions(searchInput, language);
  const selectedCityDisplay =
    language === 'fr' ? selectedLocation.cityNameFr : selectedLocation.cityNameEn;

  const handleSubmitSearch = (keywordOverride?: string, citySlugOverride?: string, neighbourhoodOverride?: string) => {
    const term = (keywordOverride ?? searchInput).trim();
    if (term) addRecentSearch(term);
    setSearchFocused(false);
    router.push({
      pathname: '/(tabs)/explore',
      params: {
        ...(term && !citySlugOverride ? { keyword: term } : {}),
        ...(citySlugOverride ? { citySlug: citySlugOverride } : {}),
        ...(neighbourhoodOverride ? { neighbourhood: neighbourhoodOverride } : {}),
      },
    });
  };

  const handleCardToggleSave = async (propertyId: string) => {
    const res = await toggleSave(propertyId);
    if (res.requiresAuth) {
      setAuthNotice(t.marketplace.savedAuthBody);
    }
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        {/* A. HEADER */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.brandWordmark}>{t.brand.name}</Text>
            <Pressable
              onPress={() => setLocationModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={t.marketplace.selectLocation}
              style={styles.locationSelector}
            >
              <MapPin size={14} color={colors.primary} />
              <Text style={styles.locationText} numberOfLines={1}>
                {selectedLocation.neighbourhood
                  ? `${selectedLocation.neighbourhood}, ${selectedCityDisplay}`
                  : selectedCityDisplay}
              </Text>
              <ChevronDown size={14} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setNotificationsVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              style={styles.iconButton}
            >
              <Bell size={18} color={colors.textPrimary} />
            </Pressable>

            <Pressable
              onPress={() => router.push(user ? '/(tabs)/profile' : '/(auth)/login')}
              accessibilityRole="button"
              accessibilityLabel={t.nav.profile}
              style={styles.profileButton}
            >
              <User size={18} color={colors.primary} />
            </Pressable>
          </View>
        </View>

        {/* B. SEARCH SECTION */}
        <View style={styles.searchSection}>
          <View style={styles.searchBox}>
            <Search size={18} color={colors.textSecondary} />
            <TextInput
              value={searchInput}
              onChangeText={setSearchInput}
              onFocus={() => setSearchFocused(true)}
              onSubmitEditing={() => handleSubmitSearch()}
              returnKeyType="search"
              placeholder={t.marketplace.searchPlaceholder}
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
            />
            {searchInput.length > 0 ? (
              <Pressable
                onPress={() => {
                  setSearchInput('');
                  setSearchFocused(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={t.marketplace.clearSearch}
                style={styles.clearBtn}
              >
                <X size={16} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {searchFocused && (suggestions.length > 0 || recentSearches.length > 0) ? (
            <RentcamCard style={styles.suggestionDropdown}>
              {suggestions.length > 0 ? (
                <View style={styles.suggestionGroup}>
                  <Text style={styles.suggestionTitle}>{t.marketplace.suggestions}</Text>
                  {suggestions.map((sug, idx) => (
                    <Pressable
                      key={`${sug.label}-${idx}`}
                      onPress={() =>
                        handleSubmitSearch(sug.label, sug.citySlug, sug.neighbourhood)
                      }
                      style={styles.suggestionRow}
                    >
                      <MapPin size={14} color={colors.primary} />
                      <Text style={styles.suggestionText}>{sug.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {recentSearches.length > 0 ? (
                <View style={styles.suggestionGroup}>
                  <View style={styles.suggestionHeader}>
                    <Text style={styles.suggestionTitle}>{t.marketplace.recentSearches}</Text>
                    <Pressable onPress={clearRecentSearches}>
                      <Text style={styles.clearRecentText}>{t.marketplace.clearSearch}</Text>
                    </Pressable>
                  </View>
                  {recentSearches.map((term) => (
                    <Pressable
                      key={term}
                      onPress={() => {
                        setSearchInput(term);
                        handleSubmitSearch(term);
                      }}
                      style={styles.suggestionRow}
                    >
                      <Clock size={14} color={colors.textMuted} />
                      <Text style={styles.suggestionText}>{term}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </RentcamCard>
          ) : null}
        </View>

        {authNotice ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>{authNotice}</Text>
            <View style={styles.noticeActions}>
              <RentcamButton
                label={t.auth.signInCta}
                variant="secondary"
                onPress={() => {
                  setAuthNotice(null);
                  router.push('/(auth)/login');
                }}
              />
              <RentcamButton label="Dismiss" variant="ghost" onPress={() => setAuthNotice(null)} />
            </View>
          </RentcamCard>
        ) : null}

        {/* C. MARKETPLACE CATEGORY SELECTOR (6 Categories) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.home.categoriesTitle}</Text>
          <Pressable
            onPress={() => router.push('/(tabs)/explore')}
            accessibilityRole="button"
            style={styles.seeAllBtn}
          >
            <Text style={styles.seeAllText}>{t.marketplace.exploreAllCta}</Text>
          </Pressable>
        </View>

        <View style={styles.categoryGrid}>
          {HOME_MARKETPLACE_CARDS.map((card) => {
            const Icon = CARD_ICONS[card.id];
            const cardImage = CATEGORY_CARD_IMAGES[card.id];
            return (
              <Pressable
                key={card.id}
                onPress={() => {
                  if (card.id === 'guesthouses' || card.id === 'short-stays') {
                    router.push('/guesthouses');
                    return;
                  }
                  router.push({
                    pathname: '/(tabs)/explore',
                    params: { homeCard: card.id },
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={language === 'fr' ? card.titleFr : card.titleEn}
                style={({ pressed }) => [
                  styles.categoryCard,
                  pressed && (reduceMotion ? styles.cardPressedNoMotion : styles.cardPressed),
                ]}
              >
                <ImageBackground
                  source={cardImage}
                  style={styles.categoryImageBg}
                  imageStyle={styles.categoryImageInner}
                  resizeMode="cover"
                >
                  <View style={styles.categoryScrimTop} />
                  <View style={styles.categoryScrimBottom} />
                  <View style={styles.categoryIconBox}>
                    <Icon size={17} color="#E5D3A8" />
                  </View>
                  <View style={styles.categoryCopyWrap}>
                    <Text style={styles.categoryTitle} numberOfLines={1}>
                      {language === 'fr' ? card.titleFr : card.titleEn}
                    </Text>
                    <Text style={styles.categorySubtitle} numberOfLines={2}>
                      {language === 'fr' ? card.subtitleFr : card.subtitleEn}
                    </Text>
                  </View>
                </ImageBackground>
              </Pressable>
            );
          })}
        </View>

        {/* Photographic Advertiser / Submit Listing Entry Banner */}
        <ImageBackground
          source={PROMO_BANNER_IMAGE}
          style={styles.submitBanner}
          imageStyle={styles.submitBannerImg}
          resizeMode="cover"
        >
          <View style={styles.submitBannerScrim} />
          <View style={styles.submitBannerContent}>
            <View style={styles.submitBannerCopy}>
              <Text style={styles.submitBannerEyebrow}>RENTCAM · CAMEROON</Text>
              <Text style={styles.submitBannerTitle}>
                {language === 'fr'
                  ? 'Vous louez ou vendez un bien ?'
                  : 'Listing a property in Cameroon?'}
              </Text>
              <Text style={styles.submitBannerSubtitle}>
                {language === 'fr'
                  ? 'Proprietaires, agents et agences soumettent pour validation admin.'
                  : 'Owners, agents, and agencies submit listings for administrator approval.'}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                if (user) {
                  router.push('/submit-listing');
                } else {
                  router.push({ pathname: '/(auth)/login', params: { redirect: '/submit-listing' } });
                }
              }}
              accessibilityRole="button"
              style={styles.submitBannerBtn}
            >
              <Plus size={16} color="#141A17" />
              <Text style={styles.submitBannerBtnText}>{t.owner.listYourProperty}</Text>
            </Pressable>
          </View>
        </ImageBackground>

        {user ? (
          <View style={styles.quickActionRow}>
            <Pressable
              onPress={() => router.push('/buyer-dashboard')}
              accessibilityRole="button"
              style={styles.quickActionBtn}
            >
              <Text style={styles.quickActionText}>{t.transactions.buyerDashboardTab}</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/owner-dashboard')}
              accessibilityRole="button"
              style={styles.quickActionBtn}
            >
              <Text style={styles.quickActionText}>{t.owner.dashboardTitle}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Sales, Land & Commercial Spotlight */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            {language === 'fr' ? 'Ventes, Terrains & Locaux Pro' : 'Sales, Land & Commercial'}
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
          {[
            {
              key: 'res-buy',
              image: PHASE5_SECTOR_IMAGES.buyApartment,
              title: language === 'fr' ? 'Maisons & Apparts a Vendre' : 'Residential Sales',
              subtitle: language === 'fr' ? 'Villas, duplex et appartements' : 'Villas, apartments & duplexes',
              categorySlug: 'residential-buy',
            },
            {
              key: 'comm-rent',
              image: PHASE5_SECTOR_IMAGES.commercialShopOffice,
              title: language === 'fr' ? 'Bureaux & Boutiques' : 'Offices & Retail Spaces',
              subtitle: language === 'fr' ? 'Baux commerciaux flexibles' : 'Commercial spaces for rent',
              categorySlug: 'commercial-rent',
            },
            {
              key: 'comm-buy',
              image: PHASE5_SECTOR_IMAGES.commercialWarehouse,
              title: language === 'fr' ? 'Entrepots & Immeubles' : 'Warehouses & Buildings',
              subtitle: language === 'fr' ? 'Actifs commerciaux & industriels' : 'Commercial & industrial assets',
              categorySlug: 'commercial-buy',
            },
          ].map((item) => (
            <Pressable
              key={item.key}
              onPress={() =>
                router.push({
                  pathname: '/(tabs)/explore',
                  params: { categorySlug: item.categorySlug },
                })
              }
              style={styles.popularLocationCard}
            >
              <ImageBackground
                source={item.image}
                style={styles.popularLocationBg}
                imageStyle={styles.popularLocationImg}
                resizeMode="cover"
              >
                <View style={styles.popularLocationScrim} />
                <View />
                <View>
                  <Text style={styles.popularCityName} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.popularNeighbourhoods} numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                </View>
              </ImageBackground>
            </Pressable>
          ))}
        </ScrollView>

        {/* D. FEATURED PROPERTIES */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.marketplace.featuredTitle}</Text>
          <Pressable
            onPress={() =>
              router.push({ pathname: '/(tabs)/explore', params: { featuredOnly: 'true' } })
            }
          >
            <Text style={styles.seeAllText}>{t.marketplace.exploreAllCta}</Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.skeletonStack}>
            <PropertyCardSkeleton />
          </View>
        ) : featured.length === 0 ? (
          <RentcamCard style={styles.emptySectionCard}>
            <Text style={styles.emptyHeading}>{t.marketplace.noListingsTitle}</Text>
            <Text style={styles.emptyBody}>{t.marketplace.noListingsBody}</Text>
          </RentcamCard>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {featured.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                compact
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={() => handleCardToggleSave(prop.id)}
              />
            ))}
          </ScrollView>
        )}

        {/* E. RECENTLY ADDED */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.marketplace.recentlyAddedTitle}</Text>
          <Pressable onPress={() => router.push('/(tabs)/explore')}>
            <Text style={styles.seeAllText}>{t.marketplace.exploreAllCta}</Text>
          </Pressable>
        </View>

        {loading ? (
          <PropertyCardSkeleton />
        ) : recentListings.length === 0 ? (
          <RentcamCard style={styles.emptySectionCard}>
            <Text style={styles.emptyBody}>{t.marketplace.noListingsBody}</Text>
          </RentcamCard>
        ) : (
          <View style={styles.verticalList}>
            {recentListings.slice(0, 4).map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={() => handleCardToggleSave(prop.id)}
              />
            ))}
          </View>
        )}

        {/* POPULAR LOCATIONS */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.marketplace.popularLocationsTitle}</Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
          {POPULAR_CAMEROON_LOCATIONS.map((loc) => {
            const destImage = DESTINATION_IMAGES[loc.citySlug];
            return (
              <Pressable
                key={loc.citySlug}
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/explore',
                    params: { citySlug: loc.citySlug, regionCode: loc.regionCode },
                  })
                }
                style={({ pressed }) => [
                  styles.popularLocationCard,
                  pressed && (reduceMotion ? styles.cardPressedNoMotion : styles.cardPressed),
                ]}
              >
                <ImageBackground
                  source={destImage}
                  style={styles.popularLocationBg}
                  imageStyle={styles.popularLocationImg}
                  resizeMode="cover"
                >
                  <View style={styles.popularLocationScrim} />
                  <View style={styles.popularLocationHeader}>
                    <Compass size={16} color="#E5D3A8" />
                  </View>
                  <View>
                    <Text style={styles.popularCityName}>
                      {language === 'fr' ? loc.cityNameFr : loc.cityNameEn}
                    </Text>
                    <Text style={styles.popularNeighbourhoods} numberOfLines={1}>
                      {loc.neighbourhoods.slice(0, 3).join(' · ')}
                    </Text>
                  </View>
                </ImageBackground>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* PROPERTIES NEAR SELECTED LOCATION */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            {t.marketplace.nearLocationTitle} ({selectedCityDisplay})
          </Text>
        </View>

        {nearLocation.length === 0 ? (
          <RentcamCard style={styles.emptySectionCard}>
            <Text style={styles.emptyBody}>
              {language === 'fr'
                ? `Aucune annonce approuvee pour ${selectedCityDisplay} actuellement.`
                : `No approved listings in ${selectedCityDisplay} yet.`}
            </Text>
          </RentcamCard>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {nearLocation.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                compact
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={() => handleCardToggleSave(prop.id)}
              />
            ))}
          </ScrollView>
        )}

        {/* RECOMMENDED */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.marketplace.recommendedTitle}</Text>
        </View>
        {recommended.length === 0 ? (
          <RentcamCard style={styles.emptySectionCard}>
            <Text style={styles.emptyBody}>{t.marketplace.noListingsBody}</Text>
          </RentcamCard>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {recommended.map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                language={language}
                saved={savedIds.includes(prop.id)}
                compact
                onPress={() => router.push(`/property/${prop.id}`)}
                onToggleSave={() => handleCardToggleSave(prop.id)}
              />
            ))}
          </ScrollView>
        )}

        {/* RECENTLY VIEWED (Authenticated real records only) */}
        {user && recentlyViewed.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t.marketplace.recentlyViewedTitle}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
              {recentlyViewed.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  language={language}
                  saved={savedIds.includes(prop.id)}
                  compact
                  onPress={() => router.push(`/property/${prop.id}`)}
                  onToggleSave={() => handleCardToggleSave(prop.id)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}
      </AnimatedEntrance>

      <LocationSelectorModal
        visible={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
      />

      <RentcamModal
        visible={notificationsVisible}
        title="Notifications"
        onClose={() => setNotificationsVisible(false)}
      >
        <Text style={styles.emptyBody}>
          {user
            ? `Signed in as ${profile?.fullName || user.email}. Enquiries and listing approval updates appear here as notifications go live.`
            : 'Sign in to receive listing approval updates and enquiry notifications.'}
        </Text>
      </RentcamModal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  headerLeft: {
    flex: 1,
    gap: 4,
  },
  brandWordmark: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary,
    letterSpacing: 1.2,
  },
  locationSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  locationText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    maxWidth: 200,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EEF5F1',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSection: {
    marginBottom: spacing.md,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    paddingVertical: 10,
  },
  clearBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionDropdown: {
    marginTop: 6,
    gap: spacing.sm,
  },
  suggestionGroup: {
    gap: 6,
  },
  suggestionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  suggestionTitle: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  clearRecentText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  suggestionText: {
    fontSize: 14,
    color: colors.textPrimary,
  },
  noticeCard: {
    marginBottom: spacing.md,
    gap: spacing.sm,
    backgroundColor: '#F0F6F3',
  },
  noticeText: {
    fontSize: 13,
    color: colors.textPrimary,
  },
  noticeActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.heading,
    color: colors.textPrimary,
  },
  seeAllBtn: {
    minHeight: 32,
    justifyContent: 'center',
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  categoryCard: {
    width: '48.5%',
    height: 152,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.primary,
  },
  cardPressed: {
    opacity: 0.94,
    transform: [{ scale: 0.98 }],
  },
  cardPressedNoMotion: {
    opacity: 0.94,
  },
  categoryImageBg: {
    flex: 1,
    justifyContent: 'space-between',
    padding: spacing.sm,
  },
  categoryImageInner: {
    borderRadius: radius.lg,
  },
  categoryScrimTop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 17, 14, 0.25)',
  },
  categoryScrimBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '62%',
    backgroundColor: 'rgba(11, 17, 14, 0.72)',
  },
  categoryIconBox: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(11, 17, 14, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryCopyWrap: {
    zIndex: 1,
  },
  categoryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  categorySubtitle: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.88)',
    marginTop: 2,
  },
  submitBanner: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.primary,
    marginBottom: spacing.sm,
  },
  submitBannerImg: {
    borderRadius: radius.lg,
  },
  submitBannerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 44, 33, 0.84)',
  },
  submitBannerContent: {
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  submitBannerCopy: {
    flex: 1,
  },
  submitBannerEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: '#E5D3A8',
    marginBottom: 2,
  },
  submitBannerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  submitBannerSubtitle: {
    fontSize: 12,
    color: '#DCE7E2',
    marginTop: 2,
  },
  submitBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
  },
  submitBannerBtnText: {
    color: '#141A17',
    fontSize: 12,
    fontWeight: '700',
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.xs,
  },
  quickActionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  quickActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  horizontalList: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  verticalList: {
    gap: spacing.md,
  },
  skeletonStack: {
    marginBottom: spacing.md,
  },
  emptySectionCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  emptyHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  emptyBody: {
    ...typography.body,
    fontSize: 14,
    color: colors.textSecondary,
  },
  popularLocationCard: {
    width: 192,
    height: 124,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.primary,
  },
  popularLocationBg: {
    flex: 1,
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  popularLocationImg: {
    borderRadius: radius.lg,
  },
  popularLocationScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 17, 14, 0.56)',
  },
  popularLocationHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  popularCityName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  popularNeighbourhoods: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.88)',
    marginTop: 2,
  },
});
