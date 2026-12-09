-- Migration: 202612030020_phase8_messaging_notifications_support.sql
-- Purpose: Phase 8 Real-Time Messaging, Central Notification Centre, Notification Preferences,
-- Private Message Attachments, Email Delivery Logs, Browser Push Subscriptions,
-- Customer Support Tickets, Admin Announcements & Scheduled Reminders.

-- ============================================================================
-- 1. EXTEND PUBLIC.NOTIFICATIONS (CATEGORIES, DEEP LINKS, ARCHIVE & IDEMPOTENCY)
-- ============================================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general'
    CHECK (
      category IN (
        'messages',
        'enquiries',
        'reservations',
        'viewings',
        'offers',
        'listings',
        'verification',
        'reviews',
        'announcements',
        'support',
        'security',
        'general'
      )
    ),
  ADD COLUMN IF NOT EXISTS action_url TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS resource_id UUID,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_idempotency
  ON public.notifications (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_active_feed
  ON public.notifications (user_id, is_read, category, created_at DESC)
  WHERE deleted_at IS NULL AND archived_at IS NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'listing_submitted',
      'listing_approved',
      'listing_published',
      'listing_rejected',
      'listing_corrections_requested',
      'listing_suspended',
      'listing_expiring_soon',
      'listing_expired',
      'listing_under_offer',
      'listing_marked_sold',
      'listing_moderation_update',
      'enquiry_received',
      'reservation_requested',
      'reservation_accepted',
      'reservation_rejected',
      'reservation_confirmed',
      'reservation_cancelled',
      'reservation_expired',
      'reservation_completed',
      'reservation_checkin_reminder',
      'reservation_checkout_reminder',
      'reservation_request_expiring',
      'reservation_hold_expiring',
      'message_received',
      'message_reported',
      'viewing_requested',
      'viewing_accepted',
      'viewing_rejected',
      'viewing_rescheduled',
      'viewing_confirmed',
      'viewing_cancelled',
      'viewing_reminder',
      'offer_received',
      'offer_accepted',
      'offer_rejected',
      'offer_countered',
      'offer_withdrawn',
      'offer_expired',
      'property_reported',
      'identity_verification_submitted',
      'identity_verification_under_review',
      'identity_verification_approved',
      'identity_verification_rejected',
      'identity_verification_more_info',
      'agency_verification_submitted',
      'agency_verification_approved',
      'agency_verification_rejected',
      'agency_verification_more_info',
      'property_verification_submitted',
      'property_verification_approved',
      'property_verification_rejected',
      'property_verification_more_info',
      'review_received',
      'review_response_received',
      'review_moderated',
      'trust_report_resolved',
      'admin_announcement',
      'support_ticket_created',
      'support_ticket_updated',
      'support_ticket_replied',
      'action_required_reminder',
      'account_registered',
      'account_security_alert'
    )
  );

-- Backfill category for any historical notification rows
UPDATE public.notifications
SET category = CASE
  WHEN type = 'message_received' THEN 'messages'
  WHEN type = 'enquiry_received' THEN 'enquiries'
  WHEN type LIKE 'reservation_%' THEN 'reservations'
  WHEN type LIKE 'viewing_%' THEN 'viewings'
  WHEN type LIKE 'offer_%' THEN 'offers'
  WHEN type LIKE 'listing_%' OR type = 'property_reported' THEN 'listings'
  WHEN type LIKE '%_verification_%' THEN 'verification'
  WHEN type LIKE 'review_%' THEN 'reviews'
  WHEN type = 'admin_announcement' THEN 'announcements'
  WHEN type LIKE 'support_ticket_%' THEN 'support'
  WHEN type LIKE 'account_%' THEN 'security'
  ELSE 'general'
END
WHERE category = 'general';

-- ============================================================================
-- 2. EXTEND CONVERSATIONS, CONVERSATION PARTICIPANTS & MESSAGES + ATTACHMENTS
-- ============================================================================

ALTER TABLE public.conversations
  ALTER COLUMN property_id DROP NOT NULL,
  ALTER COLUMN seller_user_id DROP NOT NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'conversations'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%buyer_user_id%'
  LOOP
    EXECUTE format('ALTER TABLE public.conversations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.conversations
  ADD CONSTRAINT conversations_distinct_participants_check
  CHECK (seller_user_id IS NULL OR buyer_user_id <> seller_user_id);

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS conversation_type TEXT NOT NULL DEFAULT 'property_enquiry'
    CHECK (
      conversation_type IN (
        'property_enquiry',
        'property_purchase',
        'rental_enquiry',
        'guesthouse_reservation',
        'agency_communication',
        'general_support'
      )
    ),
  ADD COLUMN IF NOT EXISTS guesthouse_id UUID REFERENCES public.guesthouses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS purchase_offer_id UUID REFERENCES public.purchase_offers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS viewing_appointment_id UUID REFERENCES public.viewing_appointments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS context_metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_reservation_unique
  ON public.conversations (reservation_id, buyer_user_id)
  WHERE deleted_at IS NULL AND reservation_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_agency_direct_unique
  ON public.conversations (agency_id, buyer_user_id)
  WHERE deleted_at IS NULL AND property_id IS NULL AND reservation_id IS NULL AND conversation_type = 'agency_communication' AND agency_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  participant_role TEXT NOT NULL DEFAULT 'buyer'
    CHECK (participant_role IN ('buyer', 'seller', 'agency_rep', 'guest', 'operator', 'support_agent', 'admin')),
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_read_at TIMESTAMPTZ,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conversation_participants_user
  ON public.conversation_participants (user_id, is_archived, updated_at DESC);

CREATE TRIGGER trg_conversation_participants_updated_at
  BEFORE UPDATE ON public.conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Backfill existing conversations into conversation_participants
INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, unread_count)
SELECT c.id, c.buyer_user_id, 'buyer', c.buyer_unread_count
FROM public.conversations c
WHERE c.deleted_at IS NULL
ON CONFLICT (conversation_id, user_id) DO NOTHING;

INSERT INTO public.conversation_participants (conversation_id, user_id, participant_role, unread_count)
SELECT c.id, c.seller_user_id, CASE WHEN c.agency_id IS NOT NULL THEN 'agency_rep' ELSE 'seller' END, c.seller_unread_count
FROM public.conversations c
WHERE c.deleted_at IS NULL AND c.seller_user_id IS NOT NULL
ON CONFLICT (conversation_id, user_id) DO NOTHING;

-- Extend conversation_messages
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'conversation_messages'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%sender_role%'
  LOOP
    EXECUTE format('ALTER TABLE public.conversation_messages DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.conversation_messages
  ADD CONSTRAINT conversation_messages_sender_role_check
  CHECK (sender_role IN ('buyer', 'seller', 'agency', 'admin', 'guest', 'operator', 'support_agent', 'user'));

ALTER TABLE public.conversation_messages
  ADD COLUMN IF NOT EXISTS delivery_status TEXT NOT NULL DEFAULT 'sent'
    CHECK (delivery_status IN ('sent', 'delivered', 'read')),
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS edit_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delete_policy_reason TEXT,
  ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reply_to_message_id UUID REFERENCES public.conversation_messages(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.conversation_messages(id) ON DELETE CASCADE,
  uploader_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'message-attachments' CHECK (storage_bucket = 'message-attachments'),
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_message_attachments_conversation
  ON public.message_attachments (conversation_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_message_attachments_message
  ON public.message_attachments (message_id)
  WHERE message_id IS NOT NULL AND deleted_at IS NULL;

-- Strictly PRIVATE bucket for message attachments (images & safe docs only, never public)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-attachments',
  'message-attachments',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];

-- ============================================================================
-- 3. NOTIFICATION PREFERENCES, PUSH SUBSCRIPTIONS & EMAIL DELIVERY LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  new_messages BOOLEAN NOT NULL DEFAULT TRUE,
  reservation_updates BOOLEAN NOT NULL DEFAULT TRUE,
  viewing_appointments BOOLEAN NOT NULL DEFAULT TRUE,
  purchase_offers BOOLEAN NOT NULL DEFAULT TRUE,
  property_activity BOOLEAN NOT NULL DEFAULT TRUE,
  verification_updates BOOLEAN NOT NULL DEFAULT TRUE,
  support_updates BOOLEAN NOT NULL DEFAULT TRUE,
  marketing_announcements BOOLEAN NOT NULL DEFAULT FALSE,
  marketing_consent_at TIMESTAMPTZ,
  marketing_consent_source TEXT,
  preferred_timezone TEXT NOT NULL DEFAULT 'Africa/Douala',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  user_agent TEXT,
  device_label TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count SMALLINT NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  last_sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON public.push_subscriptions (user_id, is_active);

CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.email_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_message_id TEXT,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped_unconfigured', 'skipped_preference')),
  attempt_count SMALLINT NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_recipient
  ON public.email_delivery_logs (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status
  ON public.email_delivery_logs (status, created_at DESC);

CREATE TRIGGER trg_email_delivery_logs_updated_at
  BEFORE UPDATE ON public.email_delivery_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. CUSTOMER SUPPORT CENTRE TICKETS & PRIVATE CONVERSATION THREADS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('account', 'listing', 'reservation', 'payment_readiness', 'safety_report', 'verification', 'technical', 'other')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED')),
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) >= 3 AND char_length(subject) <= 180),
  description TEXT NOT NULL CHECK (char_length(trim(description)) >= 10 AND char_length(description) <= 4000),
  property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  assigned_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_reply_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user
  ON public.support_tickets (user_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_support_tickets_status
  ON public.support_tickets (status, priority, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_support_tickets_updated_at
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.support_ticket_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL DEFAULT 'user'
    CHECK (sender_role IN ('user', 'support_agent', 'admin')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) >= 1 AND char_length(body) <= 4000),
  is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket
  ON public.support_ticket_messages (ticket_id, created_at ASC);

CREATE TRIGGER trg_support_ticket_messages_updated_at
  BEFORE UPDATE ON public.support_ticket_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. ADMINISTRATIVE ANNOUNCEMENTS & SCHEDULED REMINDER LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_en TEXT NOT NULL CHECK (char_length(trim(title_en)) >= 3 AND char_length(title_en) <= 180),
  title_fr TEXT NOT NULL CHECK (char_length(trim(title_fr)) >= 3 AND char_length(title_fr) <= 180),
  body_en TEXT NOT NULL CHECK (char_length(trim(body_en)) >= 5 AND char_length(body_en) <= 4000),
  body_fr TEXT NOT NULL CHECK (char_length(trim(body_fr)) >= 5 AND char_length(body_fr) <= 4000),
  target_audience TEXT NOT NULL DEFAULT 'all_users'
    CHECK (target_audience IN ('all_users', 'property_owners', 'tenants_buyers', 'agencies', 'guesthouse_operators')),
  is_marketing BOOLEAN NOT NULL DEFAULT FALSE,
  is_essential_notice BOOLEAN NOT NULL DEFAULT FALSE,
  action_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'published', 'cancelled')),
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  published_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recipients_notified_count INTEGER NOT NULL DEFAULT 0 CHECK (recipients_notified_count >= 0),
  emails_queued_count INTEGER NOT NULL DEFAULT 0 CHECK (emails_queued_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_announcements_status_schedule
  ON public.admin_announcements (status, scheduled_for ASC, published_at DESC);

CREATE TRIGGER trg_admin_announcements_updated_at
  BEFORE UPDATE ON public.admin_announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.admin_announcement_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id UUID NOT NULL REFERENCES public.admin_announcements(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.scheduled_reminder_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_key TEXT NOT NULL UNIQUE,
  reminder_type TEXT NOT NULL,
  target_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  scheduled_for TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'skipped_preference', 'failed')),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB
);

CREATE INDEX IF NOT EXISTS idx_scheduled_reminder_logs_type
  ON public.scheduled_reminder_logs (reminder_type, dispatched_at DESC);
