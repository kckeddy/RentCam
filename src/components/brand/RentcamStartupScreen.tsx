import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import {
  RENTCAM_TAGLINE,
  RENTCAM_TAGLINE_FR,
  RentcamBrand,
  RovanSignature,
} from './RentcamBrand';

export const DEFAULT_MIN_STARTUP_DISPLAY_MS = 4000;
export const STARTUP_EXIT_DURATION_MS = 600;

export function shouldExitStartupScreen(params: {
  isReady: boolean;
  minDurationElapsed: boolean;
  error?: string | null;
}): boolean {
  return Boolean(params.isReady && params.minDurationElapsed && !params.error);
}

export interface RentcamStartupScreenProps {
  /** True once essential app initialization (config + auth session restoration) has completed. */
  isReady: boolean;
  /** Optional non-empty error message if critical initialization failed. */
  error?: string | null;
  /** Retry handler displayed when critical initialization fails. */
  onRetry?: () => void;
  /** Minimum display duration in ms so branding remains readable (default 4000ms). */
  minDisplayMs?: number;
  /** Optional language for localized status copy and tagline. */
  language?: 'en' | 'fr';
  /** Optional secondary subtitle (e.g. "Administration Portal" for admin app). */
  subtitle?: string;
  /** Optional quiet initialization label (never fake progress percentages). */
  statusLabel?: string;
  /** Called once the smooth fade-out exit transition completes and overlay unmounts. */
  onExited?: () => void;
}

/**
 * Full-screen branded startup experience shown ONLY during initial application boot.
 * Exits ONLY when BOTH conditions are met:
 *   1. Minimum display duration (default 4s) has elapsed so branding & POWERED BY ROVAN are readable.
 *   2. Essential application initialization has completed without error.
 * If initialization takes longer than 4s, remains visible until it finishes.
 * If initialization fails, shows a clear error and Retry action.
 */
export const RentcamStartupScreen: React.FC<RentcamStartupScreenProps> = ({
  isReady,
  error = null,
  onRetry,
  minDisplayMs = DEFAULT_MIN_STARTUP_DISPLAY_MS,
  language = 'en',
  subtitle,
  statusLabel,
  onExited,
}) => {
  const [minDurationElapsed, setMinDurationElapsed] = useState(minDisplayMs <= 0);
  const [exiting, setExiting] = useState(false);
  const [unmounted, setUnmounted] = useState(false);
  const onExitedRef = useRef(onExited);
  const hasExitedRef = useRef(false);

  useEffect(() => {
    onExitedRef.current = onExited;
  }, [onExited]);

  // One-shot minimum display timer starting when the startup screen first mounts
  useEffect(() => {
    if (minDisplayMs <= 0) {
      setMinDurationElapsed(true);
      return;
    }
    const minTimer = window.setTimeout(() => {
      setMinDurationElapsed(true);
    }, minDisplayMs);
    return () => window.clearTimeout(minTimer);
  }, [minDisplayMs]);

  const canExit = shouldExitStartupScreen({ isReady, minDurationElapsed, error });

  // Trigger smooth 600ms fade-out ONLY once BOTH min duration and initialization are satisfied
  useEffect(() => {
    if (!canExit || hasExitedRef.current) {
      if (error) setExiting(false);
      return;
    }

    setExiting(true);
    const exitTimer = window.setTimeout(() => {
      hasExitedRef.current = true;
      setUnmounted(true);
      onExitedRef.current?.();
    }, STARTUP_EXIT_DURATION_MS + 30);

    return () => window.clearTimeout(exitTimer);
  }, [canExit, error]);

  if (unmounted) return null;

  const isFr = language === 'fr';
  const tagline = isFr ? RENTCAM_TAGLINE_FR : RENTCAM_TAGLINE;
  const resolvedStatus =
    statusLabel ??
    (isFr ? 'Préparation de votre espace…' : 'Preparing your experience…');

  return (
    <div
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      aria-busy={!canExit && !error}
      data-testid="rentcam-startup-screen"
      className={`fixed inset-0 z-[100] flex min-h-[100dvh] flex-col items-center justify-between overflow-hidden bg-white px-6 py-8 text-center sm:py-12 rentcam-startup-overlay ${
        exiting ? 'rentcam-startup-overlay-exit' : ''
      }`}
    >
      {/* Subtle architectural forest-green & orange corner hairline accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#14532D] via-[#14532D] to-[#F28C28]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full border border-[#14532D]/[0.06]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-24 h-72 w-72 rounded-full border border-[#F28C28]/[0.10]"
      />

      {/* Top spacer for vertical balance */}
      <div className="relative flex h-6 w-full max-w-md items-center justify-center">
        {subtitle && (
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#4B5750]">
            {subtitle}
          </span>
        )}
      </div>

      {/* Centerpiece: Official RENTCAM Connected Home logo, tagline & loading indicator */}
      <div className="relative flex w-full max-w-md flex-col items-center">
        <RentcamBrand
          variant="stacked"
          size="xl"
          tone="light"
          tagline={tagline}
          animateStartup
        />

        {error ? (
          <div className="mt-8 w-full max-w-sm rounded-2xl border border-[#F28C28]/40 bg-[#FFF5EB] p-5 text-left rentcam-fade-up">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC7818]" />
              <div className="min-w-0 space-y-1.5">
                <p className="font-display text-sm font-bold text-[#141A17]">
                  {isFr ? 'Impossible de démarrer RENTCAM' : 'Unable to initialize RENTCAM'}
                </p>
                <p className="text-xs leading-relaxed text-[#4B5750]">{error}</p>
              </div>
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] rentcam-press"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{isFr ? 'Réessayer' : 'Retry Initialization'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="mt-9 flex w-full max-w-[230px] flex-col items-center gap-3.5 rentcam-startup-seq-loader">
            <div className="flex items-center gap-2.5" aria-hidden="true">
              <div className="relative h-6 w-6">
                <div className="absolute inset-0 rounded-full border-2 border-[#ECF5EF]" />
                <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#14532D] border-r-[#F28C28] rentcam-spin" />
              </div>
              <span className="text-xs font-medium text-[#4B5750]">{resolvedStatus}</span>
            </div>
            <div className="rentcam-startup-track w-full" aria-hidden="true" />
          </div>
        )}
      </div>

      {/* Bottom signature: POWERED BY ROVAN remains visible throughout */}
      <footer className="relative flex flex-col items-center pt-6">
        <RovanSignature showSubtagline tone="light" size="xs" animateStartup />
      </footer>
    </div>
  );
};
