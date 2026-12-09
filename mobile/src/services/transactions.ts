import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { MEDIA_CONSTRAINTS } from '../../../shared/constants/marketplace';
import {
  buildDoualaViewingWindowIso,
  computePricePerSqmMinorUnits,
  hasViewingSlotConflict,
  isAllowedOfferTransition,
  privateDocumentUploadSchema,
  requestViewingSchema,
  resolveViewingTransition,
  respondOfferSchema,
  respondViewingSchema,
  sendMessageSchema,
  startConversationSchema,
  submitOfferSchema,
} from '../../../shared/validation/transactions';
import { isPubliclyVisibleProperty } from '../../../shared/validation/marketplace';
import type {
  BuyerDashboardSummary,
  ConversationMessageRecord,
  ConversationRecord,
  OwnerNotificationItem,
  PrivateDocumentType,
  PropertyDocumentRecord,
  PropertyListing,
  PurchaseOfferHistoryItem,
  PurchaseOfferRecord,
  PurchaseOfferStatus,
  ViewingAppointmentRecord,
  ViewingAppointmentStatus,
} from '../../../shared/types/marketplace';
import {
  mapMobileRowToPropertyListing,
  MOBILE_PROPERTY_SELECT,
  resolveMobileSignedMedia,
} from './marketplace';

function mapMobileConversationRow(row: Record<string, unknown>): ConversationRecord {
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
    propertyCategorySlug: (propRel?.property_categories?.slug ??
      'residential-buy') as ConversationRecord['propertyCategorySlug'],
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

function mapMobileViewingRow(row: Record<string, unknown>): ViewingAppointmentRecord {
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
    propertyCategorySlug: (propRel?.property_categories?.slug ??
      'residential-buy') as ViewingAppointmentRecord['propertyCategorySlug'],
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

function mapMobileOfferRow(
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
    propertyCategorySlug: (propRel?.property_categories?.slug ??
      'residential-buy') as PurchaseOfferRecord['propertyCategorySlug'],
    propertyModerationStatus: (propRel?.moderation_status ??
      'published') as PurchaseOfferRecord['propertyModerationStatus'],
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

async function getActiveAgencyIds(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data } = await supabase
    .from('agency_members')
    .select('agency_id')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);
  return (data ?? []).map((r) => String(r.agency_id));
}

export async function incrementMobilePropertyView(propertyId: string): Promise<void> {
  if (!supabase || !propertyId) return;
  try {
    await supabase.rpc('increment_property_view_count', {
      target_property_id: propertyId,
    });
  } catch {
    // Non-blocking view counter
  }
}

export async function fetchSameSellerAndSimilarProperties(
  property: PropertyListing,
): Promise<{ sameSeller: PropertyListing[]; similar: PropertyListing[] }> {
  if (!supabase) return { sameSeller: [], similar: [] };
  const nowIso = new Date().toISOString();

  const [sellerRes, similarRes] = await Promise.all([
    supabase
      .from('properties')
      .select(MOBILE_PROPERTY_SELECT)
      .is('deleted_at', null)
      .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
      .eq('availability_status', 'available')
      .eq('owner_user_id', property.ownerId)
      .neq('id', property.id)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .limit(4),
    supabase
      .from('properties')
      .select(MOBILE_PROPERTY_SELECT)
      .is('deleted_at', null)
      .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
      .eq('availability_status', 'available')
      .eq('listing_type', property.listingType)
      .neq('id', property.id)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(8),
  ]);

  const sameSellerRaw = (sellerRes.data ?? [])
    .map((r) => mapMobileRowToPropertyListing(r as Record<string, unknown>))
    .filter((p) => isPubliclyVisibleProperty(p));

  const similarRaw = (similarRes.data ?? [])
    .map((r) => mapMobileRowToPropertyListing(r as Record<string, unknown>))
    .filter((p) => isPubliclyVisibleProperty(p) && p.ownerId !== property.ownerId)
    .slice(0, 4);

  const [sameSeller, similar] = await Promise.all([
    resolveMobileSignedMedia(sameSellerRaw),
    resolveMobileSignedMedia(similarRaw),
  ]);

  return { sameSeller, similar };
}

export async function fetchMobileConversations(userId: string): Promise<ConversationRecord[]> {
  if (!supabase || !userId) return [];
  const agencyIds = await getActiveAgencyIds(userId);
  let query = supabase
    .from('conversations')
    .select(
      `
      *,
      properties(title, price_minor_units, cities(name_en), property_categories(slug)),
      buyer:profiles!conversations_buyer_user_id_fkey(full_name),
      seller:profiles!conversations_seller_user_id_fkey(full_name),
      agencies(name)
    `,
    )
    .is('deleted_at', null)
    .order('last_message_at', { ascending: false })
    .limit(100);

  if (agencyIds.length > 0) {
    query = query.or(
      `buyer_user_id.eq.${userId},seller_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
    );
  } else {
    query = query.or(
      `buyer_user_id.eq.${userId},seller_user_id.eq.${userId},assigned_agent_user_id.eq.${userId}`,
    );
  }

  const { data } = await query;
  return (data ?? []).map((r) => mapMobileConversationRow(r as unknown as Record<string, unknown>));
}

export async function startMobileConversation(
  userId: string,
  payload: {
    propertyId: string;
    enquiryType: 'general' | 'rental' | 'purchase' | 'viewing' | 'commercial_lease' | 'land_enquiry';
    subject?: string;
    message: string;
  },
): Promise<{ conversationId?: string; error?: string }> {
  const parsed = startConversationSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid conversation message.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { propertyId, enquiryType, subject, message } = parsed.data;
  const { data: prop } = await supabase
    .from('properties')
    .select(
      'id, owner_user_id, agency_id, assigned_agent_user_id, title, moderation_status, availability_status, expires_at, deleted_at',
    )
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
    return { error: 'Approved listing not found.' };
  }

  if (prop.owner_user_id === userId) {
    return { error: 'You cannot message yourself on your own listing.' };
  }

  const preview = message.slice(0, 140);
  const nowIso = new Date().toISOString();

  const { data: existingConv } = await supabase
    .from('conversations')
    .select('id, seller_unread_count')
    .eq('property_id', propertyId)
    .eq('buyer_user_id', userId)
    .is('deleted_at', null)
    .maybeSingle();

  let conversationId = existingConv?.id ? String(existingConv.id) : null;

  if (!conversationId) {
    const { data: createdConv, error: createErr } = await supabase
      .from('conversations')
      .insert({
        property_id: propertyId,
        buyer_user_id: userId,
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
      return { error: createErr?.message ?? 'Unable to start conversation.' };
    }
    conversationId = String(createdConv.id);
  } else {
    await supabase
      .from('conversations')
      .update({
        last_message_at: nowIso,
        last_message_preview: preview,
        seller_unread_count: Number(existingConv?.seller_unread_count ?? 0) + 1,
        status: 'open',
      })
      .eq('id', conversationId);
  }

  const { error: msgErr } = await supabase.from('conversation_messages').insert({
    conversation_id: conversationId,
    sender_user_id: userId,
    sender_role: 'buyer',
    body: message,
  });

  if (msgErr) return { error: msgErr.message };

  await supabase.from('notifications').insert({
    user_id: prop.owner_user_id,
    property_id: propertyId,
    type: 'message_received',
    title_en: 'New message about your listing',
    title_fr: 'Nouveau message sur votre annonce',
    body_en: `You received a new enquiry regarding "${prop.title}": "${preview}"`,
    body_fr: `Nouveau message recu pour "${prop.title}" : "${preview}"`,
  });

  return { conversationId };
}

export async function fetchMobileConversationMessages(
  conversationId: string,
  userId: string,
): Promise<{ messages: ConversationMessageRecord[]; error?: string }> {
  if (!supabase || !userId) return { messages: [], error: 'Sign in required.' };

  const { data: conv } = await supabase
    .from('conversations')
    .select('id, buyer_user_id')
    .eq('id', conversationId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!conv) return { messages: [], error: 'Conversation not found.' };

  const { data: rows, error } = await supabase
    .from('conversation_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true });

  if (error) return { messages: [], error: error.message };

  const isBuyer = conv.buyer_user_id === userId;
  await Promise.all([
    supabase
      .from('conversation_messages')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .neq('sender_user_id', userId)
      .eq('is_read', false),
    supabase
      .from('conversations')
      .update(isBuyer ? { buyer_unread_count: 0 } : { seller_unread_count: 0 })
      .eq('id', conversationId),
  ]);

  return {
    messages: (rows ?? []).map((m) => ({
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
    })),
  };
}

export async function sendMobileConversationMessage(
  conversationId: string,
  userId: string,
  body: string,
): Promise<{ message?: ConversationMessageRecord; error?: string }> {
  const parsed = sendMessageSchema.safeParse({ body });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid message.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { data: conv } = await supabase
    .from('conversations')
    .select('*, properties(title)')
    .eq('id', conversationId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!conv) return { error: 'Conversation not found.' };

  const agencyIds = await getActiveAgencyIds(userId);
  const isBuyer = conv.buyer_user_id === userId;
  const isSeller =
    conv.seller_user_id === userId ||
    conv.assigned_agent_user_id === userId ||
    (conv.agency_id && agencyIds.includes(String(conv.agency_id)));

  if (!isBuyer && !isSeller) {
    return { error: 'You are not a participant in this conversation.' };
  }

  const senderRole = isBuyer ? 'buyer' : conv.agency_id ? 'agency' : 'seller';
  const preview = parsed.data.body.slice(0, 140);
  const nowIso = new Date().toISOString();

  const { data: inserted, error } = await supabase
    .from('conversation_messages')
    .insert({
      conversation_id: conversationId,
      sender_user_id: userId,
      sender_role: senderRole,
      body: parsed.data.body,
    })
    .select('*')
    .single();

  if (error || !inserted) {
    return { error: error?.message ?? 'Unable to send message.' };
  }

  const recipientUserId = isBuyer ? conv.seller_user_id : conv.buyer_user_id;
  const propTitle = String((conv.properties as { title?: string } | null)?.title ?? 'Property');

  await Promise.all([
    supabase
      .from('conversations')
      .update({
        last_message_at: nowIso,
        last_message_preview: preview,
        buyer_unread_count: isBuyer ? conv.buyer_unread_count : Number(conv.buyer_unread_count ?? 0) + 1,
        seller_unread_count: isBuyer ? Number(conv.seller_unread_count ?? 0) + 1 : conv.seller_unread_count,
      })
      .eq('id', conversationId),
    supabase.from('notifications').insert({
      user_id: recipientUserId,
      property_id: conv.property_id,
      type: 'message_received',
      title_en: 'New message received',
      title_fr: 'Nouveau message recu',
      body_en: `${propTitle}: "${preview}"`,
      body_fr: `${propTitle} : "${preview}"`,
    }),
  ]);

  return {
    message: {
      id: String(inserted.id),
      conversationId: String(inserted.conversation_id),
      senderUserId: String(inserted.sender_user_id),
      senderRole: inserted.sender_role as ConversationMessageRecord['senderRole'],
      body: String(inserted.body),
      attachmentUrl: null,
      attachmentName: null,
      isRead: Boolean(inserted.is_read),
      readAt: inserted.read_at ? String(inserted.read_at) : null,
      createdAt: String(inserted.created_at),
    },
  };
}

export async function fetchMobileViewings(userId: string): Promise<ViewingAppointmentRecord[]> {
  if (!supabase || !userId) return [];
  const agencyIds = await getActiveAgencyIds(userId);
  let query = supabase
    .from('viewing_appointments')
    .select(
      `
      *,
      properties(title, cities(name_en), property_categories(slug)),
      buyer:profiles!viewing_appointments_buyer_user_id_fkey(full_name),
      seller:profiles!viewing_appointments_seller_user_id_fkey(full_name)
    `,
    )
    .is('deleted_at', null)
    .order('scheduled_start_at', { ascending: true })
    .limit(100);

  if (agencyIds.length > 0) {
    query = query.or(
      `buyer_user_id.eq.${userId},seller_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
    );
  } else {
    query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`);
  }

  const { data } = await query;
  return (data ?? []).map((r) => mapMobileViewingRow(r as unknown as Record<string, unknown>));
}

export async function requestMobileViewing(
  userId: string,
  payload: {
    propertyId: string;
    preferredDate: string;
    preferredTime: string;
    meetingNotes?: string;
  },
): Promise<{ viewing?: ViewingAppointmentRecord; error?: string }> {
  const parsed = requestViewingSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid viewing request.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { propertyId, preferredDate, preferredTime, meetingNotes } = parsed.data;
  const { data: prop } = await supabase
    .from('properties')
    .select(
      'id, owner_user_id, agency_id, title, moderation_status, availability_status, expires_at, deleted_at',
    )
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
    return { error: 'Approved listing not found.' };
  }
  if (prop.owner_user_id === userId) {
    return { error: 'You cannot schedule a viewing on your own listing.' };
  }

  const { scheduledStartAt, scheduledEndAt } = buildDoualaViewingWindowIso(preferredDate, preferredTime);
  if (new Date(scheduledStartAt).getTime() <= Date.now()) {
    return { error: 'Viewing date and time must be in the future (Africa/Douala).' };
  }

  const { data: existingSlots } = await supabase
    .from('viewing_appointments')
    .select('id, property_id, scheduled_start_at, scheduled_end_at, status')
    .eq('property_id', propertyId)
    .in('status', ['accepted', 'confirmed'])
    .is('deleted_at', null);

  const conflict = hasViewingSlotConflict(
    (existingSlots ?? []).map((s) => ({
      id: String(s.id),
      propertyId: String(s.property_id),
      scheduledStartAt: String(s.scheduled_start_at),
      scheduledEndAt: String(s.scheduled_end_at),
      status: s.status as ViewingAppointmentStatus,
    })),
    { propertyId, scheduledStartAt, scheduledEndAt },
  );

  if (conflict) {
    return { error: 'This viewing slot is already booked. Please choose another time.' };
  }

  const { data: inserted, error } = await supabase
    .from('viewing_appointments')
    .insert({
      property_id: propertyId,
      buyer_user_id: userId,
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
    return { error: error?.message ?? 'Unable to schedule viewing.' };
  }

  await supabase.from('notifications').insert({
    user_id: prop.owner_user_id,
    property_id: propertyId,
    type: 'viewing_requested',
    title_en: 'New property viewing requested',
    title_fr: 'Nouvelle demande de visite',
    body_en: `A buyer requested a viewing for "${prop.title}" on ${preferredDate} at ${preferredTime} (Africa/Douala).`,
    body_fr: `Un acheteur demande une visite pour "${prop.title}" le ${preferredDate} a ${preferredTime} (Africa/Douala).`,
  });

  return { viewing: mapMobileViewingRow(inserted as unknown as Record<string, unknown>) };
}

export async function respondMobileViewing(
  viewingId: string,
  userId: string,
  payload: {
    action: 'accept' | 'reject' | 'reschedule' | 'confirm' | 'cancel';
    alternateDate?: string;
    alternateTime?: string;
    notes?: string;
  },
): Promise<{ viewing?: ViewingAppointmentRecord; error?: string }> {
  const parsed = respondViewingSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid viewing response.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { data: existing } = await supabase
    .from('viewing_appointments')
    .select('*, properties(title)')
    .eq('id', viewingId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!existing) return { error: 'Viewing appointment not found.' };

  const agencyIds = await getActiveAgencyIds(userId);
  const isSeller =
    existing.seller_user_id === userId ||
    (existing.agency_id && agencyIds.includes(String(existing.agency_id)));
  const isBuyer = existing.buyer_user_id === userId;

  if (!isSeller && !isBuyer) {
    return { error: 'Forbidden: you cannot update this viewing.' };
  }

  const actor = isSeller ? 'seller' : 'buyer';
  const currentStatus = String(existing.status) as ViewingAppointmentStatus;
  const transition = resolveViewingTransition(currentStatus, parsed.data.action, actor);
  if (!transition.allowed) return { error: transition.reason };

  const updateFields: Record<string, unknown> = {
    status: transition.nextStatus,
    responded_by_user_id: userId,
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
    const { data: existingSlots } = await supabase
      .from('viewing_appointments')
      .select('id, property_id, scheduled_start_at, scheduled_end_at, status')
      .eq('property_id', existing.property_id)
      .neq('id', viewingId)
      .in('status', ['accepted', 'confirmed'])
      .is('deleted_at', null);

    const conflict = hasViewingSlotConflict(
      (existingSlots ?? []).map((s) => ({
        id: String(s.id),
        propertyId: String(s.property_id),
        scheduledStartAt: String(s.scheduled_start_at),
        scheduledEndAt: String(s.scheduled_end_at),
        status: s.status as ViewingAppointmentStatus,
      })),
      {
        excludeAppointmentId: viewingId,
        propertyId: String(existing.property_id),
        scheduledStartAt: targetStart,
        scheduledEndAt: targetEnd,
      },
    );
    if (conflict) {
      return { error: 'Selected viewing time conflicts with another confirmed viewing.' };
    }
  }

  if (transition.nextStatus === 'confirmed') updateFields.confirmed_at = new Date().toISOString();
  if (transition.nextStatus === 'cancelled') {
    updateFields.cancelled_at = new Date().toISOString();
    updateFields.cancellation_reason = parsed.data.notes ?? null;
  } else if (parsed.data.notes) {
    updateFields.seller_response_notes = parsed.data.notes;
  }

  const { data: updated, error } = await supabase
    .from('viewing_appointments')
    .update(updateFields)
    .eq('id', viewingId)
    .select('*')
    .single();

  if (error || !updated) {
    return { error: error?.message ?? 'Unable to update viewing.' };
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

  await supabase.from('notifications').insert({
    user_id: recipientUserId,
    property_id: existing.property_id,
    type: notifType,
    title_en: `Viewing ${transition.nextStatus}`,
    title_fr: `Visite (${transition.nextStatus})`,
    body_en: `Your viewing for "${propTitle}" is now ${transition.nextStatus}.`,
    body_fr: `Votre visite pour "${propTitle}" est maintenant au statut ${transition.nextStatus}.`,
  });

  return { viewing: mapMobileViewingRow(updated as unknown as Record<string, unknown>) };
}

export async function fetchMobileOffers(userId: string): Promise<PurchaseOfferRecord[]> {
  if (!supabase || !userId) return [];
  const agencyIds = await getActiveAgencyIds(userId);
  let query = supabase
    .from('purchase_offers')
    .select(
      `
      *,
      properties(title, price_minor_units, moderation_status, cities(name_en), property_categories(slug)),
      buyer:profiles!purchase_offers_buyer_user_id_fkey(full_name),
      seller:profiles!purchase_offers_seller_user_id_fkey(full_name)
    `,
    )
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);

  if (agencyIds.length > 0) {
    query = query.or(
      `buyer_user_id.eq.${userId},seller_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
    );
  } else {
    query = query.or(`buyer_user_id.eq.${userId},seller_user_id.eq.${userId}`);
  }

  const { data: offerRows } = await query;
  const offerIds = (offerRows ?? []).map((o) => String(o.id));
  const historyByOffer = new Map<string, Array<Record<string, unknown>>>();

  if (offerIds.length > 0) {
    const { data: histRows } = await supabase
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

  return (offerRows ?? []).map((r) =>
    mapMobileOfferRow(r as unknown as Record<string, unknown>, historyByOffer.get(String(r.id)) ?? []),
  );
}

export async function submitMobilePurchaseOffer(
  userId: string,
  payload: {
    propertyId: string;
    offerAmountMinorUnits: number;
    message?: string;
    financingNote?: string;
    disclaimerAcknowledged: boolean;
    idempotencyKey?: string;
  },
): Promise<{ offer?: Record<string, unknown>; error?: string }> {
  const parsed = submitOfferSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid offer details.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { propertyId, offerAmountMinorUnits, message, financingNote, idempotencyKey } = parsed.data;
  const { data: prop } = await supabase
    .from('properties')
    .select('id, owner_user_id, title')
    .eq('id', propertyId)
    .maybeSingle();

  if (!prop) return { error: 'Listing not found.' };

  const { data: offerRow, error } = await supabase.rpc('submit_or_respond_offer_atomic', {
    p_action: 'submit',
    p_actor_user_id: userId,
    p_property_id: propertyId,
    p_amount_minor_units: offerAmountMinorUnits,
    p_message: message ?? null,
    p_financing_note: financingNote ?? null,
    p_idempotency_key: idempotencyKey ?? null,
  });

  if (error || !offerRow) {
    return { error: error?.message ?? 'Unable to submit purchase offer.' };
  }

  await supabase.from('notifications').insert({
    user_id: prop.owner_user_id,
    property_id: propertyId,
    type: 'offer_received',
    title_en: 'New purchase offer received',
    title_fr: 'Nouvelle offre d’achat recue',
    body_en: `A buyer submitted an offer of ${offerAmountMinorUnits.toLocaleString()} XAF for "${prop.title}".`,
    body_fr: `Un acheteur a soumis une offre de ${offerAmountMinorUnits.toLocaleString()} XAF pour "${prop.title}".`,
  });

  return { offer: offerRow as Record<string, unknown> };
}

export async function respondMobilePurchaseOffer(
  offerId: string,
  userId: string,
  payload: {
    action: 'accept' | 'reject' | 'counter' | 'withdraw' | 'accept_counter';
    counterAmountMinorUnits?: number;
    message?: string;
  },
): Promise<{ offer?: Record<string, unknown>; error?: string }> {
  const parsed = respondOfferSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid offer action.' };
  }
  if (!supabase || !userId) return { error: 'Sign in required.' };

  const { data: existing } = await supabase
    .from('purchase_offers')
    .select('*, properties(title)')
    .eq('id', offerId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!existing) return { error: 'Purchase offer not found.' };

  const agencyIds = await getActiveAgencyIds(userId);
  const isBuyer = existing.buyer_user_id === userId;
  const isSeller =
    existing.seller_user_id === userId ||
    (existing.agency_id && agencyIds.includes(String(existing.agency_id)));

  if (!isBuyer && !isSeller) {
    return { error: 'Forbidden: you are not authorized to respond to this offer.' };
  }

  const transition = isAllowedOfferTransition(
    String(existing.status) as PurchaseOfferStatus,
    parsed.data.action,
    isSeller ? 'seller' : 'buyer',
  );
  if (!transition.allowed) {
    return { error: transition.reason };
  }

  const { data: updatedOffer, error } = await supabase.rpc('submit_or_respond_offer_atomic', {
    p_action: parsed.data.action,
    p_actor_user_id: userId,
    p_offer_id: offerId,
    p_counter_amount_minor_units: parsed.data.counterAmountMinorUnits ?? null,
    p_message: parsed.data.message ?? null,
  });

  if (error || !updatedOffer) {
    return { error: error?.message ?? 'Unable to update offer.' };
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

  await supabase.from('notifications').insert({
    user_id: recipientUserId,
    property_id: existing.property_id,
    type: notifType,
    title_en: `Offer ${transition.nextStatus.toLowerCase()}`,
    title_fr: `Offre (${transition.nextStatus.toLowerCase()})`,
    body_en: `Update on "${propTitle}": offer is now ${transition.nextStatus}.`,
    body_fr: `Mise a jour pour "${propTitle}" : l’offre est desormais ${transition.nextStatus}.`,
  });

  return { offer: updatedOffer as Record<string, unknown> };
}

export async function fetchMobileBuyerDashboard(userId: string): Promise<BuyerDashboardSummary> {
  if (!supabase || !userId) {
    return {
      savedProperties: [],
      recentlyViewed: [],
      conversations: [],
      viewings: [],
      offers: [],
      notifications: [],
    };
  }

  const [savedRes, recentRes, convRes, viewRes, offerRes, notifRes] = await Promise.all([
    supabase
      .from('saved_properties')
      .select(`property_id, properties(${MOBILE_PROPERTY_SELECT})`)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('recently_viewed_properties')
      .select(`property_id, properties(${MOBILE_PROPERTY_SELECT})`)
      .eq('user_id', userId)
      .order('viewed_at', { ascending: false })
      .limit(12),
    supabase
      .from('conversations')
      .select(
        `
        *,
        properties(title, price_minor_units, cities(name_en), property_categories(slug)),
        buyer:profiles!conversations_buyer_user_id_fkey(full_name),
        seller:profiles!conversations_seller_user_id_fkey(full_name),
        agencies(name)
      `,
      )
      .eq('buyer_user_id', userId)
      .is('deleted_at', null)
      .order('last_message_at', { ascending: false })
      .limit(40),
    supabase
      .from('viewing_appointments')
      .select(
        `
        *,
        properties(title, cities(name_en), property_categories(slug)),
        buyer:profiles!viewing_appointments_buyer_user_id_fkey(full_name),
        seller:profiles!viewing_appointments_seller_user_id_fkey(full_name)
      `,
      )
      .eq('buyer_user_id', userId)
      .is('deleted_at', null)
      .order('scheduled_start_at', { ascending: true })
      .limit(40),
    supabase
      .from('purchase_offers')
      .select(
        `
        *,
        properties(title, price_minor_units, moderation_status, cities(name_en), property_categories(slug)),
        buyer:profiles!purchase_offers_buyer_user_id_fkey(full_name),
        seller:profiles!purchase_offers_seller_user_id_fkey(full_name)
      `,
      )
      .eq('buyer_user_id', userId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(40),
    supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const savedRaw = (savedRes.data ?? [])
    .map((r) => {
      const p = r.properties as unknown as Record<string, unknown> | null;
      return p ? mapMobileRowToPropertyListing(p) : null;
    })
    .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)));

  const recentRaw = (recentRes.data ?? [])
    .map((r) => {
      const p = r.properties as unknown as Record<string, unknown> | null;
      return p ? mapMobileRowToPropertyListing(p) : null;
    })
    .filter((p): p is PropertyListing => Boolean(p && isPubliclyVisibleProperty(p)));

  const offerIds = (offerRes.data ?? []).map((o) => String(o.id));
  const historyByOffer = new Map<string, Array<Record<string, unknown>>>();
  if (offerIds.length > 0) {
    const { data: histRows } = await supabase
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

  const [savedProperties, recentlyViewed] = await Promise.all([
    resolveMobileSignedMedia(savedRaw),
    resolveMobileSignedMedia(recentRaw),
  ]);

  const notifications: OwnerNotificationItem[] = (notifRes.data ?? []).map((n) => ({
    id: String(n.id),
    userId: String(n.user_id),
    propertyId: n.property_id ? String(n.property_id) : null,
    reservationId: n.reservation_id ? String(n.reservation_id) : null,
    type: String(n.type) as OwnerNotificationItem['type'],
    titleEn: String(n.title_en ?? ''),
    titleFr: String(n.title_fr ?? ''),
    bodyEn: String(n.body_en ?? ''),
    bodyFr: String(n.body_fr ?? ''),
    isRead: Boolean(n.is_read),
    readAt: n.read_at ? String(n.read_at) : null,
    createdAt: String(n.created_at),
  }));

  return {
    savedProperties,
    recentlyViewed,
    conversations: (convRes.data ?? []).map((r) =>
      mapMobileConversationRow(r as unknown as Record<string, unknown>),
    ),
    viewings: (viewRes.data ?? []).map((r) =>
      mapMobileViewingRow(r as unknown as Record<string, unknown>),
    ),
    offers: (offerRes.data ?? []).map((r) =>
      mapMobileOfferRow(r as unknown as Record<string, unknown>, historyByOffer.get(String(r.id)) ?? []),
    ),
    notifications,
  };
}

export async function fetchMobilePropertyDocuments(
  propertyId: string,
): Promise<{ documents: PropertyDocumentRecord[]; error?: string }> {
  if (!supabase || !propertyId) return { documents: [] };
  const { data: rows, error } = await supabase
    .from('property_documents')
    .select('*')
    .eq('property_id', propertyId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  if (error) return { documents: [], error: error.message };

  const documents = await Promise.all(
    (rows ?? []).map(async (d) => {
      const { data: signed } = await supabase!.storage
        .from('property-documents')
        .createSignedUrl(String(d.storage_path), 900);
      return {
        id: String(d.id),
        propertyId: String(d.property_id),
        uploadedBy: String(d.uploaded_by),
        documentType: String(d.document_type) as PrivateDocumentType,
        title: String(d.title),
        storageBucket: 'property-documents' as const,
        storagePath: String(d.storage_path),
        mimeType: String(d.mime_type),
        fileSizeBytes: Number(d.file_size_bytes),
        reviewStatus: String(d.review_status) as PropertyDocumentRecord['reviewStatus'],
        reviewNotes: d.review_notes ? String(d.review_notes) : null,
        signedUrl: signed?.signedUrl ?? null,
        createdAt: String(d.created_at),
      };
    }),
  );

  return { documents };
}

export async function uploadMobilePrivateDocument(
  userId: string,
  propertyId: string,
  payload: {
    documentType: PrivateDocumentType;
    title: string;
    file?: File;
    uri?: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes?: number;
  },
): Promise<{ document?: PropertyDocumentRecord; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };

  let uploadBody: Blob;
  if (payload.file) {
    uploadBody = payload.file;
  } else if (payload.uri) {
    const resp = await fetch(payload.uri);
    uploadBody = await resp.blob();
  } else {
    return { error: 'No document file selected.' };
  }

  const size = payload.fileSizeBytes ?? uploadBody.size;
  const parsed = privateDocumentUploadSchema.safeParse({
    propertyId,
    documentType: payload.documentType,
    title: payload.title,
    mimeType: payload.mimeType,
    fileSizeBytes: size,
    fileName: payload.fileName,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid document file.' };
  }
  if (uploadBody.size > MEDIA_CONSTRAINTS.maxDocumentBytes) {
    return { error: 'Document exceeds 15 MB limit.' };
  }

  const safeName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `${userId}/${propertyId}/${Date.now()}-${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from('property-documents')
    .upload(storagePath, uploadBody, {
      contentType: parsed.data.mimeType,
      upsert: false,
    });

  if (uploadErr) return { error: uploadErr.message };

  const { data: inserted, error: insErr } = await supabase
    .from('property_documents')
    .insert({
      property_id: propertyId,
      uploaded_by: userId,
      document_type: parsed.data.documentType,
      title: parsed.data.title,
      storage_bucket: 'property-documents',
      storage_path: storagePath,
      mime_type: parsed.data.mimeType,
      file_size_bytes: uploadBody.size,
      review_status: 'seller_uploaded',
    })
    .select('*')
    .single();

  if (insErr || !inserted) {
    return { error: insErr?.message ?? 'Unable to record document metadata.' };
  }

  const { data: signed } = await supabase.storage
    .from('property-documents')
    .createSignedUrl(storagePath, 900);

  return {
    document: {
      id: String(inserted.id),
      propertyId: String(inserted.property_id),
      uploadedBy: String(inserted.uploaded_by),
      documentType: String(inserted.document_type) as PrivateDocumentType,
      title: String(inserted.title),
      storageBucket: 'property-documents',
      storagePath: String(inserted.storage_path),
      mimeType: String(inserted.mime_type),
      fileSizeBytes: Number(inserted.file_size_bytes),
      reviewStatus: String(inserted.review_status) as PropertyDocumentRecord['reviewStatus'],
      reviewNotes: null,
      signedUrl: signed?.signedUrl ?? null,
      createdAt: String(inserted.created_at),
    },
  };
}

export async function deleteMobilePrivateDocument(documentId: string): Promise<{ error?: string }> {
  if (!supabase || !documentId) return { error: 'Unavailable.' };
  const { error } = await supabase
    .from('property_documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', documentId);
  return error ? { error: error.message } : {};
}

export { computePricePerSqmMinorUnits, Platform };
