import { CAMEROON_CITIES, CAMEROON_REGIONS } from '../../../shared/constants/cameroon';
import { POPULAR_CAMEROON_LOCATIONS } from '../../../shared/constants/marketplace';

export interface SelectedCameroonLocation {
  regionCode: string;
  citySlug: string;
  cityNameEn: string;
  cityNameFr: string;
  neighbourhood?: string;
  latitude?: number | null;
  longitude?: number | null;
  source: 'manual' | 'gps' | 'profile';
}

export const CAMEROON_CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  yaounde: { lat: 3.848, lng: 11.5021 },
  douala: { lat: 4.0511, lng: 9.7679 },
  buea: { lat: 4.155, lng: 9.2435 },
  limbe: { lat: 4.0226, lng: 9.2063 },
  kribi: { lat: 2.9373, lng: 9.9077 },
  bafoussam: { lat: 5.4778, lng: 10.4176 },
  bamenda: { lat: 5.9631, lng: 10.1591 },
  garoua: { lat: 9.3014, lng: 13.3977 },
  maroua: { lat: 10.591, lng: 14.3159 },
  ngaoundere: { lat: 7.3167, lng: 13.5833 },
  bertoua: { lat: 4.5773, lng: 13.6846 },
  ebolowa: { lat: 2.9, lng: 11.15 },
  edea: { lat: 3.8, lng: 10.1333 },
  dschang: { lat: 5.45, lng: 10.0667 },
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestCameroonCity(latitude: number, longitude: number): SelectedCameroonLocation {
  let closestSlug = 'yaounde';
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const [slug, coords] of Object.entries(CAMEROON_CITY_COORDINATES)) {
    const dist = haversineKm(latitude, longitude, coords.lat, coords.lng);
    if (dist < bestDistance) {
      bestDistance = dist;
      closestSlug = slug;
    }
  }

  const city = CAMEROON_CITIES.find((c) => c.slug === closestSlug) ?? CAMEROON_CITIES[0];
  return {
    regionCode: city.regionCode,
    citySlug: city.slug,
    cityNameEn: city.nameEn,
    cityNameFr: city.nameFr,
    latitude,
    longitude,
    source: 'gps',
  };
}

export function getDefaultCameroonLocation(citySlug?: string | null): SelectedCameroonLocation {
  const city = CAMEROON_CITIES.find((c) => c.slug === citySlug) ?? CAMEROON_CITIES[1]; // Yaounde default
  return {
    regionCode: city.regionCode,
    citySlug: city.slug,
    cityNameEn: city.nameEn,
    cityNameFr: city.nameFr,
    latitude: CAMEROON_CITY_COORDINATES[city.slug]?.lat ?? null,
    longitude: CAMEROON_CITY_COORDINATES[city.slug]?.lng ?? null,
    source: citySlug ? 'profile' : 'manual',
  };
}

export async function requestDeviceGpsLocation(): Promise<{
  location?: SelectedCameroonLocation;
  error?: string;
}> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (!nav || !('geolocation' in nav)) {
    return {
      error: 'Location services are unavailable on this device. Please select your city manually.',
    };
  }

  return new Promise((resolve) => {
    nav.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        resolve({
          location: findNearestCameroonCity(latitude, longitude),
        });
      },
      (err) => {
        resolve({
          error:
            err.code === 1
              ? 'Location permission was declined. Choose a Cameroon city or neighbourhood manually below.'
              : 'Unable to determine GPS position right now. Select a city manually instead.',
        });
      },
      { enableHighAccuracy: false, timeout: 7000, maximumAge: 120_000 },
    );
  });
}

export function getNeighbourhoodsForCity(citySlug: string): string[] {
  return POPULAR_CAMEROON_LOCATIONS.find((l) => l.citySlug === citySlug)?.neighbourhoods ?? [];
}

export function getRegionLabel(regionCode: string, lang: 'en' | 'fr'): string {
  const reg = CAMEROON_REGIONS.find((r) => r.code === regionCode);
  if (!reg) return regionCode;
  return lang === 'fr' ? reg.nameFr : reg.nameEn;
}
