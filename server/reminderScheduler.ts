import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnnouncementAudience } from '../shared/types/communication';
import { addDaysToDateOnly, getDoualaTodayDateString } from '../shared/validation/guesthouse';
import { dispatchPlatformNotification } from './notificationService';
import { isMissingSchemaTableError } from './schemaUtils';

export interface ReminderRunSummary {
  ranAt: string;
  schemaPending?: boolean;
  deduplicated?: boolean;
  publishedScheduledAnnouncements: number;
  checkInRemindersSent: number;
  checkOutRemindersSent: number;
  expiringHoldsReminded: number;
  expiredReservationsProcessed: number;
  viewingRemindersSent: number;
  expiringListingsReminded: number;
  pendingActionsReminded: number;
}

let inFlightSchedulerPromise: Promise<ReminderRunSummary> | null = null;

export async function resolveAudienceUserIds(
  serviceClient: SupabaseClient,
  audience: AnnouncementAudience,
): Promise<string[]> {
  if (audience === 'all_users') {
    const { data } = await serviceClient
      .from('profiles')
      .select('id')
      .is('deleted_at', null)
      .eq('is_suspended', false)
      .limit(5000);
    return (data ?? []).map((r) => String((r as { id: string }).id));
  }

  if (audience === 'property_owners') {
    const { data } = await serviceClient
      .from('user_roles')
      .select('user_id')
      .in('role', ['property_owner', 'independent_agent'])
      .eq('is_active', true);
    return Array.from(new Set((data ?? []).map((r) => String((r as { user_id: string }).user_id))));
  }

  if (audience === 'agencies') {
    const { data } = await serviceClient
      .from('user_roles')
      .select('user_id')
      .eq('role', 'real_estate_agency')
      .eq('is_active', true);
    return Array.from(new Set((data ?? []).map((r) => String((r as { user_id: string }).user_id))));
  }

  if (audience === 'guesthouse_operators') {
    const { data } = await serviceClient
      .from('user_roles')
      .select('user_id')
      .eq('role', 'guesthouse_operator')
      .eq('is_active', true);
    return Array.from(new Set((data ?? []).map((r) => String((r as { user_id: string }).user_id))));
  }

  // tenants_buyers
  const { data } = await serviceClient
    .from('profiles')
    .select('id')
    .eq('primary_account_category', 'regular_user')
    .is('deleted_at', null)
    .eq('is_suspended', false)
    .limit(5000);
  return (data ?? []).map((r) => String((r as { id: string }).id));
}

export async function publishAnnouncementToAudience(
  serviceClient: SupabaseClient,
  announcement: {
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
  publishedByUserId: string,
): Promise<{ notifiedCount: number; emailsAttempted: number }> {
  const userIds = await resolveAudienceUserIds(serviceClient, announcement.target_audience);
  let notifiedCount = 0;
  let emailsAttempted = 0;

  for (const uid of userIds) {
    const deliveryRes = await dispatchPlatformNotification(serviceClient, {
      userId: uid,
      type: 'admin_announcement',
      category: 'announcements',
      titleEn: announcement.title_en,
      titleFr: announcement.title_fr,
      bodyEn: announcement.body_en,
      bodyFr: announcement.body_fr,
      resourceType: 'admin_announcement',
      resourceId: announcement.id,
      actionUrl: announcement.action_url || '#portal=notifications&filter=announcements',
      idempotencyKey: `announcement:${announcement.id}:${uid}`,
      isMarketing: announcement.is_marketing,
      isEssentialSecurity: announcement.is_essential_notice,
    });

    if (deliveryRes.delivered && !deliveryRes.deduplicated) {
      notifiedCount += 1;
      if (deliveryRes.emailStatus === 'sent' || deliveryRes.emailStatus === 'queued') {
        emailsAttempted += 1;
      }
      await serviceClient
        .from('admin_announcement_deliveries')
        .upsert(
          {
            announcement_id: announcement.id,
            user_id: uid,
            notification_id: deliveryRes.notificationId ?? null,
          },
          { onConflict: 'announcement_id,user_id', ignoreDuplicates: true },
        );
    }
  }

  await serviceClient
    .from('admin_announcements')
    .update({
      status: 'published',
      published_at: new Date().toISOString(),
      published_by: publishedByUserId,
      recipients_notified_count: notifiedCount,
      emails_queued_count: emailsAttempted,
    })
    .eq('id', announcement.id);

  return { notifiedCount, emailsAttempted };
}

async function claimReminderSlot(
  serviceClient: SupabaseClient,
  input: {
    reminderKey: string;
    reminderType: string;
    targetUserId: string;
    entityType: string;
    entityId: string;
    scheduledFor?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<boolean> {
  const { error } = await serviceClient.from('scheduled_reminder_logs').insert({
    reminder_key: input.reminderKey,
    reminder_type: input.reminderType,
    target_user_id: input.targetUserId,
    entity_type: input.entityType,
    entity_id: input.entityId,
    scheduled_for: input.scheduledFor ?? null,
    status: 'sent',
    metadata: input.metadata ?? {},
  });

  if (error) {
    // 23505 = already dispatched idempotently
    return false;
  }
  return true;
}

export async function runScheduledCommunicationTasks(
  serviceClient: SupabaseClient,
): Promise<ReminderRunSummary> {
  if (inFlightSchedulerPromise) {
    const shared = await inFlightSchedulerPromise;
    return { ...shared, deduplicated: true };
  }

  inFlightSchedulerPromise = executeScheduledCommunicationTasks(serviceClient);
  try {
    return await inFlightSchedulerPromise;
  } finally {
    inFlightSchedulerPromise = null;
  }
}

async function executeScheduledCommunicationTasks(
  serviceClient: SupabaseClient,
): Promise<ReminderRunSummary> {
  const nowIso = new Date().toISOString();
  const summary: ReminderRunSummary = {
    ranAt: nowIso,
    publishedScheduledAnnouncements: 0,
    checkInRemindersSent: 0,
    checkOutRemindersSent: 0,
    expiringHoldsReminded: 0,
    expiredReservationsProcessed: 0,
    viewingRemindersSent: 0,
    expiringListingsReminded: 0,
    pendingActionsReminded: 0,
  };

  // Probe Phase 8 reminder table first so pre-migration live DB never spams errors
  const { error: probeErr } = await serviceClient
    .from('scheduled_reminder_logs')
    .select('id')
    .limit(1);
  if (probeErr && isMissingSchemaTableError(probeErr)) {
    summary.schemaPending = true;
    return summary;
  }

  const todayDouala = getDoualaTodayDateString();
  const tomorrowDouala = addDaysToDateOnly(todayDouala, 1);

  // 1. Publish due scheduled announcements (atomic status claim prevents multi-instance duplicate runs)
  const { data: dueAnnouncements } = await serviceClient
    .from('admin_announcements')
    .select('*')
    .eq('status', 'scheduled')
    .lte('scheduled_for', nowIso)
    .limit(20);

  for (const ann of dueAnnouncements ?? []) {
    const row = ann as {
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
    };
    const { data: claimedAnnouncement, error: claimErr } = await serviceClient
      .from('admin_announcements')
      .update({
        status: 'published',
        published_at: nowIso,
        published_by: row.created_by,
      })
      .eq('id', row.id)
      .eq('status', 'scheduled')
      .select('id')
      .maybeSingle();

    if (claimErr || !claimedAnnouncement) {
      continue;
    }

    await publishAnnouncementToAudience(serviceClient, row, row.created_by);
    summary.publishedScheduledAnnouncements += 1;
  }

  // 2. Upcoming Check-ins (today or tomorrow Africa/Douala)
  const { data: checkInRows } = await serviceClient
    .from('reservations')
    .select('id, booking_reference, guest_user_id, check_in_date, guesthouses(name)')
    .eq('status', 'confirmed')
    .in('check_in_date', [todayDouala, tomorrowDouala])
    .limit(100);

  for (const r of checkInRows ?? []) {
    const row = r as {
      id: string;
      booking_reference: string;
      guest_user_id: string;
      check_in_date: string;
      guesthouses?: { name?: string } | { name?: string }[] | null;
    };
    const ghName = Array.isArray(row.guesthouses)
      ? row.guesthouses[0]?.name
      : row.guesthouses?.name;
    const claimed = await claimReminderSlot(serviceClient, {
      reminderKey: `checkin:${row.id}:${row.check_in_date}`,
      reminderType: 'reservation_checkin_reminder',
      targetUserId: row.guest_user_id,
      entityType: 'reservation',
      entityId: row.id,
      metadata: { checkInDate: row.check_in_date },
    });
    if (claimed) {
      await dispatchPlatformNotification(serviceClient, {
        userId: row.guest_user_id,
        type: 'reservation_checkin_reminder',
        category: 'reservations',
        titleEn: `Upcoming check-in: ${ghName || 'Guesthouse stay'}`,
        titleFr: `Arrivee prochaine : ${ghName || 'Sejour'}`,
        bodyEn: `Reminder: Your confirmed reservation (${row.booking_reference}) checks in on ${row.check_in_date} (Africa/Douala).`,
        bodyFr: `Rappel : Votre reservation confirmee (${row.booking_reference}) debute le ${row.check_in_date} (heure Cameroun).`,
        resourceType: 'reservation',
        resourceId: row.id,
        idempotencyKey: `checkin:${row.id}:${row.check_in_date}`,
      });
      summary.checkInRemindersSent += 1;
    }
  }

  // 3. Upcoming Check-outs (today Africa/Douala)
  const { data: checkOutRows } = await serviceClient
    .from('reservations')
    .select('id, booking_reference, guest_user_id, check_out_date, guesthouses(name)')
    .eq('status', 'confirmed')
    .eq('check_out_date', todayDouala)
    .limit(100);

  for (const r of checkOutRows ?? []) {
    const row = r as {
      id: string;
      booking_reference: string;
      guest_user_id: string;
      check_out_date: string;
      guesthouses?: { name?: string } | { name?: string }[] | null;
    };
    const ghName = Array.isArray(row.guesthouses)
      ? row.guesthouses[0]?.name
      : row.guesthouses?.name;
    const claimed = await claimReminderSlot(serviceClient, {
      reminderKey: `checkout:${row.id}:${row.check_out_date}`,
      reminderType: 'reservation_checkout_reminder',
      targetUserId: row.guest_user_id,
      entityType: 'reservation',
      entityId: row.id,
      metadata: { checkOutDate: row.check_out_date },
    });
    if (claimed) {
      await dispatchPlatformNotification(serviceClient, {
        userId: row.guest_user_id,
        type: 'reservation_checkout_reminder',
        category: 'reservations',
        titleEn: `Check-out today: ${ghName || 'Guesthouse stay'}`,
        titleFr: `Depart aujourd’hui : ${ghName || 'Sejour'}`,
        bodyEn: `Reminder: Check-out for reservation ${row.booking_reference} is scheduled today (${row.check_out_date}).`,
        bodyFr: `Rappel : Le depart pour la reservation ${row.booking_reference} est prevu aujourd’hui (${row.check_out_date}).`,
        resourceType: 'reservation',
        resourceId: row.id,
        idempotencyKey: `checkout:${row.id}:${row.check_out_date}`,
      });
      summary.checkOutRemindersSent += 1;
    }
  }

  // 4. Expiring pending/accepted reservation holds (next 6 hours) + overdue cleanup
  const sixHoursAheadIso = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  const { data: expiringHolds } = await serviceClient
    .from('reservations')
    .select('id, booking_reference, guest_user_id, hold_expires_at, status, guesthouses(owner_user_id, name)')
    .in('status', ['pending', 'accepted'])
    .not('hold_expires_at', 'is', null)
    .lte('hold_expires_at', sixHoursAheadIso)
    .limit(100);

  for (const r of expiringHolds ?? []) {
    const row = r as {
      id: string;
      booking_reference: string;
      guest_user_id: string;
      hold_expires_at: string;
      status: string;
      guesthouses?: { owner_user_id?: string; name?: string } | { owner_user_id?: string; name?: string }[] | null;
    };
    const gh = Array.isArray(row.guesthouses) ? row.guesthouses[0] : row.guesthouses;

    if (row.hold_expires_at <= nowIso) {
      const { data: expiredRow, error: expErr } = await serviceClient
        .from('reservations')
        .update({ status: 'expired' })
        .eq('id', row.id)
        .in('status', ['pending', 'accepted'])
        .select('id')
        .maybeSingle();
      if (!expErr && expiredRow) {
        summary.expiredReservationsProcessed += 1;
        await dispatchPlatformNotification(serviceClient, {
          userId: row.guest_user_id,
          type: 'reservation_expired',
          category: 'reservations',
          titleEn: `Reservation hold expired (${row.booking_reference})`,
          titleFr: `Delai de reservation expire (${row.booking_reference})`,
          bodyEn: `Your temporary booking hold for ${gh?.name || 'the guesthouse'} expired before final confirmation.`,
          bodyFr: `Votre demande temporaire pour ${gh?.name || 'la maison d’hotes'} a expire avant confirmation.`,
          resourceType: 'reservation',
          resourceId: row.id,
          idempotencyKey: `res-expired:${row.id}`,
        });
      }
      continue;
    }

    const notifyTarget = row.status === 'pending' && gh?.owner_user_id ? gh.owner_user_id : row.guest_user_id;
    const claimed = await claimReminderSlot(serviceClient, {
      reminderKey: `hold-expiring:${row.id}:${row.status}`,
      reminderType: 'reservation_request_expiring',
      targetUserId: notifyTarget,
      entityType: 'reservation',
      entityId: row.id,
    });
    if (claimed) {
      await dispatchPlatformNotification(serviceClient, {
        userId: notifyTarget,
        type: 'reservation_request_expiring',
        category: 'reservations',
        titleEn: `Reservation request expiring soon (${row.booking_reference})`,
        titleFr: `Demande de reservation bientot expiree (${row.booking_reference})`,
        bodyEn: `Action needed before the booking hold expires for ${gh?.name || 'guesthouse reservation'}.`,
        bodyFr: `Action requise avant l’expiration du maintien de reservation pour ${gh?.name || 'l’hebergement'}.`,
        resourceType: 'reservation',
        resourceId: row.id,
        idempotencyKey: `hold-expiring:${row.id}:${row.status}`,
      });
      summary.expiringHoldsReminded += 1;
    }
  }

  // 5. Upcoming confirmed viewing reminders (next 24 hours)
  const dayAheadIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const { data: upcomingViewings } = await serviceClient
    .from('viewing_appointments')
    .select('id, buyer_user_id, seller_user_id, scheduled_start_at, properties(title)')
    .in('status', ['accepted', 'confirmed'])
    .gte('scheduled_start_at', nowIso)
    .lte('scheduled_start_at', dayAheadIso)
    .limit(100);

  for (const v of upcomingViewings ?? []) {
    const row = v as {
      id: string;
      buyer_user_id: string;
      seller_user_id: string;
      scheduled_start_at: string;
      properties?: { title?: string } | { title?: string }[] | null;
    };
    const propTitle = Array.isArray(row.properties) ? row.properties[0]?.title : row.properties?.title;
    for (const targetUid of [row.buyer_user_id, row.seller_user_id]) {
      const claimed = await claimReminderSlot(serviceClient, {
        reminderKey: `viewing:${row.id}:${targetUid}:${row.scheduled_start_at}`,
        reminderType: 'viewing_reminder',
        targetUserId: targetUid,
        entityType: 'viewing_appointment',
        entityId: row.id,
      });
      if (claimed) {
        await dispatchPlatformNotification(serviceClient, {
          userId: targetUid,
          type: 'viewing_reminder',
          category: 'viewings',
          titleEn: `Property viewing within 24h: ${propTitle || 'RENTCAM Listing'}`,
          titleFr: `Visite prevue sous 24h : ${propTitle || 'Annonce RENTCAM'}`,
          bodyEn: `Reminder: Your scheduled property viewing starts at ${row.scheduled_start_at.slice(0, 16).replace('T', ' ')} (Africa/Douala).`,
          bodyFr: `Rappel : Votre visite programmee aura lieu le ${row.scheduled_start_at.slice(0, 16).replace('T', ' ')} (heure Cameroun).`,
          resourceType: 'viewing_appointment',
          resourceId: row.id,
          idempotencyKey: `viewing:${row.id}:${targetUid}:${row.scheduled_start_at}`,
        });
        summary.viewingRemindersSent += 1;
      }
    }
  }

  // 6. Expiring listings check (published > 60 days without update, remind once per 30-day cycle)
  const sixtyDaysAgoIso = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const { data: staleListings } = await serviceClient
    .from('properties')
    .select('id, owner_user_id, title, updated_at')
    .eq('moderation_status', 'published')
    .eq('is_available', true)
    .is('deleted_at', null)
    .lte('updated_at', sixtyDaysAgoIso)
    .limit(50);

  const cycleMonth = todayDouala.slice(0, 7);
  for (const p of staleListings ?? []) {
    const prop = p as { id: string; owner_user_id: string; title: string };
    const claimed = await claimReminderSlot(serviceClient, {
      reminderKey: `listing-refresh:${prop.id}:${cycleMonth}`,
      reminderType: 'listing_expiring_soon',
      targetUserId: prop.owner_user_id,
      entityType: 'property',
      entityId: prop.id,
    });
    if (claimed) {
      await dispatchPlatformNotification(serviceClient, {
        userId: prop.owner_user_id,
        type: 'listing_expiring_soon',
        category: 'listings',
        titleEn: `Confirm listing availability: ${prop.title}`,
        titleFr: `Confirmez la disponibilite : ${prop.title}`,
        bodyEn: `Your listing "${prop.title}" has been active for over 60 days. Review its pricing and availability in your Owner Dashboard.`,
        bodyFr: `Votre annonce "${prop.title}" est en ligne depuis plus de 60 jours. Verifiez le tarif et la disponibilite dans votre espace.`,
        resourceType: 'property',
        resourceId: prop.id,
        idempotencyKey: `listing-refresh:${prop.id}:${cycleMonth}`,
      });
      summary.expiringListingsReminded += 1;
    }
  }

  // 7. Pending purchase offers > 48h awaiting seller response
  const fortyEightHoursAgoIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { data: pendingOffers } = await serviceClient
    .from('purchase_offers')
    .select('id, seller_user_id, created_at, properties(title)')
    .eq('status', 'PENDING')
    .lte('created_at', fortyEightHoursAgoIso)
    .limit(50);

  for (const o of pendingOffers ?? []) {
    const offer = o as {
      id: string;
      seller_user_id: string;
      properties?: { title?: string } | { title?: string }[] | null;
    };
    const propTitle = Array.isArray(offer.properties) ? offer.properties[0]?.title : offer.properties?.title;
    const claimed = await claimReminderSlot(serviceClient, {
      reminderKey: `pending-offer-nudge:${offer.id}`,
      reminderType: 'action_required_reminder',
      targetUserId: offer.seller_user_id,
      entityType: 'purchase_offer',
      entityId: offer.id,
    });
    if (claimed) {
      await dispatchPlatformNotification(serviceClient, {
        userId: offer.seller_user_id,
        type: 'action_required_reminder',
        category: 'offers',
        titleEn: `Pending offer awaiting your response`,
        titleFr: `Offre d’achat en attente de reponse`,
        bodyEn: `A buyer submitted an offer on "${propTitle || 'your property'}" over 48 hours ago. Accept, counter, or decline in your Owner Dashboard.`,
        bodyFr: `Une offre d’achat sur "${propTitle || 'votre bien'}" attend votre reponse depuis plus de 48h.`,
        resourceType: 'purchase_offer',
        resourceId: offer.id,
        idempotencyKey: `pending-offer-nudge:${offer.id}`,
      });
      summary.pendingActionsReminded += 1;
    }
  }

  return summary;
}
