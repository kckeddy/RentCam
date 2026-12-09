import { useEffect, useState } from 'react';
import type { HomeCategoryCardId } from '../../shared/types/marketplace';

interface VisualAssetItem {
  assetKey: string;
  publicUrl: string;
  altEn: string;
  altFr: string;
}

interface VisualAssetsApiResponse {
  bucket: string;
  source: 'supabase-db' | 'supabase-storage' | 'local';
  byKey?: Record<string, VisualAssetItem>;
}

let cachedByKey: Record<string, VisualAssetItem> | null = null;
let inflightRequest: Promise<Record<string, VisualAssetItem>> | null = null;

async function fetchVisualAssetsMap(): Promise<Record<string, VisualAssetItem>> {
  if (cachedByKey) return cachedByKey;
  if (inflightRequest) return inflightRequest;

  inflightRequest = fetch('/api/marketplace/visual-assets')
    .then((res) => (res.ok ? (res.json() as Promise<VisualAssetsApiResponse>) : null))
    .then((data) => {
      if (data && data.source !== 'local' && data.byKey) {
        cachedByKey = data.byKey;
        return cachedByKey;
      }
      return {};
    })
    .catch(() => ({}))
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
}

const HOME_CARD_TO_ASSET_KEY: Record<HomeCategoryCardId, string> = {
  'rent-home': 'category_rent_home',
  guesthouses: 'category_guesthouses',
  'short-stays': 'category_short_stays',
  'buy-house': 'category_buy_house',
  'buy-land': 'category_buy_land',
  commercial: 'category_commercial',
};

const DESTINATION_TO_ASSET_KEY: Record<string, string> = {
  yaounde: 'onboarding_skyline',
  douala: 'category_commercial',
  kribi: 'onboarding_coast',
  buea: 'category_buy_land',
  limbe: 'category_short_stays',
  bafoussam: 'onboarding_villa',
};

export function useSupabaseVisualAssets() {
  const [byKey, setByKey] = useState<Record<string, VisualAssetItem>>(() => cachedByKey ?? {});

  useEffect(() => {
    let active = true;
    fetchVisualAssetsMap().then((map) => {
      if (active && Object.keys(map).length > 0) {
        setByKey(map);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const resolveAssetUrl = (assetKey: string, fallbackSrc: string): string =>
    byKey[assetKey]?.publicUrl || fallbackSrc;

  const resolveHomeCardUrl = (cardId: HomeCategoryCardId, fallbackSrc: string): string =>
    resolveAssetUrl(HOME_CARD_TO_ASSET_KEY[cardId], fallbackSrc);

  const resolveDestinationUrl = (citySlug: string, fallbackSrc: string): string => {
    const key = DESTINATION_TO_ASSET_KEY[citySlug];
    return key ? resolveAssetUrl(key, fallbackSrc) : fallbackSrc;
  };

  return {
    byKey,
    resolveAssetUrl,
    resolveHomeCardUrl,
    resolveDestinationUrl,
  };
}
