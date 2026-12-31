import { useMemo, useState } from 'react';
import { CheckCircle2, Globe2, MapPin, Phone, Smartphone, AlertCircle } from 'lucide-react';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  CURRENCY_METADATA,
  PAYMENT_READINESS_PROVIDERS,
  SUPPORTED_COUNTRIES,
  formatMinorUnitsMoney,
} from '../../shared/constants/cameroon';
import {
  detectCameroonMobileMoneyNetwork,
  validateCountryPhoneNumber,
} from '../../shared/validation/cameroon';
import type { CurrencyCode, SupportedLanguage } from '../../shared/types/domain';

export function CameroonReadiness({ language }: { language: SupportedLanguage }) {
  const [selectedRegion, setSelectedRegion] = useState<string>('ALL');
  const [phoneInput, setPhoneInput] = useState<string>('+237 677 12 34 56');
  const [amountInput, setAmountInput] = useState<string>('150000');
  const [currency, setCurrency] = useState<CurrencyCode>('XAF');

  const phoneCheck = useMemo(() => validateCountryPhoneNumber(phoneInput, 'CM'), [phoneInput]);
  const momoNetwork = useMemo(
    () => (phoneCheck.valid ? detectCameroonMobileMoneyNetwork(phoneCheck.normalized) : null),
    [phoneCheck],
  );

  const filteredCities = useMemo(() => {
    if (selectedRegion === 'ALL') return CAMEROON_CITIES;
    return CAMEROON_CITIES.filter((c) => c.regionCode === selectedRegion);
  }, [selectedRegion]);

  const parsedMinorUnits = useMemo(() => {
    const num = Number(amountInput.replace(/[^0-9]/g, ''));
    return Number.isSafeInteger(num) ? num : 0;
  }, [amountInput]);

  const formattedCurrency = useMemo(
    () => formatMinorUnitsMoney(parsedMinorUnits, currency, language),
    [parsedMinorUnits, currency, language],
  );

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E4DF] pb-6">
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#141A17]">
          {language === 'fr'
            ? 'Localisation Cameroun & Expansion Africaine'
            : 'Cameroon Launch Localization & Expansion Readiness'}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#4B5750]">
          {language === 'fr'
            ? 'Structure geographique du Cameroun (10 regions, 14 villes), validation telephonique +237, devise XAF en entiers et preparation Mobile Money.'
            : 'Cameroon geographic schema (10 regions, 14 hub cities), +237 phone validation, integer-safe XAF currency formatting, and Phase 2 Mobile Money readiness.'}
        </p>
      </div>

      {/* Interactive Validation & XAF Tooling */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <Phone className="h-4 w-4 text-[#14532D]" />
            <span>
              {language === 'fr'
                ? 'Validateur +237 & Detection Mobile Money'
                : 'Cameroon +237 Validator & Mobile Money Detection'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#4B5750]">
            {language === 'fr'
              ? 'Verifie le format E.164 camerounais et identifie MTN MoMo ou Orange Money sans appel API fictif.'
              : 'Validates E.164 Cameroon format and identifies MTN MoMo vs Orange Money prefix readiness.'}
          </p>

          <div className="mt-4 space-y-3">
            <label className="block text-xs font-medium text-[#4B5750]">
              {language === 'fr' ? 'Numero de telephone' : 'Phone number'}
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+237 677 12 34 56"
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 font-mono text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center gap-4 border-t border-[#EFEFEA] pt-3 text-xs">
              <div className="flex items-center gap-1.5">
                {phoneCheck.valid ? (
                  <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-[#B91C1C]" />
                )}
                <span className={phoneCheck.valid ? 'font-medium text-[#15803D]' : 'font-medium text-[#B91C1C]'}>
                  {phoneCheck.valid
                    ? `E.164 Valid · ${phoneCheck.normalized}`
                    : 'Invalid Cameroon +237 number (expect 9 digits starting with 6 or 2)'}
                </span>
              </div>

              {phoneCheck.valid && (
                <span className="font-mono text-[#4B5750]">
                  Network:{' '}
                  <strong className="text-[#141A17]">
                    {momoNetwork === 'mtn_momo'
                      ? 'MTN Mobile Money'
                      : momoNetwork === 'orange_money'
                        ? 'Orange Money'
                        : 'Camtel / Fixed'}
                  </strong>
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <Smartphone className="h-4 w-4 text-[#14532D]" />
            <span>
              {language === 'fr'
                ? 'Formatage XAF sans virgule flottante'
                : 'Integer Minor-Unit XAF Currency Formatter'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#4B5750]">
            {language === 'fr'
              ? 'Tous les montants sont stockes en entiers BIGINT (minor_units = 0 pour XAF).'
              : 'All monetary amounts are persisted as BIGINT minor units to eliminate floating-point rounding drift.'}
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-[#4B5750] sm:col-span-2">
              {language === 'fr' ? 'Montant brut (entier)' : 'Raw minor-unit integer'}
              <input
                type="text"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 font-mono text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
              />
            </label>
            <label className="block text-xs font-medium text-[#4B5750]">
              {language === 'fr' ? 'Devise' : 'Currency'}
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="mt-1.5 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2.5 text-sm text-[#141A17] focus:border-[#14532D] focus:outline-none"
              >
                {Object.values(CURRENCY_METADATA).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.activeInPhase1 ? 'Active' : 'Future'})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-[#EFEFEA] pt-3">
            <span className="text-xs text-[#4B5750]">Formatted output</span>
            <span className="font-mono text-lg font-bold tabular-nums text-[#14532D]">
              {formattedCurrency}
            </span>
          </div>
        </section>
      </div>

      {/* Cameroon Regions & Cities Explorer */}
      <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#14532D]" />
            <h3 className="font-display text-base font-semibold text-[#141A17]">
              Cameroon Regions ({CAMEROON_REGIONS.length}) & Cities ({filteredCities.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#EFEFEA] p-1">
            <button
              type="button"
              onClick={() => setSelectedRegion('ALL')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedRegion === 'ALL'
                  ? 'bg-white text-[#141A17] shadow-xs'
                  : 'text-[#4B5750] hover:text-[#141A17]'
              }`}
            >
              All Regions
            </button>
            {CAMEROON_REGIONS.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => setSelectedRegion(r.code)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedRegion === r.code
                    ? 'bg-white text-[#141A17] shadow-xs'
                    : 'text-[#4B5750] hover:text-[#141A17]'
                }`}
              >
                {r.code}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E4DF] text-xs text-[#4B5750]">
                <th className="py-2.5 pr-4 font-medium">City</th>
                <th className="py-2.5 pr-4 font-medium">Region</th>
                <th className="py-2.5 pr-4 font-medium">Slug</th>
                <th className="py-2.5 text-right font-medium">Hub Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {filteredCities.map((city) => {
                const region = CAMEROON_REGIONS.find((r) => r.code === city.regionCode);
                return (
                  <tr key={city.id} className="hover:bg-[#F7F7F5]/70">
                    <td className="py-2.5 pr-4 font-medium text-[#141A17]">
                      {language === 'fr' ? city.nameFr : city.nameEn}
                    </td>
                    <td className="py-2.5 pr-4 text-[#4B5750]">
                      {region ? (language === 'fr' ? region.nameFr : region.nameEn) : city.regionCode}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-[#4B5750]">{city.slug}</td>
                    <td className="py-2.5 text-right text-xs text-[#4B5750]">
                      {city.isMajorHub ? 'Primary Hub' : 'Regional City'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pan-African Expansion & Payment Readiness */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <Globe2 className="h-4 w-4 text-[#14532D]" />
            <span>Multi-Country Expansion Table</span>
          </div>
          <div className="mt-4 divide-y divide-[#EFEFEA]">
            {SUPPORTED_COUNTRIES.map((country) => (
              <div key={country.isoCode} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <span className="font-medium text-[#141A17]">
                    {language === 'fr' ? country.nameFr : country.nameEn}
                  </span>
                  <span className="ml-2 font-mono text-xs text-[#4B5750]">
                    {country.isoCode} · {country.phoneDialCode} · {country.defaultCurrency}
                  </span>
                </div>
                <span
                  className={`text-xs font-medium ${
                    country.isActive ? 'text-[#15803D]' : 'text-[#78837C]'
                  }`}
                >
                  {country.isActive ? 'Launch Market Active' : 'Prepared'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
          <h3 className="text-sm font-semibold text-[#141A17]">
            Cameroon Payment Integration Readiness (Phase 2)
          </h3>
          <p className="mt-1 text-xs text-[#4B5750]">
            Database tables and operator prefix validation are prepared; live payment APIs are disabled in Phase 1.
          </p>
          <div className="mt-4 divide-y divide-[#EFEFEA]">
            {PAYMENT_READINESS_PROVIDERS.map((provider) => (
              <div key={provider.code} className="py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#141A17]">{provider.name}</span>
                  <span className="font-mono text-xs text-[#B45309]">Phase 2 Integration</span>
                </div>
                <p className="mt-1 font-mono text-xs text-[#4B5750]">
                  Currency: {provider.currency} · Prefixes: {provider.prefixes.join(', ')}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
