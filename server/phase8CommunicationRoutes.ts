import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppRole, CurrencyCode } from '../shared/types/domain';
import type {
  AdminAnnouncementRecord,
  AnnouncementAudience,
  ConversationType,
  MessageAttachmentRecord,
  NotificationCategory,
  NotificationRecord,
  RichConversationMessageRecord,
  RichConversationRecord,
  SupportTicketCategory,
  SupportTicketMessageRecord,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
} from '../shared/types/communication';
import {
  adminUpdateSupportTicketSchema,
  buildNotificationActionUrl,
  CAMEROON_SUPPORT_FAQS,
  canEditMessage,
  canSoftDeleteMessage,
  createAnnouncementSchema,
  createSupportTicketSchema,
  editMessageSchema,
  mapNotificationTypeToCategory,
  MESSAGE_EDIT_WINDOW_MINUTES,
  registerPushSubscriptionSchema,
  replySupportTicketSchema,
  reportMessageSchema,
  sendRichMessageSchema,
  startOrGetConversationSchema,
  updateNotificationPreferencesSchema,
  uploadMessageAttachmentSchema,
  validateMessageAttachmentFile,
} from '../shared/validation/communication';
import { hasAdminAccess } from '../shared/security/rbac';
import {
  dispatchPlatformNotification,
  getEmailProviderStatus,
  getPushProviderStatus,
  getUserNotificationPreferences,
} from './notificationService';
import {
  publishAnnouncementToAudience,
  runScheduledCommunicationTasks,
} from './reminderScheduler';
import { FRIENDLY_SCHEMA_PENDING_MESSAGE, isMissingSchemaTableError } from './schemaUtils';

interface AuthReq extends Request {
  authUserId?: string;
  authUserEmail?: string;
  authRoles?: AppRole[];
  schemaPending?: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstRel<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

async function getUserAgencyIds(serviceClient: SupabaseClient, userId: string): Promise<string[]> {
  const { data } = await serviceClient
    .from('agency_members')
    .select('agency_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);
  return (data ?? []).map((r) => String((r as { agency_id: string }).agency_id));
}

async function isUserParticipantInConversation(
  serviceClient: SupabaseClient,
  conv: Record<string, unknown>,
  userId: string,
  roles: AppRole[] = [],
): Promise<boolean> {
  if (
    conv.buyer_user_id === userId ||
    conv.seller_user_id === userId ||
    conv.assigned_agent_user_id === userId
  ) {
    return true;
  }

  if (conv.conversation_type === 'general_support' && hasAdminAccess(roles)) {
    return true;
  }

  if (conv.agency_id) {
    const agencyIds = await getUserAgencyIds(serviceClient, userId);
    if (agencyIds.includes(String(conv.agency_id))) return true;
  }

  const { data: part } = await serviceClient
    .from('conversation_participants')
    .select('id')
    .eq('conversation_id', String(conv.id))
    .eq('user_id', userId)
    .maybeSingle();

  return Boolean(part?.id);
}

async function ensureParticipantRow(
  serviceClient: SupabaseClient,
  conversationId: string,
  userId: string,
  participantRole: 'buyer' | 'seller' | 'agency_rep' | 'guest' | 'operator' | 'support_agent' | 'admin',
): Promise<void> {
  await serviceClient
    .from('conversation_participants')
    .upsert(
      {
        conversation_id: conversationId,
        user_id: userId,
        participant_role: participantRole,
      },
      { onConflict: 'conversation_id,user_id', ignoreDuplicates: true },
    )
    .then(() => undefined, () => undefined);
}

function mapNotificationRow(row: Record<string, unknown>): NotificationRecord {
  const type = String(row.type ?? 'general');
  const metadata = (row.metadata as Record<string, unknown> | null) ?? {};
  const category = (row.category as NotificationCategory | undefined) ??
    (metadata.category as NotificationCategory | undefined) ??
    mapNotificationTypeToCategory(type);

  const actionUrl =
    (row.action_url as string | null) ??
    (metadata.actionUrl as string | null) ??
    buildNotificationActionUrl({
      type,
      category,
      resourceType: (row.resource_type as string | null) ?? null,
      resourceId: (row.resource_id as string | null) ?? null,
    });

  return {
    id: String(row.id),
    userId: String(row.user_id),
    type,
    category,
    titleEn: String(row.title_en ?? ''),
    titleFr: String(row.title_fr ?? ''),
    bodyEn: String(row.body_en ?? ''),
    bodyFr: String(row.body_fr ?? ''),
    actionUrl,
    resourceType: (row.resource_type as string | null) ?? null,
    resourceId: (row.resource_id as string | null) ?? null,
    isRead: Boolean(row.is_read),
    readAt: (row.read_at as string | null) ?? null,
    archivedAt: (row.archived_at as string | null) ?? null,
    metadata,
    createdAt: String(row.created_at),
  };
}

export function createPhase8CommunicationRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: AuthReq, res: Response, next: NextFunction) => void;
  requireAdmin: (req: AuthReq, res: Response, next: NextFunction) => void;
}) {
  const router = express.Router();

  // Larger JSON body limit only on message attachment upload route
  router.use('/messages/conversations/:id/attachments', express.json({ limit: '15mb' }));

  // ============================================================================
  // 1. CENTRAL NOTIFICATION CENTRE & PREFERENCES & PUSH SUBSCRIPTIONS
  // ============================================================================

  router.get('/notifications', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ notifications: [], unreadCount: 0, schemaPending: true });
      return;
    }

    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const unreadOnly = req.query.unreadOnly === 'true';
    const includeArchived = req.query.includeArchived === 'true';
    const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    let query = serviceClient
      .from('notifications')
      .select('*')
      .eq('user_id', req.authUserId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (!includeArchived) {
      query = query.is('archived_at', null);
    }
    if (unreadOnly) {
      query = query.eq('is_read', false);
    }
    if (categoryFilter && categoryFilter !== 'all') {
      query = query.eq('category', categoryFilter);
    }

    const [{ data, error }, { count: unreadCount }] = await Promise.all([
      query,
      serviceClient
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', req.authUserId)
        .eq('is_read', false)
        .is('deleted_at', null)
        .is('archived_at', null),
    ]);

    if (error) {
      if (isMissingSchemaTableError(error) || /column .* does not exist/i.test(error.message)) {
        const { data: legacyRows, error: legacyErr } = await serviceClient
          .from('notifications')
          .select('*')
          .eq('user_id', req.authUserId)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (legacyErr) {
          res.json({ notifications: [], unreadCount: 0, schemaPending: true });
          return;
        }
        const mapped = (legacyRows ?? []).map((r) => mapNotificationRow(r as Record<string, unknown>));
        res.json({
          notifications: mapped,
          unreadCount: mapped.filter((n) => !n.isRead).length,
          schemaPending: true,
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      notifications: (data ?? []).map((r) => mapNotificationRow(r as Record<string, unknown>)),
      unreadCount: unreadCount ?? 0,
    });
  });

  router.get('/notifications/unread-count', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { count, error } = await serviceClient
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', req.authUserId)
      .eq('is_read', false)
      .is('deleted_at', null)
      .is('archived_at', null);

    if (error) {
      res.json({ unreadCount: 0 });
      return;
    }
    res.json({ unreadCount: count ?? 0 });
  });

  router.post('/notifications/:id/read', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const notifId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(notifId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notifId)
      .eq('user_id', req.authUserId)
      .select('id')
      .maybeSingle();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ ok: true, id: notifId });
  });

  router.post('/notifications/read-all', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { error } = await serviceClient
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', req.authUserId)
      .eq('is_read', false);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/notifications/:id/archive', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const notifId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(notifId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    const { error } = await serviceClient
      .from('notifications')
      .update({ archived_at: new Date().toISOString(), is_read: true })
      .eq('id', notifId)
      .eq('user_id', req.authUserId);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/notifications/:id', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const notifId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(notifId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    const { error } = await serviceClient
      .from('notifications')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', notifId)
      .eq('user_id', req.authUserId);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/notifications/preferences', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const [preferences, { data: subs }] = await Promise.all([
      getUserNotificationPreferences(serviceClient, req.authUserId),
      serviceClient
        .from('push_subscriptions')
        .select('id, endpoint, device_label, is_active, last_sent_at, created_at')
        .eq('user_id', req.authUserId)
        .eq('is_active', true)
        .order('created_at', { ascending: false }),
    ]);

    res.json({
      preferences,
      emailProvider: getEmailProviderStatus(),
      pushProvider: getPushProviderStatus(),
      pushSubscriptions: (subs ?? []).map((s) => {
        const row = s as Record<string, unknown>;
        return {
          id: String(row.id),
          endpoint: String(row.endpoint),
          deviceLabel: (row.device_label as string | null) ?? null,
          isActive: Boolean(row.is_active),
          lastSentAt: (row.last_sent_at as string | null) ?? null,
          createdAt: String(row.created_at),
        };
      }),
    });
  });

  router.put('/notifications/preferences', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const parsed = updateNotificationPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid preference payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const existing = await getUserNotificationPreferences(serviceClient, req.authUserId);
    const body = parsed.data;
    const nextMarketing = body.marketingAnnouncements ?? existing.marketingAnnouncements;

    const upsertRow = {
      user_id: req.authUserId,
      in_app_enabled: body.inAppEnabled ?? existing.inAppEnabled,
      email_enabled: body.emailEnabled ?? existing.emailEnabled,
      push_enabled: body.pushEnabled ?? existing.pushEnabled,
      new_messages: body.newMessages ?? existing.newMessages,
      reservation_updates: body.reservationUpdates ?? existing.reservationUpdates,
      viewing_appointments: body.viewingAppointments ?? existing.viewingAppointments,
      purchase_offers: body.purchaseOffers ?? existing.purchaseOffers,
      property_activity: body.propertyActivity ?? existing.propertyActivity,
      verification_updates: body.verificationUpdates ?? existing.verificationUpdates,
      support_updates: body.supportUpdates ?? existing.supportUpdates,
      marketing_announcements: nextMarketing,
      marketing_consent_at:
        nextMarketing && !existing.marketingConsentAt
          ? new Date().toISOString()
          : !nextMarketing
            ? null
            : existing.marketingConsentAt,
      marketing_consent_source: nextMarketing
        ? body.marketingConsentSource || existing.marketingConsentSource || 'notification_preferences_ui'
        : null,
      preferred_timezone: body.preferredTimezone ?? existing.preferredTimezone,
    };

    const { error } = await serviceClient
      .from('notification_preferences')
      .upsert(upsertRow, { onConflict: 'user_id' });

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE, schemaPending: true });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    const updated = await getUserNotificationPreferences(serviceClient, req.authUserId);
    res.json({ ok: true, preferences: updated });
  });

  router.post('/push/subscribe', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const parsed = registerPushSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid push subscription.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { endpoint, keys, deviceLabel } = parsed.data;
    const { data, error } = await serviceClient
      .from('push_subscriptions')
      .upsert(
        {
          user_id: req.authUserId,
          endpoint,
          p256dh_key: keys.p256dh,
          auth_key: keys.auth,
          user_agent: (req.headers['user-agent'] ?? '').slice(0, 240) || null,
          device_label: deviceLabel || 'Web Browser',
          is_active: true,
          failure_count: 0,
          last_error: null,
        },
        { onConflict: 'endpoint' },
      )
      .select('id, endpoint, device_label, is_active, created_at')
      .single();

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE, schemaPending: true });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    await serviceClient
      .from('notification_preferences')
      .upsert({ user_id: req.authUserId, push_enabled: true }, { onConflict: 'user_id' })
      .then(() => undefined, () => undefined);

    res.status(201).json({
      ok: true,
      subscription: data,
      pushProvider: getPushProviderStatus(),
    });
  });

  router.post('/push/unsubscribe', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    let query = serviceClient
      .from('push_subscriptions')
      .update({ is_active: false })
      .eq('user_id', req.authUserId);

    if (endpoint) {
      query = query.eq('endpoint', endpoint);
    }

    await query;
    await serviceClient
      .from('notification_preferences')
      .upsert({ user_id: req.authUserId, push_enabled: false }, { onConflict: 'user_id' })
      .then(() => undefined, () => undefined);

    res.json({ ok: true });
  });

  // ============================================================================
  // 2. REAL-TIME MESSAGING CENTRE (ALL CONTEXTS, ATTACHMENTS, EDIT, DELETE, REPORT)
  // ============================================================================

  router.get('/messages/conversations', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const keyword = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const includeArchived = req.query.archived === 'true';

    const agencyIds = await getUserAgencyIds(serviceClient, userId);

    let participantConvIds: string[] = [];
    const { data: partRows, error: partErr } = await serviceClient
      .from('conversation_participants')
      .select('conversation_id, unread_count, is_archived, is_muted')
      .eq('user_id', userId);

    const partByConv = new Map<
      string,
      { unreadCount: number; isArchived: boolean; isMuted: boolean }
    >();
    if (!partErr && partRows) {
      for (const p of partRows) {
        const pr = p as {
          conversation_id: string;
          unread_count: number;
          is_archived: boolean;
          is_muted: boolean;
        };
        participantConvIds.push(pr.conversation_id);
        partByConv.set(pr.conversation_id, {
          unreadCount: Number(pr.unread_count ?? 0),
          isArchived: Boolean(pr.is_archived),
          isMuted: Boolean(pr.is_muted),
        });
      }
    }

    const orParts = [
      `buyer_user_id.eq.${userId}`,
      `seller_user_id.eq.${userId}`,
      `assigned_agent_user_id.eq.${userId}`,
    ];
    if (agencyIds.length > 0) {
      orParts.push(`agency_id.in.(${agencyIds.join(',')})`);
    }
    if (participantConvIds.length > 0) {
      orParts.push(`id.in.(${participantConvIds.join(',')})`);
    }

    let query = serviceClient
      .from('conversations')
      .select(`
        *,
        properties(title, price_minor_units, currency, cities(name_en), property_categories(slug)),
        guesthouses(name),
        reservations(booking_reference),
        buyer:profiles!conversations_buyer_user_id_fkey(id, full_name, verification_status),
        seller:profiles!conversations_seller_user_id_fkey(id, full_name, verification_status),
        agencies(id, name, verification_status)
      `)
      .is('deleted_at', null)
      .order('last_message_at', { ascending: false })
      .limit(100)
      .or(orParts.join(','));

    if (typeFilter && typeFilter !== 'all') {
      query = query.eq('conversation_type', typeFilter);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ conversations: [], schemaPending: true });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    // Fetch cover URLs for attached property_ids cleanly
    const propIds = Array.from(
      new Set((data ?? []).map((r) => (r as { property_id?: string | null }).property_id).filter(Boolean)),
    ) as string[];
    const coverByProp = new Map<string, string>();
    if (propIds.length > 0) {
      const { data: mediaRows } = await serviceClient
        .from('property_media')
        .select('property_id, storage_path, is_cover')
        .in('property_id', propIds)
        .eq('media_type', 'image')
        .order('is_cover', { ascending: false });
      for (const m of mediaRows ?? []) {
        const mr = m as { property_id: string; storage_path: string };
        if (!coverByProp.has(mr.property_id) && mr.storage_path) {
          const { data: signed } = await serviceClient.storage
            .from('property-media')
            .createSignedUrl(mr.storage_path, 3600);
          if (signed?.signedUrl) {
            coverByProp.set(mr.property_id, signed.signedUrl);
          }
        }
      }
    }

    const conversations: RichConversationRecord[] = (data ?? [])
      .map((raw) => {
        const row = raw as Record<string, unknown>;
        const id = String(row.id);
        const propRel = firstRel<{
          title?: string;
          price_minor_units?: number | null;
          currency?: string | null;
          cities?: { name_en?: string } | { name_en?: string }[] | null;
        }>(
          row.properties as {
            title?: string;
            price_minor_units?: number | null;
            currency?: string | null;
            cities?: { name_en?: string } | { name_en?: string }[] | null;
          } | null,
        );
        const cityRel = firstRel(propRel?.cities ?? null);
        const ghRel = firstRel(row.guesthouses as { name?: string } | null);
        const resRel = firstRel(row.reservations as { booking_reference?: string } | null);
        const buyerRel = firstRel(
          row.buyer as { id?: string; full_name?: string; verification_status?: string } | null,
        );
        const sellerRel = firstRel(
          row.seller as { id?: string; full_name?: string; verification_status?: string } | null,
        );
        const agRel = firstRel(
          row.agencies as { id?: string; name?: string; verification_status?: string } | null,
        );

        const isBuyerSide = row.buyer_user_id === userId;
        const partInfo = partByConv.get(id);
        const unreadCount =
          partInfo !== undefined
            ? partInfo.unreadCount
            : isBuyerSide
              ? Number(row.buyer_unread_count ?? 0)
              : Number(row.seller_unread_count ?? 0);

        const counterpartyName = isBuyerSide
          ? agRel?.name || sellerRel?.full_name || (row.conversation_type === 'general_support' ? 'RENTCAM Support' : 'Property Advertiser')
          : buyerRel?.full_name || 'RENTCAM Member';

        const counterpartyVerified = isBuyerSide
          ? sellerRel?.verification_status === 'verified' || agRel?.verification_status === 'verified'
          : buyerRel?.verification_status === 'verified';

        const propId = row.property_id ? String(row.property_id) : null;

        return {
          id,
          conversationType: (row.conversation_type as ConversationType | undefined) ?? 'property_enquiry',
          propertyId: propId,
          propertyTitle: propRel?.title ? String(propRel.title) : null,
          propertyCity: cityRel?.name_en ? String(cityRel.name_en) : null,
          propertyCoverUrl: propId ? coverByProp.get(propId) ?? null : null,
          propertyPriceMinorUnits:
            propRel?.price_minor_units !== undefined && propRel?.price_minor_units !== null
              ? Number(propRel.price_minor_units)
              : null,
          propertyCurrency: ((propRel?.currency as string) || 'XAF') as CurrencyCode,
          guesthouseId: row.guesthouse_id ? String(row.guesthouse_id) : null,
          guesthouseName: ghRel?.name ? String(ghRel.name) : null,
          reservationId: row.reservation_id ? String(row.reservation_id) : null,
          reservationRef: resRel?.booking_reference ? String(resRel.booking_reference) : null,
          purchaseOfferId: row.purchase_offer_id ? String(row.purchase_offer_id) : null,
          viewingAppointmentId: row.viewing_appointment_id
            ? String(row.viewing_appointment_id)
            : null,
          agencyId: row.agency_id ? String(row.agency_id) : null,
          agencyName: agRel?.name ? String(agRel.name) : null,
          buyerUserId: String(row.buyer_user_id),
          buyerName: buyerRel?.full_name ? String(buyerRel.full_name) : 'Member',
          sellerUserId: row.seller_user_id ? String(row.seller_user_id) : null,
          sellerName: sellerRel?.full_name ? String(sellerRel.full_name) : 'Advertiser',
          subject: String(row.subject ?? 'Conversation'),
          status: String(row.status ?? 'open'),
          lastMessageAt: String(row.last_message_at ?? row.created_at),
          lastMessagePreview: row.last_message_preview ? String(row.last_message_preview) : null,
          unreadCount,
          isArchived: partInfo?.isArchived ?? false,
          isMuted: partInfo?.isMuted ?? false,
          counterpartyUserId: isBuyerSide
            ? row.seller_user_id
              ? String(row.seller_user_id)
              : null
            : String(row.buyer_user_id),
          counterpartyName,
          counterpartyVerified,
          createdAt: String(row.created_at),
        };
      })
      .filter((c) => (includeArchived ? true : !c.isArchived))
      .filter((c) => {
        if (!keyword) return true;
        return (
          c.subject.toLowerCase().includes(keyword) ||
          (c.propertyTitle ?? '').toLowerCase().includes(keyword) ||
          (c.guesthouseName ?? '').toLowerCase().includes(keyword) ||
          c.counterpartyName.toLowerCase().includes(keyword) ||
          (c.lastMessagePreview ?? '').toLowerCase().includes(keyword)
        );
      });

    const totalUnread = conversations.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
    res.json({ conversations, totalUnread });
  });

  router.get('/messages/unread-count', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    const userId = req.authUserId;
    const { data: partRows, error: partErr } = await serviceClient
      .from('conversation_participants')
      .select('unread_count, is_archived')
      .eq('user_id', userId);

    if (!partErr && partRows && partRows.length > 0) {
      const unreadCount = partRows.reduce(
        (sum, r) => sum + (r.is_archived ? 0 : Number(r.unread_count ?? 0)),
        0,
      );
      res.json({ unreadCount });
      return;
    }

    const { data: convRows } = await serviceClient
      .from('conversations')
      .select('buyer_user_id, buyer_unread_count, seller_unread_count')
      .is('deleted_at', null)
      .or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`)
      .limit(100);

    const unreadCount = (convRows ?? []).reduce((sum, r) => {
      const isBuyer = r.buyer_user_id === userId;
      return sum + Number(isBuyer ? r.buyer_unread_count ?? 0 : r.seller_unread_count ?? 0);
    }, 0);
    res.json({ unreadCount });
  });

  router.post('/messages/conversations', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const parsed = startOrGetConversationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid conversation request.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const input = parsed.data;
    const userId = req.authUserId;
    let sellerUserId: string | null = input.recipientUserId ?? null;
    let agencyId: string | null = input.agencyId ?? null;
    let assignedAgentUserId: string | null = null;
    let propertyId: string | null = input.propertyId ?? null;
    let guesthouseId: string | null = input.guesthouseId ?? null;
    const reservationId: string | null = input.reservationId ?? null;
    let subject = input.subject?.trim() || '';
    let convType: ConversationType = input.conversationType;

    // Resolve context & prevent duplicates
    if (reservationId) {
      const { data: resRow } = await serviceClient
        .from('reservations')
        .select('id, booking_reference, guest_user_id, guesthouse_id, guesthouses(id, name, operator_user_id, agency_id, property_id)')
        .eq('id', reservationId)
        .maybeSingle();

      if (!resRow) {
        res.status(404).json({ error: 'Reservation not found.' });
        return;
      }
      const gh = firstRel(
        (resRow as Record<string, unknown>).guesthouses as
          | { id: string; name: string; operator_user_id: string; agency_id?: string | null; property_id?: string | null }
          | null,
      );
      if (!gh) {
        res.status(404).json({ error: 'Guesthouse record not found for reservation.' });
        return;
      }
      const resGuestId = String((resRow as { guest_user_id: string }).guest_user_id);
      const userAgencyIds = await getUserAgencyIds(serviceClient, userId);
      const isAuthorized =
        resGuestId === userId ||
        gh.operator_user_id === userId ||
        (gh.agency_id ? userAgencyIds.includes(gh.agency_id) : false);

      if (!isAuthorized) {
        res.status(403).json({ error: 'Forbidden: you are not part of this reservation.' });
        return;
      }

      convType = 'guesthouse_reservation';
      guesthouseId = gh.id;
      propertyId = gh.property_id ?? null;
      agencyId = gh.agency_id ?? null;
      sellerUserId = gh.operator_user_id;
      subject = subject || `${gh.name} (${(resRow as { booking_reference?: string }).booking_reference || 'Reservation'})`;

      // Reuse existing reservation conversation
      const { data: existingResConv } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('reservation_id', reservationId)
        .eq('buyer_user_id', resGuestId)
        .is('deleted_at', null)
        .maybeSingle();

      if (existingResConv) {
        await ensureParticipantRow(serviceClient, String(existingResConv.id), resGuestId, 'guest');
        await ensureParticipantRow(serviceClient, String(existingResConv.id), gh.operator_user_id, 'operator');
        res.json({ conversationId: String(existingResConv.id), conversation: existingResConv, created: false });
        return;
      }
    } else if (propertyId) {
      const { data: prop } = await serviceClient
        .from('properties')
        .select('id, title, owner_user_id, agency_id, assigned_agent_user_id, moderation_status, availability_status, deleted_at, property_categories(slug)')
        .eq('id', propertyId)
        .maybeSingle();

      if (!prop || prop.deleted_at) {
        res.status(404).json({ error: 'Property listing not found.' });
        return;
      }

      const propOwner = String(prop.owner_user_id);
      if (propOwner === userId && !input.recipientUserId) {
        res.status(400).json({ error: 'You cannot start a buyer enquiry with yourself.' });
        return;
      }

      const catRel = firstRel((prop as Record<string, unknown>).property_categories as { slug?: string } | null);
      if (convType === 'property_enquiry') {
        if (catRel?.slug?.includes('buy')) convType = 'property_purchase';
        else if (catRel?.slug?.includes('rent')) convType = 'rental_enquiry';
      }

      sellerUserId = propOwner === userId ? input.recipientUserId ?? propOwner : propOwner;
      agencyId = prop.agency_id ? String(prop.agency_id) : null;
      assignedAgentUserId = prop.assigned_agent_user_id ? String(prop.assigned_agent_user_id) : null;
      subject = subject || String(prop.title);

      const buyerCandidate = propOwner === userId ? String(sellerUserId) : userId;
      const { data: existingPropConv } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('property_id', propertyId)
        .eq('buyer_user_id', buyerCandidate)
        .is('deleted_at', null)
        .maybeSingle();

      if (existingPropConv) {
        res.json({ conversationId: String(existingPropConv.id), conversation: existingPropConv, created: false });
        return;
      }
    } else if (guesthouseId) {
      const { data: gh } = await serviceClient
        .from('guesthouses')
        .select('id, name, operator_user_id, agency_id, property_id')
        .eq('id', guesthouseId)
        .maybeSingle();

      if (!gh) {
        res.status(404).json({ error: 'Guesthouse not found.' });
        return;
      }
      if (gh.operator_user_id === userId) {
        res.status(400).json({ error: 'Cannot message yourself as guest on your own guesthouse.' });
        return;
      }

      convType = 'guesthouse_reservation';
      sellerUserId = String(gh.operator_user_id);
      agencyId = gh.agency_id ? String(gh.agency_id) : null;
      propertyId = gh.property_id ? String(gh.property_id) : null;
      subject = subject || String(gh.name);

      const { data: existingGhConv } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('guesthouse_id', guesthouseId)
        .eq('buyer_user_id', userId)
        .is('deleted_at', null)
        .maybeSingle();

      if (existingGhConv) {
        res.json({ conversationId: String(existingGhConv.id), conversation: existingGhConv, created: false });
        return;
      }
    } else if (agencyId) {
      const { data: ag } = await serviceClient
        .from('agencies')
        .select('id, name, owner_user_id')
        .eq('id', agencyId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!ag) {
        res.status(404).json({ error: 'Agency not found.' });
        return;
      }

      if (ag.owner_user_id === userId) {
        res.status(400).json({ error: 'Cannot start a client thread with your own agency account.' });
        return;
      }

      convType = 'agency_communication';
      sellerUserId = ag.owner_user_id ? String(ag.owner_user_id) : null;
      subject = subject || `Agency Enquiry · ${ag.name}`;

      const { data: existingAgConv } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('agency_id', agencyId)
        .eq('buyer_user_id', userId)
        .eq('conversation_type', 'agency_communication')
        .is('property_id', null)
        .is('reservation_id', null)
        .is('deleted_at', null)
        .maybeSingle();

      if (existingAgConv) {
        res.json({ conversationId: String(existingAgConv.id), conversation: existingAgConv, created: false });
        return;
      }
    } else if (sellerUserId) {
      if (sellerUserId === userId) {
        res.status(400).json({ error: 'You cannot start a conversation with yourself.' });
        return;
      }
      const { data: recipientProfile } = await serviceClient
        .from('profiles')
        .select('id, full_name')
        .eq('id', sellerUserId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!recipientProfile) {
        res.status(404).json({ error: 'Recipient account not found.' });
        return;
      }

      subject = subject || `Direct message · ${recipientProfile.full_name || 'RENTCAM Advertiser'}`;
      const { data: existingDirect } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('buyer_user_id', userId)
        .eq('seller_user_id', sellerUserId)
        .is('property_id', null)
        .is('reservation_id', null)
        .is('deleted_at', null)
        .maybeSingle();

      if (existingDirect) {
        res.json({ conversationId: String(existingDirect.id), conversation: existingDirect, created: false });
        return;
      }
    } else {
      convType = 'general_support';
      sellerUserId = null;
      subject = subject || 'RENTCAM Platform Support';
    }

    const nowIso = new Date().toISOString();
    const initialBody = input.initialMessage?.trim();
    const preview = initialBody ? initialBody.slice(0, 140) : null;

    const { data: createdConv, error: createErr } = await serviceClient
      .from('conversations')
      .insert({
        conversation_type: convType,
        property_id: propertyId,
        guesthouse_id: guesthouseId,
        reservation_id: reservationId,
        purchase_offer_id: input.purchaseOfferId ?? null,
        viewing_appointment_id: input.viewingAppointmentId ?? null,
        buyer_user_id: userId,
        seller_user_id: sellerUserId,
        agency_id: agencyId,
        assigned_agent_user_id: assignedAgentUserId,
        subject: subject || 'RENTCAM Conversation',
        enquiry_type:
          convType === 'property_purchase'
            ? 'purchase'
            : convType === 'rental_enquiry'
              ? 'rental'
              : 'general',
        status: 'open',
        last_message_at: nowIso,
        last_message_preview: preview,
        seller_unread_count: initialBody ? 1 : 0,
      })
      .select('*')
      .single();

    if (createErr || !createdConv) {
      res.status(400).json({ error: createErr?.message ?? 'Unable to create conversation.' });
      return;
    }

    const convId = String(createdConv.id);
    await ensureParticipantRow(
      serviceClient,
      convId,
      userId,
      convType === 'guesthouse_reservation' ? 'guest' : 'buyer',
    );
    if (sellerUserId) {
      await ensureParticipantRow(
        serviceClient,
        convId,
        sellerUserId,
        convType === 'guesthouse_reservation'
          ? 'operator'
          : agencyId
            ? 'agency_rep'
            : 'seller',
      );
    }

    if (initialBody) {
      const editDeadline = new Date(Date.now() + MESSAGE_EDIT_WINDOW_MINUTES * 60 * 1000).toISOString();
      await serviceClient.from('conversation_messages').insert({
        conversation_id: convId,
        sender_user_id: userId,
        sender_role: convType === 'guesthouse_reservation' ? 'guest' : 'buyer',
        body: initialBody,
        delivery_status: 'sent',
        edit_expires_at: editDeadline,
      });

      if (sellerUserId) {
        await serviceClient
          .from('conversation_participants')
          .update({ unread_count: 1 })
          .eq('conversation_id', convId)
          .eq('user_id', sellerUserId);

        await dispatchPlatformNotification(serviceClient, {
          userId: sellerUserId,
          type: 'message_received',
          category: 'messages',
          titleEn: `New message: ${subject}`,
          titleFr: `Nouveau message : ${subject}`,
          bodyEn: initialBody.slice(0, 140),
          bodyFr: initialBody.slice(0, 140),
          resourceType: 'conversation',
          resourceId: convId,
        });
      }
    }

    res.status(201).json({ conversationId: convId, conversation: createdConv, created: true });
  });

  router.get('/messages/conversations/:id/messages', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const convId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const { data: conv } = await serviceClient
      .from('conversations')
      .select('*')
      .eq('id', convId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const allowed = await isUserParticipantInConversation(
      serviceClient,
      conv as Record<string, unknown>,
      req.authUserId,
      req.authRoles ?? [],
    );
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: you are not a participant in this conversation.' });
      return;
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 150);
    const before = typeof req.query.before === 'string' ? req.query.before : null;

    let msgQuery = serviceClient
      .from('conversation_messages')
      .select('*, sender:profiles!conversation_messages_sender_user_id_fkey(full_name)')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (before) {
      msgQuery = msgQuery.lt('created_at', before);
    }

    const [{ data: msgRows, error: msgErr }, { data: attRows }] = await Promise.all([
      msgQuery,
      serviceClient
        .from('message_attachments')
        .select('*')
        .eq('conversation_id', convId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true }),
    ]);

    if (msgErr) {
      res.status(500).json({ error: msgErr.message });
      return;
    }

    const attachmentsByMessage = new Map<string, MessageAttachmentRecord[]>();
    for (const rawAtt of attRows ?? []) {
      const a = rawAtt as Record<string, unknown>;
      const msgId = a.message_id ? String(a.message_id) : '';
      if (!msgId) continue;
      let signedUrl: string | null = null;
      if (a.storage_path) {
        const { data: signed } = await serviceClient.storage
          .from('message-attachments')
          .createSignedUrl(String(a.storage_path), 900);
        signedUrl = signed?.signedUrl ?? null;
      }
      const list = attachmentsByMessage.get(msgId) ?? [];
      list.push({
        id: String(a.id),
        conversationId: convId,
        messageId: msgId,
        uploaderUserId: String(a.uploader_user_id),
        fileName: String(a.file_name),
        mimeType: String(a.mime_type),
        fileSizeBytes: Number(a.file_size_bytes),
        signedUrl,
        createdAt: String(a.created_at),
      });
      attachmentsByMessage.set(msgId, list);
    }

    // Mark incoming unread messages as read for the active participant
    const nowIso = new Date().toISOString();
    await serviceClient
      .from('conversation_messages')
      .update({ is_read: true, read_at: nowIso, delivery_status: 'read' })
      .eq('conversation_id', convId)
      .neq('sender_user_id', req.authUserId)
      .eq('is_read', false);

    await serviceClient
      .from('conversation_participants')
      .update({ unread_count: 0, last_read_at: nowIso })
      .eq('conversation_id', convId)
      .eq('user_id', req.authUserId)
      .then(() => undefined, () => undefined);

    if (conv.buyer_user_id === req.authUserId) {
      await serviceClient.from('conversations').update({ buyer_unread_count: 0 }).eq('id', convId);
    } else {
      await serviceClient.from('conversations').update({ seller_unread_count: 0 }).eq('id', convId);
    }

    const ordered = [...(msgRows ?? [])].reverse();
    const messages: RichConversationMessageRecord[] = ordered.map((raw) => {
      const row = raw as Record<string, unknown>;
      const id = String(row.id);
      const senderRel = firstRel(row.sender as { full_name?: string } | null);
      const isDeleted = Boolean(row.deleted_at);
      return {
        id,
        conversationId: convId,
        senderUserId: String(row.sender_user_id),
        senderName: senderRel?.full_name ? String(senderRel.full_name) : 'Member',
        senderRole: String(row.sender_role ?? 'user'),
        body: isDeleted ? '[Message removed by sender]' : String(row.body ?? ''),
        deliveryStatus: (row.delivery_status as 'sent' | 'delivered' | 'read' | undefined) ??
          (row.is_read ? 'read' : 'sent'),
        isRead: Boolean(row.is_read),
        readAt: (row.read_at as string | null) ?? null,
        editedAt: (row.edited_at as string | null) ?? null,
        editExpiresAt: (row.edit_expires_at as string | null) ?? null,
        isDeleted,
        deletePolicyReason: (row.delete_policy_reason as string | null) ?? null,
        isFlagged: Boolean(row.is_flagged),
        replyToMessageId: (row.reply_to_message_id as string | null) ?? null,
        attachments: isDeleted ? [] : attachmentsByMessage.get(id) ?? [],
        createdAt: String(row.created_at),
      };
    });

    res.json({
      messages,
      hasMore: (msgRows ?? []).length === limit,
    });
  });

  router.post(
    '/messages/conversations/:id/attachments',
    requireAuthenticatedUser,
    async (req: AuthReq, res) => {
      const convId = req.params.id;
      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId || !UUID_RE.test(convId)) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }

      const parsed = uploadMessageAttachmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid attachment payload.' });
        return;
      }

      const validation = validateMessageAttachmentFile({
        fileName: parsed.data.fileName,
        mimeType: parsed.data.mimeType,
        fileSizeBytes: parsed.data.fileSizeBytes,
      });
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const { data: conv } = await serviceClient
        .from('conversations')
        .select('*')
        .eq('id', convId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const allowed = await isUserParticipantInConversation(
        serviceClient,
        conv as Record<string, unknown>,
        req.authUserId,
        req.authRoles ?? [],
      );
      if (!allowed) {
        res.status(403).json({ error: 'Forbidden: not a conversation participant.' });
        return;
      }

      const base64Clean = parsed.data.base64Data.includes(',')
        ? parsed.data.base64Data.split(',')[1]
        : parsed.data.base64Data;
      const buffer = Buffer.from(base64Clean, 'base64');
      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Decoded attachment is empty or exceeds 10 MB.' });
        return;
      }

      const storagePath = `${convId}/${req.authUserId}/${crypto.randomUUID()}_${validation.sanitizedFileName}`;
      const { error: uploadErr } = await serviceClient.storage
        .from('message-attachments')
        .upload(storagePath, buffer, {
          contentType: parsed.data.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message });
        return;
      }

      const { data: attRow, error: insErr } = await serviceClient
        .from('message_attachments')
        .insert({
          conversation_id: convId,
          uploader_user_id: req.authUserId,
          storage_bucket: 'message-attachments',
          storage_path: storagePath,
          file_name: validation.sanitizedFileName,
          mime_type: parsed.data.mimeType,
          file_size_bytes: buffer.length,
        })
        .select('*')
        .single();

      if (insErr || !attRow) {
        res.status(400).json({ error: insErr?.message ?? 'Unable to record attachment.' });
        return;
      }

      const { data: signed } = await serviceClient.storage
        .from('message-attachments')
        .createSignedUrl(storagePath, 900);

      res.status(201).json({
        attachment: {
          id: String(attRow.id),
          conversationId: convId,
          messageId: null,
          uploaderUserId: req.authUserId,
          fileName: String(attRow.file_name),
          mimeType: String(attRow.mime_type),
          fileSizeBytes: Number(attRow.file_size_bytes),
          signedUrl: signed?.signedUrl ?? null,
          createdAt: String(attRow.created_at),
        },
      });
    },
  );

  router.post('/messages/conversations/:id/messages', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const convId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const parsed = sendRichMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid message payload.' });
      return;
    }

    const bodyText = parsed.data.body.trim();
    const attachmentIds = parsed.data.attachmentIds;
    if (!bodyText && attachmentIds.length === 0) {
      res.status(400).json({ error: 'Enter a message or attach a file.' });
      return;
    }

    const { data: conv } = await serviceClient
      .from('conversations')
      .select('*')
      .eq('id', convId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const allowed = await isUserParticipantInConversation(
      serviceClient,
      conv as Record<string, unknown>,
      req.authUserId,
      req.authRoles ?? [],
    );
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: you cannot send messages to this thread.' });
      return;
    }

    const isBuyer = conv.buyer_user_id === req.authUserId;
    const senderRole = isBuyer
      ? conv.conversation_type === 'guesthouse_reservation'
        ? 'guest'
        : 'buyer'
      : conv.conversation_type === 'guesthouse_reservation'
        ? 'operator'
        : conv.agency_id
          ? 'agency'
          : hasAdminAccess(req.authRoles ?? []) && conv.conversation_type === 'general_support'
            ? 'support_agent'
            : 'seller';

    const effectiveBody = bodyText || `[Attachment (${attachmentIds.length})]`;
    const nowIso = new Date().toISOString();
    const editExpiresAt = new Date(Date.now() + MESSAGE_EDIT_WINDOW_MINUTES * 60 * 1000).toISOString();

    const { data: msgRow, error: msgErr } = await serviceClient
      .from('conversation_messages')
      .insert({
        conversation_id: convId,
        sender_user_id: req.authUserId,
        sender_role: senderRole,
        body: effectiveBody,
        delivery_status: 'sent',
        edit_expires_at: editExpiresAt,
        reply_to_message_id: parsed.data.replyToMessageId ?? null,
      })
      .select('*')
      .single();

    if (msgErr || !msgRow) {
      res.status(400).json({ error: msgErr?.message ?? 'Failed to send message.' });
      return;
    }

    if (attachmentIds.length > 0) {
      await serviceClient
        .from('message_attachments')
        .update({ message_id: msgRow.id })
        .in('id', attachmentIds)
        .eq('conversation_id', convId)
        .eq('uploader_user_id', req.authUserId);
    }

    const preview = effectiveBody.slice(0, 140);
    await serviceClient
      .from('conversations')
      .update({
        last_message_at: nowIso,
        last_message_preview: preview,
        buyer_unread_count: isBuyer ? 0 : Number(conv.buyer_unread_count ?? 0) + 1,
        seller_unread_count: isBuyer ? Number(conv.seller_unread_count ?? 0) + 1 : 0,
      })
      .eq('id', convId);

    const counterpartyId = isBuyer
      ? conv.seller_user_id
        ? String(conv.seller_user_id)
        : null
      : String(conv.buyer_user_id);

    if (counterpartyId && counterpartyId !== req.authUserId) {
      const { data: cpRow } = await serviceClient
        .from('conversation_participants')
        .select('unread_count, is_muted')
        .eq('conversation_id', convId)
        .eq('user_id', counterpartyId)
        .maybeSingle();

      await serviceClient
        .from('conversation_participants')
        .upsert(
          {
            conversation_id: convId,
            user_id: counterpartyId,
            participant_role: isBuyer ? 'seller' : 'buyer',
            unread_count: Number((cpRow as { unread_count?: number } | null)?.unread_count ?? 0) + 1,
          },
          { onConflict: 'conversation_id,user_id' },
        );

      if (!(cpRow as { is_muted?: boolean } | null)?.is_muted) {
        await dispatchPlatformNotification(serviceClient, {
          userId: counterpartyId,
          type: 'message_received',
          category: 'messages',
          titleEn: `New message: ${String(conv.subject || 'RENTCAM Conversation')}`,
          titleFr: `Nouveau message : ${String(conv.subject || 'Discussion RENTCAM')}`,
          bodyEn: preview,
          bodyFr: preview,
          resourceType: 'conversation',
          resourceId: convId,
        });
      }
    }

    res.status(201).json({
      message: {
        id: String(msgRow.id),
        conversationId: convId,
        senderUserId: req.authUserId,
        senderRole,
        body: effectiveBody,
        deliveryStatus: 'sent',
        isRead: false,
        readAt: null,
        editedAt: null,
        editExpiresAt,
        isDeleted: false,
        isFlagged: false,
        replyToMessageId: parsed.data.replyToMessageId ?? null,
        createdAt: String(msgRow.created_at),
      },
    });
  });

  router.patch('/messages/:messageId', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const messageId = req.params.messageId;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(messageId)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const parsed = editMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid message text.' });
      return;
    }

    const { data: msg } = await serviceClient
      .from('conversation_messages')
      .select('id, sender_user_id, created_at, edit_expires_at, deleted_at')
      .eq('id', messageId)
      .maybeSingle();

    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const check = canEditMessage({
      senderUserId: String(msg.sender_user_id),
      currentUserId: req.authUserId,
      createdAt: String(msg.created_at),
      editExpiresAt: (msg.edit_expires_at as string | null) ?? null,
      isDeleted: Boolean(msg.deleted_at),
    });

    if (!check.allowed) {
      res.status(403).json({ error: check.reason });
      return;
    }

    const editedAt = new Date().toISOString();
    const { error: updErr } = await serviceClient
      .from('conversation_messages')
      .update({ body: parsed.data.body, edited_at: editedAt })
      .eq('id', messageId);

    if (updErr) {
      res.status(500).json({ error: updErr.message });
      return;
    }

    res.json({ ok: true, id: messageId, body: parsed.data.body, editedAt });
  });

  router.delete('/messages/:messageId', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const messageId = req.params.messageId;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(messageId)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const { data: msg } = await serviceClient
      .from('conversation_messages')
      .select('id, sender_user_id, deleted_at')
      .eq('id', messageId)
      .maybeSingle();

    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const isAdmin = hasAdminAccess(req.authRoles ?? []);
    const check = canSoftDeleteMessage({
      senderUserId: String(msg.sender_user_id),
      currentUserId: req.authUserId,
      isAdmin,
      isDeleted: Boolean(msg.deleted_at),
    });

    if (!check.allowed) {
      res.status(403).json({ error: check.reason });
      return;
    }

    const reason = isAdmin && msg.sender_user_id !== req.authUserId ? 'admin_moderated' : 'sender_deleted';
    await serviceClient
      .from('conversation_messages')
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: req.authUserId,
        delete_policy_reason: reason,
        body: '[Message removed by sender]',
      })
      .eq('id', messageId);

    res.json({ ok: true, id: messageId, deletePolicyReason: reason });
  });

  router.post('/messages/:messageId/report', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const messageId = req.params.messageId;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(messageId)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const parsed = reportMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report payload.' });
      return;
    }

    const { data: msg } = await serviceClient
      .from('conversation_messages')
      .select('id, conversation_id, sender_user_id, body')
      .eq('id', messageId)
      .maybeSingle();

    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const { data: conv } = await serviceClient
      .from('conversations')
      .select('*')
      .eq('id', msg.conversation_id)
      .maybeSingle();

    if (
      !conv ||
      !(await isUserParticipantInConversation(
        serviceClient,
        conv as Record<string, unknown>,
        req.authUserId,
        req.authRoles ?? [],
      ))
    ) {
      res.status(403).json({ error: 'Forbidden: you cannot report a message outside your conversations.' });
      return;
    }

    await serviceClient
      .from('conversation_messages')
      .update({ is_flagged: true })
      .eq('id', messageId);

    // Log in trust_reports (profile target) + audit_logs for confidential Trust & Safety moderation
    await serviceClient
      .from('trust_reports')
      .insert({
        reporter_user_id: req.authUserId,
        entity_type: 'profile',
        entity_id: String(msg.sender_user_id),
        reason:
          parsed.data.reason === 'suspected_scam' || parsed.data.reason === 'unauthorized_payment_request'
            ? 'suspected_scam'
            : parsed.data.reason === 'abusive_behavior'
              ? 'abusive_behavior'
              : 'other',
        details: `[Message ${messageId}] ${parsed.data.details || parsed.data.reason}`,
        status: 'open',
      })
      .then(() => undefined, () => undefined);

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'communication.message_reported',
      resource_type: 'conversation_messages',
      resource_id: messageId,
      severity: 'warning',
      metadata: {
        conversationId: msg.conversation_id,
        reason: parsed.data.reason,
      },
    });

    res.status(201).json({
      ok: true,
      confidentialReporterNotice:
        'Message flagged confidentially for RENTCAM Trust & Safety moderation.',
    });
  });

  router.post('/messages/conversations/:id/state', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const convId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const isArchived =
      typeof req.body?.isArchived === 'boolean' ? req.body.isArchived : undefined;
    const isMuted = typeof req.body?.isMuted === 'boolean' ? req.body.isMuted : undefined;

    await ensureParticipantRow(serviceClient, convId, req.authUserId, 'buyer');
    const updates: Record<string, unknown> = {};
    if (isArchived !== undefined) updates.is_archived = isArchived;
    if (isMuted !== undefined) updates.is_muted = isMuted;

    if (Object.keys(updates).length > 0) {
      await serviceClient
        .from('conversation_participants')
        .update(updates)
        .eq('conversation_id', convId)
        .eq('user_id', req.authUserId);
    }

    res.json({ ok: true });
  });

  // ============================================================================
  // 3. CUSTOMER SUPPORT & HELP CENTRE (FAQS & PRIVATE TICKETS)
  // ============================================================================

  router.get('/support/faqs', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    const filtered = CAMEROON_SUPPORT_FAQS.filter((item) => {
      if (category && category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.questionEn.toLowerCase().includes(q) ||
        item.questionFr.toLowerCase().includes(q) ||
        item.answerEn.toLowerCase().includes(q) ||
        item.answerFr.toLowerCase().includes(q)
      );
    });

    res.json({
      faqs: filtered,
      paymentReadiness: {
        currency: 'XAF',
        providers: ['MTN Mobile Money', 'Orange Money'],
        status: 'prepared_not_live',
        noticeEn:
          'All amounts are formatted in XAF (FCFA). Mobile money checkout activates in the upcoming Payments Phase.',
        noticeFr:
          'Tous les tarifs sont en XAF (FCFA). Le paiement mobile money sera active dans la phase Paiements.',
      },
    });
  });

  router.get('/support/tickets', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('support_tickets')
      .select('*')
      .eq('user_id', req.authUserId)
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ tickets: [], schemaPending: true });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      tickets: (data ?? []).map((r) => mapSupportTicketRow(r as Record<string, unknown>)),
    });
  });

  router.post('/support/tickets', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const parsed = createSupportTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid support ticket.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const ticketNumber = `RC-SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const { data: ticket, error: insErr } = await serviceClient
      .from('support_tickets')
      .insert({
        ticket_number: ticketNumber,
        user_id: req.authUserId,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: 'OPEN',
        subject: parsed.data.subject,
        description: parsed.data.description,
        property_id: parsed.data.propertyId ?? null,
        reservation_id: parsed.data.reservationId ?? null,
      })
      .select('*')
      .single();

    if (insErr || !ticket) {
      if (isMissingSchemaTableError(insErr)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE, schemaPending: true });
        return;
      }
      res.status(400).json({ error: insErr?.message ?? 'Unable to create support ticket.' });
      return;
    }

    await serviceClient.from('support_ticket_messages').insert({
      ticket_id: ticket.id,
      sender_user_id: req.authUserId,
      sender_role: 'user',
      body: parsed.data.description,
      is_internal_note: false,
    });

    await dispatchPlatformNotification(serviceClient, {
      userId: req.authUserId,
      type: 'support_ticket_created',
      category: 'support',
      titleEn: `Support ticket opened (${ticketNumber})`,
      titleFr: `Ticket support ouvert (${ticketNumber})`,
      bodyEn: `Your ticket "${parsed.data.subject}" has been logged for RENTCAM Support review.`,
      bodyFr: `Votre ticket « ${parsed.data.subject} » a bien ete enregistre par le support RENTCAM.`,
      resourceType: 'support_ticket',
      resourceId: String(ticket.id),
    });

    res.status(201).json({
      ticket: mapSupportTicketRow(ticket as Record<string, unknown>),
    });
  });

  router.get('/support/tickets/:id', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const ticketId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(ticketId)) {
      res.status(400).json({ error: 'Invalid ticket ID.' });
      return;
    }

    const { data: ticket } = await serviceClient
      .from('support_tickets')
      .select('*, owner:profiles!support_tickets_user_id_fkey(full_name, email)')
      .eq('id', ticketId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const isAdmin = hasAdminAccess(req.authRoles ?? []);
    if (ticket.user_id !== req.authUserId && !isAdmin) {
      res.status(403).json({ error: 'Forbidden: private support ticket access denied.' });
      return;
    }

    let msgQuery = serviceClient
      .from('support_ticket_messages')
      .select('*, sender:profiles!support_ticket_messages_sender_user_id_fkey(full_name)')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });

    if (!isAdmin) {
      msgQuery = msgQuery.eq('is_internal_note', false);
    }

    const { data: msgRows } = await msgQuery;
    const mappedTicket = mapSupportTicketRow(ticket as Record<string, unknown>);
    mappedTicket.messages = (msgRows ?? []).map((r) => {
      const m = r as Record<string, unknown>;
      const senderRel = firstRel(m.sender as { full_name?: string } | null);
      return {
        id: String(m.id),
        ticketId,
        senderUserId: String(m.sender_user_id),
        senderName:
          senderRel?.full_name
            ? String(senderRel.full_name)
            : m.sender_role === 'user'
              ? 'Account Owner'
              : 'RENTCAM Support',
        senderRole: (m.sender_role as SupportTicketMessageRecord['senderRole']) ?? 'user',
        body: String(m.body),
        isInternalNote: Boolean(m.is_internal_note),
        createdAt: String(m.created_at),
      };
    });

    res.json({ ticket: mappedTicket });
  });

  router.post('/support/tickets/:id/messages', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const ticketId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(ticketId)) {
      res.status(400).json({ error: 'Invalid ticket ID.' });
      return;
    }

    const parsed = replySupportTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reply payload.' });
      return;
    }

    const { data: ticket } = await serviceClient
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const isAdmin = hasAdminAccess(req.authRoles ?? []);
    if (ticket.user_id !== req.authUserId && !isAdmin) {
      res.status(403).json({ error: 'Forbidden: you cannot reply to another user’s ticket.' });
      return;
    }

    const isInternal = isAdmin ? Boolean(parsed.data.isInternalNote) : false;
    const senderRole = isAdmin ? 'support_agent' : 'user';

    const { data: replyRow, error: insErr } = await serviceClient
      .from('support_ticket_messages')
      .insert({
        ticket_id: ticketId,
        sender_user_id: req.authUserId,
        sender_role: senderRole,
        body: parsed.data.body,
        is_internal_note: isInternal,
      })
      .select('*')
      .single();

    if (insErr || !replyRow) {
      res.status(400).json({ error: insErr?.message ?? 'Unable to post ticket reply.' });
      return;
    }

    const nextStatus =
      isAdmin && !isInternal && ticket.status === 'OPEN'
        ? 'WAITING_FOR_USER'
        : !isAdmin && ticket.status === 'WAITING_FOR_USER'
          ? 'OPEN'
          : ticket.status;

    await serviceClient
      .from('support_tickets')
      .update({
        last_reply_at: new Date().toISOString(),
        status: nextStatus,
      })
      .eq('id', ticketId);

    if (isAdmin && !isInternal && ticket.user_id !== req.authUserId) {
      await dispatchPlatformNotification(serviceClient, {
        userId: String(ticket.user_id),
        type: 'support_ticket_replied',
        category: 'support',
        titleEn: `Support reply on ${ticket.ticket_number}`,
        titleFr: `Reponse support sur ${ticket.ticket_number}`,
        bodyEn: parsed.data.body.slice(0, 140),
        bodyFr: parsed.data.body.slice(0, 140),
        resourceType: 'support_ticket',
        resourceId: ticketId,
      });
    }

    res.status(201).json({ ok: true, message: replyRow, status: nextStatus });
  });

  router.patch('/support/tickets/:id', requireAuthenticatedUser, async (req: AuthReq, res) => {
    const ticketId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(ticketId)) {
      res.status(400).json({ error: 'Invalid ticket ID.' });
      return;
    }

    const parsed = adminUpdateSupportTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid ticket update.' });
      return;
    }

    const { data: ticket } = await serviceClient
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const isAdmin = hasAdminAccess(req.authRoles ?? []);
    const isOwner = ticket.user_id === req.authUserId;
    if (!isAdmin && (!isOwner || parsed.data.status !== 'CLOSED')) {
      res.status(403).json({ error: 'Forbidden: only support admins can modify ticket status or priority.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, unknown> = {};
    if (parsed.data.status) {
      updates.status = parsed.data.status;
      if (parsed.data.status === 'RESOLVED') updates.resolved_at = nowIso;
      if (parsed.data.status === 'CLOSED') updates.closed_at = nowIso;
    }
    if (isAdmin && parsed.data.priority) updates.priority = parsed.data.priority;
    if (isAdmin && parsed.data.assignedAdminId !== undefined) {
      updates.assigned_admin_id = parsed.data.assignedAdminId;
    }

    const { data: updated, error: updErr } = await serviceClient
      .from('support_tickets')
      .update(updates)
      .eq('id', ticketId)
      .select('*')
      .single();

    if (updErr || !updated) {
      res.status(400).json({ error: updErr?.message ?? 'Unable to update ticket.' });
      return;
    }

    if (isAdmin && ticket.user_id !== req.authUserId && parsed.data.status) {
      await dispatchPlatformNotification(serviceClient, {
        userId: String(ticket.user_id),
        type: 'support_ticket_updated',
        category: 'support',
        titleEn: `Ticket ${ticket.ticket_number} is now ${parsed.data.status}`,
        titleFr: `Ticket ${ticket.ticket_number} : statut ${parsed.data.status}`,
        bodyEn: `Your support request "${ticket.subject}" status changed to ${parsed.data.status}.`,
        bodyFr: `Le statut de votre demande « ${ticket.subject} » est passe a ${parsed.data.status}.`,
        resourceType: 'support_ticket',
        resourceId: ticketId,
      });
    }

    res.json({ ok: true, ticket: mapSupportTicketRow(updated as Record<string, unknown>) });
  });

  // ============================================================================
  // 4. ADMIN SUPPORT QUEUE, ANNOUNCEMENTS & REMINDER TASKS
  // ============================================================================

  router.get('/admin/support/tickets', requireAuthenticatedUser, requireAdmin, async (req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    let query = serviceClient
      .from('support_tickets')
      .select('*, owner:profiles!support_tickets_user_id_fkey(full_name, email)')
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(100);

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }
    if (categoryFilter && categoryFilter !== 'all') {
      query = query.eq('category', categoryFilter);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ tickets: [], schemaPending: true });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      tickets: (data ?? []).map((r) => mapSupportTicketRow(r as Record<string, unknown>)),
    });
  });

  router.get('/admin/announcements', requireAuthenticatedUser, requireAdmin, async (_req: AuthReq, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('admin_announcements')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ announcements: [], schemaPending: true });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      announcements: (data ?? []).map((r) => mapAnnouncementRow(r as Record<string, unknown>)),
    });
  });

  router.post('/admin/announcements', requireAuthenticatedUser, requireAdmin, async (req: AuthReq, res) => {
    const parsed = createAnnouncementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid announcement payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const body = parsed.data;
    if (body.publishMode === 'schedule' && !body.scheduledFor) {
      res.status(400).json({ error: 'scheduledFor ISO timestamp is required for scheduled announcements.' });
      return;
    }

    const initialStatus =
      body.publishMode === 'publish_now'
        ? 'draft'
        : body.publishMode === 'schedule'
          ? 'scheduled'
          : 'draft';

    const { data: created, error: insErr } = await serviceClient
      .from('admin_announcements')
      .insert({
        title_en: body.titleEn,
        title_fr: body.titleFr,
        body_en: body.bodyEn,
        body_fr: body.bodyFr,
        target_audience: body.targetAudience,
        is_marketing: body.isMarketing,
        is_essential_notice: body.isEssentialNotice,
        action_url: body.actionUrl || null,
        status: initialStatus,
        scheduled_for: body.scheduledFor || null,
        expires_at: body.expiresAt || null,
        created_by: req.authUserId,
      })
      .select('*')
      .single();

    if (insErr || !created) {
      if (isMissingSchemaTableError(insErr)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE, schemaPending: true });
        return;
      }
      res.status(400).json({ error: insErr?.message ?? 'Unable to create announcement.' });
      return;
    }

    let deliveryStats: { notifiedCount: number; emailsAttempted: number } | null = null;
    if (body.publishMode === 'publish_now') {
      deliveryStats = await publishAnnouncementToAudience(
        serviceClient,
        created as {
          id: string;
          title_en: string;
          title_fr: string;
          body_en: string;
          body_fr: string;
          target_audience: AnnouncementAudience;
          is_marketing: boolean;
          is_essential_notice: boolean;
          action_url: string | null;
          created_by: string;
        },
        req.authUserId,
      );
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      actor_role: 'admin',
      action:
        body.publishMode === 'publish_now'
          ? 'admin.announcement_published'
          : body.publishMode === 'schedule'
            ? 'admin.announcement_scheduled'
            : 'admin.announcement_drafted',
      resource_type: 'admin_announcements',
      resource_id: String(created.id),
      severity: 'info',
      metadata: {
        audience: body.targetAudience,
        ...(deliveryStats ?? {}),
      },
    });

    const { data: fresh } = await serviceClient
      .from('admin_announcements')
      .select('*')
      .eq('id', created.id)
      .single();

    res.status(201).json({
      announcement: mapAnnouncementRow((fresh ?? created) as Record<string, unknown>),
      deliveryStats,
    });
  });

  router.post(
    '/admin/announcements/:id/publish',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthReq, res) => {
      const id = req.params.id;
      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId || !UUID_RE.test(id)) {
        res.status(400).json({ error: 'Invalid announcement ID.' });
        return;
      }

      const { data: ann } = await serviceClient
        .from('admin_announcements')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!ann) {
        res.status(404).json({ error: 'Announcement not found.' });
        return;
      }

      const deliveryStats = await publishAnnouncementToAudience(
        serviceClient,
        ann as {
          id: string;
          title_en: string;
          title_fr: string;
          body_en: string;
          body_fr: string;
          target_audience: AnnouncementAudience;
          is_marketing: boolean;
          is_essential_notice: boolean;
          action_url: string | null;
          created_by: string;
        },
        req.authUserId,
      );

      res.json({ ok: true, deliveryStats });
    },
  );

  router.post(
    '/admin/announcements/:id/cancel',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthReq, res) => {
      const id = req.params.id;
      const serviceClient = createServiceClient();
      if (!serviceClient || !UUID_RE.test(id)) {
        res.status(400).json({ error: 'Invalid announcement ID.' });
        return;
      }

      await serviceClient
        .from('admin_announcements')
        .update({ status: 'cancelled' })
        .eq('id', id)
        .in('status', ['draft', 'scheduled']);

      res.json({ ok: true });
    },
  );

  router.get(
    '/admin/communications/status',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req: AuthReq, res) => {
      const serviceClient = createServiceClient();
      if (!serviceClient) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const [{ data: emails }, { data: reminders }] = await Promise.all([
        serviceClient
          .from('email_delivery_logs')
          .select('id, recipient_email, event_type, provider, status, attempt_count, last_error, created_at')
          .order('created_at', { ascending: false })
          .limit(30),
        serviceClient
          .from('scheduled_reminder_logs')
          .select('*')
          .order('dispatched_at', { ascending: false })
          .limit(30),
      ]);

      res.json({
        emailProvider: getEmailProviderStatus(),
        pushProvider: getPushProviderStatus(),
        recentEmails: emails ?? [],
        recentReminders: reminders ?? [],
      });
    },
  );

  router.post(
    '/admin/communications/run-reminders',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req: AuthReq, res) => {
      const serviceClient = createServiceClient();
      if (!serviceClient) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const summary = await runScheduledCommunicationTasks(serviceClient);
      res.json({ ok: true, summary });
    },
  );

  router.get(
    '/admin/messages/oversight',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req: AuthReq, res) => {
      const serviceClient = createServiceClient();
      if (!serviceClient) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const [convCountRes, msgCountRes, recentConvsRes, reportedMsgsRes] = await Promise.all([
        serviceClient.from('conversations').select('id', { count: 'exact', head: true }).is('deleted_at', null),
        serviceClient.from('conversation_messages').select('id', { count: 'exact', head: true }).is('deleted_at', null),
        serviceClient
          .from('conversations')
          .select(`
            id, conversation_type, subject, status, last_message_at, created_at,
            properties(title),
            buyer:profiles!conversations_buyer_user_id_fkey(full_name),
            seller:profiles!conversations_seller_user_id_fkey(full_name)
          `)
          .is('deleted_at', null)
          .order('last_message_at', { ascending: false })
          .limit(30),
        serviceClient
          .from('message_reports')
          .select(`
            id, message_id, reporter_user_id, reason, details, status, created_at,
            reporter:profiles!message_reports_reporter_user_id_fkey(full_name),
            message:conversation_messages(body, sender_user_id, conversation_id)
          `)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      res.json({
        stats: {
          totalConversations: convCountRes.count ?? 0,
          totalMessages: msgCountRes.count ?? 0,
          reportedMessagesCount: (reportedMsgsRes.data ?? []).length,
        },
        recentConversations: (recentConvsRes.data ?? []).map((row) => {
          const r = row as Record<string, unknown>;
          const prop = firstRel(r.properties as { title?: string } | null);
          const buyer = firstRel(r.buyer as { full_name?: string } | null);
          const seller = firstRel(r.seller as { full_name?: string } | null);
          return {
            id: String(r.id),
            conversationType: String(r.conversation_type ?? 'property_enquiry'),
            subject: String(r.subject ?? 'Conversation'),
            propertyTitle: prop?.title ? String(prop.title) : null,
            buyerName: buyer?.full_name ? String(buyer.full_name) : 'Member',
            sellerName: seller?.full_name ? String(seller.full_name) : 'Advertiser',
            status: String(r.status ?? 'open'),
            lastMessageAt: String(r.last_message_at ?? r.created_at),
          };
        }),
        reportedMessages: (reportedMsgsRes.data ?? []).map((row) => {
          const r = row as Record<string, unknown>;
          const rep = firstRel(r.reporter as { full_name?: string } | null);
          const msg = firstRel(r.message as { body?: string; conversation_id?: string } | null);
          return {
            id: String(r.id),
            messageId: String(r.message_id),
            conversationId: msg?.conversation_id ? String(msg.conversation_id) : null,
            reporterName: rep?.full_name ? String(rep.full_name) : 'Member',
            reason: String(r.reason ?? 'spam'),
            details: r.details ? String(r.details) : null,
            messagePreview: msg?.body ? String(msg.body) : '[Message removed or encrypted]',
            status: String(r.status ?? 'open'),
            createdAt: String(r.created_at),
          };
        }),
      });
    },
  );

  return router;
}

function mapSupportTicketRow(row: Record<string, unknown>): SupportTicketRecord {
  const ownerRel = firstRel(row.owner as { full_name?: string; email?: string } | null);
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    userId: String(row.user_id),
    userName: ownerRel?.full_name ? String(ownerRel.full_name) : undefined,
    userEmail: ownerRel?.email ? String(ownerRel.email) : undefined,
    category: row.category as SupportTicketCategory,
    priority: row.priority as SupportTicketPriority,
    status: row.status as SupportTicketStatus,
    subject: String(row.subject),
    description: String(row.description),
    propertyId: row.property_id ? String(row.property_id) : null,
    reservationId: row.reservation_id ? String(row.reservation_id) : null,
    assignedAdminId: row.assigned_admin_id ? String(row.assigned_admin_id) : null,
    lastReplyAt: String(row.last_reply_at ?? row.created_at),
    resolvedAt: (row.resolved_at as string | null) ?? null,
    closedAt: (row.closed_at as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function mapAnnouncementRow(row: Record<string, unknown>): AdminAnnouncementRecord {
  return {
    id: String(row.id),
    titleEn: String(row.title_en),
    titleFr: String(row.title_fr),
    bodyEn: String(row.body_en),
    bodyFr: String(row.body_fr),
    targetAudience: row.target_audience as AnnouncementAudience,
    isMarketing: Boolean(row.is_marketing),
    isEssentialNotice: Boolean(row.is_essential_notice),
    actionUrl: (row.action_url as string | null) ?? null,
    status: row.status as AdminAnnouncementRecord['status'],
    scheduledFor: (row.scheduled_for as string | null) ?? null,
    publishedAt: (row.published_at as string | null) ?? null,
    expiresAt: (row.expires_at as string | null) ?? null,
    createdBy: String(row.created_by),
    publishedBy: row.published_by ? String(row.published_by) : null,
    recipientsNotifiedCount: Number(row.recipients_notified_count ?? 0),
    emailsQueuedCount: Number(row.emails_queued_count ?? 0),
    createdAt: String(row.created_at),
  };
}
