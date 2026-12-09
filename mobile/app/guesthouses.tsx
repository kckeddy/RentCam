import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, Calendar, CheckCircle2, Hotel, MapPin, Search, Star, Users } from 'lucide-react-native';
import { CAMEROON_CITIES, formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { addDaysToDateOnly, getDoualaTodayDateString } from '../../shared/validation/guesthouse';
import type { GuesthouseSummary, GuesthouseType } from '../../shared/types/guesthouse';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { CATEGORY_CARD_IMAGES } from '../src/constants/visualAssets';
import { useI18n } from '../src/contexts/I18nContext';
import { fetchMobileGuesthouses } from '../src/services/guesthouses';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

const TYPES: { id: GuesthouseType | ''; en: string; fr: string }[] = [
  { id: '', en: 'All Stays', fr: 'Tous les sejours' },
  { id: 'guesthouse', en: 'Guesthouses', fr: 'Maisons d’hotes' },
  { id: 'short_stay_apartment', en: 'Short-Stay Apts', fr: 'Apparts meubles' },
  { id: 'furnished_studio', en: 'Studios', fr: 'Studios' },
  { id: 'villa_stay', en: 'Villas', fr: 'Villas' },
  { id: 'serviced_residence', en: 'Residences', fr: 'Residences' },
];

export default function GuesthousesScreen() {
  const { language, t } = useI18n();
  const today = useMemo(() => getDoualaTodayDateString(), []);

  const [destination, setDestination] = useState('');
  const [citySlug, setCitySlug] = useState('');
  const [guesthouseType, setGuesthouseType] = useState<GuesthouseType | ''>('');
  const [useDates, setUseDates] = useState(false);
  const [checkInDate, setCheckInDate] = useState(addDaysToDateOnly(today, 1));
  const [checkOutDate, setCheckOutDate] = useState(addDaysToDateOnly(today, 3));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [rooms, setRooms] = useState(1);
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');

  const [items, setItems] = useState<GuesthouseSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const list = await fetchMobileGuesthouses({
      destination: destination.trim() || undefined,
      citySlug: citySlug || undefined,
      guesthouseType,
      checkInDate: useDates ? checkInDate : undefined,
      checkOutDate: useDates ? checkOutDate : undefined,
      adults,
      children,
      rooms,
      sort,
    });
    setItems(list);
    setLoading(false);
  }, [adults, checkInDate, checkOutDate, children, citySlug, destination, guesthouseType, rooms, sort, useDates]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t.hospitality.discoveryTab}</Text>
            <Text style={styles.subtitle}>{t.hospitality.discoverySubtitle}</Text>
          </View>
          <Pressable onPress={() => router.push('/reservations')} style={styles.resBtn}>
            <Text style={styles.resBtnText}>{t.hospitality.myReservationsTab}</Text>
          </Pressable>
        </View>

        <RentcamCard style={styles.searchCard}>
          <View style={styles.searchInputRow}>
            <Search size={16} color={colors.textSecondary} />
            <TextInput
              value={destination}
              onChangeText={setDestination}
              placeholder={t.hospitality.searchDestination}
              placeholderTextColor={colors.textMuted}
              style={styles.input}
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
            <View style={styles.chipRow}>
              <Pressable onPress={() => setCitySlug('')} style={[styles.chip, !citySlug && styles.chipActive]}>
                <Text style={[styles.chipText, !citySlug && styles.chipTextActive]}>All CM</Text>
              </Pressable>
              {CAMEROON_CITIES.map((c) => (
                <Pressable
                  key={c.slug}
                  onPress={() => setCitySlug(citySlug === c.slug ? '' : c.slug)}
                  style={[styles.chip, citySlug === c.slug && styles.chipActive]}
                >
                  <Text style={[styles.chipText, citySlug === c.slug && styles.chipTextActive]}>
                    {language === 'fr' ? c.nameFr : c.nameEn}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <View style={styles.dateToggleRow}>
            <Pressable onPress={() => setUseDates((v) => !v)} style={styles.toggleRow}>
              <Calendar size={15} color={colors.primary} />
              <Text style={styles.toggleText}>
                {useDates ? 'Checking live room availability' : 'Check availability by dates'}
              </Text>
            </Pressable>
            <View style={styles.steppersRow}>
              <Text style={styles.metaSmall}>
                <Users size={12} color={colors.textSecondary} /> {adults + children} · {rooms} rm
              </Text>
            </View>
          </View>

          {useDates ? (
            <View style={styles.datesRow}>
              <TextInput
                value={checkInDate}
                onChangeText={setCheckInDate}
                placeholder="Check-in YYYY-MM-DD"
                style={[styles.dateInput, { flex: 1 }]}
              />
              <TextInput
                value={checkOutDate}
                onChangeText={setCheckOutDate}
                placeholder="Check-out YYYY-MM-DD"
                style={[styles.dateInput, { flex: 1 }]}
              />
            </View>
          ) : null}

          <View style={styles.stepperGrid}>
            <View style={styles.stepperBox}>
              <Text style={styles.stepperLabel}>{t.hospitality.adults}</Text>
              <View style={styles.stepperControls}>
                <Pressable onPress={() => setAdults((a) => Math.max(1, a - 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>-</Text>
                </Pressable>
                <Text style={styles.stepVal}>{adults}</Text>
                <Pressable onPress={() => setAdults((a) => Math.min(12, a + 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>+</Text>
                </Pressable>
              </View>
            </View>
            <View style={styles.stepperBox}>
              <Text style={styles.stepperLabel}>{t.hospitality.children}</Text>
              <View style={styles.stepperControls}>
                <Pressable onPress={() => setChildren((c) => Math.max(0, c - 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>-</Text>
                </Pressable>
                <Text style={styles.stepVal}>{children}</Text>
                <Pressable onPress={() => setChildren((c) => Math.min(8, c + 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>+</Text>
                </Pressable>
              </View>
            </View>
            <View style={styles.stepperBox}>
              <Text style={styles.stepperLabel}>{t.hospitality.rooms}</Text>
              <View style={styles.stepperControls}>
                <Pressable onPress={() => setRooms((r) => Math.max(1, r - 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>-</Text>
                </Pressable>
                <Text style={styles.stepVal}>{rooms}</Text>
                <Pressable onPress={() => setRooms((r) => Math.min(8, r + 1))} style={styles.stepBtn}>
                  <Text style={styles.stepBtnText}>+</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </RentcamCard>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
          <View style={styles.chipRow}>
            {TYPES.map((tp) => (
              <Pressable
                key={tp.id || 'all'}
                onPress={() => setGuesthouseType(tp.id)}
                style={[styles.chip, guesthouseType === tp.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, guesthouseType === tp.id && styles.chipTextActive]}>
                  {language === 'fr' ? tp.fr : tp.en}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>

        <View style={styles.sortRow}>
          <Text style={styles.resultCount}>{items.length} approved stay(s)</Text>
          <View style={styles.chipRow}>
            {(
              [
                { id: 'newest', label: 'Newest' },
                { id: 'price_asc', label: 'Price ↑' },
                { id: 'price_desc', label: 'Price ↓' },
              ] as const
            ).map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setSort(s.id)}
                style={[styles.miniChip, sort === s.id && styles.miniChipActive]}
              >
                <Text style={[styles.miniChipText, sort === s.id && styles.miniChipTextActive]}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {loading ? (
          <RentcamCard style={styles.emptyCard}>
            <Text style={styles.body}>Checking approved guesthouses & live room inventory...</Text>
          </RentcamCard>
        ) : items.length === 0 ? (
          <RentcamCard style={styles.emptyCard}>
            <Hotel size={28} color={colors.primary} />
            <Text style={styles.titleSm}>{t.hospitality.noGuesthousesTitle}</Text>
            <Text style={styles.body}>{t.hospitality.noGuesthousesBody}</Text>
            <RentcamButton label="Reset Search" variant="secondary" onPress={() => {
              setDestination('');
              setCitySlug('');
              setGuesthouseType('');
              setUseDates(false);
            }} />
          </RentcamCard>
        ) : (
          <View style={styles.listStack}>
            {items.map((gh) => {
              const verified =
                gh.verificationStatus === 'verified' ||
                gh.operator?.verificationStatus === 'verified' ||
                gh.operator?.agencyVerificationStatus === 'verified';
              return (
                <Pressable
                  key={gh.id}
                  onPress={() =>
                    router.push({
                      pathname: `/guesthouse/${gh.id}`,
                      params: useDates ? { checkInDate, checkOutDate, adults: String(adults), children: String(children), rooms: String(rooms) } : {},
                    })
                  }
                  style={styles.ghCard}
                >
                  <Image
                    source={gh.coverImageUrl ? { uri: gh.coverImageUrl } : CATEGORY_CARD_IMAGES.guesthouses}
                    style={styles.ghImage}
                    resizeMode="cover"
                  />
                  <View style={styles.ghBody}>
                    <View style={styles.ghTopRow}>
                      <Text style={styles.ghType}>{gh.guesthouseType.replace(/_/g, ' ')}</Text>
                      {gh.reviewSummary ? (
                        <View style={styles.ratingRow}>
                          <Star size={12} color={colors.accent} fill={colors.accent} />
                          <Text style={styles.ratingText}>
                            {gh.reviewSummary.averageRating} ({gh.reviewSummary.reviewCount})
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.ghTitle}>{gh.name}</Text>
                    <View style={styles.locRow}>
                      <MapPin size={13} color={colors.primary} />
                      <Text style={styles.metaSmall}>
                        {gh.neighbourhood ? `${gh.neighbourhood}, ` : ''}{gh.cityName}
                      </Text>
                      {verified ? (
                        <View style={styles.verifiedTag}>
                          <CheckCircle2 size={12} color={colors.success} />
                          <Text style={styles.verifiedText}>Verified</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.ghFooter}>
                      <Text style={styles.rateText}>
                        {gh.startingNightlyRateMinorUnits !== null
                          ? `${formatMinorUnitsMoney(gh.startingNightlyRateMinorUnits, gh.defaultCurrency, language)} / night`
                          : 'Rate on selection'}
                      </Text>
                      <Text style={styles.bookLink}>View Rooms →</Text>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </AnimatedEntrance>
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
  subtitle: { fontSize: 12, color: colors.textSecondary },
  resBtn: {
    paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.sm,
    backgroundColor: '#EEF5F1', borderWidth: 1, borderColor: colors.primary,
  },
  resBtnText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  searchCard: { gap: spacing.sm, marginBottom: spacing.md },
  searchInputRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42,
    borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.canvas, paddingHorizontal: 10,
  },
  input: { flex: 1, fontSize: 14, color: colors.textPrimary },
  hScroll: { marginBottom: spacing.xs },
  chipRow: { flexDirection: 'row', gap: 6 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  dateToggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toggleText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  steppersRow: { flexDirection: 'row', alignItems: 'center' },
  datesRow: { flexDirection: 'row', gap: 8 },
  dateInput: {
    minHeight: 40, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.canvas, paddingHorizontal: 10, fontSize: 12, color: colors.textPrimary,
  },
  stepperGrid: { flexDirection: 'row', gap: 8 },
  stepperBox: {
    flex: 1, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.canvas, padding: 8, alignItems: 'center', gap: 4,
  },
  stepperLabel: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  stepBtnText: { fontWeight: '700', color: colors.textPrimary },
  stepVal: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  sortRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  resultCount: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  miniChip: {
    paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.sm,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  miniChipActive: { borderColor: colors.primary, backgroundColor: '#EEF5F1' },
  miniChipText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  miniChipTextActive: { color: colors.primary },
  emptyCard: { padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
  titleSm: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  body: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  listStack: { gap: spacing.md, marginBottom: spacing.xl },
  ghCard: {
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, overflow: 'hidden',
  },
  ghImage: { width: '100%', height: 170, backgroundColor: colors.surfaceMuted },
  ghBody: { padding: spacing.md, gap: 5 },
  ghTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ghType: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', color: colors.primary },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ratingText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  ghTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaSmall: { fontSize: 12, color: colors.textSecondary },
  verifiedTag: { flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 'auto' },
  verifiedText: { fontSize: 11, fontWeight: '700', color: colors.success },
  ghFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 4,
  },
  rateText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  bookLink: { fontSize: 12, fontWeight: '700', color: colors.accent },
});
