import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readAllMigrations(): string {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  return files.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).join('\n');
}

describe('PostgreSQL Migrations & RLS Security Audit', () => {
  const sql = readAllMigrations();

  const requiredPhase1Tables = [
    'profiles',
    'user_roles',
    'agencies',
    'agency_members',
    'user_preferences',
    'countries',
    'regions',
    'cities',
    'audit_logs',
  ];

  const requiredFutureTables = [
    'properties',
    'property_categories',
    'property_media',
    'listing_moderations',
    'guesthouses',
    'room_types',
    'reservations',
    'messages',
    'enquiries',
    'reviews',
    'payments',
    'subscriptions',
    'location_audit_events',
    'marketplace_visual_assets',
  ];

  const requiredPhase7Tables = [
    'country_verification_rules',
    'data_retention_policies',
    'identity_verification_applications',
    'agency_verification_applications',
    'property_verification_requests',
    'verification_documents',
    'verification_document_access_logs',
    'review_responses',
    'review_edit_history',
    'verified_review_eligibilities',
    'trust_reports',
    'moderation_actions',
  ];

  const requiredPhase8Tables = [
    'conversation_participants',
    'message_attachments',
    'notification_preferences',
    'push_subscriptions',
    'email_delivery_logs',
    'support_tickets',
    'support_ticket_messages',
    'admin_announcements',
    'admin_announcement_deliveries',
    'scheduled_reminder_logs',
  ];

  it('creates all Phase 1–8 tables and enables Row Level Security on every one', () => {
    for (const table of [
      ...requiredPhase1Tables,
      ...requiredFutureTables,
      ...requiredPhase7Tables,
      ...requiredPhase8Tables,
    ]) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i'));
      expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, 'i'));
    }
  });

  it('never uses floating-point types for monetary values', () => {
    const sqlWithoutComments = sql.replace(/--.*$/gm, '');
    expect(sqlWithoutComments).not.toMatch(/\b(FLOAT|REAL|DOUBLE PRECISION)\b/i);
    expect(sqlWithoutComments).toMatch(/price_minor_units BIGINT/i);
    expect(sqlWithoutComments).toMatch(/amount_minor_units BIGINT/i);
  });

  it('seeds Cameroon launch market and XAF default currency', () => {
    expect(sql).toContain("'XAF'");
    expect(sql).toContain("'CM'");
    expect(sql).toContain("'Yaounde'");
    expect(sql).toContain("'Douala'");
  });

  it('enforces server-only admin role assignment and profile column guard', () => {
    expect(sql).toContain('guard_profile_sensitive_columns');
    expect(sql).toContain('adopt_account_category');
    expect(sql).toContain('security.privilege_escalation_attempt');
  });

  it('enforces Phase 7 anti-self-verification guards, private bucket, and reputation RPC', () => {
    expect(sql).toContain("'verification-documents'");
    expect(sql).toContain('guard_identity_application_columns');
    expect(sql).toContain('guard_agency_application_columns');
    expect(sql).toContain('guard_property_verification_columns');
    expect(sql).toContain('get_public_reputation_summary');
  });

  it('includes Phase 6 geospatial privacy columns, spatial indexes, and RPC functions', () => {
    expect(sql).toContain('location_precision');
    expect(sql).toContain('location_visibility');
    expect(sql).toContain('coordinate_status');
    expect(sql).toContain('idx_properties_lat_lng');
    expect(sql).toContain('haversine_distance_km');
    expect(sql).toContain('public_property_coordinates');
    expect(sql).toContain('search_properties_geo');
  });

  it('enforces Phase 8 private message attachments bucket, participant guard, and Realtime publication', () => {
    expect(sql).toContain("'message-attachments'");
    expect(sql).toContain('is_conversation_participant');
    expect(sql).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_messages');
    expect(sql).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications');
  });

  it('provides a combined idempotent RENTCAM_COMPLETE_SCHEMA.sql script with schema cache reload', () => {
    const completePath = path.resolve(process.cwd(), 'supabase/RENTCAM_COMPLETE_SCHEMA.sql');
    expect(fs.existsSync(completePath)).toBe(true);
    const completeSql = fs.readFileSync(completePath, 'utf8');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.profiles');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.location_audit_events');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.identity_verification_applications');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.trust_reports');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.support_tickets');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.notification_preferences');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.admin_announcements');
    expect(completeSql).toContain('CREATE TABLE IF NOT EXISTS public.marketplace_visual_assets');
    expect(completeSql).toContain("'marketplace-assets'");
    expect(completeSql).toContain("'message-attachments'");
    expect(completeSql).toContain('search_properties_geo');
    expect(completeSql).toContain('get_public_reputation_summary');
    expect(completeSql).toContain('DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles');
    expect(completeSql).toContain('DROP POLICY IF EXISTS "Users read own profile" ON public.profiles');
    expect(completeSql).toContain('DROP POLICY IF EXISTS "Admins manage announcements" ON public.admin_announcements');
    expect(completeSql).toContain('CREATE OR REPLACE FUNCTION public.is_active_account');
    expect(completeSql).toContain('REVOKE ALL ON FUNCTION public.create_reservation_atomic');
    expect(completeSql).toContain('guard_support_ticket_client_columns');
    expect(completeSql).toContain('FROM auth.users u');
    expect(completeSql).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it('includes Pre-Phase 9 security audit hardening for active accounts, RPC privileges, and storage UUID checks', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_active_account');
    expect(sql).toContain('AND p.is_suspended = FALSE');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.expire_stale_reservation_holds() FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.create_reservation_atomic(');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.transition_reservation_status(');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.submit_or_respond_offer_atomic(');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(');
    expect(sql).toContain('guard_support_ticket_client_columns');
  });
});
