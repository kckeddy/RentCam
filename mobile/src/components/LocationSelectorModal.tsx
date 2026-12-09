import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Navigation, MapPin } from 'lucide-react-native';
import { CAMEROON_CITIES, CAMEROON_REGIONS } from '../../../shared/constants/cameroon';
import { useI18n } from '../contexts/I18nContext';
import { useMarketplace } from '../contexts/MarketplaceContext';
import { CAMEROON_CITY_COORDINATES, getNeighbourhoodsForCity } from '../services/location';
import { colors, radius, spacing, typography } from '../theme/tokens';
import { RentcamButton, RentcamModal } from './ui/Primitives';

export function LocationSelectorModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { language, t } = useI18n();
  const { selectedLocation, setSelectedLocation, detectGpsLocation, gpsBusy } = useMarketplace();
  const [regionFilter, setRegionFilter] = useState<string>(selectedLocation.regionCode);
  const [gpsFeedback, setGpsFeedback] = useState<string | null>(null);

  const citiesInRegion = CAMEROON_CITIES.filter((c) => c.regionCode === regionFilter);
  const neighbourhoods = getNeighbourhoodsForCity(selectedLocation.citySlug);

  const handleUseGps = async () => {
    setGpsFeedback(null);
    const res = await detectGpsLocation();
    if (res.error) {
      setGpsFeedback(res.error);
    } else {
      onClose();
    }
  };

  return (
    <RentcamModal visible={visible} title={t.marketplace.selectLocation} onClose={onClose}>
      <View style={styles.gpsBox}>
        <Text style={styles.gpsRationale}>{t.marketplace.gpsRationale}</Text>
        <RentcamButton
          label={t.marketplace.useGps}
          loading={gpsBusy}
          variant="secondary"
          onPress={handleUseGps}
        />
        {gpsFeedback ? <Text style={styles.gpsError}>{gpsFeedback}</Text> : null}
      </View>

      <Text style={styles.sectionLabel}>{t.profileSetup.regionLabel}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
        <View style={styles.chipRow}>
          {CAMEROON_REGIONS.map((reg) => {
            const active = regionFilter === reg.code;
            return (
              <Pressable
                key={reg.code}
                onPress={() => setRegionFilter(reg.code)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {language === 'fr' ? reg.nameFr : reg.nameEn}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <Text style={styles.sectionLabel}>{t.profileSetup.cityLabel}</Text>
      <ScrollView style={styles.cityList} showsVerticalScrollIndicator={false}>
        {citiesInRegion.map((city) => {
          const active = selectedLocation.citySlug === city.slug;
          return (
            <Pressable
              key={city.id}
              onPress={() => {
                setSelectedLocation({
                  regionCode: city.regionCode,
                  citySlug: city.slug,
                  cityNameEn: city.nameEn,
                  cityNameFr: city.nameFr,
                  latitude: CAMEROON_CITY_COORDINATES[city.slug]?.lat ?? null,
                  longitude: CAMEROON_CITY_COORDINATES[city.slug]?.lng ?? null,
                  source: 'manual',
                });
                onClose();
              }}
              style={[styles.cityItem, active && styles.cityItemActive]}
            >
              <View style={styles.cityLeft}>
                <MapPin size={15} color={active ? colors.primary : colors.textSecondary} />
                <Text style={[styles.cityName, active && styles.cityNameActive]}>
                  {language === 'fr' ? city.nameFr : city.nameEn}
                </Text>
              </View>
              <Navigation size={13} color={colors.textMuted} />
            </Pressable>
          );
        })}

        {neighbourhoods.length > 0 ? (
          <View style={styles.neighbourhoodWrap}>
            <Text style={styles.sectionLabel}>Popular Neighbourhoods</Text>
            <View style={styles.neighbourhoodGrid}>
              {neighbourhoods.map((n) => (
                <Pressable
                  key={n}
                  onPress={() => {
                    setSelectedLocation({
                      ...selectedLocation,
                      neighbourhood: n,
                      source: 'manual',
                    });
                    onClose();
                  }}
                  style={styles.neighbourhoodBtn}
                >
                  <Text style={styles.neighbourhoodText}>{n}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </RentcamModal>
  );
}

const styles = StyleSheet.create({
  gpsBox: {
    backgroundColor: colors.canvas,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  gpsRationale: {
    ...typography.caption,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  gpsError: {
    fontSize: 12,
    color: colors.warning,
  },
  sectionLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: 6,
    marginTop: 4,
  },
  chipScroll: {
    maxHeight: 44,
    marginBottom: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  cityList: {
    maxHeight: 230,
  },
  cityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
    backgroundColor: colors.surface,
  },
  cityItemActive: {
    borderColor: colors.primary,
    backgroundColor: '#F0F6F3',
  },
  cityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cityName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  cityNameActive: {
    color: colors.primary,
  },
  neighbourhoodWrap: {
    marginTop: spacing.sm,
  },
  neighbourhoodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  neighbourhoodBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  neighbourhoodText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
});
