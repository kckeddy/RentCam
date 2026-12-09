import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, Calendar, Mail, MapPin, Phone, RefreshCw } from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import {
  evaluateCancellationEligibility,
  getDoualaTodayDateString,
} from '../../shared/validation/guesthouse';
import type { ReservationRecord } from '../../shared/types/guesthouse';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  RentcamModal,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import {
  cancelGuestMobileReservation,
  fetchGuestMobileReservations,
} from '../src/services/guesthouses';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

type TabId = 'upcoming' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'all';

export default function ReservationsScreen() {
  const { user, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();
  const today = useMemo(() => getDoualaTodayDateString(), []);

  const [tab, setTab] = useState<TabId>('upcoming');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ReservationRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const list = await fetchGuestMobileReservations(user.id);
    setReservations(list);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    return reservations.filter((r) => {
      if (tab === 'all') return true;
      if (tab === 'upcoming') {
        return ['pending', 'accepted', 'confirmed'].includes(r.status) && r.checkOutDate >= today;
      }
      if (tab === 'pending') return r.status === 'pending' || r.status === 'accepted';
      if (tab === 'confirmed') return r.status === 'confirmed';
      if (tab === 'completed') return r.status === 'completed';
      return ['cancelled', 'rejected', 'expired', 'no_show'].includes(r.status);
    });
  }, [reservations, tab, today]);

  if (!user) {
    return (
      <ScreenContainer>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>{t.hospitality.myReservationsTab}</Text>
        </View>
        <RentcamCard style={styles.emptyCard}>
          <Text style={styles.body}>Sign in to track your guesthouse reservations and booking status.</Text>
          <RentcamButton
            label={t.auth.signInCta}
            onPress={() => {
              setPostAuthRedirect('/reservations');
              router.replace({ pathname: '/(auth)/login', params: { redirect: '/reservations' } });
            }}
          />
        </RentcamCard>
      </ScreenContainer>
    );
  }

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    const res = await cancelGuestMobileReservation(user.id, cancelTarget, cancelReason);
    setCancelling(false);
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setCancelTarget(null);
    setCancelReason('');
    setFeedback('Reservation cancelled and inventory released.');
    await load();
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t.hospitality.myReservationsTab}</Text>
          </View>
          <Pressable onPress={load} style={styles.circleBtn}>
            <RefreshCw size={16} color={colors.primary} />
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
          <View style={styles.chipRow}>
            {(
              [
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'pending', label: 'Pending' },
                { id: 'confirmed', label: 'Confirmed' },
                { id: 'completed', label: 'Completed' },
                { id: 'cancelled', label: 'Cancelled' },
                { id: 'all', label: 'All' },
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

        {feedback ? (
          <RentcamCard style={styles.feedbackCard}>
            <Text style={styles.feedbackText}>{feedback}</Text>
          </RentcamCard>
        ) : null}

        {loading ? (
          <RentcamCard style={styles.emptyCard}>
            <Text style={styles.body}>Loading your reservations...</Text>
          </RentcamCard>
        ) : filtered.length === 0 ? (
          <RentcamCard style={styles.emptyCard}>
            <Text style={styles.titleSm}>No reservations in this view</Text>
            <Text style={styles.body}>
              Discover approved Cameroon guesthouses and short-stay apartments to submit a reservation.
            </Text>
            <RentcamButton
              label={t.hospitality.discoveryTab}
              onPress={() => router.push('/guesthouses')}
            />
          </RentcamCard>
        ) : (
          <View style={styles.stack}>
            {filtered.map((res) => {
              const cancelCheck = evaluateCancellationEligibility({
                status: res.status,
                checkInDate: res.checkInDate,
                policy: res.cancellationPolicySnapshot ?? undefined,
              });
              return (
                <RentcamCard key={res.id} style={styles.resCard}>
                  <View style={styles.resHeader}>
                    <Text style={styles.refCode}>{res.bookingReference || res.id.slice(0, 8)}</Text>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{res.status.toUpperCase()}</Text>
                    </View>
                  </View>

                  <Text style={styles.ghName}>{res.guesthouseName}</Text>
                  <Text style={styles.roomName}>
                    {res.roomTypeName} · {res.roomsRequested} room(s) · {res.adultsCount} adult(s)
                  </Text>

                  <View style={styles.metaRow}>
                    <Calendar size={13} color={colors.primary} />
                    <Text style={styles.metaText}>
                      {res.checkInDate} → {res.checkOutDate} ({res.nightsCount} nights)
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <MapPin size={13} color={colors.primary} />
                    <Text style={styles.metaText}>
                      {res.guesthouseNeighbourhood ? `${res.guesthouseNeighbourhood}, ` : ''}
                      {res.guesthouseCity}
                    </Text>
                  </View>

                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Total (Unpaid Phase 4):</Text>
                    <Text style={styles.totalVal}>
                      {formatMinorUnitsMoney(res.totalMinorUnits, res.currency, language)}
                    </Text>
                  </View>

                  {res.operatorContactPhone || res.operatorContactEmail ? (
                    <View style={styles.contactBox}>
                      {res.operatorContactPhone ? (
                        <View style={styles.metaRow}>
                          <Phone size={12} color={colors.primary} />
                          <Text style={styles.metaText}>{res.operatorContactPhone}</Text>
                        </View>
                      ) : null}
                      {res.operatorContactEmail ? (
                        <View style={styles.metaRow}>
                          <Mail size={12} color={colors.primary} />
                          <Text style={styles.metaText}>{res.operatorContactEmail}</Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {res.rejectionReason ? (
                    <Text style={styles.rejectNote}>Operator note: {res.rejectionReason}</Text>
                  ) : null}

                  {cancelCheck.canCancel ? (
                    <RentcamButton
                      label="Cancel Reservation"
                      variant="secondary"
                      onPress={() => setCancelTarget(res)}
                    />
                  ) : cancelCheck.reasonIfBlocked ? (
                    <Text style={styles.metaSmall}>{cancelCheck.reasonIfBlocked}</Text>
                  ) : null}
                </RentcamCard>
              );
            })}
          </View>
        )}
      </AnimatedEntrance>

      <RentcamModal
        visible={Boolean(cancelTarget)}
        title="Cancel Reservation"
        onClose={() => setCancelTarget(null)}
      >
        <Text style={styles.body}>
          Are you sure you want to cancel booking {cancelTarget?.bookingReference}? Units will be released back to availability.
        </Text>
        <TextInput
          value={cancelReason}
          onChangeText={setCancelReason}
          placeholder="Optional cancellation reason..."
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <RentcamButton
          label="Confirm Cancellation"
          loading={cancelling}
          onPress={handleConfirmCancel}
        />
      </RentcamModal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  circleBtn: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  title: { ...typography.heading, color: colors.textPrimary },
  hScroll: { marginBottom: spacing.md },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  feedbackCard: { backgroundColor: '#F0F6F3', marginBottom: spacing.md },
  feedbackText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  emptyCard: { padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
  titleSm: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  body: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.xs },
  stack: { gap: spacing.md, marginBottom: spacing.xl },
  resCard: { gap: 8 },
  resHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  refCode: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  statusPill: {
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, backgroundColor: '#EEF5F1',
  },
  statusText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  ghName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  roomName: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, color: colors.textPrimary },
  metaSmall: { fontSize: 11, color: colors.textMuted },
  totalRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8,
  },
  totalLabel: { fontSize: 12, color: colors.textSecondary },
  totalVal: { fontSize: 15, fontWeight: '700', color: colors.primary },
  contactBox: {
    backgroundColor: colors.canvas, borderRadius: radius.sm, padding: 8, gap: 4,
  },
  rejectNote: { fontSize: 12, color: colors.error, fontWeight: '600' },
  input: {
    minHeight: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.canvas, paddingHorizontal: 10, fontSize: 13, marginVertical: spacing.sm,
  },
});
