import React from 'react';
import { RentcamBrand } from './RentcamBrand';

export interface RentcamPageLoaderProps {
  label?: string;
  sublabel?: string;
  /** Optional real progress percentage (0–100). Never pass synthetic/fake progress. */
  progress?: number;
  fullScreen?: boolean;
  subtitle?: string;
  className?: string;
}

/**
 * Clean white branded loader using the official RENTCAM Forest Green (#14532D)
 * and Orange (#F28C28) dual-arc indicator.
 */
export const RentcamPageLoader: React.FC<RentcamPageLoaderProps> = ({
  label = 'Loading RENTCAM',
  sublabel,
  progress,
  fullScreen = false,
  subtitle,
  className = '',
}) => {
  const hasRealProgress = typeof progress === 'number' && Number.isFinite(progress);
  const clampedProgress = hasRealProgress ? Math.max(0, Math.min(100, progress)) : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex flex-col items-center justify-center bg-white px-6 text-center rentcam-fade-in ${
        fullScreen ? 'fixed inset-0 z-50 min-h-screen' : 'min-h-[320px] w-full rounded-2xl border border-[#E2E4DF]'
      } ${className}`}
    >
      <div className="flex flex-col items-center gap-5">
        <RentcamBrand variant="tagline" size="lg" subtitle={subtitle} priority />

        <div className="relative h-9 w-9" aria-hidden="true">
          <div className="absolute inset-0 rounded-full border-2 border-[#ECF5EF]" />
          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#14532D] border-r-[#F28C28] rentcam-spin" />
        </div>

        <div className="space-y-1">
          <p className="text-sm font-semibold text-[#141A17]">{label}</p>
          {sublabel && <p className="text-xs text-[#4B5750]">{sublabel}</p>}
        </div>

        {hasRealProgress && (
          <div
            className="h-1.5 w-48 overflow-hidden rounded-full bg-[#ECF5EF]"
            aria-label={`Progress ${Math.round(clampedProgress)}%`}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#14532D] to-[#F28C28] transition-[width] duration-200 ease-out"
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export interface RentcamSectionLoaderProps {
  label?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Lightweight inline branded loader for panels, drawers, tabs, and modal states.
 */
export const RentcamSectionLoader: React.FC<RentcamSectionLoaderProps> = ({
  label = 'Loading…',
  compact = false,
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    className={`flex flex-col items-center justify-center text-center rentcam-fade-in ${
      compact ? 'gap-2.5 py-6' : 'gap-3.5 py-12'
    } ${className}`}
  >
    <div
      className={`relative rounded-full ${compact ? 'h-7 w-7' : 'h-10 w-10'}`}
      aria-hidden="true"
    >
      <div className="absolute inset-0 rounded-full border-2 border-[#ECF5EF]" />
      <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#14532D] border-r-[#F28C28] rentcam-spin" />
    </div>
    {label && (
      <p className={`font-medium text-[#4B5750] ${compact ? 'text-xs' : 'text-sm'}`}>{label}</p>
    )}
  </div>
);

export const RentcamInlineLoader: React.FC<{
  label?: string;
  className?: string;
}> = ({ label = 'Loading…', className = '' }) => (
  <span
    role="status"
    aria-live="polite"
    className={`inline-flex items-center gap-2 text-xs font-medium text-[#4B5750] ${className}`}
  >
    <RentcamButtonSpinner size="xs" tone="green" />
    <span>{label}</span>
  </span>
);

export interface RentcamButtonSpinnerProps {
  size?: 'xs' | 'sm';
  tone?: 'light' | 'dark' | 'green' | 'orange';
  className?: string;
}

/**
 * Minimal compositor-only spinner for async submit/action buttons.
 */
export const RentcamButtonSpinner: React.FC<RentcamButtonSpinnerProps> = ({
  size = 'sm',
  tone = 'light',
  className = '',
}) => {
  const sizeClass = size === 'xs' ? 'h-3.5 w-3.5 border-[1.75px]' : 'h-4 w-4 border-2';
  const toneClass =
    tone === 'light'
      ? 'border-white/30 border-t-white'
      : tone === 'green'
        ? 'border-[#14532D]/20 border-t-[#14532D]'
        : tone === 'orange'
          ? 'border-[#F28C28]/25 border-t-[#F28C28]'
          : 'border-[#141A17]/20 border-t-[#141A17]';

  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full rentcam-spin ${sizeClass} ${toneClass} ${className}`}
    />
  );
};

/**
 * Reusable upload/submission progress bar with brand green-to-orange fill.
 */
export const RentcamUploadingIndicator: React.FC<{
  label?: string;
  /** Real completion percentage (0–100); omit for indeterminate bar. */
  percent?: number;
  className?: string;
}> = ({ label = 'Uploading…', percent, className = '' }) => {
  const hasReal = typeof percent === 'number' && Number.isFinite(percent);
  const clamped = hasReal ? Math.max(0, Math.min(100, percent)) : 0;

  return (
    <div role="status" aria-live="polite" className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between text-xs font-medium text-[#14532D]">
        <span className="inline-flex items-center gap-2">
          <RentcamButtonSpinner size="xs" tone="green" />
          <span>{label}</span>
        </span>
        {hasReal && <span className="font-mono tabular-nums">{Math.round(clamped)}%</span>}
      </div>
      {hasReal ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECF5EF]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#14532D] to-[#F28C28] transition-[width] duration-200 ease-out"
            style={{ width: `${clamped}%` }}
          />
        </div>
      ) : (
        <div className="rentcam-startup-track w-full" aria-hidden="true" />
      )}
    </div>
  );
};

export const RentcamImageSkeleton: React.FC<{
  aspectClassName?: string;
  className?: string;
}> = ({ aspectClassName = 'aspect-[16/10]', className = '' }) => (
  <div
    aria-hidden="true"
    className={`relative w-full overflow-hidden rounded-xl rentcam-shimmer ${aspectClassName} ${className}`}
  />
);

export const RentcamMapSkeleton: React.FC<{
  heightClass?: string;
  label?: string;
  className?: string;
}> = ({ heightClass = 'h-[420px]', label = 'Loading interactive map…', className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    className={`relative flex w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#E2E4DF] bg-[#ECF5EF]/60 ${heightClass} ${className}`}
  >
    <div aria-hidden="true" className="absolute inset-0 opacity-60 rentcam-shimmer" />
    <div className="relative flex flex-col items-center gap-3 rounded-2xl border border-[#E2E4DF] bg-white/95 px-6 py-4 shadow-sm">
      <RentcamBrand variant="symbol" size="sm" />
      <div className="flex items-center gap-2 text-xs font-semibold text-[#14532D]">
        <RentcamButtonSpinner size="xs" tone="orange" />
        <span>{label}</span>
      </div>
    </div>
  </div>
);

export const RentcamDetailSkeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading property details"
    className={`space-y-5 ${className}`}
  >
    <RentcamImageSkeleton aspectClassName="aspect-[16/9]" className="rounded-2xl" />
    <div className="space-y-3">
      <div className="h-6 w-3/4 rounded-md rentcam-shimmer" />
      <div className="h-4 w-1/2 rounded-md rentcam-shimmer" />
      <div className="flex gap-3 pt-2">
        <div className="h-8 w-24 rounded-lg rentcam-shimmer" />
        <div className="h-8 w-24 rounded-lg rentcam-shimmer" />
        <div className="h-8 w-24 rounded-lg rentcam-shimmer" />
      </div>
      <div className="space-y-2 pt-3">
        <div className="h-3.5 w-full rounded rentcam-shimmer" />
        <div className="h-3.5 w-11/12 rounded rentcam-shimmer" />
        <div className="h-3.5 w-4/5 rounded rentcam-shimmer" />
      </div>
    </div>
  </div>
);

export const RentcamAnalyticsSkeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading analytics"
    className={`space-y-4 ${className}`}
  >
    <RentcamSkeletonStats count={4} />
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="h-56 rounded-2xl border border-[#E2E4DF] bg-white p-4">
        <div className="h-4 w-36 rounded rentcam-shimmer" />
        <div className="mt-4 h-36 rounded-xl rentcam-shimmer" />
      </div>
      <div className="h-56 rounded-2xl border border-[#E2E4DF] bg-white p-4">
        <div className="h-4 w-36 rounded rentcam-shimmer" />
        <div className="mt-4 h-36 rounded-xl rentcam-shimmer" />
      </div>
    </div>
  </div>
);

export const RentcamSkeletonCard: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`overflow-hidden rounded-2xl border border-[#E2E4DF] bg-white ${className}`}
  >
    <div className="aspect-[16/10] w-full rentcam-shimmer" />
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="h-3.5 w-24 rounded-md rentcam-shimmer" />
        <div className="h-3.5 w-14 rounded-md rentcam-shimmer" />
      </div>
      <div className="h-4 w-4/5 rounded-md rentcam-shimmer" />
      <div className="h-3.5 w-2/3 rounded-md rentcam-shimmer" />
      <div className="flex items-center justify-between border-t border-[#EFEFEA] pt-3">
        <div className="h-5 w-28 rounded-md rentcam-shimmer" />
        <div className="h-7 w-20 rounded-lg rentcam-shimmer" />
      </div>
    </div>
  </div>
);

export const RentcamSkeletonGrid: React.FC<{
  count?: number;
  columnsClassName?: string;
  className?: string;
}> = ({
  count = 6,
  columnsClassName = 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading listings"
    className={`grid gap-5 ${columnsClassName} ${className}`}
  >
    {Array.from({ length: count }).map((_, index) => (
      <RentcamSkeletonCard key={index} />
    ))}
  </div>
);

export const RentcamSkeletonStats: React.FC<{
  count?: number;
  columnsClassName?: string;
  className?: string;
}> = ({
  count = 4,
  columnsClassName = 'grid-cols-2 lg:grid-cols-4',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading statistics"
    className={`grid gap-3 ${columnsClassName} ${className}`}
  >
    {Array.from({ length: count }).map((_, index) => (
      <div
        key={index}
        aria-hidden="true"
        className="space-y-2.5 rounded-xl border border-[#E2E4DF] bg-white p-4"
      >
        <div className="h-3 w-20 rounded rentcam-shimmer" />
        <div className="h-7 w-16 rounded-md rentcam-shimmer" />
        <div className="h-2.5 w-24 rounded rentcam-shimmer" />
      </div>
    ))}
  </div>
);

export const RentcamSkeletonTable: React.FC<{
  rows?: number;
  columns?: number;
  className?: string;
}> = ({ rows = 5, columns = 4, className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading table data"
    className={`overflow-hidden rounded-xl border border-[#E2E4DF] bg-white ${className}`}
  >
    <div className="flex items-center gap-4 border-b border-[#E2E4DF] bg-[#F7F7F5] px-4 py-3">
      {Array.from({ length: columns }).map((_, colIdx) => (
        <div
          key={colIdx}
          className={`h-3 rounded rentcam-shimmer ${colIdx === 0 ? 'w-1/3' : 'flex-1'}`}
        />
      ))}
    </div>
    <div className="divide-y divide-[#EFEFEA]">
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div key={rowIdx} className="flex items-center gap-4 px-4 py-3.5">
          {Array.from({ length: columns }).map((_, colIdx) => (
            <div
              key={colIdx}
              className={`h-3.5 rounded rentcam-shimmer ${
                colIdx === 0 ? 'w-1/3' : colIdx === columns - 1 ? 'w-16 shrink-0' : 'flex-1'
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const RentcamSkeletonList: React.FC<{
  rows?: number;
  className?: string;
}> = ({ rows = 4, className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading items"
    className={`space-y-2.5 ${className}`}
  >
    {Array.from({ length: rows }).map((_, index) => (
      <div
        key={index}
        aria-hidden="true"
        className="flex items-center gap-3 rounded-xl border border-[#E2E4DF] bg-white p-3.5"
      >
        <div className="h-10 w-10 shrink-0 rounded-xl rentcam-shimmer" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-2/5 rounded rentcam-shimmer" />
          <div className="h-3 w-4/5 rounded rentcam-shimmer" />
        </div>
        <div className="h-6 w-14 shrink-0 rounded-md rentcam-shimmer" />
      </div>
    ))}
  </div>
);

export const RentcamSkeletonProfile: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading profile"
    className={`space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-5 ${className}`}
  >
    <div className="flex items-center gap-4">
      <div className="h-14 w-14 shrink-0 rounded-2xl rentcam-shimmer" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-40 rounded rentcam-shimmer" />
        <div className="h-3 w-28 rounded rentcam-shimmer" />
      </div>
    </div>
    <div className="grid grid-cols-1 gap-3 border-t border-[#EFEFEA] pt-2 sm:grid-cols-2">
      <div className="h-10 rounded-xl rentcam-shimmer" />
      <div className="h-10 rounded-xl rentcam-shimmer" />
      <div className="h-10 rounded-xl rentcam-shimmer" />
      <div className="h-10 rounded-xl rentcam-shimmer" />
    </div>
  </div>
);

export interface RentcamEmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  showBrandMark?: boolean;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Consistent branded empty state used across public marketplace and admin portal.
 */
export const RentcamEmptyState: React.FC<RentcamEmptyStateProps> = ({
  title,
  description,
  icon,
  showBrandMark = true,
  action,
  className = '',
}) => (
  <div
    className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D3D8D3] bg-white px-6 py-12 text-center rentcam-fade-in ${className}`}
  >
    {icon ? (
      <div className="mb-3.5 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ECF5EF] text-[#14532D]">
        {icon}
      </div>
    ) : showBrandMark ? (
      <div className="mb-3.5 opacity-95">
        <RentcamBrand variant="symbol" size="md" />
      </div>
    ) : null}
    <h3 className="font-display text-base font-bold text-[#141A17]">{title}</h3>
    {description && (
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#4B5750]">{description}</p>
    )}
    {action && (
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">{action}</div>
    )}
  </div>
);
