-- Migration: 202611260006_storage_buckets_and_policies.sql
-- Purpose: Configure private/scoped Supabase Storage buckets for profile avatars and agency logos.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', FALSE, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('agency-assets', 'agency-assets', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Users may read/upload/update only within their own user-ID folder: avatars/{auth.uid()}/*
CREATE POLICY "Users access own avatar folder"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
)
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

-- Agency admins may manage assets within agency-assets/{agency_id}/*
CREATE POLICY "Agency admins manage agency assets"
ON storage.objects FOR ALL TO authenticated
USING (
  bucket_id = 'agency-assets'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
)
WITH CHECK (
  bucket_id = 'agency-assets'
  AND public.is_agency_admin(((storage.foldername(name))[1])::UUID, auth.uid())
);
