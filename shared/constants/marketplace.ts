import type {
  AmenityItem,
  HomeCategoryCardId,
  ListingIntent,
  MarketplaceCategorySlug,
  OwnerListingAction,
  PopularLocationItem,
  PrivateDocumentType,
} from '../types/marketplace';

export interface HomeCategoryCardConfig {
  id: HomeCategoryCardId;
  categorySlug?: MarketplaceCategorySlug;
  listingType?: ListingIntent;
  defaultPropertyTypes?: string[];
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
}

export const HOME_MARKETPLACE_CARDS: HomeCategoryCardConfig[] = [
  {
    id: 'rent-home',
    categorySlug: 'residential-rent',
    listingType: 'rent',
    titleEn: 'Rent a Home',
    titleFr: 'Louer un logement',
    subtitleEn: 'Houses, apartments & studios',
    subtitleFr: 'Maisons, appartements & studios',
  },
  {
    id: 'guesthouses',
    categorySlug: 'guesthouse-short-stay',
    listingType: 'short_stay',
    defaultPropertyTypes: ['guesthouse', 'hotel_room'],
    titleEn: 'Guesthouses',
    titleFr: 'Maisons d’hotes',
    subtitleEn: 'Inspected rooms & lodges',
    subtitleFr: 'Chambres & auberges',
  },
  {
    id: 'short-stays',
    categorySlug: 'guesthouse-short-stay',
    listingType: 'short_stay',
    defaultPropertyTypes: ['furnished_apartment', 'holiday_home', 'serviced_apartment', 'short_term_villa'],
    titleEn: 'Short Stays',
    titleFr: 'Courts sejours',
    subtitleEn: 'Furnished & serviced suites',
    subtitleFr: 'Residences & appartements meubles',
  },
  {
    id: 'buy-house',
    categorySlug: 'residential-buy',
    listingType: 'buy',
    titleEn: 'Buy a House',
    titleFr: 'Acheter une maison',
    subtitleEn: 'Villas, duplexes & residences',
    subtitleFr: 'Villas, duplex & residences',
  },
  {
    id: 'buy-land',
    categorySlug: 'land-buy',
    listingType: 'buy',
    titleEn: 'Buy Land',
    titleFr: 'Acheter un terrain',
    subtitleEn: 'Residential, commercial & plots',
    subtitleFr: 'Terrains residentiels & lotissements',
  },
  {
    id: 'commercial',
    categorySlug: 'commercial-rent',
    titleEn: 'Commercial',
    titleFr: 'Locaux pro',
    subtitleEn: 'Shops, offices & warehouses',
    subtitleFr: 'Boutiques, bureaux & entrepots',
  },
];

export interface SubcategoryOption {
  slug: string;
  nameEn: string;
  nameFr: string;
}

export const PROPERTY_SUBCATEGORIES_BY_CATEGORY: Record<MarketplaceCategorySlug, SubcategoryOption[]> = {
  'residential-rent': [
    { slug: 'house', nameEn: 'Houses', nameFr: 'Maisons' },
    { slug: 'apartment', nameEn: 'Apartments', nameFr: 'Appartements' },
    { slug: 'studio', nameEn: 'Studios', nameFr: 'Studios' },
    { slug: 'bedsitter', nameEn: 'Bedsitters', nameFr: 'Chambres modernes' },
    { slug: 'villa', nameEn: 'Villas', nameFr: 'Villas' },
    { slug: 'duplex', nameEn: 'Duplexes', nameFr: 'Duplex' },
    { slug: 'shared_accommodation', nameEn: 'Shared accommodation', nameFr: 'Colocation' },
    { slug: 'furnished_apartment', nameEn: 'Furnished apartments', nameFr: 'Appartements meubles' },
    { slug: 'unfurnished_apartment', nameEn: 'Unfurnished apartments', nameFr: 'Appartements non meubles' },
  ],
  'guesthouse-short-stay': [
    { slug: 'guesthouse', nameEn: 'Guesthouses', nameFr: 'Maisons d’hotes' },
    { slug: 'hotel_room', nameEn: 'Hotel rooms', nameFr: 'Chambres d’hotel' },
    { slug: 'furnished_apartment', nameEn: 'Furnished apartments', nameFr: 'Appartements meubles' },
    { slug: 'holiday_home', nameEn: 'Holiday homes', nameFr: 'Maisons de vacances' },
    { slug: 'serviced_apartment', nameEn: 'Serviced apartments', nameFr: 'Residences hotelieres' },
    { slug: 'short_term_villa', nameEn: 'Short-term villas', nameFr: 'Villas court sejour' },
  ],
  'residential-buy': [
    { slug: 'house', nameEn: 'Houses', nameFr: 'Maisons' },
    { slug: 'apartment', nameEn: 'Apartments', nameFr: 'Appartements' },
    { slug: 'villa', nameEn: 'Villas', nameFr: 'Villas' },
    { slug: 'duplex', nameEn: 'Duplexes', nameFr: 'Duplex' },
    { slug: 'residential_building', nameEn: 'Residential buildings', nameFr: 'Immeubles residentiels' },
    { slug: 'investment_property', nameEn: 'Investment properties', nameFr: 'Biens d’investissement' },
  ],
  'land-buy': [
    { slug: 'residential_plot', nameEn: 'Residential plots', nameFr: 'Terrains residentiels' },
    { slug: 'commercial_plot', nameEn: 'Commercial plots', nameFr: 'Terrains commerciaux' },
    { slug: 'agricultural_land', nameEn: 'Agricultural land', nameFr: 'Terrains agricoles' },
    { slug: 'development_land', nameEn: 'Development land', nameFr: 'Terrains a lotir' },
  ],
  'commercial-rent': [
    { slug: 'shop', nameEn: 'Shops', nameFr: 'Boutiques' },
    { slug: 'office', nameEn: 'Offices', nameFr: 'Bureaux' },
    { slug: 'warehouse', nameEn: 'Warehouses', nameFr: 'Entrepots' },
    { slug: 'commercial_building', nameEn: 'Commercial buildings', nameFr: 'Immeubles commerciaux' },
    { slug: 'business_premises', nameEn: 'Business premises', nameFr: 'Locaux d’activite' },
    { slug: 'hotel', nameEn: 'Hotels & Hospitality', nameFr: 'Hotels & Hebergements' },
    { slug: 'restaurant', nameEn: 'Restaurants & Cafes', nameFr: 'Restaurants & Cafes' },
    { slug: 'industrial_property', nameEn: 'Industrial properties', nameFr: 'Biens industriels' },
  ],
  'commercial-buy': [
    { slug: 'shop', nameEn: 'Shops', nameFr: 'Boutiques' },
    { slug: 'office', nameEn: 'Offices', nameFr: 'Bureaux' },
    { slug: 'warehouse', nameEn: 'Warehouses', nameFr: 'Entrepots' },
    { slug: 'commercial_building', nameEn: 'Commercial buildings', nameFr: 'Immeubles commerciaux' },
    { slug: 'business_premises', nameEn: 'Business premises', nameFr: 'Locaux d’activite' },
    { slug: 'hotel', nameEn: 'Hotels & Hospitality', nameFr: 'Hotels & Hebergements' },
    { slug: 'restaurant', nameEn: 'Restaurants & Cafes', nameFr: 'Restaurants & Cafes' },
    { slug: 'industrial_property', nameEn: 'Industrial properties', nameFr: 'Biens industriels' },
  ],
};

export const CATEGORY_FILTER_CAPABILITIES: Record<
  MarketplaceCategorySlug,
  {
    showBedrooms: boolean;
    showBathrooms: boolean;
    showFurnished: boolean;
    showShortStayDates: boolean;
    showLandSize: boolean;
    showBuildingSize: boolean;
    showLandTitleFilter: boolean;
    showCommercialFilters: boolean;
  }
> = {
  'residential-rent': {
    showBedrooms: true,
    showBathrooms: true,
    showFurnished: true,
    showShortStayDates: false,
    showLandSize: false,
    showBuildingSize: true,
    showLandTitleFilter: false,
    showCommercialFilters: false,
  },
  'guesthouse-short-stay': {
    showBedrooms: true,
    showBathrooms: true,
    showFurnished: true,
    showShortStayDates: true,
    showLandSize: false,
    showBuildingSize: false,
    showLandTitleFilter: false,
    showCommercialFilters: false,
  },
  'residential-buy': {
    showBedrooms: true,
    showBathrooms: true,
    showFurnished: true,
    showShortStayDates: false,
    showLandSize: true,
    showBuildingSize: true,
    showLandTitleFilter: true,
    showCommercialFilters: false,
  },
  'land-buy': {
    showBedrooms: false,
    showBathrooms: false,
    showFurnished: false,
    showShortStayDates: false,
    showLandSize: true,
    showBuildingSize: false,
    showLandTitleFilter: true,
    showCommercialFilters: false,
  },
  'commercial-rent': {
    showBedrooms: false,
    showBathrooms: true,
    showFurnished: true,
    showShortStayDates: false,
    showLandSize: true,
    showBuildingSize: true,
    showLandTitleFilter: false,
    showCommercialFilters: true,
  },
  'commercial-buy': {
    showBedrooms: false,
    showBathrooms: true,
    showFurnished: true,
    showShortStayDates: false,
    showLandSize: true,
    showBuildingSize: true,
    showLandTitleFilter: true,
    showCommercialFilters: true,
  },
};

export const CAMEROON_AMENITIES: Omit<AmenityItem, 'id'>[] = [
  { slug: 'backup_generator', nameEn: 'Backup Generator', nameFr: 'Groupe electrogene', categoryScope: 'all', iconName: 'zap' },
  { slug: 'borehole_water', nameEn: 'Borehole / Water Tank', nameFr: "Forage / Reserve d'eau", categoryScope: 'all', iconName: 'droplets' },
  { slug: 'air_conditioning', nameEn: 'Air Conditioning', nameFr: 'Climatisation', categoryScope: 'residential', iconName: 'wind' },
  { slug: 'wifi', nameEn: 'High-Speed Wi-Fi', nameFr: 'Wi-Fi haut debit', categoryScope: 'guesthouse', iconName: 'wifi' },
  { slug: 'security_guard', nameEn: '24/7 Security Guard', nameFr: 'Gardiennage 24/7', categoryScope: 'all', iconName: 'shield' },
  { slug: 'parking', nameEn: 'Private Parking', nameFr: 'Parking prive', categoryScope: 'all', iconName: 'car' },
  { slug: 'swimming_pool', nameEn: 'Swimming Pool', nameFr: 'Piscine', categoryScope: 'residential', iconName: 'waves' },
  { slug: 'balcony', nameEn: 'Balcony / Terrace', nameFr: 'Balcon / Terrasse', categoryScope: 'residential', iconName: 'sun' },
  { slug: 'equipped_kitchen', nameEn: 'Equipped Kitchen', nameFr: 'Cuisine equipee', categoryScope: 'residential', iconName: 'utensils' },
  { slug: 'paved_access', nameEn: 'Paved Road Access', nameFr: 'Acces bitume', categoryScope: 'all', iconName: 'route' },
  { slug: 'land_title', nameEn: 'Registered Land Title', nameFr: 'Titre Foncier', categoryScope: 'land', iconName: 'file-check' },
  { slug: 'fiber_ready', nameEn: 'Fiber Optic Ready', nameFr: 'Fibre optique', categoryScope: 'commercial', iconName: 'network' },
];

export const COMMERCIAL_FACILITIES = [
  { slug: 'loading_dock', labelEn: 'Loading Dock / Bay', labelFr: 'Quai de chargement' },
  { slug: 'three_phase_power', labelEn: '3-Phase ENEO Power', labelFr: 'Courant triphase ENEO' },
  { slug: 'reception_lobby', labelEn: 'Reception / Lobby', labelFr: 'Hall d’accueil' },
  { slug: 'elevator', labelEn: 'Elevator / Lift', labelFr: 'Ascenseur' },
  { slug: 'cctv_security', labelEn: 'CCTV & Access Control', labelFr: 'Videosurveillance' },
  { slug: 'fire_safety', labelEn: 'Fire Safety System', labelFr: 'Securite incendie' },
  { slug: 'cold_storage', labelEn: 'Cold Room / Storage', labelFr: 'Chambre froide / Stockage' },
  { slug: 'customer_parking', labelEn: 'Customer Parking', labelFr: 'Parking clients' },
] as const;

export const POPULAR_CAMEROON_LOCATIONS: PopularLocationItem[] = [
  {
    citySlug: 'yaounde',
    cityNameEn: 'Yaounde',
    cityNameFr: 'Yaounde',
    regionCode: 'CE',
    neighbourhoods: ['Bastos', 'Golf', 'Odza', 'Omnisports', 'Nlongkak'],
  },
  {
    citySlug: 'douala',
    cityNameEn: 'Douala',
    cityNameFr: 'Douala',
    regionCode: 'LT',
    neighbourhoods: ['Bonapriso', 'Bonanjo', 'Akwa', 'Makepe', 'Logpom'],
  },
  {
    citySlug: 'kribi',
    cityNameEn: 'Kribi',
    cityNameFr: 'Kribi',
    regionCode: 'SU',
    neighbourhoods: ['Mpangou', 'Ngoye'],
  },
  {
    citySlug: 'buea',
    cityNameEn: 'Buea',
    cityNameFr: 'Buea',
    regionCode: 'SW',
    neighbourhoods: ['Molyko', 'GRA Buea'],
  },
  {
    citySlug: 'limbe',
    cityNameEn: 'Limbe',
    cityNameFr: 'Limbe',
    regionCode: 'SW',
    neighbourhoods: ['Down Beach', 'Mile 4'],
  },
  {
    citySlug: 'bafoussam',
    cityNameEn: 'Bafoussam',
    cityNameFr: 'Bafoussam',
    regionCode: 'OU',
    neighbourhoods: ['Tamdja'],
  },
];

export const WIZARD_STEPS: {
  step: number;
  key: string;
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
}[] = [
  {
    step: 1,
    key: 'category',
    titleEn: 'Listing Category',
    titleFr: 'Categorie',
    subtitleEn: 'Choose how your property will appear on RENTCAM',
    subtitleFr: 'Choisissez la categorie du bien',
  },
  {
    step: 2,
    key: 'type',
    titleEn: 'Property Type',
    titleFr: 'Type de bien',
    subtitleEn: 'Select the specific property type',
    subtitleFr: 'Selectionnez le type exact',
  },
  {
    step: 3,
    key: 'info',
    titleEn: 'Property Information',
    titleFr: 'Informations',
    subtitleEn: 'Dimensions, rooms, and key specifications',
    subtitleFr: 'Dimensions, pieces et caracteristiques',
  },
  {
    step: 4,
    key: 'location',
    titleEn: 'Location',
    titleFr: 'Localisation',
    subtitleEn: 'Region, city, neighbourhood, and optional GPS',
    subtitleFr: 'Region, ville, quartier et GPS optionnel',
  },
  {
    step: 5,
    key: 'pricing',
    titleEn: 'Pricing',
    titleFr: 'Tarification',
    subtitleEn: 'Integer XAF pricing and billing terms',
    subtitleFr: 'Prix en FCFA (XAF) et frequence',
  },
  {
    step: 6,
    key: 'media',
    titleEn: 'Photos & Videos',
    titleFr: 'Photos & Videos',
    subtitleEn: 'Upload property photos, video tours, and select cover',
    subtitleFr: 'Ajoutez vos photos, videos et la couverture',
  },
  {
    step: 7,
    key: 'details',
    titleEn: 'Amenities & Notes',
    titleFr: 'Equipements & Notes',
    subtitleEn: 'Utilities, security, connectivity, and extra terms',
    subtitleFr: 'Commodites, securite et notes complementaires',
  },
  {
    step: 8,
    key: 'advertiser',
    titleEn: 'Advertiser Role',
    titleFr: 'Annonceur',
    subtitleEn: 'Confirm individual owner, agent, or agency account',
    subtitleFr: 'Confirmez votre role ou agence',
  },
  {
    step: 9,
    key: 'review',
    titleEn: 'Review & Submit',
    titleFr: 'Verification & Envoi',
    subtitleEn: 'Verify details and submit for administrator review',
    subtitleFr: 'Relisez et soumettez pour validation admin',
  },
];

export const PROPERTY_CONDITIONS = [
  { value: 'new_build', labelEn: 'New Build', labelFr: 'Neuf' },
  { value: 'excellent', labelEn: 'Excellent', labelFr: 'Excellent etat' },
  { value: 'good', labelEn: 'Good Condition', labelFr: 'Bon etat' },
  { value: 'needs_renovation', labelEn: 'Needs Renovation', labelFr: 'A renover' },
  { value: 'under_construction', labelEn: 'Under Construction', labelFr: 'En construction' },
] as const;

export const ADVERTISER_ROLES = [
  { value: 'individual_owner', labelEn: 'Individual Property Owner', labelFr: 'Proprietaire particulier' },
  { value: 'independent_agent', labelEn: 'Independent Real-Estate Agent', labelFr: 'Agent immobilier independant' },
  { value: 'agency_representative', labelEn: 'Real-Estate Agency Member', labelFr: 'Membre d’agence immobiliere' },
  { value: 'guesthouse_operator', labelEn: 'Guesthouse / Hospitality Operator', labelFr: 'Exploitant maison d’hotes' },
] as const;

export const ZONING_TYPES = [
  { value: 'residential', labelEn: 'Residential Zone', labelFr: 'Zone residentielle' },
  { value: 'commercial', labelEn: 'Commercial Zone', labelFr: 'Zone commerciale' },
  { value: 'mixed_use', labelEn: 'Mixed Use', labelFr: 'Usage mixte' },
  { value: 'agricultural', labelEn: 'Agricultural', labelFr: 'Agricole' },
  { value: 'industrial', labelEn: 'Industrial', labelFr: 'Industrielle' },
] as const;

export const LAND_DOCUMENTATION_TYPES = [
  { value: 'titre_foncier', labelEn: 'Titre Foncier (Seller Declared)', labelFr: 'Titre Foncier (Declare par le vendeur)' },
  { value: 'land_certificate', labelEn: 'Land Certificate (Seller Declared)', labelFr: 'Certificat foncier (Declare)' },
  { value: 'customary_deed', labelEn: 'Customary Deed / Attestation', labelFr: 'Acte coutumier / Attestation' },
  { value: 'allocation_letter', labelEn: 'Allocation Letter', labelFr: 'Lettre d’attribution' },
  { value: 'pending_title', labelEn: 'Title in Process', labelFr: 'Titre en cours' },
  { value: 'other', labelEn: 'Other Supporting Document', labelFr: 'Autre document' },
] as const;

export const DOCUMENT_TYPE_META: Record<
  PrivateDocumentType,
  { labelEn: string; labelFr: string }
> = {
  titre_foncier_scan: { labelEn: 'Titre Foncier Scan (Private Review)', labelFr: 'Scan Titre Foncier (Revue privee)' },
  site_plan: { labelEn: 'Site Plan / Cadastral Sketch', labelFr: 'Plan de masse / Plan cadastral' },
  building_permit: { labelEn: 'Building Permit', labelFr: 'Permis de batir' },
  ownership_attestation: { labelEn: 'Ownership / Mandate Attestation', labelFr: 'Attestation de propriete / Mandat' },
  commercial_lease_template: { labelEn: 'Commercial Lease Terms', labelFr: 'Conditions de bail commercial' },
  other: { labelEn: 'Other Supporting Document', labelFr: 'Autre justificatif' },
};

export const LEGAL_DISCLAIMER_EN =
  'Notice: Property title status, supporting documents, and "Marked Sold" updates reflect advertiser declarations. Submitting a purchase offer or viewing request through RENTCAM does not transfer ownership, create a notarized sale contract, or guarantee legal title validity. Always verify official records with MINDCAF and a licensed notary in Cameroon.';

export const LEGAL_DISCLAIMER_FR =
  'Information legale : Le statut du titre foncier, les documents et la mention « Vendu » refletent les declarations du vendeur. Envoyer une offre d’achat ou une demande de visite sur RENTCAM ne transfere pas la propriete et ne constitue pas un contrat notarie. Verifiez toujours les registres officiels aupres du MINDCAF et d’un notaire agree.';

export const PHASE3_ADDITIONAL_AMENITIES = [
  ...CAMEROON_AMENITIES,
  { slug: 'water_supply', nameEn: 'Camwater Supply', nameFr: 'Eau Camwater', categoryScope: 'all', iconName: 'droplets' },
  { slug: 'eneo_electricity', nameEn: 'ENEO Metered Electricity', nameFr: 'Electricite ENEO', categoryScope: 'all', iconName: 'zap' },
  { slug: 'garden', nameEn: 'Private Garden / Courtyard', nameFr: 'Jardin / Cour privee', categoryScope: 'residential', iconName: 'trees' },
  { slug: 'wheelchair_access', nameEn: 'Step-Free Accessibility', nameFr: 'Acces PMR', categoryScope: 'all', iconName: 'accessibility' },
] as const;

export const MEDIA_CONSTRAINTS = {
  maxImages: 15,
  maxVideos: 3,
  maxImageBytes: 10 * 1024 * 1024, // 10 MB
  maxVideoBytes: 50 * 1024 * 1024, // 50 MB
  maxDocumentBytes: 15 * 1024 * 1024, // 15 MB
  allowedImageMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
  allowedVideoMimeTypes: ['video/mp4', 'video/webm', 'video/quicktime'] as const,
  allowedDocumentMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const,
};

export const LISTING_STATUS_META: Record<
  string,
  { labelEn: string; labelFr: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  draft: { labelEn: 'Draft', labelFr: 'Brouillon', tone: 'neutral' },
  pending_review: { labelEn: 'Pending Approval', labelFr: 'En attente de validation', tone: 'warning' },
  approved: { labelEn: 'Published', labelFr: 'Publiee', tone: 'success' },
  published: { labelEn: 'Published', labelFr: 'Publiee', tone: 'success' },
  active: { labelEn: 'Active', labelFr: 'Active', tone: 'success' },
  under_offer: { labelEn: 'Under Offer', labelFr: 'Sous offre', tone: 'warning' },
  sold: { labelEn: 'Sold (Seller Declared)', labelFr: 'Vendu (Declare)', tone: 'neutral' },
  rejected: { labelEn: 'Rejected', labelFr: 'Refusee', tone: 'danger' },
  needs_correction: { labelEn: 'Corrections Requested', labelFr: 'Corrections demandees', tone: 'warning' },
  withdrawn: { labelEn: 'Withdrawn', labelFr: 'Retiree', tone: 'neutral' },
  suspended: { labelEn: 'Suspended', labelFr: 'Suspendue', tone: 'danger' },
  expired: { labelEn: 'Expired', labelFr: 'Expiree', tone: 'neutral' },
  archived: { labelEn: 'Archived', labelFr: 'Archivee', tone: 'neutral' },
};

export function getAllowedOwnerActions(
  moderationStatus: string,
  availabilityStatus: string,
  listingType?: ListingIntent,
): OwnerListingAction[] {
  const actions: OwnerListingAction[] = ['view'];

  if (moderationStatus === 'draft') {
    actions.push('edit', 'duplicate', 'delete_draft');
    return actions;
  }

  if (moderationStatus === 'pending_review') {
    actions.push('edit', 'duplicate', 'withdraw');
    return actions;
  }

  if (
    moderationStatus === 'approved' ||
    moderationStatus === 'published' ||
    moderationStatus === 'active' ||
    moderationStatus === 'under_offer'
  ) {
    actions.push('edit', 'duplicate', 'withdraw');
    if (listingType === 'buy') {
      if (moderationStatus !== 'under_offer') {
        actions.push('mark_under_offer');
      } else {
        actions.push('reopen_available');
      }
      actions.push('declare_sold');
    }
    if (availabilityStatus === 'available') {
      actions.push('mark_unavailable');
    } else {
      actions.push('mark_available');
    }
    return actions;
  }

  if (moderationStatus === 'sold') {
    actions.push('duplicate');
    return actions;
  }

  if (moderationStatus === 'rejected' || moderationStatus === 'needs_correction') {
    actions.push('edit', 'resubmit', 'duplicate', 'withdraw');
    return actions;
  }

  if (moderationStatus === 'withdrawn' || moderationStatus === 'expired') {
    actions.push('edit', 'resubmit', 'duplicate');
    return actions;
  }

  if (moderationStatus === 'suspended') {
    actions.push('duplicate');
    return actions;
  }

  return actions;
}
