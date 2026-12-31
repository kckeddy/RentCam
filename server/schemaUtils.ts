import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

export const FRIENDLY_SCHEMA_PENDING_MESSAGE =
  'Supabase database tables (public.profiles, public.properties, etc.) are not initialized yet. Run supabase/RENTCAM_COMPLETE_SCHEMA.sql in your Supabase SQL Editor.';

export function isMissingSchemaTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof record.code === 'string' ? record.code : '';
  const text = [record.message, record.details, record.hint]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');

  if (code === '42703' || code === 'PGRST204') return false;
  if (code === 'PGRST205' || code === '42P01') return true;
  if (/could not find the .* column|column .* does not exist/i.test(text)) return false;
  return /could not find the table|schema cache|relation .* does not exist/i.test(text);
}

export const EXTENDED_LOCATION_COLUMNS = ['division', 'subdivision', 'street_name'] as const;

export function isMissingSchemaColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof record.code === 'string' ? record.code : '';
  const text = [record.message, record.details, record.hint]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');

  if (code === '42703' || code === 'PGRST204') return true;
  return /could not find the .* column|column .* does not exist/i.test(text);
}

export function stripExtendedLocationColumns<T extends Record<string, unknown>>(obj: T): T {
  const next: Record<string, unknown> = { ...obj };
  for (const col of EXTENDED_LOCATION_COLUMNS) {
    delete next[col];
  }
  return next as T;
}

export type OptionalSchemaFeatureKey = 'properties_location_0023' | 'property_locations_0023';

const MISSING_FEATURE_TTL_MS = 5 * 60 * 1000;
const missingSchemaFeatures = new Map<OptionalSchemaFeatureKey, number>();

export function isSchemaFeatureAvailable(key: OptionalSchemaFeatureKey, now = Date.now()): boolean {
  const markedAt = missingSchemaFeatures.get(key);
  if (markedAt === undefined) return true;
  if (now - markedAt >= MISSING_FEATURE_TTL_MS) {
    missingSchemaFeatures.delete(key);
    return true;
  }
  return false;
}

export function markSchemaFeatureMissing(key: OptionalSchemaFeatureKey, now = Date.now()): void {
  missingSchemaFeatures.set(key, now);
}

export function resetSchemaFeatureCache(): void {
  missingSchemaFeatures.clear();
}

/**
 * Ensures an authenticated Supabase Auth user has matching rows in public.profiles,
 * public.user_roles, and public.user_preferences (for example, if they registered
 * before the database schema migrations were executed).
 */
export async function ensureUserProfileExists(
  serviceClient: SupabaseClient,
  authUser: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown> | null;
  },
): Promise<{ ok: boolean; schemaPending?: boolean; error?: string }> {
  const { data: cmRow, error: countryErr } = await serviceClient
    .from('countries')
    .select('id')
    .eq('iso_code', 'CM')
    .maybeSingle();

  if (countryErr) {
    if (isMissingSchemaTableError(countryErr)) {
      return { ok: false, schemaPending: true, error: FRIENDLY_SCHEMA_PENDING_MESSAGE };
    }
    return { ok: false, error: countryErr.message };
  }

  if (!cmRow?.id) {
    return { ok: false, schemaPending: true, error: FRIENDLY_SCHEMA_PENDING_MESSAGE };
  }

  const meta = authUser.user_metadata ?? {};
  const rawName = typeof meta.full_name === 'string' ? meta.full_name.trim().slice(0, 120) : '';
  const rawLang = meta.preferred_language === 'fr' ? 'fr' : 'en';
  const email = (authUser.email ?? `${authUser.id}@member.rentcam.local`).trim();

  const { error: profileUpsertErr } = await serviceClient.from('profiles').upsert(
    {
      id: authUser.id,
      email,
      full_name: rawName,
      country_id: cmRow.id,
      preferred_language: rawLang,
      primary_account_category: 'regular_user',
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );

  if (profileUpsertErr) {
    if (isMissingSchemaTableError(profileUpsertErr)) {
      return { ok: false, schemaPending: true, error: FRIENDLY_SCHEMA_PENDING_MESSAGE };
    }
    return { ok: false, error: profileUpsertErr.message };
  }

  await Promise.all([
    serviceClient.from('user_roles').upsert(
      {
        user_id: authUser.id,
        role: 'regular_user',
        granted_reason: 'Auto-bootstrapped default role',
        is_active: true,
      },
      { onConflict: 'user_id,role', ignoreDuplicates: true },
    ),
    serviceClient.from('user_preferences').upsert(
      {
        user_id: authUser.id,
        preferred_language: rawLang,
        preferred_currency: 'XAF',
      },
      { onConflict: 'user_id', ignoreDuplicates: true },
    ),
  ]);

  return { ok: true };
}

function makeMigrationChunkIdempotent(sql: string): string {
  // Add DROP TRIGGER IF EXISTS before bare CREATE TRIGGER statements
  let result = sql.replace(
    /^(CREATE\s+TRIGGER\s+([a-zA-Z0-9_"]+)\b[\s\S]*?\bON\s+([a-zA-Z0-9_."]+))/gm,
    (match, _full, triggerName: string, tableName: string, offset: number, source: string) => {
      const preceding = source.slice(Math.max(0, offset - 220), offset);
      if (new RegExp(`DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+${triggerName}\\b`, 'i').test(preceding)) {
        return match;
      }
      return `DROP TRIGGER IF EXISTS ${triggerName} ON ${tableName};\n${match}`;
    },
  );

  // Add DROP POLICY IF EXISTS before bare CREATE POLICY statements
  result = result.replace(
    /^(CREATE\s+POLICY\s+"([^"]+)"\s*(?:\r?\n\s*)?ON\s+([a-zA-Z0-9_."]+))/gm,
    (match, _full, policyName: string, tableName: string, offset: number, source: string) => {
      const preceding = source.slice(Math.max(0, offset - 320), offset);
      const escaped = policyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+"${escaped}"`, 'i').test(preceding)) {
        return match;
      }
      return `DROP POLICY IF EXISTS "${policyName}" ON ${tableName};\n${match}`;
    },
  );

  return result;
}

export function buildCompleteSchemaSql(rootDir = process.cwd()): string {
  const migrationsDir = path.resolve(rootDir, 'supabase/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const header = [
    '-- ============================================================================',
    '-- RENTCAM COMPLETE IDEMPOTENT DATABASE SCHEMA (Phases 1 - 8)',
    '-- Generated from supabase/migrations/ (0001 - 0022)',
    '-- Safe to run in Supabase SQL Editor. Includes auth.users backfill + schema reload.',
    '-- ============================================================================',
    '',
  ].join('\n');

  const body = files
    .map((file) => {
      const raw = fs.readFileSync(path.join(migrationsDir, file), 'utf8').trim();
      return `-- >>> BEGIN ${file}\n${makeMigrationChunkIdempotent(raw)}\n-- <<< END ${file}`;
    })
    .join('\n\n');

  const footer = `
-- ============================================================================
-- BACKFILL EXISTING AUTH USERS + RELOAD POSTGREST SCHEMA CACHE
-- ============================================================================

WITH cm AS (SELECT id FROM public.countries WHERE iso_code = 'CM' LIMIT 1)
INSERT INTO public.profiles (id, email, full_name, country_id, preferred_language, primary_account_category)
SELECT
  u.id,
  COALESCE(u.email, u.id::TEXT || '@member.rentcam.local'),
  COALESCE(NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''), ''),
  cm.id,
  CASE
    WHEN u.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
    ELSE 'en'::public.supported_language
  END,
  'regular_user'::public.account_category
FROM auth.users u
CROSS JOIN cm
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_reason)
SELECT p.id, 'regular_user'::public.app_role, 'Schema backfill default role'
FROM public.profiles p
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.user_preferences (user_id, preferred_language, preferred_currency)
SELECT p.id, p.preferred_language, 'XAF'
FROM public.profiles p
ON CONFLICT (user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
`;

  return `${header}${body}\n${footer}`;
}

export function readCompleteSchemaSql(rootDir = process.cwd()): string {
  const staticPath = path.resolve(rootDir, 'supabase/RENTCAM_COMPLETE_SCHEMA.sql');
  if (fs.existsSync(staticPath)) {
    return fs.readFileSync(staticPath, 'utf8');
  }
  return buildCompleteSchemaSql(rootDir);
}
