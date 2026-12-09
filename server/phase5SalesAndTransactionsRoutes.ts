import crypto from 'node:crypto';
import { Router, type NextFunction, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchPlatformNotification } from './notificationService';
import {
  adminReportResolveSchema,
  buildDoualaViewingWindowIso,
  detectDuplicateListingClusters,
  isAllowedOfferTransition,
  privateDocumentDescriptorSchema,
  privateDocumentUploadSchema,
  requestViewingSchema,
  resolveViewingTransition,
  respondOfferSchema,
  respondViewingSchema,
  sendMessageSchema,
  startConversationSchema,
  submitOfferSchema,
} from '../shared/validation/transactions';
import { isPubliclyVisibleProperty } from '../shared/validation/marketplace';
import type {
  ConversationMessageRecord,
  ConversationRecord,
  PropertyDocumentRecord,
  PropertyListing,
  PurchaseOfferHistoryItem,
  PurchaseOfferRecord,
  PurchaseOfferStatus,
  ViewingAppointmentRecord,
  ViewingAppointmentStatus,
} from '../shared/types/marketplace';
import {
  mapSupabasePropertyRow,
  PROPERTY_SELECT_QUERY,
  resolvePropertySignedMedia,
  type MarketplaceAuthRequest,
} from './marketplaceRoutes';

interface Phase5RouteDeps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function docExtensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case 'application/pdf':
      return 'pdf';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'jpg';
  }
}

async function getUserAgencyIds(serviceClient: SupabaseClient, userId: string): Promise<string[]> {
  const { data } = await serviceClient
    .from('agency_members')
    .select('agency_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);

  return (data ?? []).map((r) => String(r.agency_id));
}

async function canAccessPropertyAsManager(
  serviceClient: SupabaseClient,
  propertyId: string,
  userId: string,
): Promise<{ allowed: boolean; propertyRow?: Record<string, unknown> }> {
  const { data: prop } = await serviceClient
    .from('properties')
    .select(PROPERTY_SELECT_QUERY)
    .eq('id', propertyId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!prop) return { allowed: false };
  const row = prop as unknown as Record<string, unknown>;
  if (String(row.owner_user_id) === userId || String(row.assigned_agent_user_id ?? '') === userId) {
    return { allowed: true, propertyRow: row };
  }
  if (row.agency_id) {
    const agencyIds = await getUserAgencyIds(serviceClient, userId);
    if (agencyIds.includes(String(row.agency_id))) {
      return { allowed: true, propertyRow: row };
    }
  }
  return { allowed: false };
}

function mapConversationRow(row: Record<string, unknown>): ConversationRecord {
  const propRel = row.properties as {
    title?: string;
    price_minor_units?: number;
    cities?: { name_en?: string } | null;
    property_categories?: { slug?: string } | null;
  } | null;
  const buyerRel = row.buyer as { full_name?: string } | null;
  const sellerRel = row.seller as { full_name?: string } | null;
  const agencyRel = row.agencies as { name?: string } | null;

  return {
    id: String(row.id),
    propertyId: String(row.property_id),
    propertyTitle: String(propRel?.title ?? 'Property Listing'),
    propertyCity: String(propRel?.cities?.name_en ?? 'Cameroon'),
    propertyPriceMinorUnits: Number(propRel?.price_minor_units ?? 0),
    propertyCategorySlug: (propRel?.property_categories?.slug ?? 'residential-buy') as ConversationRecord['propertyCategorySlug'],
    buyerUserId: String(row.buyer_user_id),
    buyerName: String(buyerRel?.full_name ?? 'Buyer'),
    sellerUserId: String(row.seller_user_id),
    sellerName: String(sellerRel?.full_name ?? 'Seller'),
    agencyId: row.agency_id ? String(row.agency_id) : null,
    agencyName: agencyRel?.name ? String(agencyRel.name) : null,
    subject: String(row.subject ?? ''),
    enquiryType: (row.enquiry_type ?? 'general') as ConversationRecord['enquiryType'],
    status: (row.status ?? 'open') as ConversationRecord['status'],
    lastMessageAt: String(row.last_message_at),
    lastMessagePreview: String(row.last_message_preview ?? ''),
    buyerUnreadCount: Number(row.buyer_unread_count ?? 0),
    sellerUnreadCount: Number(row.seller_unread_count ?? 0),
    createdAt: String(row.created_at),
  };
}

function mapViewingRow(row: Record<string, unknown>): ViewingAppointmentRecord {
  const propRel = row.properties as {
    title?: string;
    cities?: { name_en?: string } | null;
    property_categories?: { slug?: string } | null;
  } | null;
  const buyerRel = row.buyer as { full_name?: string } | null;
  const sellerRel = row.seller as { full_name?: string } | null;

  return {
    id: String(row.id),
    propertyId: String(row.property_id),
    propertyTitle: String(propRel?.title ?? 'Property Viewing'),
    propertyCity: String(propRel?.cities?.name_en ?? 'Cameroon'),
    propertyCategorySlug: (propRel?.property_categories?.slug ?? 'residential-buy') as ViewingAppointmentRecord['propertyCategorySlug'],
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    buyerUserId: String(row.buyer_user_id),
    buyerName: String(buyerRel?.full_name ?? 'Buyer'),
    sellerUserId: String(row.seller_user_id),
    sellerName: String(sellerRel?.full_name ?? 'Seller'),
    agencyId: row.agency_id ? String(row.agency_id) : null,
    preferredDate: String(row.preferred_date),
    preferredTime: String(row.preferred_time),
    timezone: String(row.timezone ?? 'Africa/Douala'),
    scheduledStartAt: String(row.scheduled_start_at),
    scheduledEndAt: String(row.scheduled_end_at),
    proposedAlternateDate: row.proposed_alternate_date ? String(row.proposed_alternate_date) : null,
    proposedAlternateTime: row.proposed_alternate_time ? String(row.proposed_alternate_time) : null,
    proposedAlternateAt: row.proposed_alternate_at ? String(row.proposed_alternate_at) : null,
    meetingNotes: row.meeting_notes ? String(row.meeting_notes) : null,
    sellerResponseNotes: row.seller_response_notes ? String(row.seller_response_notes) : null,
    cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : null,
    status: (row.status ?? 'pending') as ViewingAppointmentStatus,
    respondedAt: row.responded_at ? String(row.responded_at) : null,
    confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapOfferRow(
  row: Record<string, unknown>,
  historyRows: Array<Record<string, unknown>> = [],
): PurchaseOfferRecord {
  const propRel = row.properties as {
    title?: string;
    price_minor_units?: number;
    moderation_status?: string;
    cities?: { name_en?: string } | null;
    property_categories?: { slug?: string } | null;
  } | null;
  const buyerRel = row.buyer as { full_name?: string } | null;
  const sellerRel = row.seller as { full_name?: string } | null;

  const history: PurchaseOfferHistoryItem[] = historyRows.map((h) => ({
    id: String(h.id),
    offerId: String(h.offer_id),
    propertyId: String(h.property_id),
    fromStatus: h.from_status ? String(h.from_status) : null,
    toStatus: String(h.to_status) as PurchaseOfferStatus,
    amountMinorUnits: Number(h.amount_minor_units ?? 0),
    actorUserId: h.actor_user_id ? String(h.actor_user_id) : null,
    actorRole: String(h.actor_role ?? 'buyer'),
    notes: h.notes ? String(h.notes) : null,
    createdAt: String(h.created_at),
  }));

  return {
    id: String(row.id),
    propertyId: String(row.property_id),
    propertyTitle: String(propRel?.title ?? 'Property Sale'),
    propertyCity: String(propRel?.cities?.name_en ?? 'Cameroon'),
    propertyAskingPriceMinorUnits: Number(propRel?.price_minor_units ?? 0),
    propertyCategorySlug: (propRel?.property_categories?.slug ?? 'residential-buy') as PurchaseOfferRecord['propertyCategorySlug'],
    propertyModerationStatus: (propRel?.moderation_status ?? 'published') as PurchaseOfferRecord['propertyModerationStatus'],
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    buyerUserId: String(row.buyer_user_id),
    buyerName: String(buyerRel?.full_name ?? 'Buyer'),
    sellerUserId: String(row.seller_user_id),
    sellerName: String(sellerRel?.full_name ?? 'Seller'),
    agencyId: row.agency_id ? String(row.agency_id) : null,
    offerAmountMinorUnits: Number(row.offer_amount_minor_units ?? 0),
    currency: (row.currency_code ?? 'XAF') as PurchaseOfferRecord['currency'],
    counterAmountMinorUnits:
      row.counter_amount_minor_units !== null && row.counter_amount_minor_units !== undefined
        ? Number(row.counter_amount_minor_units)
        : null,
    message: row.message ? String(row.message) : null,
    sellerNotes: row.seller_notes ? String(row.seller_notes) : null,
    financingNote: row.financing_note ? String(row.financing_note) : null,
    status: (row.status ?? 'PENDING') as PurchaseOfferStatus,
    disclaimerAcknowledged: Boolean(row.disclaimer_acknowledged),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    respondedAt: row.responded_at ? String(row.responded_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    history,
  };
}

export function createPhase5TransactionsRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: Phase5RouteDeps) {
  const router = Router();

  // ============================================================================
  // 1. BUYER-SELLER CONVERSATIONS & STRUCTURED MESSAGES
  // ============================================================================
  router.get('/transactions/conversations', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const agencyIds = await getUserAgencyIds(serviceClient, userId);

    let query = serviceClient
      .from('conversations')
      .select(`
        *,
        properties(title, price_minor_units, cities(name_en), property_categories(slug)),
        buyer:profiles!conversations_buyer_user_id_fkey(full_name),
        seller:profiles!conversations_seller_user_id_fkey(full_name),
        agencies(name)
      `)
      .is('deleted_at', null)
      .order('last_message_at', { ascending: false })
      .limit(100);

    if (agencyIds.length > 0) {
      query = query.or(
        `buyer_user_id.eq.${userId},seller_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
      );
    } else {
      query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId},assigned_agent_user_id.eq.${userId}`);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      conversations: (data ?? []).map((r) => mapConversationRow(r as unknown as Record<string, unknown>)),
    });
  });

  router.post('/transactions/conversations', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = startConversationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid conversation payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { propertyId, enquiryType, subject, message } = parsed.data;
    const { data: prop } = await serviceClient
      .from('properties')
      .select('id, owner_user_id, agency_id, assigned_agent_user_id, title, moderation_status, availability_status, expires_at, deleted_at')
      .eq('id', propertyId)
      .maybeSingle();

    if (
      !prop ||
      !isPubliclyVisibleProperty({
        moderationStatus: prop.moderation_status,
        availabilityStatus: prop.availability_status,
        expiresAt: prop.expires_at,
        deletedAt: prop.deleted_at,
      })
    ) {
      res.status(404).json({ error: 'Approved listing not found.' });
      return;
    }

    if (prop.owner_user_id === req.authUserId) {
      res.status(400).json({ error: 'You cannot start a buyer conversation on your own property listing.' });
      return;
    }

    const preview = message.slice(0, 140);
    const nowIso = new Date().toISOString();

    const { data: existingConv } = await serviceClient
      .from('conversations')
      .select('id, seller_unread_count')
      .eq('property_id', propertyId)
      .eq('buyer_user_id', req.authUserId)
      .is('deleted_at', null)
      .maybeSingle();

    let conversationId = existingConv?.id ? String(existingConv.id) : null;

    if (!conversationId) {
      const { data: createdConv, error: createErr } = await serviceClient
        .from('conversations')
        .insert({
          property_id: propertyId,
          buyer_user_id: req.authUserId,
          seller_user_id: prop.owner_user_id,
          agency_id: prop.agency_id ?? null,
          assigned_agent_user_id: prop.assigned_agent_user_id ?? null,
          subject: subject || `Enquiry: ${prop.title}`,
          enquiry_type: enquiryType,
          status: 'open',
          last_message_at: nowIso,
          last_message_preview: preview,
          seller_unread_count: 1,
        })
        .select('id')
        .single();

      if (createErr || !createdConv) {
        res.status(400).json({ error: createErr?.message ?? 'Unable to create conversation.' });
        return;
      }
      conversationId = String(createdConv.id);
      await serviceClient
        .from('conversation_participants')
        .upsert(
          [
            {
              conversation_id: conversationId,
              user_id: req.authUserId,
              participant_role: enquiryType === 'rental' ? 'tenant' : 'buyer',
            },
            {
              conversation_id: conversationId,
              user_id: prop.owner_user_id,
              participant_role: prop.agency_id ? 'agency' : 'seller',
            },
          ],
          { onConflict: 'conversation_id,user_id', ignoreDuplicates: true },
        )
        .then(() => undefined, () => undefined);
    } else {
      await serviceClient
        .from('conversations')
        .update({
          last_message_at: nowIso,
          last_message_preview: preview,
          seller_unread_count: Number(existingConv?.seller_unread_count ?? 0) + 1,
          status: 'open',
        })
        .eq('id', conversationId);
    }

    const { data: msgRow, error: msgErr } = await serviceClient
      .from('conversation_messages')
      .insert({
        conversation_id: conversationId,
        sender_user_id: req.authUserId,
        sender_role: 'buyer',
        body: message,
      })
      .select('*')
      .single();

    if (msgErr) {
      res.status(400).json({ error: msgErr.message });
      return;
    }

    await dispatchPlatformNotification(serviceClient, {
      userId: prop.owner_user_id,
      propertyId,
      conversationId,
      type: 'message_received',
      titleEn: 'New message about your listing',
      titleFr: 'Nouveau message sur votre annonce',
      bodyEn: `You received a new enquiry regarding "${prop.title}": "${preview}"`,
      bodyFr: `Nouveau message recu pour "${prop.title}" : "${preview}"`,
      sendEmail: true,
      sendPush: true,
    });

    res.status(201).json({ conversationId, message: msgRow });
  });

  router.get('/transactions/conversations/:id/messages', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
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

    const agencyIds = await getUserAgencyIds(serviceClient, req.authUserId);
    const isBuyer = conv.buyer_user_id === req.authUserId;
    const isSeller =
      conv.seller_user_id === req.authUserId ||
      conv.assigned_agent_user_id === req.authUserId ||
      (conv.agency_id && agencyIds.includes(String(conv.agency_id)));

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Forbidden: you are not a participant in this conversation.' });
      return;
    }

    const { data: msgRows, error } = await serviceClient
      .from('conversation_messages')
      .select('*')
      .eq('conversation_id', convId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Mark incoming messages as read
    await Promise.all([
      serviceClient
        .from('conversation_messages')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('conversation_id', convId)
        .neq('sender_user_id', req.authUserId)
        .eq('is_read', false),
      serviceClient
        .from('conversations')
        .update(isBuyer ? { buyer_unread_count: 0 } : { seller_unread_count: 0 })
        .eq('id', convId),
    ]);

    const messages: ConversationMessageRecord[] = (msgRows ?? []).map((m) => ({
      id: String(m.id),
      conversationId: String(m.conversation_id),
      senderUserId: String(m.sender_user_id),
      senderRole: m.sender_role as ConversationMessageRecord['senderRole'],
      body: String(m.body),
      attachmentUrl: m.attachment_url ? String(m.attachment_url) : null,
      attachmentName: m.attachment_name ? String(m.attachment_name) : null,
      isRead: Boolean(m.is_read),
      readAt: m.read_at ? String(m.read_at) : null,
      createdAt: String(m.created_at),
    }));

    res.json({ messages });
  });

  router.post('/transactions/conversations/:id/messages', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const convId = req.params.id;
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(convId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid conversation ID.' : (parsed.error.issues[0]?.message ?? 'Invalid message.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: conv } = await serviceClient
      .from('conversations')
      .select('*, properties(title)')
      .eq('id', convId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const agencyIds = await getUserAgencyIds(serviceClient, req.authUserId);
    const isBuyer = conv.buyer_user_id === req.authUserId;
    const isSeller =
      conv.seller_user_id === req.authUserId ||
      conv.assigned_agent_user_id === req.authUserId ||
      (conv.agency_id && agencyIds.includes(String(conv.agency_id)));

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Forbidden: you cannot message in this conversation.' });
      return;
    }

    const senderRole = isBuyer ? 'buyer' : conv.agency_id ? 'agency' : 'seller';
    const preview = parsed.data.body.slice(0, 140);
    const nowIso = new Date().toISOString();

    const { data: insertedMsg, error } = await serviceClient
      .from('conversation_messages')
      .insert({
        conversation_id: convId,
        sender_user_id: req.authUserId,
        sender_role: senderRole,
        body: parsed.data.body,
        attachment_url: parsed.data.attachmentUrl ?? null,
        attachment_name: parsed.data.attachmentName ?? null,
      })
      .select('*')
      .single();

    if (error || !insertedMsg) {
      res.status(400).json({ error: error?.message ?? 'Unable to send message.' });
      return;
    }

    const recipientUserId = isBuyer ? conv.seller_user_id : conv.buyer_user_id;
    const propTitle = String((conv.properties as { title?: string } | null)?.title ?? 'Property');

    await Promise.all([
      serviceClient
        .from('conversations')
        .update({
          last_message_at: nowIso,
          last_message_preview: preview,
          buyer_unread_count: isBuyer ? conv.buyer_unread_count : Number(conv.buyer_unread_count ?? 0) + 1,
          seller_unread_count: isBuyer ? Number(conv.seller_unread_count ?? 0) + 1 : conv.seller_unread_count,
        })
        .eq('id', convId),
      dispatchPlatformNotification(serviceClient, {
        userId: recipientUserId,
        propertyId: conv.property_id,
        conversationId: convId,
        type: 'message_received',
        titleEn: 'New message received',
        titleFr: 'Nouveau message recu',
        bodyEn: `${propTitle}: "${preview}"`,
        bodyFr: `${propTitle} : "${preview}"`,
        sendEmail: true,
        sendPush: true,
      }),
    ]);

    res.status(201).json({
      message: {
        id: String(insertedMsg.id),
        conversationId: String(insertedMsg.conversation_id),
        senderUserId: String(insertedMsg.sender_user_id),
        senderRole: insertedMsg.sender_role,
        body: String(insertedMsg.body),
        attachmentUrl: insertedMsg.attachment_url ?? null,
        attachmentName: insertedMsg.attachment_name ?? null,
        isRead: Boolean(insertedMsg.is_read),
        readAt: insertedMsg.read_at ?? null,
        createdAt: String(insertedMsg.created_at),
      },
    });
  });

  // ============================================================================
  // 2. VIEWING APPOINTMENTS (REQUEST, ACCEPT/REJECT/RESCHEDULE, CONFIRM, CANCEL)
  // ============================================================================
  router.get('/transactions/viewings', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const agencyIds = await getUserAgencyIds(serviceClient, userId);

    let query = serviceClient
      .from('viewing_appointments')
      .select(`
        *,
        properties(title, cities(name_en), property_categories(slug)),
        buyer:profiles!viewing_appointments_buyer_user_id_fkey(full_name),
        seller:profiles!viewing_appointments_seller_user_id_fkey(full_name)
      `)
      .is('deleted_at', null)
      .order('scheduled_start_at', { ascending: true })
      .limit(100);

    if (agencyIds.length > 0) {
      query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
    } else {
      query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      viewings: (data ?? []).map((r) => mapViewingRow(r as unknown as Record<string, unknown>)),
    });
  });

  router.post('/transactions/viewings', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = requestViewingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid viewing request.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { propertyId, preferredDate, preferredTime, meetingNotes } = parsed.data;
    const { data: prop } = await serviceClient
      .from('properties')
      .select('id, owner_user_id, agency_id, title, moderation_status, availability_status, expires_at, deleted_at')
      .eq('id', propertyId)
      .maybeSingle();

    if (
      !prop ||
      !isPubliclyVisibleProperty({
        moderationStatus: prop.moderation_status,
        availabilityStatus: prop.availability_status,
        expiresAt: prop.expires_at,
        deletedAt: prop.deleted_at,
      })
    ) {
      res.status(404).json({ error: 'Approved listing not found.' });
      return;
    }

    if (prop.owner_user_id === req.authUserId) {
      res.status(400).json({ error: 'You cannot schedule a viewing on your own listing.' });
      return;
    }

    const { scheduledStartAt, scheduledEndAt } = buildDoualaViewingWindowIso(preferredDate, preferredTime);
    if (new Date(scheduledStartAt).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Viewing date and time must be in the future (Africa/Douala).' });
      return;
    }

    // Check conflicts with already accepted/confirmed slots on this property
    const { data: existingSlots } = await serviceClient
      .from('viewing_appointments')
      .select('id, scheduled_start_at, scheduled_end_at, status')
      .eq('property_id', propertyId)
      .in('status', ['accepted', 'confirmed'])
      .is('deleted_at', null);

    const conflict = (existingSlots ?? []).some((s) => {
      const exStart = new Date(String(s.scheduled_start_at)).getTime();
      const exEnd = new Date(String(s.scheduled_end_at)).getTime();
      const candStart = new Date(scheduledStartAt).getTime();
      const candEnd = new Date(scheduledEndAt).getTime();
      return candStart < exEnd && exStart < candEnd;
    });

    if (conflict) {
      res.status(409).json({
        error: 'This viewing slot is already booked on the seller calendar. Please choose another time.',
      });
      return;
    }

    const { data: inserted, error } = await serviceClient
      .from('viewing_appointments')
      .insert({
        property_id: propertyId,
        buyer_user_id: req.authUserId,
        seller_user_id: prop.owner_user_id,
        agency_id: prop.agency_id ?? null,
        preferred_date: preferredDate,
        preferred_time: preferredTime,
        timezone: 'Africa/Douala',
        scheduled_start_at: scheduledStartAt,
        scheduled_end_at: scheduledEndAt,
        meeting_notes: meetingNotes ?? null,
        status: 'pending',
      })
      .select('*')
      .single();

    if (error || !inserted) {
      res.status(400).json({ error: error?.message ?? 'Unable to schedule viewing.' });
      return;
    }

    await dispatchPlatformNotification(serviceClient, {
      userId: prop.owner_user_id,
      propertyId,
      type: 'viewing_requested',
      titleEn: 'New property viewing requested',
      titleFr: 'Nouvelle demande de visite',
      bodyEn: `A buyer requested a viewing for "${prop.title}" on ${preferredDate} at ${preferredTime} (Africa/Douala).`,
      bodyFr: `Un acheteur demande une visite pour "${prop.title}" le ${preferredDate} a ${preferredTime} (Africa/Douala).`,
      sendEmail: true,
      sendPush: true,
    });

    res.status(201).json({ viewing: mapViewingRow(inserted as unknown as Record<string, unknown>) });
  });

  router.post('/transactions/viewings/:id/respond', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const viewingId = req.params.id;
    const parsed = respondViewingSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(viewingId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid viewing ID.' : (parsed.error.issues[0]?.message ?? 'Invalid response.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('viewing_appointments')
      .select('*, properties(title)')
      .eq('id', viewingId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Viewing appointment not found.' });
      return;
    }

    const agencyIds = await getUserAgencyIds(serviceClient, req.authUserId);
    const isBuyer = existing.buyer_user_id === req.authUserId;
    const isSeller =
      existing.seller_user_id === req.authUserId ||
      (existing.agency_id && agencyIds.includes(String(existing.agency_id)));

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Forbidden: you cannot update this viewing.' });
      return;
    }

    const actor = isSeller ? 'seller' : 'buyer';
    const currentStatus = String(existing.status) as ViewingAppointmentStatus;
    const transition = resolveViewingTransition(currentStatus, parsed.data.action, actor);

    if (!transition.allowed) {
      res.status(400).json({ error: transition.reason });
      return;
    }

    const updateFields: Record<string, unknown> = {
      status: transition.nextStatus,
      responded_by_user_id: req.authUserId,
      responded_at: new Date().toISOString(),
    };

    let targetStart = String(existing.scheduled_start_at);
    let targetEnd = String(existing.scheduled_end_at);

    if (parsed.data.action === 'reschedule' && parsed.data.alternateDate && parsed.data.alternateTime) {
      const win = buildDoualaViewingWindowIso(parsed.data.alternateDate, parsed.data.alternateTime);
      targetStart = win.scheduledStartAt;
      targetEnd = win.scheduledEndAt;
      updateFields.proposed_alternate_date = parsed.data.alternateDate;
      updateFields.proposed_alternate_time = parsed.data.alternateTime;
      updateFields.proposed_alternate_at = win.scheduledStartAt;
    } else if (
      currentStatus === 'rescheduled' &&
      (transition.nextStatus === 'confirmed' || transition.nextStatus === 'accepted') &&
      existing.proposed_alternate_date &&
      existing.proposed_alternate_time
    ) {
      const win = buildDoualaViewingWindowIso(
        String(existing.proposed_alternate_date),
        String(existing.proposed_alternate_time),
      );
      targetStart = win.scheduledStartAt;
      targetEnd = win.scheduledEndAt;
      updateFields.preferred_date = existing.proposed_alternate_date;
      updateFields.preferred_time = existing.proposed_alternate_time;
      updateFields.scheduled_start_at = targetStart;
      updateFields.scheduled_end_at = targetEnd;
    }

    if (transition.nextStatus === 'accepted' || transition.nextStatus === 'confirmed') {
      const { data: existingSlots } = await serviceClient
        .from('viewing_appointments')
        .select('id, scheduled_start_at, scheduled_end_at')
        .eq('property_id', existing.property_id)
        .neq('id', viewingId)
        .in('status', ['accepted', 'confirmed'])
        .is('deleted_at', null);

      const conflict = (existingSlots ?? []).some((s) => {
        const exStart = new Date(String(s.scheduled_start_at)).getTime();
        const exEnd = new Date(String(s.scheduled_end_at)).getTime();
        const candStart = new Date(targetStart).getTime();
        const candEnd = new Date(targetEnd).getTime();
        return candStart < exEnd && exStart < candEnd;
      });
      if (conflict) {
        res.status(409).json({ error: 'Selected viewing time conflicts with another confirmed viewing.' });
        return;
      }
    }

    if (transition.nextStatus === 'confirmed') updateFields.confirmed_at = new Date().toISOString();
    if (transition.nextStatus === 'cancelled') {
      updateFields.cancelled_at = new Date().toISOString();
      updateFields.cancellation_reason = parsed.data.notes ?? null;
    } else if (parsed.data.notes) {
      updateFields.seller_response_notes = parsed.data.notes;
    }

    const { data: updated, error } = await serviceClient
      .from('viewing_appointments')
      .update(updateFields)
      .eq('id', viewingId)
      .select('*')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message ?? 'Unable to update viewing appointment.' });
      return;
    }

    const recipientUserId = isSeller ? existing.buyer_user_id : existing.seller_user_id;
    const propTitle = String((existing.properties as { title?: string } | null)?.title ?? 'Property');
    const notifType =
      transition.nextStatus === 'accepted'
        ? 'viewing_accepted'
        : transition.nextStatus === 'confirmed'
          ? 'viewing_confirmed'
          : transition.nextStatus === 'rescheduled'
            ? 'viewing_rescheduled'
            : transition.nextStatus === 'rejected'
              ? 'viewing_rejected'
              : 'viewing_cancelled';

    await dispatchPlatformNotification(serviceClient, {
      userId: recipientUserId,
      propertyId: existing.property_id,
      type: notifType,
      titleEn: `Viewing ${transition.nextStatus}`,
      titleFr: `Visite (${transition.nextStatus})`,
      bodyEn: `Your viewing for "${propTitle}" is now ${transition.nextStatus}.`,
      bodyFr: `Votre visite pour "${propTitle}" est maintenant au statut ${transition.nextStatus}.`,
      sendEmail: true,
      sendPush: true,
    });

    res.json({ viewing: mapViewingRow(updated as unknown as Record<string, unknown>) });
  });

  // ============================================================================
  // 3. PURCHASE OFFERS, COUNTER-OFFERS & HISTORY
  // ============================================================================
  router.get('/transactions/offers', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const agencyIds = await getUserAgencyIds(serviceClient, userId);

    let query = serviceClient
      .from('purchase_offers')
      .select(`
        *,
        properties(title, price_minor_units, moderation_status, cities(name_en), property_categories(slug)),
        buyer:profiles!purchase_offers_buyer_user_id_fkey(full_name),
        seller:profiles!purchase_offers_seller_user_id_fkey(full_name)
      `)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(100);

    if (agencyIds.length > 0) {
      query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
    } else {
      query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`);
    }

    const { data: offerRows, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const offerIds = (offerRows ?? []).map((o) => String(o.id));
    const historyByOffer = new Map<string, Array<Record<string, unknown>>>();

    if (offerIds.length > 0) {
      const { data: histRows } = await serviceClient
        .from('purchase_offer_history')
        .select('*')
        .in('offer_id', offerIds)
        .order('created_at', { ascending: true });

      for (const h of histRows ?? []) {
        const oid = String(h.offer_id);
        const list = historyByOffer.get(oid) ?? [];
        list.push(h as unknown as Record<string, unknown>);
        historyByOffer.set(oid, list);
      }
    }

    const offers = (offerRows ?? []).map((r) =>
      mapOfferRow(r as unknown as Record<string, unknown>, historyByOffer.get(String(r.id)) ?? []),
    );

    res.json({ offers });
  });

  router.post('/transactions/offers', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = submitOfferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid purchase offer payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { propertyId, offerAmountMinorUnits, message, financingNote, idempotencyKey } = parsed.data;
    const { data: prop } = await serviceClient
      .from('properties')
      .select('id, owner_user_id, title, moderation_status, availability_status')
      .eq('id', propertyId)
      .maybeSingle();

    if (!prop) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const { data: offerRow, error } = await serviceClient.rpc('submit_or_respond_offer_atomic', {
      p_action: 'submit',
      p_actor_user_id: req.authUserId,
      p_property_id: propertyId,
      p_amount_minor_units: offerAmountMinorUnits,
      p_message: message ?? null,
      p_financing_note: financingNote ?? null,
      p_idempotency_key: idempotencyKey ?? null,
    });

    if (error || !offerRow) {
      res.status(400).json({ error: error?.message ?? 'Unable to submit purchase offer.' });
      return;
    }

    await dispatchPlatformNotification(serviceClient, {
      userId: prop.owner_user_id,
      propertyId,
      type: 'offer_received',
      titleEn: 'New purchase offer received',
      titleFr: 'Nouvelle offre d’achat recue',
      bodyEn: `A buyer submitted an offer of ${offerAmountMinorUnits.toLocaleString()} XAF for "${prop.title}".`,
      bodyFr: `Un acheteur a soumis une offre de ${offerAmountMinorUnits.toLocaleString()} XAF pour "${prop.title}".`,
      sendEmail: true,
      sendPush: true,
    });

    res.status(201).json({ offer: offerRow });
  });

  router.post('/transactions/offers/:id/respond', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const offerId = req.params.id;
    const parsed = respondOfferSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(offerId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid offer ID.' : (parsed.error.issues[0]?.message ?? 'Invalid offer response.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('purchase_offers')
      .select('*, properties(title)')
      .eq('id', offerId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Purchase offer not found.' });
      return;
    }

    const agencyIds = await getUserAgencyIds(serviceClient, req.authUserId);
    const isBuyer = existing.buyer_user_id === req.authUserId;
    const isSeller =
      existing.seller_user_id === req.authUserId ||
      (existing.agency_id && agencyIds.includes(String(existing.agency_id)));

    if (!isBuyer && !isSeller) {
      res.status(403).json({ error: 'Forbidden: you are not authorized to respond to this offer.' });
      return;
    }

    const transition = isAllowedOfferTransition(
      String(existing.status) as PurchaseOfferStatus,
      parsed.data.action,
      isSeller ? 'seller' : 'buyer',
    );
    if (!transition.allowed) {
      res.status(400).json({ error: transition.reason });
      return;
    }

    const { data: updatedOffer, error } = await serviceClient.rpc('submit_or_respond_offer_atomic', {
      p_action: parsed.data.action,
      p_actor_user_id: req.authUserId,
      p_offer_id: offerId,
      p_counter_amount_minor_units: parsed.data.counterAmountMinorUnits ?? null,
      p_message: parsed.data.message ?? null,
    });

    if (error || !updatedOffer) {
      res.status(400).json({ error: error?.message ?? 'Unable to update purchase offer.' });
      return;
    }

    const recipientUserId = isSeller ? existing.buyer_user_id : existing.seller_user_id;
    const propTitle = String((existing.properties as { title?: string } | null)?.title ?? 'Property');
    const notifType =
      transition.nextStatus === 'ACCEPTED'
        ? 'offer_accepted'
        : transition.nextStatus === 'REJECTED'
          ? 'offer_rejected'
          : transition.nextStatus === 'COUNTERED'
            ? 'offer_countered'
            : 'offer_withdrawn';

    await dispatchPlatformNotification(serviceClient, {
      userId: recipientUserId,
      propertyId: existing.property_id,
      type: notifType,
      titleEn: `Offer ${transition.nextStatus.toLowerCase()}`,
      titleFr: `Offre (${transition.nextStatus.toLowerCase()})`,
      bodyEn: `Update on "${propTitle}": offer is now ${transition.nextStatus}.`,
      bodyFr: `Mise a jour pour "${propTitle}" : l’offre est desormais ${transition.nextStatus}.`,
      sendEmail: true,
      sendPush: true,
    });

    res.json({ offer: updatedOffer });
  });

  // ============================================================================
  // 4. BUYER DASHBOARD AGGREGATION
  // ============================================================================
  router.get('/buyer/dashboard', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;

    const [savedRes, recentRes, convRes, viewRes, offerRes, notifRes] = await Promise.all([
      serviceClient
        .from('saved_properties')
        .select(`property_id, properties(${PROPERTY_SELECT_QUERY})`)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
      serviceClient
        .from('recently_viewed_properties')
        .select(`property_id, properties(${PROPERTY_SELECT_QUERY})`)
        .eq('user_id', userId)
        .order('viewed_at', { ascending: false })
        .limit(12),
      serviceClient
        .from('conversations')
        .select(`
          *,
          properties(title, price_minor_units, cities(name_en), property_categories(slug)),
          buyer:profiles!conversations_buyer_user_id_fkey(full_name),
          seller:profiles!conversations_seller_user_id_fkey(full_name),
          agencies(name)
        `)
        .eq('buyer_user_id', userId)
        .is('deleted_at', null)
        .order('last_message_at', { ascending: false })
        .limit(30),
      serviceClient
        .from('viewing_appointments')
        .select(`
          *,
          properties(title, cities(name_en), property_categories(slug)),
          buyer:profiles!viewing_appointments_buyer_user_id_fkey(full_name),
          seller:profiles!viewing_appointments_seller_user_id_fkey(full_name)
        `)
        .eq('buyer_user_id', userId)
        .is('deleted_at', null)
        .order('scheduled_start_at', { ascending: true })
        .limit(30),
      serviceClient
        .from('purchase_offers')
        .select(`
          *,
          properties(title, price_minor_units, moderation_status, cities(name_en), property_categories(slug)),
          buyer:profiles!purchase_offers_buyer_user_id_fkey(full_name),
          seller:profiles!purchase_offers_seller_user_id_fkey(full_name)
        `)
        .eq('buyer_user_id', userId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(30),
      serviceClient
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    const offerIds = (offerRes.data ?? []).map((o) => String(o.id));
    const historyByOffer = new Map<string, Array<Record<string, unknown>>>();
    if (offerIds.length > 0) {
      const { data: histRows } = await serviceClient
        .from('purchase_offer_history')
        .select('*')
        .in('offer_id', offerIds)
        .order('created_at', { ascending: true });
      for (const h of histRows ?? []) {
        const oid = String(h.offer_id);
        const list = historyByOffer.get(oid) ?? [];
        list.push(h as unknown as Record<string, unknown>);
        historyByOffer.set(oid, list);
      }
    }

    const savedRaw = (savedRes.data ?? [])
      .map((r) => (r.properties ? mapSupabasePropertyRow(r.properties as unknown as Record<string, unknown>) : null))
      .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)));

    const recentRaw = (recentRes.data ?? [])
      .map((r) => (r.properties ? mapSupabasePropertyRow(r.properties as unknown as Record<string, unknown>) : null))
      .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)));

    const [savedProperties, recentlyViewed] = await Promise.all([
      Promise.all(savedRaw.map((p) => resolvePropertySignedMedia(serviceClient, p))),
      Promise.all(recentRaw.map((p) => resolvePropertySignedMedia(serviceClient, p))),
    ]);

    res.json({
      savedProperties,
      recentlyViewed,
      conversations: (convRes.data ?? []).map((r) => mapConversationRow(r as unknown as Record<string, unknown>)),
      viewings: (viewRes.data ?? []).map((r) => mapViewingRow(r as unknown as Record<string, unknown>)),
      offers: (offerRes.data ?? []).map((r) =>
        mapOfferRow(r as unknown as Record<string, unknown>, historyByOffer.get(String(r.id)) ?? []),
      ),
      notifications: (notifRes.data ?? []).map((n) => ({
        id: String(n.id),
        userId: String(n.user_id),
        propertyId: n.property_id ? String(n.property_id) : null,
        type: n.type,
        titleEn: String(n.title_en),
        titleFr: String(n.title_fr),
        bodyEn: String(n.body_en),
        bodyFr: String(n.body_fr),
        isRead: Boolean(n.is_read),
        readAt: n.read_at ? String(n.read_at) : null,
        createdAt: String(n.created_at),
      })),
    });
  });

  // ============================================================================
  // 5. PRIVATE SUPPORTING DOCUMENTS (OWNER / AGENCY / ADMIN ONLY — NEVER PUBLIC)
  // ============================================================================
  router.get('/owner/properties/:id/documents', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: 'Invalid property ID.' });
      return;
    }

    const access = await canAccessPropertyAsManager(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: private property documents are restricted to listing managers and admins.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('property_documents')
      .select('*')
      .eq('property_id', propertyId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const documents: PropertyDocumentRecord[] = await Promise.all(
      (data ?? []).map(async (d) => {
        const { data: signed } = await serviceClient.storage
          .from('property-documents')
          .createSignedUrl(String(d.storage_path), 900);
        return {
          id: String(d.id),
          propertyId: String(d.property_id),
          uploadedBy: String(d.uploaded_by),
          documentType: d.document_type as PropertyDocumentRecord['documentType'],
          title: String(d.title),
          storageBucket: 'property-documents',
          storagePath: String(d.storage_path),
          mimeType: String(d.mime_type),
          fileSizeBytes: Number(d.file_size_bytes),
          reviewStatus: d.review_status as PropertyDocumentRecord['reviewStatus'],
          reviewNotes: d.review_notes ? String(d.review_notes) : null,
          signedUrl: signed?.signedUrl ?? null,
          createdAt: String(d.created_at),
        };
      }),
    );

    res.json({ documents });
  });

  router.post('/owner/documents/signed-upload', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = privateDocumentUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid document descriptor.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Storage service unavailable.' });
      return;
    }

    const { propertyId, mimeType } = parsed.data;
    const access = await canAccessPropertyAsManager(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot upload supporting documents for another user listing.' });
      return;
    }

    const ext = docExtensionFromMime(mimeType);
    const storagePath = `${req.authUserId}/${propertyId}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await serviceClient.storage
      .from('property-documents')
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      res.status(400).json({ error: error?.message ?? 'Unable to generate private document upload URL.' });
      return;
    }

    res.json({
      bucket: 'property-documents',
      storagePath,
      signedUrl: data.signedUrl,
      token: data.token,
    });
  });

  router.post('/owner/properties/:id/documents', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const parsed = privateDocumentDescriptorSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid property ID.' : (parsed.error.issues[0]?.message ?? 'Invalid document metadata.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const access = await canAccessPropertyAsManager(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot attach documents to this listing.' });
      return;
    }

    const { documentType, title, storagePath, mimeType, fileSizeBytes } = parsed.data;
    if (!storagePath.includes(`/${propertyId}/`)) {
      res.status(403).json({ error: 'Invalid document storage path scope.' });
      return;
    }

    const { data: docRow, error } = await serviceClient
      .from('property_documents')
      .insert({
        property_id: propertyId,
        uploaded_by: req.authUserId,
        document_type: documentType,
        title,
        storage_bucket: 'property-documents',
        storage_path: storagePath,
        mime_type: mimeType,
        file_size_bytes: fileSizeBytes,
        review_status: 'seller_uploaded',
      })
      .select('*')
      .single();

    if (error || !docRow) {
      res.status(400).json({ error: error?.message ?? 'Unable to save document record.' });
      return;
    }

    res.status(201).json({ document: docRow });
  });

  // ============================================================================
  // 6. ADMIN PHASE 5 MODERATION, REPORTS TRIAGE, DUPLICATES & ACCOUNT REVIEW
  // ============================================================================
  router.get('/admin/reports', requireAuthenticatedUser, requireAdmin, async (_req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('property_reports')
      .select(`
        *,
        properties(title, moderation_status, cities(name_en)),
        reporter:profiles!property_reports_reporter_user_id_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const reports = (data ?? []).map((r) => {
      const propRel = r.properties as { title?: string; moderation_status?: string; cities?: { name_en?: string } | null } | null;
      const repRel = r.reporter as { full_name?: string } | null;
      return {
        id: String(r.id),
        propertyId: String(r.property_id),
        propertyTitle: String(propRel?.title ?? 'Reported Listing'),
        propertyCity: String(propRel?.cities?.name_en ?? 'Cameroon'),
        propertyModerationStatus: String(propRel?.moderation_status ?? 'published'),
        reporterUserId: String(r.reporter_user_id),
        reporterName: String(repRel?.full_name ?? 'User'),
        reason: String(r.reason),
        details: r.details ? String(r.details) : null,
        status: String(r.status),
        resolutionAction: r.resolution_action ? String(r.resolution_action) : null,
        resolutionNotes: r.resolution_notes ? String(r.resolution_notes) : null,
        resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
        createdAt: String(r.created_at),
      };
    });

    res.json({ reports });
  });

  router.post('/admin/reports/:id/resolve', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const reportId = req.params.id;
    const parsed = adminReportResolveSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(reportId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid report ID.' : (parsed.error.issues[0]?.message ?? 'Invalid resolution payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: report } = await serviceClient
      .from('property_reports')
      .select('id, property_id, properties(owner_user_id, title, moderation_status)')
      .eq('id', reportId)
      .maybeSingle();

    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const { status, resolutionAction, resolutionNotes } = parsed.data;

    await serviceClient
      .from('property_reports')
      .update({
        status,
        resolution_action: resolutionAction,
        resolution_notes: resolutionNotes,
        reviewed_by_user_id: req.authUserId,
        resolved_at: status === 'resolved' || status === 'dismissed' ? nowIso : null,
      })
      .eq('id', reportId);

    const propRel = report.properties as unknown as {
      owner_user_id?: string;
      title?: string;
      moderation_status?: string;
    } | null;

    if (resolutionAction === 'listing_suspended' || resolutionAction === 'marked_duplicate') {
      await serviceClient
        .from('properties')
        .update({
          moderation_status: 'suspended',
          published_at: null,
          rejection_reason: resolutionNotes,
          moderation_notes: resolutionNotes,
        })
        .eq('id', report.property_id);

      await serviceClient.from('listing_moderation_history').insert({
        property_id: report.property_id,
        reviewer_user_id: req.authUserId,
        action: resolutionAction,
        from_status: propRel?.moderation_status ?? null,
        to_status: 'suspended',
        notes: resolutionNotes,
      });

      if (propRel?.owner_user_id) {
        await dispatchPlatformNotification(serviceClient, {
          userId: propRel.owner_user_id,
          propertyId: report.property_id,
          type: 'listing_suspended',
          titleEn: 'Listing suspended following report review',
          titleFr: 'Annonce suspendue suite a un signalement',
          bodyEn: resolutionNotes,
          bodyFr: resolutionNotes,
          sendEmail: true,
          sendPush: true,
        });
      }
    } else if (resolutionAction === 'corrections_requested') {
      await serviceClient
        .from('properties')
        .update({
          moderation_status: 'needs_correction',
          published_at: null,
          moderation_notes: resolutionNotes,
        })
        .eq('id', report.property_id);

      if (propRel?.owner_user_id) {
        await dispatchPlatformNotification(serviceClient, {
          userId: propRel.owner_user_id,
          propertyId: report.property_id,
          type: 'listing_corrections_requested',
          titleEn: 'Corrections requested following review',
          titleFr: 'Corrections demandees apres verification',
          bodyEn: resolutionNotes,
          bodyFr: resolutionNotes,
          sendEmail: true,
          sendPush: true,
        });
      }
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'report.resolved',
      resource_type: 'property_reports',
      resource_id: reportId,
      severity: resolutionAction === 'listing_suspended' ? 'warning' : 'info',
      metadata: { status, resolutionAction, propertyId: report.property_id },
    });

    res.json({ ok: true, reportId, status, resolutionAction });
  });

  router.get('/admin/listings/duplicates', requireAuthenticatedUser, requireAdmin, async (_req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('properties')
      .select(`
        id, title, property_type, price_minor_units, moderation_status, created_at, owner_user_id,
        cities(slug),
        profiles!properties_owner_user_id_fkey(full_name)
      `)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(300);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const normalized = (data ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title ?? ''),
      citySlug: String((row.cities as { slug?: string } | null)?.slug ?? ''),
      propertyType: String(row.property_type ?? ''),
      priceMinorUnits: Number(row.price_minor_units ?? 0),
      ownerId: String(row.owner_user_id),
      ownerName: String((row.profiles as { full_name?: string } | null)?.full_name ?? 'Owner'),
      moderationStatus: String(row.moderation_status ?? 'draft'),
      createdAt: String(row.created_at),
    }));

    const clusters = detectDuplicateListingClusters(normalized);
    res.json({ clusters });
  });

  router.get('/admin/listings/:id/history', requireAuthenticatedUser, requireAdmin, async (req, res) => {
    const propertyId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: 'Invalid property ID.' });
      return;
    }

    const [{ data: statusRows }, { data: modRows }, { data: docRows }] = await Promise.all([
      serviceClient
        .from('listing_status_history')
        .select('*')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false }),
      serviceClient
        .from('listing_moderation_history')
        .select('*')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false }),
      serviceClient
        .from('property_documents')
        .select('*')
        .eq('property_id', propertyId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
    ]);

    const documents = await Promise.all(
      (docRows ?? []).map(async (d) => {
        const { data: signed } = await serviceClient.storage
          .from('property-documents')
          .createSignedUrl(String(d.storage_path), 900);
        return {
          id: String(d.id),
          title: String(d.title),
          documentType: String(d.document_type),
          reviewStatus: String(d.review_status),
          mimeType: String(d.mime_type),
          fileSizeBytes: Number(d.file_size_bytes),
          signedUrl: signed?.signedUrl ?? null,
          createdAt: String(d.created_at),
        };
      }),
    );

    res.json({
      statusHistory: statusRows ?? [],
      moderationHistory: modRows ?? [],
      documents,
    });
  });

  router.post('/admin/accounts/:userId/review', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const targetUserId = req.params.userId;
    const verificationStatus = req.body?.verificationStatus;
    const isSuspended = req.body?.isSuspended;
    if (!UUID_RE.test(targetUserId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (['unverified', 'pending', 'verified', 'rejected'].includes(verificationStatus)) {
      updates.verification_status = verificationStatus;
    }
    if (typeof isSuspended === 'boolean') {
      updates.is_suspended = isSuspended;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: 'Provide verificationStatus or isSuspended.' });
      return;
    }

    const { error } = await serviceClient.from('profiles').update(updates).eq('id', targetUserId);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'admin.account_reviewed',
      resource_type: 'profiles',
      resource_id: targetUserId,
      severity: isSuspended ? 'warning' : 'info',
      metadata: updates,
    });

    res.json({ ok: true, targetUserId, ...updates });
  });

  router.post('/admin/agencies/:agencyId/review', requireAuthenticatedUser, requireAdmin, async (req: MarketplaceAuthRequest, res) => {
    const agencyId = req.params.agencyId;
    const verificationStatus = req.body?.verificationStatus;
    if (!UUID_RE.test(agencyId) || !['pending', 'verified', 'rejected'].includes(verificationStatus)) {
      res.status(400).json({ error: 'Invalid agency ID or verification status.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { error } = await serviceClient
      .from('agencies')
      .update({ verification_status: verificationStatus })
      .eq('id', agencyId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'admin.agency_reviewed',
      resource_type: 'agencies',
      resource_id: agencyId,
      severity: 'info',
      metadata: { verificationStatus },
    });

    res.json({ ok: true, agencyId, verificationStatus });
  });

  // ============================================================================
  // ADMIN TRANSACTION & MODERATION OVERSIGHT ENDPOINTS
  // ============================================================================
  router.get('/admin/transactions/viewings', requireAuthenticatedUser, requireAdmin, async (req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

    let query = serviceClient
      .from('viewing_appointments')
      .select(`
        *,
        properties(title, cities(name_en), property_categories(slug)),
        buyer:profiles!viewing_appointments_buyer_user_id_fkey(full_name),
        seller:profiles!viewing_appointments_seller_user_id_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      res.json({ viewings: [], error: error.message });
      return;
    }

    res.json({
      viewings: (data ?? []).map((row) => mapViewingRow(row as unknown as Record<string, unknown>)),
    });
  });

  router.get('/admin/transactions/offers', requireAuthenticatedUser, requireAdmin, async (req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

    let query = serviceClient
      .from('purchase_offers')
      .select(`
        *,
        properties(title, price_minor_units, moderation_status, cities(name_en), property_categories(slug)),
        buyer:profiles!purchase_offers_buyer_user_id_fkey(full_name),
        seller:profiles!purchase_offers_seller_user_id_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    if (statusFilter && statusFilter !== 'all') {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      res.json({ offers: [], error: error.message });
      return;
    }

    res.json({
      offers: (data ?? []).map((row) => mapOfferRow(row as unknown as Record<string, unknown>, [])),
    });
  });

  router.get('/admin/moderation/history', requireAuthenticatedUser, requireAdmin, async (_req, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('listing_moderation_history')
      .select(`
        id, property_id, actor_user_id, action, from_status, to_status, notes, created_at,
        properties(title, cities(name_en)),
        actor:profiles!listing_moderation_history_actor_user_id_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.json({ history: [], error: error.message });
      return;
    }

    const history = (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const prop = r.properties as { title?: string; cities?: { name_en?: string } | null } | null;
      const actor = r.actor as { full_name?: string } | null;
      return {
        id: String(r.id),
        propertyId: String(r.property_id),
        propertyTitle: prop?.title ? String(prop.title) : `Listing #${String(r.property_id).slice(0, 8)}`,
        propertyCity: prop?.cities?.name_en ? String(prop.cities.name_en) : 'Cameroon',
        actorName: actor?.full_name ? String(actor.full_name) : 'Administrator',
        action: String(r.action),
        fromStatus: r.from_status ? String(r.from_status) : null,
        toStatus: String(r.to_status),
        notes: r.notes ? String(r.notes) : null,
        createdAt: String(r.created_at),
      };
    });

    res.json({ history });
  });

  return router;
}
