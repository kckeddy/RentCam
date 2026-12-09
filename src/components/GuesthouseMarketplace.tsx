import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeft,
  BedDouble,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  Hotel,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import { CAMEROON_CITIES, formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import {
  addDaysToDateOnly,
  buildStayQuote,
  getDoualaTodayDateString,
} from '../../shared/validation/guesthouse';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  GuesthouseSummary,
  GuesthouseType,
  ReservationRecord,
  RoomAvailabilityDay,
  RoomTypeRecord,
  StayQuote,
} from '../../shared/types/guesthouse';
import { CATEGORY_CARD_IMAGES, DESTINATION_IMAGES } from '../constants/visualAssets';
import { useSupabaseVisualAssets } from '../hooks/useSupabaseVisualAssets';
import { PropertyPhoto } from './PropertyMedia';

const GUESTHOUSE_TYPE_LABELS: { id: GuesthouseType | ''; en: string; fr: string }[] = [
  { id: '', en: 'All Stays', fr: 'Tous les sejours' },
  { id: 'guesthouse', en: 'Guesthouses', fr: 'Maisons d’hotes' },
  { id: 'short_stay_apartment', en: 'Short-Stay Apartments', fr: 'Appartements meubles' },
  { id: 'furnished_studio', en: 'Furnished Studios', fr: 'Studios meubles' },
  { id: 'villa_stay', en: 'Villa Stays', fr: 'Villas de vacances' },
  { id: 'serviced_residence', en: 'Serviced Residences', fr: 'Residences hotelieres' },
  { id: 'hotel_suite', en: 'Hotel Suites', fr: 'Suites' },
];

export function GuesthouseMarketplace({
  language,
  session,
  initialGuesthouseId,
  onClearInitialGuesthouse,
  onOpenAuth,
  onOpenReservations,
  onStartGuesthouseChat,
}: {
  language: SupportedLanguage;
  session: Session | null;
  initialGuesthouseId?: string | null;
  onClearInitialGuesthouse?: () => void;
  onOpenAuth: () => void;
  onOpenReservations: () => void;
  onStartGuesthouseChat?: (guesthouse: GuesthouseSummary) => void;
}) {
  const t = getTranslations(language);
  const { resolveHomeCardUrl, resolveDestinationUrl } = useSupabaseVisualAssets();
  const todayStr = useMemo(() => getDoualaTodayDateString(), []);

  // Search state
  const [destination, setDestination] = useState('');
  const [citySlug, setCitySlug] = useState('');
  const [guesthouseType, setGuesthouseType] = useState<GuesthouseType | ''>('');
  const [checkInDate, setCheckInDate] = useState(addDaysToDateOnly(todayStr, 1));
  const [checkOutDate, setCheckOutDate] = useState(addDaysToDateOnly(todayStr, 3));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [roomsRequested, setRoomsRequested] = useState(1);
  const [useDateFilter, setUseDateFilter] = useState(false);
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');

  const [guesthouses, setGuesthouses] = useState<GuesthouseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selected guesthouse detail view
  const [activeGuesthouse, setActiveGuesthouse] = useState<GuesthouseSummary | null>(null);
  const [roomCalendars, setRoomCalendars] = useState<Record<string, RoomAvailabilityDay[]>>({});
  const [detailLoading, setDetailLoading] = useState(false);

  // 8-Step Booking Flow modal state
  const [bookingRoom, setBookingRoom] = useState<RoomTypeRecord | null>(null);
  const [bookingStep, setBookingStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>(1);
  const [liveQuote, setLiveQuote] = useState<StayQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('+237');
  const [guestEmail, setGuestEmail] = useState('');
  const [arrivalNote, setArrivalNote] = useState('14:00 - 16:00');
  const [specialRequests, setSpecialRequests] = useState('');
  const [acceptPolicies, setAcceptPolicies] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedReservation, setConfirmedReservation] = useState<ReservationRecord | null>(null);

  useEffect(() => {
    if (session?.user) {
      setGuestEmail((prev) => prev || session.user.email || '');
      const fullName = (session.user.user_metadata as { full_name?: string } | undefined)?.full_name;
      if (fullName) setGuestName((prev) => prev || fullName);
    }
  }, [session?.user]);

  const loadGuesthouses = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const params = new URLSearchParams({ sort });
    if (destination.trim()) params.set('destination', destination.trim());
    if (citySlug) params.set('citySlug', citySlug);
    if (guesthouseType) params.set('guesthouseType', guesthouseType);
    if (useDateFilter && checkInDate && checkOutDate && checkOutDate > checkInDate) {
      params.set('checkInDate', checkInDate);
      params.set('checkOutDate', checkOutDate);
      params.set('adults', String(adults));
      params.set('children', String(children));
      params.set('rooms', String(roomsRequested));
    } else {
      params.set('adults', String(adults));
      params.set('children', String(children));
      params.set('rooms', String(roomsRequested));
    }

    try {
      const res = await fetch(`/api/guesthouses?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load guesthouses.');
      setGuesthouses(json.items ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch guesthouses.');
    } finally {
      setLoading(false);
    }
  }, [adults, checkInDate, checkOutDate, children, citySlug, destination, guesthouseType, roomsRequested, sort, useDateFilter]);

  useEffect(() => {
    loadGuesthouses();
  }, [loadGuesthouses]);

  const openGuesthouseDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/guesthouses/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Guesthouse unavailable.');
      setActiveGuesthouse(json.guesthouse);
      setRoomCalendars(json.roomCalendars ?? {});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load guesthouse details.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialGuesthouseId) {
      openGuesthouseDetail(initialGuesthouseId);
    }
  }, [initialGuesthouseId, openGuesthouseDetail]);

  const refreshQuote = useCallback(
    async (gh: GuesthouseSummary, room: RoomTypeRecord) => {
      if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
        setLiveQuote(null);
        return;
      }
      setQuoteLoading(true);
      try {
        const params = new URLSearchParams({
          roomTypeId: room.id,
          checkInDate,
          checkOutDate,
          rooms: String(roomsRequested),
          adults: String(adults),
          children: String(children),
        });
        const res = await fetch(`/api/guesthouses/${gh.id}/availability?${params.toString()}`);
        const json = await res.json();
        if (res.ok && json.quote) {
          setLiveQuote(json.quote);
        } else if (roomCalendars[room.id]) {
          // Local deterministic fallback quote from fetched calendar
          const slice = roomCalendars[room.id].filter(
            (d) => d.stayDate >= checkInDate && d.stayDate < checkOutDate,
          );
          setLiveQuote(
            buildStayQuote({
              roomTypeId: room.id,
              roomTypeName: room.name,
              baseRateMinorUnits: room.nightlyRateMinorUnits,
              maxGuests: room.maxGuests,
              minStayNights: room.minStayNights,
              maxStayNights: room.maxStayNights,
              cleaningFeeMinorUnits: gh.details?.cleaningFeeMinorUnits ?? 0,
              serviceFeeMinorUnits: gh.details?.serviceFeeMinorUnits ?? 0,
              checkInDate,
              checkOutDate,
              roomsRequested,
              adultsCount: adults,
              childrenCount: children,
              availabilityDays: slice,
            }),
          );
        }
      } finally {
        setQuoteLoading(false);
      }
    },
    [adults, checkInDate, checkOutDate, children, roomCalendars, roomsRequested],
  );

  useEffect(() => {
    if (activeGuesthouse && bookingRoom) {
      refreshQuote(activeGuesthouse, bookingRoom);
    }
  }, [activeGuesthouse, bookingRoom, refreshQuote]);

  const startBooking = (room: RoomTypeRecord) => {
    setBookingRoom(room);
    setBookingStep(1);
    setBookingError(null);
    setConfirmedReservation(null);
    setAcceptPolicies(false);
  };

  const handleSubmitReservation = async () => {
    if (!activeGuesthouse || !bookingRoom) return;
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }

    setBookingError(null);
    setSubmittingBooking(true);
    try {
      const idempotencyKey = `rc-${activeGuesthouse.id.slice(0, 8)}-${bookingRoom.id.slice(0, 8)}-${checkInDate}-${checkOutDate}-${Date.now()}`;
      const res = await fetch('/api/reservations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          guesthouseId: activeGuesthouse.id,
          roomTypeId: bookingRoom.id,
          checkInDate,
          checkOutDate,
          roomsRequested,
          adultsCount: adults,
          childrenCount: children,
          guestContactName: guestName.trim(),
          guestContactPhone: guestPhone.trim(),
          guestContactEmail: guestEmail.trim(),
          arrivalTimeNote: arrivalNote.trim() || null,
          specialRequests: specialRequests.trim() || null,
          extraGuests: [],
          acceptPolicies: true,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not submit reservation.');
      }
      setConfirmedReservation(json.reservation);
      setBookingStep(8);
      openGuesthouseDetail(activeGuesthouse.id);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to submit reservation.');
    } finally {
      setSubmittingBooking(false);
    }
  };

  // ============================================================================
  // DETAIL VIEW FOR SELECTED GUESTHOUSE
  // ============================================================================
  if (activeGuesthouse) {
    const policy = activeGuesthouse.cancellationPolicy;
    const details = activeGuesthouse.details;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveGuesthouse(null);
              setBookingRoom(null);
              onClearInitialGuesthouse?.();
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2DFD7] bg-white px-3.5 py-2 text-xs font-semibold text-[#141A17] hover:bg-[#F7F6F2]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{language === 'fr' ? 'Retour aux maisons d’hotes' : 'Back to Guesthouses'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4F5B54]">
            <MapPin className="h-3.5 w-3.5 text-[#0F3D2E]" />
            <span>
              {activeGuesthouse.neighbourhood ? `${activeGuesthouse.neighbourhood}, ` : ''}
              {activeGuesthouse.cityName}
            </span>
            {activeGuesthouse.advertiser?.verificationStatus === 'verified' && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-medium text-[#0F3D2E]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t.marketplace.verifiedAdvertiser}
                </span>
              </>
            )}
            {activeGuesthouse.reviewSummary && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#141A17]">
                  <Star className="h-3.5 w-3.5 fill-[#B68D40] text-[#B68D40]" />
                  {activeGuesthouse.reviewSummary.averageRating} ({activeGuesthouse.reviewSummary.reviewCount})
                </span>
              </>
            )}
            {onStartGuesthouseChat && (!session || session.user.id !== activeGuesthouse.operatorUserId) && (
              <button
                type="button"
                onClick={() => {
                  if (!session) {
                    onOpenAuth();
                    return;
                  }
                  onStartGuesthouseChat(activeGuesthouse);
                }}
                className="ml-2 inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#195843]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{language === 'fr' ? 'Contacter l’hote' : 'Message Host'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Guesthouse Hero & Facts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-8">
            <div className="overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white">
              <div className="aspect-[16/9] w-full overflow-hidden">
                <PropertyPhoto
                  src={activeGuesthouse.coverPhotoUrl}
                  alt={activeGuesthouse.name}
                  categorySlug="guesthouse-short-stay"
                  propertyType={activeGuesthouse.guesthouseType}
                  language={language}
                />
              </div>
              {activeGuesthouse.galleryPhotos.length > 1 && (
                <div className="grid grid-cols-4 gap-2 border-t border-[#E2DFD7] p-3">
                  {activeGuesthouse.galleryPhotos.slice(1, 5).map((url, idx) => (
                    <div key={url + idx} className="aspect-[4/3] overflow-hidden rounded-lg bg-[#F7F6F2]">
                      <img src={url} alt="" className="h-full w-full object-cover" />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#B68D40]">
                    {activeGuesthouse.guesthouseType.replace(/_/g, ' ')} · {activeGuesthouse.cityName}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#141A17]">
                    {activeGuesthouse.name}
                  </h2>
                </div>
                {activeGuesthouse.startingNightlyRateMinorUnits !== null && (
                  <div className="text-right">
                    <p className="text-[11px] text-[#4F5B54]">{t.hospitality.nightlyFrom}</p>
                    <p className="font-mono text-xl font-bold tabular-nums text-[#0F3D2E]">
                      {formatMinorUnitsMoney(
                        activeGuesthouse.startingNightlyRateMinorUnits,
                        activeGuesthouse.defaultCurrency,
                        language,
                      )}
                    </p>
                  </div>
                )}
              </div>

              <p className="mt-4 text-sm leading-relaxed text-[#4F5B54]">
                {activeGuesthouse.description || activeGuesthouse.shortSummary}
              </p>

              {/* Check-in / Check-out & Rules */}
              <div className="mt-6 grid grid-cols-1 gap-3 border-t border-[#E2DFD7] pt-5 sm:grid-cols-3">
                <div className="rounded-xl bg-[#F7F6F2] p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#4F5B54]">
                    <Clock className="h-3.5 w-3.5 text-[#0F3D2E]" />
                    {language === 'fr' ? 'Arrivee / Depart' : 'Check-in / Check-out'}
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#141A17]">
                    {details?.checkInTime ?? '14:00'} · {details?.checkOutTime ?? '11:00'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F6F2] p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#4F5B54]">
                    <BedDouble className="h-3.5 w-3.5 text-[#0F3D2E]" />
                    {language === 'fr' ? 'Capacite & Chambres' : 'Capacity & Rooms'}
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#141A17]">
                    {activeGuesthouse.roomTypesCount} categories · {activeGuesthouse.totalRoomUnits} units
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F6F2] p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#4F5B54]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0F3D2E]" />
                    {language === 'fr' ? 'Annulation' : 'Cancellation'}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#141A17]">
                    {language === 'fr' ? policy?.nameFr : policy?.nameEn || 'Moderate Cancellation'}
                  </p>
                </div>
              </div>

              {details?.houseRules && (
                <div className="mt-4 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs leading-relaxed text-[#4F5B54]">
                  <p className="font-semibold text-[#141A17]">
                    {language === 'fr' ? 'Reglement interieur' : 'House Rules'}
                  </p>
                  <p className="mt-1">{details.houseRules}</p>
                  <p className="mt-2 font-mono text-[11px] text-[#78837C]">
                    Smoking: {details.smokingAllowed ? 'Allowed' : 'No'} · Pets: {details.petsAllowed ? 'Allowed' : 'No'} · Quiet hours: {details.quietHours || '22:00 - 07:00'}
                  </p>
                </div>
              )}

              {activeGuesthouse.amenities.length > 0 && (
                <div className="mt-5 border-t border-[#E2DFD7] pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#4F5B54]">
                    {t.marketplace.amenities}
                  </p>
                  <p className="mt-1.5 text-xs text-[#141A17]">
                    {activeGuesthouse.amenities.map((a) => a.replace(/_/g, ' ')).join(' · ')}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Stay Date & Guest Selector */}
          <div className="lg:col-span-4">
            <div className="sticky top-6 rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-4">
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {language === 'fr' ? 'Vos dates de sejour' : 'Select Stay Dates'}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.checkIn}
                  <input
                    type="date"
                    min={todayStr}
                    value={checkInDate}
                    onChange={(e) => {
                      const nextIn = e.target.value;
                      setCheckInDate(nextIn);
                      if (checkOutDate <= nextIn) {
                        setCheckOutDate(addDaysToDateOnly(nextIn, 1));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 font-mono text-xs text-[#141A17]"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.checkOut}
                  <input
                    type="date"
                    min={addDaysToDateOnly(checkInDate, 1)}
                    value={checkOutDate}
                    onChange={(e) => setCheckOutDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 font-mono text-xs text-[#141A17]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.adults}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={adults}
                    onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.children}
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={children}
                    onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.rooms}
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={roomsRequested}
                    onChange={(e) => setRoomsRequested(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
              </div>
              <p className="rounded-lg bg-[#F7F6F2] p-3 text-[11px] leading-relaxed text-[#4F5B54]">
                {t.hospitality.noPaymentPhase4Notice}
              </p>
              {policy && (
                <div className="border-t border-[#E2DFD7] pt-3 text-xs text-[#4F5B54]">
                  <p className="font-semibold text-[#141A17]">
                    {language === 'fr' ? policy.nameFr : policy.nameEn}
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    {language === 'fr' ? policy.descriptionFr : policy.descriptionEn}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Distinct Room Categories & 30-Day Calendars */}
        <div className="space-y-4">
          <h3 className="font-display text-xl font-bold text-[#141A17]">
            {language === 'fr' ? 'Chambres & Tarifs disponibles' : 'Available Room Categories'}
          </h3>

          {(activeGuesthouse.roomTypes ?? []).length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-sm text-[#4F5B54]">
              {language === 'fr'
                ? 'Aucune categorie de chambre active configuree pour le moment.'
                : 'No active room categories configured by the operator yet.'}
            </div>
          ) : (
            <div className="space-y-4">
              {(activeGuesthouse.roomTypes ?? []).map((room) => {
                const days = roomCalendars[room.id] ?? [];
                const stayDays = days.filter(
                  (d) => d.stayDate >= checkInDate && d.stayDate < checkOutDate,
                );
                const quote = buildStayQuote({
                  roomTypeId: room.id,
                  roomTypeName: room.name,
                  baseRateMinorUnits: room.nightlyRateMinorUnits,
                  maxGuests: room.maxGuests,
                  minStayNights: room.minStayNights,
                  maxStayNights: room.maxStayNights,
                  cleaningFeeMinorUnits: activeGuesthouse.details?.cleaningFeeMinorUnits ?? 0,
                  serviceFeeMinorUnits: activeGuesthouse.details?.serviceFeeMinorUnits ?? 0,
                  checkInDate,
                  checkOutDate,
                  roomsRequested,
                  adultsCount: adults,
                  childrenCount: children,
                  availabilityDays: stayDays,
                });

                const roomCover =
                  room.images.find((i) => i.isCover)?.publicUrl ??
                  room.images[0]?.publicUrl ??
                  activeGuesthouse.coverPhotoUrl;

                return (
                  <div
                    key={room.id}
                    className="grid grid-cols-1 gap-5 rounded-2xl border border-[#E2DFD7] bg-white p-5 lg:grid-cols-12"
                  >
                    <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#F7F6F2] lg:col-span-3">
                      <PropertyPhoto
                        src={roomCover}
                        alt={room.name}
                        categorySlug="guesthouse-short-stay"
                        propertyType={room.roomCategory}
                        language={language}
                        compact
                      />
                    </div>

                    <div className="space-y-3 lg:col-span-6">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="font-display text-lg font-bold text-[#141A17]">
                          {room.name}
                        </h4>
                        <span className="font-mono text-xs text-[#4F5B54]">
                          {room.bedConfiguration}
                          {room.roomSizeSqm ? ` · ${room.roomSizeSqm} m²` : ''}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-[#4F5B54]">
                        {room.description}
                      </p>

                      <p className="text-xs font-medium text-[#141A17]">
                        Max {room.maxGuests} guests ({room.maxAdults} adults, {room.maxChildren} children) · {room.roomsCount} unit(s) · Min {room.minStayNights} night(s)
                        {room.breakfastIncluded ? ' · Breakfast included' : ''}
                      </p>

                      {room.weekendRateMinorUnits !== null && (
                        <p className="font-mono text-[11px] text-[#4F5B54]">
                          Weeknight: {formatMinorUnitsMoney(room.nightlyRateMinorUnits, room.currency, language)} · Fri/Sat:{' '}
                          {formatMinorUnitsMoney(room.weekendRateMinorUnits, room.currency, language)}
                        </p>
                      )}

                      {/* Compact 14-day live availability preview */}
                      {days.length > 0 && (
                        <div>
                          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
                            {language === 'fr' ? 'Disponibilite (14 prochains jours)' : 'Live Availability (Next 14 Days)'}
                          </p>
                          <div className="grid grid-cols-7 gap-1">
                            {days.slice(0, 14).map((d) => {
                              const selected = d.stayDate >= checkInDate && d.stayDate < checkOutDate;
                              return (
                                <div
                                  key={d.stayDate}
                                  title={`${d.stayDate}: ${d.availableUnits} free · ${formatMinorUnitsMoney(d.nightlyRateMinorUnits, room.currency, language)}`}
                                  className={`rounded border px-1 py-1 text-center font-mono text-[10px] ${
                                    d.availableUnits === 0
                                      ? 'border-[#E2DFD7] bg-[#F7F6F2] text-[#A2ABA5] line-through'
                                      : selected
                                        ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                                        : 'border-[#E2DFD7] bg-white text-[#141A17]'
                                  }`}
                                >
                                  <div>{d.stayDate.slice(8)}</div>
                                  <div className="text-[9px] opacity-80">{d.availableUnits}u</div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 lg:col-span-3">
                      <div className="space-y-1.5">
                        <p className="font-mono text-lg font-bold tabular-nums text-[#0F3D2E]">
                          {formatMinorUnitsMoney(room.nightlyRateMinorUnits, room.currency, language)}
                          <span className="text-xs font-normal text-[#4F5B54]"> / night</span>
                        </p>
                        {quote.nightsCount > 0 && (
                          <div className="space-y-0.5 text-xs text-[#4F5B54]">
                            <p className="font-mono tabular-nums">
                              {quote.nightsCount} night(s) × {roomsRequested} room(s):{' '}
                              <span className="font-semibold text-[#141A17]">
                                {formatMinorUnitsMoney(quote.totalMinorUnits, room.currency, language)}
                              </span>
                            </p>
                            {quote.isAvailable ? (
                              <p className="font-semibold text-[#0F3D2E]">
                                {quote.availableUnitsForStay} {t.hospitality.availableRoomsCount}
                              </p>
                            ) : (
                              <p className="font-medium text-[#B91C1C]">
                                {quote.unavailableReason}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!quote.isAvailable}
                        onClick={() => startBooking(room)}
                        className="mt-4 min-h-[42px] w-full rounded-lg bg-[#0F3D2E] px-4 text-xs font-semibold text-white hover:bg-[#195843] disabled:cursor-not-allowed disabled:bg-[#C6CFCB]"
                      >
                        {t.hospitality.reserveRoomCta}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ====================================================================
            8-STEP RESERVATION BOOKING MODAL
           ==================================================================== */}
        {bookingRoom && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E2DFD7] bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4 border-b border-[#E2DFD7] pb-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#B68D40]">
                    Step {bookingStep} of 8 · {activeGuesthouse.name}
                  </p>
                  <h3 className="mt-0.5 font-display text-xl font-bold text-[#141A17]">
                    {t.hospitality.bookingFlowTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setBookingRoom(null)}
                  className="rounded-lg border border-[#E2DFD7] p-2 text-[#4F5B54] hover:text-[#141A17]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 8-Step Progress Bar */}
              <div className="mt-4 grid grid-cols-8 gap-1">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <div
                    key={s}
                    className={`h-1.5 rounded-full ${
                      s <= bookingStep ? 'bg-[#0F3D2E]' : 'bg-[#E2DFD7]'
                    }`}
                  />
                ))}
              </div>

              <div className="mt-5 space-y-4">
                {bookingStep === 1 && (
                  <div className="space-y-4">
                    <h4 className="font-semibold text-[#141A17]">1. Select Stay Dates (Africa/Douala)</h4>
                    <div className="grid grid-cols-2 gap-4">
                      <label className="text-xs font-medium text-[#4F5B54]">
                        {t.hospitality.checkIn}
                        <input
                          type="date"
                          min={todayStr}
                          value={checkInDate}
                          onChange={(e) => {
                            setCheckInDate(e.target.value);
                            if (checkOutDate <= e.target.value) {
                              setCheckOutDate(addDaysToDateOnly(e.target.value, 1));
                            }
                          }}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        {t.hospitality.checkOut}
                        <input
                          type="date"
                          min={addDaysToDateOnly(checkInDate, 1)}
                          value={checkOutDate}
                          onChange={(e) => setCheckOutDate(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {bookingStep === 2 && (
                  <div className="space-y-4">
                    <h4 className="font-semibold text-[#141A17]">2. Guests & Number of Rooms</h4>
                    <div className="grid grid-cols-3 gap-3">
                      <label className="text-xs font-medium text-[#4F5B54]">
                        {t.hospitality.adults}
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={adults}
                          onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        {t.hospitality.children}
                        <input
                          type="number"
                          min={0}
                          max={15}
                          value={children}
                          onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        {t.hospitality.rooms}
                        <input
                          type="number"
                          min={1}
                          max={bookingRoom.roomsCount}
                          value={roomsRequested}
                          onChange={(e) => setRoomsRequested(Math.max(1, Number(e.target.value) || 1))}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {bookingStep === 3 && (
                  <div className="space-y-3">
                    <h4 className="font-semibold text-[#141A17]">3. Confirm Room Category</h4>
                    <div className="space-y-2">
                      {(activeGuesthouse.roomTypes ?? []).map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => setBookingRoom(rt)}
                          className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left ${
                            rt.id === bookingRoom.id
                              ? 'border-[#0F3D2E] bg-[#0F3D2E]/5'
                              : 'border-[#E2DFD7] bg-white'
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-[#141A17]">{rt.name}</p>
                            <p className="text-xs text-[#4F5B54]">
                              {rt.bedConfiguration} · Max {rt.maxGuests} guests/room
                            </p>
                          </div>
                          <span className="font-mono text-sm font-bold text-[#0F3D2E]">
                            {formatMinorUnitsMoney(rt.nightlyRateMinorUnits, rt.currency, language)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {bookingStep === 4 && (
                  <div className="space-y-3">
                    <h4 className="font-semibold text-[#141A17]">4. Live Availability & XAF Price Breakdown</h4>
                    {quoteLoading ? (
                      <p className="text-xs text-[#4F5B54]">Checking real-time inventory...</p>
                    ) : liveQuote ? (
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 space-y-2 text-xs">
                        {!liveQuote.isAvailable && (
                          <p className="font-semibold text-[#B91C1C]">{liveQuote.unavailableReason}</p>
                        )}
                        {liveQuote.breakdown.map((line) => (
                          <div key={line.stayDate} className="flex justify-between font-mono">
                            <span>
                              {line.stayDate} {line.isWeekend ? '(Weekend)' : ''} × {line.roomsRequested}
                            </span>
                            <span>
                              {formatMinorUnitsMoney(line.lineTotalMinorUnits, 'XAF', language)}
                            </span>
                          </div>
                        ))}
                        {liveQuote.feesMinorUnits > 0 && (
                          <div className="flex justify-between border-t border-[#E2DFD7] pt-2 font-mono">
                            <span>Cleaning & Service Fees</span>
                            <span>{formatMinorUnitsMoney(liveQuote.feesMinorUnits, 'XAF', language)}</span>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-[#E2DFD7] pt-2 font-mono text-sm font-bold text-[#0F3D2E]">
                          <span>Total ({liveQuote.nightsCount} nights)</span>
                          <span>{formatMinorUnitsMoney(liveQuote.totalMinorUnits, 'XAF', language)}</span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}

                {bookingStep === 5 && (
                  <div className="space-y-3">
                    <h4 className="font-semibold text-[#141A17]">5. Guest Contact Information</h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-[#4F5B54]">
                        Full Name
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Jean-Paul Mbarga"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        Cameroon Phone (+237)
                        <input
                          type="text"
                          value={guestPhone}
                          onChange={(e) => setGuestPhone(e.target.value)}
                          placeholder="+237 677 12 34 56"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        Email Address
                        <input
                          type="email"
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                          placeholder="guest@domain.cm"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#4F5B54]">
                        Estimated Arrival Time
                        <input
                          type="text"
                          value={arrivalNote}
                          onChange={(e) => setArrivalNote(e.target.value)}
                          placeholder="15:00"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-sm"
                        />
                      </label>
                    </div>
                    <label className="block text-xs font-medium text-[#4F5B54]">
                      Special Requests (Optional)
                      <textarea
                        rows={2}
                        value={specialRequests}
                        onChange={(e) => setSpecialRequests(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                )}

                {bookingStep === 6 && (
                  <div className="space-y-4">
                    <h4 className="font-semibold text-[#141A17]">6. House Rules & Cancellation Policy</h4>
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs space-y-2 text-[#4F5B54]">
                      <p className="font-semibold text-[#141A17]">
                        {language === 'fr' ? policy?.nameFr : policy?.nameEn || 'Cancellation Policy'}
                      </p>
                      <p>{language === 'fr' ? policy?.descriptionFr : policy?.descriptionEn}</p>
                      <p className="pt-2 font-semibold text-[#141A17]">Check-in & House Rules</p>
                      <p>
                        Check-in from {details?.checkInTime ?? '14:00'} · Check-out by{' '}
                        {details?.checkOutTime ?? '11:00'}. {details?.houseRules || ''}
                      </p>
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-[#141A17]">
                      <input
                        type="checkbox"
                        checked={acceptPolicies}
                        onChange={(e) => setAcceptPolicies(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#0F3D2E]"
                      />
                      <span>
                        I have reviewed and accept the guesthouse rules and cancellation policy. I understand no online payment is charged in Phase 4.
                      </span>
                    </label>
                  </div>
                )}

                {bookingStep === 7 && (
                  <div className="space-y-4">
                    <h4 className="font-semibold text-[#141A17]">7. Review & Submit Reservation Request</h4>
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs space-y-1.5">
                      <p className="font-bold text-sm text-[#141A17]">{activeGuesthouse.name}</p>
                      <p className="text-[#4F5B54]">{bookingRoom.name} × {roomsRequested} room(s)</p>
                      <p className="font-mono text-[#141A17]">
                        {checkInDate} → {checkOutDate} ({liveQuote?.nightsCount ?? 1} nights) · {adults} adults, {children} children
                      </p>
                      <p className="text-[#4F5B54]">
                        Guest: {guestName} · {guestPhone} · {guestEmail}
                      </p>
                      {liveQuote && (
                        <p className="pt-2 font-mono text-base font-bold text-[#0F3D2E]">
                          Total Estimated Stay: {formatMinorUnitsMoney(liveQuote.totalMinorUnits, 'XAF', language)}
                        </p>
                      )}
                      <p className="pt-1 text-[11px] text-[#78837C]">
                        {t.hospitality.noPaymentPhase4Notice}
                      </p>
                    </div>
                    {!session && (
                      <div className="rounded-lg border border-[#B68D40] bg-[#FDFBF5] p-3 text-xs text-[#141A17]">
                        Sign in or create an account to submit your reservation request.
                      </div>
                    )}
                  </div>
                )}

                {bookingStep === 8 && confirmedReservation && (
                  <div className="space-y-4 text-center py-4">
                    <CheckCircle2 className="mx-auto h-12 w-12 text-[#0F3D2E]" />
                    <h4 className="font-display text-2xl font-bold text-[#141A17]">
                      Reservation Request Submitted
                    </h4>
                    <p className="font-mono text-sm font-bold text-[#0F3D2E]">
                      Reference: {confirmedReservation.bookingReference}
                    </p>
                    <p className="mx-auto max-w-md text-xs leading-relaxed text-[#4F5B54]">
                      Status: <strong className="uppercase">{confirmedReservation.status}</strong>. The guesthouse operator has been notified and your selected room inventory is temporarily held while they review your booking.
                    </p>
                    <div className="flex justify-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBookingRoom(null);
                          onOpenReservations();
                        }}
                        className="rounded-lg bg-[#0F3D2E] px-5 py-2.5 text-xs font-semibold text-white"
                      >
                        {t.hospitality.myReservationsTitle}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookingRoom(null)}
                        className="rounded-lg border border-[#E2DFD7] px-5 py-2.5 text-xs font-semibold text-[#141A17]"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                )}

                {bookingError && (
                  <p className="rounded-lg bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C]">
                    {bookingError}
                  </p>
                )}

                {bookingStep < 8 && (
                  <div className="flex items-center justify-between border-t border-[#E2DFD7] pt-4">
                    <button
                      type="button"
                      disabled={bookingStep === 1}
                      onClick={() => setBookingStep((s) => Math.max(1, s - 1) as typeof bookingStep)}
                      className="rounded-lg border border-[#E2DFD7] px-4 py-2 text-xs font-semibold text-[#141A17] disabled:opacity-40"
                    >
                      Back
                    </button>

                    {bookingStep < 7 ? (
                      <button
                        type="button"
                        disabled={
                          (bookingStep === 4 && (!liveQuote || !liveQuote.isAvailable)) ||
                          (bookingStep === 5 && (!guestName.trim() || !guestPhone.trim() || !guestEmail.trim())) ||
                          (bookingStep === 6 && !acceptPolicies)
                        }
                        onClick={() => setBookingStep((s) => Math.min(7, s + 1) as typeof bookingStep)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D2E] px-5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        <span>Continue</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={submittingBooking || !acceptPolicies}
                        onClick={handleSubmitReservation}
                        className="rounded-lg bg-[#0F3D2E] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {submittingBooking
                          ? 'Submitting...'
                          : session
                            ? 'Submit Reservation Request'
                            : 'Sign In to Submit'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // DISCOVERY & RESERVATION SEARCH VIEW
  // ============================================================================
  return (
    <div className="space-y-8">
      {/* Hero Banner & Reservation Search Bar */}
      <div className="overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="p-6 lg:col-span-7 lg:p-8">
            <p className="font-mono text-xs uppercase tracking-widest text-[#B68D40]">
              RENTCAM Hospitality · Cameroon
            </p>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#141A17] sm:text-3xl">
              {t.hospitality.sectionTitle}
            </h2>
            <p className="mt-2 max-w-xl text-sm text-[#4F5B54]">
              {t.hospitality.sectionSubtitle}
            </p>

            {/* Reservation Search Bar */}
            <div className="mt-6 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-[#4F5B54] sm:col-span-1">
                  Destination
                  <input
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="Kribi, Limbe, Bastos..."
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 text-xs text-[#141A17]"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.checkIn}
                  <input
                    type="date"
                    min={todayStr}
                    value={checkInDate}
                    onChange={(e) => {
                      setUseDateFilter(true);
                      setCheckInDate(e.target.value);
                      if (checkOutDate <= e.target.value) {
                        setCheckOutDate(addDaysToDateOnly(e.target.value, 1));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.checkOut}
                  <input
                    type="date"
                    min={addDaysToDateOnly(checkInDate, 1)}
                    value={checkOutDate}
                    onChange={(e) => {
                      setUseDateFilter(true);
                      setCheckOutDate(e.target.value);
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.adults}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={adults}
                    onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.children}
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={children}
                    onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  {t.hospitality.rooms}
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={roomsRequested}
                    onChange={(e) => setRoomsRequested(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="flex items-end pb-2 text-xs font-medium text-[#141A17]">
                  <span className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={useDateFilter}
                      onChange={(e) => setUseDateFilter(e.target.checked)}
                      className="h-4 w-4 accent-[#0F3D2E]"
                    />
                    Filter by dates
                  </span>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={loadGuesthouses}
                    className="min-h-[38px] w-full rounded-lg bg-[#0F3D2E] px-3 text-xs font-semibold text-white hover:bg-[#195843]"
                  >
                    {t.hospitality.searchAvailability}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="relative hidden min-h-[260px] lg:col-span-5 lg:block">
            <img
              src={resolveHomeCardUrl('guesthouses', CATEGORY_CARD_IMAGES.guesthouses.src)}
              alt={language === 'fr' ? CATEGORY_CARD_IMAGES.guesthouses.altFr : CATEGORY_CARD_IMAGES.guesthouses.altEn}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
            <div className="absolute bottom-5 left-5 right-5 text-white">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#E5D3A8]">
                Approved & Inspected Stays
              </p>
              <p className="mt-1 text-sm font-semibold">
                Real-time XAF nightly pricing, distinct room categories, and transparent cancellation policies.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Category & City Quick Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {GUESTHOUSE_TYPE_LABELS.map((item) => {
            const active = guesthouseType === item.id;
            return (
              <button
                key={item.id || 'all'}
                type="button"
                onClick={() => setGuesthouseType(item.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                    : 'border-[#E2DFD7] bg-white text-[#4F5B54] hover:text-[#141A17]'
                }`}
              >
                {language === 'fr' ? item.fr : item.en}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={citySlug}
            onChange={(e) => setCitySlug(e.target.value)}
            className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs text-[#141A17]"
          >
            <option value="">All Cameroon Cities</option>
            {CAMEROON_CITIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {language === 'fr' ? c.nameFr : c.nameEn}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs text-[#141A17]"
          >
            <option value="newest">{t.marketplace.sortNewest}</option>
            <option value="price_asc">{t.marketplace.sortLowest}</option>
            <option value="price_desc">{t.marketplace.sortHighest}</option>
          </select>
        </div>
      </div>

      {/* Coastal & Popular Short-Stay Destinations */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {(['kribi', 'limbe', 'douala', 'yaounde', 'buea', 'bafoussam'] as const).map((slug) => {
          const dest = DESTINATION_IMAGES[slug];
          const city = CAMEROON_CITIES.find((c) => c.slug === slug);
          if (!dest || !city) return null;
          const active = citySlug === slug;
          return (
            <button
              key={slug}
              type="button"
              onClick={() => setCitySlug(active ? '' : slug)}
              className={`group relative aspect-[16/10] overflow-hidden rounded-xl border text-left ${
                active ? 'border-[#0F3D2E] ring-2 ring-[#0F3D2E]' : 'border-[#E2DFD7]'
              }`}
            >
              <img
                src={resolveDestinationUrl(slug, dest.src)}
                alt={language === 'fr' ? dest.altFr : dest.altEn}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
              <div className="absolute inset-x-2.5 bottom-2">
                <p className="text-xs font-bold text-white">
                  {language === 'fr' ? city.nameFr : city.nameEn}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs font-medium text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      {/* Results Grid */}
      {loading || detailLoading ? (
        <div className="rounded-xl border border-[#E2DFD7] bg-white p-8 text-center text-sm text-[#4F5B54]">
          Loading approved guesthouses & live room availability...
        </div>
      ) : guesthouses.length === 0 ? (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center">
          <Hotel className="mx-auto h-10 w-10 text-[#78837C]" />
          <h3 className="mt-3 font-display text-lg font-bold text-[#141A17]">
            {useDateFilter
              ? t.hospitality.noRoomsForDates
              : language === 'fr'
                ? 'Aucune maison d’hotes approuvee pour ces criteres'
                : 'No approved guesthouses match these filters yet'}
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#4F5B54]">
            Only administrator-approved guesthouse listings with active, available room inventory appear here for booking.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {guesthouses.map((gh) => (
            <button
              key={gh.id}
              type="button"
              onClick={() => openGuesthouseDetail(gh.id)}
              className="group flex flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white text-left transition-colors hover:border-[#0F3D2E]"
            >
              <div className="aspect-[16/10] w-full overflow-hidden">
                <PropertyPhoto
                  src={gh.coverPhotoUrl}
                  alt={gh.name}
                  categorySlug="guesthouse-short-stay"
                  propertyType={gh.guesthouseType}
                  language={language}
                  compact
                />
              </div>
              <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#4F5B54]">
                    <span className="truncate">
                      {gh.neighbourhood ? `${gh.neighbourhood}, ` : ''}
                      {gh.cityName}
                    </span>
                    {gh.reviewSummary && (
                      <span className="inline-flex shrink-0 items-center gap-1 font-mono font-semibold text-[#141A17]">
                        <Star className="h-3 w-3 fill-[#B68D40] text-[#B68D40]" />
                        {gh.reviewSummary.averageRating}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 line-clamp-1 font-display text-base font-bold text-[#141A17]">
                    {gh.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#4F5B54]">
                    {gh.roomTypesCount} room {gh.roomTypesCount === 1 ? 'category' : 'categories'} · Up to {gh.maxRoomGuests} guests
                    {gh.details?.breakfastIncluded ? ' · Breakfast' : ''}
                  </p>
                </div>

                <div className="flex items-end justify-between border-t border-[#E2DFD7] pt-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-[#78837C]">
                      {t.hospitality.nightlyFrom}
                    </p>
                    <p className="font-mono text-base font-bold tabular-nums text-[#0F3D2E]">
                      {gh.startingNightlyRateMinorUnits !== null
                        ? formatMinorUnitsMoney(
                            gh.startingNightlyRateMinorUnits,
                            gh.defaultCurrency,
                            language,
                          )
                        : 'On request'}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F3D2E] group-hover:underline">
                    <span>{useDateFilter ? 'Book' : 'View Rooms'}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
