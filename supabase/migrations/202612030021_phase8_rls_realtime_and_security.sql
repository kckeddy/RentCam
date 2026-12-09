-- Migration: 202612030021_phase8_rls_realtime_and_security.sql
-- Purpose: Phase 8 Strict Row-Level Security Policies, Conversation Participation Guard,
-- Private Message Attachment Storage Rules & Idempotent Supabase Realtime Publication.

-- ============================================================================
-- 1. SECURITY DEFINER PARTICIPANT HELPER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversations c
    WHERE c.id = p_conversation_id
      AND c.deleted_at IS NULL
      AND (
        c.buyer_user_id = p_user_id
        OR c.seller_user_id = p_user_id
        OR c.assigned_agent_user_id = p_user_id
        OR (c.agency_id IS NOT NULL AND public.is_agency_member(c.agency_id, p_user_id))
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
  );
$$;

-- ============================================================================
-- 2. ENABLE ROW LEVEL SECURITY ON ALL PHASE 8 TABLES
-- ============================================================================

ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_announcement_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_reminder_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 3. CONVERSATIONS & PARTICIPANTS POLICIES (REPLACES PROPERTY-ONLY INSERT CHECK)
-- ============================================================================

DROP POLICY IF EXISTS "Participants read conversations" ON public.conversations;
CREATE POLICY "Participants read conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Buyers initiate conversations on visible listings" ON public.conversations;
CREATE POLICY "Authenticated initiate authorized conversations" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = auth.uid()
    AND (seller_user_id IS NULL OR buyer_user_id <> seller_user_id)
    AND (
      property_id IS NULL
      OR public.is_property_publicly_visible(property_id)
      OR EXISTS (
        SELECT 1 FROM public.reservations r
        WHERE r.id = reservation_id AND r.guest_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Participants update conversations" ON public.conversations;
CREATE POLICY "Participants update conversations" ON public.conversations
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(id, auth.uid())
      OR (conversation_type = 'general_support' AND public.is_admin(auth.uid()))
    )
  );

-- Conversation participants
CREATE POLICY "Users read own conversation participant rows" ON public.conversation_participants
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_conversation_participant(conversation_id, auth.uid())
  );

CREATE POLICY "Users update own participant preferences" ON public.conversation_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Conversation messages & private attachments
DROP POLICY IF EXISTS "Participants read conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants read conversation messages" ON public.conversation_messages
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_conversation_participant(conversation_id, auth.uid())
      OR (
        is_flagged = TRUE AND public.is_admin(auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Participants send conversation messages" ON public.conversation_messages;
CREATE POLICY "Participants send conversation messages" ON public.conversation_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "Participants mark conversation messages read" ON public.conversation_messages;
CREATE POLICY "Participants update or mark messages read" ON public.conversation_messages
  FOR UPDATE TO authenticated
  USING (
    public.is_conversation_participant(conversation_id, auth.uid())
  );

CREATE POLICY "Participants read message attachments" ON public.message_attachments
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

CREATE POLICY "Participants attach files in own conversations" ON public.message_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploader_user_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

-- Strictly PRIVATE message-attachments storage bucket policies (never anon, participant only)
CREATE POLICY "Participants read private message attachments storage"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'message-attachments'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND public.is_conversation_participant(((storage.foldername(name))[1])::UUID, auth.uid())
);

CREATE POLICY "Participants upload private message attachments storage"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND array_length(storage.foldername(name), 1) >= 2
  AND (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND (storage.foldername(name))[2] = auth.uid()::TEXT
  AND public.is_conversation_participant(((storage.foldername(name))[1])::UUID, auth.uid())
);

-- ============================================================================
-- 4. NOTIFICATIONS, PREFERENCES, PUSH SUBSCRIPTIONS & EMAIL LOGS RLS
-- ============================================================================

CREATE POLICY "Users manage own notification preferences" ON public.notification_preferences
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users manage own push subscriptions" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users read own email delivery status and admins audit" ON public.email_delivery_logs
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid() OR public.is_admin(auth.uid()));

-- Users can also delete/archive their own notifications cleanly
DROP POLICY IF EXISTS "Users delete own notifications" ON public.notifications;
CREATE POLICY "Users delete own notifications" ON public.notifications
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ============================================================================
-- 5. SUPPORT TICKETS, ANNOUNCEMENTS & REMINDER LOGS RLS
-- ============================================================================

CREATE POLICY "Users read own support tickets or admins read all" ON public.support_tickets
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (user_id = auth.uid() OR public.is_admin(auth.uid()))
  );

CREATE POLICY "Users create own support tickets" ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'OPEN');

CREATE POLICY "Admins update support tickets or owners close" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Ticket owners and admins read non-internal ticket messages" ON public.support_ticket_messages
  FOR SELECT TO authenticated
  USING (
    (is_internal_note = FALSE OR public.is_admin(auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id
        AND t.deleted_at IS NULL
        AND (t.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

CREATE POLICY "Ticket owners and admins post ticket replies" ON public.support_ticket_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = auth.uid()
    AND (is_internal_note = FALSE OR public.is_admin(auth.uid()))
    AND EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = ticket_id
        AND t.deleted_at IS NULL
        AND (t.user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

CREATE POLICY "Authenticated read published announcements" ON public.admin_announcements
  FOR SELECT TO authenticated
  USING (
    status = 'published' OR public.is_admin(auth.uid())
  );

CREATE POLICY "Admins manage announcements" ON public.admin_announcements
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Users read own announcement delivery" ON public.admin_announcement_deliveries
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Admins view scheduled reminder logs" ON public.scheduled_reminder_logs
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- ============================================================================
-- 6. ENABLE SUPABASE REALTIME FOR MESSAGING & NOTIFICATIONS (IDEMPOTENT)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
