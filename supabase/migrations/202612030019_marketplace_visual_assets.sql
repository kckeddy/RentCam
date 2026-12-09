-- Migration: 202612030019_marketplace_visual_assets.sql
-- Purpose: Store RENTCAM generated marketplace photography in Supabase Storage
-- ('marketplace-assets' public bucket) and catalog metadata in public.marketplace_visual_assets
-- plus public.property_categories.cover_image_url.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketplace-assets',
  'marketplace-assets',
  TRUE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = TRUE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

CREATE TABLE IF NOT EXISTS public.marketplace_visual_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_key TEXT NOT NULL UNIQUE,
  asset_group TEXT NOT NULL CHECK (asset_group IN ('brand', 'onboarding', 'category', 'sector', 'destination')),
  home_card_id TEXT,
  category_slug TEXT REFERENCES public.property_categories(slug) ON DELETE SET NULL,
  destination_slug TEXT,
  storage_bucket TEXT NOT NULL DEFAULT 'marketplace-assets' CHECK (storage_bucket = 'marketplace-assets'),
  storage_path TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  alt_en TEXT NOT NULL,
  alt_fr TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_visual_assets_group
  ON public.marketplace_visual_assets (asset_group, asset_key);

CREATE TRIGGER trg_marketplace_visual_assets_updated_at
  BEFORE UPDATE ON public.marketplace_visual_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.property_categories
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

ALTER TABLE public.marketplace_visual_assets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read marketplace visual assets"
  ON public.marketplace_visual_assets FOR SELECT
  USING (TRUE);

CREATE POLICY "Admins manage marketplace visual assets"
  ON public.marketplace_visual_assets FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Public read marketplace assets storage"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'marketplace-assets');
