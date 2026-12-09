import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  ImageBackground,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileLock2,
  Film,
  ImagePlus,
  LocateFixed,
  RefreshCw,
  Save,
  Star,
  Trash2,
  Upload,
} from 'lucide-react-native';
import { CAMEROON_CITIES, CAMEROON_REGIONS, formatMinorUnitsMoney } from '../../../shared/constants/cameroon';
import {
  ADVERTISER_ROLES,
  COMMERCIAL_FACILITIES,
  DOCUMENT_TYPE_META,
  LAND_DOCUMENTATION_TYPES,
  LEGAL_DISCLAIMER_EN,
  LEGAL_DISCLAIMER_FR,
  MEDIA_CONSTRAINTS,
  PHASE3_ADDITIONAL_AMENITIES,
  PROPERTY_CONDITIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
  WIZARD_STEPS,
  ZONING_TYPES,
} from '../../../shared/constants/marketplace';
import {
  computePricePerSqmMinorUnits,
  convertHectaresToSqm,
  convertSqmToHectares,
} from '../../../shared/validation/transactions';
import type {
  AdvertiserRole,
  AgencyMembershipOption,
  FurnishedStatus,
  LandDocumentation,
  ListingIntent,
  MarketplaceCategorySlug,
  PrivateDocumentType,
  PropertyCondition,
  PropertyDocumentRecord,
  RentalPeriod,
  WizardMediaItem,
  ZoningType,
} from '../../../shared/types/marketplace';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  RentcamInput,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { CATEGORY_CARD_IMAGES } from '../src/constants/visualAssets';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import {
  fetchOwnerDashboardData,
  fetchOwnerPropertyForEdit,
  fetchUserAgencies,
  saveMobileWizardDraft,
  submitOrSaveMobileProperty,
  uploadMobilePropertyMedia,
} from '../src/services/ownerListings';
import {
  deleteMobilePrivateDocument,
  fetchMobilePropertyDocuments,
  uploadMobilePrivateDocument,
} from '../src/services/transactions';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

const CATEGORY_CARDS: {
  slug: MarketplaceCategorySlug;
  cardId: keyof typeof CATEGORY_CARD_IMAGES;
  intent: ListingIntent;
  en: string;
  fr: string;
}[] = [
  { slug: 'residential-rent', cardId: 'rent-home', intent: 'rent', en: 'Houses & Apartments for Rent', fr: 'Location Maisons & Apparts' },
  { slug: 'guesthouse-short-stay', cardId: 'guesthouses', intent: 'short_stay', en: 'Guesthouses & Short Stays', fr: 'Maisons d’hotes & Sejours' },
  { slug: 'residential-buy', cardId: 'buy-house', intent: 'buy', en: 'Houses & Properties for Sale', fr: 'Maisons a Vendre' },
  { slug: 'land-buy', cardId: 'buy-land', intent: 'buy', en: 'Land for Sale', fr: 'Terrains a Vendre' },
  { slug: 'commercial-rent', cardId: 'commercial', intent: 'rent', en: 'Commercial Properties for Rent', fr: 'Locaux Pro a Louer' },
  { slug: 'commercial-buy', cardId: 'commercial', intent: 'buy', en: 'Commercial Properties for Sale', fr: 'Locaux Pro a Vendre' },
];

export default function SubmitListingWizardScreen() {
  const { draftId: draftIdParam, editPropertyId } = useLocalSearchParams<{
    draftId?: string;
    editPropertyId?: string;
  }>();
  const { user, profile, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();

  const [step, setStep] = useState(1);
  const [propertyId, setPropertyId] = useState<string | null>(editPropertyId ?? null);
  const [draftId, setDraftId] = useState<string | null>(draftIdParam ?? null);
  const [idempotencyKey] = useState(() => `rc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const [categorySlug, setCategorySlug] = useState<MarketplaceCategorySlug>('residential-rent');
  const [propertyType, setPropertyType] = useState('apartment');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [propertyCondition, setPropertyCondition] = useState<PropertyCondition>('good');
  const [bedrooms, setBedrooms] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [toilets, setToilets] = useState('');
  const [buildingSizeSqm, setBuildingSizeSqm] = useState('');
  const [landSizeSqm, setLandSizeSqm] = useState('');
  const [furnishedStatus, setFurnishedStatus] = useState<FurnishedStatus>('unfurnished');
  const [landDimensions, setLandDimensions] = useState('');
  const [zoningType, setZoningType] = useState<ZoningType | ''>('');
  const [landDocumentation, setLandDocumentation] = useState<LandDocumentation | ''>('');
  const [landHectares, setLandHectares] = useState('');
  const [roadAccess, setRoadAccess] = useState(false);
  const [electricityAvailable, setElectricityAvailable] = useState(false);
  const [waterAvailable, setWaterAvailable] = useState(false);
  const [yearBuilt, setYearBuilt] = useState('');
  const [readyForOccupation, setReadyForOccupation] = useState(true);
  const [isNegotiable, setIsNegotiable] = useState(false);
  const [pricePerPlotXaf, setPricePerPlotXaf] = useState('');
  const [commercialFloorAreaSqm, setCommercialFloorAreaSqm] = useState('');
  const [commercialParkingSpaces, setCommercialParkingSpaces] = useState('');
  const [commercialFloorsCount, setCommercialFloorsCount] = useState('1');
  const [commercialPermittedUsage, setCommercialPermittedUsage] = useState('');
  const [commercialAccessibility, setCommercialAccessibility] = useState('');
  const [commercialLoadingBay, setCommercialLoadingBay] = useState(false);
  const [commercialThreePhasePower, setCommercialThreePhasePower] = useState(false);
  const [commercialFacilities, setCommercialFacilities] = useState<string[]>([]);
  const [guesthouseMaxGuests, setGuesthouseMaxGuests] = useState('');
  const [guesthouseRoomsCount, setGuesthouseRoomsCount] = useState('');

  const [regionCode, setRegionCode] = useState(profile?.regionCode ?? 'CE');
  const [citySlug, setCitySlug] = useState(profile?.citySlug ?? 'yaounde');
  const [neighbourhood, setNeighbourhood] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  const [priceXaf, setPriceXaf] = useState('');
  const [rentalPeriod, setRentalPeriod] = useState<RentalPeriod>('monthly');

  const [media, setMedia] = useState<WizardMediaItem[]>([]);
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [privateDocs, setPrivateDocs] = useState<PropertyDocumentRecord[]>([]);
  const [docType, setDocType] = useState<PrivateDocumentType>('titre_foncier_scan');
  const [docTitle, setDocTitle] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const [amenities, setAmenities] = useState<string[]>([]);
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [advertiserRole, setAdvertiserRole] = useState<AdvertiserRole>('individual_owner');
  const [agencies, setAgencies] = useState<AgencyMembershipOption[]>([]);
  const [agencyId, setAgencyId] = useState<string | null>(null);
  const [assignedAgentUserId, setAssignedAgentUserId] = useState<string | null>(null);

  const [loadingInit, setLoadingInit] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    id: string;
    requiresReapproval?: boolean;
  } | null>(null);

  const categoryMeta = CATEGORY_CARDS.find((c) => c.slug === categorySlug)!;
  const isLand = categorySlug === 'land-buy';
  const isCommercial = categorySlug === 'commercial-rent' || categorySlug === 'commercial-buy';
  const isSale =
    categorySlug === 'residential-buy' ||
    categorySlug === 'land-buy' ||
    categorySlug === 'commercial-buy';
  const subcategories = PROPERTY_SUBCATEGORIES_BY_CATEGORY[categorySlug];
  const citiesInRegion = useMemo(
    () => CAMEROON_CITIES.filter((c) => c.regionCode === regionCode),
    [regionCode],
  );
  const selectedAgency = useMemo(
    () => agencies.find((a) => a.id === agencyId) ?? null,
    [agencies, agencyId],
  );
  const livePricePerSqm = useMemo(() => {
    const parsedPrice = Number.parseInt(priceXaf, 10);
    const areaSqm = isLand
      ? Number.parseFloat(landSizeSqm)
      : isCommercial
        ? Number.parseFloat(commercialFloorAreaSqm) || Number.parseFloat(buildingSizeSqm)
        : Number.parseFloat(buildingSizeSqm) || Number.parseFloat(landSizeSqm);
    return computePricePerSqmMinorUnits(parsedPrice, Number.isFinite(areaSqm) ? areaSqm : null);
  }, [priceXaf, isLand, isCommercial, landSizeSqm, commercialFloorAreaSqm, buildingSizeSqm]);

  // Load agencies + optional draft or property for editing
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setLoadingInit(true);

    (async () => {
      const userAgencies = await fetchUserAgencies(user.id);
      if (!active) return;
      setAgencies(userAgencies);

      if (editPropertyId) {
        const [res, docsRes] = await Promise.all([
          fetchOwnerPropertyForEdit(editPropertyId),
          fetchMobilePropertyDocuments(editPropertyId),
        ]);
        if (active && docsRes.documents) {
          setPrivateDocs(docsRes.documents);
        }
        if (active && res.listing) {
          const p = res.listing;
          setPropertyId(p.id);
          setCategorySlug(p.categorySlug);
          setPropertyType(p.propertyType);
          setTitle(p.title);
          setDescription(p.description);
          setPropertyCondition(p.propertyCondition ?? 'good');
          setBedrooms(p.bedrooms !== null ? String(p.bedrooms) : '');
          setBathrooms(p.bathrooms !== null ? String(p.bathrooms) : '');
          setToilets(p.toilets !== null ? String(p.toilets) : '');
          setBuildingSizeSqm(p.buildingSizeSqm !== null ? String(p.buildingSizeSqm) : '');
          const resolvedLandSqm = p.landSpec?.plotSizeSqm ?? p.landSizeSqm;
          setLandSizeSqm(resolvedLandSqm !== null ? String(resolvedLandSqm) : '');
          const ha = convertSqmToHectares(resolvedLandSqm);
          setLandHectares(ha !== null ? String(ha) : '');
          setFurnishedStatus(p.furnishedStatus);
          setLandDimensions(p.landSpec?.dimensionsLabel ?? p.landDimensions ?? '');
          setZoningType(p.landSpec?.zoningClassification ?? p.zoningType ?? '');
          setLandDocumentation(p.landSpec?.titleStatus ?? p.landDocumentation ?? '');
          setRoadAccess(Boolean(p.landSpec?.roadAccess));
          setElectricityAvailable(Boolean(p.landSpec?.electricityAvailable));
          setWaterAvailable(Boolean(p.landSpec?.waterAvailable));
          setPricePerPlotXaf(
            p.landSpec?.pricePerPlotMinorUnits ? String(p.landSpec.pricePerPlotMinorUnits) : '',
          );
          setIsNegotiable(Boolean(p.isNegotiable ?? p.saleDetails?.isNegotiable ?? p.landSpec?.isNegotiable));
          setReadyForOccupation(p.readyForOccupation ?? p.saleDetails?.readyForOccupation ?? true);
          setYearBuilt(p.saleDetails?.yearBuilt ? String(p.saleDetails.yearBuilt) : '');
          if (p.commercialSpec) {
            setCommercialFloorAreaSqm(
              p.commercialSpec.floorAreaSqm !== null ? String(p.commercialSpec.floorAreaSqm) : '',
            );
            setCommercialParkingSpaces(String(p.commercialSpec.parkingSpaces ?? 0));
            setCommercialFloorsCount(String(p.commercialSpec.floorsCount ?? 1));
            setCommercialPermittedUsage(p.commercialSpec.permittedUsage ?? '');
            setCommercialAccessibility(p.commercialSpec.accessibilityNotes ?? '');
            setCommercialLoadingBay(Boolean(p.commercialSpec.loadingBay));
            setCommercialThreePhasePower(Boolean(p.commercialSpec.threePhasePower));
            setCommercialFacilities(p.commercialSpec.facilities ?? []);
          }
          setGuesthouseMaxGuests(p.guesthouseMaxGuests !== null ? String(p.guesthouseMaxGuests) : '');
          setGuesthouseRoomsCount(p.guesthouseRoomsCount !== null ? String(p.guesthouseRoomsCount) : '');
          setRegionCode(p.regionCode);
          setCitySlug(p.citySlug);
          setNeighbourhood(p.neighbourhood ?? '');
          setAddress(p.address ?? '');
          setLatitude(p.latitude !== null ? String(p.latitude) : '');
          setLongitude(p.longitude !== null ? String(p.longitude) : '');
          setPriceXaf(String(p.priceMinorUnits));
          setRentalPeriod(p.rentalPeriod ?? 'monthly');
          setAmenities(p.amenities);
          setAdditionalNotes(p.additionalNotes ?? '');
          setAdvertiserRole(p.advertiserRole ?? 'individual_owner');
          setAgencyId(p.agencyId);
          setAssignedAgentUserId(p.assignedAgentUserId ?? null);
          setMedia(
            p.images.map((img, idx) => ({
              localId: img.id || `img-${idx}`,
              mediaType: img.mediaType ?? 'image',
              storageBucket: img.storageBucket ?? 'property-images',
              storagePath: img.storagePath,
              previewUrl: img.publicUrl,
              mimeType: img.mimeType ?? 'image/jpeg',
              fileSizeBytes: img.fileSizeBytes ?? 1024,
              width: img.width ?? null,
              height: img.height ?? null,
              durationSeconds: img.durationSeconds ?? null,
              isCover: img.isCover,
              sortOrder: idx,
              caption: img.caption ?? undefined,
              uploadStatus: 'uploaded',
              progressPct: 100,
            })),
          );
        }
      } else if (draftIdParam) {
        const dash = await fetchOwnerDashboardData(user.id);
        const found = dash.data?.drafts.find((d) => d.id === draftIdParam);
        if (active && found) {
          setDraftId(found.id);
          if (found.propertyId) {
            setPropertyId(found.propertyId);
            const docsRes = await fetchMobilePropertyDocuments(found.propertyId);
            if (active && docsRes.documents) setPrivateDocs(docsRes.documents);
          }
          const pl = found.draftPayload;
          if (pl.categorySlug) setCategorySlug(pl.categorySlug);
          if (pl.propertyType) setPropertyType(pl.propertyType);
          if (pl.title) setTitle(pl.title);
          if (pl.description) setDescription(pl.description);
          if (pl.propertyCondition) setPropertyCondition(pl.propertyCondition);
          if (pl.bedrooms !== undefined && pl.bedrooms !== null) setBedrooms(String(pl.bedrooms));
          if (pl.bathrooms !== undefined && pl.bathrooms !== null) setBathrooms(String(pl.bathrooms));
          if (pl.toilets !== undefined && pl.toilets !== null) setToilets(String(pl.toilets));
          if (pl.buildingSizeSqm !== undefined && pl.buildingSizeSqm !== null) setBuildingSizeSqm(String(pl.buildingSizeSqm));
          if (pl.landSizeSqm !== undefined && pl.landSizeSqm !== null) {
            setLandSizeSqm(String(pl.landSizeSqm));
            const ha = convertSqmToHectares(pl.landSizeSqm);
            if (ha !== null) setLandHectares(String(ha));
          }
          if (pl.furnishedStatus) setFurnishedStatus(pl.furnishedStatus);
          if (pl.landDimensions) setLandDimensions(pl.landDimensions);
          if (pl.zoningType) setZoningType(pl.zoningType);
          if (pl.landDocumentation) setLandDocumentation(pl.landDocumentation);
          if (pl.isNegotiable !== undefined) setIsNegotiable(Boolean(pl.isNegotiable));
          if (pl.readyForOccupation !== undefined && pl.readyForOccupation !== null) {
            setReadyForOccupation(Boolean(pl.readyForOccupation));
          }
          if (pl.yearBuilt !== undefined && pl.yearBuilt !== null) setYearBuilt(String(pl.yearBuilt));
          if (pl.roadAccess !== undefined) setRoadAccess(Boolean(pl.roadAccess));
          if (pl.electricityAvailable !== undefined) setElectricityAvailable(Boolean(pl.electricityAvailable));
          if (pl.waterAvailable !== undefined) setWaterAvailable(Boolean(pl.waterAvailable));
          if (pl.pricePerPlotMinorUnits !== undefined && pl.pricePerPlotMinorUnits !== null) {
            setPricePerPlotXaf(String(pl.pricePerPlotMinorUnits));
          }
          if (pl.commercialFloorAreaSqm !== undefined && pl.commercialFloorAreaSqm !== null) {
            setCommercialFloorAreaSqm(String(pl.commercialFloorAreaSqm));
          }
          if (pl.commercialParkingSpaces !== undefined && pl.commercialParkingSpaces !== null) {
            setCommercialParkingSpaces(String(pl.commercialParkingSpaces));
          }
          if (pl.commercialFloorsCount !== undefined && pl.commercialFloorsCount !== null) {
            setCommercialFloorsCount(String(pl.commercialFloorsCount));
          }
          if (pl.commercialPermittedUsage) setCommercialPermittedUsage(pl.commercialPermittedUsage);
          if (pl.commercialAccessibility) setCommercialAccessibility(pl.commercialAccessibility);
          if (pl.commercialLoadingBay !== undefined) setCommercialLoadingBay(Boolean(pl.commercialLoadingBay));
          if (pl.commercialThreePhasePower !== undefined) {
            setCommercialThreePhasePower(Boolean(pl.commercialThreePhasePower));
          }
          if (Array.isArray(pl.commercialFacilities)) setCommercialFacilities(pl.commercialFacilities);
          if (pl.guesthouseMaxGuests !== undefined && pl.guesthouseMaxGuests !== null) setGuesthouseMaxGuests(String(pl.guesthouseMaxGuests));
          if (pl.guesthouseRoomsCount !== undefined && pl.guesthouseRoomsCount !== null) setGuesthouseRoomsCount(String(pl.guesthouseRoomsCount));
          if (pl.regionCode) setRegionCode(pl.regionCode);
          if (pl.citySlug) setCitySlug(pl.citySlug);
          if (pl.neighbourhood) setNeighbourhood(pl.neighbourhood);
          if (pl.address) setAddress(pl.address);
          if (pl.priceMinorUnits) setPriceXaf(String(pl.priceMinorUnits));
          if (pl.rentalPeriod) setRentalPeriod(pl.rentalPeriod);
          if (Array.isArray(pl.amenities)) setAmenities(pl.amenities);
          if (pl.additionalNotes) setAdditionalNotes(pl.additionalNotes);
          if (pl.advertiserRole) setAdvertiserRole(pl.advertiserRole);
          if (pl.agencyId !== undefined) setAgencyId(pl.agencyId);
          if (pl.assignedAgentUserId !== undefined) setAssignedAgentUserId(pl.assignedAgentUserId);
          if (Array.isArray(pl.media)) setMedia(pl.media);
          setStep(Math.min(Math.max(found.wizardStep, 1), 9));
        }
      }
      if (active) setLoadingInit(false);
    })();

    return () => {
      active = false;
    };
  }, [draftIdParam, editPropertyId, user?.id]);

  // Unauthenticated gate -> redirect straight to auth and return to /submit-listing
  if (!user) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <View style={styles.headerRow}>
            <Pressable onPress={() => router.back()} style={styles.circleBtn}>
              <ArrowLeft size={18} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.headerTitle}>{t.owner.listYourProperty}</Text>
          </View>
          <RentcamCard style={styles.gateCard}>
            <Text style={styles.gateTitle}>{t.owner.listYourProperty}</Text>
            <Text style={styles.gateBody}>
              Sign in or create an account to submit residential, guesthouse, land, or commercial listings. You will be taken directly back into the 9-step submission wizard after authentication.
            </Text>
            <RentcamButton
              label={t.auth.signInCta}
              onPress={() => {
                setPostAuthRedirect('/submit-listing');
                router.replace({ pathname: '/(auth)/login', params: { redirect: '/submit-listing' } });
              }}
            />
            <RentcamButton
              label={t.auth.registerCta}
              variant="secondary"
              onPress={() => {
                setPostAuthRedirect('/submit-listing');
                router.replace({ pathname: '/(auth)/register', params: { redirect: '/submit-listing' } });
              }}
            />
          </RentcamCard>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  if (submittedResult) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <RentcamCard style={styles.successCard}>
            <View style={styles.successIconWrap}>
              <CheckCircle2 size={32} color={colors.success} />
            </View>
            <Text style={styles.gateTitle}>
              {submittedResult.requiresReapproval
                ? 'Updated Listing Sent for Re-Approval'
                : 'Listing Submitted for Approval'}
            </Text>
            <Text style={styles.gateBody}>
              {t.owner.adminReviewNotice}
            </Text>
            <RentcamButton
              label={t.owner.dashboardTitle}
              onPress={() => router.replace('/owner-dashboard')}
            />
            <RentcamButton
              label="Back to Home"
              variant="secondary"
              onPress={() => router.replace('/(tabs)')}
            />
          </RentcamCard>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  const buildPayload = (saveAsDraft: boolean) => ({
    propertyId,
    draftId,
    saveAsDraft,
    wizardStep: step,
    categorySlug,
    propertyType,
    listingType: categoryMeta.intent,
    title: title.trim() || (saveAsDraft ? 'Untitled property draft' : ''),
    description:
      description.trim() ||
      (saveAsDraft ? 'Draft listing created in RENTCAM wizard.' : ''),
    propertyCondition,
    bedrooms: bedrooms ? Number.parseInt(bedrooms, 10) : null,
    bathrooms: bathrooms ? Number.parseInt(bathrooms, 10) : null,
    toilets: toilets ? Number.parseInt(toilets, 10) : null,
    buildingSizeSqm: buildingSizeSqm ? Number.parseFloat(buildingSizeSqm) : null,
    landSizeSqm: landSizeSqm ? Number.parseFloat(landSizeSqm) : null,
    furnishedStatus: categorySlug === 'land-buy' ? 'not_applicable' : furnishedStatus,
    landDimensions: landDimensions.trim() || undefined,
    zoningType: zoningType || null,
    landDocumentation: landDocumentation || null,
    isNegotiable,
    readyForOccupation: categorySlug === 'land-buy' ? null : readyForOccupation,
    yearBuilt: yearBuilt ? Number.parseInt(yearBuilt, 10) : null,
    roadAccess,
    electricityAvailable,
    waterAvailable,
    pricePerPlotMinorUnits: pricePerPlotXaf ? Number.parseInt(pricePerPlotXaf, 10) : null,
    commercialFloorAreaSqm: commercialFloorAreaSqm ? Number.parseFloat(commercialFloorAreaSqm) : null,
    commercialParkingSpaces: commercialParkingSpaces ? Number.parseInt(commercialParkingSpaces, 10) : null,
    commercialFloorsCount: commercialFloorsCount ? Number.parseInt(commercialFloorsCount, 10) : null,
    commercialAccessibility: commercialAccessibility.trim() || undefined,
    commercialPermittedUsage: commercialPermittedUsage.trim() || undefined,
    commercialFacilities,
    commercialLoadingBay,
    commercialThreePhasePower,
    guesthouseMaxGuests: guesthouseMaxGuests ? Number.parseInt(guesthouseMaxGuests, 10) : null,
    guesthouseRoomsCount: guesthouseRoomsCount ? Number.parseInt(guesthouseRoomsCount, 10) : null,
    countryCode: 'CM',
    regionCode,
    citySlug,
    neighbourhood: neighbourhood.trim() || undefined,
    address: address.trim() || undefined,
    latitude: latitude ? Number.parseFloat(latitude) : null,
    longitude: longitude ? Number.parseFloat(longitude) : null,
    priceMinorUnits: priceXaf ? Number.parseInt(priceXaf, 10) : saveAsDraft ? 1000 : 0,
    currency: 'XAF',
    rentalPeriod: categoryMeta.intent === 'buy' ? null : rentalPeriod,
    amenities,
    additionalNotes: additionalNotes.trim() || undefined,
    advertiserRole,
    agencyId: advertiserRole === 'agency_representative' ? agencyId : agencyId,
    assignedAgentUserId,
    media: media
      .filter((m) => m.uploadStatus === 'uploaded' && m.storagePath)
      .map((m, idx) => ({
        mediaType: m.mediaType,
        storageBucket: m.storageBucket,
        storagePath: m.storagePath,
        mimeType: m.mimeType,
        fileSizeBytes: m.fileSizeBytes,
        width: m.width ?? null,
        height: m.height ?? null,
        durationSeconds: m.durationSeconds ?? null,
        isCover: m.isCover,
        sortOrder: idx,
        caption: m.caption,
      })),
    imageUrls: [],
    idempotencyKey,
  });

  const handleSaveDraft = async () => {
    setError(null);
    setNotice(null);
    setSavingDraft(true);
    const res = await saveMobileWizardDraft(user.id, {
      draftId,
      propertyId,
      agencyId,
      categorySlug,
      wizardStep: step,
      titlePreview: title.trim() || 'Untitled draft',
      draftPayload: buildPayload(true),
    });
    setSavingDraft(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.draft?.id) setDraftId(res.draft.id);
    setNotice(
      language === 'fr'
        ? 'Brouillon enregistre. Vous pouvez reprendre plus tard.'
        : 'Draft saved. You can resume anytime from Owner Dashboard.',
    );
  };

  const validateCurrentStep = (): boolean => {
    setError(null);
    if (step === 3) {
      if (title.trim().length < 5) {
        setError('Enter a listing title of at least 5 characters.');
        return false;
      }
      if (description.trim().length < 20) {
        setError('Enter a property description of at least 20 characters.');
        return false;
      }
      if (categorySlug === 'land-buy' && (!landSizeSqm || Number(landSizeSqm) <= 0)) {
        setError('Land size in m² is required for land listings.');
        return false;
      }
    }
    if (step === 5) {
      const parsed = Number.parseInt(priceXaf, 10);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setError('Enter a positive integer price in XAF (FCFA).');
        return false;
      }
    }
    if (step === 8 && advertiserRole === 'agency_representative' && !agencyId) {
      setError('Select the verified agency you represent, or pick another advertiser role.');
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (!validateCurrentStep()) return;
    setStep((s) => Math.min(9, s + 1));
  };

  const handleBack = () => {
    setError(null);
    if (step === 1) {
      router.back();
    } else {
      setStep((s) => Math.max(1, s - 1));
    }
  };

  const handleWebPickMedia = (mediaType: 'image' | 'video') => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setNotice('Use the image/video URL field below or pick from device library in native Expo build.');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = mediaType === 'image';
    input.accept =
      mediaType === 'image'
        ? MEDIA_CONSTRAINTS.allowedImageMimeTypes.join(',')
        : MEDIA_CONSTRAINTS.allowedVideoMimeTypes.join(',');
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;
      setError(null);
      setUploadingMedia(true);
      let targetPropertyId = propertyId;
      if (!targetPropertyId) {
        const draftRes = await submitOrSaveMobileProperty(user.id, {
          ...buildPayload(true),
          saveAsDraft: true,
        });
        if (draftRes.error || !draftRes.id) {
          setError(draftRes.error ?? 'Save basic draft details before uploading media.');
          setUploadingMedia(false);
          return;
        }
        targetPropertyId = draftRes.id;
        setPropertyId(targetPropertyId);
      }
      for (const file of files) {
        const res = await uploadMobilePropertyMedia(
          user.id,
          targetPropertyId,
          {
            file,
            name: file.name,
            mimeType: file.type || (mediaType === 'image' ? 'image/jpeg' : 'video/mp4'),
            mediaType,
          },
          media.length,
          media.every((m) => !m.isCover) && mediaType === 'image',
        );
        if (res.error) {
          setError(res.error);
        } else if (res.item) {
          setMedia((prev) => [...prev, res.item!]);
        }
      }
      setUploadingMedia(false);
    };
    input.click();
  };

  const handleWebPickDocument = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      setNotice('Private document upload uses the browser file picker or native document library.');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = MEDIA_CONSTRAINTS.allowedDocumentMimeTypes.join(',');
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setError(null);
      setNotice(null);
      setUploadingDoc(true);
      let targetPropertyId = propertyId;
      if (!targetPropertyId) {
        const draftRes = await submitOrSaveMobileProperty(user.id, {
          ...buildPayload(true),
          saveAsDraft: true,
        });
        if (draftRes.error || !draftRes.id) {
          setError(draftRes.error ?? 'Save basic draft details before uploading documents.');
          setUploadingDoc(false);
          return;
        }
        targetPropertyId = draftRes.id;
        setPropertyId(targetPropertyId);
      }
      const label = docTitle.trim() || file.name.replace(/\.[^.]+$/, '');
      const res = await uploadMobilePrivateDocument(user.id, targetPropertyId, {
        documentType: docType,
        title: label,
        file,
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        fileSizeBytes: file.size,
      });
      setUploadingDoc(false);
      if (res.error || !res.document) {
        setError(res.error ?? 'Document upload failed.');
        return;
      }
      setPrivateDocs((prev) => [res.document!, ...prev]);
      setDocTitle('');
      setNotice(
        language === 'fr'
          ? 'Document prive ajoute pour verification administrateur.'
          : 'Private supporting document uploaded for admin verification.',
      );
    };
    input.click();
  };

  const handleDeletePrivateDoc = async (documentId: string) => {
    const res = await deleteMobilePrivateDocument(documentId);
    if (res.error) {
      setError(res.error);
      return;
    }
    setPrivateDocs((prev) => prev.filter((d) => d.id !== documentId));
  };

  const handleAddExternalMediaUrl = () => {
    const clean = fallbackUrl.trim();
    if (!/^https?:\/\//i.test(clean)) {
      setError('Enter a valid https:// URL for the photo.');
      return;
    }
    setError(null);
    setMedia((prev) => [
      ...prev,
      {
        localId: `url-${Date.now()}`,
        mediaType: 'image',
        storageBucket: 'property-images',
        storagePath: clean,
        previewUrl: clean,
        mimeType: 'image/jpeg',
        fileSizeBytes: 120_000,
        isCover: prev.every((m) => !m.isCover),
        sortOrder: prev.length,
        uploadStatus: 'uploaded',
        progressPct: 100,
      },
    ]);
    setFallbackUrl('');
  };

  const handleUseGps = () => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLatitude(pos.coords.latitude.toFixed(6));
          setLongitude(pos.coords.longitude.toFixed(6));
          setNotice('Coordinates captured. You can refine manually anytime.');
        },
        () => setError('Location permission denied or unavailable. Enter coordinates manually or leave blank.'),
      );
    } else {
      setNotice('Enter optional GPS coordinates manually if available.');
    }
  };

  const handleSubmitFinal = async () => {
    setError(null);
    setSubmitting(true);
    const res = await submitOrSaveMobileProperty(user.id, buildPayload(false));
    setSubmitting(false);
    if (res.error || !res.id) {
      setError(res.error ?? 'Unable to submit listing.');
      return;
    }
    setSubmittedResult({ id: res.id, requiresReapproval: res.requiresReapproval });
  };

  const currentStepMeta = WIZARD_STEPS[step - 1];

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        {/* Top Bar */}
        <View style={styles.headerRow}>
          <Pressable onPress={handleBack} style={styles.circleBtn} accessibilityLabel="Back">
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerEyebrow}>
              Step {step} / 9 · {language === 'fr' ? currentStepMeta.titleFr : currentStepMeta.titleEn}
            </Text>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {propertyId ? 'Edit Listing' : t.owner.listYourProperty}
            </Text>
          </View>
          <Pressable
            onPress={handleSaveDraft}
            disabled={savingDraft}
            style={styles.draftBtn}
            accessibilityRole="button"
          >
            <Save size={14} color={colors.primary} />
            <Text style={styles.draftBtnText}>{savingDraft ? '...' : 'Draft'}</Text>
          </Pressable>
        </View>

        {/* Progress Bar */}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${(step / 9) * 100}%` }]} />
        </View>

        {loadingInit ? (
          <RentcamCard style={styles.sectionCard}>
            <Text style={styles.bodyText}>Loading saved listing details...</Text>
          </RentcamCard>
        ) : null}

        {notice ? (
          <RentcamCard style={styles.noticeCard}>
            <Text style={styles.noticeText}>{notice}</Text>
          </RentcamCard>
        ) : null}

        {/* STEP 1: CATEGORY */}
        {step === 1 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.stepSubtitle}>
              {language === 'fr' ? currentStepMeta.subtitleFr : currentStepMeta.subtitleEn}
            </Text>
            <View style={styles.catGrid}>
              {CATEGORY_CARDS.map((cat) => {
                const active = categorySlug === cat.slug;
                return (
                  <Pressable
                    key={cat.slug}
                    onPress={() => {
                      setCategorySlug(cat.slug);
                      setPropertyType(PROPERTY_SUBCATEGORIES_BY_CATEGORY[cat.slug][0].slug);
                    }}
                    style={[styles.catCard, active && styles.catCardActive]}
                  >
                    <ImageBackground
                      source={CATEGORY_CARD_IMAGES[cat.cardId]}
                      style={styles.catBg}
                      imageStyle={{ borderRadius: radius.md }}
                      resizeMode="cover"
                    >
                      <View style={styles.catScrim} />
                      <View style={styles.catCheckRow}>
                        {active ? (
                          <View style={styles.catBadge}>
                            <Check size={12} color="#FFFFFF" />
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.catLabel}>
                        {language === 'fr' ? cat.fr : cat.en}
                      </Text>
                    </ImageBackground>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* STEP 2: PROPERTY TYPE */}
        {step === 2 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.stepSubtitle}>
              {language === 'fr' ? currentStepMeta.subtitleFr : currentStepMeta.subtitleEn}
            </Text>
            <View style={styles.optionList}>
              {subcategories.map((sub) => {
                const active = propertyType === sub.slug;
                return (
                  <Pressable
                    key={sub.slug}
                    onPress={() => setPropertyType(sub.slug)}
                    style={[styles.selectRow, active && styles.selectRowActive]}
                  >
                    <Text style={[styles.selectRowText, active && styles.selectRowTextActive]}>
                      {language === 'fr' ? sub.nameFr : sub.nameEn}
                    </Text>
                    {active ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* STEP 3: CATEGORY-DYNAMIC INFO */}
        {step === 3 ? (
          <View style={styles.stepWrap}>
            <RentcamInput
              label="Listing Title *"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Modern 3-Bedroom Apartment in Bastos"
            />
            <RentcamInput
              label="Description * (min 20 characters)"
              value={description}
              onChangeText={setDescription}
              multiline
              placeholder="Layout, neighbourhood landmarks, road access, water/ENEO setup..."
            />

            {categorySlug !== 'land-buy' ? (
              <>
                <Text style={styles.fieldLabel}>Property Condition</Text>
                <View style={styles.chipRow}>
                  {PROPERTY_CONDITIONS.map((cond) => (
                    <Pressable
                      key={cond.value}
                      onPress={() => setPropertyCondition(cond.value)}
                      style={[styles.chip, propertyCondition === cond.value && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          propertyCondition === cond.value && styles.chipTextActive,
                        ]}
                      >
                        {language === 'fr' ? cond.labelFr : cond.labelEn}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            {(categorySlug === 'residential-rent' ||
              categorySlug === 'residential-buy' ||
              categorySlug === 'guesthouse-short-stay') ? (
              <View style={styles.twoCol}>
                <View style={styles.half}>
                  <RentcamInput label="Bedrooms" value={bedrooms} onChangeText={setBedrooms} keyboardType="numeric" />
                </View>
                <View style={styles.half}>
                  <RentcamInput label="Bathrooms" value={bathrooms} onChangeText={setBathrooms} keyboardType="numeric" />
                </View>
              </View>
            ) : null}

            {categorySlug !== 'land-buy' ? (
              <View style={styles.twoCol}>
                <View style={styles.half}>
                  <RentcamInput label="Toilets" value={toilets} onChangeText={setToilets} keyboardType="numeric" />
                </View>
                <View style={styles.half}>
                  <RentcamInput label="Building Area (m²)" value={buildingSizeSqm} onChangeText={setBuildingSizeSqm} keyboardType="numeric" />
                </View>
              </View>
            ) : null}

            {categorySlug === 'guesthouse-short-stay' ? (
              <View style={styles.twoCol}>
                <View style={styles.half}>
                  <RentcamInput label="Max Guests" value={guesthouseMaxGuests} onChangeText={setGuesthouseMaxGuests} keyboardType="numeric" />
                </View>
                <View style={styles.half}>
                  <RentcamInput label="Guest Rooms" value={guesthouseRoomsCount} onChangeText={setGuesthouseRoomsCount} keyboardType="numeric" />
                </View>
              </View>
            ) : null}

            {categorySlug === 'residential-buy' ? (
              <RentcamCard style={styles.specCard}>
                <Text style={styles.specTitle}>Residential Sale Details</Text>
                <View style={styles.twoCol}>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Land Area (m², optional)"
                      value={landSizeSqm}
                      onChangeText={(txt) => {
                        setLandSizeSqm(txt);
                        const parsed = Number.parseFloat(txt);
                        const ha = convertSqmToHectares(parsed);
                        setLandHectares(ha !== null ? String(ha) : '');
                      }}
                      keyboardType="numeric"
                      placeholder="e.g. 500"
                    />
                  </View>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Year Built (optional)"
                      value={yearBuilt}
                      onChangeText={(txt) => setYearBuilt(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="e.g. 2023"
                    />
                  </View>
                </View>

                <Pressable
                  onPress={() => setReadyForOccupation((v) => !v)}
                  style={[styles.toggleRow, readyForOccupation && styles.toggleRowActive]}
                >
                  <Text style={styles.toggleRowText}>
                    {readyForOccupation
                      ? 'Completed & Ready for Immediate Occupation'
                      : 'Not Yet Ready (Under Construction / Renovation)'}
                  </Text>
                  <Check size={16} color={readyForOccupation ? colors.primary : colors.textMuted} />
                </Pressable>

                <Text style={styles.fieldLabel}>Title / Ownership Claim (Seller Declared)</Text>
                <View style={styles.chipRow}>
                  {LAND_DOCUMENTATION_TYPES.map((doc) => (
                    <Pressable
                      key={doc.value}
                      onPress={() => setLandDocumentation(landDocumentation === doc.value ? '' : doc.value)}
                      style={[styles.chip, landDocumentation === doc.value && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          landDocumentation === doc.value && styles.chipTextActive,
                        ]}
                      >
                        {language === 'fr' ? doc.labelFr : doc.labelEn}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </RentcamCard>
            ) : null}

            {isCommercial ? (
              <RentcamCard style={styles.specCard}>
                <Text style={styles.specTitle}>
                  Commercial Specifications ({categorySlug === 'commercial-buy' ? 'For Sale' : 'For Rent'})
                </Text>
                <View style={styles.twoCol}>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Commercial Floor Area (m²)"
                      value={commercialFloorAreaSqm}
                      onChangeText={setCommercialFloorAreaSqm}
                      keyboardType="numeric"
                      placeholder="e.g. 240"
                    />
                  </View>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Floors Count"
                      value={commercialFloorsCount}
                      onChangeText={(txt) => setCommercialFloorsCount(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                    />
                  </View>
                </View>
                <View style={styles.twoCol}>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Parking Spaces"
                      value={commercialParkingSpaces}
                      onChangeText={(txt) => setCommercialParkingSpaces(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="e.g. 8"
                    />
                  </View>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Land Area (m², optional)"
                      value={landSizeSqm}
                      onChangeText={(txt) => {
                        setLandSizeSqm(txt);
                        const ha = convertSqmToHectares(Number.parseFloat(txt));
                        setLandHectares(ha !== null ? String(ha) : '');
                      }}
                      keyboardType="numeric"
                      placeholder="e.g. 800"
                    />
                  </View>
                </View>
                <RentcamInput
                  label="Permitted Business Usage"
                  value={commercialPermittedUsage}
                  onChangeText={setCommercialPermittedUsage}
                  placeholder="e.g. Retail showroom, offices, medical clinic, logistics..."
                />
                <RentcamInput
                  label="Accessibility & Street Frontage"
                  value={commercialAccessibility}
                  onChangeText={setCommercialAccessibility}
                  placeholder="e.g. Ground-floor boulevard frontage, 40ft container access"
                />
                <View style={styles.chipRow}>
                  <Pressable
                    onPress={() => setCommercialLoadingBay((v) => !v)}
                    style={[styles.chip, commercialLoadingBay && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, commercialLoadingBay && styles.chipTextActive]}>
                      Loading Bay / Truck Dock
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCommercialThreePhasePower((v) => !v)}
                    style={[styles.chip, commercialThreePhasePower && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, commercialThreePhasePower && styles.chipTextActive]}>
                      3-Phase Industrial ENEO Power
                    </Text>
                  </Pressable>
                </View>

                <Text style={styles.fieldLabel}>Commercial Facilities</Text>
                <View style={styles.chipRow}>
                  {COMMERCIAL_FACILITIES.map((fac) => {
                    const active = commercialFacilities.includes(fac.slug);
                    return (
                      <Pressable
                        key={fac.slug}
                        onPress={() =>
                          setCommercialFacilities((prev) =>
                            prev.includes(fac.slug)
                              ? prev.filter((s) => s !== fac.slug)
                              : [...prev, fac.slug],
                          )
                        }
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {language === 'fr' ? fac.labelFr : fac.labelEn}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </RentcamCard>
            ) : null}

            {categorySlug === 'land-buy' ? (
              <>
                <View style={styles.twoCol}>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Land Size (m²) *"
                      value={landSizeSqm}
                      onChangeText={(txt) => {
                        setLandSizeSqm(txt);
                        const ha = convertSqmToHectares(Number.parseFloat(txt));
                        setLandHectares(ha !== null ? String(ha) : '');
                      }}
                      keyboardType="numeric"
                      placeholder="e.g. 500"
                    />
                  </View>
                  <View style={styles.half}>
                    <RentcamInput
                      label="Hectares (ha · synced)"
                      value={landHectares}
                      onChangeText={(txt) => {
                        setLandHectares(txt);
                        const sqm = convertHectaresToSqm(Number.parseFloat(txt));
                        setLandSizeSqm(sqm !== null ? String(sqm) : '');
                      }}
                      keyboardType="numeric"
                      placeholder="e.g. 0.0500"
                    />
                  </View>
                </View>
                <RentcamInput
                  label="Dimensions (e.g. 20m x 25m)"
                  value={landDimensions}
                  onChangeText={setLandDimensions}
                />
                <Text style={styles.fieldLabel}>Zoning Type</Text>
                <View style={styles.chipRow}>
                  {ZONING_TYPES.map((z) => (
                    <Pressable
                      key={z.value}
                      onPress={() => setZoningType(z.value)}
                      style={[styles.chip, zoningType === z.value && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, zoningType === z.value && styles.chipTextActive]}>
                        {language === 'fr' ? z.labelFr : z.labelEn}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>Land Documentation / Title (Seller Declared)</Text>
                <View style={styles.chipRow}>
                  {LAND_DOCUMENTATION_TYPES.map((doc) => (
                    <Pressable
                      key={doc.value}
                      onPress={() => setLandDocumentation(doc.value)}
                      style={[styles.chip, landDocumentation === doc.value && styles.chipActive]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          landDocumentation === doc.value && styles.chipTextActive,
                        ]}
                      >
                        {language === 'fr' ? doc.labelFr : doc.labelEn}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>Access & Site Utilities</Text>
                <View style={styles.chipRow}>
                  <Pressable
                    onPress={() => setRoadAccess((v) => !v)}
                    style={[styles.chip, roadAccess && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, roadAccess && styles.chipTextActive]}>
                      Road Access
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setElectricityAvailable((v) => !v)}
                    style={[styles.chip, electricityAvailable && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, electricityAvailable && styles.chipTextActive]}>
                      ENEO Electricity Nearby
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setWaterAvailable((v) => !v)}
                    style={[styles.chip, waterAvailable && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, waterAvailable && styles.chipTextActive]}>
                      Camwater / Borehole
                    </Text>
                  </Pressable>
                </View>
                <RentcamCard style={styles.legalCard}>
                  <Text style={styles.legalText}>
                    {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
                  </Text>
                </RentcamCard>
              </>
            ) : (
              <>
                <Text style={styles.fieldLabel}>{t.marketplace.furnished}</Text>
                <View style={styles.chipRow}>
                  {(['furnished', 'semi_furnished', 'unfurnished'] as const).map((status) => (
                    <Pressable
                      key={status}
                      onPress={() => setFurnishedStatus(status)}
                      style={[styles.chip, furnishedStatus === status && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, furnishedStatus === status && styles.chipTextActive]}>
                        {status.replace(/_/g, ' ')}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </View>
        ) : null}

        {/* STEP 4: LOCATION */}
        {step === 4 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.fieldLabel}>Country: Cameroon (CM)</Text>
            <Text style={styles.fieldLabel}>{t.profileSetup.regionLabel}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
              <View style={styles.chipRow}>
                {CAMEROON_REGIONS.map((reg) => (
                  <Pressable
                    key={reg.code}
                    onPress={() => {
                      setRegionCode(reg.code);
                      const first = CAMEROON_CITIES.find((c) => c.regionCode === reg.code);
                      if (first) setCitySlug(first.slug);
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

            <Text style={styles.fieldLabel}>{t.profileSetup.cityLabel}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
              <View style={styles.chipRow}>
                {citiesInRegion.map((c) => (
                  <Pressable
                    key={c.slug}
                    onPress={() => setCitySlug(c.slug)}
                    style={[styles.chip, citySlug === c.slug && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, citySlug === c.slug && styles.chipTextActive]}>
                      {language === 'fr' ? c.nameFr : c.nameEn}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <RentcamInput
              label="Neighbourhood / Quartier"
              value={neighbourhood}
              onChangeText={setNeighbourhood}
              placeholder="e.g. Bastos, Bonapriso, Molyko"
            />
            <RentcamInput
              label="Street / Landmark Directions"
              value={address}
              onChangeText={setAddress}
              placeholder="Optional landmark or street access"
            />

            <Pressable onPress={handleUseGps} style={styles.gpsBtn}>
              <LocateFixed size={16} color={colors.primary} />
              <Text style={styles.gpsBtnText}>Capture Optional GPS Coordinates</Text>
            </Pressable>

            <View style={styles.twoCol}>
              <View style={styles.half}>
                <RentcamInput label="Latitude (optional)" value={latitude} onChangeText={setLatitude} keyboardType="numeric" />
              </View>
              <View style={styles.half}>
                <RentcamInput label="Longitude (optional)" value={longitude} onChangeText={setLongitude} keyboardType="numeric" />
              </View>
            </View>
          </View>
        ) : null}

        {/* STEP 5: PRICING */}
        {step === 5 ? (
          <View style={styles.stepWrap}>
            <RentcamInput
              label={
                isSale
                  ? 'Total Sale Price (Integer XAF / FCFA) *'
                  : 'Price (Integer XAF / FCFA) *'
              }
              value={priceXaf}
              onChangeText={(txt) => setPriceXaf(txt.replace(/[^0-9]/g, ''))}
              keyboardType="numeric"
              placeholder="e.g. 250000"
            />

            {Number(priceXaf) > 0 ? (
              <RentcamCard style={styles.pricePreviewCard}>
                <Text style={styles.pricePreviewLabel}>Formatted Display Price</Text>
                <Text style={styles.pricePreviewValue}>
                  {formatMinorUnitsMoney(Number.parseInt(priceXaf, 10), 'XAF', language)}
                  {categoryMeta.intent !== 'buy' ? ` / ${rentalPeriod}` : ''}
                </Text>
                {livePricePerSqm ? (
                  <Text style={styles.pricePerSqmNote}>
                    {formatMinorUnitsMoney(livePricePerSqm, 'XAF', language)} / m²
                  </Text>
                ) : null}
              </RentcamCard>
            ) : null}

            <Pressable
              onPress={() => setIsNegotiable((v) => !v)}
              style={[styles.toggleRow, isNegotiable && styles.toggleRowActive]}
            >
              <Text style={styles.toggleRowText}>
                {isNegotiable ? 'Price is Negotiable' : 'Fixed Asking Price (Tap if Negotiable)'}
              </Text>
              <Check size={16} color={isNegotiable ? colors.primary : colors.textMuted} />
            </Pressable>

            {isLand ? (
              <RentcamInput
                label="Indicative Price per Standard Plot (optional XAF)"
                value={pricePerPlotXaf}
                onChangeText={(txt) => setPricePerPlotXaf(txt.replace(/[^0-9]/g, ''))}
                keyboardType="numeric"
                placeholder="e.g. 15000000"
              />
            ) : null}

            {categoryMeta.intent !== 'buy' ? (
              <>
                <Text style={styles.fieldLabel}>Billing Period *</Text>
                <View style={styles.chipRow}>
                  {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((period) => (
                    <Pressable
                      key={period}
                      onPress={() => setRentalPeriod(period)}
                      style={[styles.chip, rentalPeriod === period && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, rentalPeriod === period && styles.chipTextActive]}>
                        {period}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {/* STEP 6: MEDIA UPLOAD */}
        {step === 6 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.stepSubtitle}>
              Upload real property photos (max 10 MB) and optional tour videos (max 50 MB). Pending media stays private until approved.
            </Text>

            <View style={styles.mediaActionsRow}>
              <Pressable
                onPress={() => handleWebPickMedia('image')}
                disabled={uploadingMedia}
                style={styles.mediaPickBtn}
              >
                <ImagePlus size={18} color={colors.primary} />
                <Text style={styles.mediaPickText}>
                  {uploadingMedia ? 'Uploading...' : 'Add Photos'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => handleWebPickMedia('video')}
                disabled={uploadingMedia}
                style={styles.mediaPickBtn}
              >
                <Film size={18} color={colors.primary} />
                <Text style={styles.mediaPickText}>Add Video</Text>
              </Pressable>
            </View>

            <View style={styles.urlRow}>
              <View style={{ flex: 1 }}>
                <RentcamInput
                  label="Or attach verified HTTPS photo URL"
                  value={fallbackUrl}
                  onChangeText={setFallbackUrl}
                  placeholder="https://..."
                />
              </View>
              <Pressable onPress={handleAddExternalMediaUrl} style={styles.urlAddBtn}>
                <Text style={styles.urlAddText}>Add</Text>
              </Pressable>
            </View>

            {media.length === 0 ? (
              <RentcamCard style={styles.emptyMediaCard}>
                <Text style={styles.bodyText}>No photos or videos uploaded yet.</Text>
              </RentcamCard>
            ) : (
              <View style={styles.mediaList}>
                {media.map((item, idx) => (
                  <RentcamCard key={item.localId} style={styles.mediaCard}>
                    <View style={styles.mediaRow}>
                      {item.mediaType === 'image' && item.previewUrl ? (
                        <Image source={{ uri: item.previewUrl }} style={styles.mediaThumb} />
                      ) : (
                        <View style={styles.mediaThumbVideo}>
                          <Film size={20} color={colors.primary} />
                        </View>
                      )}
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.mediaTitle}>
                          {item.mediaType === 'video' ? 'Video Tour' : `Photo #${idx + 1}`}
                          {item.isCover ? ' · COVER' : ''}
                        </Text>
                        <Text style={styles.mediaMeta}>
                          {(item.fileSizeBytes / 1024).toFixed(0)} KB · {item.uploadStatus}
                        </Text>
                        <View style={styles.mediaControls}>
                          {item.mediaType === 'image' && !item.isCover ? (
                            <Pressable
                              onPress={() =>
                                setMedia((prev) =>
                                  prev.map((m) => ({
                                    ...m,
                                    isCover: m.localId === item.localId,
                                  })),
                                )
                              }
                              style={styles.miniBtn}
                            >
                              <Star size={12} color={colors.accent} />
                              <Text style={styles.miniBtnText}>Cover</Text>
                            </Pressable>
                          ) : null}
                          {idx > 0 ? (
                            <Pressable
                              onPress={() =>
                                setMedia((prev) => {
                                  const next = [...prev];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  return next;
                                })
                              }
                              style={styles.miniBtn}
                            >
                              <ChevronLeft size={14} color={colors.textPrimary} />
                            </Pressable>
                          ) : null}
                          {idx < media.length - 1 ? (
                            <Pressable
                              onPress={() =>
                                setMedia((prev) => {
                                  const next = [...prev];
                                  [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                  return next;
                                })
                              }
                              style={styles.miniBtn}
                            >
                              <ChevronRight size={14} color={colors.textPrimary} />
                            </Pressable>
                          ) : null}
                          {item.uploadStatus === 'error' ? (
                            <Pressable style={styles.miniBtn}>
                              <RefreshCw size={12} color={colors.warning} />
                            </Pressable>
                          ) : null}
                          <Pressable
                            onPress={() =>
                              setMedia((prev) => {
                                const filtered = prev.filter((m) => m.localId !== item.localId);
                                if (filtered.length > 0 && !filtered.some((m) => m.isCover)) {
                                  const firstImg = filtered.find((m) => m.mediaType === 'image');
                                  if (firstImg) firstImg.isCover = true;
                                }
                                return filtered;
                              })
                            }
                            style={styles.miniBtn}
                          >
                            <Trash2 size={12} color={colors.error} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  </RentcamCard>
                ))}
              </View>
            )}

            {/* Private Supporting Documents (Admin Verification Only — Never Public) */}
            {(isSale || isLand || isCommercial) ? (
              <RentcamCard style={styles.specCard}>
                <View style={styles.docHeaderRow}>
                  <FileLock2 size={18} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.specTitle}>
                      Private Supporting Documents (Admin Only — Never Public)
                    </Text>
                    <Text style={styles.bodyText}>
                      Upload Titre Foncier scans, site plans, building permits, or commercial lease terms to private storage. Buyers only see a private document count badge.
                    </Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Document Type</Text>
                <View style={styles.chipRow}>
                  {(Object.keys(DOCUMENT_TYPE_META) as PrivateDocumentType[]).map((k) => (
                    <Pressable
                      key={k}
                      onPress={() => setDocType(k)}
                      style={[styles.chip, docType === k && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, docType === k && styles.chipTextActive]}>
                        {language === 'fr' ? DOCUMENT_TYPE_META[k].labelFr : DOCUMENT_TYPE_META[k].labelEn}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <RentcamInput
                  label="Document Label (optional)"
                  value={docTitle}
                  onChangeText={setDocTitle}
                  placeholder="e.g. Titre Foncier Yaounde IV"
                />

                <Pressable
                  onPress={handleWebPickDocument}
                  disabled={uploadingDoc}
                  style={styles.mediaPickBtn}
                >
                  <Upload size={16} color={colors.primary} />
                  <Text style={styles.mediaPickText}>
                    {uploadingDoc ? 'Uploading Document...' : 'Attach Private PDF / Image (max 15 MB)'}
                  </Text>
                </Pressable>

                {privateDocs.length > 0 ? (
                  <View style={styles.mediaList}>
                    {privateDocs.map((doc) => (
                      <View key={doc.id} style={styles.docItemRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.mediaTitle} numberOfLines={1}>
                            {doc.title}
                          </Text>
                          <Text style={styles.mediaMeta}>
                            {DOCUMENT_TYPE_META[doc.documentType]?.labelEn ?? doc.documentType} ·{' '}
                            {Math.round(doc.fileSizeBytes / 1024)} KB · {doc.reviewStatus}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => handleDeletePrivateDoc(doc.id)}
                          style={styles.miniBtn}
                          accessibilityLabel="Delete document"
                        >
                          <Trash2 size={14} color={colors.error} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.mediaMeta}>No supporting documents attached yet.</Text>
                )}
              </RentcamCard>
            ) : null}
          </View>
        ) : null}

        {/* STEP 7: AMENITIES & NOTES */}
        {step === 7 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.fieldLabel}>{t.marketplace.amenities}</Text>
            <View style={styles.chipRow}>
              {PHASE3_ADDITIONAL_AMENITIES.map((am) => {
                const active = amenities.includes(am.slug);
                return (
                  <Pressable
                    key={am.slug}
                    onPress={() =>
                      setAmenities((prev) =>
                        prev.includes(am.slug) ? prev.filter((s) => s !== am.slug) : [...prev, am.slug],
                      )
                    }
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {language === 'fr' ? am.nameFr : am.nameEn}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ marginTop: spacing.md }}>
              <RentcamInput
                label="Additional Terms & Viewing Notes (optional)"
                value={additionalNotes}
                onChangeText={setAdditionalNotes}
                multiline
                placeholder="Caution deposit terms, caretaker hours, house rules..."
              />
            </View>
          </View>
        ) : null}

        {/* STEP 8: ADVERTISER ROLE & AGENCY */}
        {step === 8 ? (
          <View style={styles.stepWrap}>
            <Text style={styles.fieldLabel}>Who is advertising this property?</Text>
            <View style={styles.optionList}>
              {ADVERTISER_ROLES.map((r) => {
                const active = advertiserRole === r.value;
                return (
                  <Pressable
                    key={r.value}
                    onPress={() => {
                      setAdvertiserRole(r.value);
                      if (r.value === 'agency_representative' && agencies.length > 0 && !agencyId) {
                        setAgencyId(agencies[0].id);
                      }
                    }}
                    style={[styles.selectRow, active && styles.selectRowActive]}
                  >
                    <Text style={[styles.selectRowText, active && styles.selectRowTextActive]}>
                      {language === 'fr' ? r.labelFr : r.labelEn}
                    </Text>
                    {active ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </View>

            {agencies.length > 0 ? (
              <View style={{ marginTop: spacing.md }}>
                <Text style={styles.fieldLabel}>Verified Agency Account</Text>
                <View style={styles.optionList}>
                  <Pressable
                    onPress={() => {
                      setAgencyId(null);
                      setAssignedAgentUserId(null);
                    }}
                    style={[styles.selectRow, !agencyId && styles.selectRowActive]}
                  >
                    <Text style={styles.selectRowText}>Personal / Independent Listing</Text>
                  </Pressable>
                  {agencies.map((ag) => (
                    <Pressable
                      key={ag.id}
                      onPress={() => setAgencyId(ag.id)}
                      style={[styles.selectRow, agencyId === ag.id && styles.selectRowActive]}
                    >
                      <Text style={styles.selectRowText}>
                        {ag.name} ({ag.memberRole}) · {ag.verificationStatus}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {selectedAgency && selectedAgency.canAssignAgents && selectedAgency.members.length > 0 ? (
                  <View style={{ marginTop: spacing.md }}>
                    <Text style={styles.fieldLabel}>{t.owner.assignAgent}</Text>
                    <View style={styles.chipRow}>
                      {selectedAgency.members.map((m) => (
                        <Pressable
                          key={m.userId}
                          onPress={() =>
                            setAssignedAgentUserId(assignedAgentUserId === m.userId ? null : m.userId)
                          }
                          style={[
                            styles.chip,
                            assignedAgentUserId === m.userId && styles.chipActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              assignedAgentUserId === m.userId && styles.chipTextActive,
                            ]}
                          >
                            {m.fullName}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* STEP 9: REVIEW & SUBMIT */}
        {step === 9 ? (
          <View style={styles.stepWrap}>
            <RentcamCard style={styles.reviewNoticeCard}>
              <Text style={styles.reviewNoticeText}>{t.owner.adminReviewNotice}</Text>
            </RentcamCard>

            <RentcamCard style={styles.reviewCard}>
              <View style={styles.reviewRow}>
                <Text style={styles.reviewLabel}>Category & Type</Text>
                <Pressable onPress={() => setStep(1)}>
                  <Text style={styles.editJump}>Edit</Text>
                </Pressable>
              </View>
              <Text style={styles.reviewVal}>
                {categoryMeta.en} · {propertyType.replace(/_/g, ' ')}
              </Text>

              <View style={styles.reviewRow}>
                <Text style={styles.reviewLabel}>Property Details</Text>
                <Pressable onPress={() => setStep(3)}>
                  <Text style={styles.editJump}>Edit</Text>
                </Pressable>
              </View>
              <Text style={styles.reviewVal}>{title}</Text>
              <Text style={styles.bodyText}>{description}</Text>

              <View style={styles.reviewRow}>
                <Text style={styles.reviewLabel}>Location & Price</Text>
                <Pressable onPress={() => setStep(5)}>
                  <Text style={styles.editJump}>Edit</Text>
                </Pressable>
              </View>
              <Text style={styles.reviewVal}>
                {[neighbourhood, citySlug, regionCode, 'Cameroon'].filter(Boolean).join(' · ')}
              </Text>
              <Text style={styles.pricePreviewValue}>
                {priceXaf
                  ? formatMinorUnitsMoney(Number.parseInt(priceXaf, 10), 'XAF', language)
                  : '0 XAF'}
                {categoryMeta.intent !== 'buy' ? ` / ${rentalPeriod}` : ''}
                {isNegotiable ? ' · Negotiable' : ''}
              </Text>
              {livePricePerSqm ? (
                <Text style={styles.bodyText}>
                  {formatMinorUnitsMoney(livePricePerSqm, 'XAF', language)} / m²
                </Text>
              ) : null}

              <View style={styles.reviewRow}>
                <Text style={styles.reviewLabel}>Media, Documents & Advertiser</Text>
                <Pressable onPress={() => setStep(6)}>
                  <Text style={styles.editJump}>Edit</Text>
                </Pressable>
              </View>
              <Text style={styles.bodyText}>
                {media.length} media file(s) · {privateDocs.length} private doc(s) ·{' '}
                {advertiserRole.replace(/_/g, ' ')}
              </Text>
            </RentcamCard>

            {(isSale || isLand || isCommercial) ? (
              <RentcamCard style={styles.legalCard}>
                <Text style={styles.legalText}>
                  {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
                </Text>
              </RentcamCard>
            ) : null}
          </View>
        ) : null}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        {/* Footer Navigation */}
        <View style={styles.footerRow}>
          {step > 1 ? (
            <View style={{ flex: 1 }}>
              <RentcamButton label="Previous" variant="secondary" onPress={handleBack} />
            </View>
          ) : null}

          {step < 9 ? (
            <View style={{ flex: 2 }}>
              <RentcamButton label="Continue" onPress={handleNext} />
            </View>
          ) : (
            <View style={{ flex: 2, gap: spacing.xs }}>
              <RentcamButton
                label={t.owner.submitForApproval}
                loading={submitting}
                onPress={handleSubmitFinal}
              />
              <RentcamButton
                label={t.owner.saveDraft}
                variant="secondary"
                loading={savingDraft}
                onPress={handleSaveDraft}
              />
            </View>
          )}
        </View>
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  circleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerEyebrow: { fontSize: 11, fontWeight: '700', color: colors.primary, textTransform: 'uppercase' },
  headerTitle: { ...typography.heading, color: colors.textPrimary },
  draftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  draftBtnText: { fontSize: 12, fontWeight: '600', color: colors.primary },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceMuted,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  gateCard: { padding: spacing.lg, gap: spacing.sm },
  gateTitle: { ...typography.title, color: colors.textPrimary },
  gateBody: { ...typography.body, color: colors.textSecondary },
  successCard: { padding: spacing.lg, gap: spacing.sm, alignItems: 'stretch' },
  successIconWrap: { alignSelf: 'center', marginBottom: spacing.xs },
  sectionCard: { marginBottom: spacing.md },
  noticeCard: { backgroundColor: '#F0F6F3', marginBottom: spacing.md },
  noticeText: { fontSize: 13, color: colors.primary, fontWeight: '600' },
  stepWrap: { gap: spacing.sm, marginBottom: spacing.md },
  stepSubtitle: { ...typography.body, fontSize: 13, color: colors.textSecondary },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  catCard: {
    width: '48.2%',
    height: 128,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  catCardActive: { borderColor: colors.primary },
  catBg: { flex: 1, justifyContent: 'space-between', padding: spacing.sm },
  catScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(11, 17, 14, 0.56)' },
  catCheckRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  catBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catLabel: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', zIndex: 1 },
  optionList: { gap: 8 },
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selectRowActive: { borderColor: colors.primary, backgroundColor: '#F0F6F3' },
  selectRowText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  selectRowTextActive: { color: colors.primary },
  fieldLabel: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  hScroll: { marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary, textTransform: 'capitalize' },
  chipTextActive: { color: '#FFFFFF' },
  twoCol: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: '#F0F6F3',
  },
  gpsBtnText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  pricePreviewCard: { backgroundColor: '#F0F6F3' },
  pricePreviewLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  pricePreviewValue: { fontSize: 18, fontWeight: '700', color: colors.primary, marginTop: 2 },
  mediaActionsRow: { flexDirection: 'row', gap: spacing.sm },
  mediaPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: '#F0F6F3',
  },
  mediaPickText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  urlRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  urlAddBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  urlAddText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  emptyMediaCard: { padding: spacing.md },
  mediaList: { gap: spacing.sm },
  mediaCard: { padding: spacing.sm },
  mediaRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  mediaThumb: { width: 72, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  mediaThumbVideo: {
    width: 72,
    height: 56,
    borderRadius: radius.sm,
    backgroundColor: '#EEF5F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaTitle: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  mediaMeta: { fontSize: 11, color: colors.textSecondary },
  mediaControls: { flexDirection: 'row', gap: 6, marginTop: 2 },
  miniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  miniBtnText: { fontSize: 11, fontWeight: '600', color: colors.textPrimary },
  reviewNoticeCard: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  reviewNoticeText: { fontSize: 12, color: '#92400E', lineHeight: 18 },
  reviewCard: { gap: 6 },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  reviewLabel: { fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' },
  editJump: { fontSize: 12, fontWeight: '700', color: colors.primary },
  reviewVal: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  bodyText: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  specCard: { gap: spacing.xs, backgroundColor: colors.surfaceMuted },
  specTitle: { fontSize: 13, fontWeight: '700', color: colors.primary },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  toggleRowActive: { borderColor: colors.primary, backgroundColor: '#EEF5F1' },
  toggleRowText: { flex: 1, fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  pricePerSqmNote: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
  legalCard: { backgroundColor: '#FAF6EC', borderColor: '#E8D9B5' },
  legalText: { fontSize: 11, color: '#6B4F12', lineHeight: 16 },
  docHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  docItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  errorText: { fontSize: 13, color: colors.error, marginBottom: spacing.sm },
  footerRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.xl },
});
