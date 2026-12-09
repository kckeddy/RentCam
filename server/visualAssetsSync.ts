import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingSchemaTableError } from './schemaUtils';

export const MARKETPLACE_ASSETS_BUCKET = 'marketplace-assets';

export interface MarketplaceVisualAssetSpec {
  assetKey: string;
  assetGroup: 'brand' | 'onboarding' | 'category' | 'sector' | 'destination';
  filePrefix: string;
  storageFolder: 'brand' | 'onboarding' | 'categories' | 'sectors';
  homeCardId: string | null;
  categorySlug: string | null;
  destinationSlug: string | null;
  altEn: string;
  altFr: string;
}

export interface SyncedVisualAsset {
  assetKey: string;
  assetGroup: MarketplaceVisualAssetSpec['assetGroup'];
  homeCardId: string | null;
  categorySlug: string | null;
  destinationSlug: string | null;
  storageBucket: typeof MARKETPLACE_ASSETS_BUCKET;
  storagePath: string;
  publicUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  altEn: string;
  altFr: string;
}

export interface VisualAssetsSyncResult {
  bucket: typeof MARKETPLACE_ASSETS_BUCKET;
  storageReady: boolean;
  dbTableSynced: boolean;
  uploadedCount: number;
  existingCount: number;
  totalAssets: number;
  assets: SyncedVisualAsset[];
  errors: string[];
}

const GENERATED_ASSET_SPECS: MarketplaceVisualAssetSpec[] = [
  {
    assetKey: 'brand_emblem',
    assetGroup: 'brand',
    filePrefix: 'rentcam_brand_emblem_',
    storageFolder: 'brand',
    homeCardId: null,
    categorySlug: null,
    destinationSlug: null,
    altEn: 'RENTCAM brand architectural emblem',
    altFr: 'Embleme architectural RENTCAM',
  },
  {
    assetKey: 'onboarding_villa',
    assetGroup: 'onboarding',
    filePrefix: 'rentcam_onboarding_villa_',
    storageFolder: 'onboarding',
    homeCardId: null,
    categorySlug: null,
    destinationSlug: 'bafoussam',
    altEn: 'Contemporary residential villa architecture in Cameroon',
    altFr: 'Architecture residentielle contemporaine au Cameroun',
  },
  {
    assetKey: 'onboarding_coast',
    assetGroup: 'onboarding',
    filePrefix: 'rentcam_onboarding_coast_',
    storageFolder: 'onboarding',
    homeCardId: null,
    categorySlug: null,
    destinationSlug: 'kribi',
    altEn: 'Kribi Atlantic coastline and palm-lined coastal residences',
    altFr: 'Littoral atlantique de Kribi et residences balneaires',
  },
  {
    assetKey: 'onboarding_skyline',
    assetGroup: 'onboarding',
    filePrefix: 'rentcam_onboarding_skyline_',
    storageFolder: 'onboarding',
    homeCardId: null,
    categorySlug: null,
    destinationSlug: 'yaounde',
    altEn: 'Yaounde urban skyline and residential quarters',
    altFr: 'Panorama urbain de Yaounde et quartiers residentiels',
  },
  {
    assetKey: 'category_rent_home',
    assetGroup: 'category',
    filePrefix: 'cat_rent_home_',
    storageFolder: 'categories',
    homeCardId: 'rent-home',
    categorySlug: 'residential-rent',
    destinationSlug: null,
    altEn: 'Sunlit modern apartment living room for rent in Cameroon',
    altFr: 'Salon moderne lumineux d’un appartement a louer au Cameroun',
  },
  {
    assetKey: 'category_guesthouses',
    assetGroup: 'category',
    filePrefix: 'cat_guesthouses_',
    storageFolder: 'categories',
    homeCardId: 'guesthouses',
    categorySlug: 'guesthouse-short-stay',
    destinationSlug: null,
    altEn: 'Welcoming boutique guesthouse bedroom suite with warm timber interior',
    altFr: 'Chambre accueillante de maison d’hotes avec boiseries chaleureuses',
  },
  {
    assetKey: 'category_short_stays',
    assetGroup: 'category',
    filePrefix: 'cat_short_stays_',
    storageFolder: 'categories',
    homeCardId: 'short-stays',
    categorySlug: 'guesthouse-short-stay',
    destinationSlug: 'limbe',
    altEn: 'Furnished short-stay terrace suite overlooking coastal palms',
    altFr: 'Suite meublee de court sejour avec terrasse et palmiers',
  },
  {
    assetKey: 'category_buy_house',
    assetGroup: 'category',
    filePrefix: 'cat_buy_house_',
    storageFolder: 'categories',
    homeCardId: 'buy-house',
    categorySlug: 'residential-buy',
    destinationSlug: null,
    altEn: 'Contemporary two-story African architectural villa for sale',
    altFr: 'Villa contemporaine a deux niveaux a vendre au Cameroun',
  },
  {
    assetKey: 'category_buy_land',
    assetGroup: 'category',
    filePrefix: 'cat_buy_land_',
    storageFolder: 'categories',
    homeCardId: 'buy-land',
    categorySlug: 'land-buy',
    destinationSlug: 'buea',
    altEn: 'Cleared green residential land plot along paved access road',
    altFr: 'Terrain residentiel verdoyant delimite en bordure de voie bitumee',
  },
  {
    assetKey: 'category_commercial',
    assetGroup: 'category',
    filePrefix: 'cat_commercial_',
    storageFolder: 'categories',
    homeCardId: 'commercial',
    categorySlug: 'commercial-rent',
    destinationSlug: 'douala',
    altEn: 'Modern glass and limestone commercial office and retail plaza',
    altFr: 'Immeuble commercial moderne avec bureaux et commerces au rez-de-chaussee',
  },
  {
    assetKey: 'sector_buy_apartment',
    assetGroup: 'sector',
    filePrefix: 'cat_buy_apartment_',
    storageFolder: 'sectors',
    homeCardId: null,
    categorySlug: 'residential-buy',
    destinationSlug: null,
    altEn: 'Sunlit contemporary apartment and terrace for sale in Douala',
    altFr: 'Appartement contemporain lumineux avec terrasse a vendre a Douala',
  },
  {
    assetKey: 'sector_commercial_shop_office',
    assetGroup: 'sector',
    filePrefix: 'cat_commercial_shop_office_',
    storageFolder: 'sectors',
    homeCardId: null,
    categorySlug: 'commercial-rent',
    destinationSlug: null,
    altEn: 'Modern glass-fronted retail shop and executive office suite',
    altFr: 'Boutique vitree moderne et bureaux professionnels',
  },
  {
    assetKey: 'sector_commercial_warehouse',
    assetGroup: 'sector',
    filePrefix: 'cat_commercial_warehouse_',
    storageFolder: 'sectors',
    homeCardId: null,
    categorySlug: 'commercial-buy',
    destinationSlug: null,
    altEn: 'Modern logistics warehouse and commercial truck court in Douala',
    altFr: 'Entrepot logistique moderne avec quai de chargement a Douala',
  },
];

function resolveLocalAssetFiles(rootDir = process.cwd()) {
  const imagesDir = path.resolve(rootDir, 'src/assets/images');
  if (!fs.existsSync(imagesDir)) return [];

  const fileNames = fs.readdirSync(imagesDir).sort();
  const matched: Array<{ spec: MarketplaceVisualAssetSpec; fileName: string; fullPath: string; sizeBytes: number }> = [];

  for (const spec of GENERATED_ASSET_SPECS) {
    // Match exact prefix so cat_commercial_ does not collide with cat_commercial_shop_office_
    const match = fileNames.find((name) => {
      if (!name.startsWith(spec.filePrefix)) return false;
      const suffix = name.slice(spec.filePrefix.length);
      return /^[0-9]+\.[a-z]+$/i.test(suffix);
    });
    if (match) {
      const fullPath = path.join(imagesDir, match);
      const stat = fs.statSync(fullPath);
      matched.push({
        spec,
        fileName: match,
        fullPath,
        sizeBytes: stat.size,
      });
    }
  }

  return matched;
}

async function ensureMarketplaceAssetsBucket(serviceClient: SupabaseClient): Promise<{ ok: boolean; error?: string }> {
  const { data: bucket, error: getErr } = await serviceClient.storage.getBucket(MARKETPLACE_ASSETS_BUCKET);
  if (!getErr && bucket) {
    if (!bucket.public) {
      const { error: updErr } = await serviceClient.storage.updateBucket(MARKETPLACE_ASSETS_BUCKET, {
        public: true,
        fileSizeLimit: 10485760,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      });
      if (updErr) return { ok: false, error: updErr.message };
    }
    return { ok: true };
  }

  const { error: createErr } = await serviceClient.storage.createBucket(MARKETPLACE_ASSETS_BUCKET, {
    public: true,
    fileSizeLimit: 10485760,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    return { ok: false, error: createErr.message };
  }
  return { ok: true };
}

let activeVisualSyncPromise: Promise<VisualAssetsSyncResult> | null = null;

export async function syncGeneratedVisualAssetsToSupabase(
  serviceClient: SupabaseClient | null,
  options: { forceUpload?: boolean; rootDir?: string } = {},
): Promise<VisualAssetsSyncResult> {
  if (!options.forceUpload && !options.rootDir && activeVisualSyncPromise) {
    return activeVisualSyncPromise;
  }

  const runPromise = runVisualAssetsSyncInternal(serviceClient, options);
  if (!options.forceUpload && !options.rootDir) {
    activeVisualSyncPromise = runPromise;
    try {
      return await runPromise;
    } finally {
      activeVisualSyncPromise = null;
    }
  }
  return runPromise;
}

async function runVisualAssetsSyncInternal(
  serviceClient: SupabaseClient | null,
  options: { forceUpload?: boolean; rootDir?: string } = {},
): Promise<VisualAssetsSyncResult> {
  const localAssets = resolveLocalAssetFiles(options.rootDir);
  if (!serviceClient) {
    return {
      bucket: MARKETPLACE_ASSETS_BUCKET,
      storageReady: false,
      dbTableSynced: false,
      uploadedCount: 0,
      existingCount: 0,
      totalAssets: localAssets.length,
      assets: [],
      errors: ['Supabase service client is not configured.'],
    };
  }

  const errors: string[] = [];
  const bucketCheck = await ensureMarketplaceAssetsBucket(serviceClient);
  if (!bucketCheck.ok) {
    errors.push(bucketCheck.error || 'Unable to ensure marketplace-assets bucket.');
    return {
      bucket: MARKETPLACE_ASSETS_BUCKET,
      storageReady: false,
      dbTableSynced: false,
      uploadedCount: 0,
      existingCount: 0,
      totalAssets: localAssets.length,
      assets: [],
      errors,
    };
  }

  const existingPaths = new Set<string>();
  const folders: MarketplaceVisualAssetSpec['storageFolder'][] = ['brand', 'onboarding', 'categories', 'sectors'];
  await Promise.all(
    folders.map(async (folder) => {
      const { data } = await serviceClient.storage.from(MARKETPLACE_ASSETS_BUCKET).list(folder, { limit: 100 });
      for (const item of data ?? []) {
        if (item.name) existingPaths.add(`${folder}/${item.name}`);
      }
    }),
  );

  let uploadedCount = 0;
  let existingCount = 0;
  const syncedAssets: SyncedVisualAsset[] = [];

  for (const item of localAssets) {
    const storagePath = `${item.spec.storageFolder}/${item.fileName}`;
    const alreadyExists = existingPaths.has(storagePath);

    if (!alreadyExists || options.forceUpload) {
      const buffer = fs.readFileSync(item.fullPath);
      const { error: uploadErr } = await serviceClient.storage
        .from(MARKETPLACE_ASSETS_BUCKET)
        .upload(storagePath, buffer, {
          contentType: 'image/jpeg',
          cacheControl: '31536000',
          upsert: true,
        });

      if (uploadErr) {
        errors.push(`Failed uploading ${storagePath}: ${uploadErr.message}`);
        continue;
      }
      uploadedCount += 1;
    } else {
      existingCount += 1;
    }

    const { data: pub } = serviceClient.storage.from(MARKETPLACE_ASSETS_BUCKET).getPublicUrl(storagePath);
    syncedAssets.push({
      assetKey: item.spec.assetKey,
      assetGroup: item.spec.assetGroup,
      homeCardId: item.spec.homeCardId,
      categorySlug: item.spec.categorySlug,
      destinationSlug: item.spec.destinationSlug,
      storageBucket: MARKETPLACE_ASSETS_BUCKET,
      storagePath,
      publicUrl: pub.publicUrl,
      mimeType: 'image/jpeg',
      fileSizeBytes: item.sizeBytes,
      altEn: item.spec.altEn,
      altFr: item.spec.altFr,
    });
  }

  // Upsert metadata rows into public.marketplace_visual_assets if migration 0019 is applied
  let dbTableSynced = false;
  if (syncedAssets.length > 0) {
    const rows = syncedAssets.map((a) => ({
      asset_key: a.assetKey,
      asset_group: a.assetGroup,
      home_card_id: a.homeCardId,
      category_slug: a.categorySlug,
      destination_slug: a.destinationSlug,
      storage_bucket: a.storageBucket,
      storage_path: a.storagePath,
      public_url: a.publicUrl,
      mime_type: a.mimeType,
      file_size_bytes: a.fileSizeBytes,
      alt_en: a.altEn,
      alt_fr: a.altFr,
    }));

    const { error: upsertErr } = await serviceClient
      .from('marketplace_visual_assets')
      .upsert(rows, { onConflict: 'asset_key' });

    if (!upsertErr) {
      dbTableSynced = true;
    } else if (!isMissingSchemaTableError(upsertErr)) {
      errors.push(`marketplace_visual_assets upsert: ${upsertErr.message}`);
    }

    // Best-effort update of public.property_categories.cover_image_url if column exists
    const categoryCoverMap: Record<string, string> = {};
    for (const a of syncedAssets) {
      if (a.categorySlug && !categoryCoverMap[a.categorySlug]) {
        categoryCoverMap[a.categorySlug] = a.publicUrl;
      }
    }
    const commercialBuyUrl =
      syncedAssets.find((a) => a.assetKey === 'sector_commercial_warehouse')?.publicUrl ??
      categoryCoverMap['commercial-rent'];
    if (commercialBuyUrl) {
      categoryCoverMap['commercial-buy'] = commercialBuyUrl;
    }

    for (const [slug, url] of Object.entries(categoryCoverMap)) {
      await serviceClient
        .from('property_categories')
        .update({ cover_image_url: url })
        .eq('slug', slug);
    }
  }

  return {
    bucket: MARKETPLACE_ASSETS_BUCKET,
    storageReady: true,
    dbTableSynced,
    uploadedCount,
    existingCount,
    totalAssets: localAssets.length,
    assets: syncedAssets,
    errors,
  };
}

export async function getMarketplaceVisualAssets(
  serviceClient: SupabaseClient | null,
  rootDir = process.cwd(),
): Promise<{
  bucket: typeof MARKETPLACE_ASSETS_BUCKET;
  source: 'supabase-db' | 'supabase-storage' | 'local';
  assets: SyncedVisualAsset[];
  byKey: Record<string, SyncedVisualAsset>;
}> {
  if (serviceClient) {
    const { data, error } = await serviceClient
      .from('marketplace_visual_assets')
      .select('*')
      .order('asset_group', { ascending: true });

    if (!error && data && data.length > 0) {
      const assets: SyncedVisualAsset[] = data.map((row: Record<string, unknown>) => ({
        assetKey: String(row.asset_key),
        assetGroup: row.asset_group as SyncedVisualAsset['assetGroup'],
        homeCardId: row.home_card_id ? String(row.home_card_id) : null,
        categorySlug: row.category_slug ? String(row.category_slug) : null,
        destinationSlug: row.destination_slug ? String(row.destination_slug) : null,
        storageBucket: MARKETPLACE_ASSETS_BUCKET,
        storagePath: String(row.storage_path),
        publicUrl: String(row.public_url),
        mimeType: String(row.mime_type || 'image/jpeg'),
        fileSizeBytes: Number(row.file_size_bytes || 0),
        altEn: String(row.alt_en || ''),
        altFr: String(row.alt_fr || ''),
      }));
      const byKey = Object.fromEntries(assets.map((a) => [a.assetKey, a]));
      return { bucket: MARKETPLACE_ASSETS_BUCKET, source: 'supabase-db', assets, byKey };
    }

    const localAssets = resolveLocalAssetFiles(rootDir);
    if (localAssets.length > 0) {
      const assets: SyncedVisualAsset[] = localAssets.map((item) => {
        const storagePath = `${item.spec.storageFolder}/${item.fileName}`;
        const { data: pub } = serviceClient.storage.from(MARKETPLACE_ASSETS_BUCKET).getPublicUrl(storagePath);
        return {
          assetKey: item.spec.assetKey,
          assetGroup: item.spec.assetGroup,
          homeCardId: item.spec.homeCardId,
          categorySlug: item.spec.categorySlug,
          destinationSlug: item.spec.destinationSlug,
          storageBucket: MARKETPLACE_ASSETS_BUCKET,
          storagePath,
          publicUrl: pub.publicUrl,
          mimeType: 'image/jpeg',
          fileSizeBytes: item.sizeBytes,
          altEn: item.spec.altEn,
          altFr: item.spec.altFr,
        };
      });
      const byKey = Object.fromEntries(assets.map((a) => [a.assetKey, a]));
      return { bucket: MARKETPLACE_ASSETS_BUCKET, source: 'supabase-storage', assets, byKey };
    }
  }

  return {
    bucket: MARKETPLACE_ASSETS_BUCKET,
    source: 'local',
    assets: [],
    byKey: {},
  };
}
