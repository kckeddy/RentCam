import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  FileLock2,
  Film,
  ImagePlus,
  MapPin,
  RefreshCw,
  Save,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  formatMinorUnitsMoney,
} from '../../shared/constants/cameroon';
import {
  ADVERTISER_ROLES,
  COMMERCIAL_FACILITIES,
  DOCUMENT_TYPE_META,
  HOME_MARKETPLACE_CARDS,
  LAND_DOCUMENTATION_TYPES,
  MEDIA_CONSTRAINTS,
  PHASE3_ADDITIONAL_AMENITIES,
  PROPERTY_CONDITIONS,
  PROPERTY_SUBCATEGORIES_BY_CATEGORY,
  WIZARD_STEPS,
  ZONING_TYPES,
} from '../../shared/constants/marketplace';
import { getTranslations } from '../../shared/i18n/translations';
import {
  CAMEROON_CITY_CENTROIDS,
  CAMEROON_NEIGHBOURHOOD_CENTROIDS,
  detectSuspiciousCoordinates,
  isValidCoordinatePair,
} from '../../shared/geo/geospatial';
import { phase3PropertySubmissionSchema } from '../../shared/validation/marketplace';
import {
  computePricePerSqmMinorUnits,
  convertHectaresToSqm,
  convertSqmToHectares,
} from '../../shared/validation/transactions';
import type { CurrencyCode, SupportedLanguage } from '../../shared/types/domain';
import type {
  AdvertiserRole,
  AgencyMembershipOption,
  FurnishedStatus,
  LandDocumentation,
  ListingDraftRecord,
  ListingIntent,
  ListingWizardPayload,
  LocationVisibility,
  MarketplaceCategorySlug,
  PrivateDocumentType,
  PropertyCondition,
  PropertyDocumentRecord,
  PropertyListing,
  RentalPeriod,
  WizardMediaItem,
  ZoningType,
} from '../../shared/types/marketplace';
import { CATEGORY_CARD_IMAGES } from '../constants/visualAssets';
import { PropertyMapCanvas } from './PropertyMapCanvas';

const CATEGORY_CARDS: {
  slug: MarketplaceCategorySlug;
  intent: ListingIntent;
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
  image: string;
}[] = [
  {
    slug: 'residential-rent',
    intent: 'rent',
    titleEn: 'Houses & Apartments to Rent',
    titleFr: 'Maisons & Appartements a louer',
    subtitleEn: 'Long-term homes, studios, apartments & villas',
    subtitleFr: 'Maisons, studios, appartements & villas',
    image: CATEGORY_CARD_IMAGES['rent-home'].src,
  },
  {
    slug: 'guesthouse-short-stay',
    intent: 'short_stay',
    titleEn: 'Guesthouses & Short Stays',
    titleFr: 'Maisons d’hotes & Courts sejours',
    subtitleEn: 'Guesthouses, furnished suites & holiday homes',
    subtitleFr: 'Maisons d’hotes & residences meublees',
    image: CATEGORY_CARD_IMAGES.guesthouses.src,
  },
  {
    slug: 'residential-buy',
    intent: 'buy',
    titleEn: 'Houses & Properties for Sale',
    titleFr: 'Maisons & Biens a vendre',
    subtitleEn: 'Residential homes, duplexes & buildings',
    subtitleFr: 'Maisons, duplex & immeubles residentiels',
    image: CATEGORY_CARD_IMAGES['buy-house'].src,
  },
  {
    slug: 'land-buy',
    intent: 'buy',
    titleEn: 'Land for Sale',
    titleFr: 'Terrains a vendre',
    subtitleEn: 'Residential, commercial & agricultural plots',
    subtitleFr: 'Terrains residentiels, commerciaux & agricoles',
    image: CATEGORY_CARD_IMAGES['buy-land'].src,
  },
  {
    slug: 'commercial-rent',
    intent: 'rent',
    titleEn: 'Commercial Properties to Rent',
    titleFr: 'Locaux commerciaux a louer',
    subtitleEn: 'Shops, offices, warehouses & premises',
    subtitleFr: 'Boutiques, bureaux, entrepots & locaux',
    image: CATEGORY_CARD_IMAGES.commercial.src,
  },
  {
    slug: 'commercial-buy',
    intent: 'buy',
    titleEn: 'Commercial Properties for Sale',
    titleFr: 'Locaux commerciaux a vendre',
    subtitleEn: 'Retail buildings, offices & investment assets',
    subtitleFr: 'Immeubles pro, bureaux & investissements',
    image: CATEGORY_CARD_IMAGES['short-stays'].src,
  },
];

async function optimizeImageFile(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  width: number | null;
  height: number | null;
}> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return { blob: file, mimeType: file.type, width: null, height: null };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1600;
      let width = img.naturalWidth;
      let height = img.naturalHeight;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        resolve({ blob: file, mimeType: file.type, width: img.naturalWidth, height: img.naturalHeight });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const targetMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      canvas.toBlob(
        (out) => {
          URL.revokeObjectURL(objectUrl);
          if (!out || out.size > file.size) {
            resolve({ blob: file, mimeType: file.type, width, height });
          } else {
            resolve({ blob: out, mimeType: targetMime, width, height });
          }
        },
        targetMime,
        0.84,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: file.type, width: null, height: null });
    };
    img.src = objectUrl;
  });
}

function buildInitialState(
  editingProperty?: PropertyListing | null,
  resumingDraft?: ListingDraftRecord | null,
): ListingWizardPayload {
  if (editingProperty) {
    return {
      propertyId: editingProperty.id,
      draftId: null,
      wizardStep: 1,
      categorySlug: editingProperty.categorySlug,
      propertyType: editingProperty.propertyType,
      listingType: editingProperty.listingType,
      title: editingProperty.title,
      description: editingProperty.description,
      propertyCondition: editingProperty.propertyCondition ?? 'good',
      bedrooms: editingProperty.bedrooms,
      bathrooms: editingProperty.bathrooms,
      toilets: editingProperty.toilets,
      buildingSizeSqm: editingProperty.buildingSizeSqm,
      landSizeSqm: editingProperty.landSizeSqm,
      furnishedStatus: editingProperty.furnishedStatus,
      landDimensions: editingProperty.landDimensions ?? editingProperty.landSpec?.dimensionsLabel ?? '',
      zoningType: editingProperty.zoningType ?? editingProperty.landSpec?.zoningClassification ?? '',
      landDocumentation: editingProperty.landDocumentation ?? editingProperty.landSpec?.titleStatus ?? '',
      isNegotiable:
        editingProperty.isNegotiable ??
        editingProperty.saleDetails?.isNegotiable ??
        editingProperty.landSpec?.isNegotiable ??
        false,
      readyForOccupation:
        editingProperty.readyForOccupation ?? editingProperty.saleDetails?.readyForOccupation ?? null,
      yearBuilt: editingProperty.saleDetails?.yearBuilt ?? null,
      roadAccess: editingProperty.landSpec?.roadAccess ?? false,
      electricityAvailable: editingProperty.landSpec?.electricityAvailable ?? false,
      waterAvailable: editingProperty.landSpec?.waterAvailable ?? false,
      pricePerPlotMinorUnits: editingProperty.landSpec?.pricePerPlotMinorUnits ?? null,
      commercialFloorAreaSqm:
        editingProperty.commercialSpec?.floorAreaSqm ?? editingProperty.buildingSizeSqm ?? null,
      commercialParkingSpaces: editingProperty.commercialSpec?.parkingSpaces ?? null,
      commercialFloorsCount: editingProperty.commercialSpec?.floorsCount ?? null,
      commercialAccessibility: editingProperty.commercialSpec?.accessibilityNotes ?? '',
      commercialPermittedUsage: editingProperty.commercialSpec?.permittedUsage ?? '',
      commercialFacilities: editingProperty.commercialSpec?.facilities ?? [],
      commercialLoadingBay: editingProperty.commercialSpec?.loadingBay ?? false,
      commercialThreePhasePower: editingProperty.commercialSpec?.threePhasePower ?? false,
      guesthouseMaxGuests: editingProperty.guesthouseMaxGuests,
      guesthouseRoomsCount: editingProperty.guesthouseRoomsCount,
      countryCode: editingProperty.countryCode || 'CM',
      regionCode: editingProperty.regionCode || 'CE',
      division: editingProperty.division ?? '',
      subdivision: editingProperty.subdivision ?? '',
      citySlug: editingProperty.citySlug || 'yaounde',
      neighbourhood: editingProperty.neighbourhood ?? '',
      streetName: editingProperty.streetName ?? '',
      address: editingProperty.address ?? '',
      streetOrLandmark: editingProperty.streetOrLandmark ?? '',
      latitude: editingProperty.latitude,
      longitude: editingProperty.longitude,
      locationVisibility: editingProperty.locationVisibility ?? 'approximate',
      coordinateSource: editingProperty.coordinateSource ?? (editingProperty.latitude !== null ? 'owner_pin' : 'none'),
      priceMinorUnits: editingProperty.priceMinorUnits,
      currency: editingProperty.currency,
      rentalPeriod: editingProperty.rentalPeriod,
      amenities: editingProperty.amenities ?? [],
      additionalNotes: editingProperty.additionalNotes ?? '',
      advertiserRole: editingProperty.advertiserRole ?? 'individual_owner',
      agencyId: editingProperty.agencyId,
      assignedAgentUserId: editingProperty.assignedAgentUserId ?? null,
      media: editingProperty.images.map((img, idx) => ({
        localId: img.id,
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
        sortOrder: img.sortOrder ?? idx,
        caption: img.caption ?? undefined,
        uploadStatus: 'uploaded',
        progressPct: 100,
      })),
    };
  }

  if (resumingDraft) {
    const dp = resumingDraft.draftPayload ?? {};
    return {
      propertyId: resumingDraft.propertyId ?? (dp.propertyId as string | null) ?? null,
      draftId: resumingDraft.id,
      wizardStep: resumingDraft.wizardStep || 1,
      categorySlug: (dp.categorySlug as MarketplaceCategorySlug) ?? 'residential-rent',
      propertyType: (dp.propertyType as string) ?? 'apartment',
      listingType: (dp.listingType as ListingIntent) ?? 'rent',
      title: (dp.title as string) ?? '',
      description: (dp.description as string) ?? '',
      propertyCondition: (dp.propertyCondition as PropertyCondition) ?? 'good',
      bedrooms: (dp.bedrooms as number | null) ?? 2,
      bathrooms: (dp.bathrooms as number | null) ?? 1,
      toilets: (dp.toilets as number | null) ?? 1,
      buildingSizeSqm: (dp.buildingSizeSqm as number | null) ?? null,
      landSizeSqm: (dp.landSizeSqm as number | null) ?? null,
      furnishedStatus: (dp.furnishedStatus as FurnishedStatus) ?? 'unfurnished',
      landDimensions: (dp.landDimensions as string) ?? '',
      zoningType: (dp.zoningType as ZoningType | '') ?? '',
      landDocumentation: (dp.landDocumentation as LandDocumentation | '') ?? '',
      isNegotiable: (dp.isNegotiable as boolean) ?? false,
      readyForOccupation: (dp.readyForOccupation as boolean | null) ?? null,
      yearBuilt: (dp.yearBuilt as number | null) ?? null,
      roadAccess: (dp.roadAccess as boolean) ?? false,
      electricityAvailable: (dp.electricityAvailable as boolean) ?? false,
      waterAvailable: (dp.waterAvailable as boolean) ?? false,
      pricePerPlotMinorUnits: (dp.pricePerPlotMinorUnits as number | null) ?? null,
      commercialFloorAreaSqm: (dp.commercialFloorAreaSqm as number | null) ?? null,
      commercialParkingSpaces: (dp.commercialParkingSpaces as number | null) ?? null,
      commercialFloorsCount: (dp.commercialFloorsCount as number | null) ?? null,
      commercialAccessibility: (dp.commercialAccessibility as string) ?? '',
      commercialPermittedUsage: (dp.commercialPermittedUsage as string) ?? '',
      commercialFacilities: (dp.commercialFacilities as string[]) ?? [],
      commercialLoadingBay: (dp.commercialLoadingBay as boolean) ?? false,
      commercialThreePhasePower: (dp.commercialThreePhasePower as boolean) ?? false,
      guesthouseMaxGuests: (dp.guesthouseMaxGuests as number | null) ?? null,
      guesthouseRoomsCount: (dp.guesthouseRoomsCount as number | null) ?? null,
      countryCode: (dp.countryCode as string) ?? 'CM',
      regionCode: (dp.regionCode as string) ?? 'CE',
      division: (dp.division as string) ?? '',
      subdivision: (dp.subdivision as string) ?? '',
      citySlug: (dp.citySlug as string) ?? 'yaounde',
      neighbourhood: (dp.neighbourhood as string) ?? '',
      streetName: (dp.streetName as string) ?? '',
      address: (dp.address as string) ?? '',
      streetOrLandmark: (dp.streetOrLandmark as string) ?? '',
      latitude: (dp.latitude as number | null) ?? null,
      longitude: (dp.longitude as number | null) ?? null,
      locationVisibility: (dp.locationVisibility as LocationVisibility) ?? 'approximate',
      coordinateSource: (dp.coordinateSource as ListingWizardPayload['coordinateSource']) ?? 'none',
      priceMinorUnits: (dp.priceMinorUnits as number | null) ?? null,
      currency: (dp.currency as CurrencyCode) ?? 'XAF',
      rentalPeriod: (dp.rentalPeriod as RentalPeriod | null) ?? 'monthly',
      amenities: (dp.amenities as string[]) ?? [],
      additionalNotes: (dp.additionalNotes as string) ?? '',
      advertiserRole: (dp.advertiserRole as AdvertiserRole) ?? 'individual_owner',
      agencyId: (dp.agencyId as string | null) ?? null,
      assignedAgentUserId: (dp.assignedAgentUserId as string | null) ?? null,
      media: (dp.media as WizardMediaItem[]) ?? [],
    };
  }

  return {
    propertyId: null,
    draftId: null,
    wizardStep: 1,
    categorySlug: 'residential-rent',
    propertyType: 'apartment',
    listingType: 'rent',
    title: '',
    description: '',
    propertyCondition: 'good',
    bedrooms: 2,
    bathrooms: 1,
    toilets: 1,
    buildingSizeSqm: null,
    landSizeSqm: null,
    furnishedStatus: 'unfurnished',
    landDimensions: '',
    zoningType: '',
    landDocumentation: '',
    isNegotiable: false,
    readyForOccupation: true,
    yearBuilt: null,
    roadAccess: false,
    electricityAvailable: false,
    waterAvailable: false,
    pricePerPlotMinorUnits: null,
    commercialFloorAreaSqm: null,
    commercialParkingSpaces: null,
    commercialFloorsCount: 1,
    commercialAccessibility: '',
    commercialPermittedUsage: '',
    commercialFacilities: [],
    commercialLoadingBay: false,
    commercialThreePhasePower: false,
    guesthouseMaxGuests: null,
    guesthouseRoomsCount: null,
    countryCode: 'CM',
    regionCode: 'CE',
    division: '',
    subdivision: '',
    citySlug: 'yaounde',
    neighbourhood: '',
    streetName: '',
    address: '',
    streetOrLandmark: '',
    latitude: null,
    longitude: null,
    locationVisibility: 'approximate',
    coordinateSource: 'none',
    priceMinorUnits: null,
    currency: 'XAF',
    rentalPeriod: 'monthly',
    amenities: [],
    additionalNotes: '',
    advertiserRole: 'individual_owner',
    agencyId: null,
    assignedAgentUserId: null,
    media: [],
  };
}

export function PropertySubmissionWizard({
  language,
  session,
  agencies,
  editingProperty,
  resumingDraft,
  onCancel,
  onCompleted,
}: {
  language: SupportedLanguage;
  session: Session;
  agencies: AgencyMembershipOption[];
  editingProperty?: PropertyListing | null;
  resumingDraft?: ListingDraftRecord | null;
  onCancel: () => void;
  onCompleted: (result: { id: string; status: string; reapprovalRequired?: boolean }) => void;
}) {
  const t = getTranslations(language);
  const [form, setForm] = useState<ListingWizardPayload>(() =>
    buildInitialState(editingProperty, resumingDraft),
  );
  const [step, setStep] = useState<number>(() => form.wizardStep || 1);
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `rc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const [failedFiles, setFailedFiles] = useState<Record<string, File>>({});
  const [busy, setBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [privateDocs, setPrivateDocs] = useState<PropertyDocumentRecord[]>([]);
  const [docType, setDocType] = useState<PrivateDocumentType>('titre_foncier_scan');
  const [docTitle, setDocTitle] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  useEffect(() => {
    const next = buildInitialState(editingProperty, resumingDraft);
    setForm(next);
    setStep(next.wizardStep || 1);
  }, [editingProperty, resumingDraft]);

  useEffect(() => {
    if (!form.propertyId) {
      setPrivateDocs([]);
      return;
    }
    fetch(`/api/owner/properties/${form.propertyId}/documents`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.documents) setPrivateDocs(d.documents);
      })
      .catch(() => {});
  }, [form.propertyId, session.access_token]);

  const subcategories = PROPERTY_SUBCATEGORIES_BY_CATEGORY[form.categorySlug] ?? [];
  const regionCities = useMemo(
    () => CAMEROON_CITIES.filter((c) => c.regionCode === form.regionCode),
    [form.regionCode],
  );
  const selectedAgency = agencies.find((a) => a.id === form.agencyId) ?? null;

  const isLand = form.categorySlug === 'land-buy';
  const isGuesthouse = form.categorySlug === 'guesthouse-short-stay';
  const isCommercial =
    form.categorySlug === 'commercial-rent' || form.categorySlug === 'commercial-buy';
  const isSale =
    form.categorySlug === 'residential-buy' ||
    form.categorySlug === 'land-buy' ||
    form.categorySlug === 'commercial-buy';

  // Provision a parent draft property UUID automatically before uploading storage objects
  const ensurePropertyIdForMedia = useCallback(async (): Promise<string | null> => {
    if (form.propertyId) return form.propertyId;
    const res = await fetch('/api/owner/properties', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        saveAsDraft: true,
        wizardStep: step,
        categorySlug: form.categorySlug,
        propertyType: form.propertyType,
        listingType: form.listingType,
        title: form.title.trim().length >= 5 ? form.title.trim() : 'Draft Property Listing',
        description:
          form.description.trim().length >= 20
            ? form.description.trim()
            : 'Draft listing created automatically to host uploaded media.',
        propertyCondition: form.propertyCondition,
        regionCode: form.regionCode,
        citySlug: form.citySlug,
        priceMinorUnits: form.priceMinorUnits && form.priceMinorUnits > 0 ? form.priceMinorUnits : 10000,
        currency: form.currency,
        rentalPeriod: isSale ? null : form.rentalPeriod ?? 'monthly',
        furnishedStatus: isLand ? 'not_applicable' : form.furnishedStatus,
        advertiserRole: form.advertiserRole,
        agencyId: form.advertiserRole === 'agency_representative' ? form.agencyId : null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.id) {
      throw new Error(json.error || 'Unable to prepare property record for media upload.');
    }
    setForm((prev) => ({ ...prev, propertyId: json.id }));
    return String(json.id);
  }, [form, isLand, isSale, session.access_token, step]);

  const uploadSingleMediaFile = async (localId: string, rawFile: File, mediaType: 'image' | 'video') => {
    try {
      setForm((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.localId === localId ? { ...m, uploadStatus: 'uploading', progressPct: 20, errorMessage: undefined } : m,
        ),
      }));

      const targetPropertyId = await ensurePropertyIdForMedia();
      if (!targetPropertyId) throw new Error('Missing property record ID.');

      let uploadBlob: Blob = rawFile;
      let mimeType = rawFile.type;
      let width: number | null = null;
      let height: number | null = null;

      if (mediaType === 'image') {
        const optimized = await optimizeImageFile(rawFile);
        uploadBlob = optimized.blob;
        mimeType = optimized.mimeType;
        width = optimized.width;
        height = optimized.height;
      }

      const signedRes = await fetch('/api/owner/media/signed-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: targetPropertyId,
          mediaType,
          mimeType,
          fileSizeBytes: uploadBlob.size,
          fileName: rawFile.name,
        }),
      });
      const signedJson = await signedRes.json().catch(() => ({}));
      if (!signedRes.ok || !signedJson.signedUrl) {
        throw new Error(signedJson.error || 'Unable to initialize secure upload.');
      }

      setForm((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.localId === localId ? { ...m, progressPct: 55 } : m,
        ),
      }));

      const putRes = await fetch(signedJson.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: uploadBlob,
      });
      if (!putRes.ok) {
        throw new Error(`Storage upload failed (${putRes.status}).`);
      }

      setForm((prev) => {
        const hasCover = prev.media.some((m) => m.isCover && m.mediaType === 'image');
        return {
          ...prev,
          media: prev.media.map((m, idx) =>
            m.localId === localId
              ? {
                  ...m,
                  storageBucket: signedJson.bucket,
                  storagePath: signedJson.storagePath,
                  mimeType,
                  fileSizeBytes: uploadBlob.size,
                  width,
                  height,
                  isCover: mediaType === 'image' && (!hasCover || m.isCover),
                  sortOrder: idx,
                  uploadStatus: 'uploaded',
                  progressPct: 100,
                }
              : m,
          ),
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setFailedFiles((prev) => ({ ...prev, [localId]: rawFile }));
      setForm((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.localId === localId ? { ...m, uploadStatus: 'error', progressPct: 0, errorMessage: msg } : m,
        ),
      }));
    }
  };

  const handleFilesSelected = async (fileList: FileList | null, mediaType: 'image' | 'video') => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const files = Array.from(fileList);

    const existingCount = form.media.filter((m) => m.mediaType === mediaType).length;
    const maxCount = mediaType === 'image' ? MEDIA_CONSTRAINTS.maxImages : MEDIA_CONSTRAINTS.maxVideos;
    if (existingCount + files.length > maxCount) {
      setError(`Maximum ${maxCount} ${mediaType === 'image' ? 'photos' : 'videos'} allowed.`);
      return;
    }

    for (const file of files) {
      const allowedMimes: readonly string[] =
        mediaType === 'image'
          ? MEDIA_CONSTRAINTS.allowedImageMimeTypes
          : MEDIA_CONSTRAINTS.allowedVideoMimeTypes;
      const maxBytes =
        mediaType === 'image' ? MEDIA_CONSTRAINTS.maxImageBytes : MEDIA_CONSTRAINTS.maxVideoBytes;

      if (!allowedMimes.includes(file.type)) {
        setError(`Unsupported file type (${file.type}). Allowed: ${allowedMimes.join(', ')}`);
        continue;
      }
      if (file.size > maxBytes) {
        setError(`${file.name} exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        continue;
      }

      const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const previewUrl = URL.createObjectURL(file);
      const isFirstImage =
        mediaType === 'image' && !form.media.some((m) => m.mediaType === 'image' && m.isCover);

      setForm((prev) => ({
        ...prev,
        media: [
          ...prev.media,
          {
            localId,
            mediaType,
            storageBucket: mediaType === 'video' ? 'property-videos' : 'property-images',
            storagePath: '',
            previewUrl,
            mimeType: file.type,
            fileSizeBytes: file.size,
            isCover: isFirstImage,
            sortOrder: prev.media.length,
            uploadStatus: 'pending',
            progressPct: 0,
          },
        ],
      }));

      await uploadSingleMediaFile(localId, file, mediaType);
    }
  };

  const handleSaveDraft = async () => {
    setError(null);
    setFeedback(null);
    setSavingDraft(true);
    try {
      const res = await fetch('/api/owner/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          draftId: form.draftId ?? null,
          propertyId: form.propertyId ?? null,
          agencyId: form.advertiserRole === 'agency_representative' ? form.agencyId : null,
          categorySlug: form.categorySlug,
          wizardStep: step,
          titlePreview: form.title.trim() || `${form.categorySlug} draft`,
          draftPayload: { ...form, wizardStep: step },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Unable to save draft.');
      }
      setForm((prev) => ({ ...prev, draftId: json.draft?.id ?? prev.draftId }));
      setFeedback(
        language === 'fr'
          ? 'Brouillon enregistre. Vous pouvez le reprendre a tout moment.'
          : 'Draft saved. You can resume this wizard anytime from your Owner Dashboard.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    } finally {
      setSavingDraft(false);
    }
  };

  const validateCurrentStep = (targetStep: number): string | null => {
    if (targetStep === 3) {
      if (form.title.trim().length < 5) {
        return language === 'fr' ? 'Le titre doit contenir au moins 5 caracteres.' : 'Listing title must be at least 5 characters.';
      }
      if (form.description.trim().length < 20) {
        return language === 'fr' ? 'La description doit contenir au moins 20 caracteres.' : 'Description must be at least 20 characters.';
      }
      if (isLand && (!form.landSizeSqm || form.landSizeSqm <= 0)) {
        return language === 'fr' ? 'Indiquez la superficie du terrain en m².' : 'Enter the land area in square meters (m²).';
      }
    }
    if (targetStep === 5) {
      if (!form.priceMinorUnits || !Number.isInteger(form.priceMinorUnits) || form.priceMinorUnits <= 0) {
        return language === 'fr' ? 'Saisissez un prix entier positif en XAF.' : 'Enter a valid positive integer price in XAF.';
      }
      if (!isSale && !form.rentalPeriod) {
        return language === 'fr' ? 'Selectionnez une frequence de paiement.' : 'Select a rental billing period.';
      }
    }
    if (targetStep === 8 && form.advertiserRole === 'agency_representative' && !form.agencyId) {
      return language === 'fr'
        ? 'Selectionnez une agence active ou choisissez un autre role.'
        : 'Select one of your active agencies or choose another advertiser role.';
    }
    return null;
  };

  const handleSubmitFinal = async () => {
    setError(null);
    setFeedback(null);

    if (form.media.some((m) => m.uploadStatus === 'uploading')) {
      setError('Wait for ongoing media uploads to complete before submitting.');
      return;
    }

    const uploadedMedia = form.media
      .filter((m) => m.uploadStatus === 'uploaded' && m.storagePath.length > 0)
      .map((m, idx) => ({
        mediaType: m.mediaType,
        storageBucket: m.storageBucket,
        storagePath: m.storagePath,
        mimeType: m.mimeType,
        fileSizeBytes: Math.max(m.fileSizeBytes, 1),
        width: m.width ?? null,
        height: m.height ?? null,
        durationSeconds: m.durationSeconds ?? null,
        isCover: m.isCover,
        sortOrder: idx,
        caption: m.caption,
      }));

    const submissionBody = {
      propertyId: form.propertyId ?? null,
      draftId: form.draftId ?? null,
      saveAsDraft: false,
      wizardStep: 9,
      categorySlug: form.categorySlug,
      propertyType: form.propertyType,
      listingType: form.listingType,
      title: form.title.trim(),
      description: form.description.trim(),
      propertyCondition: form.propertyCondition,
      bedrooms: isLand || isCommercial ? null : form.bedrooms,
      bathrooms: isLand ? null : form.bathrooms,
      toilets: isLand ? null : form.toilets,
      buildingSizeSqm: isLand ? null : form.buildingSizeSqm,
      landSizeSqm: form.landSizeSqm,
      furnishedStatus: isLand ? 'not_applicable' : form.furnishedStatus,
      landDimensions: isLand ? form.landDimensions : '',
      zoningType: isLand && form.zoningType ? form.zoningType : null,
      landDocumentation: isLand && form.landDocumentation ? form.landDocumentation : null,
      isNegotiable: Boolean(form.isNegotiable),
      readyForOccupation: form.readyForOccupation ?? null,
      yearBuilt: form.yearBuilt ?? null,
      roadAccess: isLand ? Boolean(form.roadAccess) : undefined,
      electricityAvailable: isLand ? Boolean(form.electricityAvailable) : undefined,
      waterAvailable: isLand ? Boolean(form.waterAvailable) : undefined,
      pricePerPlotMinorUnits: isLand ? form.pricePerPlotMinorUnits ?? null : null,
      commercialFloorAreaSqm: isCommercial ? form.commercialFloorAreaSqm ?? form.buildingSizeSqm ?? null : null,
      commercialParkingSpaces: isCommercial ? form.commercialParkingSpaces ?? 0 : null,
      commercialFloorsCount: isCommercial ? form.commercialFloorsCount ?? 1 : null,
      commercialAccessibility: isCommercial ? form.commercialAccessibility?.trim() : undefined,
      commercialPermittedUsage: isCommercial ? form.commercialPermittedUsage?.trim() : undefined,
      commercialFacilities: isCommercial ? form.commercialFacilities ?? [] : undefined,
      commercialLoadingBay: isCommercial ? Boolean(form.commercialLoadingBay) : undefined,
      commercialThreePhasePower: isCommercial ? Boolean(form.commercialThreePhasePower) : undefined,
      guesthouseMaxGuests: isGuesthouse ? form.guesthouseMaxGuests : null,
      guesthouseRoomsCount: isGuesthouse ? form.guesthouseRoomsCount : null,
      countryCode: form.countryCode,
      regionCode: form.regionCode,
      division: form.division?.trim() ?? '',
      subdivision: form.subdivision?.trim() ?? '',
      citySlug: form.citySlug,
      neighbourhood: form.neighbourhood.trim(),
      streetName: form.streetName?.trim() ?? '',
      address: form.address.trim(),
      streetOrLandmark: form.streetOrLandmark?.trim() ?? '',
      latitude: form.latitude,
      longitude: form.longitude,
      locationVisibility: form.locationVisibility ?? 'approximate',
      coordinateSource:
        form.latitude !== null && form.longitude !== null
          ? (form.coordinateSource && form.coordinateSource !== 'none' ? form.coordinateSource : 'owner_pin')
          : 'none',
      priceMinorUnits: form.priceMinorUnits ?? 0,
      currency: form.currency,
      rentalPeriod: isSale ? null : form.rentalPeriod ?? 'monthly',
      amenities: form.amenities,
      additionalNotes: form.additionalNotes.trim(),
      advertiserRole: form.advertiserRole,
      agencyId: form.advertiserRole === 'agency_representative' ? form.agencyId : null,
      assignedAgentUserId:
        form.advertiserRole === 'agency_representative' ? form.assignedAgentUserId : null,
      media: uploadedMedia,
      imageUrls: [],
      idempotencyKey,
    };

    const parsed = phase3PropertySubmissionSchema.safeParse(submissionBody);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please review all required fields.');
      return;
    }

    setBusy(true);
    try {
      const targetUrl = form.propertyId ? `/api/owner/properties/${form.propertyId}` : '/api/owner/properties';
      const method = form.propertyId ? 'PATCH' : 'POST';
      const res = await fetch(targetUrl, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Submission failed.');
      }
      onCompleted({
        id: json.id,
        status: json.moderationStatus || 'pending_review',
        reapprovalRequired: Boolean(json.reapprovalRequired),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPrivateDoc = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setFeedback(null);
    if (!MEDIA_CONSTRAINTS.allowedDocumentMimeTypes.includes(file.type as (typeof MEDIA_CONSTRAINTS.allowedDocumentMimeTypes)[number])) {
      setError('Unsupported supporting document format. Upload PDF, JPEG, PNG, or WEBP.');
      return;
    }
    if (file.size > MEDIA_CONSTRAINTS.maxDocumentBytes) {
      setError('Supporting document must be 15 MB or smaller.');
      return;
    }

    setUploadingDoc(true);
    try {
      const targetPropertyId = await ensurePropertyIdForMedia();
      if (!targetPropertyId) throw new Error('Unable to initialize listing record.');

      const title = docTitle.trim() || file.name.replace(/\.[^.]+$/, '');
      const signedRes = await fetch('/api/owner/documents/signed-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: targetPropertyId,
          documentType: docType,
          title,
          mimeType: file.type,
          fileSizeBytes: file.size,
          fileName: file.name,
        }),
      });
      const signedJson = await signedRes.json().catch(() => ({}));
      if (!signedRes.ok || !signedJson.signedUrl) {
        throw new Error(signedJson.error || 'Unable to prepare private document upload.');
      }

      const putRes = await fetch(signedJson.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) throw new Error(`Document upload failed (${putRes.status}).`);

      const saveRes = await fetch(`/api/owner/properties/${targetPropertyId}/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          documentType: docType,
          title,
          storagePath: signedJson.storagePath,
          mimeType: file.type,
          fileSizeBytes: file.size,
        }),
      });
      if (!saveRes.ok) {
        const j = await saveRes.json().catch(() => ({}));
        throw new Error(j.error || 'Unable to register supporting document.');
      }

      setDocTitle('');
      const refresh = await fetch(`/api/owner/properties/${targetPropertyId}/documents`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (refresh.ok) {
        const rj = await refresh.json();
        setPrivateDocs(rj.documents ?? []);
      }
      setFeedback('Supporting document uploaded privately for administrator review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const [geocoding, setGeocoding] = useState(false);
  const [geocodeStatus, setGeocodeStatus] = useState<{
    tone: 'ok' | 'warn' | 'error';
    message: string;
  } | null>(null);

  const handleGeocodeAddress = async () => {
    setGeocoding(true);
    setGeocodeStatus(null);
    const cityObj = CAMEROON_CITIES.find((c) => c.slug === form.citySlug);
    const regionObj = CAMEROON_REGIONS.find((r) => r.code === form.regionCode);
    const params = new URLSearchParams({
      country: 'Cameroon',
      countryCode: form.countryCode || 'CM',
      citySlug: form.citySlug,
    });
    if (regionObj) params.set('region', regionObj.nameEn);
    if (cityObj) params.set('city', cityObj.nameEn);
    if (form.division?.trim()) params.set('division', form.division.trim());
    if (form.subdivision?.trim()) params.set('subdivision', form.subdivision.trim());
    if (form.neighbourhood.trim()) params.set('neighbourhood', form.neighbourhood.trim());
    if (form.streetName?.trim()) params.set('street', form.streetName.trim());
    if (form.address.trim()) params.set('address', form.address.trim());

    try {
      const resp = await fetch(`/api/geo/geocode?${params.toString()}`);
      const json = (await resp.json()) as {
        found?: boolean;
        precision?: string;
        latitude?: number | null;
        longitude?: number | null;
        displayName?: string | null;
        message?: string;
      };
      if (json.found && isValidCoordinatePair(json.latitude, json.longitude)) {
        setForm((prev) => ({
          ...prev,
          latitude: json.latitude as number,
          longitude: json.longitude as number,
          coordinateSource: 'geocoded',
        }));
        setGeocodeStatus({
          tone: json.precision === 'exact_address' ? 'ok' : 'warn',
          message:
            json.message ||
            (json.precision === 'exact_address'
              ? `Located: ${json.displayName ?? 'address matched'}. Review the pin on the map.`
              : `Centered on ${json.displayName ?? 'area'}. Drag the orange pin to fine-tune the position.`),
        });
      } else {
        setGeocodeStatus({
          tone: 'error',
          message:
            json.message ||
            'Could not locate this address automatically. Please click the map or drag the pin manually.',
        });
      }
    } catch {
      setGeocodeStatus({
        tone: 'error',
        message: 'Address lookup failed. Please position the marker manually on the map.',
      });
    } finally {
      setGeocoding(false);
    }
  };

  const handleReverseGeocode = async () => {
    if (!isValidCoordinatePair(form.latitude, form.longitude)) return;
    setGeocoding(true);
    setGeocodeStatus(null);
    try {
      const resp = await fetch(
        `/api/geo/reverse?lat=${encodeURIComponent(String(form.latitude))}&lng=${encodeURIComponent(String(form.longitude))}`,
      );
      const json = (await resp.json()) as {
        found?: boolean;
        citySlug?: string | null;
        division?: string | null;
        subdivision?: string | null;
        neighbourhood?: string | null;
        streetName?: string | null;
        displayName?: string | null;
      };
      if (json.found) {
        setForm((prev) => ({
          ...prev,
          citySlug: json.citySlug ?? prev.citySlug,
          division: prev.division || json.division || '',
          subdivision: prev.subdivision || json.subdivision || '',
          neighbourhood: prev.neighbourhood || json.neighbourhood || '',
          streetName: prev.streetName || json.streetName || '',
        }));
        setGeocodeStatus({
          tone: 'ok',
          message: `Matched area details from pin: ${json.displayName ?? 'coordinates resolved'}.`,
        });
      } else {
        setGeocodeStatus({
          tone: 'warn',
          message: 'No street/quarter name found for this pin — please fill in the quarter manually.',
        });
      }
    } catch {
      setGeocodeStatus({
        tone: 'warn',
        message: 'Reverse lookup unavailable; enter the quarter and street manually.',
      });
    } finally {
      setGeocoding(false);
    }
  };

  const handleUseGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is unavailable in this browser. Enter coordinates or address manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          coordinateSource: 'owner_pin',
        }));
      },
      () => {
        setError('GPS permission declined. Location selection continues normally without GPS.');
      },
      { timeout: 6000 },
    );
  };

  const activeStepMeta = WIZARD_STEPS[step - 1] ?? WIZARD_STEPS[0];

  return (
    <div className="space-y-6">
      {/* Header + Progress Bar */}
      <div className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E4DF] text-[#141A17] hover:bg-[#F7F7F5]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <p className="font-mono text-xs text-[#4B5750]">
                Step {step} of 9 · {language === 'fr' ? activeStepMeta.titleFr : activeStepMeta.titleEn}
              </p>
              <h2 className="font-display text-xl font-bold text-[#141A17]">
                {editingProperty ? 'Edit Property Listing' : t.owner.listYourProperty}
              </h2>
            </div>
          </div>

          <button
            type="button"
            disabled={savingDraft || busy}
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-4 py-2 text-xs font-semibold text-[#141A17] hover:border-[#14532D] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingDraft ? 'Saving...' : t.owner.saveDraft}</span>
          </button>
        </div>

        {/* 9-step visual stepper */}
        <div className="mt-5 grid grid-cols-9 gap-1.5">
          {WIZARD_STEPS.map((s) => {
            const active = s.step === step;
            const completed = s.step < step;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => setStep(s.step)}
                title={language === 'fr' ? s.titleFr : s.titleEn}
                className="group text-left focus:outline-none"
              >
                <div
                  className={`h-2 rounded-full transition-colors ${
                    active ? 'bg-[#14532D]' : completed ? 'bg-[#F28C28]' : 'bg-[#EFEFEA]'
                  }`}
                />
                <span className="mt-1.5 hidden truncate text-[11px] font-medium text-[#4B5750] lg:block">
                  {s.step}. {language === 'fr' ? s.titleFr : s.titleEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {editingProperty &&
        (editingProperty.moderationStatus === 'approved' ||
          editingProperty.moderationStatus === 'published') && (
          <div className="rounded-xl border border-[#F28C28]/40 bg-[#FAF6EC] p-4 text-xs text-[#6B4F12]">
            Material changes to an already-published listing automatically move it back to{' '}
            <code className="font-mono font-semibold">pending_review</code> until an administrator re-approves the updates.
          </div>
        )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] p-4 text-xs font-semibold text-[#14532D]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-xs font-semibold text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Step Card */}
      <div className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <h3 className="font-display text-lg font-bold text-[#141A17]">
          {language === 'fr' ? activeStepMeta.titleFr : activeStepMeta.titleEn}
        </h3>
        <p className="mt-1 text-sm text-[#4B5750]">
          {language === 'fr' ? activeStepMeta.subtitleFr : activeStepMeta.subtitleEn}
        </p>

        {/* STEP 1 — CATEGORY */}
        {step === 1 && (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORY_CARDS.map((cat) => {
              const selected = form.categorySlug === cat.slug;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => {
                    const firstSub = PROPERTY_SUBCATEGORIES_BY_CATEGORY[cat.slug]?.[0]?.slug ?? 'house';
                    setForm((prev) => ({
                      ...prev,
                      categorySlug: cat.slug,
                      listingType: cat.intent,
                      propertyType: firstSub,
                      rentalPeriod: cat.intent === 'buy' ? null : (prev.rentalPeriod ?? 'monthly'),
                      furnishedStatus: cat.slug === 'land-buy' ? 'not_applicable' : prev.furnishedStatus,
                    }));
                  }}
                  className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                    selected ? 'border-2 border-[#14532D]' : 'border-[#E2E4DF] hover:border-[#14532D]/60'
                  }`}
                >
                  <div className="relative h-36 w-full overflow-hidden">
                    <img
                      src={cat.image}
                      alt={cat.titleEn}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B110E]/85 via-[#0B110E]/35 to-transparent" />
                    {selected && (
                      <div className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-[#14532D] text-white">
                        <Check className="h-4 w-4" />
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 right-3 text-white">
                      <p className="text-sm font-bold">{language === 'fr' ? cat.titleFr : cat.titleEn}</p>
                      <p className="mt-0.5 text-xs text-white/80">
                        {language === 'fr' ? cat.subtitleFr : cat.subtitleEn}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* STEP 2 — PROPERTY TYPE */}
        {step === 2 && (
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {subcategories.map((sub) => {
              const selected = form.propertyType === sub.slug;
              return (
                <button
                  key={sub.slug}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, propertyType: sub.slug }))}
                  className={`flex items-center justify-between rounded-xl border p-4 text-left transition-colors ${
                    selected
                      ? 'border-[#14532D] bg-[#ECF5EF] text-[#14532D]'
                      : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17] hover:border-[#14532D]/50'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold">{language === 'fr' ? sub.nameFr : sub.nameEn}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#4B5750]">{sub.slug}</p>
                  </div>
                  {selected && <CheckCircle2 className="h-5 w-5 text-[#14532D]" />}
                </button>
              );
            })}
          </div>
        )}

        {/* STEP 3 — PROPERTY INFORMATION (DYNAMIC BY CATEGORY) */}
        {step === 3 && (
          <div className="mt-5 space-y-4">
            <label className="block text-xs font-medium text-[#4B5750]">
              Listing Title
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g. Modern 3-Bedroom Apartment in Bastos"
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm text-[#141A17]"
              />
            </label>

            <label className="block text-xs font-medium text-[#4B5750]">
              Detailed Property Description
              <textarea
                rows={4}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Describe access road, layout, neighborhood context, security, water/electricity reliability..."
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm text-[#141A17]"
              />
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-medium text-[#4B5750]">
                Property Condition
                <select
                  value={form.propertyCondition}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, propertyCondition: e.target.value as PropertyCondition }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm text-[#141A17]"
                >
                  {PROPERTY_CONDITIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {language === 'fr' ? c.labelFr : c.labelEn}
                    </option>
                  ))}
                </select>
              </label>

              {!isLand && (
                <label className="block text-xs font-medium text-[#4B5750]">
                  Furnishing Status
                  <select
                    value={form.furnishedStatus}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, furnishedStatus: e.target.value as FurnishedStatus }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm text-[#141A17]"
                  >
                    <option value="furnished">Furnished</option>
                    <option value="semi_furnished">Semi-furnished</option>
                    <option value="unfurnished">Unfurnished</option>
                  </select>
                </label>
              )}

              {!isLand && (
                <label className="block text-xs font-medium text-[#4B5750]">
                  Building Size (m²)
                  <input
                    type="number"
                    min={0}
                    value={form.buildingSizeSqm ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        buildingSizeSqm: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    placeholder="e.g. 180"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                  />
                </label>
              )}
            </div>

            {!isLand && !isCommercial && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block text-xs font-medium text-[#4B5750]">
                  Bedrooms
                  <input
                    type="number"
                    min={0}
                    value={form.bedrooms ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        bedrooms: e.target.value === '' ? null : Number.parseInt(e.target.value, 10),
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4B5750]">
                  Bathrooms
                  <input
                    type="number"
                    min={0}
                    value={form.bathrooms ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        bathrooms: e.target.value === '' ? null : Number.parseInt(e.target.value, 10),
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4B5750]">
                  Toilets
                  <input
                    type="number"
                    min={0}
                    value={form.toilets ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        toilets: e.target.value === '' ? null : Number.parseInt(e.target.value, 10),
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                  />
                </label>
              </div>
            )}

            {isGuesthouse && (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4B5750]">
                  Maximum Guests (Property Level)
                  <input
                    type="number"
                    min={1}
                    value={form.guesthouseMaxGuests ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        guesthouseMaxGuests: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                      }))
                    }
                    placeholder="e.g. 4"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#4B5750]">
                  Number of Rooms / Suites
                  <input
                    type="number"
                    min={1}
                    value={form.guesthouseRoomsCount ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        guesthouseRoomsCount: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                      }))
                    }
                    placeholder="e.g. 6"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                  />
                </label>
              </div>
            )}

            {(isLand || form.categorySlug === 'residential-buy' || isCommercial) && (
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#4B5750]">
                  Land Area (m²) {isLand ? '*' : '(optional)'}
                  <input
                    type="number"
                    min={0}
                    value={form.landSizeSqm ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        landSizeSqm: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    placeholder="e.g. 600"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                  />
                </label>

                {form.categorySlug === 'residential-buy' && (
                  <>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Year Built (optional)
                      <input
                        type="number"
                        min={1900}
                        max={2100}
                        value={form.yearBuilt ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            yearBuilt: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                          }))
                        }
                        placeholder="e.g. 2023"
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-[#141A17] sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={Boolean(form.readyForOccupation)}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, readyForOccupation: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#14532D]"
                      />
                      <span>Property is completed and ready for immediate occupation</span>
                    </label>
                  </>
                )}

                {isLand && (
                  <>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Equivalent Hectares (auto-synced)
                      <input
                        type="number"
                        step="0.0001"
                        min={0}
                        value={convertSqmToHectares(form.landSizeSqm) ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            landSizeSqm: e.target.value
                              ? convertHectaresToSqm(Number(e.target.value))
                              : null,
                          }))
                        }
                        placeholder="e.g. 0.0600"
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 font-mono text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Plot Dimensions (e.g. 20m x 30m)
                      <input
                        type="text"
                        value={form.landDimensions}
                        onChange={(e) => setForm((p) => ({ ...p, landDimensions: e.target.value }))}
                        placeholder="e.g. 25m x 24m"
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Zoning Type
                      <select
                        value={form.zoningType}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, zoningType: e.target.value as ZoningType | '' }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                      >
                        <option value="">Select zoning...</option>
                        {ZONING_TYPES.map((z) => (
                          <option key={z.value} value={z.value}>
                            {language === 'fr' ? z.labelFr : z.labelEn}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Land Documentation / Title
                      <select
                        value={form.landDocumentation}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            landDocumentation: e.target.value as LandDocumentation | '',
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                      >
                        <option value="">Select title status...</option>
                        {LAND_DOCUMENTATION_TYPES.map((d) => (
                          <option key={d.value} value={d.value}>
                            {language === 'fr' ? d.labelFr : d.labelEn}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex flex-wrap gap-4 pt-1 text-xs text-[#141A17] sm:col-span-2">
                      <label className="inline-flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={Boolean(form.roadAccess)}
                          onChange={(e) => setForm((p) => ({ ...p, roadAccess: e.target.checked }))}
                          className="h-4 w-4 accent-[#14532D]"
                        />
                        <span>Road Access</span>
                      </label>
                      <label className="inline-flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={Boolean(form.electricityAvailable)}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, electricityAvailable: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#14532D]"
                        />
                        <span>ENEO Electricity Nearby</span>
                      </label>
                      <label className="inline-flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={Boolean(form.waterAvailable)}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, waterAvailable: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#14532D]"
                        />
                        <span>Water / Borehole Access</span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            )}

            {isCommercial && (
              <div className="space-y-4 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <p className="text-xs font-bold text-[#14532D]">
                  Commercial Specifications ({form.categorySlug === 'commercial-buy' ? 'For Sale' : 'For Rent'})
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Commercial Floor Area (m²)
                    <input
                      type="number"
                      min={0}
                      value={form.commercialFloorAreaSqm ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          commercialFloorAreaSqm: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                      placeholder="e.g. 240"
                      className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Floors Count
                    <input
                      type="number"
                      min={1}
                      value={form.commercialFloorsCount ?? 1}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          commercialFloorsCount: e.target.value ? Number.parseInt(e.target.value, 10) : 1,
                        }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Parking Spaces
                    <input
                      type="number"
                      min={0}
                      value={form.commercialParkingSpaces ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          commercialParkingSpaces: e.target.value ? Number.parseInt(e.target.value, 10) : 0,
                        }))
                      }
                      placeholder="e.g. 8"
                      className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Permitted Business Usage
                    <input
                      type="text"
                      value={form.commercialPermittedUsage ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, commercialPermittedUsage: e.target.value }))
                      }
                      placeholder="e.g. Retail showroom, banking, medical clinic, logistics..."
                      className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Accessibility & Street Frontage
                    <input
                      type="text"
                      value={form.commercialAccessibility ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, commercialAccessibility: e.target.value }))
                      }
                      placeholder="e.g. Ground-floor Boulevard frontage, 40ft container access..."
                      className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-[#141A17]">
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={Boolean(form.commercialLoadingBay)}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, commercialLoadingBay: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#14532D]"
                    />
                    <span>Loading Bay / Truck Dock</span>
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={Boolean(form.commercialThreePhasePower)}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, commercialThreePhasePower: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#14532D]"
                    />
                    <span>3-Phase Industrial ENEO Power</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  {COMMERCIAL_FACILITIES.map((fac) => {
                    const selected = (form.commercialFacilities ?? []).includes(fac.slug);
                    return (
                      <button
                        key={fac.slug}
                        type="button"
                        onClick={() =>
                          setForm((p) => {
                            const cur = p.commercialFacilities ?? [];
                            return {
                              ...p,
                              commercialFacilities: cur.includes(fac.slug)
                                ? cur.filter((s) => s !== fac.slug)
                                : [...cur, fac.slug],
                            };
                          })
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          selected
                            ? 'border-[#14532D] bg-[#14532D] text-white'
                            : 'border-[#E2E4DF] bg-white text-[#141A17]'
                        }`}
                      >
                        {language === 'fr' ? fac.labelFr : fac.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4 — LOCATION */}
        {step === 4 && (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-medium text-[#4B5750]">
                Country
                <input
                  type="text"
                  value="Cameroon (CM)"
                  disabled
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#EFEFEA] px-3 py-2.5 text-sm text-[#4B5750]"
                />
              </label>

              <label className="block text-xs font-medium text-[#4B5750]">
                Region
                <select
                  value={form.regionCode}
                  onChange={(e) => {
                    const nextReg = e.target.value;
                    const firstCity = CAMEROON_CITIES.find((c) => c.regionCode === nextReg);
                    setForm((p) => ({
                      ...p,
                      regionCode: nextReg,
                      citySlug: firstCity?.slug ?? p.citySlug,
                    }));
                  }}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                >
                  {CAMEROON_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {language === 'fr' ? r.nameFr : r.nameEn}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-medium text-[#4B5750]">
                City
                <select
                  value={form.citySlug}
                  onChange={(e) => setForm((p) => ({ ...p, citySlug: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm"
                >
                  {regionCities.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {language === 'fr' ? c.nameFr : c.nameEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#4B5750]">
                Division / Department (Optional)
                <input
                  type="text"
                  value={form.division ?? ''}
                  onChange={(e) => setForm((p) => ({ ...p, division: e.target.value }))}
                  placeholder="e.g. Mfoundi, Wouri, Fako"
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-[#4B5750]">
                Subdivision / Municipality (Optional)
                <input
                  type="text"
                  value={form.subdivision ?? ''}
                  onChange={(e) => setForm((p) => ({ ...p, subdivision: e.target.value }))}
                  placeholder="e.g. Yaounde I, Douala V"
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#4B5750]">
                Neighbourhood / Quarter
                <input
                  type="text"
                  list="rentcam-wizard-quarters"
                  value={form.neighbourhood}
                  onChange={(e) => setForm((p) => ({ ...p, neighbourhood: e.target.value }))}
                  placeholder="e.g. Bastos, Bonamoussadi, Bonapriso, Molyko"
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
                />
                <datalist id="rentcam-wizard-quarters">
                  {CAMEROON_NEIGHBOURHOOD_CENTROIDS.filter((h) => h.citySlug === form.citySlug).map((h) => (
                    <option key={h.slug} value={h.name} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs font-medium text-[#4B5750]">
                Street / Road (kept private in Approximate mode)
                <input
                  type="text"
                  value={form.streetName ?? ''}
                  onChange={(e) => setForm((p) => ({ ...p, streetName: e.target.value }))}
                  placeholder="e.g. Rue 1780, Boulevard de la Liberte"
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[#4B5750]">
              Property Address / Landmark (kept private if Approximate mode is active)
              <input
                type="text"
                value={form.streetOrLandmark ?? form.address}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    streetOrLandmark: e.target.value,
                    address: e.target.value,
                  }))
                }
                placeholder="e.g. Opposite Pharmacie, Gate B, near Carrefour..."
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
              />
            </label>

            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#141A17]">
                    Interactive Map Pin &amp; Privacy Mode (Optional, recommended)
                  </p>
                  <p className="text-[11px] text-[#4B5750]">
                    Locate the address automatically, capture GPS, or click/drag the orange marker to position the property.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={geocoding}
                    onClick={handleGeocodeAddress}
                    className="rentcam-press inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-60"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#F28C28]" />
                    <span>{geocoding ? 'Locating…' : 'Find on Map (Geocode)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleUseGps}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    <span>Capture Current GPS</span>
                  </button>
                  {isValidCoordinatePair(form.latitude, form.longitude) && (
                    <button
                      type="button"
                      disabled={geocoding}
                      onClick={handleReverseGeocode}
                      className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] disabled:opacity-60"
                    >
                      Fill Address from Pin
                    </button>
                  )}
                  {(form.latitude !== null || form.longitude !== null) && (
                    <button
                      type="button"
                      onClick={() => {
                        setGeocodeStatus(null);
                        setForm((p) => ({
                          ...p,
                          latitude: null,
                          longitude: null,
                          coordinateSource: 'none',
                        }));
                      }}
                      className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
                    >
                      Clear Pin
                    </button>
                  )}
                </div>
              </div>

              {geocodeStatus && (
                <p
                  className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${
                    geocodeStatus.tone === 'ok'
                      ? 'border-[#14532D]/25 bg-[#ECF5EF] text-[#14532D]'
                      : geocodeStatus.tone === 'warn'
                        ? 'border-[#F28C28]/35 bg-[#FFF5EE] text-[#9A3412]'
                        : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {geocodeStatus.message}
                </p>
              )}

              {/* Public Location Visibility Toggle */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      value: 'approximate' as LocationVisibility,
                      title: 'Approximate Public Area (Recommended)',
                      desc: 'Shows a ~500m neighbourhood circle publicly; hides exact street & house pin.',
                    },
                    {
                      value: 'exact' as LocationVisibility,
                      title: 'Exact Verified Pin',
                      desc: 'Shows exact coordinates on the map (ideal for guesthouses, commercial hubs, or roadside plots).',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = (form.locationVisibility ?? 'approximate') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, locationVisibility: opt.value }))}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#14532D] bg-[#ECF5EF]'
                          : 'border-[#E2E4DF] bg-white'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#141A17]">{opt.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#4B5750]">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              <PropertyMapCanvas
                language={language}
                heightClass="h-[280px]"
                center={
                  isValidCoordinatePair(form.latitude, form.longitude)
                    ? { lat: form.latitude as number, lng: form.longitude as number }
                    : CAMEROON_CITY_CENTROIDS[form.citySlug] ?? { lat: 3.848, lng: 11.5021 }
                }
                zoom={isValidCoordinatePair(form.latitude, form.longitude) ? 14 : 12}
                pickerMode
                pickerCoords={
                  isValidCoordinatePair(form.latitude, form.longitude)
                    ? { lat: form.latitude as number, lng: form.longitude as number }
                    : null
                }
                onPickCoordinates={(lat, lng) =>
                  setForm((p) => ({
                    ...p,
                    latitude: lat,
                    longitude: lng,
                    coordinateSource: 'owner_pin',
                  }))
                }
                ariaLabel="Property Location Coordinate Picker"
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.000001"
                  value={form.latitude ?? ''}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      latitude: e.target.value ? Number(e.target.value) : null,
                      coordinateSource: e.target.value ? 'owner_pin' : 'none',
                    }))
                  }
                  placeholder="Latitude (e.g. 3.8480)"
                  className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs font-mono"
                />
                <input
                  type="number"
                  step="0.000001"
                  value={form.longitude ?? ''}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      longitude: e.target.value ? Number(e.target.value) : null,
                      coordinateSource: e.target.value ? 'owner_pin' : 'none',
                    }))
                  }
                  placeholder="Longitude (e.g. 11.5021)"
                  className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs font-mono"
                />
              </div>

              {(() => {
                if (form.latitude === null && form.longitude === null) return null;
                const finding = detectSuspiciousCoordinates({
                  latitude: form.latitude,
                  longitude: form.longitude,
                  citySlug: form.citySlug,
                  countryCode: form.countryCode || 'CM',
                  coordinateStatus: 'unverified',
                });
                if (!finding) return null;
                return (
                  <p className="rounded-lg border border-[#F28C28]/40 bg-[#FFF5EE] px-3 py-2 text-[11px] font-medium text-[#9A3412]">
                    {finding.message}
                  </p>
                );
              })()}
            </div>
          </div>
        )}

        {/* STEP 5 — PRICING */}
        {step === 5 && (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-medium text-[#4B5750] sm:col-span-2">
                {isSale ? 'Total Sale Price (Integer XAF)' : 'Rental / Stay Price (Integer XAF)'}
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={form.priceMinorUnits ?? ''}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      priceMinorUnits: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                    }))
                  }
                  placeholder="e.g. 250000"
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#141A17]"
                />
              </label>

              <label className="block text-xs font-medium text-[#4B5750]">
                Currency
                <select
                  value={form.currency}
                  onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value as CurrencyCode }))}
                  className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 font-mono text-sm"
                >
                  <option value="XAF">XAF (FCFA)</option>
                  <option value="XOF">XOF</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
            </div>

            {form.priceMinorUnits && form.priceMinorUnits > 0 && (
              <div className="rounded-lg bg-[#ECF5EF] px-4 py-3 text-sm font-semibold text-[#14532D]">
                Formatted Price Preview:{' '}
                <span className="font-mono tabular-nums">
                  {formatMinorUnitsMoney(form.priceMinorUnits, form.currency, language)}
                </span>
                {!isSale && form.rentalPeriod ? ` / ${form.rentalPeriod}` : ''}
                {(() => {
                  const area =
                    isLand
                      ? form.landSizeSqm
                      : isCommercial
                        ? form.commercialFloorAreaSqm ?? form.buildingSizeSqm
                        : form.buildingSizeSqm ?? form.landSizeSqm;
                  const perSqm = computePricePerSqmMinorUnits(form.priceMinorUnits ?? 0, area);
                  return perSqm ? (
                    <span className="ml-3 font-mono text-xs text-[#4B5750]">
                      ({formatMinorUnitsMoney(perSqm, form.currency, language)} / m²)
                    </span>
                  ) : null;
                })()}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#141A17]">
                <input
                  type="checkbox"
                  checked={Boolean(form.isNegotiable)}
                  onChange={(e) => setForm((p) => ({ ...p, isNegotiable: e.target.checked }))}
                  className="h-4 w-4 accent-[#14532D]"
                />
                <span>Price is Negotiable</span>
              </label>

              {isLand && (
                <label className="flex items-center gap-2 text-xs font-medium text-[#4B5750]">
                  <span>Indicative Price per Standard Plot (optional XAF)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.pricePerPlotMinorUnits ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        pricePerPlotMinorUnits: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                      }))
                    }
                    placeholder="e.g. 15000000"
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1.5 font-mono text-xs text-[#141A17]"
                  />
                </label>
              )}
            </div>

            {!isSale && (
              <div>
                <p className="text-xs font-medium text-[#4B5750]">Billing Period</p>
                <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((period) => (
                    <button
                      key={period}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, rentalPeriod: period }))}
                      className={`rounded-lg border px-4 py-2.5 text-xs font-semibold capitalize ${
                        form.rentalPeriod === period
                          ? 'border-[#14532D] bg-[#14532D] text-white'
                          : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                      }`}
                    >
                      {period}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 6 — PHOTOGRAPHS & VIDEOS */}
        {step === 6 && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#14532D]/50 bg-[#F7F7F5] p-6 text-center hover:bg-[#ECF5EF]">
                <ImagePlus className="h-7 w-7 text-[#14532D]" />
                <span className="mt-2 text-sm font-semibold text-[#141A17]">Upload Property Photos</span>
                <span className="mt-1 text-xs text-[#4B5750]">
                  JPEG, PNG, WEBP · Max 10 MB each · Auto-optimized
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFilesSelected(e.target.files, 'image')}
                />
              </label>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E4DF] bg-[#F7F7F5] p-6 text-center hover:border-[#14532D]">
                <Film className="h-7 w-7 text-[#4B5750]" />
                <span className="mt-2 text-sm font-semibold text-[#141A17]">Upload Property Videos</span>
                <span className="mt-1 text-xs text-[#4B5750]">
                  MP4, WEBM, MOV · Max 50 MB each · Up to 3 videos
                </span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFilesSelected(e.target.files, 'video')}
                />
              </label>
            </div>

            {form.media.length === 0 ? (
              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-6 text-center text-xs text-[#4B5750]">
                No photos or videos uploaded yet. Real uploaded photos stay private in secure storage until your listing is approved by an administrator.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {form.media.map((item, idx) => (
                  <div
                    key={item.localId}
                    className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#F7F7F5]"
                  >
                    <div className="relative h-40 bg-[#141A17]">
                      {item.mediaType === 'video' ? (
                        item.previewUrl ? (
                          <video src={item.previewUrl} controls className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-white">
                            Video Tour
                          </div>
                        )
                      ) : item.previewUrl ? (
                        <img src={item.previewUrl} alt="Uploaded preview" className="h-full w-full object-cover" />
                      ) : null}

                      {item.isCover && item.mediaType === 'image' && (
                        <span className="absolute left-2 top-2 rounded bg-[#14532D] px-2 py-0.5 text-[11px] font-bold text-white">
                          Cover Photo
                        </span>
                      )}
                    </div>

                    <div className="space-y-2 p-3">
                      <div className="flex items-center justify-between text-[11px] text-[#4B5750]">
                        <span className="font-mono">
                          {item.mediaType.toUpperCase()} · {Math.round(item.fileSizeBytes / 1024)} KB
                        </span>
                        <span className="font-semibold">
                          {item.uploadStatus === 'uploaded'
                            ? 'Uploaded'
                            : item.uploadStatus === 'uploading'
                              ? `${item.progressPct ?? 40}%`
                              : item.uploadStatus === 'error'
                                ? 'Failed'
                                : 'Queued'}
                        </span>
                      </div>

                      {item.uploadStatus === 'error' && (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#B91C1C]">
                          <span className="truncate">{item.errorMessage || 'Upload failed'}</span>
                          {failedFiles[item.localId] && (
                            <button
                              type="button"
                              onClick={() =>
                                uploadSingleMediaFile(
                                  item.localId,
                                  failedFiles[item.localId],
                                  item.mediaType,
                                )
                              }
                              className="inline-flex items-center gap-1 font-semibold underline"
                            >
                              <RefreshCw className="h-3 w-3" /> Retry
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                        {item.mediaType === 'image' && !item.isCover && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                media: prev.media.map((m) => ({
                                  ...m,
                                  isCover: m.localId === item.localId,
                                })),
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded border border-[#E2E4DF] bg-white px-2 py-1 text-[11px] font-semibold text-[#141A17]"
                          >
                            <Star className="h-3 w-3 text-[#F28C28]" /> Set Cover
                          </button>
                        )}
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setForm((prev) => {
                                const next = [...prev.media];
                                [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                return { ...prev, media: next.map((m, i) => ({ ...m, sortOrder: i })) };
                              })
                            }
                            className="rounded border border-[#E2E4DF] bg-white p-1 disabled:opacity-40"
                            title="Move up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === form.media.length - 1}
                            onClick={() =>
                              setForm((prev) => {
                                const next = [...prev.media];
                                [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                return { ...prev, media: next.map((m, i) => ({ ...m, sortOrder: i })) };
                              })
                            }
                            className="rounded border border-[#E2E4DF] bg-white p-1 disabled:opacity-40"
                            title="Move down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => {
                                const remaining = prev.media.filter((m) => m.localId !== item.localId);
                                if (!remaining.some((m) => m.isCover && m.mediaType === 'image')) {
                                  const firstImg = remaining.find((m) => m.mediaType === 'image');
                                  if (firstImg) firstImg.isCover = true;
                                }
                                return { ...prev, media: remaining.map((m, i) => ({ ...m, sortOrder: i })) };
                              })
                            }
                            className="rounded border border-[#B91C1C]/30 bg-white p-1 text-[#B91C1C]"
                            title="Remove media"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* STEP 7 — ADDITIONAL DETAILS & AMENITIES */}
        {step === 7 && (
          <div className="mt-5 space-y-5">
            <div>
              <p className="text-xs font-medium text-[#4B5750]">Amenities & Utilities</p>
              <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {PHASE3_ADDITIONAL_AMENITIES.map((am) => {
                  const active = form.amenities.includes(am.slug);
                  return (
                    <button
                      key={am.slug}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          amenities: p.amenities.includes(am.slug)
                            ? p.amenities.filter((s) => s !== am.slug)
                            : [...p.amenities, am.slug],
                        }))
                      }
                      className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-medium ${
                        active
                          ? 'border-[#14532D] bg-[#ECF5EF] text-[#14532D]'
                          : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                      }`}
                    >
                      <span>{language === 'fr' ? am.nameFr : am.nameEn}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block text-xs font-medium text-[#4B5750]">
              Additional Notes / Viewing Instructions
              <textarea
                rows={4}
                value={form.additionalNotes}
                onChange={(e) => setForm((p) => ({ ...p, additionalNotes: e.target.value }))}
                placeholder="Caution deposit terms, inspection hours, access instructions..."
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-sm"
              />
            </label>

            {/* Private Supporting Documents (Admin Review Only) */}
            {(isSale || isLand || isCommercial) && (
              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <FileLock2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14532D]" />
                  <div>
                    <p className="text-xs font-bold text-[#141A17]">
                      Private Supporting Documents (Admin Verification Only — Never Public)
                    </p>
                    <p className="text-[11px] text-[#4B5750]">
                      Attach Titre Foncier scans, site plans, building permits, or commercial lease terms in private storage. Buyers only see a document count badge.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as PrivateDocumentType)}
                    className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                  >
                    {(Object.keys(DOCUMENT_TYPE_META) as PrivateDocumentType[]).map((k) => (
                      <option key={k} value={k}>
                        {language === 'fr' ? DOCUMENT_TYPE_META[k].labelFr : DOCUMENT_TYPE_META[k].labelEn}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="Document label (optional)"
                    className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                  />

                  <label className="flex cursor-pointer items-center justify-center rounded-lg border border-[#14532D] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#ECF5EF]">
                    <span>{uploadingDoc ? 'Uploading...' : 'Attach PDF / Scan'}</span>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={uploadingDoc}
                      className="hidden"
                      onChange={(e) => {
                        handleUploadPrivateDoc(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {privateDocs.length > 0 && (
                  <div className="space-y-1.5 border-t border-[#E2E4DF] pt-2.5 text-xs">
                    {privateDocs.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 rounded bg-white px-3 py-1.5">
                        <span className="truncate font-medium text-[#141A17]">
                          {d.title} ({d.documentType.replace(/_/g, ' ')})
                        </span>
                        <span className="font-mono text-[11px] text-[#14532D]">{d.reviewStatus}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 8 — ADVERTISER INFORMATION & AGENCY MEMBERSHIP */}
        {step === 8 && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
              <p className="text-xs text-[#4B5750]">Authenticated Advertiser Account</p>
              <p className="mt-1 text-sm font-bold text-[#141A17]">{session.user.email}</p>
            </div>

            <div>
              <p className="text-xs font-medium text-[#4B5750]">Advertiser Role on This Listing</p>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ADVERTISER_ROLES.map((role) => {
                  const selected = form.advertiserRole === role.value;
                  return (
                    <button
                      key={role.value}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          advertiserRole: role.value,
                          agencyId:
                            role.value === 'agency_representative'
                              ? p.agencyId ?? agencies[0]?.id ?? null
                              : null,
                        }))
                      }
                      className={`rounded-xl border p-4 text-left ${
                        selected
                          ? 'border-[#14532D] bg-[#ECF5EF] text-[#14532D]'
                          : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                      }`}
                    >
                      <p className="text-sm font-semibold">
                        {language === 'fr' ? role.labelFr : role.labelEn}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {form.advertiserRole === 'agency_representative' && (
              <div className="space-y-4 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#141A17]">
                  <Building2 className="h-4 w-4 text-[#14532D]" />
                  <span>Verified Agency Selection</span>
                </div>
                {agencies.length === 0 ? (
                  <p className="text-xs text-[#991B1B]">
                    Your account does not belong to an active agency in <code className="font-mono">agency_members</code>. Select Individual Owner or Independent Agent, or ask an agency owner to add you first.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-medium text-[#4B5750]">
                      Select Agency
                      <select
                        value={form.agencyId ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            agencyId: e.target.value || null,
                            assignedAgentUserId: null,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                      >
                        <option value="">Choose active agency...</option>
                        {agencies.map((ag) => (
                          <option key={ag.id} value={ag.id}>
                            {ag.name} ({ag.memberRole})
                          </option>
                        ))}
                      </select>
                    </label>

                    {selectedAgency && selectedAgency.canAssignAgents && (
                      <label className="block text-xs font-medium text-[#4B5750]">
                        Responsible Agency Agent (optional)
                        <select
                          value={form.assignedAgentUserId ?? ''}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              assignedAgentUserId: e.target.value || null,
                            }))
                          }
                          className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2.5 text-sm"
                        >
                          <option value="">Unassigned (self)</option>
                          {selectedAgency.members.map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.fullName} ({m.agencyRole})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 9 — REVIEW & SUBMIT */}
        {step === 9 && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] p-4 text-xs font-medium text-[#14532D]">
              {t.owner.adminReviewNotice}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4B5750]">Category & Type</span>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-semibold text-[#14532D] underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-2 text-sm font-bold text-[#141A17]">
                  {form.categorySlug} · {form.propertyType}
                </p>
              </div>

              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4B5750]">Pricing</span>
                  <button
                    type="button"
                    onClick={() => setStep(5)}
                    className="text-xs font-semibold text-[#14532D] underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-2 font-mono text-base font-bold tabular-nums text-[#14532D]">
                  {form.priceMinorUnits
                    ? formatMinorUnitsMoney(form.priceMinorUnits, form.currency, language)
                    : 'Not set'}
                  {!isSale && form.rentalPeriod ? ` / ${form.rentalPeriod}` : ''}
                </p>
              </div>

              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4B5750]">Property Information</span>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs font-semibold text-[#14532D] underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-2 text-sm font-bold text-[#141A17]">{form.title || 'Untitled'}</p>
                <p className="mt-1 line-clamp-3 text-xs text-[#4B5750]">{form.description}</p>
              </div>

              <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4B5750]">Location & Media</span>
                  <button
                    type="button"
                    onClick={() => setStep(4)}
                    className="text-xs font-semibold text-[#14532D] underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-2 text-sm font-semibold text-[#141A17]">
                  {form.neighbourhood ? `${form.neighbourhood}, ` : ''}
                  {form.citySlug} ({form.regionCode})
                </p>
                <p className="mt-1 text-xs text-[#4B5750]">
                  {form.media.filter((m) => m.uploadStatus === 'uploaded').length} uploaded media file(s) ·{' '}
                  {form.amenities.length} amenities selected
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Step Footer Controls */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEFEA] pt-5">
          <button
            type="button"
            disabled={step <= 1 || busy}
            onClick={() => {
              setError(null);
              setStep((s) => Math.max(1, s - 1));
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-white px-4 py-2.5 text-xs font-semibold text-[#141A17] disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {step < 9 ? (
              <button
                type="button"
                onClick={() => {
                  const errMsg = validateCurrentStep(step);
                  if (errMsg) {
                    setError(errMsg);
                    return;
                  }
                  setError(null);
                  setStep((s) => Math.min(9, s + 1));
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
              >
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitFinal}
                className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{busy ? 'Submitting...' : t.owner.submitForApproval}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
