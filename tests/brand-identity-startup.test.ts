import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BRAND_ASSET_PATHS,
  RENTCAM_BRAND_COLORS,
  RENTCAM_TAGLINE,
  ROVAN_BRAND_SIGNATURE,
  RentcamBrand,
  RovanSignature,
} from '../src/components/brand/RentcamBrand';
import {
  DEFAULT_MIN_STARTUP_DISPLAY_MS,
  STARTUP_EXIT_DURATION_MS,
  RentcamStartupScreen,
  shouldExitStartupScreen,
} from '../src/components/brand/RentcamStartupScreen';
import { getTranslations } from '../shared/i18n/translations';

const ROOT = path.resolve(__dirname, '..');

describe('RENTCAM Official Brand Identity & Startup Screen', () => {
  it('defines exact official brand colours, tagline, and POWERED BY ROVAN signature', () => {
    expect(RENTCAM_BRAND_COLORS.forestGreen).toBe('#14532D');
    expect(RENTCAM_BRAND_COLORS.orange).toBe('#F28C28');
    expect(RENTCAM_BRAND_COLORS.white).toBe('#FFFFFF');
    expect(RENTCAM_TAGLINE).toBe('Find Your Place. Feel at Home.');
    expect(ROVAN_BRAND_SIGNATURE).toBe('POWERED BY ROVAN');
    expect(getTranslations('en').brand.tagline).toBe('Find Your Place. Feel at Home.');
  });

  it('ships all official SVG logo variations and valid PWA manifest in /public/', () => {
    const expectedFiles = [
      'public/brand/rentcam-symbol.svg',
      'public/brand/rentcam-logo-full.svg',
      'public/brand/rentcam-logo-compact.svg',
      'public/brand/rentcam-logo-tagline.svg',
      'public/brand/rentcam-favicon.svg',
      'public/brand/rentcam-app-icon.svg',
      'public/manifest.webmanifest',
    ];

    for (const rel of expectedFiles) {
      const fullPath = path.join(ROOT, rel);
      expect(fs.existsSync(fullPath), `Missing asset: ${rel}`).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content).toContain('#14532D');
      if (rel.endsWith('.svg')) {
        expect(content).toContain('#F28C28');
        expect(content).not.toMatch(/>\s*RC\s*</);
      }
    }

    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'),
    ) as { theme_color: string; background_color: string; icons: { src: string }[] };
    expect(manifest.theme_color).toBe('#14532D');
    expect(manifest.background_color).toBe('#FFFFFF');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
    expect(BRAND_ASSET_PATHS.symbol).toBe('/brand/rentcam-symbol.svg');
  });

  it('wires official favicon, app icon, theme-color, and tagline in public and admin HTML', () => {
    const publicHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const adminHtml = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');

    for (const html of [publicHtml, adminHtml]) {
      expect(html).toContain('content="#14532D"');
      expect(html).toContain('/brand/rentcam-favicon.svg');
      expect(html).toContain('/brand/rentcam-app-icon.svg');
      expect(html).toContain('Find Your Place. Feel at Home.');
    }
    expect(publicHtml).toContain('/manifest.webmanifest');
  });

  it('renders all 5 RentcamBrand variations with SVG symbol (no RC monogram) and RovanSignature', () => {
    for (const variant of ['full', 'compact', 'symbol', 'tagline', 'stacked'] as const) {
      const html = renderToStaticMarkup(React.createElement(RentcamBrand, { variant, size: 'md' }));
      expect(html).toContain('<svg');
      expect(html).toContain('#14532D');
      expect(html).toContain('#F28C28');
      expect(html).not.toMatch(/>\s*RC\s*</);
      if (variant !== 'symbol') {
        expect(html).toContain('RENT');
        expect(html).toContain('CAM');
      }
      if (variant === 'tagline' || variant === 'stacked') {
        expect(html).toContain('Find Your Place. Feel at Home.');
      }
    }

    const rovanHtml = renderToStaticMarkup(
      React.createElement(RovanSignature, { showSubtagline: true }),
    );
    expect(rovanHtml).toContain('POWERED BY');
    expect(rovanHtml).toContain('ROVAN');
    expect(rovanHtml).toContain('Technology. Innovation. Connected Living.');
  });

  it('renders startup screen loading and graceful error/retry states', () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(RentcamStartupScreen, { isReady: false, language: 'en' }),
    );
    expect(loadingHtml).toContain('rentcam-startup-screen');
    expect(loadingHtml).toContain('Find Your Place. Feel at Home.');
    expect(loadingHtml).toContain('POWERED BY');
    expect(loadingHtml).toContain('ROVAN');
    expect(loadingHtml).toContain('Preparing your experience');

    const errorHtml = renderToStaticMarkup(
      React.createElement(RentcamStartupScreen, {
        isReady: false,
        error: 'Connection timed out',
        onRetry: () => undefined,
      }),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Connection timed out');
    expect(errorHtml).toContain('Retry Initialization');
  });

  it('enforces 4-second minimum startup display duration and dual-condition exit gating', () => {
    expect(DEFAULT_MIN_STARTUP_DISPLAY_MS).toBe(4000);
    expect(STARTUP_EXIT_DURATION_MS).toBe(600);

    // Must NOT exit when init finishes before 4s
    expect(
      shouldExitStartupScreen({ isReady: true, minDurationElapsed: false, error: null }),
    ).toBe(false);

    // Must NOT exit when 4s elapsed but init is still running
    expect(
      shouldExitStartupScreen({ isReady: false, minDurationElapsed: true, error: null }),
    ).toBe(false);

    // Must NOT exit when an error occurred
    expect(
      shouldExitStartupScreen({ isReady: true, minDurationElapsed: true, error: 'Failed' }),
    ).toBe(false);

    // Exits ONLY when BOTH 4s elapsed AND init succeeded without error
    expect(
      shouldExitStartupScreen({ isReady: true, minDurationElapsed: true, error: null }),
    ).toBe(true);
  });
});
