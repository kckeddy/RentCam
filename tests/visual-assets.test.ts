import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOME_MARKETPLACE_CARDS,
  POPULAR_CAMEROON_LOCATIONS,
} from '../shared/constants/marketplace';

const ROOT = path.resolve(__dirname, '..');

describe('RENTCAM category & destination photography integrity', () => {
  it('provides 6 unique, non-empty category image files for both web and mobile', () => {
    const webRegistry = fs.readFileSync(
      path.join(ROOT, 'src/constants/visualAssets.ts'),
      'utf8',
    );
    const mobileRegistry = fs.readFileSync(
      path.join(ROOT, 'mobile/src/constants/visualAssets.ts'),
      'utf8',
    );

    const jpgImports = [...webRegistry.matchAll(/cat_[a-z_0-9]+\.jpg/g)].map((m) => m[0]);
    const uniqueCategoryFiles = [...new Set(jpgImports)];
    expect(uniqueCategoryFiles.length).toBeGreaterThanOrEqual(HOME_MARKETPLACE_CARDS.length);

    for (const file of uniqueCategoryFiles) {
      const webFile = path.join(ROOT, 'src/assets/images', file);
      const mobileFile = path.join(ROOT, 'mobile/assets/images', file);
      expect(fs.existsSync(webFile), `Missing web asset ${file}`).toBe(true);
      expect(fs.existsSync(mobileFile), `Missing mobile asset ${file}`).toBe(true);
      expect(fs.statSync(webFile).size).toBeGreaterThan(10_000);
      expect(mobileRegistry).toContain(file);
    }

    for (const card of HOME_MARKETPLACE_CARDS) {
      expect(webRegistry).toContain(card.id);
      expect(mobileRegistry).toContain(card.id);
    }
  });

  it('maps every popular Cameroon destination in both web and mobile asset registries', () => {
    const webRegistry = fs.readFileSync(
      path.join(ROOT, 'src/constants/visualAssets.ts'),
      'utf8',
    );
    const mobileRegistry = fs.readFileSync(
      path.join(ROOT, 'mobile/src/constants/visualAssets.ts'),
      'utf8',
    );

    for (const loc of POPULAR_CAMEROON_LOCATIONS) {
      expect(webRegistry).toContain(`${loc.citySlug}:`);
      expect(mobileRegistry).toContain(`${loc.citySlug}:`);
    }
  });

  it('never imports binary .jpg assets inside server.ts or shared/ modules', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    expect(serverSrc).not.toMatch(/\.jpg['"]/);

    const sharedFiles = [
      'shared/constants/cameroon.ts',
      'shared/constants/marketplace.ts',
      'shared/i18n/translations.ts',
    ];
    for (const rel of sharedFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content).not.toMatch(/\.jpg['"]/);
    }
  });
});
