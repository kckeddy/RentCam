import type { HomeCategoryCardId, MarketplaceCategorySlug } from '../../shared/types/marketplace';

import brandEmblemImg from '../assets/images/rentcam_brand_emblem_1795696970687.jpg';
import onboardingVillaImg from '../assets/images/rentcam_onboarding_villa_1795696971193.jpg';
import onboardingCoastImg from '../assets/images/rentcam_onboarding_coast_1795696971880.jpg';
import onboardingSkylineImg from '../assets/images/rentcam_onboarding_skyline_1795696973038.jpg';

import catRentHomeImg from '../assets/images/cat_rent_home_1795910409889.jpg';
import catGuesthousesImg from '../assets/images/cat_guesthouses_1795910410750.jpg';
import catShortStaysImg from '../assets/images/cat_short_stays_1795910411059.jpg';
import catBuyHouseImg from '../assets/images/cat_buy_house_1795910412498.jpg';
import catBuyLandImg from '../assets/images/cat_buy_land_1795910413121.jpg';
import catCommercialImg from '../assets/images/cat_commercial_1795910413460.jpg';

import catBuyApartmentImg from '../assets/images/cat_buy_apartment_1796024803790.jpg';
import catCommercialShopOfficeImg from '../assets/images/cat_commercial_shop_office_1796024804639.jpg';
import catCommercialWarehouseImg from '../assets/images/cat_commercial_warehouse_1796024806662.jpg';

export const BRAND_VISUALS = {
  emblem: brandEmblemImg,
  onboardingSlides: [onboardingVillaImg, onboardingCoastImg, onboardingSkylineImg],
  promoBanner: catBuyHouseImg,
  heroDiscovery: onboardingSkylineImg,
} as const;

export const CATEGORY_CARD_IMAGES: Record<
  HomeCategoryCardId,
  { src: string; altEn: string; altFr: string }
> = {
  'rent-home': {
    src: catRentHomeImg,
    altEn: 'Sunlit modern apartment living room for rent in Cameroon',
    altFr: 'Salon moderne lumineux d’un appartement a louer au Cameroun',
  },
  guesthouses: {
    src: catGuesthousesImg,
    altEn: 'Welcoming boutique guesthouse bedroom suite with warm timber interior',
    altFr: 'Chambre accueillante de maison d’hotes avec boiseries chaleureuses',
  },
  'short-stays': {
    src: catShortStaysImg,
    altEn: 'Furnished short-stay terrace suite overlooking coastal palms',
    altFr: 'Suite meublee de court sejour avec terrasse et palmiers',
  },
  'buy-house': {
    src: catBuyHouseImg,
    altEn: 'Contemporary two-story African architectural villa for sale',
    altFr: 'Villa contemporaine a deux niveaux a vendre au Cameroun',
  },
  'buy-land': {
    src: catBuyLandImg,
    altEn: 'Cleared green residential land plot along paved access road',
    altFr: 'Terrain residentiel verdoyant delimite en bordure de voie bitumee',
  },
  commercial: {
    src: catCommercialImg,
    altEn: 'Modern glass and limestone commercial office and retail plaza',
    altFr: 'Immeuble commercial moderne avec bureaux et commerces au rez-de-chaussee',
  },
};

export const PHASE5_SECTOR_IMAGES = {
  buyHouse: {
    src: catBuyHouseImg,
    altEn: 'Contemporary residential villa for purchase in Cameroon',
    altFr: 'Villa residentielle contemporaine a acheter au Cameroun',
  },
  buyApartment: {
    src: catBuyApartmentImg,
    altEn: 'Sunlit contemporary apartment and terrace for sale in Douala',
    altFr: 'Appartement contemporain lumineux avec terrasse a vendre a Douala',
  },
  buyLand: {
    src: catBuyLandImg,
    altEn: 'Cleared titled land plot along paved road in Cameroon',
    altFr: 'Terrain delimite en bordure de voie bitumee au Cameroun',
  },
  commercialShopOffice: {
    src: catCommercialShopOfficeImg,
    altEn: 'Modern glass-fronted retail shop and executive office suite',
    altFr: 'Boutique vitree moderne et bureaux professionnels',
  },
  commercialWarehouse: {
    src: catCommercialWarehouseImg,
    altEn: 'Modern logistics warehouse and commercial truck court in Douala',
    altFr: 'Entrepot logistique moderne avec quai de chargement a Douala',
  },
  commercialBuilding: {
    src: catCommercialImg,
    altEn: 'Multi-storey commercial office and retail building',
    altFr: 'Immeuble commercial a plusieurs niveaux',
  },
} as const;

export const CATEGORY_SLUG_FALLBACK_LABEL: Record<
  MarketplaceCategorySlug,
  { en: string; fr: string }
> = {
  'residential-rent': { en: 'Long-Term Rental', fr: 'Location Longue Duree' },
  'guesthouse-short-stay': { en: 'Guesthouse & Stay', fr: 'Maison d’hotes & Sejour' },
  'residential-buy': { en: 'Residential Sale', fr: 'Vente Residentielle' },
  'land-buy': { en: 'Land Plot', fr: 'Terrain a Vendre' },
  'commercial-rent': { en: 'Commercial Rental', fr: 'Location Commerciale' },
  'commercial-buy': { en: 'Commercial Sale', fr: 'Vente Commerciale' },
};

export const DESTINATION_IMAGES: Record<string, { src: string; altEn: string; altFr: string }> = {
  yaounde: {
    src: onboardingSkylineImg,
    altEn: 'Yaounde urban skyline and diplomatic hillside quarters',
    altFr: 'Panorama urbain de Yaounde et quartiers residentiels',
  },
  douala: {
    src: catCommercialImg,
    altEn: 'Douala economic district and modern commercial architecture',
    altFr: 'Quartier economique de Douala et architecture commerciale',
  },
  kribi: {
    src: onboardingCoastImg,
    altEn: 'Kribi Atlantic coastline and palm-lined beach resorts',
    altFr: 'Littoral atlantique de Kribi et residences balneaires',
  },
  buea: {
    src: catBuyLandImg,
    altEn: 'Lush green residential terrain and mountain foothills in Buea',
    altFr: 'Terrains verdoyants et contreforts du Mont Cameroun a Buea',
  },
  limbe: {
    src: catShortStaysImg,
    altEn: 'Limbe coastal furnished terrace overlooking tropical palms',
    altFr: 'Terrasse meublee sur la cote de Limbe',
  },
  bafoussam: {
    src: onboardingVillaImg,
    altEn: 'Contemporary residential villa architecture in Bafoussam',
    altFr: 'Architecture residentielle contemporaine a Bafoussam',
  },
};
