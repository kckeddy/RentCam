import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import {
  BadgeCheck,
  BedDouble,
  Crosshair,
  ExternalLink,
  MapPin,
  Shield,
  X,
} from 'lucide-react';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import {
  CAMEROON_DEFAULT_CENTER,
  formatApproxDistanceLabel,
  isValidCoordinatePair,
  isVerifiedListingOrAdvertiser,
} from '../../shared/geo/geospatial';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  MapBoundingBox,
  NearbyPlaceCategory,
  NearbyPlaceItem,
  PropertyListing,
} from '../../shared/types/marketplace';
import { PropertyPhoto } from './PropertyMedia';

function formatCompactPriceLabel(amount: number, currency: string): string {
  if (amount >= 1_000_000) {
    const m = (amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 1);
    return `${m}M`;
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)}k`;
  }
  return `${amount} ${currency}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type MarkerCategoryKey = 'house' | 'apartment' | 'land' | 'guesthouse' | 'commercial' | 'short_stay';

function classifyMarkerCategory(item: PropertyListing): MarkerCategoryKey {
  const type = (item.propertyType || '').toLowerCase();
  if (item.categorySlug === 'land-buy' || type.includes('land') || type.includes('plot') || type.includes('terrain')) {
    return 'land';
  }
  if (item.categorySlug === 'commercial-rent' || item.categorySlug === 'commercial-buy' || type.includes('office') || type.includes('shop') || type.includes('warehouse') || type.includes('commercial')) {
    return 'commercial';
  }
  if (item.categorySlug === 'guesthouse-short-stay') {
    if (type.includes('short') || type.includes('studio') || type.includes('furnished_apartment')) {
      return 'short_stay';
    }
    return 'guesthouse';
  }
  if (type.includes('apartment') || type.includes('flat') || type.includes('studio') || type.includes('duplex')) {
    return 'apartment';
  }
  return 'house';
}

const MARKER_CATEGORY_LABEL: Record<MarkerCategoryKey, { en: string; fr: string }> = {
  house: { en: 'House', fr: 'Maison' },
  apartment: { en: 'Apartment', fr: 'Appart.' },
  land: { en: 'Land', fr: 'Terrain' },
  guesthouse: { en: 'Guesthouse', fr: 'Auberge' },
  commercial: { en: 'Commercial', fr: 'Commercial' },
  short_stay: { en: 'Short-stay', fr: 'Court séjour' },
};

const MARKER_CATEGORY_SVG: Record<MarkerCategoryKey, string> = {
  house: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  apartment: '<path d="M4 21V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v16M9 8h2m2 0h2M9 12h2m2 0h2M10 21v-4h4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  land: '<path d="M3 18l5-8 4 5 3-4 6 7H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  guesthouse: '<path d="M3 12l9-7 9 7v8H3v-8zm5 3h8m-8-3h2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  commercial: '<path d="M4 21V9l8-5 8 5v12M9 21v-5h6v5M3 21h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  short_stay: '<path d="M4 13a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5H4v-5zm2-2V8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};

const POI_BADGE_COLORS: Record<NearbyPlaceCategory, { bg: string; label: string }> = {
  schools: { bg: '#1D4ED8', label: 'School' },
  universities: { bg: '#4338CA', label: 'University' },
  hospitals: { bg: '#B91C1C', label: 'Health' },
  markets: { bg: '#B45309', label: 'Market' },
  shopping: { bg: '#9333EA', label: 'Shop' },
  transport: { bg: '#0F766E', label: 'Transit' },
  restaurants: { bg: '#C2410C', label: 'Food' },
  roads: { bg: '#374151', label: 'Road' },
};

export interface PropertyMapCanvasProps {
  listings?: PropertyListing[];
  language?: SupportedLanguage;
  heightClass?: string;
  center?: { lat: number; lng: number } | null;
  zoom?: number;
  fitBoundsTo?: MapBoundingBox | null;
  selectedProperty?: PropertyListing | null;
  hoveredPropertyId?: string | null;
  onSelectPropertyPin?: (listing: PropertyListing | null) => void;
  onHoverPropertyPin?: (propertyId: string | null) => void;
  onOpenPropertyDetail?: (listing: PropertyListing) => void;
  onBoundsChange?: (bounds: MapBoundingBox, zoom: number) => void;
  searchCircle?: { lat: number; lng: number; radiusKm: number } | null;
  nearbyPlaces?: NearbyPlaceItem[];
  pickerMode?: boolean;
  pickerCoords?: { lat: number; lng: number } | null;
  onPickCoordinates?: (lat: number, lng: number) => void;
  showPrivacyCircleForSinglePin?: boolean;
  adminStatusColors?: boolean;
  tileUrl?: string;
  attribution?: string;
  ariaLabel?: string;
}

export function PropertyMapCanvas({
  listings = [],
  language = 'en',
  heightClass = 'h-[440px] lg:h-[580px]',
  center,
  zoom = 12,
  fitBoundsTo,
  selectedProperty,
  hoveredPropertyId = null,
  onSelectPropertyPin,
  onHoverPropertyPin,
  onOpenPropertyDetail,
  onBoundsChange,
  searchCircle,
  nearbyPlaces = [],
  pickerMode = false,
  pickerCoords,
  onPickCoordinates,
  showPrivacyCircleForSinglePin = false,
  adminStatusColors = false,
  tileUrl = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution = import.meta.env.VITE_MAP_ATTRIBUTION || '© OpenStreetMap contributors',
  ariaLabel = 'Interactive RENTCAM Property Map',
}: PropertyMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const clusterLayerRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerMarkerRef = useRef<L.Marker | null>(null);
  const lastFitKeyRef = useRef<string | null>(null);
  const [tileNotice, setTileNotice] = useState(false);

  const onBoundsChangeRef = useRef(onBoundsChange);
  onBoundsChangeRef.current = onBoundsChange;
  const onPickCoordsRef = useRef(onPickCoordinates);
  onPickCoordsRef.current = onPickCoordinates;
  const onSelectPinRef = useRef(onSelectPropertyPin);
  onSelectPinRef.current = onSelectPropertyPin;
  const onHoverPinRef = useRef(onHoverPropertyPin);
  onHoverPinRef.current = onHoverPropertyPin;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialLat = isValidCoordinatePair(center?.lat, center?.lng)
      ? (center!.lat as number)
      : CAMEROON_DEFAULT_CENTER.lat;
    const initialLng = isValidCoordinatePair(center?.lat, center?.lng)
      ? (center!.lng as number)
      : CAMEROON_DEFAULT_CENTER.lng;
    const initialZoom = isValidCoordinatePair(center?.lat, center?.lng)
      ? zoom
      : CAMEROON_DEFAULT_CENTER.zoom;

    const map = L.map(containerRef.current, {
      center: [initialLat, initialLng],
      zoom: initialZoom,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    const tileLayer = L.tileLayer(tileUrl, {
      attribution,
      maxZoom: 19,
    });

    tileLayer.on('tileerror', () => {
      setTileNotice(true);
    });
    tileLayer.on('tileload', () => {
      setTileNotice(false);
    });

    tileLayer.addTo(map);

    const clusterFactory = (
      L as unknown as {
        markerClusterGroup?: (opts: Record<string, unknown>) => L.LayerGroup;
      }
    ).markerClusterGroup;

    const clusterGroup = clusterFactory
      ? clusterFactory({
          maxClusterRadius: 46,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          zoomToBoundsOnClick: true,
          iconCreateFunction: (cluster: { getChildCount: () => number }) => {
            const count = cluster.getChildCount();
            const size = count >= 20 ? 44 : count >= 10 ? 40 : 36;
            return L.divIcon({
              className: 'rentcam-leaflet-cluster',
              iconSize: [size, size],
              html: `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:9999px;background:#14532D;color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-weight:800;font-size:12px;border:3px solid #F28C28;box-shadow:0 4px 12px rgba(20,83,45,0.38);">${count}</div>`,
            });
          },
        })
      : L.layerGroup();

    const overlayGroup = L.layerGroup();
    clusterGroup.addTo(map);
    overlayGroup.addTo(map);

    let boundsTimer: ReturnType<typeof setTimeout> | null = null;
    map.on('moveend', () => {
      if (!onBoundsChangeRef.current) return;
      if (boundsTimer) clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => {
        const b = map.getBounds();
        onBoundsChangeRef.current?.(
          {
            north: Number(b.getNorth().toFixed(5)),
            south: Number(b.getSouth().toFixed(5)),
            east: Number(b.getEast().toFixed(5)),
            west: Number(b.getWest().toFixed(5)),
          },
          map.getZoom(),
        );
      }, 280);
    });

    map.on('click', (evt: L.LeafletMouseEvent) => {
      if (onPickCoordsRef.current) {
        onPickCoordsRef.current(
          Number(evt.latlng.lat.toFixed(6)),
          Number(evt.latlng.lng.toFixed(6)),
        );
      }
    });

    mapRef.current = map;
    clusterLayerRef.current = clusterGroup;
    overlayLayerRef.current = overlayGroup;

    return () => {
      if (boundsTimer) clearTimeout(boundsTimer);
      map.remove();
      mapRef.current = null;
      clusterLayerRef.current = null;
      overlayLayerRef.current = null;
      pickerMarkerRef.current = null;
    };
  }, [attribution, tileUrl]);

  // Smoothly fit bounds when a quarter/city/region search area is selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsTo) return;
    const key = `${fitBoundsTo.north}:${fitBoundsTo.south}:${fitBoundsTo.east}:${fitBoundsTo.west}`;
    if (lastFitKeyRef.current === key) return;
    lastFitKeyRef.current = key;
    try {
      const bounds = L.latLngBounds(
        [fitBoundsTo.south, fitBoundsTo.west],
        [fitBoundsTo.north, fitBoundsTo.east],
      );
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: true });
      }
    } catch {
      // ignore invalid bounds
    }
  }, [fitBoundsTo]);

  // Recenter smoothly when explicit center prop changes (and no newer fitBounds overrides it)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitBoundsTo) return;
    if (center && isValidCoordinatePair(center.lat, center.lng)) {
      map.setView([center.lat, center.lng], zoom, { animate: true });
    }
  }, [center?.lat, center?.lng, zoom, fitBoundsTo]);

  // Render branded Forest Green + Orange + White listing pins with category icons
  useEffect(() => {
    const clusterGroup = clusterLayerRef.current;
    if (!clusterGroup) return;

    clusterGroup.clearLayers();

    for (const item of listings) {
      if (!isValidCoordinatePair(item.latitude, item.longitude)) continue;

      const isSelected = selectedProperty?.id === item.id;
      const isHovered = hoveredPropertyId === item.id;
      const isActive = isSelected || isHovered;
      const isApprox = (item.locationVisibility ?? 'approximate') === 'approximate';
      const catKey = classifyMarkerCategory(item);
      const labelText = escapeHtml(formatCompactPriceLabel(item.priceMinorUnits, item.currency));
      const isVerified = isVerifiedListingOrAdvertiser(item);

      let bg = '#14532D';
      let borderColor = isActive ? '#F28C28' : '#FFFFFF';
      let textColor = '#FFFFFF';
      let iconBadgeBg = '#F28C28';
      let iconColor = '#141A17';

      if (adminStatusColors) {
        if (item.coordinateStatus === 'invalid') {
          bg = '#991B1B';
          iconBadgeBg = '#EF4444';
          iconColor = '#FFFFFF';
        } else if (item.coordinateStatus === 'flagged') {
          bg = '#C2410C';
          iconBadgeBg = '#F28C28';
          iconColor = '#141A17';
        } else if (item.coordinateStatus === 'verified') {
          bg = '#14532D';
          iconBadgeBg = '#10B981';
          iconColor = '#FFFFFF';
        } else {
          bg = '#475569';
          iconBadgeBg = '#94A3B8';
          iconColor = '#FFFFFF';
        }
        if (isActive) borderColor = '#F28C28';
      } else if (isActive) {
        bg = '#F28C28';
        borderColor = '#14532D';
        textColor = '#141A17';
        iconBadgeBg = '#14532D';
        iconColor = '#FFFFFF';
      } else if (item.featuredStatus || isVerified) {
        bg = '#14532D';
        borderColor = '#F28C28';
        iconBadgeBg = '#F28C28';
        iconColor = '#141A17';
      }

      const scaleStyle = isActive ? 'transform:scale(1.1);z-index:999;' : '';
      const categorySvg = MARKER_CATEGORY_SVG[catKey];
      const icon = L.divIcon({
        className: 'rentcam-leaflet-pin',
        iconSize: [96, 30],
        iconAnchor: [48, 15],
        html: `<div class="rentcam-pin-in" style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px 3px 3px;border-radius:9999px;background:${bg};color:${textColor};border:2px solid ${borderColor};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 3px 10px rgba(20,83,45,0.32);transition:transform 140ms ease,background 140ms ease;${scaleStyle}"><span style="display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:9999px;background:${iconBadgeBg};color:${iconColor};flex-shrink:0;"><svg width="11" height="11" viewBox="0 0 24 24">${categorySvg}</svg></span><span>${labelText}${isApprox && !adminStatusColors ? '<span style="opacity:0.85;font-size:9px;margin-left:1px;">~</span>' : ''}</span></div>`,
      });

      const marker = L.marker([item.latitude as number, item.longitude as number], {
        icon,
        zIndexOffset: isActive ? 900 : item.featuredStatus ? 200 : 0,
      });
      marker.on('click', (evt) => {
        L.DomEvent.stopPropagation(evt);
        onSelectPinRef.current?.(item);
      });
      marker.on('mouseover', () => {
        onHoverPinRef.current?.(item.id);
      });
      marker.on('mouseout', () => {
        onHoverPinRef.current?.(null);
      });
      const tooltipLocation = item.neighbourhood ? `${item.neighbourhood}, ${item.cityName}` : item.cityName;
      marker.bindTooltip(
        escapeHtml(`${item.title} · ${tooltipLocation} · ${MARKER_CATEGORY_LABEL[catKey][language]}`),
        {
          direction: 'top',
          offset: [0, -14],
        },
      );
      clusterGroup.addLayer(marker);
    }
  }, [listings, selectedProperty?.id, hoveredPropertyId, adminStatusColors, language]);

  // Render overlays: privacy radius circle, Near Me circle, Nearby Places POI markers
  useEffect(() => {
    const overlayGroup = overlayLayerRef.current;
    if (!overlayGroup) return;

    overlayGroup.clearLayers();

    if (searchCircle && isValidCoordinatePair(searchCircle.lat, searchCircle.lng)) {
      L.circle([searchCircle.lat, searchCircle.lng], {
        radius: searchCircle.radiusKm * 1000,
        color: '#14532D',
        fillColor: '#14532D',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '6 4',
      }).addTo(overlayGroup);

      const centerDot = L.circleMarker([searchCircle.lat, searchCircle.lng], {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#F28C28',
        fillOpacity: 1,
      });
      centerDot.bindTooltip('Search center');
      centerDot.addTo(overlayGroup);
    }

    if (
      showPrivacyCircleForSinglePin &&
      selectedProperty &&
      isValidCoordinatePair(selectedProperty.latitude, selectedProperty.longitude) &&
      (selectedProperty.locationVisibility ?? 'approximate') === 'approximate'
    ) {
      L.circle([selectedProperty.latitude as number, selectedProperty.longitude as number], {
        radius: 550,
        color: '#F28C28',
        fillColor: '#14532D',
        fillOpacity: 0.1,
        weight: 2,
        dashArray: '5 5',
      }).addTo(overlayGroup);
    }

    for (const poi of nearbyPlaces) {
      if (!isValidCoordinatePair(poi.latitude, poi.longitude)) continue;
      const style = POI_BADGE_COLORS[poi.category];
      const icon = L.divIcon({
        className: 'rentcam-poi-pin',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div style="width:22px;height:22px;border-radius:9999px;background:${style.bg};color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.3);">${escapeHtml(style.label.slice(0, 1))}</div>`,
      });
      const marker = L.marker([poi.latitude, poi.longitude], { icon });
      marker.bindTooltip(`${poi.name} (${style.label} · ~${poi.distanceKm.toFixed(1)} km)`);
      marker.addTo(overlayGroup);
    }
  }, [searchCircle, nearbyPlaces, showPrivacyCircleForSinglePin, selectedProperty]);

  // Render interactive draggable coordinate picker marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (pickerMarkerRef.current) {
      pickerMarkerRef.current.remove();
      pickerMarkerRef.current = null;
    }

    if (pickerMode && pickerCoords && isValidCoordinatePair(pickerCoords.lat, pickerCoords.lng)) {
      const icon = L.divIcon({
        className: 'rentcam-leaflet-pin',
        iconSize: [34, 34],
        iconAnchor: [17, 30],
        html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:#F28C28;color:#FFFFFF;border:3px solid #14532D;box-shadow:0 4px 12px rgba(20,83,45,0.35);font-weight:800;font-size:15px;">⌖</div>`,
      });

      const marker = L.marker([pickerCoords.lat, pickerCoords.lng], {
        icon,
        draggable: true,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPickCoordsRef.current?.(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
      pickerMarkerRef.current = marker;
    }
  }, [pickerMode, pickerCoords?.lat, pickerCoords?.lng]);

  const handleRecenterCameroon = () => {
    const map = mapRef.current;
    if (!map) return;
    if (center && isValidCoordinatePair(center.lat, center.lng)) {
      map.setView([center.lat, center.lng], zoom, { animate: true });
    } else {
      map.setView([CAMEROON_DEFAULT_CENTER.lat, CAMEROON_DEFAULT_CENTER.lng], CAMEROON_DEFAULT_CENTER.zoom, {
        animate: true,
      });
    }
  };

  const selectedCover =
    selectedProperty?.images.find((i) => i.isCover)?.publicUrl ??
    selectedProperty?.images[0]?.publicUrl ??
    null;
  const selectedDistLabel = formatApproxDistanceLabel(selectedProperty?.distanceKm, language);
  const selectedCatKey = selectedProperty ? classifyMarkerCategory(selectedProperty) : null;
  const selectedVerified = selectedProperty ? isVerifiedListingOrAdvertiser(selectedProperty) : false;

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[#E2E4DF] bg-[#EAE7DF] ${heightClass}`}
      aria-label={ariaLabel}
    >
      <div ref={containerRef} className="h-full w-full z-0" />

      {/* Top-right quick recenter control */}
      <div className="pointer-events-none absolute right-3 top-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={handleRecenterCameroon}
          title={language === 'fr' ? 'Recentrer la carte' : 'Recenter map'}
          className="rentcam-press pointer-events-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E4DF] bg-white/95 text-[#14532D] shadow-sm hover:border-[#F28C28] hover:bg-[#FFF5EE]"
        >
          <Crosshair className="h-4 w-4" />
        </button>
      </div>

      {/* Admin map legend */}
      {adminStatusColors && (
        <div className="pointer-events-none absolute left-3 top-3 z-[400] flex flex-wrap items-center gap-2 rounded-lg border border-[#E2E4DF] bg-white/95 px-2.5 py-1.5 text-[10px] font-semibold text-[#141A17] shadow-sm">
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#14532D] ring-2 ring-[#10B981]" /> Verified</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#475569]" /> Unverified</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#C2410C]" /> Flagged</span>
          <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#991B1B]" /> Invalid</span>
        </div>
      )}

      {/* Tile offline fallback notice */}
      {tileNotice && (
        <div className="pointer-events-none absolute left-3 top-12 z-[400] max-w-xs rounded-lg border border-[#F28C28]/40 bg-[#FFF5EE]/95 px-3 py-1.5 text-[11px] font-medium text-[#9A3412] shadow-sm">
          {language === 'fr'
            ? 'Fond de carte hors ligne ; les marqueurs restent actifs.'
            : 'Map base tiles temporarily unreachable; property coordinates remain active.'}
        </div>
      )}

      {/* Interactive Picker Hint */}
      {pickerMode && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border border-[#E2E4DF] bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-[#14532D] shadow-sm">
          {language === 'fr'
            ? 'Cliquez sur la carte ou glissez le repère orange pour positionner le bien.'
            : 'Click anywhere on the map or drag the orange pin to position the property.'}
        </div>
      )}

      {/* Upgraded Selected Property Preview Card */}
      {!pickerMode && selectedProperty && onOpenPropertyDetail && (
        <div className="rentcam-fade-up absolute bottom-3 left-3 right-3 z-[400] max-w-sm rounded-xl border border-[#E2E4DF] bg-white p-3 shadow-xl sm:right-auto">
          <div className="flex gap-3">
            <div className="relative h-22 w-24 shrink-0 overflow-hidden rounded-lg bg-[#EFEFEA]">
              <PropertyPhoto
                src={selectedCover}
                alt={selectedProperty.title}
                categorySlug={selectedProperty.categorySlug}
                propertyType={selectedProperty.propertyType}
                language={language}
                compact
              />
              {selectedCatKey && (
                <span className="absolute left-1.5 top-1.5 rounded bg-[#14532D]/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                  {MARKER_CATEGORY_LABEL[selectedCatKey][language]}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-sm font-bold tabular-nums text-[#14532D]">
                  {formatMinorUnitsMoney(selectedProperty.priceMinorUnits, selectedProperty.currency, language)}
                  {selectedProperty.rentalPeriod ? (
                    <span className="font-sans text-[11px] font-normal text-[#4B5750]">
                      {' '}
                      / {selectedProperty.rentalPeriod}
                    </span>
                  ) : null}
                </p>
                {onSelectPropertyPin && (
                  <button
                    type="button"
                    onClick={() => onSelectPropertyPin(null)}
                    aria-label="Close preview"
                    className="rounded p-0.5 text-[#78837C] hover:text-[#141A17]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <h4 className="mt-0.5 line-clamp-1 font-display text-xs font-bold text-[#141A17]">
                {selectedProperty.title}
              </h4>

              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[#4B5750]">
                <MapPin className="h-3 w-3 shrink-0 text-[#F28C28]" />
                <span className="truncate">
                  {selectedProperty.neighbourhood ? `${selectedProperty.neighbourhood}, ` : ''}
                  {selectedProperty.cityName}
                  {selectedDistLabel ? ` · ${selectedDistLabel}` : ''}
                </span>
              </p>

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#4B5750]">
                  {selectedProperty.bedrooms !== null && selectedProperty.bedrooms > 0 && (
                    <span className="inline-flex items-center gap-0.5 font-mono font-semibold">
                      <BedDouble className="h-3 w-3 text-[#14532D]" /> {selectedProperty.bedrooms}
                    </span>
                  )}
                  {selectedVerified && (
                    <span
                      title={language === 'fr' ? 'Annonce ou annonceur vérifié' : 'Verified listing or advertiser'}
                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#14532D]"
                    >
                      <BadgeCheck className="h-3 w-3 text-[#F28C28]" />
                      {language === 'fr' ? 'Vérifié' : 'Verified'}
                    </span>
                  )}
                  {(selectedProperty.locationVisibility ?? 'approximate') === 'approximate' && (
                    <span
                      title="Approximate neighbourhood pin for privacy"
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#4B5750]"
                    >
                      <Shield className="h-3 w-3 text-[#14532D]" /> Approx.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenPropertyDetail(selectedProperty)}
                  className="rentcam-press inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F4224]"
                >
                  <span>{language === 'fr' ? 'Voir le bien' : 'View Property'}</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
