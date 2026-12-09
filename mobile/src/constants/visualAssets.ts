import type { ImageSourcePropType } from 'react-native';
import type { HomeCategoryCardId, MarketplaceCategorySlug } from '../../../shared/types/marketplace';

export const ONBOARDING_SLIDE_IMAGES: ImageSourcePropType[] = [
  require('../../assets/images/rentcam_onboarding_villa_1795696971193.jpg'),
  require('../../assets/images/rentcam_onboarding_coast_1795696971880.jpg'),
  require('../../assets/images/rentcam_onboarding_skyline_1795696973038.jpg'),
];

export const CATEGORY_CARD_IMAGES: Record<HomeCategoryCardId, ImageSourcePropType> = {
  'rent-home': require('../../assets/images/cat_rent_home_1795910409889.jpg'),
  guesthouses: require('../../assets/images/cat_guesthouses_1795910410750.jpg'),
  'short-stays': require('../../assets/images/cat_short_stays_1795910411059.jpg'),
  'buy-house': require('../../assets/images/cat_buy_house_1795910412498.jpg'),
  'buy-land': require('../../assets/images/cat_buy_land_1795910413121.jpg'),
  commercial: require('../../assets/images/cat_commercial_1795910413460.jpg'),
};

export const PHASE5_SECTOR_IMAGES = {
  buyApartment: require('../../assets/images/cat_buy_apartment_1796024803790.jpg'),
  commercialShopOffice: require('../../assets/images/cat_commercial_shop_office_1796024804639.jpg'),
  commercialWarehouse: require('../../assets/images/cat_commercial_warehouse_1796024806662.jpg'),
};

export const DESTINATION_IMAGES: Record<string, ImageSourcePropType> = {
  yaounde: require('../../assets/images/rentcam_onboarding_skyline_1795696973038.jpg'),
  douala: require('../../assets/images/cat_commercial_1795910413460.jpg'),
  kribi: require('../../assets/images/rentcam_onboarding_coast_1795696971880.jpg'),
  buea: require('../../assets/images/cat_buy_land_1795910413121.jpg'),
  limbe: require('../../assets/images/cat_short_stays_1795910411059.jpg'),
  bafoussam: require('../../assets/images/rentcam_onboarding_villa_1795696971193.jpg'),
};

export const PROMO_BANNER_IMAGE: ImageSourcePropType = require('../../assets/images/cat_buy_house_1795910412498.jpg');

export const CATEGORY_FALLBACK_LABELS: Record<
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
