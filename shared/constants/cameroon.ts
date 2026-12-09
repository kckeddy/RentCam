import type { City, Country, CurrencyCode, Region } from '../types/domain';

export const CURRENCY_METADATA: Record<
  CurrencyCode,
  { code: CurrencyCode; symbol: string; nameEn: string; nameFr: string; minorUnits: number; activeInPhase1: boolean }
> = {
  XAF: {
    code: 'XAF',
    symbol: 'FCFA',
    nameEn: 'Central African CFA franc',
    nameFr: 'Franc CFA (CEMAC)',
    minorUnits: 0,
    activeInPhase1: true,
  },
  XOF: {
    code: 'XOF',
    symbol: 'FCFA',
    nameEn: 'West African CFA franc',
    nameFr: 'Franc CFA (UEMOA)',
    minorUnits: 0,
    activeInPhase1: false,
  },
  NGN: { code: 'NGN', symbol: 'NGN', nameEn: 'Nigerian Naira', nameFr: 'Naira nigerian', minorUnits: 2, activeInPhase1: false },
  KES: { code: 'KES', symbol: 'KES', nameEn: 'Kenyan Shilling', nameFr: 'Shilling kenyan', minorUnits: 2, activeInPhase1: false },
  GHS: { code: 'GHS', symbol: 'GHS', nameEn: 'Ghanaian Cedi', nameFr: 'Cedi ghaneen', minorUnits: 2, activeInPhase1: false },
  USD: { code: 'USD', symbol: 'USD', nameEn: 'US Dollar', nameFr: 'Dollar US', minorUnits: 2, activeInPhase1: false },
  EUR: { code: 'EUR', symbol: 'EUR', nameEn: 'Euro', nameFr: 'Euro', minorUnits: 2, activeInPhase1: false },
};

export const SUPPORTED_COUNTRIES: Country[] = [
  {
    id: 'cm',
    isoCode: 'CM',
    iso3Code: 'CMR',
    nameEn: 'Cameroon',
    nameFr: 'Cameroun',
    phoneDialCode: '+237',
    phoneRegex: '^\\+237[26][0-9]{8}$',
    defaultCurrency: 'XAF',
    defaultLanguage: 'fr',
    isLaunchMarket: true,
    isActive: true,
  },
  {
    id: 'ci',
    isoCode: 'CI',
    iso3Code: 'CIV',
    nameEn: 'Ivory Coast',
    nameFr: "Cote d'Ivoire",
    phoneDialCode: '+225',
    phoneRegex: '^\\+225[0-9]{10}$',
    defaultCurrency: 'XOF',
    defaultLanguage: 'fr',
    isLaunchMarket: false,
    isActive: false,
  },
  {
    id: 'sn',
    isoCode: 'SN',
    iso3Code: 'SEN',
    nameEn: 'Senegal',
    nameFr: 'Senegal',
    phoneDialCode: '+221',
    phoneRegex: '^\\+2217[0-9]{8}$',
    defaultCurrency: 'XOF',
    defaultLanguage: 'fr',
    isLaunchMarket: false,
    isActive: false,
  },
  {
    id: 'ga',
    isoCode: 'GA',
    iso3Code: 'GAB',
    nameEn: 'Gabon',
    nameFr: 'Gabon',
    phoneDialCode: '+241',
    phoneRegex: '^\\+241[0-9]{8}$',
    defaultCurrency: 'XAF',
    defaultLanguage: 'fr',
    isLaunchMarket: false,
    isActive: false,
  },
  {
    id: 'ng',
    isoCode: 'NG',
    iso3Code: 'NGA',
    nameEn: 'Nigeria',
    nameFr: 'Nigeria',
    phoneDialCode: '+234',
    phoneRegex: '^\\+234[789][01][0-9]{8}$',
    defaultCurrency: 'NGN',
    defaultLanguage: 'en',
    isLaunchMarket: false,
    isActive: false,
  },
];

export const CAMEROON_REGIONS: Region[] = [
  { id: 'cm-ad', countryCode: 'CM', code: 'AD', nameEn: 'Adamawa', nameFr: 'Adamaoua', capitalCity: 'Ngaoundere' },
  { id: 'cm-ce', countryCode: 'CM', code: 'CE', nameEn: 'Centre', nameFr: 'Centre', capitalCity: 'Yaounde' },
  { id: 'cm-en', countryCode: 'CM', code: 'EN', nameEn: 'Far North', nameFr: 'Extreme-Nord', capitalCity: 'Maroua' },
  { id: 'cm-es', countryCode: 'CM', code: 'ES', nameEn: 'East', nameFr: 'Est', capitalCity: 'Bertoua' },
  { id: 'cm-lt', countryCode: 'CM', code: 'LT', nameEn: 'Littoral', nameFr: 'Littoral', capitalCity: 'Douala' },
  { id: 'cm-no', countryCode: 'CM', code: 'NO', nameEn: 'North', nameFr: 'Nord', capitalCity: 'Garoua' },
  { id: 'cm-nw', countryCode: 'CM', code: 'NW', nameEn: 'North-West', nameFr: 'Nord-Ouest', capitalCity: 'Bamenda' },
  { id: 'cm-ou', countryCode: 'CM', code: 'OU', nameEn: 'West', nameFr: 'Ouest', capitalCity: 'Bafoussam' },
  { id: 'cm-su', countryCode: 'CM', code: 'SU', nameEn: 'South', nameFr: 'Sud', capitalCity: 'Ebolowa' },
  { id: 'cm-sw', countryCode: 'CM', code: 'SW', nameEn: 'South-West', nameFr: 'Sud-Ouest', capitalCity: 'Buea' },
];

export const CAMEROON_CITIES: City[] = [
  { id: 'cm-douala', countryCode: 'CM', regionCode: 'LT', nameEn: 'Douala', nameFr: 'Douala', slug: 'douala', isMajorHub: true },
  { id: 'cm-yaounde', countryCode: 'CM', regionCode: 'CE', nameEn: 'Yaounde', nameFr: 'Yaounde', slug: 'yaounde', isMajorHub: true },
  { id: 'cm-bafoussam', countryCode: 'CM', regionCode: 'OU', nameEn: 'Bafoussam', nameFr: 'Bafoussam', slug: 'bafoussam', isMajorHub: true },
  { id: 'cm-bamenda', countryCode: 'CM', regionCode: 'NW', nameEn: 'Bamenda', nameFr: 'Bamenda', slug: 'bamenda', isMajorHub: true },
  { id: 'cm-buea', countryCode: 'CM', regionCode: 'SW', nameEn: 'Buea', nameFr: 'Buea', slug: 'buea', isMajorHub: true },
  { id: 'cm-limbe', countryCode: 'CM', regionCode: 'SW', nameEn: 'Limbe', nameFr: 'Limbe', slug: 'limbe', isMajorHub: true },
  { id: 'cm-kribi', countryCode: 'CM', regionCode: 'SU', nameEn: 'Kribi', nameFr: 'Kribi', slug: 'kribi', isMajorHub: true },
  { id: 'cm-ebolowa', countryCode: 'CM', regionCode: 'SU', nameEn: 'Ebolowa', nameFr: 'Ebolowa', slug: 'ebolowa', isMajorHub: false },
  { id: 'cm-garoua', countryCode: 'CM', regionCode: 'NO', nameEn: 'Garoua', nameFr: 'Garoua', slug: 'garoua', isMajorHub: true },
  { id: 'cm-maroua', countryCode: 'CM', regionCode: 'EN', nameEn: 'Maroua', nameFr: 'Maroua', slug: 'maroua', isMajorHub: true },
  { id: 'cm-ngaoundere', countryCode: 'CM', regionCode: 'AD', nameEn: 'Ngaoundere', nameFr: 'Ngaoundere', slug: 'ngaoundere', isMajorHub: true },
  { id: 'cm-bertoua', countryCode: 'CM', regionCode: 'ES', nameEn: 'Bertoua', nameFr: 'Bertoua', slug: 'bertoua', isMajorHub: false },
  { id: 'cm-edea', countryCode: 'CM', regionCode: 'LT', nameEn: 'Edea', nameFr: 'Edea', slug: 'edea', isMajorHub: false },
  { id: 'cm-dschang', countryCode: 'CM', regionCode: 'OU', nameEn: 'Dschang', nameFr: 'Dschang', slug: 'dschang', isMajorHub: false },
];

export const PAYMENT_READINESS_PROVIDERS = [
  {
    code: 'mtn_momo' as const,
    name: 'MTN Mobile Money',
    countryCode: 'CM',
    currency: 'XAF' as CurrencyCode,
    status: 'ready_phase_2',
    prefixes: ['650-654', '670-679', '680-683'],
  },
  {
    code: 'orange_money' as const,
    name: 'Orange Money',
    countryCode: 'CM',
    currency: 'XAF' as CurrencyCode,
    status: 'ready_phase_2',
    prefixes: ['655-659', '686-689', '690-699'],
  },
];

/**
 * Formats integer minor-unit amounts without floating-point arithmetic.
 * For XAF (minorUnits = 0), minorUnitsAmount = FCFA whole units.
 */
export function formatMinorUnitsMoney(
  minorUnitsAmount: number,
  currency: CurrencyCode = 'XAF',
  locale: 'en' | 'fr' = 'en',
): string {
  if (!Number.isInteger(minorUnitsAmount) || minorUnitsAmount < 0) {
    throw new RangeError('Monetary amounts must be non-negative integer minor units');
  }
  const meta = CURRENCY_METADATA[currency];
  const divisor = 10 ** meta.minorUnits;
  const whole = Math.floor(minorUnitsAmount / divisor);
  const remainder = minorUnitsAmount % divisor;
  const formattedWhole = new Intl.NumberFormat(locale === 'fr' ? 'fr-CM' : 'en-CM').format(whole);

  if (meta.minorUnits === 0) {
    return `${formattedWhole} ${meta.symbol}`;
  }
  const paddedRemainder = String(remainder).padStart(meta.minorUnits, '0');
  return `${formattedWhole}.${paddedRemainder} ${meta.symbol}`;
}
