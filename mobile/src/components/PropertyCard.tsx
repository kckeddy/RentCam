import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Bath,
  BedDouble,
  Bookmark,
  CheckCircle2,
  ImageOff,
  MapPin,
  Maximize2,
} from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../../shared/constants/cameroon';
import { formatApproxDistanceLabel } from '../../../shared/geo/geospatial';
import { convertSqmToHectares } from '../../../shared/validation/transactions';
import type { SupportedLanguage } from '../../../shared/types/domain';
import type { PropertyListing } from '../../../shared/types/marketplace';
import { CATEGORY_FALLBACK_LABELS } from '../constants/visualAssets';
import { useAuth } from '../contexts/AuthContext';
import { TrustBadges } from './TrustBadges';
import { colors, radius, spacing, typography } from '../theme/tokens';

function formatCategoryBadge(slug: PropertyListing['categorySlug'], lang: SupportedLanguage): string {
  const map: Record<PropertyListing['categorySlug'], { en: string; fr: string }> = {
    'residential-rent': { en: 'For Rent', fr: 'Location' },
    'guesthouse-short-stay': { en: 'Short Stay', fr: 'Court sejour' },
    'residential-buy': { en: 'For Sale', fr: 'A vendre' },
    'land-buy': { en: 'Land', fr: 'Terrain' },
    'commercial-rent': { en: 'Commercial Rent', fr: 'Pro Location' },
    'commercial-buy': { en: 'Commercial Sale', fr: 'Pro Vente' },
  };
  return map[slug]?.[lang] ?? slug;
}

function formatRentalSuffix(period: PropertyListing['rentalPeriod'], lang: SupportedLanguage): string {
  if (!period) return '';
  const suffixes: Record<NonNullable<PropertyListing['rentalPeriod']>, { en: string; fr: string }> = {
    daily: { en: '/ night', fr: '/ nuit' },
    weekly: { en: '/ week', fr: '/ sem.' },
    monthly: { en: '/ month', fr: '/ mois' },
    yearly: { en: '/ year', fr: '/ an' },
  };
  return suffixes[period][lang];
}

export function PropertyCard({
  property,
  language,
  saved,
  onPress,
  onToggleSave,
  compact = false,
}: {
  property: PropertyListing;
  language: SupportedLanguage;
  saved: boolean;
  onPress: () => void;
  onToggleSave: () => void;
  compact?: boolean;
}) {
  const { reduceMotion } = useAuth();
  const coverImage =
    property.images.find((i) => i.isCover)?.publicUrl ?? property.images[0]?.publicUrl ?? null;
  const isVerified =
    property.advertiser?.verificationStatus === 'verified' ||
    property.advertiser?.agencyVerificationStatus === 'verified';

  const [imgLoading, setImgLoading] = useState(Boolean(coverImage));
  const [imgFailed, setImgFailed] = useState(false);
  const fadeAnim = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    setImgLoading(Boolean(coverImage));
    setImgFailed(false);
    fadeAnim.setValue(reduceMotion ? 1 : 0);
  }, [coverImage, fadeAnim, reduceMotion]);

  const handleImageLoad = () => {
    setImgLoading(false);
    if (reduceMotion) {
      fadeAnim.setValue(1);
      return;
    }
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    }).start();
  };

  const priceLabel = formatMinorUnitsMoney(property.priceMinorUnits, property.currency, language);
  const periodLabel = formatRentalSuffix(property.rentalPeriod, language);
  const categoryLabel =
    CATEGORY_FALLBACK_LABELS[property.categorySlug]?.[language] ?? property.categorySlug;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={property.title}
      style={({ pressed }) => [
        styles.card,
        compact && styles.cardCompact,
        pressed && (reduceMotion ? styles.cardPressedNoMotion : styles.cardPressed),
      ]}
    >
      <View style={[styles.mediaWrap, compact && styles.mediaWrapCompact]}>
        {coverImage && !imgFailed ? (
          <>
            {imgLoading ? <View style={styles.mediaPlaceholder} /> : null}
            <Animated.View style={[styles.mediaImageWrap, { opacity: fadeAnim }]}>
              <Image
                source={{ uri: coverImage }}
                style={styles.mediaImage}
                resizeMode="cover"
                onLoad={handleImageLoad}
                onError={() => {
                  setImgLoading(false);
                  setImgFailed(true);
                }}
              />
            </Animated.View>
          </>
        ) : (
          <View style={styles.mediaFallback}>
            <ImageOff size={20} color={colors.accent} />
            <Text style={styles.mediaFallbackBrand}>{categoryLabel}</Text>
            <Text style={styles.mediaFallbackType}>{property.propertyType.replace(/_/g, ' ')}</Text>
            <Text style={styles.mediaFallbackHint}>
              {language === 'fr' ? 'Aucune photo soumise' : 'No owner photos uploaded'}
            </Text>
          </View>
        )}

        <View style={styles.topOverlay}>
          <View style={styles.categoryTag}>
            <Text style={styles.categoryTagText}>
              {formatCategoryBadge(property.categorySlug, language)}
            </Text>
          </View>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onToggleSave();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={saved ? 'Remove from saved' : 'Save property'}
            style={styles.saveBtn}
          >
            <Bookmark
              size={18}
              color={saved ? colors.accent : colors.textPrimary}
              fill={saved ? colors.accent : 'transparent'}
            />
          </Pressable>
        </View>

        {property.images.length > 1 ? (
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>1 / {property.images.length}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text style={styles.priceLine}>
          {priceLabel}{' '}
          {periodLabel ? <Text style={styles.periodText}>{periodLabel}</Text> : null}
        </Text>

        {property.pricePerSqmMinorUnits || property.isNegotiable || property.moderationStatus === 'under_offer' ? (
          <View style={styles.subMetaRow}>
            {property.pricePerSqmMinorUnits ? (
              <Text style={styles.subMetaText}>
                {formatMinorUnitsMoney(property.pricePerSqmMinorUnits, property.currency, language)}/m²
              </Text>
            ) : null}
            {property.isNegotiable ? (
              <Text style={styles.subMetaText}>
                {property.pricePerSqmMinorUnits ? '· ' : ''}
                {language === 'fr' ? 'Negociable' : 'Negotiable'}
              </Text>
            ) : null}
            {property.moderationStatus === 'under_offer' ? (
              <Text style={styles.underOfferText}>
                {property.pricePerSqmMinorUnits || property.isNegotiable ? '· ' : ''}
                {language === 'fr' ? 'Sous offre' : 'Under Offer'}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.title} numberOfLines={2}>
          {property.title}
        </Text>

        <View style={styles.locationRow}>
          <MapPin size={13} color={colors.textSecondary} />
          <Text style={styles.locationText} numberOfLines={1}>
            {property.neighbourhood ? `${property.neighbourhood}, ` : ''}
            {property.cityName}
          </Text>
          {formatApproxDistanceLabel(property.distanceKm, language) ? (
            <View style={styles.distanceTag}>
              <Text style={styles.distanceTagText}>
                {formatApproxDistanceLabel(property.distanceKm, language)}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.specsRow}>
          {property.bedrooms !== null && property.bedrooms > 0 ? (
            <View style={styles.specItem}>
              <BedDouble size={13} color={colors.textSecondary} />
              <Text style={styles.specText}>{property.bedrooms}</Text>
            </View>
          ) : null}
          {property.bathrooms !== null && property.bathrooms > 0 ? (
            <View style={styles.specItem}>
              <Bath size={13} color={colors.textSecondary} />
              <Text style={styles.specText}>{property.bathrooms}</Text>
            </View>
          ) : null}
          {property.landSizeSqm !== null && property.landSizeSqm > 0 ? (
            <View style={styles.specItem}>
              <Maximize2 size={13} color={colors.textSecondary} />
              <Text style={styles.specText}>
                {property.landSizeSqm} m²
                {property.categorySlug === 'land-buy' && property.landSizeSqm >= 1000
                  ? ` (${convertSqmToHectares(property.landSizeSqm)} ha)`
                  : ''}
              </Text>
            </View>
          ) : property.commercialSpec?.floorAreaSqm || property.buildingSizeSqm ? (
            <View style={styles.specItem}>
              <Maximize2 size={13} color={colors.textSecondary} />
              <Text style={styles.specText}>
                {property.commercialSpec?.floorAreaSqm ?? property.buildingSizeSqm} m²
              </Text>
            </View>
          ) : null}
          {property.trustBadges && property.trustBadges.length > 0 ? (
            <View style={{ marginLeft: 'auto' }}>
              <TrustBadges badges={property.trustBadges} language={language} compact />
            </View>
          ) : isVerified ? (
            <View style={styles.verifiedItem}>
              <CheckCircle2 size={13} color={colors.success} />
              <Text style={styles.verifiedText}>{language === 'fr' ? 'Verifie' : 'Verified'}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export function PropertyCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.skeletonMedia} />
      <View style={styles.body}>
        <View style={[styles.skeletonBar, { width: '55%', height: 18 }]} />
        <View style={[styles.skeletonBar, { width: '90%', height: 15, marginTop: 8 }]} />
        <View style={[styles.skeletonBar, { width: '65%', height: 13, marginTop: 6 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardCompact: {
    width: 274,
  },
  cardPressed: {
    opacity: 0.94,
    transform: [{ scale: 0.99 }],
  },
  cardPressedNoMotion: {
    opacity: 0.94,
  },
  mediaWrap: {
    width: '100%',
    aspectRatio: 4 / 3,
    backgroundColor: colors.surfaceMuted,
    position: 'relative',
  },
  mediaWrapCompact: {
    aspectRatio: 16 / 10,
  },
  mediaPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#E5E1D8',
  },
  mediaImageWrap: {
    width: '100%',
    height: '100%',
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaFallback: {
    flex: 1,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    gap: 4,
  },
  mediaFallbackBrand: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  mediaFallbackType: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  mediaFallbackHint: {
    color: 'rgba(220, 231, 226, 0.8)',
    fontSize: 11,
  },
  topOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  categoryTag: {
    backgroundColor: 'rgba(20, 26, 23, 0.8)',
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  categoryTagText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  saveBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadge: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    backgroundColor: 'rgba(11, 17, 14, 0.78)',
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  countBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  body: {
    padding: spacing.md,
  },
  priceLine: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.primary,
  },
  subMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  subMetaText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  underOfferText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  periodText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  title: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 4,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  locationText: {
    ...typography.caption,
    color: colors.textSecondary,
    flex: 1,
  },
  distanceTag: {
    backgroundColor: '#EEF5F1',
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  distanceTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  specsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
  },
  specItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  specText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  verifiedItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  verifiedText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.success,
  },
  skeletonMedia: {
    aspectRatio: 4 / 3,
    backgroundColor: colors.surfaceMuted,
  },
  skeletonBar: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 6,
  },
});
