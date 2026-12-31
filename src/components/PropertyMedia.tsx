import React, { useEffect, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Home,
  Hotel,
  ImageOff,
  KeyRound,
  Landmark,
  Maximize2,
  Trees,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { SupportedLanguage } from '../../shared/types/domain';
import type { MarketplaceCategorySlug, PropertyImage } from '../../shared/types/marketplace';
import { CATEGORY_SLUG_FALLBACK_LABEL } from '../constants/visualAssets';
import { RentcamSymbolMark } from './brand/RentcamBrand';

const SLUG_ICONS: Record<MarketplaceCategorySlug, typeof Home> = {
  'residential-rent': Home,
  'guesthouse-short-stay': Hotel,
  'residential-buy': Landmark,
  'land-buy': Trees,
  'commercial-rent': Building2,
  'commercial-buy': KeyRound,
};

export function PropertyFallbackPlate({
  categorySlug,
  propertyType,
  language,
  compact = false,
}: {
  categorySlug: MarketplaceCategorySlug;
  propertyType: string;
  language: SupportedLanguage;
  compact?: boolean;
}) {
  const Icon = SLUG_ICONS[categorySlug] ?? Home;
  const label = CATEGORY_SLUG_FALLBACK_LABEL[categorySlug]?.[language] ?? categorySlug;

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#14532D] via-[#114626] to-[#0C331C] p-4 text-center text-white">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/10">
        {compact ? (
          <Icon className="h-5 w-5 text-[#F28C28]" />
        ) : (
          <RentcamSymbolMark size={30} tone="dark" />
        )}
      </div>
      {!compact && (
        <>
          <span className="mt-2.5 font-mono text-[10px] tracking-[0.18em] text-[#F28C28]">
            RENTCAM · {label.toUpperCase()}
          </span>
          <span className="mt-1 text-sm font-semibold capitalize text-white">
            {propertyType.replace(/_/g, ' ')}
          </span>
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-white/80">
            <ImageOff className="h-3 w-3" />
            {language === 'fr' ? 'Aucune photo soumise par l’annonceur' : 'No owner photos uploaded yet'}
          </span>
        </>
      )}
    </div>
  );
}

export function PropertyPhoto({
  src,
  alt,
  categorySlug,
  propertyType,
  language,
  className = '',
  compact = false,
  eager = false,
}: {
  src: string | null | undefined;
  alt: string;
  categorySlug: MarketplaceCategorySlug;
  propertyType: string;
  language: SupportedLanguage;
  className?: string;
  compact?: boolean;
  eager?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <PropertyFallbackPlate
        categorySlug={categorySlug}
        propertyType={propertyType}
        language={language}
        compact={compact}
      />
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#EFEFEA]">
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 rentcam-shimmer"
        />
      )}
      <img
        src={src}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    </div>
  );
}

export function PropertyDetailGallery({
  images,
  title,
  categorySlug,
  propertyType,
  language,
}: {
  images: PropertyImage[];
  title: string;
  categorySlug: MarketplaceCategorySlug;
  propertyType: string;
  language: SupportedLanguage;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const safeIdx = images.length > 0 ? Math.min(activeIdx, images.length - 1) : 0;
  const activeImage = images[safeIdx];

  useEffect(() => {
    setActiveIdx(0);
  }, [title, images.length]);

  useEffect(() => {
    if (!lightboxOpen || images.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      if (e.key === 'ArrowRight') setActiveIdx((prev) => (prev + 1) % images.length);
      if (e.key === 'ArrowLeft') setActiveIdx((prev) => (prev - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, images.length]);

  if (images.length === 0) {
    return (
      <div className="mt-4 h-64 overflow-hidden rounded-2xl border border-[#E2E4DF]">
        <PropertyFallbackPlate
          categorySlug={categorySlug}
          propertyType={propertyType}
          language={language}
        />
      </div>
    );
  }

  return (
    <>
      <div className="mt-4 space-y-3">
        {/* Hero Image Container */}
        <div className="group relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[#E2E4DF] bg-[#EFEFEA]">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={language === 'fr' ? 'Agrandir la galerie photo' : 'Open full screen gallery'}
            className="block h-full w-full text-left focus-visible:outline-2 focus-visible:outline-[#14532D]"
          >
            <PropertyPhoto
              src={activeImage?.publicUrl ?? activeImage?.storagePath}
              alt={`${title} (${safeIdx + 1}/${images.length})`}
              categorySlug={categorySlug}
              propertyType={propertyType}
              language={language}
              eager
              className="transition-transform duration-500 group-hover:scale-[1.02]"
            />
          </button>

          {/* Subtle gradient scrim for bottom controls */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />

          {/* Counter Pill & Expand Button */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
            <span className="rounded-lg bg-black/75 px-3 py-1.5 font-mono text-xs font-semibold text-white backdrop-blur-sm">
              {safeIdx + 1} / {images.length}
            </span>

            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-black/75 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/90"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>{language === 'fr' ? 'Plein ecran' : 'Full screen'}</span>
            </button>
          </div>

          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setActiveIdx((prev) => (prev - 1 + images.length) % images.length)}
                aria-label="Previous image"
                className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#141A17] shadow-sm transition-transform hover:scale-105"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setActiveIdx((prev) => (prev + 1) % images.length)}
                aria-label="Next image"
                className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#141A17] shadow-sm transition-transform hover:scale-105"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>

        {/* Thumbnail Strip */}
        {images.length > 1 && (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {images.map((img, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`Photo ${idx + 1}`}
                  className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition-all ${
                    active
                      ? 'border-[#14532D] ring-2 ring-[#14532D]/20'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <PropertyPhoto
                    src={img.publicUrl ?? img.storagePath}
                    alt={`${title} thumbnail ${idx + 1}`}
                    categorySlug={categorySlug}
                    propertyType={propertyType}
                    language={language}
                    compact
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Screen Lightbox Modal */}
      <AnimatePresence>
        {lightboxOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-[70] flex flex-col justify-between bg-[#0B110E]/95 p-4 text-white sm:p-6"
          >
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate font-display text-base font-semibold text-white">{title}</p>
                <p className="font-mono text-xs text-[#E5D3A8]">
                  {safeIdx + 1} / {images.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close full screen viewer"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Center Image Stage */}
            <div className="relative my-4 flex flex-1 items-center justify-center overflow-hidden">
              <img
                src={activeImage?.publicUrl ?? activeImage?.storagePath}
                alt={`${title} (${safeIdx + 1}/${images.length})`}
                referrerPolicy="no-referrer"
                className="max-h-[74vh] max-w-full rounded-xl object-contain"
              />

              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveIdx((prev) => (prev - 1 + images.length) % images.length)}
                    aria-label="Previous photo"
                    className="absolute left-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-black/85 sm:left-4"
                  >
                    <ChevronLeft className="h-6 w-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveIdx((prev) => (prev + 1) % images.length)}
                    aria-label="Next photo"
                    className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-black/85 sm:right-4"
                  >
                    <ChevronRight className="h-6 w-6" />
                  </button>
                </>
              )}
            </div>

            {/* Bottom Thumbnail Strip */}
            {images.length > 1 && (
              <div className="flex justify-center gap-2 overflow-x-auto pb-1">
                {images.map((img, idx) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    aria-label={`Select photo ${idx + 1}`}
                    className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-opacity ${
                      idx === safeIdx ? 'border-[#E5D3A8] opacity-100' : 'border-transparent opacity-50 hover:opacity-90'
                    }`}
                  >
                    <img
                      src={img.publicUrl ?? img.storagePath}
                      alt={`${title} ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
