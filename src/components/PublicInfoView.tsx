import React from 'react';
import {
  FileText,
  HelpCircle,
  Info,
  Lock,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { LEGAL_DISCLAIMER_EN, LEGAL_DISCLAIMER_FR } from '../../shared/constants/marketplace';
import type { PublicInfoSlug } from '../../shared/navigation/navigationConfig';
import type { SupportedLanguage } from '../../shared/types/domain';
import { RentcamBrand, RovanSignature } from './brand/RentcamBrand';

const INFO_TABS: { id: PublicInfoSlug; labelEn: string; labelFr: string; icon: typeof Info }[] = [
  { id: 'about', labelEn: 'About RENTCAM', labelFr: 'A propos', icon: Info },
  { id: 'contact', labelEn: 'Contact Us', labelFr: 'Contact', icon: Phone },
  { id: 'terms', labelEn: 'Terms & Conditions', labelFr: 'Conditions', icon: FileText },
  { id: 'privacy', labelEn: 'Privacy Policy', labelFr: 'Confidentialite', icon: Lock },
  { id: 'safety', labelEn: 'Safety Guidelines', labelFr: 'Securite', icon: ShieldCheck },
];

export function PublicInfoView({
  language,
  activeSlug,
  onSelectSlug,
  onOpenSupport,
  onExploreProperties,
}: {
  language: SupportedLanguage;
  activeSlug: PublicInfoSlug;
  onSelectSlug: (slug: PublicInfoSlug) => void;
  onOpenSupport: () => void;
  onExploreProperties: () => void;
}) {
  const isFr = language === 'fr';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 rounded-xl border border-[#E2E4DF] bg-white p-2.5">
        {INFO_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSlug === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSlug(tab.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold rentcam-press ${
                active
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{isFr ? tab.labelFr : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {activeSlug === 'about' && (
        <section className="space-y-5 rounded-2xl border border-[#E2E4DF] bg-white p-6 sm:p-8 rentcam-fade-up">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EFEFEA] pb-4">
            <RentcamBrand variant="tagline" size="md" />
            <RovanSignature tone="light" size="xs" />
          </div>
          <h2 className="font-display text-2xl font-bold text-[#141A17]">
            {isFr
              ? 'La plateforme immobiliere et d’hebergement de confiance au Cameroun'
              : 'Cameroon’s Structured Real Estate & Hospitality Marketplace'}
          </h2>
          <p className="max-w-3xl text-sm leading-relaxed text-[#4B5750]">
            {isFr
              ? 'RENTCAM connecte locataires, acheteurs, voyageurs, proprietaires, agences immobilieres et maisons d’hotes a Yaounde, Douala, Kribi, Limbe, Buea, Bafoussam et Bamenda avec des annonces moderees et des tarifs clairs en XAF (FCFA).'
              : 'RENTCAM connects tenants, property buyers, short-stay guests, owners, verified real-estate agencies, and guesthouse operators across Yaounde, Douala, Kribi, Limbe, Buea, Bafoussam, and Bamenda with moderated listings and transparent XAF (FCFA) pricing.'}
          </p>
          <div className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-3">
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
              <p className="font-display text-sm font-bold text-[#141A17]">
                {isFr ? 'Annonces Verifiees' : 'Moderated Supply'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5750]">
                {isFr
                  ? 'Chaque bien et maison d’hotes passe par une validation administrative avant publication.'
                  : 'Every residential rental, land plot, commercial space, and guesthouse undergoes admin review prior to publication.'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
              <p className="font-display text-sm font-bold text-[#141A17]">
                {isFr ? 'Confidentialite Geographique' : 'Coordinate Privacy Shield'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5750]">
                {isFr
                  ? 'Les emplacements sensibles affichent un rayon approximatif jusqu’a la prise de contact.'
                  : 'Private residential listings show an approximate neighbourhood area until viewing or booking confirmation.'}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4">
              <p className="font-display text-sm font-bold text-[#141A17]">
                {isFr ? 'Bilingue & XAF' : 'Bilingual & XAF Ready'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#4B5750]">
                {isFr
                  ? 'Support natif francais/anglais, fuseau Afrique/Douala et preparation MTN MoMo / Orange Money.'
                  : 'Full English and French support, Africa/Douala scheduling, and XAF (FCFA) payment-readiness anchors.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExploreProperties}
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
          >
            {isFr ? 'Explorer les biens disponibles' : 'Explore Available Properties'}
          </button>
        </section>
      )}

      {activeSlug === 'contact' && (
        <section className="space-y-5 rounded-2xl border border-[#E2E4DF] bg-white p-6 sm:p-8 rentcam-fade-up">
          <div className="border-b border-[#EFEFEA] pb-4">
            <RentcamBrand variant="full" size="sm" subtitle={isFr ? 'Assistance & Vérification' : 'Support & Trust Desk'} />
          </div>
          <h2 className="font-display text-2xl font-bold text-[#141A17]">
            {isFr ? 'Contacter l’equipe RENTCAM' : 'Contact RENTCAM Support'}
          </h2>
          <p className="max-w-2xl text-sm text-[#4B5750]">
            {isFr
              ? 'Notre equipe d’assistance et de verification repond depuis Yaounde et Douala du lundi au samedi.'
              : 'Our Trust & Support team serves Yaounde, Douala, and regional markets Monday through Saturday.'}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs space-y-1.5">
              <p className="font-semibold text-[#141A17]">
                {isFr ? 'Support Client & Litiges' : 'Customer Support Desk'}
              </p>
              <p className="font-mono text-[#14532D]">support@rentcam.com</p>
              <p className="text-[#4B5750]">Africa/Douala (UTC+1) · 08:00 – 19:00</p>
            </div>
            <div className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 text-xs space-y-1.5">
              <p className="font-semibold text-[#141A17]">
                {isFr ? 'Agences & Verifications' : 'Agency & Trust Verification'}
              </p>
              <p className="font-mono text-[#14532D]">trust@rentcam.com</p>
              <p className="text-[#4B5750]">Douala · Yaounde · Kribi · Buea</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSupport}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
          >
            <HelpCircle className="h-4 w-4" />
            <span>{isFr ? 'Ouvrir un ticket de support prive' : 'Open a Private Support Ticket'}</span>
          </button>
        </section>
      )}

      {activeSlug === 'terms' && (
        <section className="space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-6 sm:p-8 text-sm text-[#4B5750] rentcam-fade-up">
          <h2 className="font-display text-2xl font-bold text-[#141A17]">
            {isFr ? 'Conditions Generales d’Utilisation' : 'Terms & Conditions'}
          </h2>
          <div className="rounded-xl border border-[#F28C28]/40 bg-[#FAF6EC] p-4 text-xs text-[#6B4F12]">
            {isFr ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
          </div>
          <p>
            {isFr
              ? 'Les annonces publiees doivent refleter des biens reels, des tarifs exacts en XAF et des autorisations valides. RENTCAM se reserve le droit de suspendre toute annonce frauduleuse ou dupliquee.'
              : 'All published listings must represent genuine properties with accurate XAF pricing and owner or agency authorization. RENTCAM moderates and may suspend misleading or duplicate listings.'}
          </p>
          <p>
            {isFr
              ? 'Les offres d’achat et rendez-vous de visite enregistres sur RENTCAM constituent une intention de negociation et ne remplacent pas un acte notarie ni une verification fonciere officielle.'
              : 'Purchase offers and viewing requests recorded on RENTCAM document negotiation intent only and do not substitute for formal notarized contracts or official land registry verification.'}
          </p>
        </section>
      )}

      {activeSlug === 'privacy' && (
        <section className="space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-6 sm:p-8 text-sm text-[#4B5750] rentcam-fade-up">
          <h2 className="font-display text-2xl font-bold text-[#141A17]">
            {isFr ? 'Politique de Confidentialite & Retention' : 'Privacy Policy & Document Retention'}
          </h2>
          <p>
            {isFr
              ? 'Vos pieces justificatives d’identite, d’agence et titres fonciers sont stockes dans des compartiments prives chiffres accessibles uniquement par URL signee temporaire pour les agents de verification habilites.'
              : 'Identity documents, agency licenses, and private property deed uploads are stored in non-public encrypted storage buckets, accessible only via short-lived audited signed URLs by authorized Trust & Safety reviewers.'}
          </p>
          <p>
            {isFr
              ? 'Chaque notification email ou push respecte vos preferences explicites dans le Centre de Notifications. Aucune donnee privee n’est affichee dans les alertes sur ecran verrouille.'
              : 'Email and browser push alerts respect your Notification Preferences. Lock-screen push payloads omit private contact details and sensitive transaction figures.'}
          </p>
        </section>
      )}

      {activeSlug === 'safety' && (
        <section className="space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-6 sm:p-8 text-sm text-[#4B5750] rentcam-fade-up">
          <h2 className="font-display text-2xl font-bold text-[#141A17]">
            {isFr ? 'Conseils de Securite Immobiliere au Cameroun' : 'Cameroon Marketplace Safety Guidelines'}
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              {isFr
                ? 'Ne versez jamais d’avance financiere avant d’avoir visite le bien en personne et verifie l’identite du proprietaire ou de l’agence.'
                : 'Never transfer advance inspection fees or deposits off-platform before physically inspecting the property and verifying the advertiser.'}
            </li>
            <li>
              {isFr
                ? 'Privilegiez les echanges via la messagerie integree RENTCAM afin de conserver une trace horodatee.'
                : 'Keep initial enquiries, counter-offers, and viewing confirmations inside RENTCAM messaging so timestamps and terms remain documented.'}
            </li>
            <li>
              {isFr
                ? 'Pour tout achat de terrain ou d’immeuble, verifiez le titre foncier aupres d’un notaire agree et du cadastre.'
                : 'For land and property acquisitions, independently verify the land certificate with a licensed Cameroonian notary and land registry before closing.'}
            </li>
          </ul>
        </section>
      )}
    </div>
  );
}
