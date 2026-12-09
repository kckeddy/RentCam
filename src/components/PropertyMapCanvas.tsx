import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import {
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
    return `${m}M ${currency}`;
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)}k ${currency}`;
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
  selectedProperty?: PropertyListing | null;
  onSelectPropertyPin?: (listing: PropertyListing | null) => void;
  onOpenPropertyDetail?: (listing: PropertyListing) => void;
  onBoundsChange?: (bounds: MapBoundingBox, zoom: number) => void;
  searchCircle?: { lat: number; lng: number; radiusKm: number } | null;
  nearbyPlaces?: NearbyPlaceItem[];
  pickerMode?: boolean;
  pickerCoords?: { lat: number; lng: number } | null;
  onPickCoordinates?: (lat: number, lng: number) => void;
  showPrivacyCircleForSinglePin?: boolean;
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
  selectedProperty,
  onSelectPropertyPin,
  onOpenPropertyDetail,
  onBoundsChange,
  searchCircle,
  nearbyPlaces = [],
  pickerMode = false,
  pickerCoords,
  onPickCoordinates,
  showPrivacyCircleForSinglePin = false,
  tileUrl = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution = import.meta.env.VITE_MAP_ATTRIBUTION || '© OpenStreetMap contributors',
  ariaLabel = 'Interactive RENTCAM Property Map',
}: PropertyMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const clusterLayerRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerMarkerRef = useRef<L.Marker | null>(null);
  const [tileNotice, setTileNotice] = useState(false);

  const onBoundsChangeRef = useRef(onBoundsChange);
  onBoundsChangeRef.current = onBoundsChange;
  const onPickCoordsRef = useRef(onPickCoordinates);
  onPickCoordsRef.current = onPickCoordinates;
  const onSelectPinRef = useRef(onSelectPropertyPin);
  onSelectPinRef.current = onSelectPropertyPin;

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
          iconCreateFunction: (cluster: { getChildCount: () => number }) => {
            const count = cluster.getChildCount();
            return L.divIcon({
              className: 'rentcam-leaflet-cluster',
              iconSize: [38, 38],
              html: `<div style="display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:#0F3D2E;color:#fff;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:12px;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.28);">${count}</div>`,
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

  // Recenter smoothly when explicit center prop changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (center && isValidCoordinatePair(center.lat, center.lng)) {
      map.setView([center.lat, center.lng], zoom, { animate: true });
    }
  }, [center?.lat, center?.lng, zoom]);

  // Render listing pins + clusters
  useEffect(() => {
    const clusterGroup = clusterLayerRef.current;
    if (!clusterGroup) return;

    clusterGroup.clearLayers();

    for (const item of listings) {
      if (!isValidCoordinatePair(item.latitude, item.longitude)) continue;

      const isSelected = selectedProperty?.id === item.id;
      const isApprox = (item.locationVisibility ?? 'approximate') === 'approximate';
      const labelText = escapeHtml(formatCompactPriceLabel(item.priceMinorUnits, item.currency));
      const bg = isSelected ? '#B68D40' : item.featuredStatus ? '#14532D' : '#0F3D2E';
      const textColor = isSelected ? '#141A17' : '#FFFFFF';
      const borderColor = isSelected ? '#141A17' : '#FFFFFF';

      const icon = L.divIcon({
        className: 'rentcam-leaflet-pin',
        iconSize: [88, 28],
        iconAnchor: [44, 14],
        html: `<div style="display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:4px 9px;border-radius:8px;background:${bg};color:${textColor};border:2px solid ${borderColor};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 3px 8px rgba(0,0,0,0.25);">${labelText}${isApprox ? '<span style="opacity:0.85;font-size:9px;">~</span>' : ''}</div>`,
      });

      const marker = L.marker([item.latitude as number, item.longitude as number], { icon });
      marker.on('click', (evt) => {
        L.DomEvent.stopPropagation(evt);
        onSelectPinRef.current?.(item);
      });
      marker.bindTooltip(escapeHtml(`${item.title} · ${item.cityName}`), {
        direction: 'top',
        offset: [0, -10],
      });
      clusterGroup.addLayer(marker);
    }
  }, [listings, selectedProperty?.id]);

  // Render overlays: privacy radius circle, Near Me circle, Nearby Places POI markers
  useEffect(() => {
    const overlayGroup = overlayLayerRef.current;
    if (!overlayGroup) return;

    overlayGroup.clearLayers();

    if (searchCircle && isValidCoordinatePair(searchCircle.lat, searchCircle.lng)) {
      L.circle([searchCircle.lat, searchCircle.lng], {
        radius: searchCircle.radiusKm * 1000,
        color: '#0F3D2E',
        fillColor: '#0F3D2E',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '6 4',
      }).addTo(overlayGroup);

      const centerDot = L.circleMarker([searchCircle.lat, searchCircle.lng], {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#B68D40',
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
        color: '#0F3D2E',
        fillColor: '#0F3D2E',
        fillOpacity: 0.12,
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
        html: `<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:#B68D40;color:#141A17;border:3px solid #0F3D2E;box-shadow:0 4px 12px rgba(0,0,0,0.35);font-weight:800;font-size:14px;">⌖</div>`,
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

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#EAE7DF] ${heightClass}`}
      aria-label={ariaLabel}
    >
      <div ref={containerRef} className="h-full w-full z-0" />

      {/* Top-right quick recenter control */}
      <div className="pointer-events-none absolute right-3 top-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={handleRecenterCameroon}
          title={language === 'fr' ? 'Recentrer la carte' : 'Recenter map'}
          className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2DFD7] bg-white/95 text-[#0F3D2E] shadow-sm hover:bg-[#F7F6F2]"
        >
          <Crosshair className="h-4 w-4" />
        </button>
      </div>

      {/* Tile offline fallback notice */}
      {tileNotice && (
        <div className="pointer-events-none absolute left-3 top-3 z-[400] max-w-xs rounded-lg border border-[#B68D40]/50 bg-[#FAF6EC]/95 px-3 py-1.5 text-[11px] font-medium text-[#6B4F12] shadow-sm">
          {language === 'fr'
            ? 'Fond de carte hors ligne ; les marqueurs restent actifs.'
            : 'Map base tiles temporarily unreachable; property coordinates remain active.'}
        </div>
      )}

      {/* Interactive Picker Hint */}
      {pickerMode && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border border-[#E2DFD7] bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-[#0F3D2E] shadow-sm">
          {language === 'fr'
            ? 'Cliquez sur la carte ou glissez le repere pour positionner le bien.'
            : 'Click anywhere on the map or drag the pin to position the property.'}
        </div>
      )}

      {/* Compact Selected Property Preview Card */}
      {!pickerMode && selectedProperty && onOpenPropertyDetail && (
        <div className="absolute bottom-3 left-3 right-3 z-[400] max-w-sm rounded-xl border border-[#E2DFD7] bg-white p-3 shadow-lg sm:right-auto">
          <div className="flex gap-3">
            <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#EFECE6]">
              <PropertyPhoto
                src={selectedCover}
                alt={selectedProperty.title}
                categorySlug={selectedProperty.categorySlug}
                propertyType={selectedProperty.propertyType}
                language={language}
                compact
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-mono text-sm font-bold tabular-nums text-[#0F3D2E]">
                  {formatMinorUnitsMoney(selectedProperty.priceMinorUnits, selectedProperty.currency, language)}
                  {selectedProperty.rentalPeriod ? (
                    <span className="font-sans text-[11px] font-normal text-[#4F5B54]">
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

              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[#4F5B54]">
                <MapPin className="h-3 w-3 shrink-0 text-[#0F3D2E]" />
                <span className="truncate">
                  {selectedProperty.neighbourhood ? `${selectedProperty.neighbourhood}, ` : ''}
                  {selectedProperty.cityName}
                  {selectedDistLabel ? ` · ${selectedDistLabel}` : ''}
                </span>
              </p>

              <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px] text-[#4F5B54]">
                  {selectedProperty.bedrooms !== null && selectedProperty.bedrooms > 0 && (
                    <span className="inline-flex items-center gap-0.5 font-mono">
                      <BedDouble className="h-3 w-3" /> {selectedProperty.bedrooms}
                    </span>
                  )}
                  {(selectedProperty.locationVisibility ?? 'approximate') === 'approximate' && (
                    <span
                      title="Approximate neighbourhood pin for privacy"
                      className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#0F3D2E]"
                    >
                      <Shield className="h-3 w-3" /> Approx.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenPropertyDetail(selectedProperty)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F3D2E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#195843]"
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
