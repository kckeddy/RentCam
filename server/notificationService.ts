import * as webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  EmailProviderStatus,
  NotificationCategory,
  NotificationPreferencesRecord,
  PushProviderStatus,
} from '../shared/types/communication';
import type { SupportedLanguage } from '../shared/types/domain';
import {
  buildNotificationActionUrl,
  DEFAULT_NOTIFICATION_PREFERENCES,
  mapNotificationTypeToCategory,
  shouldDeliverNotification,
} from '../shared/validation/communication';
import { isMissingSchemaTableError } from './schemaUtils';

export interface NotificationDispatchInput {
  userId: string;
  type: string;
  category?: NotificationCategory;
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  resourceType?: string | null;
  resourceId?: string | null;
  propertyId?: string | null;
  guesthouseId?: string | null;
  reservationId?: string | null;
  conversationId?: string | null;
  actionUrl?: string | null;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string | null;
  isEssentialSecurity?: boolean;
  isMarketing?: boolean;
  forceInApp?: boolean;
  sendEmail?: boolean;
  sendPush?: boolean;
  skipEmail?: boolean;
  skipPush?: boolean;
}

export interface NotificationDispatchResult {
  delivered: boolean;
  deduplicated?: boolean;
  notificationId?: string;
  emailStatus?: string;
  pushSentCount?: number;
  reason?: string;
}

export function getEmailProviderStatus(): EmailProviderStatus {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  const fromAddress = (process.env.EMAIL_FROM_ADDRESS ?? '').trim();
  const replyTo = (process.env.EMAIL_REPLY_TO ?? '').trim();
  const configured = Boolean(apiKey && fromAddress);

  return {
    configured,
    provider: 'resend',
    fromConfigured: Boolean(fromAddress),
    replyToConfigured: Boolean(replyTo),
    message: configured
      ? 'Resend transactional email provider is active.'
      : 'Email provider not yet configured. Set RESEND_API_KEY and EMAIL_FROM_ADDRESS in server secrets to enable live email delivery.',
  };
}

export function getPushProviderStatus(): PushProviderStatus {
  const publicKey = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
  const subject = (process.env.VAPID_SUBJECT ?? '').trim();
  const configured = Boolean(publicKey && privateKey && subject);

  return {
    configured,
    vapidPublicKey: configured ? publicKey : null,
    subjectConfigured: Boolean(subject),
    message: configured
      ? 'Web Push (VAPID) delivery is active.'
      : 'Browser push keys (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) are not configured. Users receive in-app and configured email alerts cleanly.',
  };
}

export function buildTransactionalEmailTemplate(input: {
  recipientName: string;
  language: SupportedLanguage;
  title: string;
  body: string;
  actionUrl: string;
  category: NotificationCategory;
}): { subject: string; html: string; text: string } {
  const baseUrl = (
    process.env.PUBLIC_APP_URL ||
    process.env.APP_BASE_URL ||
    'https://rentcam.com'
  ).replace(/\/+$/, '');
  const fullLink = input.actionUrl.startsWith('http')
    ? input.actionUrl
    : `${baseUrl}/${input.actionUrl.replace(/^\/+/, '')}`;
  const greeting =
    input.language === 'fr'
      ? `Bonjour ${input.recipientName || 'membre RENTCAM'},`
      : `Hello ${input.recipientName || 'RENTCAM member'},`;
  const ctaLabel =
    input.language === 'fr' ? 'Ouvrir dans RENTCAM' : 'Open in RENTCAM';
  const footerNote =
    input.language === 'fr'
      ? 'RENTCAM Cameroun · Vous pouvez gerer vos preferences de notification dans votre espace.'
      : 'RENTCAM Cameroon · Manage your notification preferences anytime in your account centre.';

  const safeTitle = escapeHtml(input.title);
  const safeBody = escapeHtml(input.body);
  const safeGreeting = escapeHtml(greeting);
  const safeLink = escapeHtml(fullLink);

  const html = `<!DOCTYPE html>
<html lang="${input.language}">
<body style="margin:0;padding:24px;background:#F7F6F2;font-family:Inter,Arial,sans-serif;color:#141A17;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DFD7;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="background:#0F3D2E;padding:18px 24px;color:#FFFFFF;font-weight:700;font-size:16px;letter-spacing:0.04em;">
        RENTCAM <span style="color:#E5D3A8;font-weight:500;font-size:12px;margin-left:8px;">${escapeHtml(input.category.toUpperCase())}</span>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;color:#4F5B54;">${safeGreeting}</p>
        <h1 style="margin:0 0 12px;font-size:18px;line-height:1.35;color:#141A17;">${safeTitle}</h1>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#303A34;">${safeBody}</p>
        <a href="${safeLink}" style="display:inline-block;background:#0F3D2E;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;padding:10px 18px;border-radius:8px;">${ctaLabel}</a>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#F7F6F2;border-top:1px solid #EFECE6;font-size:11px;color:#78837C;">
        ${escapeHtml(footerNote)}
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `${greeting}\n\n${input.title}\n\n${input.body}\n\n${ctaLabel}: ${fullLink}\n\n${footerNote}`;
  return { subject: `[RENTCAM] ${input.title}`, html, text };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendResendEmail(input: {
  recipientEmail: string;
  subject: string;
  html: string;
  text: string;
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
  retryDelayMs?: number;
}): Promise<{
  status: 'sent' | 'failed' | 'skipped_unconfigured';
  providerMessageId?: string;
  attemptCount: number;
  error?: string;
}> {
  const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
  const fromAddress = (process.env.EMAIL_FROM_ADDRESS ?? '').trim();
  const replyTo = (process.env.EMAIL_REPLY_TO ?? '').trim();

  if (!apiKey || !fromAddress) {
    return {
      status: 'skipped_unconfigured',
      attemptCount: 1,
      error: 'Resend API key or EMAIL_FROM_ADDRESS is missing.',
    };
  }

  const doFetch = input.fetchImpl ?? fetch;
  const maxAttempts = Math.min(Math.max(input.maxAttempts ?? 3, 1), 4);
  const retryDelay = input.retryDelayMs ?? (process.env.VITEST ? 5 : 350);

  let lastError = 'Unknown Resend delivery failure';
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [input.recipientEmail],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });

      if (response.ok) {
        const body = (await response.json().catch(() => ({}))) as { id?: string };
        return {
          status: 'sent',
          providerMessageId: body.id,
          attemptCount: attempt,
        };
      }

      const errText = await response.text().catch(() => '');
      lastError = `HTTP ${response.status}: ${errText.slice(0, 240)}`;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        return { status: 'failed', attemptCount: attempt, error: lastError };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error sending email';
      if (attempt === maxAttempts) {
        return { status: 'failed', attemptCount: attempt, error: lastError };
      }
    }

    await new Promise((r) => setTimeout(r, retryDelay * attempt));
  }

  return { status: 'failed', attemptCount: maxAttempts, error: lastError };
}

export async function getUserNotificationPreferences(
  serviceClient: SupabaseClient,
  userId: string,
): Promise<NotificationPreferencesRecord> {
  const { data, error } = await serviceClient
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) {
    return {
      userId,
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      updatedAt: new Date().toISOString(),
    };
  }

  const row = data as Record<string, unknown>;
  return {
    userId,
    inAppEnabled: row.in_app_enabled !== false,
    emailEnabled: row.email_enabled !== false,
    pushEnabled: Boolean(row.push_enabled),
    newMessages: row.new_messages !== false,
    reservationUpdates: row.reservation_updates !== false,
    viewingAppointments: row.viewing_appointments !== false,
    purchaseOffers: row.purchase_offers !== false,
    propertyActivity: row.property_activity !== false,
    verificationUpdates: row.verification_updates !== false,
    supportUpdates: row.support_updates !== false,
    marketingAnnouncements: Boolean(row.marketing_announcements),
    marketingConsentAt: (row.marketing_consent_at as string | null) ?? null,
    marketingConsentSource: (row.marketing_consent_source as string | null) ?? null,
    preferredTimezone: (row.preferred_timezone as string) || 'Africa/Douala',
    updatedAt: (row.updated_at as string) || new Date().toISOString(),
  };
}

function buildMinimalPushLabel(category: NotificationCategory, lang: SupportedLanguage): string {
  const labels: Record<NotificationCategory, { en: string; fr: string }> = {
    messages: { en: 'You have a new message on RENTCAM.', fr: 'Nouveau message sur RENTCAM.' },
    enquiries: { en: 'New property enquiry received.', fr: 'Nouvelle demande sur votre bien.' },
    reservations: { en: 'Reservation status update on RENTCAM.', fr: 'Mise a jour de reservation.' },
    viewings: { en: 'Property viewing update on RENTCAM.', fr: 'Mise a jour de visite.' },
    offers: { en: 'Purchase offer activity on RENTCAM.', fr: 'Mise a jour sur une offre.' },
    listings: { en: 'Property listing update on RENTCAM.', fr: 'Mise a jour d’annonce.' },
    verification: { en: 'Account verification status updated.', fr: 'Statut de verification mis a jour.' },
    reviews: { en: 'New review activity on RENTCAM.', fr: 'Nouvel avis sur votre compte.' },
    announcements: { en: 'Platform update from RENTCAM.', fr: 'Annonce de la plateforme RENTCAM.' },
    support: { en: 'Support ticket update on RENTCAM.', fr: 'Reponse a votre ticket support.' },
    security: { en: 'Important RENTCAM security alert.', fr: 'Alerte de securite RENTCAM.' },
    general: { en: 'New notification on RENTCAM.', fr: 'Nouvelle notification RENTCAM.' },
  };
  return labels[category][lang];
}

export async function dispatchPlatformNotification(
  serviceClient: SupabaseClient,
  input: NotificationDispatchInput,
): Promise<NotificationDispatchResult> {
  const category = input.category ?? mapNotificationTypeToCategory(input.type);
  const actionUrl =
    input.actionUrl ??
    buildNotificationActionUrl({
      type: input.type,
      category,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
    });

  if (input.idempotencyKey) {
    const { data: existing, error: existingErr } = await serviceClient
      .from('notifications')
      .select('id')
      .eq('user_id', input.userId)
      .eq('idempotency_key', input.idempotencyKey)
      .maybeSingle();
    if (!existingErr && existing?.id) {
      return {
        delivered: true,
        deduplicated: true,
        notificationId: String(existing.id),
      };
    }
  }

  const prefs = await getUserNotificationPreferences(serviceClient, input.userId);
  const channels = shouldDeliverNotification({
    preferences: prefs,
    category,
    isEssentialSecurity: input.isEssentialSecurity,
    isMarketing: input.isMarketing,
  });

  if (!channels.inApp && !channels.email && !channels.push && !input.forceInApp) {
    return {
      delivered: false,
      reason: channels.blockedReason ?? 'skipped_preference',
    };
  }

  let notificationId: string | undefined;

  if (channels.inApp || input.forceInApp) {
    const fullInsert = {
      user_id: input.userId,
      type: input.type,
      category,
      title_en: input.titleEn,
      title_fr: input.titleFr,
      body_en: input.bodyEn,
      body_fr: input.bodyFr,
      action_url: actionUrl,
      resource_type: input.resourceType ?? null,
      resource_id: input.resourceId ?? null,
      idempotency_key: input.idempotencyKey ?? null,
      metadata: {
        ...(input.metadata ?? {}),
        ...(input.propertyId ? { propertyId: input.propertyId } : {}),
        ...(input.guesthouseId ? { guesthouseId: input.guesthouseId } : {}),
        ...(input.reservationId ? { reservationId: input.reservationId } : {}),
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        category,
        actionUrl,
      },
    };

    const { data: insRow, error: insErr } = await serviceClient
      .from('notifications')
      .insert(fullInsert)
      .select('id')
      .maybeSingle();

    if (insErr) {
      // Fallback safely if Phase 8 columns aren't migrated yet
      if (isMissingSchemaTableError(insErr) || /column .* does not exist/i.test(insErr.message)) {
        const { data: legacyRow } = await serviceClient
          .from('notifications')
          .insert({
            user_id: input.userId,
            type: input.type,
            title_en: input.titleEn,
            title_fr: input.titleFr,
            body_en: input.bodyEn,
            body_fr: input.bodyFr,
            metadata: {
              ...(input.metadata ?? {}),
              category,
              actionUrl,
            },
          })
          .select('id')
          .maybeSingle();
        notificationId = legacyRow?.id ? String(legacyRow.id) : undefined;
      } else if (insErr.code === '23505' && input.idempotencyKey) {
        return { delivered: true, deduplicated: true };
      }
    } else if (insRow?.id) {
      notificationId = String(insRow.id);
    }
  }

  const { data: profileRow } = await serviceClient
    .from('profiles')
    .select('email, full_name, preferred_language')
    .eq('id', input.userId)
    .maybeSingle();

  const recipientEmail = String((profileRow as { email?: string } | null)?.email ?? '').trim();
  const recipientName = String((profileRow as { full_name?: string } | null)?.full_name ?? '').trim();
  const lang: SupportedLanguage =
    (profileRow as { preferred_language?: string } | null)?.preferred_language === 'fr' ? 'fr' : 'en';

  let emailStatus: string | undefined;
  if (
    channels.email &&
    !input.skipEmail &&
    input.sendEmail !== false &&
    recipientEmail &&
    !recipientEmail.endsWith('.local')
  ) {
    const title = lang === 'fr' ? input.titleFr : input.titleEn;
    const body = lang === 'fr' ? input.bodyFr : input.bodyEn;
    const tpl = buildTransactionalEmailTemplate({
      recipientName,
      language: lang,
      title,
      body,
      actionUrl,
      category,
    });

    const emailRes = await sendResendEmail({
      recipientEmail,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
    });
    emailStatus = emailRes.status;

    await serviceClient
      .from('email_delivery_logs')
      .insert({
        recipient_user_id: input.userId,
        recipient_email: recipientEmail,
        notification_id: notificationId ?? null,
        event_type: input.type,
        provider: 'resend',
        provider_message_id: emailRes.providerMessageId ?? null,
        subject: tpl.subject,
        status: emailRes.status,
        attempt_count: emailRes.attemptCount,
        last_error: emailRes.error ?? null,
        sent_at: emailRes.status === 'sent' ? new Date().toISOString() : null,
      })
      .then(() => undefined, () => undefined);
  }

  let pushSentCount = 0;
  const pushConfig = getPushProviderStatus();
  if (channels.push && !input.skipPush && input.sendPush !== false && pushConfig.configured) {
    const { data: subs } = await serviceClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh_key, auth_key, failure_count')
      .eq('user_id', input.userId)
      .eq('is_active', true);

    if (subs && subs.length > 0) {
      webpush.setVapidDetails(
        (process.env.VAPID_SUBJECT ?? '').trim(),
        (process.env.VAPID_PUBLIC_KEY ?? '').trim(),
        (process.env.VAPID_PRIVATE_KEY ?? '').trim(),
      );

      // Minimal privacy-safe push payload: never exposes private chat content on lock screen
      const payload = JSON.stringify({
        title: 'RENTCAM',
        body: buildMinimalPushLabel(category, lang),
        url: actionUrl,
        tag: `rentcam-${category}`,
      });

      for (const sub of subs) {
        const subRow = sub as {
          id: string;
          endpoint: string;
          p256dh_key: string;
          auth_key: string;
          failure_count: number;
        };
        try {
          await webpush.sendNotification(
            {
              endpoint: subRow.endpoint,
              keys: {
                p256dh: subRow.p256dh_key,
                auth: subRow.auth_key,
              },
            },
            payload,
          );
          pushSentCount += 1;
          await serviceClient
            .from('push_subscriptions')
            .update({ last_sent_at: new Date().toISOString(), failure_count: 0, last_error: null })
            .eq('id', subRow.id);
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          const isGone = statusCode === 404 || statusCode === 410;
          const nextFailures = (subRow.failure_count ?? 0) + 1;
          await serviceClient
            .from('push_subscriptions')
            .update({
              failure_count: nextFailures,
              is_active: isGone || nextFailures >= 5 ? false : true,
              last_error: err instanceof Error ? err.message.slice(0, 200) : 'Push failed',
            })
            .eq('id', subRow.id);
        }
      }
    }
  }

  return {
    delivered: Boolean(notificationId || emailStatus === 'sent' || pushSentCount > 0),
    notificationId,
    emailStatus,
    pushSentCount,
  };
}
