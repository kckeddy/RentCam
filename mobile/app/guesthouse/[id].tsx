import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, BedDouble, Calendar, CheckCircle2, Clock, Coffee, MapPin, ShieldCheck, Star, Users, X } from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { addDaysToDateOnly, getDoualaTodayDateString } from '../../shared/validation/guesthouse';
import type {
  GuesthouseSummary,
  ReservationRecord,
  RoomAvailabilityDay,
  RoomTypeRecord,
  StayQuote,
} from '../../shared/types/guesthouse';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { CATEGORY_CARD_IMAGES } from '../src/constants/visualAssets';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import {
  createMobileReservation,
  fetchMobileGuesthouseDetail,
  getMobileRoomQuote,
} from '../src/services/guesthouses';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

export default function GuesthouseDetailScreen() {
  const params = useLocalSearchParams<{
    id: string;
    checkInDate?: string;
    checkOutDate?: string;
    adults?: string;
    children?: string;
    rooms?: string;
  }>();
  const { user, profile } = useAuth();
  const { language, t } = useI18n();
  const today = useMemo(() => getDoualaTodayDateString(), []);

  const [guesthouse, setGuesthouse] = useState<GuesthouseSummary | null>(null);
  const [calendars, setCalendars] = useState<Record<string, RoomAvailabilityDay[]>>({});
  const [loading, setLoading] = useState(true);

  const [checkInDate, setCheckInDate] = useState(params.checkInDate || addDaysToDateOnly(today, 1));
  const [checkOutDate, setCheckOutDate] = useState(params.checkOutDate || addDaysToDateOnly(today, 3));
  const [adults, setAdults] = useState(Number(params.adults || 2));
  const [children, setChildren] = useState(Number(params.children || 0));
  const [roomsRequested, setRoomsRequested] = useState(Number(params.rooms || 1));

  // 8-Step Booking Flow Modal state
  const [bookingRoom, setBookingRoom] = useState<RoomTypeRecord | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>(1);
  const [quote, setQuote] = useState<StayQuote | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('+237');
  const [guestEmail, setGuestEmail] = useState('');
  const [arrivalNote, setArrivalNote] = useState('14:00 - 16:00');
  const [specialRequests, setSpecialRequests] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ReservationRecord | null>(null);

  useEffect(() => {
    if (user?.email) setGuestEmail((p) => p || user.email || '');
    if (profile?.fullName) setGuestName((p) => p || profile.fullName || '');
    if (profile?.phoneNumber) setGuestPhone((p) => (p === '+237' ? profile.phoneNumber || '+237' : p));
  }, [profile?.fullName, profile?.phoneNumber, user?.email]);

  const loadDetail = useCallback(async () => {
    if (!params.id) return;
    setLoading(true);
    const res = await fetchMobileGuesthouseDetail(params.id);
    setGuesthouse(res.guesthouse);
    setCalendars(res.roomCalendars);
    setLoading(false);
  }, [params.id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const computeQuote = useCallback(
    async (gh: GuesthouseSummary, rt: RoomTypeRecord) => {
      if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
        setQuote(null);
        return;
      }
      const res = await getMobileRoomQuote(gh, rt, checkInDate, checkOutDate, roomsRequested);
      setQuote(res.quote);
    },
    [checkInDate, checkOutDate, roomsRequested],
  );

  useEffect(() => {
    if (guesthouse && bookingRoom) {
      computeQuote(guesthouse, bookingRoom);
    }
  }, [bookingRoom, computeQuote, guesthouse]);

  const startBooking = (rt: RoomTypeRecord) => {
    if (!user) {
      router.push('/(auth)/login');
      return;
    }
    setBookingRoom(rt);
    setConfirmed(null);
    setBookingError(null);
    setAcceptedPolicy(false);
    setStep(1);
  };

  const submitReservation = async () => {
    if (!user?.id || !guesthouse || !bookingRoom) return;
    setSubmitting(true);
    setBookingError(null);
    const res = await createMobileReservation(user.id, {
      guesthouseId: guesthouse.id,
      roomTypeId: bookingRoom.id,
      checkInDate,
      checkOutDate,
      roomsRequested,
      adultsCount: adults,
      childrenCount: children,
      guestContactName: guestName,
      guestContactPhone: guestPhone,
      guestContactEmail: guestEmail,
      arrivalTimeNote: arrivalNote || undefined,
      specialRequests: specialRequests || undefined,
      acceptPolicies: acceptedPolicy,
      idempotencyKey: `mob-${user.id.slice(0, 6)}-${bookingRoom.id.slice(0, 6)}-${checkInDate}-${checkOutDate}-${Date.now()}`,
      extraGuests: [],
    });
    setSubmitting(false);
    if (res.error || !res.reservation) {
      setBookingError(res.error ?? 'Could not submit reservation.');
      return;
    }
    setConfirmed(res.reservation);
    setStep(8);
    loadDetail();
  };

  if (loading) {
    return (
      <ScreenContainer>
        <Text style={styles.loading}>Loading guesthouse...</Text>
      </ScreenContainer>
    );
  }

  if (!guesthouse) {
    return (
      <ScreenContainer>
        <RentcamCard style={styles.emptyCard}>
          <Text style={styles.title}>Guesthouse Unavailable</Text>
          <Text style={styles.body}>
            This accommodation is either pending administrator approval or temporarily inactive.
          </Text>
          <RentcamButton label="Back to Guesthouses" onPress={() => router.back()} />
        </RentcamCard>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.topTitle} numberOfLines={1}>
            {guesthouse.name}
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.galleryRow}>
          {(guesthouse.galleryUrls.length > 0 ? guesthouse.galleryUrls : [null]).map((url, idx) => (
            <Image
              key={url || `fallback-${idx}`}
              source={url ? { uri: url } : CATEGORY_CARD_IMAGES.guesthouses}
              style={styles.heroImg}
              resizeMode="cover"
            />
          ))}
        </ScrollView>

        <View style={styles.headerBlock}>
          <Text style={styles.ghType}>{guesthouse.guesthouseType.replace(/_/g, ' ')}</Text>
          <Text style={styles.title}>{guesthouse.name}</Text>
          <View style={styles.rowIcon}>
            <MapPin size={14} color={colors.primary} />
            <Text style={styles.metaText}>
              {guesthouse.neighbourhood ? `${guesthouse.neighbourhood}, ` : ''}
              {guesthouse.cityName}
            </Text>
          </View>
          {guesthouse.reviewSummary ? (
            <View style={styles.rowIcon}>
              <Star size={14} color={colors.accent} fill={colors.accent} />
              <Text style={styles.metaText}>
                {guesthouse.reviewSummary.averageRating} · {guesthouse.reviewSummary.reviewCount} verified review(s)
              </Text>
            </View>
          ) : null}
          <Text style={styles.body}>{guesthouse.description}</Text>
        </View>

        <RentcamCard style={styles.policyCard}>
          <View style={styles.rowIcon}>
            <Clock size={14} color={colors.primary} />
            <Text style={styles.policyLine}>
              Check-in {guesthouse.details?.checkInTime ?? '14:00'} · Check-out {guesthouse.details?.checkOutTime ?? '11:00'}
            </Text>
          </View>
          {guesthouse.cancellationPolicy ? (
            <View style={styles.rowIcon}>
              <ShieldCheck size={14} color={colors.primary} />
              <Text style={styles.policyLine}>
                {language === 'fr' ? guesthouse.cancellationPolicy.descriptionFr : guesthouse.cancellationPolicy.descriptionEn}
              </Text>
            </View>
          ) : null}
          {guesthouse.details?.houseRules ? (
            <Text style={styles.metaSmall}>House rules: {guesthouse.details.houseRules}</Text>
          ) : null}
        </RentcamCard>

        <Text style={styles.sectionHeading}>Available Room Categories ({guesthouse.roomTypes.length})</Text>
        <View style={styles.stack}>
          {guesthouse.roomTypes.map((rt) => {
            const roomDays = (calendars[rt.id] ?? []).slice(0, 7);
            const cover = rt.images[0]?.publicUrl ?? guesthouse.coverImageUrl;
            return (
              <RentcamCard key={rt.id} style={styles.roomCard}>
                {cover ? (
                  <Image source={{ uri: cover }} style={styles.roomImg} resizeMode="cover" />
                ) : null}
                <Text style={styles.roomTitle}>{rt.name}</Text>
                <Text style={styles.roomRate}>
                  {formatMinorUnitsMoney(rt.nightlyRateMinorUnits, rt.currency, language)} / night
                  {rt.weekendRateMinorUnits
                    ? ` · Weekend ${formatMinorUnitsMoney(rt.weekendRateMinorUnits, rt.currency, language)}`
                    : ''}
                </Text>
                <View style={styles.roomMetaRow}>
                  <Text style={styles.metaSmall}>
                    <Users size={12} color={colors.textSecondary} /> Max {rt.maxGuests} guests
                  </Text>
                  <Text style={styles.metaSmall}>
                    <BedDouble size={12} color={colors.textSecondary} /> {rt.bedConfiguration || 'Bed'} · {rt.roomsCount} units
                  </Text>
                  {rt.breakfastIncluded ? (
                    <Text style={styles.breakfastText}>
                      <Coffee size={11} color={colors.success} /> Breakfast
                    </Text>
                  ) : null}
                </View>

                {roomDays.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.calStrip}>
                      {roomDays.map((d) => (
                        <View
                          key={d.stayDate}
                          style={[
                            styles.calDay,
                            d.availableUnits === 0 && styles.calDayFull,
                          ]}
                        >
                          <Text style={styles.calDate}>{d.stayDate.slice(5)}</Text>
                          <Text style={styles.calUnits}>{d.availableUnits} left</Text>
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}

                <RentcamButton label={t.hospitality.reserveRoomCta} onPress={() => startBooking(rt)} />
              </RentcamCard>
            );
          })}
        </View>
      </AnimatedEntrance>

      {/* 8-STEP BOOKING MODAL */}
      <Modal
        visible={Boolean(bookingRoom)}
        animationType="slide"
        onRequestClose={() => setBookingRoom(null)}
      >
        <ScreenContainer>
          <View style={styles.modalHeader}>
            <Text style={styles.title}>
              {step === 8 ? 'Reservation Submitted' : `Step ${step} / 7 · ${bookingRoom?.name}`}
            </Text>
            <Pressable onPress={() => setBookingRoom(null)} style={styles.circleBtn}>
              <X size={18} color={colors.textPrimary} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            {step === 1 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>1. Select Stay Dates (Africa/Douala)</Text>
                <Text style={styles.label}>Check-in Date (YYYY-MM-DD)</Text>
                <TextInput value={checkInDate} onChangeText={setCheckInDate} style={styles.input} />
                <Text style={styles.label}>Check-out Date (YYYY-MM-DD)</Text>
                <TextInput value={checkOutDate} onChangeText={setCheckOutDate} style={styles.input} />
                <Text style={styles.metaSmall}>
                  Min stay: {bookingRoom?.minStayNights} night(s) · Max stay: {bookingRoom?.maxStayNights} nights
                </Text>
              </View>
            )}

            {step === 2 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>2. Guests & Rooms</Text>
                <Text style={styles.label}>Adults</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(adults)}
                  onChangeText={(v) => setAdults(Math.max(1, Number(v) || 1))}
                  style={styles.input}
                />
                <Text style={styles.label}>Children</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(children)}
                  onChangeText={(v) => setChildren(Math.max(0, Number(v) || 0))}
                  style={styles.input}
                />
                <Text style={styles.label}>Rooms Requested (max {bookingRoom?.roomsCount})</Text>
                <TextInput
                  keyboardType="numeric"
                  value={String(roomsRequested)}
                  onChangeText={(v) => setRoomsRequested(Math.max(1, Number(v) || 1))}
                  style={styles.input}
                />
              </View>
            )}

            {step === 3 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>3. Select Room Category</Text>
                {guesthouse.roomTypes.map((rt) => (
                  <Pressable
                    key={rt.id}
                    onPress={() => setBookingRoom(rt)}
                    style={[styles.selectRow, bookingRoom?.id === rt.id && styles.selectRowActive]}
                  >
                    <Text style={styles.roomTitle}>{rt.name}</Text>
                    <Text style={styles.roomRate}>
                      {formatMinorUnitsMoney(rt.nightlyRateMinorUnits, rt.currency, language)} / night
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {step === 4 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>4. Live Pricing Breakdown</Text>
                {quote ? (
                  <>
                    {quote.nightlyBreakdown.map((n) => (
                      <View key={n.stayDate} style={styles.quoteRow}>
                        <Text style={styles.metaText}>
                          {n.stayDate} {n.isWeekend ? '(Weekend)' : ''} × {roomsRequested}
                        </Text>
                        <Text style={styles.metaText}>
                          {formatMinorUnitsMoney(n.rateMinorUnits * roomsRequested, quote.currency, language)}
                        </Text>
                      </View>
                    ))}
                    <View style={styles.quoteRow}>
                      <Text style={styles.metaText}>Fees (Cleaning + Service)</Text>
                      <Text style={styles.metaText}>
                        {formatMinorUnitsMoney(quote.feesMinorUnits, quote.currency, language)}
                      </Text>
                    </View>
                    <View style={styles.quoteTotalRow}>
                      <Text style={styles.roomTitle}>Estimated Total</Text>
                      <Text style={styles.roomRate}>
                        {formatMinorUnitsMoney(quote.totalMinorUnits, quote.currency, language)}
                      </Text>
                    </View>
                    {!quote.isAvailable ? (
                      <Text style={styles.errText}>
                        {quote.unavailableReason || 'Insufficient units available for these dates.'}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={styles.errText}>Select valid check-in and check-out dates.</Text>
                )}
              </View>
            )}

            {step === 5 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>5. Guest Contact Details</Text>
                <Text style={styles.label}>Full Name</Text>
                <TextInput value={guestName} onChangeText={setGuestName} style={styles.input} />
                <Text style={styles.label}>Phone Number (+237...)</Text>
                <TextInput value={guestPhone} onChangeText={setGuestPhone} style={styles.input} />
                <Text style={styles.label}>Email</Text>
                <TextInput value={guestEmail} onChangeText={setGuestEmail} style={styles.input} />
              </View>
            )}

            {step === 6 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>6. Arrival Window & Special Requests</Text>
                <Text style={styles.label}>Estimated Arrival Time</Text>
                <TextInput value={arrivalNote} onChangeText={setArrivalNote} style={styles.input} />
                <Text style={styles.label}>Special Requests (Optional)</Text>
                <TextInput
                  multiline
                  numberOfLines={3}
                  value={specialRequests}
                  onChangeText={setSpecialRequests}
                  style={[styles.input, { minHeight: 80 }]}
                />
              </View>
            )}

            {step === 7 && (
              <View style={styles.stepBox}>
                <Text style={styles.stepTitle}>7. Review & Confirm Policy</Text>
                <Text style={styles.metaText}>
                  {guesthouse.name} · {bookingRoom?.name}
                </Text>
                <Text style={styles.metaText}>
                  {checkInDate} → {checkOutDate} · {roomsRequested} room(s) · {adults + children} guest(s)
                </Text>
                <Text style={styles.roomRate}>
                  Total: {quote ? formatMinorUnitsMoney(quote.totalMinorUnits, quote.currency, language) : '—'}
                </Text>
                <Text style={styles.metaSmall}>
                  {guesthouse.cancellationPolicy
                    ? language === 'fr'
                      ? guesthouse.cancellationPolicy.descriptionFr
                      : guesthouse.cancellationPolicy.descriptionEn
                    : 'Standard moderate cancellation policy applies.'}
                </Text>
                <Text style={styles.metaSmall}>
                  Payment Notice: Online Mobile Money & card payments are deferred to the next phase (`unpaid_phase4`).
                </Text>
                <Pressable
                  onPress={() => setAcceptedPolicy((v) => !v)}
                  style={[styles.acceptRow, acceptedPolicy && styles.acceptRowActive]}
                >
                  <CheckCircle2 size={18} color={acceptedPolicy ? colors.primary : colors.textMuted} />
                  <Text style={styles.metaText}>I accept the house rules and cancellation policy</Text>
                </Pressable>
                {bookingError ? <Text style={styles.errText}>{bookingError}</Text> : null}
              </View>
            )}

            {step === 8 && confirmed && (
              <View style={styles.stepBox}>
                <CheckCircle2 size={38} color={colors.success} />
                <Text style={styles.title}>Reservation Submitted</Text>
                <Text style={styles.roomRate}>Ref: {confirmed.bookingReference}</Text>
                <Text style={styles.body}>
                  Status: {confirmed.status.toUpperCase()} · {confirmed.checkInDate} → {confirmed.checkOutDate}
                </Text>
                <RentcamButton
                  label="View My Reservations"
                  onPress={() => {
                    setBookingRoom(null);
                    router.replace('/reservations');
                  }}
                />
              </View>
            )}

            {step < 8 ? (
              <View style={styles.navRow}>
                {step > 1 ? (
                  <RentcamButton
                    label="Back"
                    variant="secondary"
                    onPress={() => setStep((s) => Math.max(1, s - 1) as typeof step)}
                  />
                ) : null}
                {step < 7 ? (
                  <RentcamButton
                    label="Next Step"
                    onPress={() => setStep((s) => Math.min(7, s + 1) as typeof step)}
                  />
                ) : (
                  <RentcamButton
                    label="Submit Reservation Request"
                    loading={submitting}
                    disabled={!acceptedPolicy || !quote?.isAvailable}
                    onPress={submitReservation}
                  />
                )}
              </View>
            ) : null}
          </ScrollView>
        </ScreenContainer>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  loading: { textAlign: 'center', marginTop: spacing.xl, color: colors.textSecondary },
  emptyCard: { padding: spacing.lg, gap: spacing.md },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  topTitle: { ...typography.heading, color: colors.textPrimary, flex: 1 },
  circleBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  galleryRow: { gap: 10, marginBottom: spacing.md },
  heroImg: { width: 290, height: 190, borderRadius: radius.lg, backgroundColor: colors.surfaceMuted },
  headerBlock: { gap: 6, marginBottom: spacing.md },
  ghType: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', color: colors.primary },
  title: { ...typography.heading, color: colors.textPrimary },
  body: { ...typography.body, fontSize: 13, color: colors.textSecondary },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 13, color: colors.textPrimary },
  metaSmall: { fontSize: 12, color: colors.textSecondary },
  policyCard: { gap: 8, marginBottom: spacing.md },
  policyLine: { flex: 1, fontSize: 12, color: colors.textPrimary },
  sectionHeading: { ...typography.heading, color: colors.textPrimary, marginBottom: spacing.sm },
  stack: { gap: spacing.md, marginBottom: spacing.xl },
  roomCard: { gap: 8 },
  roomImg: { width: '100%', height: 140, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  roomTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  roomRate: { fontSize: 14, fontWeight: '700', color: colors.primary },
  roomMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  breakfastText: { fontSize: 11, fontWeight: '700', color: colors.success },
  calStrip: { flexDirection: 'row', gap: 6, paddingVertical: 4 },
  calDay: {
    paddingHorizontal: 8, paddingVertical: 6, borderRadius: radius.sm,
    backgroundColor: '#EEF5F1', borderWidth: 1, borderColor: colors.border, alignItems: 'center',
  },
  calDayFull: { backgroundColor: '#FEE2E2' },
  calDate: { fontSize: 10, fontWeight: '700', color: colors.textPrimary },
  calUnits: { fontSize: 10, color: colors.primary },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  modalBody: { gap: spacing.md, paddingBottom: spacing.xl },
  stepBox: { gap: 10 },
  stepTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  label: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  input: {
    minHeight: 42, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, paddingHorizontal: 10, fontSize: 14, color: colors.textPrimary,
  },
  selectRow: {
    padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  selectRowActive: { borderColor: colors.primary, backgroundColor: '#EEF5F1' },
  quoteRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  quoteTotalRow: {
    flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1,
    borderTopColor: colors.border, paddingTop: 8, marginTop: 4,
  },
  acceptRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  acceptRowActive: { borderColor: colors.primary, backgroundColor: '#EEF5F1' },
  errText: { fontSize: 12, fontWeight: '600', color: colors.error },
  navRow: { gap: 8, marginTop: spacing.md },
});
