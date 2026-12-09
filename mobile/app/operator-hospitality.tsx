import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, Calendar, CheckCircle2, ImagePlus, Lock, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { addDaysToDateOnly, getDoualaTodayDateString } from '../../shared/validation/guesthouse';
import type {
  CancellationPolicyType,
  GuesthouseSummary,
  ReservationRecord,
  RoomAvailabilityDay,
  RoomCategorySlug,
  RoomMaintenanceBlock,
} from '../../shared/types/guesthouse';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import {
  createMobileMaintenanceBlock,
  createMobileRoomType,
  deleteMobileMaintenanceBlock,
  fetchMobileRoomAvailabilitySnapshot,
  fetchOperatorGuesthouseBlocks,
  fetchOperatorMobileData,
  saveMobileGuesthouseDetailsAndPolicy,
  toggleMobileRoomActive,
  transitionMobileOperatorReservation,
  uploadMobileRoomTypePhoto,
} from '../src/services/guesthouses';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

type OpTab = 'rooms' | 'calendar' | 'reservations' | 'policies';

export default function OperatorHospitalityScreen() {
  const { user, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();
  const today = useMemo(() => getDoualaTodayDateString(), []);

  const [tab, setTab] = useState<OpTab>('rooms');
  const [guesthouses, setGuesthouses] = useState<GuesthouseSummary[]>([]);
  const [selectedGhId, setSelectedGhId] = useState('');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [blocks, setBlocks] = useState<RoomMaintenanceBlock[]>([]);
  const [calendars, setCalendars] = useState<Record<string, RoomAvailabilityDay[]>>({});
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Room create form
  const [rtName, setRtName] = useState('');
  const [rtCategory, setRtCategory] = useState<RoomCategorySlug>('deluxe');
  const [rtRate, setRtRate] = useState('35000');
  const [rtRoomsCount, setRtRoomsCount] = useState('3');
  const [rtMaxGuests, setRtMaxGuests] = useState('2');

  // Maintenance block form
  const [blockRtId, setBlockRtId] = useState('');
  const [blockStart, setBlockStart] = useState(today);
  const [blockEnd, setBlockEnd] = useState(addDaysToDateOnly(today, 2));
  const [blockUnits, setBlockUnits] = useState('1');

  // Details & policy form
  const [checkInTime, setCheckInTime] = useState('14:00');
  const [checkOutTime, setCheckOutTime] = useState('11:00');
  const [houseRules, setHouseRules] = useState('');
  const [contactPhone, setContactPhone] = useState('+237');
  const [cleaningFee, setCleaningFee] = useState('0');
  const [policyType, setPolicyType] = useState<CancellationPolicyType>('moderate');

  const selectedGh = useMemo(
    () => guesthouses.find((g) => g.id === selectedGhId) ?? guesthouses[0] ?? null,
    [guesthouses, selectedGhId],
  );

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const data = await fetchOperatorMobileData(user.id);
    setGuesthouses(data.guesthouses);
    setReservations(data.reservations);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!selectedGh) return;
    if (!selectedGhId) setSelectedGhId(selectedGh.id);
    if (!blockRtId && selectedGh.roomTypes[0]) setBlockRtId(selectedGh.roomTypes[0].id);
    setCheckInTime(selectedGh.details?.checkInTime ?? '14:00');
    setCheckOutTime(selectedGh.details?.checkOutTime ?? '11:00');
    setHouseRules(selectedGh.details?.houseRules ?? '');
    setContactPhone(selectedGh.details?.contactPhone ?? '+237');
    setCleaningFee(String(selectedGh.details?.cleaningFeeMinorUnits ?? 0));
    setPolicyType(selectedGh.cancellationPolicy?.policyType ?? 'moderate');

    fetchOperatorGuesthouseBlocks(selectedGh.id).then(setBlocks);
    Promise.all(
      selectedGh.roomTypes.map(async (rt) => ({
        id: rt.id,
        days: await fetchMobileRoomAvailabilitySnapshot(rt, today, addDaysToDateOnly(today, 14)),
      })),
    ).then((entries) => {
      const map: Record<string, RoomAvailabilityDay[]> = {};
      for (const e of entries) map[e.id] = e.days;
      setCalendars(map);
    });
  }, [blockRtId, selectedGh, selectedGhId, today]);

  if (!user) {
    return (
      <ScreenContainer>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>{t.hospitality.operatorConsoleTab}</Text>
        </View>
        <RentcamCard style={styles.card}>
          <Text style={styles.body}>Sign in to manage rooms, calendars, and guesthouse reservations.</Text>
          <RentcamButton
            label={t.auth.signInCta}
            onPress={() => {
              setPostAuthRedirect('/operator-hospitality');
              router.replace({ pathname: '/(auth)/login', params: { redirect: '/operator-hospitality' } });
            }}
          />
        </RentcamCard>
      </ScreenContainer>
    );
  }

  const handleUploadRoomPhoto = (roomTypeId: string) => {
    if (!selectedGh || Platform.OS !== 'web' || typeof document === 'undefined') {
      setError('Room photo upload requires file selection from device.');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setError(null);
      const res = await uploadMobileRoomTypePhoto(
        user.id,
        selectedGh.propertyId ?? selectedGh.id,
        roomTypeId,
        {
          file,
          name: file.name,
          mimeType: file.type || 'image/jpeg',
          mediaType: 'image',
        },
      );
      if (res.error) {
        setError(res.error);
      } else {
        setFeedback('Room photo uploaded.');
        load();
      }
    };
    input.click();
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t.hospitality.operatorConsoleTab}</Text>
          </View>
          <Pressable onPress={load} style={styles.circleBtn}>
            <RefreshCw size={16} color={colors.primary} />
          </Pressable>
        </View>

        {feedback ? (
          <RentcamCard style={styles.feedbackCard}>
            <Text style={styles.feedbackText}>{feedback}</Text>
          </RentcamCard>
        ) : null}
        {error ? (
          <RentcamCard style={styles.errCard}>
            <Text style={styles.errText}>{error}</Text>
          </RentcamCard>
        ) : null}

        {loading ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.body}>Loading your guesthouse operations...</Text>
          </RentcamCard>
        ) : guesthouses.length === 0 ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.titleSm}>No Guesthouse Listings Found</Text>
            <Text style={styles.body}>
              Submit a Guesthouse / Short-Stay listing first to configure room categories and reservations.
            </Text>
            <RentcamButton
              label={t.owner.listYourProperty}
              onPress={() => router.push('/submit-listing')}
            />
          </RentcamCard>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
              <View style={styles.chipRow}>
                {guesthouses.map((gh) => (
                  <Pressable
                    key={gh.id}
                    onPress={() => setSelectedGhId(gh.id)}
                    style={[styles.chip, selectedGh?.id === gh.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selectedGh?.id === gh.id && styles.chipTextActive]}>
                      {gh.name} ({gh.propertyModerationStatus})
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
              <View style={styles.chipRow}>
                {(
                  [
                    { id: 'rooms', label: 'Rooms & Photos' },
                    { id: 'calendar', label: 'Calendar & Blocks' },
                    { id: 'reservations', label: `Requests (${reservations.length})` },
                    { id: 'policies', label: 'Policies' },
                  ] as const
                ).map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => setTab(item.id)}
                    style={[styles.chip, tab === item.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, tab === item.id && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            {tab === 'rooms' && selectedGh && (
              <View style={styles.stack}>
                <RentcamCard style={styles.card}>
                  <Text style={styles.titleSm}>Add Room Category</Text>
                  <TextInput
                    value={rtName}
                    onChangeText={setRtName}
                    placeholder="Room Name (e.g. Executive Suite)"
                    style={styles.input}
                  />
                  <View style={styles.row2}>
                    <TextInput
                      keyboardType="numeric"
                      value={rtRate}
                      onChangeText={setRtRate}
                      placeholder="Nightly XAF"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      keyboardType="numeric"
                      value={rtRoomsCount}
                      onChangeText={setRtRoomsCount}
                      placeholder="Units"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      keyboardType="numeric"
                      value={rtMaxGuests}
                      onChangeText={setRtMaxGuests}
                      placeholder="Max Guests"
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>
                  <RentcamButton
                    label="Create Room Category"
                    onPress={async () => {
                      setError(null);
                      const res = await createMobileRoomType({
                        guesthouseId: selectedGh.id,
                        name: rtName,
                        roomCategory: rtCategory,
                        description: `${rtName} accommodation unit`,
                        nightlyRateMinorUnits: Number(rtRate),
                        roomsCount: Number(rtRoomsCount),
                        maxAdults: Number(rtMaxGuests),
                        maxChildren: 1,
                        maxGuests: Number(rtMaxGuests),
                      });
                      if (res.error) setError(res.error);
                      else {
                        setRtName('');
                        setFeedback('Room category created.');
                        load();
                      }
                    }}
                  />
                </RentcamCard>

                {selectedGh.roomTypes.map((rt) => (
                  <RentcamCard key={rt.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.titleSm}>{rt.name}</Text>
                      <Text style={styles.rateText}>
                        {formatMinorUnitsMoney(rt.nightlyRateMinorUnits, rt.currency, language)}/night
                      </Text>
                    </View>
                    <Text style={styles.metaSmall}>
                      {rt.roomsCount} units · Max {rt.maxGuests} guests · {rt.isActive ? 'Active' : 'Disabled'}
                    </Text>
                    {rt.images.length > 0 ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View style={styles.chipRow}>
                          {rt.images.map((img) => (
                            <Image
                              key={img.id}
                              source={{ uri: img.publicUrl ?? img.storagePath }}
                              style={styles.thumb}
                            />
                          ))}
                        </View>
                      </ScrollView>
                    ) : null}
                    <View style={styles.row2}>
                      <Pressable onPress={() => handleUploadRoomPhoto(rt.id)} style={styles.actionBtn}>
                        <ImagePlus size={14} color={colors.primary} />
                        <Text style={styles.actionText}>Add Photo</Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          await toggleMobileRoomActive(rt.id, !rt.isActive);
                          load();
                        }}
                        style={styles.actionBtn}
                      >
                        <Text style={styles.actionText}>{rt.isActive ? 'Disable' : 'Enable'}</Text>
                      </Pressable>
                    </View>
                  </RentcamCard>
                ))}
              </View>
            )}

            {tab === 'calendar' && selectedGh && (
              <View style={styles.stack}>
                <RentcamCard style={styles.card}>
                  <Text style={styles.titleSm}>Block Dates (Maintenance / Offline Hold)</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.chipRow}>
                      {selectedGh.roomTypes.map((rt) => (
                        <Pressable
                          key={rt.id}
                          onPress={() => setBlockRtId(rt.id)}
                          style={[styles.chip, blockRtId === rt.id && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, blockRtId === rt.id && styles.chipTextActive]}>
                            {rt.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                  <View style={styles.row2}>
                    <TextInput value={blockStart} onChangeText={setBlockStart} placeholder="Start YYYY-MM-DD" style={[styles.input, { flex: 1 }]} />
                    <TextInput value={blockEnd} onChangeText={setBlockEnd} placeholder="End YYYY-MM-DD" style={[styles.input, { flex: 1 }]} />
                    <TextInput keyboardType="numeric" value={blockUnits} onChangeText={setBlockUnits} placeholder="Units" style={[styles.input, { width: 70 }]} />
                  </View>
                  <RentcamButton
                    label="Create Maintenance Block"
                    onPress={async () => {
                      if (!blockRtId) return;
                      const res = await createMobileMaintenanceBlock(user.id, {
                        guesthouseId: selectedGh.id,
                        roomTypeId: blockRtId,
                        startDate: blockStart,
                        endDate: blockEnd,
                        unitsBlocked: Number(blockUnits),
                        reason: 'maintenance',
                      });
                      if (res.error) setError(res.error);
                      else {
                        setFeedback('Dates blocked.');
                        fetchOperatorGuesthouseBlocks(selectedGh.id).then(setBlocks);
                        load();
                      }
                    }}
                  />
                </RentcamCard>

                {selectedGh.roomTypes.map((rt) => (
                  <RentcamCard key={rt.id} style={styles.card}>
                    <Text style={styles.titleSm}>{rt.name} · Next 14 Days</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={styles.chipRow}>
                        {(calendars[rt.id] ?? []).map((d) => (
                          <View key={d.stayDate} style={styles.calBox}>
                            <Text style={styles.calDate}>{d.stayDate.slice(5)}</Text>
                            <Text style={styles.calAvail}>{d.availableUnits}/{d.totalUnits}</Text>
                          </View>
                        ))}
                      </View>
                    </ScrollView>
                  </RentcamCard>
                ))}

                {blocks.map((b) => (
                  <RentcamCard key={b.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.metaText}>
                        <Lock size={12} color={colors.error} /> {b.startDate} → {b.endDate} ({b.unitsBlocked} unit)
                      </Text>
                      <Pressable
                        onPress={async () => {
                          await deleteMobileMaintenanceBlock(b.id);
                          fetchOperatorGuesthouseBlocks(selectedGh.id).then(setBlocks);
                          load();
                        }}
                      >
                        <Trash2 size={15} color={colors.error} />
                      </Pressable>
                    </View>
                  </RentcamCard>
                ))}
              </View>
            )}

            {tab === 'reservations' && (
              <View style={styles.stack}>
                {reservations.length === 0 ? (
                  <RentcamCard style={styles.card}>
                    <Text style={styles.body}>No guest reservations received yet.</Text>
                  </RentcamCard>
                ) : (
                  reservations.map((r) => (
                    <RentcamCard key={r.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.titleSm}>{r.bookingReference || r.id.slice(0, 8)}</Text>
                        <Text style={styles.statusTag}>{r.status.toUpperCase()}</Text>
                      </View>
                      <Text style={styles.metaText}>
                        {r.roomTypeName} · {r.checkInDate} → {r.checkOutDate} ({r.nightsCount}n)
                      </Text>
                      <Text style={styles.metaSmall}>
                        Guest: {r.guestContactName} · {r.guestContactPhone}
                      </Text>
                      <Text style={styles.rateText}>
                        {formatMinorUnitsMoney(r.totalMinorUnits, r.currency, language)}
                      </Text>

                      <View style={styles.row2}>
                        {r.status === 'pending' && (
                          <Pressable
                            onPress={async () => {
                              await transitionMobileOperatorReservation(user.id, r.id, 'accepted');
                              load();
                            }}
                            style={styles.acceptBtn}
                          >
                            <CheckCircle2 size={13} color="#FFFFFF" />
                            <Text style={styles.btnWhite}>Accept</Text>
                          </Pressable>
                        )}
                        {(r.status === 'pending' || r.status === 'accepted') && (
                          <Pressable
                            onPress={async () => {
                              await transitionMobileOperatorReservation(user.id, r.id, 'confirmed');
                              load();
                            }}
                            style={styles.acceptBtn}
                          >
                            <Text style={styles.btnWhite}>Confirm</Text>
                          </Pressable>
                        )}
                        {(r.status === 'pending' || r.status === 'accepted') && (
                          <Pressable
                            onPress={async () => {
                              await transitionMobileOperatorReservation(user.id, r.id, 'rejected', 'Unavailable');
                              load();
                            }}
                            style={styles.rejectBtn}
                          >
                            <XCircle size={13} color={colors.error} />
                            <Text style={styles.rejectText}>Reject</Text>
                          </Pressable>
                        )}
                        {r.status === 'confirmed' && (
                          <Pressable
                            onPress={async () => {
                              await transitionMobileOperatorReservation(user.id, r.id, 'completed');
                              load();
                            }}
                            style={styles.actionBtn}
                          >
                            <Text style={styles.actionText}>Mark Completed</Text>
                          </Pressable>
                        )}
                      </View>
                    </RentcamCard>
                  ))
                )}
              </View>
            )}

            {tab === 'policies' && selectedGh && (
              <RentcamCard style={styles.card}>
                <Text style={styles.titleSm}>Check-In, Contact & Cancellation Policy</Text>
                <View style={styles.row2}>
                  <TextInput value={checkInTime} onChangeText={setCheckInTime} placeholder="Check-in 14:00" style={[styles.input, { flex: 1 }]} />
                  <TextInput value={checkOutTime} onChangeText={setCheckOutTime} placeholder="Check-out 11:00" style={[styles.input, { flex: 1 }]} />
                </View>
                <TextInput value={contactPhone} onChangeText={setContactPhone} placeholder="Operator Phone" style={styles.input} />
                <TextInput keyboardType="numeric" value={cleaningFee} onChangeText={setCleaningFee} placeholder="Cleaning Fee XAF" style={styles.input} />
                <TextInput value={houseRules} onChangeText={setHouseRules} placeholder="House rules..." style={styles.input} />
                <View style={styles.chipRow}>
                  {(['flexible', 'moderate', 'strict'] as const).map((pt) => (
                    <Pressable
                      key={pt}
                      onPress={() => setPolicyType(pt)}
                      style={[styles.chip, policyType === pt && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, policyType === pt && styles.chipTextActive]}>
                        {pt}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <RentcamButton
                  label="Save Details & Policy"
                  onPress={async () => {
                    const hours = policyType === 'flexible' ? 24 : policyType === 'moderate' ? 48 : 168;
                    const res = await saveMobileGuesthouseDetailsAndPolicy(
                      selectedGh.id,
                      {
                        checkInTime,
                        checkOutTime,
                        contactPhone,
                        houseRules,
                        cleaningFeeMinorUnits: Number(cleaningFee) || 0,
                      },
                      {
                        policyType,
                        nameEn: `${policyType} cancellation`,
                        nameFr: `Politique ${policyType}`,
                        descriptionEn: `Free cancellation up to ${hours} hours before check-in.`,
                        descriptionFr: `Annulation gratuite jusqu’a ${hours}h avant l’arrivee.`,
                        freeCancellationHoursBeforeCheckin: hours,
                        refundPercentageBeforeCutoff: 100,
                        refundPercentageAfterCutoff: 0,
                      },
                    );
                    if (res.error) setError(res.error);
                    else {
                      setFeedback('Guesthouse details and policy saved.');
                      load();
                    }
                  }}
                />
              </RentcamCard>
            )}
          </>
        )}
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  circleBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  title: { ...typography.heading, color: colors.textPrimary },
  titleSm: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  body: { fontSize: 13, color: colors.textSecondary },
  card: { gap: 8 },
  hScroll: { marginBottom: spacing.sm },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  feedbackCard: { backgroundColor: '#EEF5F1', marginBottom: spacing.sm },
  feedbackText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  errCard: { backgroundColor: '#FEE2E2', marginBottom: spacing.sm },
  errText: { fontSize: 12, fontWeight: '700', color: colors.error },
  stack: { gap: spacing.md, marginBottom: spacing.xl },
  input: {
    minHeight: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.canvas, paddingHorizontal: 10, fontSize: 13, color: colors.textPrimary,
  },
  row2: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rateText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  metaText: { fontSize: 13, color: colors.textPrimary },
  metaSmall: { fontSize: 12, color: colors.textSecondary },
  thumb: { width: 72, height: 54, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.canvas,
  },
  actionText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  calBox: {
    padding: 8, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: '#EEF5F1', alignItems: 'center', minWidth: 52,
  },
  calDate: { fontSize: 10, fontWeight: '700', color: colors.textPrimary },
  calAvail: { fontSize: 11, fontWeight: '700', color: colors.primary },
  statusTag: { fontSize: 11, fontWeight: '700', color: colors.primary },
  acceptBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm,
  },
  btnWhite: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  rejectBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.error,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm,
  },
  rejectText: { fontSize: 12, fontWeight: '700', color: colors.error },
});
