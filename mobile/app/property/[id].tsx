import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  ImageOff,
  MapPin,
  Maximize2,
  Share2,
  UserCheck,
  X,
} from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../../shared/constants/cameroon';
import {
  CAMEROON_AMENITIES,
  LAND_DOCUMENTATION_TYPES,
  LEGAL_DISCLAIMER_EN,
  LEGAL_DISCLAIMER_FR,
} from '../../../shared/constants/marketplace';
import {
  computePricePerSqmMinorUnits,
  convertSqmToHectares,
} from '../../../shared/validation/transactions';
import type { PropertyListing } from '../../../shared/types/marketplace';
import type { PublicReputationProfile, ReviewRecord, TrustReportReason } from '../../../shared/types/trust';
import { PropertyCard } from '../../src/components/PropertyCard';
import { TrustBadges } from '../../src/components/TrustBadges';
import { CATEGORY_FALLBACK_LABELS } from '../../src/constants/visualAssets';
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
  fetchPropertyById,
  recordRecentlyViewed,
  submitPropertyEnquiry,
} from '../../src/services/marketplace';
import {
  fetchMobileReputationSummary,
  fetchMobileReviews,
  submitMobileTrustReport,
} from '../../src/services/trust';
import {
  fetchSameSellerAndSimilarProperties,
  incrementMobilePropertyView,
  requestMobileViewing,
  startMobileConversation,
  submitMobilePurchaseOffer,
} from '../../src/services/transactions';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

export default function PropertyDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { language, t } = useI18n();
  const { savedIds, toggleSave } = useMarketplace();

  const { width: windowWidth } = useWindowDimensions();
  const galleryWidth = Math.max(280, windowWidth - spacing.md * 2);
  const carouselRef = useRef<ScrollView | null>(null);

  const [property, setProperty] = useState<PropertyListing | null>(null);
  const [sameSeller, setSameSeller] = useState<PropertyListing[]>([]);
  const [similarProps, setSimilarProps] = useState<PropertyListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enquiryType, setEnquiryType] = useState<
    'general' | 'rental' | 'purchase' | 'viewing' | 'guesthouse_request'
  >('general');
  const [enquiryMsg, setEnquiryMsg] = useState('');
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerAmount, setOfferAmount] = useState('');
  const [offerFinancing, setOfferFinancing] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [offerDisclaimerAck, setOfferDisclaimerAck] = useState(false);
  const [viewingOpen, setViewingOpen] = useState(false);
  const [viewingDate, setViewingDate] = useState('');
  const [viewingTime, setViewingTime] = useState('10:00');
  const [viewingNotes, setViewingNotes] = useState('');
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageSubject, setMessageSubject] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<TrustReportReason>('suspected_scam');
  const [reportDetails, setReportDetails] = useState('');
  const [advertiserModalOpen, setAdvertiserModalOpen] = useState(false);
  const [reputationSummary, setReputationSummary] = useState<PublicReputationProfile | null>(null);
  const [propertyReviews, setPropertyReviews] = useState<ReviewRecord[]>([]);
  const [avgReviewRating, setAvgReviewRating] = useState<number | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadProperty = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    const data = await fetchPropertyById(id);
    setProperty(data);
    setLoading(false);
    if (data) {
      incrementMobilePropertyView(data.id).catch(() => {});
      fetchSameSellerAndSimilarProperties(data)
        .then((res) => {
          setSameSeller(res.sameSeller);
          setSimilarProps(res.similar);
        })
        .catch(() => {});
      fetchMobileReviews({ propertyId: data.id })
        .then((res) => {
          setPropertyReviews(res.reviews);
          setAvgReviewRating(res.averageRating);
        })
        .catch(() => {});
      fetchMobileReputationSummary(
        data.agencyId ? 'agency' : 'owner',
        data.agencyId ?? data.ownerId,
      )
        .then((rep) => setReputationSummary(rep))
        .catch(() => {});
      if (user?.id) {
        recordRecentlyViewed(user.id, data.id).catch(() => {});
      }
    }
  }, [id, user?.id]);

  useEffect(() => {
    loadProperty();
  }, [loadProperty]);

  const handleShare = async () => {
    if (!property) return;
    await Share.share({
      message: `${property.title} — ${formatMinorUnitsMoney(property.priceMinorUnits, property.currency, language)} in ${property.cityName}, Cameroon via RENTCAM`,
    }).catch(() => {});
  };

  const handleSave = async () => {
    if (!property) return;
    const res = await toggleSave(property.id);
    if (res.requiresAuth) {
      router.push('/(auth)/login');
    }
  };

  const handleSendEnquiry = async () => {
    if (!property) return;
    if (!user?.id) {
      setEnquiryOpen(false);
      router.push('/(auth)/login');
      return;
    }
    setBusy(true);
    const res = await submitPropertyEnquiry(user.id, property.ownerId, {
      propertyId: property.id,
      enquiryType,
      message: enquiryMsg,
    });
    setBusy(false);
    if (res.error) {
      setActionFeedback(res.error);
      return;
    }
    setEnquiryOpen(false);
    setEnquiryMsg('');
    setActionFeedback(
      language === 'fr'
        ? 'Votre demande a ete envoyee a l’annonceur.'
        : 'Your enquiry has been sent to the advertiser.',
    );
  };

  const handleSendReport = async () => {
    if (!property) return;
    if (!user?.id) {
      setReportOpen(false);
      router.push('/(auth)/login');
      return;
    }
    setBusy(true);
    const res = await submitMobileTrustReport(user.id, {
      entityType: 'property',
      entityId: property.id,
      reason: reportReason,
      details: reportDetails,
    });
    setBusy(false);
    if (!res.ok) {
      setActionFeedback(res.error ?? 'Unable to submit report.');
      return;
    }
    setReportOpen(false);
    setReportDetails('');
    setActionFeedback(t.trust.reportConfidentialNote);
  };

  const handleSendOffer = async () => {
    if (!property) return;
    if (!user?.id) {
      setOfferOpen(false);
      router.push('/(auth)/login');
      return;
    }
    const parsedAmount = Number.parseInt(offerAmount.replace(/[^0-9]/g, ''), 10);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      setActionFeedback(
        language === 'fr' ? 'Entrez un montant entier en XAF.' : 'Enter a valid offer amount in XAF.',
      );
      return;
    }
    if (!offerDisclaimerAck) {
      setActionFeedback(
        language === 'fr'
          ? 'Veuillez confirmer la mention legale avant d’envoyer votre offre.'
          : 'Please acknowledge the legal disclaimer before submitting an offer.',
      );
      return;
    }
    setBusy(true);
    const res = await submitMobilePurchaseOffer(user.id, {
      propertyId: property.id,
      offerAmountMinorUnits: parsedAmount,
      currency: property.currency,
      financingNote: offerFinancing.trim() || undefined,
      message: offerMessage.trim() || undefined,
      disclaimerAcknowledged: true,
    });
    setBusy(false);
    if (res.error) {
      setActionFeedback(res.error);
      return;
    }
    setOfferOpen(false);
    setOfferAmount('');
    setOfferFinancing('');
    setOfferMessage('');
    setOfferDisclaimerAck(false);
    setActionFeedback(
      language === 'fr'
        ? 'Offre d’achat enregistree. Suivez-la dans votre Espace Acheteur.'
        : 'Purchase offer submitted. Track updates in your Buyer Hub.',
    );
  };

  const handleSendViewing = async () => {
    if (!property) return;
    if (!user?.id) {
      setViewingOpen(false);
      router.push('/(auth)/login');
      return;
    }
    setBusy(true);
    const res = await requestMobileViewing(user.id, {
      propertyId: property.id,
      preferredDate: viewingDate.trim(),
      preferredTime: viewingTime,
      meetingNotes: viewingNotes.trim() || undefined,
    });
    setBusy(false);
    if (res.error) {
      setActionFeedback(res.error);
      return;
    }
    setViewingOpen(false);
    setViewingNotes('');
    setActionFeedback(
      language === 'fr'
        ? 'Demande de visite envoyee (fuseau Africa/Douala). Consultez l’Espace Acheteur.'
        : 'Viewing appointment requested (Africa/Douala). Track status in Buyer Hub.',
    );
  };

  const handleStartConversation = async () => {
    if (!property) return;
    if (!user?.id) {
      setMessageOpen(false);
      router.push('/(auth)/login');
      return;
    }
    const mode =
      property.categorySlug === 'land-buy'
        ? 'land_enquiry'
        : property.categorySlug === 'commercial-rent'
          ? 'commercial_lease'
          : property.listingType === 'buy'
            ? 'purchase'
            : 'rental';
    setBusy(true);
    const res = await startMobileConversation(user.id, {
      propertyId: property.id,
      enquiryType: mode,
      subject: messageSubject.trim() || undefined,
      message: messageBody.trim(),
    });
    setBusy(false);
    if (res.error) {
      setActionFeedback(res.error);
      return;
    }
    setMessageOpen(false);
    setMessageBody('');
    setMessageSubject('');
    if (res.conversationId) {
      router.push({ pathname: '/(tabs)/messages', params: { conversationId: res.conversationId } });
    }
  };

  if (loading) {
    return (
      <ScreenContainer>
        <Text style={styles.loadingText}>Loading property...</Text>
      </ScreenContainer>
    );
  }

  if (!property) {
    return (
      <ScreenContainer>
        <RentcamCard style={styles.emptyCard}>
          <Text style={styles.title}>Listing unavailable</Text>
          <Text style={styles.body}>
            This listing is either pending moderation review, unavailable, or expired.
          </Text>
          <RentcamButton label="Back to Explore" onPress={() => router.back()} />
        </RentcamCard>
      </ScreenContainer>
    );
  }

  const isSaved = savedIds.includes(property.id);
  const isVerifiedAdvertiser =
    property.advertiser?.verificationStatus === 'verified' ||
    property.advertiser?.agencyVerificationStatus === 'verified';

  const openIntentEnquiry = (
    type: 'general' | 'rental' | 'purchase' | 'viewing' | 'guesthouse_request',
  ) => {
    if (!user) {
      router.push('/(auth)/login');
      return;
    }
    setEnquiryType(type);
    setEnquiryOpen(true);
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        {/* Top Action Bar */}
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn} accessibilityLabel="Back">
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={styles.topRight}>
            <Pressable onPress={handleShare} style={styles.circleBtn} accessibilityLabel={t.marketplace.shareProperty}>
              <Share2 size={18} color={colors.textPrimary} />
            </Pressable>
            <Pressable onPress={handleSave} style={styles.circleBtn} accessibilityLabel={t.marketplace.saveProperty}>
              <Bookmark
                size={18}
                color={isSaved ? colors.accent : colors.textPrimary}
                fill={isSaved ? colors.accent : 'transparent'}
              />
            </Pressable>
          </View>
        </View>

        {/* Immersive Photo Gallery */}
        {property.images.length > 0 ? (
          <View style={styles.galleryContainer}>
            <View style={styles.galleryHeroWrap}>
              <ScrollView
                ref={carouselRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / galleryWidth);
                  if (Number.isFinite(idx)) {
                    setActiveImageIdx(Math.max(0, Math.min(idx, property.images.length - 1)));
                  }
                }}
              >
                {property.images.map((img) => {
                  const failed = failedImages[img.id];
                  return (
                    <Pressable
                      key={img.id}
                      onPress={() => setLightboxOpen(true)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        language === 'fr' ? 'Ouvrir la photo en plein ecran' : 'Open full screen photo'
                      }
                      style={[styles.gallerySlide, { width: galleryWidth }]}
                    >
                      {failed ? (
                        <View style={styles.galleryFallback}>
                          <ImageOff size={24} color={colors.accent} />
                          <Text style={styles.fallbackBrand}>RENTCAM</Text>
                          <Text style={styles.fallbackSub}>
                            {language === 'fr' ? 'Image indisponible' : 'Image unavailable'}
                          </Text>
                        </View>
                      ) : (
                        <Image
                          source={{ uri: img.publicUrl ?? img.storagePath }}
                          style={styles.galleryImage}
                          resizeMode="cover"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [img.id]: true }))
                          }
                        />
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Image Counter + Full Screen Trigger */}
              <View style={styles.galleryBottomOverlay} pointerEvents="box-none">
                <View style={styles.counterPill}>
                  <Text style={styles.counterText}>
                    {activeImageIdx + 1} / {property.images.length}
                  </Text>
                </View>

                <Pressable
                  onPress={() => setLightboxOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Full screen gallery"
                  style={styles.expandPill}
                >
                  <Maximize2 size={13} color="#FFFFFF" />
                  <Text style={styles.expandText}>
                    {language === 'fr' ? 'Plein ecran' : 'Expand'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {property.images.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.thumbStrip}
              >
                {property.images.map((img, idx) => (
                  <Pressable
                    key={img.id}
                    onPress={() => {
                      setActiveImageIdx(idx);
                      carouselRef.current?.scrollTo({
                        x: idx * galleryWidth,
                        animated: true,
                      });
                    }}
                    style={[styles.thumbBtn, idx === activeImageIdx && styles.thumbBtnActive]}
                  >
                    <Image
                      source={{ uri: img.publicUrl ?? img.storagePath }}
                      style={styles.thumbImg}
                      resizeMode="cover"
                    />
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : (
          <View style={styles.galleryFallback}>
            <ImageOff size={24} color={colors.accent} />
            <Text style={styles.fallbackBrand}>
              {CATEGORY_FALLBACK_LABELS[property.categorySlug]?.[language] ?? 'RENTCAM'}
            </Text>
            <Text style={styles.fallbackSub}>{property.propertyType.replace(/_/g, ' ')}</Text>
            <Text style={styles.fallbackHint}>
              {language === 'fr'
                ? 'Aucune photo soumise par l’annonceur'
                : 'No photos uploaded by advertiser'}
            </Text>
          </View>
        )}

        {actionFeedback ? (
          <RentcamCard style={styles.feedbackCard}>
            <Text style={styles.feedbackText}>{actionFeedback}</Text>
          </RentcamCard>
        ) : null}

        {/* Price, Title & Location */}
        <View style={styles.mainHeader}>
          {property.moderationStatus === 'under_offer' ? (
            <View style={styles.underOfferBanner}>
              <Text style={styles.underOfferBannerText}>
                {t.transactions.underOfferBadge} ·{' '}
                {language === 'fr'
                  ? 'Le vendeur examine des offres, mais vous pouvez toujours vous renseigner.'
                  : 'Seller is reviewing active offers, though enquiries remain open.'}
              </Text>
            </View>
          ) : null}

          <Text style={styles.price}>
            {formatMinorUnitsMoney(property.priceMinorUnits, property.currency, language)}
            {property.rentalPeriod ? ` / ${property.rentalPeriod}` : ''}
          </Text>

          {(() => {
            const ppsqm =
              property.pricePerSqmMinorUnits ??
              computePricePerSqmMinorUnits(
                property.priceMinorUnits,
                property.categorySlug === 'land-buy'
                  ? property.landSizeSqm
                  : (property.commercialSpec?.floorAreaSqm ?? property.buildingSizeSqm),
              );
            if (!ppsqm && !property.isNegotiable && property.readyForOccupation !== true) return null;
            return (
              <Text style={styles.priceMetaLine}>
                {[
                  ppsqm ? `${formatMinorUnitsMoney(ppsqm, property.currency, language)}/m²` : null,
                  property.isNegotiable ? t.transactions.negotiableBadge : null,
                  property.readyForOccupation === true
                    ? language === 'fr'
                      ? 'Pret a occuper'
                      : 'Ready for occupation'
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            );
          })()}

          <Text style={styles.title}>{property.title}</Text>
          <View style={styles.locRow}>
            <MapPin size={15} color={colors.primary} />
            <Text style={styles.locText}>
              {[property.neighbourhood, property.cityName, property.regionCode, 'Cameroon']
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <Text style={styles.publishedText}>
            {property.publishedAt
              ? `Published ${new Date(property.publishedAt).toLocaleDateString()} · `
              : ''}
            {property.viewCount ?? 0} {language === 'fr' ? 'vues' : 'views'} · {property.availabilityStatus}
          </Text>
        </View>

        {/* Specifications */}
        <RentcamCard style={styles.specCard}>
          <Text style={styles.sectionTitle}>Specifications</Text>
          <View style={styles.specGrid}>
            <View style={styles.specCell}>
              <Text style={styles.specLabel}>Type</Text>
              <Text style={styles.specValue}>{property.propertyType.replace(/_/g, ' ')}</Text>
            </View>
            <View style={styles.specCell}>
              <Text style={styles.specLabel}>{t.marketplace.furnished}</Text>
              <Text style={styles.specValue}>{property.furnishedStatus.replace(/_/g, ' ')}</Text>
            </View>
            {property.bedrooms !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{t.marketplace.bedrooms}</Text>
                <Text style={styles.specValue}>{property.bedrooms}</Text>
              </View>
            ) : null}
            {property.bathrooms !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{t.marketplace.bathrooms}</Text>
                <Text style={styles.specValue}>{property.bathrooms}</Text>
              </View>
            ) : null}
            {property.toilets !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{t.marketplace.toilets}</Text>
                <Text style={styles.specValue}>{property.toilets}</Text>
              </View>
            ) : null}
            {property.landSizeSqm !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{t.marketplace.landSize}</Text>
                <Text style={styles.specValue}>{property.landSizeSqm} m²</Text>
              </View>
            ) : null}
            {property.buildingSizeSqm !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{t.marketplace.buildingSize}</Text>
                <Text style={styles.specValue}>{property.buildingSizeSqm} m²</Text>
              </View>
            ) : null}
            {property.guesthouseMaxGuests !== null ? (
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>Max guests</Text>
                <Text style={styles.specValue}>{property.guesthouseMaxGuests}</Text>
              </View>
            ) : null}
          </View>
        </RentcamCard>

        {/* Land Specifications Card */}
        {property.categorySlug === 'land-buy' || property.landSpec ? (
          <RentcamCard style={styles.specCard}>
            <Text style={styles.sectionTitle}>
              {language === 'fr' ? 'Caracteristiques du terrain' : 'Land Specifications'}
            </Text>
            <View style={styles.specGrid}>
              {property.landSizeSqm ? (
                <View style={styles.specCell}>
                  <Text style={styles.specLabel}>{t.marketplace.landSize}</Text>
                  <Text style={styles.specValue}>
                    {property.landSizeSqm} m² ({convertSqmToHectares(property.landSizeSqm)} ha)
                  </Text>
                </View>
              ) : null}
              {(property.landSpec?.dimensionsLabel || property.landDimensions) ? (
                <View style={styles.specCell}>
                  <Text style={styles.specLabel}>Dimensions</Text>
                  <Text style={styles.specValue}>
                    {property.landSpec?.dimensionsLabel || property.landDimensions}
                  </Text>
                </View>
              ) : null}
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{language === 'fr' ? 'Zonage' : 'Zoning'}</Text>
                <Text style={styles.specValue}>
                  {(property.landSpec?.zoningClassification || property.zoningType || 'residential').replace(/_/g, ' ')}
                </Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>
                  {language === 'fr' ? 'Titre (Declare vendeur)' : 'Title Status (Seller Declared)'}
                </Text>
                <Text style={styles.specValue}>
                  {LAND_DOCUMENTATION_TYPES.find(
                    (d) => d.value === (property.landSpec?.titleStatus || property.landDocumentation),
                  )?.[language === 'fr' ? 'labelFr' : 'labelEn'] ?? 'Not specified'}
                </Text>
              </View>
              {property.landSpec ? (
                <>
                  <View style={styles.specCell}>
                    <Text style={styles.specLabel}>{language === 'fr' ? 'Acces route' : 'Road Access'}</Text>
                    <Text style={styles.specValue}>{property.landSpec.roadAccess ? 'Yes' : 'No'}</Text>
                  </View>
                  <View style={styles.specCell}>
                    <Text style={styles.specLabel}>ENEO / Water</Text>
                    <Text style={styles.specValue}>
                      {[
                        property.landSpec.electricityAvailable ? 'ENEO' : null,
                        property.landSpec.waterAvailable ? 'Camwater' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Ask seller'}
                    </Text>
                  </View>
                </>
              ) : null}
            </View>
            <Text style={styles.disclaimerNote}>
              {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
            </Text>
          </RentcamCard>
        ) : null}

        {/* Residential / Building Sale Details */}
        {property.saleDetails || property.categorySlug === 'residential-buy' ? (
          <RentcamCard style={styles.specCard}>
            <Text style={styles.sectionTitle}>
              {language === 'fr' ? 'Details de la vente' : 'Sale & Ownership Details'}
            </Text>
            <View style={styles.specGrid}>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{language === 'fr' ? 'Annee de construction' : 'Year Built'}</Text>
                <Text style={styles.specValue}>{property.saleDetails?.yearBuilt ?? 'Ask seller'}</Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{language === 'fr' ? 'Pret a occuper' : 'Ready for Occupation'}</Text>
                <Text style={styles.specValue}>
                  {(property.saleDetails?.readyForOccupation ?? property.readyForOccupation) ? 'Yes' : 'Confirm'}
                </Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>
                  {language === 'fr' ? 'Document declare' : 'Declared Title Claim'}
                </Text>
                <Text style={styles.specValue}>
                  {(property.saleDetails?.ownershipClaimType || property.landDocumentation || 'Ask seller').replace(/_/g, ' ')}
                </Text>
              </View>
            </View>
            <Text style={styles.disclaimerNote}>
              {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
            </Text>
          </RentcamCard>
        ) : null}

        {/* Commercial Specifications */}
        {property.commercialSpec ||
        property.categorySlug === 'commercial-rent' ||
        property.categorySlug === 'commercial-buy' ? (
          <RentcamCard style={styles.specCard}>
            <Text style={styles.sectionTitle}>
              {language === 'fr' ? 'Specifications commerciales' : 'Commercial Specifications'}
            </Text>
            <View style={styles.specGrid}>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>Mode</Text>
                <Text style={styles.specValue}>
                  {property.categorySlug === 'commercial-buy'
                    ? language === 'fr'
                      ? 'Vente'
                      : 'For Sale'
                    : language === 'fr'
                      ? 'Location'
                      : 'For Rent'}
                </Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{language === 'fr' ? 'Surface utile' : 'Floor Area'}</Text>
                <Text style={styles.specValue}>
                  {property.commercialSpec?.floorAreaSqm ?? property.buildingSizeSqm ?? '—'} m²
                </Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>{language === 'fr' ? 'Niveaux' : 'Floors'}</Text>
                <Text style={styles.specValue}>{property.commercialSpec?.floorsCount ?? 1}</Text>
              </View>
              <View style={styles.specCell}>
                <Text style={styles.specLabel}>Parking</Text>
                <Text style={styles.specValue}>
                  {property.commercialSpec?.parkingSpaces ?? 0} spaces
                </Text>
              </View>
              {property.commercialSpec?.loadingBay ? (
                <View style={styles.specCell}>
                  <Text style={styles.specLabel}>Loading Bay</Text>
                  <Text style={styles.specValue}>Available</Text>
                </View>
              ) : null}
              {property.commercialSpec?.threePhasePower ? (
                <View style={styles.specCell}>
                  <Text style={styles.specLabel}>Power</Text>
                  <Text style={styles.specValue}>3-Phase Industrial</Text>
                </View>
              ) : null}
            </View>
            {property.commercialSpec?.permittedUsage ? (
              <Text style={styles.body}>
                {language === 'fr' ? 'Usage autorise : ' : 'Permitted usage: '}
                {property.commercialSpec.permittedUsage}
              </Text>
            ) : null}
            {property.commercialSpec?.accessibilityNotes ? (
              <Text style={styles.body}>
                {language === 'fr' ? 'Accessibilite : ' : 'Accessibility: '}
                {property.commercialSpec.accessibilityNotes}
              </Text>
            ) : null}
          </RentcamCard>
        ) : null}

        {/* Description */}
        <RentcamCard style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Description</Text>
          <Text style={styles.body}>{property.description}</Text>
        </RentcamCard>

        {/* Amenities */}
        {property.amenities.length > 0 ? (
          <RentcamCard style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>{t.marketplace.amenities}</Text>
            <View style={styles.amenitiesWrap}>
              {property.amenities.map((slug) => {
                const am = CAMEROON_AMENITIES.find((a) => a.slug === slug);
                return (
                  <View key={slug} style={styles.amenityTag}>
                    <Text style={styles.amenityText}>
                      {am ? (language === 'fr' ? am.nameFr : am.nameEn) : slug.replace(/_/g, ' ')}
                    </Text>
                  </View>
                );
              })}
            </View>
          </RentcamCard>
        ) : null}

        {/* Advertiser Profile Summary + Trust Badges */}
        <RentcamCard style={styles.sectionCard}>
          <View style={styles.advHeader}>
            <View style={styles.advLeft}>
              <Text style={styles.sectionTitle}>Advertiser</Text>
              <Text style={styles.advName}>
                {property.advertiser?.agencyName || property.advertiser?.fullName || 'Property Owner'}
              </Text>
              <Text style={styles.advMeta}>
                {property.advertiser?.accountCategory.replace(/_/g, ' ')}
              </Text>
            </View>
            {isVerifiedAdvertiser ? (
              <View style={styles.verifiedBadge}>
                <CheckCircle2 size={14} color={colors.success} />
                <Text style={styles.verifiedText}>{t.marketplace.verifiedAdvertiser}</Text>
              </View>
            ) : null}
          </View>
          {property.trustBadges && property.trustBadges.length > 0 ? (
            <View style={{ marginTop: spacing.xs }}>
              <TrustBadges badges={property.trustBadges} language={language} />
            </View>
          ) : null}
          <Pressable onPress={() => setAdvertiserModalOpen(true)} style={styles.advLink}>
            <UserCheck size={15} color={colors.primary} />
            <Text style={styles.advLinkText}>{t.trust.reputationProfileCta}</Text>
          </Pressable>
        </RentcamCard>

        {/* Intent-Specific Action Buttons */}
        <View style={styles.ctaStack}>
          {property.listingType === 'buy' ? (
            <>
              <RentcamButton
                label={t.transactions.makeOfferCta}
                onPress={() => {
                  if (!user) {
                    router.push('/(auth)/login');
                    return;
                  }
                  setOfferAmount(String(property.priceMinorUnits));
                  setOfferOpen(true);
                }}
              />
              <RentcamButton
                label={t.transactions.scheduleViewingCta}
                variant="secondary"
                onPress={() => {
                  if (!user) {
                    router.push('/(auth)/login');
                    return;
                  }
                  setViewingOpen(true);
                }}
              />
              <RentcamButton
                label={t.transactions.messageSellerCta}
                variant="secondary"
                onPress={() => {
                  if (!user) {
                    router.push('/(auth)/login');
                    return;
                  }
                  setMessageSubject(`Enquiry: ${property.title}`);
                  setMessageOpen(true);
                }}
              />
            </>
          ) : null}

          {property.listingType === 'rent' ? (
            <>
              <RentcamButton
                label={t.transactions.scheduleViewingCta}
                onPress={() => {
                  if (!user) {
                    router.push('/(auth)/login');
                    return;
                  }
                  setViewingOpen(true);
                }}
              />
              <RentcamButton
                label={t.transactions.messageSellerCta}
                variant="secondary"
                onPress={() => {
                  if (!user) {
                    router.push('/(auth)/login');
                    return;
                  }
                  setMessageSubject(`Rental Enquiry: ${property.title}`);
                  setMessageOpen(true);
                }}
              />
            </>
          ) : null}

          {property.listingType === 'short_stay' ? (
            <View style={styles.guesthouseStack}>
              <Text style={styles.guesthouseDisclaimer}>
                {t.marketplace.shortStayAvailabilityNotice}
              </Text>
              <RentcamButton
                label={t.hospitality.checkAvailabilityCta}
                onPress={() => router.push(`/guesthouse/${property.id}`)}
              />
              <RentcamButton
                label={t.marketplace.guesthouseEnquiry}
                variant="secondary"
                onPress={() => openIntentEnquiry('guesthouse_request')}
              />
            </View>
          ) : null}

          <Pressable
            onPress={() => (user ? setReportOpen(true) : router.push('/(auth)/login'))}
            style={styles.reportBtn}
          >
            <Flag size={14} color={colors.error} />
            <Text style={styles.reportText}>{t.marketplace.reportListing}</Text>
          </Pressable>
        </View>

        {/* Verified Reviews & Ratings Section */}
        <RentcamCard style={styles.sectionCard}>
          <View style={styles.advHeader}>
            <Text style={styles.sectionTitle}>{t.trust.reviewsTitle}</Text>
            {avgReviewRating !== null ? (
              <Text style={[styles.verifiedText, { color: colors.accent }]}>
                {avgReviewRating.toFixed(1)} / 5 ({propertyReviews.length})
              </Text>
            ) : null}
          </View>
          <Text style={styles.disclaimerNote}>{t.trust.reviewsEmpty}</Text>
          {propertyReviews.slice(0, 4).map((rev) => (
            <View key={rev.id} style={styles.reviewRow}>
              <Text style={styles.reviewAuthor}>
                {rev.authorDisplayName} · {rev.rating}/5 ★
              </Text>
              {rev.title ? <Text style={styles.reviewTitle}>{rev.title}</Text> : null}
              <Text style={styles.body}>{rev.comment}</Text>
              {rev.response ? (
                <Text style={styles.reviewReply}>
                  {rev.response.responderName}: {rev.response.body}
                </Text>
              ) : null}
            </View>
          ))}
        </RentcamCard>

        {/* Same Seller & Similar Properties */}
        {sameSeller.length > 0 ? (
          <View style={styles.carouselSection}>
            <Text style={styles.sectionTitle}>
              {language === 'fr' ? 'Autres biens de cet annonceur' : 'More from this Advertiser'}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carouselRow}>
              {sameSeller.map((item) => (
                <PropertyCard
                  key={item.id}
                  property={item}
                  language={language}
                  saved={savedIds.includes(item.id)}
                  compact
                  onPress={() => router.push(`/property/${item.id}`)}
                  onToggleSave={() => toggleSave(item.id)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {similarProps.length > 0 ? (
          <View style={styles.carouselSection}>
            <Text style={styles.sectionTitle}>
              {language === 'fr' ? 'Biens similaires' : 'Similar Properties'}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carouselRow}>
              {similarProps.map((item) => (
                <PropertyCard
                  key={item.id}
                  property={item}
                  language={language}
                  saved={savedIds.includes(item.id)}
                  compact
                  onPress={() => router.push(`/property/${item.id}`)}
                  onToggleSave={() => toggleSave(item.id)}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </AnimatedEntrance>

      {/* Enquiry Modal */}
      <RentcamModal
        visible={enquiryOpen}
        title={t.marketplace.contactAdvertiser}
        onClose={() => setEnquiryOpen(false)}
      >
        <Text style={styles.modalSub}>Type: {enquiryType.replace(/_/g, ' ')}</Text>
        <TextInput
          multiline
          numberOfLines={4}
          value={enquiryMsg}
          onChangeText={setEnquiryMsg}
          placeholder="Write your question, preferred viewing date, or rental enquiry..."
          placeholderTextColor={colors.textMuted}
          style={styles.modalTextarea}
        />
        <RentcamButton
          label="Send Enquiry"
          loading={busy}
          onPress={handleSendEnquiry}
        />
      </RentcamModal>

      {/* Purchase Offer Modal */}
      <RentcamModal
        visible={offerOpen}
        title={t.transactions.makeOfferCta}
        onClose={() => setOfferOpen(false)}
      >
        <Text style={styles.modalSub}>
          {language === 'fr' ? 'Prix demande' : 'Asking'}:{' '}
          {formatMinorUnitsMoney(property.priceMinorUnits, property.currency, language)}
        </Text>
        <TextInput
          value={offerAmount}
          onChangeText={(txt) => setOfferAmount(txt.replace(/[^0-9]/g, ''))}
          keyboardType="numeric"
          placeholder="Offer Amount (XAF)"
          placeholderTextColor={colors.textMuted}
          style={styles.modalInput}
        />
        <TextInput
          value={offerFinancing}
          onChangeText={setOfferFinancing}
          placeholder={language === 'fr' ? 'Financement / echeancier (optionnel)' : 'Cash or financing note (optional)'}
          placeholderTextColor={colors.textMuted}
          style={styles.modalInput}
        />
        <TextInput
          multiline
          numberOfLines={3}
          value={offerMessage}
          onChangeText={setOfferMessage}
          placeholder={language === 'fr' ? 'Message au vendeur (optionnel)...' : 'Message to seller / agency (optional)...'}
          placeholderTextColor={colors.textMuted}
          style={styles.modalTextarea}
        />
        <Pressable
          onPress={() => setOfferDisclaimerAck((v) => !v)}
          style={[styles.reasonBtn, offerDisclaimerAck && styles.reasonBtnActive, { marginBottom: 10 }]}
        >
          <Text style={styles.reasonText}>
            {offerDisclaimerAck ? '[Confirmed] ' : '[Tap to confirm] '}
            {t.transactions.offerDisclaimer}
          </Text>
        </Pressable>
        <RentcamButton label={t.transactions.makeOfferCta} loading={busy} onPress={handleSendOffer} />
      </RentcamModal>

      {/* Schedule Viewing Modal */}
      <RentcamModal
        visible={viewingOpen}
        title={t.transactions.scheduleViewingCta}
        onClose={() => setViewingOpen(false)}
      >
        <Text style={styles.modalSub}>Timezone: Africa/Douala (UTC+1)</Text>
        <TextInput
          value={viewingDate}
          onChangeText={setViewingDate}
          placeholder="Preferred Date (YYYY-MM-DD)"
          placeholderTextColor={colors.textMuted}
          style={styles.modalInput}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {['09:00', '10:00', '11:30', '14:00', '15:30', '17:00'].map((slot) => (
              <Pressable
                key={slot}
                onPress={() => setViewingTime(slot)}
                style={[styles.reasonBtn, viewingTime === slot && styles.reasonBtnActive]}
              >
                <Text style={styles.reasonText}>{slot}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
        <TextInput
          multiline
          numberOfLines={3}
          value={viewingNotes}
          onChangeText={setViewingNotes}
          placeholder="Notes or landmarks for meeting (optional)"
          placeholderTextColor={colors.textMuted}
          style={styles.modalTextarea}
        />
        <RentcamButton label={t.transactions.scheduleViewingCta} loading={busy} onPress={handleSendViewing} />
      </RentcamModal>

      {/* Start Conversation Modal */}
      <RentcamModal
        visible={messageOpen}
        title={t.transactions.messageSellerCta}
        onClose={() => setMessageOpen(false)}
      >
        <TextInput
          value={messageSubject}
          onChangeText={setMessageSubject}
          placeholder="Subject"
          placeholderTextColor={colors.textMuted}
          style={styles.modalInput}
        />
        <TextInput
          multiline
          numberOfLines={4}
          value={messageBody}
          onChangeText={setMessageBody}
          placeholder="Ask about title documents, utilities, lease terms, or viewing times..."
          placeholderTextColor={colors.textMuted}
          style={styles.modalTextarea}
        />
        <RentcamButton label="Send Message" loading={busy} onPress={handleStartConversation} />
      </RentcamModal>

      {/* Report Modal */}
      <RentcamModal
        visible={reportOpen}
        title={t.marketplace.reportListing}
        onClose={() => setReportOpen(false)}
      >
        <Text style={styles.modalSub}>{t.trust.reportConfidentialNote}</Text>
        <View style={styles.reasonStack}>
          {(
            [
              { id: 'suspected_scam', label: 'Suspected scam or advance-fee fraud' },
              { id: 'fake_property', label: 'Fake property or misleading photos' },
              { id: 'unauthorized_listing', label: 'Unauthorized listing' },
              { id: 'suspicious_seller', label: 'Suspicious seller or agent' },
              { id: 'inaccurate_info', label: 'Inaccurate information' },
              { id: 'wrong_location', label: 'Wrong location or neighbourhood' },
              { id: 'already_taken', label: 'Property already sold / taken' },
              { id: 'misleading_pricing', label: 'Misleading pricing' },
              { id: 'other', label: 'Other' },
            ] as const
          ).map((r) => (
            <Pressable
              key={r.id}
              onPress={() => setReportReason(r.id)}
              style={[styles.reasonBtn, reportReason === r.id && styles.reasonBtnActive]}
            >
              <Text style={styles.reasonText}>{r.label}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          multiline
          numberOfLines={3}
          value={reportDetails}
          onChangeText={setReportDetails}
          placeholder="Optional details for our Trust & Safety moderation team..."
          placeholderTextColor={colors.textMuted}
          style={styles.modalTextarea}
        />
        <RentcamButton label="Submit Confidential Report" loading={busy} onPress={handleSendReport} />
      </RentcamModal>

      {/* Advertiser Trust & Reputation Profile Modal */}
      <RentcamModal
        visible={advertiserModalOpen}
        title={t.trust.reputationProfileCta}
        onClose={() => setAdvertiserModalOpen(false)}
      >
        <View style={styles.advModalBody}>
          <Text style={styles.advName}>
            {reputationSummary?.displayName || property.advertiser?.agencyName || property.advertiser?.fullName}
          </Text>
          <Text style={styles.body}>
            Account type: {(property.advertiser?.accountCategory ?? 'owner').replace(/_/g, ' ')}
          </Text>
          {reputationSummary?.memberSince ? (
            <Text style={styles.body}>
              Member since: {new Date(reputationSummary.memberSince).toLocaleDateString()}
            </Text>
          ) : null}
          {reputationSummary?.averageRating !== null && reputationSummary?.averageRating !== undefined ? (
            <Text style={styles.body}>
              Rating: {reputationSummary.averageRating.toFixed(1)} / 5 ({reputationSummary.reviewsCount} reviews)
            </Text>
          ) : null}
          {reputationSummary?.trustBadges && reputationSummary.trustBadges.length > 0 ? (
            <TrustBadges badges={reputationSummary.trustBadges} language={language} />
          ) : null}
        </View>
      </RentcamModal>

      {/* Full-Screen Image Viewer Modal */}
      <Modal
        visible={lightboxOpen && property.images.length > 0}
        transparent
        animationType="fade"
        onRequestClose={() => setLightboxOpen(false)}
      >
        <View style={styles.lightboxBackdrop}>
          <View style={styles.lightboxHeader}>
            <View style={styles.lightboxTitleWrap}>
              <Text style={styles.lightboxTitle} numberOfLines={1}>
                {property.title}
              </Text>
              <Text style={styles.lightboxCounter}>
                {activeImageIdx + 1} / {property.images.length}
              </Text>
            </View>
            <Pressable
              onPress={() => setLightboxOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close full screen image viewer"
              style={styles.lightboxCloseBtn}
            >
              <X size={20} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={styles.lightboxStage}>
            {property.images[activeImageIdx] ? (
              <Image
                source={{
                  uri:
                    property.images[activeImageIdx].publicUrl ??
                    property.images[activeImageIdx].storagePath,
                }}
                style={styles.lightboxImg}
                resizeMode="contain"
              />
            ) : null}
          </View>

          {property.images.length > 1 ? (
            <View style={styles.lightboxNav}>
              <Pressable
                onPress={() =>
                  setActiveImageIdx(
                    (prev) => (prev - 1 + property.images.length) % property.images.length,
                  )
                }
                accessibilityRole="button"
                accessibilityLabel="Previous photo"
                style={styles.lightboxNavBtn}
              >
                <ChevronLeft size={22} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.lightboxCounter}>
                {activeImageIdx + 1} / {property.images.length}
              </Text>
              <Pressable
                onPress={() =>
                  setActiveImageIdx((prev) => (prev + 1) % property.images.length)
                }
                accessibilityRole="button"
                accessibilityLabel="Next photo"
                style={styles.lightboxNavBtn}
              >
                <ChevronRight size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : null}
        </View>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  topRight: { flexDirection: 'row', gap: 8 },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryContainer: {
    marginBottom: spacing.md,
    gap: 8,
  },
  galleryHeroWrap: {
    position: 'relative',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  gallerySlide: {
    height: 248,
  },
  galleryImage: {
    width: '100%',
    height: '100%',
  },
  galleryBottomOverlay: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  counterPill: {
    backgroundColor: 'rgba(11, 17, 14, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  counterText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  expandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(11, 17, 14, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  expandText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  thumbStrip: {
    gap: 8,
  },
  thumbBtn: {
    width: 72,
    height: 52,
    borderRadius: radius.sm,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    opacity: 0.7,
  },
  thumbBtnActive: {
    borderColor: colors.primary,
    opacity: 1,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  galleryFallback: {
    height: 220,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    gap: 4,
    padding: spacing.md,
  },
  fallbackBrand: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  fallbackSub: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  fallbackHint: {
    color: 'rgba(220, 231, 226, 0.8)',
    fontSize: 12,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: '#0B110E',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 34,
    paddingHorizontal: spacing.md,
  },
  lightboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  lightboxTitleWrap: {
    flex: 1,
  },
  lightboxTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  lightboxCounter: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  lightboxCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: spacing.md,
  },
  lightboxImg: {
    width: '100%',
    height: '100%',
  },
  lightboxNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  lightboxNavBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackCard: { backgroundColor: '#F0F6F3', marginBottom: spacing.md },
  feedbackText: { fontSize: 13, color: colors.primary, fontWeight: '600' },
  mainHeader: { marginBottom: spacing.md, gap: 4 },
  price: { fontSize: 22, fontWeight: '700', color: colors.primary },
  title: { ...typography.title, color: colors.textPrimary },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locText: { fontSize: 14, color: colors.textSecondary },
  publishedText: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  specCard: { marginBottom: spacing.md },
  sectionCard: { marginBottom: spacing.md },
  sectionTitle: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.xs },
  specGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  specCell: { minWidth: '45%' },
  specLabel: { ...typography.caption, color: colors.textMuted },
  specValue: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, textTransform: 'capitalize' },
  body: { ...typography.body, color: colors.textSecondary },
  amenitiesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  amenityTag: {
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  amenityText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  advHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  advLeft: { flex: 1 },
  advName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  advMeta: { fontSize: 12, color: colors.textSecondary, textTransform: 'capitalize' },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  verifiedText: { fontSize: 12, fontWeight: '600', color: colors.success },
  advLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm },
  advLinkText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  ctaStack: { gap: spacing.sm, marginBottom: spacing.xl },
  guesthouseStack: { gap: spacing.xs },
  guesthouseDisclaimer: {
    fontSize: 12,
    color: colors.warning,
    backgroundColor: '#FFFBEB',
    padding: 10,
    borderRadius: radius.sm,
  },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
  },
  reportText: { fontSize: 13, fontWeight: '600', color: colors.error },
  loadingText: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xl },
  emptyCard: { padding: spacing.lg, gap: spacing.md },
  modalSub: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs, textTransform: 'capitalize' },
  modalInput: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    paddingHorizontal: spacing.sm,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  modalTextarea: {
    minHeight: 96,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    padding: spacing.sm,
    textAlignVertical: 'top',
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  reasonStack: { gap: 6, marginBottom: spacing.sm },
  reasonBtn: {
    padding: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reasonBtnActive: { borderColor: colors.primary, backgroundColor: '#EEF5F1' },
  reasonText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  advModalBody: { gap: 6 },
  underOfferBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.sm,
    padding: 8,
    marginBottom: 4,
  },
  underOfferBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
  },
  priceMetaLine: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  disclaimerNote: {
    fontSize: 11,
    color: '#92400E',
    marginTop: spacing.sm,
    lineHeight: 16,
  },
  carouselSection: {
    marginBottom: spacing.lg,
    gap: spacing.xs,
  },
  carouselRow: {
    gap: spacing.sm,
  },
  reviewRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 3,
  },
  reviewAuthor: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  reviewTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  reviewReply: {
    fontSize: 12,
    color: colors.textPrimary,
    backgroundColor: '#F7F6F2',
    padding: 8,
    borderRadius: radius.sm,
    marginTop: 4,
  },
});
