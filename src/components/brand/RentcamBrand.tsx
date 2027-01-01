import React from 'react';

export const BRAND_ASSET_PATHS = {
  full: '/brand/rentcam-logo-full.svg',
  compact: '/brand/rentcam-logo-compact.svg',
  tagline: '/brand/rentcam-logo-tagline.svg',
  symbol: '/brand/rentcam-symbol.svg',
  favicon: '/brand/rentcam-favicon.svg',
  appIcon: '/brand/rentcam-app-icon.svg',
  manifest: '/manifest.webmanifest',
} as const;

export const RENTCAM_BRAND_COLORS = {
  forestGreen: '#14532D',
  forestGreenHover: '#0F4224',
  forestGreenSoft: '#ECF5EF',
  orange: '#F28C28',
  orangeHover: '#DC7818',
  orangeSoft: '#FFF5EB',
  white: '#FFFFFF',
} as const;

export const RENTCAM_TAGLINE = 'Find Your Place. Feel at Home.' as const;
export const RENTCAM_TAGLINE_FR = 'Trouvez votre lieu. Sentez-vous chez vous.' as const;
export const ROVAN_BRAND_SIGNATURE = 'POWERED BY ROVAN' as const;
export const ROVAN_SUBTAGLINE = 'Technology. Innovation. Connected Living.' as const;

export type RentcamBrandVariant = 'full' | 'compact' | 'symbol' | 'tagline' | 'stacked';
export type RentcamBrandSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type RentcamBrandTone = 'light' | 'dark';

export interface RentcamBrandProps {
  variant?: RentcamBrandVariant;
  size?: RentcamBrandSize;
  tone?: RentcamBrandTone;
  subtitle?: string;
  tagline?: string;
  className?: string;
  symbolClassName?: string;
  priority?: boolean;
  /** Enables staggered entrance animation classes for the startup screen. */
  animateStartup?: boolean;
}

const SYMBOL_PX: Record<RentcamBrandSize, number> = {
  xs: 26,
  sm: 32,
  md: 38,
  lg: 48,
  xl: 68,
};

const COMPACT_SYMBOL_PX: Record<RentcamBrandSize, number> = {
  xs: 22,
  sm: 26,
  md: 30,
  lg: 38,
  xl: 48,
};

const WORDMARK_CLASS: Record<RentcamBrandSize, string> = {
  xs: 'text-[15px] tracking-[-0.025em]',
  sm: 'text-[17px] tracking-[-0.028em]',
  md: 'text-[21px] tracking-[-0.03em]',
  lg: 'text-[28px] tracking-[-0.032em]',
  xl: 'text-[38px] sm:text-[42px] tracking-[-0.035em]',
};

const SUBTITLE_CLASS: Record<RentcamBrandSize, string> = {
  xs: 'text-[10px]',
  sm: 'text-[10.5px]',
  md: 'text-[11px]',
  lg: 'text-xs',
  xl: 'text-sm',
};

const TAGLINE_CLASS: Record<RentcamBrandSize, string> = {
  xs: 'text-[10px]',
  sm: 'text-[11px]',
  md: 'text-[11.5px]',
  lg: 'text-[13px]',
  xl: 'text-[15px]',
};

/**
 * Official standalone geometric symbol: "RENTCAM — The Connected Home".
 * Modern architectural Forest Green (#14532D) house silhouette with integrated location pin,
 * four signature Orange (#F28C28) window panes, and a subtle Orange curved connectivity arc.
 * Zero raster distortion, transparent background, instant paint on slow mobile connections.
 */
export const RentcamSymbolMark: React.FC<{
  size?: number;
  tone?: RentcamBrandTone;
  className?: string;
  decorative?: boolean;
}> = ({ size = 38, tone = 'light', className = '', decorative = true }) => {
  const isDark = tone === 'dark';
  const primary = isDark ? '#FFFFFF' : RENTCAM_BRAND_COLORS.forestGreen;
  const accent = RENTCAM_BRAND_COLORS.orange;
  const innerPinTint = isDark ? RENTCAM_BRAND_COLORS.forestGreen : '#FFFFFF';
  const pinDot = isDark ? RENTCAM_BRAND_COLORS.forestGreen : '#FFFFFF';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      fill="none"
      className={`shrink-0 select-none ${className}`}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'RENTCAM symbol'}
    >
      {/* Subtle orange curved accent suggesting movement & connectivity */}
      <path
        d="M19 66C19 90.5 39.5 107 64 107C84.5 107 101 94.5 105.5 76"
        stroke={accent}
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M101 38C96.5 29 89.5 22 80.5 17.5"
        stroke={accent}
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* Recognisable pitched roof silhouette */}
      <path
        d="M22 50L60 18L98 50"
        stroke={primary}
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Clean architectural chimney */}
      <path
        d="M79 25V17.5C79 16.4 79.9 15.5 81 15.5H85.5C86.6 15.5 87.5 16.4 87.5 17.5V32"
        fill={primary}
      />
      {/* House structure seamlessly converging into an integrated location pin */}
      <path
        d="M32 49V64.5C32 80.5 46.5 91.5 60 101.5C73.5 91.5 88 80.5 88 64.5V49L60 25.5L32 49Z"
        fill={primary}
      />
      {/* Subtle internal location-pin contour */}
      <path
        d="M60 91.5C51 84.5 42 76.2 42 65.5C42 56.4 50 49 60 49C70 49 78 56.4 78 65.5C78 76.2 69 84.5 60 91.5Z"
        fill={innerPinTint}
        fillOpacity={isDark ? '0.16' : '0.14'}
      />
      {/* Four small orange window sections (2x2 architectural grid) */}
      <rect x="47.5" y="49" width="10.5" height="10.5" rx="2.2" fill={accent} />
      <rect x="62" y="49" width="10.5" height="10.5" rx="2.2" fill={accent} />
      <rect x="47.5" y="63.5" width="10.5" height="10.5" rx="2.2" fill={accent} />
      <rect x="62" y="63.5" width="10.5" height="10.5" rx="2.2" fill={accent} />
      {/* Integrated location pin focal dot */}
      <circle cx="60" cy="83.5" r="3.4" fill={pinDot} />
    </svg>
  );
};

/**
 * Unified official RENTCAM brand identity component supporting all 5 variations:
 * - 'full'    : Full horizontal logo (symbol + RENTCAM)
 * - 'compact' : Compact horizontal lockup for dense bars
 * - 'symbol'  : Standalone Connected Home house/pin symbol
 * - 'tagline' : Full horizontal logo with "Find Your Place. Feel at Home."
 * - 'stacked' : Vertical centered emblem + wordmark + tagline (startup/auth/splash)
 * Always transparent background with exact #14532D / #F28C28 / #FFFFFF proportions.
 */
function resolveBrandDisplayClass(className: string): string {
  const hasBaseDisplay = /(?:^|\s)(?:hidden|block|inline-block|inline|flex|inline-flex|grid|inline-grid)(?:\s|$)/.test(
    className,
  );
  return hasBaseDisplay ? '' : 'inline-flex';
}

export const RentcamBrand: React.FC<RentcamBrandProps> = ({
  variant = 'full',
  size = 'md',
  tone = 'light',
  subtitle,
  tagline = RENTCAM_TAGLINE,
  className = '',
  symbolClassName = '',
  animateStartup = false,
}) => {
  const isDark = tone === 'dark';
  const displayClass = resolveBrandDisplayClass(className);

  if (variant === 'symbol') {
    return (
      <span
        aria-label="RENTCAM"
        className={`${displayClass} shrink-0 items-center justify-center select-none ${
          animateStartup ? 'rentcam-startup-seq-symbol' : ''
        } ${className}`}
      >
        <RentcamSymbolMark size={SYMBOL_PX[size]} tone={tone} className={symbolClassName} />
      </span>
    );
  }

  if (variant === 'stacked') {
    return (
      <span
        className={`${displayClass} flex-col items-center text-center select-none ${className}`}
        aria-label={`RENTCAM — ${tagline}`}
      >
        <span className={animateStartup ? 'rentcam-startup-seq-symbol' : ''}>
          <RentcamSymbolMark
            size={size === 'xl' ? 92 : size === 'lg' ? 74 : size === 'md' ? 58 : 44}
            tone={tone}
            className={symbolClassName}
          />
        </span>

        <span
          className={`mt-3.5 inline-flex items-baseline font-display font-extrabold leading-none ${
            WORDMARK_CLASS[size]
          } ${animateStartup ? 'rentcam-startup-seq-wordmark' : ''}`}
        >
          <span className={isDark ? 'text-white' : 'text-[#14532D]'}>RENT</span>
          <span className="text-[#F28C28]">CAM</span>
        </span>

        <span
          className={`mt-2.5 inline-flex items-center gap-2 font-medium leading-snug ${
            TAGLINE_CLASS[size]
          } ${isDark ? 'text-white/90' : 'text-[#14532D]'} ${
            animateStartup ? 'rentcam-startup-seq-tagline' : ''
          }`}
        >
          <span aria-hidden="true" className="h-[2px] w-4 rounded-full bg-[#F28C28]" />
          <span>{tagline}</span>
          <span aria-hidden="true" className="h-[2px] w-4 rounded-full bg-[#F28C28]" />
        </span>

        {subtitle && (
          <span
            className={`mt-1.5 font-medium tracking-[0.03em] ${SUBTITLE_CLASS[size]} ${
              isDark ? 'text-white/75' : 'text-[#4B5750]'
            }`}
          >
            {subtitle}
          </span>
        )}
      </span>
    );
  }

  const symbolPx = variant === 'compact' ? COMPACT_SYMBOL_PX[size] : SYMBOL_PX[size];
  const gapClass = variant === 'compact' ? 'gap-1.5' : 'gap-2.5';
  const showTagline = variant === 'tagline';

  return (
    <span className={`${displayClass} shrink-0 items-center ${gapClass} select-none ${className}`}>
      <RentcamSymbolMark size={symbolPx} tone={tone} className={symbolClassName} />
      <span className="flex flex-col leading-none">
        <span className="inline-flex items-center gap-2.5">
          <span
            className={`inline-flex items-baseline font-display font-extrabold leading-none ${
              variant === 'compact' && size === 'md'
                ? 'text-[18px] tracking-[-0.028em]'
                : WORDMARK_CLASS[size]
            }`}
          >
            <span className={isDark ? 'text-white' : 'text-[#14532D]'}>RENT</span>
            <span className="text-[#F28C28]">CAM</span>
          </span>
          {subtitle && !showTagline && (
            <span
              className={`hidden sm:inline-flex items-center border-l pl-2.5 font-medium leading-none ${
                isDark ? 'border-white/25 text-white/80' : 'border-[#E2E4DF] text-[#4B5750]'
              } ${SUBTITLE_CLASS[size]}`}
            >
              {subtitle}
            </span>
          )}
        </span>

        {(showTagline || subtitle) && (
          <span
            className={`mt-1 inline-flex items-center gap-1.5 font-medium leading-none ${
              showTagline ? TAGLINE_CLASS[size === 'xl' ? 'md' : 'xs'] : SUBTITLE_CLASS[size]
            } ${
              isDark
                ? 'text-white/85'
                : showTagline
                  ? 'text-[#14532D]'
                  : 'text-[#4B5750]'
            } ${!showTagline ? 'sm:hidden' : ''}`}
          >
            {showTagline && (
              <span aria-hidden="true" className="h-[2px] w-3 rounded-full bg-[#F28C28]" />
            )}
            <span>{showTagline ? tagline : subtitle}</span>
          </span>
        )}
      </span>
    </span>
  );
};

export interface RovanSignatureProps {
  showSubtagline?: boolean;
  tone?: RentcamBrandTone;
  size?: 'xs' | 'sm';
  animateStartup?: boolean;
  className?: string;
}

/**
 * Secondary technology-brand signature: exact wording "POWERED BY ROVAN".
 * Deliberately restrained so RENTCAM remains the dominant primary identity.
 */
export const RovanSignature: React.FC<RovanSignatureProps> = ({
  showSubtagline = false,
  tone = 'light',
  size = 'xs',
  animateStartup = false,
  className = '',
}) => {
  const isDark = tone === 'dark';

  return (
    <div
      className={`inline-flex flex-col items-center gap-1 select-none ${
        animateStartup ? 'rentcam-startup-seq-rovan' : ''
      } ${className}`}
    >
      <p
        className={`inline-flex items-center gap-2 font-sans font-semibold uppercase leading-none ${
          size === 'sm' ? 'text-[11px] tracking-[0.22em]' : 'text-[10px] tracking-[0.24em]'
        } ${isDark ? 'text-white/75' : 'text-[#4B5750]'}`}
      >
        <span
          aria-hidden="true"
          className={`h-px w-4 ${isDark ? 'bg-white/25' : 'bg-[#14532D]/20'}`}
        />
        <span>
          POWERED BY{' '}
          <span className={`font-bold ${isDark ? 'text-white' : 'text-[#14532D]'}`}>ROVAN</span>
        </span>
        <span
          aria-hidden="true"
          className={`h-px w-4 ${isDark ? 'bg-white/25' : 'bg-[#14532D]/20'}`}
        />
      </p>
      {showSubtagline && (
        <p
          className={`text-[10.5px] font-medium tracking-[0.04em] ${
            isDark ? 'text-white/55' : 'text-[#4B5750]/80'
          }`}
        >
          {ROVAN_SUBTAGLINE}
        </p>
      )}
    </div>
  );
};
