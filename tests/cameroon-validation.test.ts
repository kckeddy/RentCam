import { describe, expect, it } from 'vitest';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  formatMinorUnitsMoney,
} from '../shared/constants/cameroon';
import { getTranslations } from '../shared/i18n/translations';
import {
  detectCameroonMobileMoneyNetwork,
  normalizePhoneNumber,
  validateCountryPhoneNumber,
} from '../shared/validation/cameroon';

describe('Cameroon Localization & Validation', () => {
  it('seeds all 10 Cameroon regions and major hub cities', () => {
    expect(CAMEROON_REGIONS).toHaveLength(10);
    expect(CAMEROON_CITIES.length).toBeGreaterThanOrEqual(12);
    expect(CAMEROON_CITIES.some((c) => c.slug === 'douala')).toBe(true);
    expect(CAMEROON_CITIES.some((c) => c.slug === 'yaounde')).toBe(true);
    expect(CAMEROON_CITIES.some((c) => c.slug === 'kribi')).toBe(true);
  });

  it('normalizes and validates Cameroon +237 phone numbers', () => {
    expect(normalizePhoneNumber('677 12 34 56', 'CM')).toBe('+237677123456');
    expect(validateCountryPhoneNumber('677 12 34 56', 'CM')).toEqual({
      valid: true,
      normalized: '+237677123456',
    });
    expect(validateCountryPhoneNumber('222 12 34 56', 'CM').valid).toBe(true);
    expect(validateCountryPhoneNumber('12345', 'CM').valid).toBe(false);
  });

  it('detects Cameroon MTN MoMo and Orange Money prefixes', () => {
    expect(detectCameroonMobileMoneyNetwork('+237677123456')).toBe('mtn_momo');
    expect(detectCameroonMobileMoneyNetwork('+237652112233')).toBe('mtn_momo');
    expect(detectCameroonMobileMoneyNetwork('+237699112233')).toBe('orange_money');
    expect(detectCameroonMobileMoneyNetwork('+237656112233')).toBe('orange_money');
    expect(detectCameroonMobileMoneyNetwork('+237222112233')).toBeNull();
  });

  it('formats integer XAF money without floating-point arithmetic', () => {
    expect(formatMinorUnitsMoney(150000, 'XAF', 'en')).toContain('FCFA');
    expect(formatMinorUnitsMoney(0, 'XAF', 'fr')).toContain('0 FCFA');
    expect(() => formatMinorUnitsMoney(12.5, 'XAF', 'en')).toThrow(RangeError);
    expect(() => formatMinorUnitsMoney(-100, 'XAF', 'en')).toThrow(RangeError);
  });

  it('provides complete English and French translations', () => {
    const en = getTranslations('en');
    const fr = getTranslations('fr');
    expect(en.brand.name).toBe('RENTCAM');
    expect(fr.brand.name).toBe('RENTCAM');
    expect(Object.keys(en.admin.navItems)).toEqual(Object.keys(fr.admin.navItems));
  });
});
