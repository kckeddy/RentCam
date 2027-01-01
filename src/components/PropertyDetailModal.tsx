import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Bookmark,
  Building2,
  Calendar,
  CheckCircle2,
  Compass,
  FileLock2,
  Flag,
  Gavel,
  Landmark,
  MapPin,
  Maximize2,
  MessageSquare,
  Share2,
  ShieldCheck,
  Trees,
  X,
} from 'lucide-react';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import {
  LEGAL_DISCLAIMER_EN,
  LEGAL_DISCLAIMER_FR,
  LISTING_STATUS_META,
} from '../../shared/constants/marketplace';
import { getTranslations } from '../../shared/i18n/translations';
import {
  CAMEROON_CITY_CENTROIDS,
  formatApproxDistanceLabel,
  isValidCoordinatePair,
} from '../../shared/geo/geospatial';
import {
  computePricePerSqmMinorUnits,
  convertSqmToHectares,
} from '../../shared/validation/transactions';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  NearbyPlaceCategory,
  NearbyPlaceItem,
  PropertyListing,
} from '../../shared/types/marketplace';
import { PropertyDetailGallery, PropertyPhoto } from './PropertyMedia';
import { PropertyMapCanvas } from './PropertyMapCanvas';
import { TrustBadgeBar } from './TrustBadgeBar';
import { ReviewsSection } from './ReviewsSection';
import { ReputationProfileModal } from './ReputationProfileModal';
import type { StartConversationContext } from './CommunicationCentre';

const NEARBY_CATEGORY_OPTIONS: { id: NearbyPlaceCategory; labelEn: string; labelFr: string }[] = [
  { id: 'schools', labelEn: 'Schools', labelFr: 'Ecoles' },
  { id: 'hospitals', labelEn: 'Hospitals', labelFr: 'Hopitaux' },
  { id: 'markets', labelEn: 'Markets', labelFr: 'Marches' },
  { id: 'transport', labelEn: 'Transport', labelFr: 'Transport' },
  { id: 'shopping', labelEn: 'Shopping', labelFr: 'Commerces' },
  { id: 'universities', labelEn: 'Universities', labelFr: 'Universites' },
  { id: 'restaurants', labelEn: 'Restaurants', labelFr: 'Restaurants' },
];

type ModalActionTab = 'message' | 'viewing' | 'offer';

const VIEWING_TIME_SLOTS = [
  '08:00',
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
];

function nextWeekIsoDate(): string {
  const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function PropertyDetailModal({
  property,
  language,
  session,
  isSaved,
  onClose,
  onToggleSave,
  onOpenAuth,
  onSelectProperty,
  onOpenGuesthouseBooking,
  onOpenBuyerHub,
  onStartRealtimeChat,
}: {
  property: PropertyListing;
  language: SupportedLanguage;
  session: Session | null;
  isSaved: boolean;
  onClose: () => void;
  onToggleSave: (propertyId: string) => void;
  onOpenAuth: () => void;
  onSelectProperty: (prop: PropertyListing) => void;
  onOpenGuesthouseBooking: (propertyId: string) => void;
  onOpenBuyerHub: () => void;
  onStartRealtimeChat?: (context: StartConversationContext) => void;
}) {
  const t = getTranslations(language);
  const [detail, setDetail] = useState<PropertyListing>(property);
  const [sameSeller, setSameSeller] = useState<PropertyListing[]>([]);
  const [similarListings, setSimilarListings] = useState<PropertyListing[]>([]);

  const isBuyListing =
    detail.listingType === 'buy' ||
    detail.categorySlug === 'residential-buy' ||
    detail.categorySlug === 'land-buy' ||
    detail.categorySlug === 'commercial-buy';

  const [actionTab, setActionTab] = useState<ModalActionTab>(
    isBuyListing ? 'offer' : 'message',
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Message Seller state
  const [enquiryType, setEnquiryType] = useState<
    'general' | 'rental' | 'purchase' | 'viewing' | 'commercial_lease' | 'land_enquiry'
  >(
    detail.categorySlug === 'land-buy'
      ? 'land_enquiry'
      : detail.categorySlug === 'commercial-rent'
        ? 'commercial_lease'
        : isBuyListing
          ? 'purchase'
          : 'rental',
  );
  const [messageText, setMessageText] = useState('');

  // Viewing request state
  const [preferredDate, setPreferredDate] = useState(nextWeekIsoDate);
  const [preferredTime, setPreferredTime] = useState('10:00');
  const [meetingNotes, setMeetingNotes] = useState('');

  // Purchase Offer state
  const [offerAmountInput, setOfferAmountInput] = useState(String(property.priceMinorUnits || ''));
  const [financingNote, setFinancingNote] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [disclaimerAck, setDisclaimerAck] = useState(false);

  // Report state
  const [showReportBox, setShowReportBox] = useState(false);
  const [reportReason, setReportReason] = useState<
    | 'inaccurate_info'
    | 'suspected_scam'
    | 'fake_property'
    | 'unauthorized_listing'
    | 'suspicious_seller'
    | 'already_taken'
    | 'inappropriate_content'
    | 'duplicate_listing'
    | 'misleading_pricing'
    | 'wrong_location'
    | 'inaccurate_coordinates'
    | 'other'
  >('inaccurate_info');
  const [reportDetails, setReportDetails] = useState('');
  const [reputationOpen, setReputationOpen] = useState(false);

  // Phase 6 Nearby Places state
  const [activeNearbyCats, setActiveNearbyCats] = useState<NearbyPlaceCategory[]>([]);
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlaceItem[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyNotice, setNearbyNotice] = useState<string | null>(null);

  useEffect(() => {
    setDetail(property);
    setOfferAmountInput(String(property.priceMinorUnits || ''));
    setFeedback(null);
    setErrorMsg(null);
    setShowReportBox(false);
    setActionTab(
      property.listingType === 'buy' ||
        property.categorySlug === 'residential-buy' ||
        property.categorySlug === 'land-buy' ||
        property.categorySlug === 'commercial-buy'
        ? 'offer'
        : 'message',
    );

    let cancelled = false;
    fetch(`/api/marketplace/properties/${property.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.property) return;
        setDetail(json.property);
        setSameSeller(json.sameSellerProperties ?? []);
        setSimilarListings(json.similarProperties ?? []);
      })
      .catch(() => {});

    fetch(`/api/marketplace/properties/${property.id}/view`, { method: 'POST' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.ok && typeof json.viewCount === 'number' && json.viewCount > 0) {
          setDetail((prev) => ({ ...prev, viewCount: json.viewCount }));
        }
      })
      .catch(() => {});

    if (session?.access_token) {
      fetch(`/api/marketplace/recently-viewed/${property.id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [property, session?.access_token]);

  useEffect(() => {
    if (
      activeNearbyCats.length === 0 ||
      !isValidCoordinatePair(detail.latitude, detail.longitude)
    ) {
      setNearbyPlaces([]);
      setNearbyNotice(null);
      return;
    }
    let cancelled = false;
    setNearbyLoading(true);
    setNearbyNotice(null);
    const params = new URLSearchParams({
      lat: String(detail.latitude),
      lng: String(detail.longitude),
      categories: activeNearbyCats.join(','),
      radiusMeters: '2500',
    });
    fetch(`/api/geo/nearby-places?${params.toString()}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        setNearbyPlaces(json.items ?? []);
        if (json.message && (!json.items || json.items.length === 0)) {
          setNearbyNotice(String(json.message));
        } else if (!json.items || json.items.length === 0) {
          setNearbyNotice(
            language === 'fr'
              ? 'Aucun lieu OpenStreetMap trouve dans un rayon de 2,5 km pour ces categories.'
              : 'No OpenStreetMap amenities found within 2.5 km for the selected layers.',
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNearbyPlaces([]);
          setNearbyNotice('Nearby places lookup temporarily unavailable.');
        }
      })
      .finally(() => {
        if (!cancelled) setNearbyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeNearbyCats, detail.latitude, detail.longitude, language]);

  const statusMeta = LISTING_STATUS_META[detail.moderationStatus] ?? LISTING_STATUS_META.published;
  const verifiedSeller =
    detail.advertiser?.verificationStatus === 'verified' ||
    detail.advertiser?.agencyVerificationStatus === 'verified';
  const areaForPerSqm =
    detail.categorySlug === 'land-buy'
      ? detail.landSizeSqm
      : detail.commercialSpec?.floorAreaSqm ?? detail.buildingSizeSqm ?? detail.landSizeSqm;
  const pricePerSqm =
    detail.pricePerSqmMinorUnits ??
    detail.landSpec?.pricePerSqmMinorUnits ??
    computePricePerSqmMinorUnits(detail.priceMinorUnits, areaForPerSqm);
  const landHectares =
    detail.landSpec?.plotSizeHectares ?? convertSqmToHectares(detail.landSizeSqm);

  const handleStartConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/transactions/conversations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: detail.id,
          enquiryType,
          subject: `${detail.title} (${detail.cityName})`,
          message: messageText.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Unable to send message.');
      }
      setMessageText('');
      setFeedback(
        language === 'fr'
          ? 'Message envoye au vendeur. Suivez la conversation dans votre Espace Acheteur.'
          : 'Message sent to the seller. Track replies in your Buyer Hub.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleViewing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/transactions/viewings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: detail.id,
          preferredDate,
          preferredTime,
          meetingNotes: meetingNotes.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Unable to request viewing.');
      }
      setMeetingNotes('');
      setFeedback(
        language === 'fr'
          ? `Demande de visite envoyee pour le ${preferredDate} a ${preferredTime} (heure du Cameroun).`
          : `Viewing request sent for ${preferredDate} at ${preferredTime} (Africa/Douala).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to schedule viewing.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    const parsedAmount = Number.parseInt(offerAmountInput, 10);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Enter a valid positive integer offer amount in XAF.');
      return;
    }
    if (!disclaimerAck) {
      setErrorMsg(t.transactions.offerDisclaimer);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `offer-${crypto.randomUUID()}`
          : `offer-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const res = await fetch('/api/transactions/offers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: detail.id,
          offerAmountMinorUnits: parsedAmount,
          financingNote: financingNote.trim() || undefined,
          message: offerMessage.trim() || undefined,
          disclaimerAcknowledged: true,
          idempotencyKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Unable to submit purchase offer.');
      }
      setOfferMessage('');
      setFinancingNote('');
      setFeedback(
        language === 'fr'
          ? 'Offre d’achat enregistree et transmise au vendeur. Aucun paiement n’est preleve en ligne.'
          : 'Purchase offer recorded and delivered to the seller. No payment is collected online.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit purchase offer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const useMarketplaceLegacy =
        reportReason === 'inaccurate_coordinates' || reportReason === 'duplicate_listing';
      const endpoint = useMarketplaceLegacy ? '/api/marketplace/reports' : '/api/trust/reports';
      const payload = useMarketplaceLegacy
        ? {
            propertyId: detail.id,
            reason: reportReason,
            details: reportDetails.trim() || undefined,
          }
        : {
            entityType: 'property' as const,
            entityId: detail.id,
            reason: reportReason,
            details: reportDetails.trim() || undefined,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to submit report.');
      setReportDetails('');
      setShowReportBox(false);
      setFeedback(
        json.confidentialReporterNotice ||
          (language === 'fr'
            ? 'Signalement transmis de maniere confidentielle a la moderation RENTCAM.'
            : 'Report submitted confidentially for RENTCAM Trust & Safety moderation.'),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:p-4 rentcam-fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={detail.title}
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#E2E4DF] bg-white p-4 space-y-5 shadow-xl sm:p-6 sm:space-y-6 rentcam-modal-in"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#EFEFEA] pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B5750]">
              <span className="font-mono uppercase tracking-wide text-[#14532D] font-semibold">
                {detail.categorySlug.replace(/-/g, ' ')}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{detail.propertyType.replace(/_/g, ' ')}</span>
              {detail.moderationStatus === 'under_offer' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="rounded bg-[#FEF3C7] px-2 py-0.5 font-semibold text-[#92400E]">
                    {t.transactions.underOfferBadge}
                  </span>
                </>
              )}
              {detail.moderationStatus === 'sold' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="rounded bg-[#EFEFEA] px-2 py-0.5 font-semibold text-[#4B5750]">
                    {t.transactions.soldDeclaredBadge}
                  </span>
                </>
              )}
              {(detail.viewCount ?? 0) > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{detail.viewCount} views</span>
                </>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
              <p className="font-mono text-2xl font-bold tabular-nums text-[#14532D]">
                {formatMinorUnitsMoney(detail.priceMinorUnits, detail.currency, language)}
                {detail.rentalPeriod ? (
                  <span className="font-sans text-sm font-medium text-[#4B5750]">
                    {' '}
                    / {detail.rentalPeriod}
                  </span>
                ) : null}
              </p>
              {(detail.isNegotiable || detail.saleDetails?.isNegotiable || detail.landSpec?.isNegotiable) && (
                <span className="text-xs font-semibold text-[#F28C28]">
                  · {t.transactions.negotiableBadge}
                </span>
              )}
              {pricePerSqm !== null && (
                <span className="font-mono text-xs text-[#4B5750]">
                  ({formatMinorUnitsMoney(pricePerSqm, detail.currency, language)} / m²)
                </span>
              )}
            </div>

            <h3 className="mt-1 font-display text-2xl font-bold text-[#141A17]">
              {detail.title}
            </h3>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-[#4B5750]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
              <span>
                {[detail.address, detail.neighbourhood, detail.cityName, detail.regionCode, 'Cameroon']
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close property details"
            className="shrink-0 rounded-lg border border-[#E2E4DF] p-2 text-[#4B5750] hover:text-[#141A17]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Media Gallery */}
        <PropertyDetailGallery
          images={detail.images}
          title={detail.title}
          categorySlug={detail.categorySlug}
          propertyType={detail.propertyType}
          language={language}
        />

        {/* Description */}
        <div>
          <h4 className="font-display text-sm font-bold text-[#141A17]">
            {language === 'fr' ? 'Description du bien' : 'Property Overview'}
          </h4>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[#4B5750]">
            {detail.description}
          </p>
          {detail.additionalNotes && (
            <p className="mt-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-xs text-[#4B5750]">
              <strong className="text-[#141A17]">Notes:</strong> {detail.additionalNotes}
            </p>
          )}
        </div>

        {/* Core Specifications */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs sm:grid-cols-4">
          <div>
            <span className="text-[#78837C]">Status</span>
            <p className="mt-0.5 font-semibold text-[#141A17]">
              {language === 'fr' ? statusMeta.labelFr : statusMeta.labelEn}
            </p>
          </div>
          <div>
            <span className="text-[#78837C]">Condition</span>
            <p className="mt-0.5 font-semibold capitalize text-[#141A17]">
              {(detail.propertyCondition ?? 'good').replace(/_/g, ' ')}
            </p>
          </div>
          {detail.categorySlug !== 'land-buy' && (
            <div>
              <span className="text-[#78837C]">Furnishing</span>
              <p className="mt-0.5 font-semibold capitalize text-[#141A17]">
                {detail.furnishedStatus.replace(/_/g, ' ')}
              </p>
            </div>
          )}
          {detail.bedrooms !== null && (
            <div>
              <span className="text-[#78837C]">Bedrooms</span>
              <p className="mt-0.5 font-mono font-semibold text-[#141A17]">{detail.bedrooms}</p>
            </div>
          )}
          {detail.bathrooms !== null && (
            <div>
              <span className="text-[#78837C]">Bathrooms</span>
              <p className="mt-0.5 font-mono font-semibold text-[#141A17]">{detail.bathrooms}</p>
            </div>
          )}
          {detail.buildingSizeSqm !== null && (
            <div>
              <span className="text-[#78837C]">Building Area</span>
              <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                {detail.buildingSizeSqm} m²
              </p>
            </div>
          )}
          {detail.landSizeSqm !== null && (
            <div>
              <span className="text-[#78837C]">Land Area</span>
              <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                {detail.landSizeSqm} m²{landHectares ? ` (${landHectares} ha)` : ''}
              </p>
            </div>
          )}
        </div>

        {/* Category-Specific Specs: Residential Sale */}
        {(detail.saleDetails || detail.categorySlug === 'residential-buy') && (
          <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
              <Landmark className="h-4 w-4" />
              <span>
                {language === 'fr' ? 'Details de vente residentielle' : 'Residential Sale Specifications'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-[#78837C]">Seller Category</span>
                <p className="mt-0.5 font-semibold capitalize text-[#141A17]">
                  {(detail.saleDetails?.sellerType ?? detail.advertiserRole ?? 'individual_owner').replace(/_/g, ' ')}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Ready for Occupation</span>
                <p className="mt-0.5 font-semibold text-[#141A17]">
                  {(detail.saleDetails?.readyForOccupation ?? detail.readyForOccupation) ? 'Yes' : 'Not specified'}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Year Built</span>
                <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                  {detail.saleDetails?.yearBuilt ?? '—'}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Title Claim</span>
                <p className="mt-0.5 font-semibold text-[#141A17]">
                  {detail.saleDetails?.titleDeedAvailable ? 'Declared by seller' : 'Check with seller'}
                </p>
              </div>
            </div>
            <p className="rounded-lg bg-[#FAF6EC] p-2.5 text-[11px] leading-relaxed text-[#6B4F12]">
              {language === 'fr' ? t.transactions.titleDisclaimer : t.transactions.titleDisclaimer}
            </p>
          </div>
        )}

        {/* Category-Specific Specs: Land Marketplace */}
        {(detail.landSpec || detail.categorySlug === 'land-buy') && (
          <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
              <Trees className="h-4 w-4" />
              <span>{language === 'fr' ? 'Fiche technique du terrain' : 'Land Plot Specifications'}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-[#78837C]">Plot Dimensions</span>
                <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                  {detail.landSpec?.dimensionsLabel || detail.landDimensions || '—'}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Zoning</span>
                <p className="mt-0.5 font-semibold capitalize text-[#141A17]">
                  {(detail.landSpec?.zoningClassification || detail.zoningType || 'unspecified').replace(/_/g, ' ')}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Declared Title</span>
                <p className="mt-0.5 font-semibold capitalize text-[#141A17]">
                  {(detail.landSpec?.titleStatus || detail.landDocumentation || 'unspecified').replace(/_/g, ' ')}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Utilities & Access</span>
                <p className="mt-0.5 font-semibold text-[#141A17]">
                  {[
                    detail.landSpec?.roadAccess && 'Road',
                    detail.landSpec?.electricityAvailable && 'ENEO',
                    detail.landSpec?.waterAvailable && 'Water',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Confirm on site'}
                </p>
              </div>
            </div>
            {detail.landSpec?.pricePerPlotMinorUnits ? (
              <p className="text-xs text-[#4B5750]">
                Indicative price per plot:{' '}
                <strong className="font-mono text-[#14532D]">
                  {formatMinorUnitsMoney(detail.landSpec.pricePerPlotMinorUnits, detail.currency, language)}
                </strong>
              </p>
            ) : null}
            <p className="rounded-lg bg-[#FAF6EC] p-2.5 text-[11px] leading-relaxed text-[#6B4F12]">
              {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
            </p>
          </div>
        )}

        {/* Category-Specific Specs: Commercial */}
        {(detail.commercialSpec ||
          detail.categorySlug === 'commercial-rent' ||
          detail.categorySlug === 'commercial-buy') && (
          <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
              <Building2 className="h-4 w-4" />
              <span>
                {language === 'fr' ? 'Caracteristiques commerciales' : 'Commercial Property Specifications'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-[#78837C]">Commercial Mode</span>
                <p className="mt-0.5 font-semibold uppercase text-[#141A17]">
                  {detail.commercialSpec?.transactionMode ??
                    (detail.categorySlug === 'commercial-buy' ? 'sale' : 'rent')}
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Floor Area</span>
                <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                  {detail.commercialSpec?.floorAreaSqm ?? detail.buildingSizeSqm ?? '—'} m²
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Floors / Parking</span>
                <p className="mt-0.5 font-mono font-semibold text-[#141A17]">
                  {detail.commercialSpec?.floorsCount ?? 1} fl · {detail.commercialSpec?.parkingSpaces ?? 0} spots
                </p>
              </div>
              <div>
                <span className="text-[#78837C]">Power & Logistics</span>
                <p className="mt-0.5 font-semibold text-[#141A17]">
                  {[
                    detail.commercialSpec?.threePhasePower && '3-Phase Power',
                    detail.commercialSpec?.loadingBay && 'Loading Bay',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Standard'}
                </p>
              </div>
            </div>
            {detail.commercialSpec?.permittedUsage && (
              <p className="text-xs text-[#4B5750]">
                <strong className="text-[#141A17]">Permitted Usage:</strong>{' '}
                {detail.commercialSpec.permittedUsage}
              </p>
            )}
            {detail.commercialSpec?.accessibilityNotes && (
              <p className="text-xs text-[#4B5750]">
                <strong className="text-[#141A17]">Accessibility:</strong>{' '}
                {detail.commercialSpec.accessibilityNotes}
              </p>
            )}
          </div>
        )}

        {/* Private Documents Privacy Badge + Coordinates Card */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-start gap-3 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs">
            <FileLock2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14532D]" />
            <div>
              <p className="font-semibold text-[#141A17]">
                Private Supporting Documents ({detail.documentsCount ?? 0})
              </p>
              <p className="mt-0.5 text-[#4B5750]">
                Land titles, site plans, and permits uploaded by sellers are stored in private non-public storage strictly for administrator review and are never exposed publicly.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs">
            <Compass className="mt-0.5 h-4 w-4 shrink-0 text-[#14532D]" />
            <div>
              <p className="font-semibold text-[#141A17]">
                Location Context · {detail.cityName} ({detail.regionCode})
              </p>
              <p className="mt-0.5 text-[#4B5750]">
                {detail.neighbourhood ? `${detail.neighbourhood} quarter · ` : 'Cameroon · '}
                {isValidCoordinatePair(detail.latitude, detail.longitude) && detail.longitude !== null
                  ? (detail.locationVisibility ?? 'approximate') === 'approximate'
                    ? t.geo.approximatePrivacyNotice
                    : `${t.geo.exactLocationNotice} (${detail.latitude.toFixed(4)}, ${detail.longitude.toFixed(4)})`
                  : t.geo.missingLocationNotice}
              </p>
            </div>
          </div>
        </div>

        {/* Phase 6 Interactive Location Map & Nearby Places */}
        <div className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-bold text-[#141A17]">
                {language === 'fr' ? 'Carte & Commodites a proximite' : 'Property Location Map & Nearby Places'}
              </h4>
              <p className="text-[11px] text-[#4B5750]">
                {isValidCoordinatePair(detail.latitude, detail.longitude)
                  ? (detail.locationVisibility ?? 'approximate') === 'approximate'
                    ? t.geo.approximatePrivacyNotice
                    : t.geo.exactLocationNotice
                  : t.geo.missingLocationNotice}
              </p>
            </div>
            {detail.distanceKm !== null && detail.distanceKm !== undefined && (
              <span className="rounded-md bg-[#ECF5EF] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#14532D]">
                {formatApproxDistanceLabel(detail.distanceKm, language)}
              </span>
            )}
          </div>

          {isValidCoordinatePair(detail.latitude, detail.longitude) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-semibold text-[#4B5750]">
                {t.geo.nearbyAmenities}:
              </span>
              {NEARBY_CATEGORY_OPTIONS.map((cat) => {
                const active = activeNearbyCats.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setActiveNearbyCats((prev) =>
                        prev.includes(cat.id) ? prev.filter((c) => c !== cat.id) : [...prev, cat.id],
                      )
                    }
                    className={`whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-[#14532D] bg-[#14532D] text-white'
                        : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17] hover:border-[#14532D]'
                    }`}
                  >
                    {language === 'fr' ? cat.labelFr : cat.labelEn}
                  </button>
                );
              })}
            </div>
          )}

          {(() => {
            const hasCoords = isValidCoordinatePair(detail.latitude, detail.longitude);
            const fallbackCity = CAMEROON_CITY_CENTROIDS[detail.citySlug] ?? {
              lat: 3.848,
              lng: 11.5021,
            };
            const mapCenter = hasCoords
              ? { lat: detail.latitude as number, lng: detail.longitude as number }
              : { lat: fallbackCity.lat, lng: fallbackCity.lng };

            return (
              <PropertyMapCanvas
                listings={hasCoords ? [detail] : []}
                language={language}
                heightClass="h-[280px]"
                center={mapCenter}
                zoom={hasCoords ? 14 : 12}
                selectedProperty={hasCoords ? detail : null}
                showPrivacyCircleForSinglePin={hasCoords}
                nearbyPlaces={nearbyPlaces}
                ariaLabel={`Map showing ${detail.title}`}
              />
            );
          })()}

          {nearbyLoading && (
            <p className="text-[11px] text-[#4B5750]">
              {language === 'fr' ? 'Chargement des lieux proches...' : 'Loading OpenStreetMap nearby places...'}
            </p>
          )}
          {nearbyNotice && <p className="text-[11px] text-[#6B4F12]">{nearbyNotice}</p>}
          {nearbyPlaces.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {nearbyPlaces.slice(0, 8).map((poi) => (
                <div
                  key={poi.id}
                  className="flex items-center justify-between rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] px-3 py-1.5 text-[11px]"
                >
                  <span className="truncate font-medium text-[#141A17]">
                    {poi.name}{' '}
                    <span className="capitalize text-[#78837C]">({poi.category})</span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono font-semibold text-[#14532D]">
                    ~{poi.distanceKm.toFixed(1)} km
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Advertiser Profile + Trust Badges + Save / Share / Report */}
        <div className="space-y-3 rounded-xl border border-[#E2E4DF] p-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-[#141A17]">
                  {detail.advertiser?.agencyName || detail.advertiser?.fullName || 'Property Owner'}
                </p>
                {verifiedSeller && (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#14532D]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {detail.advertiser?.agencyVerificationStatus === 'verified'
                      ? t.trust.verifiedAgency
                      : t.trust.identityVerified}
                  </span>
                )}
              </div>
              <p className="text-[#4B5750]">
                {(detail.advertiser?.accountCategory ?? detail.advertiserRole ?? 'owner').replace(/_/g, ' ')}
                {detail.advertiser?.agencyName && detail.advertiser?.fullName
                  ? ` · Contact: ${detail.advertiser.fullName}`
                  : ''}
              </p>
              <TrustBadgeBar badges={detail.trustBadges} language={language} />
            </div>

            <div className="flex flex-wrap gap-2">
              {onStartRealtimeChat && (!session || session.user.id !== detail.ownerId) && (
                <button
                  type="button"
                  onClick={() => {
                    if (!session) {
                      onOpenAuth();
                      return;
                    }
                    const convType = detail.agencyId
                      ? 'agency_communication'
                      : isBuyListing
                        ? 'property_purchase'
                        : detail.categorySlug === 'guesthouse-short-stay'
                          ? 'guesthouse_reservation'
                          : detail.categorySlug === 'residential-rent' || detail.categorySlug === 'commercial-rent'
                            ? 'rental_enquiry'
                            : 'property_enquiry';
                    onClose();
                    onStartRealtimeChat({
                      conversationType: convType,
                      propertyId: detail.id,
                      agencyId: detail.agencyId ?? undefined,
                      recipientUserId: detail.ownerId,
                      subject: detail.title,
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1.5 font-semibold text-white hover:bg-[#0F4224]"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{t.communication.messagesTab}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setReputationOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#14532D]/35 bg-[#ECF5EF] px-3 py-1.5 font-semibold text-[#14532D] hover:bg-[#E0EFE8]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t.trust.reputationProfileCta}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleSave(detail.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 font-semibold text-[#141A17]"
              >
                <Bookmark
                  className={`h-3.5 w-3.5 ${isSaved ? 'fill-[#F28C28] text-[#F28C28]' : ''}`}
                />
                <span>{isSaved ? 'Saved' : t.marketplace.saveProperty}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href);
                  setFeedback('Listing link copied to clipboard.');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 font-semibold text-[#141A17]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{t.marketplace.shareProperty}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowReportBox((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 font-semibold text-[#B91C1C]"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Report</span>
              </button>
            </div>
          </div>
        </div>

        {/* Phase 4 Guesthouse Quick Link Preserved */}
        {(detail.listingType === 'short_stay' ||
          detail.categorySlug === 'guesthouse-short-stay') && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#14532D]/25 bg-[#ECF5EF] p-4 text-xs">
            <p className="font-medium text-[#14532D]">{t.marketplace.shortStayAvailabilityNotice}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGuesthouseBooking(detail.id);
              }}
              className="shrink-0 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224]"
            >
              {t.hospitality.checkAvailabilityCta}
            </button>
          </div>
        )}

        {/* Buyer Transaction Action Center */}
        {detail.moderationStatus !== 'sold' && (
          <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {isBuyListing && (
                  <button
                    type="button"
                    onClick={() => setActionTab('offer')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                      actionTab === 'offer'
                        ? 'bg-[#14532D] text-white'
                        : 'border border-[#E2E4DF] bg-white text-[#141A17]'
                    }`}
                  >
                    <Gavel className="h-3.5 w-3.5" />
                    <span>{t.transactions.makeOfferCta}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActionTab('viewing')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                    actionTab === 'viewing'
                      ? 'bg-[#14532D] text-white'
                      : 'border border-[#E2E4DF] bg-white text-[#141A17]'
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>{t.transactions.scheduleViewingCta}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActionTab('message')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                    actionTab === 'message'
                      ? 'bg-[#14532D] text-white'
                      : 'border border-[#E2E4DF] bg-white text-[#141A17]'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{t.transactions.messageSellerCta}</span>
                </button>
              </div>

              {session && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBuyerHub();
                  }}
                  className="text-xs font-semibold text-[#14532D] underline"
                >
                  Open {t.transactions.buyerDashboardTab}
                </button>
              )}
            </div>

            {feedback && (
              <div className="flex items-center gap-2 rounded-lg border border-[#14532D]/30 bg-[#ECF5EF] p-3 text-xs font-semibold text-[#14532D]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] p-3 text-xs font-semibold text-[#991B1B]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Tab 1: Purchase Offer */}
            {actionTab === 'offer' && isBuyListing && (
              <form onSubmit={handleSubmitOffer} className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Offer Amount (Integer {detail.currency})
                    <input
                      type="number"
                      min={1}
                      step={1}
                      required
                      value={offerAmountInput}
                      onChange={(e) => setOfferAmountInput(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-sm font-bold text-[#141A17]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Financing / Payment Readiness Note (optional)
                    <input
                      type="text"
                      value={financingNote}
                      onChange={(e) => setFinancingNote(e.target.value)}
                      placeholder="e.g. Cash buyer, bank mortgage pre-approved..."
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#141A17]"
                    />
                  </label>
                </div>

                <label className="block text-xs font-medium text-[#4B5750]">
                  Offer Conditions / Message to Seller (optional)
                  <textarea
                    rows={2}
                    value={offerMessage}
                    onChange={(e) => setOfferMessage(e.target.value)}
                    placeholder="Subject to notary title verification at MINDCAF..."
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-2.5 text-xs text-[#141A17]"
                  />
                </label>

                <label className="flex items-start gap-2.5 rounded-lg border border-[#F28C28]/40 bg-[#FAF6EC] p-3 text-xs text-[#6B4F12]">
                  <input
                    type="checkbox"
                    checked={disclaimerAck}
                    onChange={(e) => setDisclaimerAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#14532D]"
                  />
                  <span>{t.transactions.offerDisclaimer}</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : t.transactions.makeOfferCta}
                </button>
              </form>
            )}

            {/* Tab 2: Schedule Viewing */}
            {actionTab === 'viewing' && (
              <form onSubmit={handleScheduleViewing} className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Preferred Date
                    <input
                      type="date"
                      required
                      value={preferredDate}
                      onChange={(e) => setPreferredDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#141A17]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#4B5750]">
                    Preferred Time (Africa/Douala · UTC+1)
                    <select
                      value={preferredTime}
                      onChange={(e) => setPreferredTime(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 font-mono text-xs text-[#141A17]"
                    >
                      {VIEWING_TIME_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot} (Douala)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block text-xs font-medium text-[#4B5750]">
                  Viewing Notes (optional)
                  <textarea
                    rows={2}
                    value={meetingNotes}
                    onChange={(e) => setMeetingNotes(e.target.value)}
                    placeholder="Any questions or landmark meeting notes..."
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-2.5 text-xs text-[#141A17]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                >
                  {submitting ? 'Scheduling...' : t.transactions.scheduleViewingCta}
                </button>
              </form>
            )}

            {/* Tab 3: Direct Message Thread */}
            {actionTab === 'message' && (
              <form onSubmit={handleStartConversation} className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141A17]">
                    Start Structured Seller Conversation
                  </span>
                  <select
                    value={enquiryType}
                    onChange={(e) => setEnquiryType(e.target.value as typeof enquiryType)}
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs"
                  >
                    <option value="purchase">Purchase enquiry</option>
                    <option value="land_enquiry">Land / Title enquiry</option>
                    <option value="commercial_lease">Commercial lease enquiry</option>
                    <option value="rental">Rental enquiry</option>
                    <option value="viewing">Viewing question</option>
                    <option value="general">General question</option>
                  </select>
                </div>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Ask about availability, title documents, commercial lease terms, or site visit..."
                  className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-xs text-[#141A17]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                >
                  {submitting ? 'Sending...' : t.transactions.messageSellerCta}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Report Box */}
        {showReportBox && (
          <form onSubmit={handleSendReport} className="space-y-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-4">
            <p className="text-xs font-semibold text-[#B91C1C]">{t.trust.reportConfidentialNote}</p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
              className="w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
            >
              <option value="suspected_scam">Suspected scam or advance-fee fraud</option>
              <option value="fake_property">Fake property or misleading photos</option>
              <option value="unauthorized_listing">Unauthorized listing (listed without permission)</option>
              <option value="suspicious_seller">Suspicious seller or agent behavior</option>
              <option value="inaccurate_info">Inaccurate property information</option>
              <option value="wrong_location">Wrong location or neighbourhood</option>
              <option value="inaccurate_coordinates">Inaccurate map pin / coordinates</option>
              <option value="already_taken">Already rented / sold</option>
              <option value="duplicate_listing">Duplicate listing</option>
              <option value="misleading_pricing">Misleading pricing</option>
              <option value="inappropriate_content">Inappropriate content</option>
              <option value="other">Other</option>
            </select>
            <textarea
              rows={2}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain why this listing appears suspicious, unauthorized, or inaccurate..."
              className="w-full rounded-lg border border-[#E2E4DF] bg-white p-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white"
            >
              Submit Confidential Report
            </button>
          </form>
        )}

        {/* Phase 7 Reviews & Ratings */}
        <ReviewsSection
          language={language}
          session={session}
          propertyId={detail.id}
          onOpenAuth={onOpenAuth}
        />

        {/* Same Seller Other Listings */}
        {sameSeller.length > 0 && (
          <div className="border-t border-[#EFEFEA] pt-4">
            <h4 className="font-display text-sm font-bold text-[#141A17]">
              More from this Seller / Agency ({sameSeller.length})
            </h4>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              {sameSeller.map((item) => {
                const img = item.images.find((i) => i.isCover)?.publicUrl ?? item.images[0]?.publicUrl ?? null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectProperty(item)}
                    className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] text-left hover:border-[#14532D]"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <PropertyPhoto
                        src={img}
                        alt={item.title}
                        categorySlug={item.categorySlug}
                        propertyType={item.propertyType}
                        language={language}
                        compact
                      />
                    </div>
                    <div className="p-2.5">
                      <p className="font-mono text-xs font-bold text-[#14532D]">
                        {formatMinorUnitsMoney(item.priceMinorUnits, item.currency, language)}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs font-semibold text-[#141A17]">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#4B5750]">{item.cityName}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Similar Listings */}
        {similarListings.length > 0 && (
          <div className="border-t border-[#EFEFEA] pt-4">
            <h4 className="font-display text-sm font-bold text-[#141A17]">
              Similar Approved Listings ({similarListings.length})
            </h4>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              {similarListings.map((item) => {
                const img = item.images.find((i) => i.isCover)?.publicUrl ?? item.images[0]?.publicUrl ?? null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectProperty(item)}
                    className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] text-left hover:border-[#14532D]"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <PropertyPhoto
                        src={img}
                        alt={item.title}
                        categorySlug={item.categorySlug}
                        propertyType={item.propertyType}
                        language={language}
                        compact
                      />
                    </div>
                    <div className="p-2.5">
                      <p className="font-mono text-xs font-bold text-[#14532D]">
                        {formatMinorUnitsMoney(item.priceMinorUnits, item.currency, language)}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs font-semibold text-[#141A17]">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#4B5750]">
                        {item.cityName}
                        {item.landSizeSqm ? ` · ${item.landSizeSqm} m²` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {reputationOpen && (
        <ReputationProfileModal
          targetType={detail.agencyId ? 'agency' : 'owner'}
          targetId={detail.agencyId ?? detail.ownerId}
          language={language}
          session={session}
          onClose={() => setReputationOpen(false)}
          onOpenAuth={onOpenAuth}
          onStartMessage={
            onStartRealtimeChat
              ? () => {
                  setReputationOpen(false);
                  onClose();
                  onStartRealtimeChat({
                    conversationType: detail.agencyId ? 'agency_communication' : 'property_enquiry',
                    propertyId: detail.id,
                    agencyId: detail.agencyId ?? undefined,
                    recipientUserId: detail.ownerId,
                    subject: detail.agencyId
                      ? detail.advertiser?.agencyName || detail.title
                      : detail.title,
                  });
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
