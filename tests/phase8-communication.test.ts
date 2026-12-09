import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../server';
import {
  buildNotificationActionUrl,
  CAMEROON_SUPPORT_FAQS,
  canEditMessage,
  canSoftDeleteMessage,
  createAnnouncementSchema,
  createSupportTicketSchema,
  DEFAULT_NOTIFICATION_PREFERENCES,
  mapNotificationTypeToCategory,
  shouldDeliverNotification,
  validateMessageAttachmentFile,
} from '../shared/validation/communication';
import {
  buildTransactionalEmailTemplate,
  getEmailProviderStatus,
  getPushProviderStatus,
  sendResendEmail,
} from '../server/notificationService';

describe('Phase 8 Communication, Notifications, Email & Support Logic', () => {
  it('maps notification types into accurate categories and deep-link action URLs', () => {
    expect(mapNotificationTypeToCategory('message_received')).toBe('messages');
    expect(mapNotificationTypeToCategory('enquiry_received')).toBe('enquiries');
    expect(mapNotificationTypeToCategory('reservation_confirmed')).toBe('reservations');
    expect(mapNotificationTypeToCategory('viewing_rescheduled')).toBe('viewings');
    expect(mapNotificationTypeToCategory('offer_countered')).toBe('offers');
    expect(mapNotificationTypeToCategory('identity_verification_approved')).toBe('verification');
    expect(mapNotificationTypeToCategory('support_ticket_replied')).toBe('support');
    expect(mapNotificationTypeToCategory('admin_announcement')).toBe('announcements');

    expect(
      buildNotificationActionUrl({
        type: 'message_received',
        resourceType: 'conversation',
        resourceId: 'conv-123',
      }),
    ).toContain('conv-123');
    expect(
      buildNotificationActionUrl({
        type: 'support_ticket_replied',
        resourceType: 'support_ticket',
        resourceId: 'tick-456',
      }),
    ).toContain('tick-456');
  });

  it('enforces notification channel preferences, explicit marketing opt-in, and essential security notices', () => {
    const basePrefs = { ...DEFAULT_NOTIFICATION_PREFERENCES };

    // Marketing blocked until marketingAnnouncements === true AND marketingConsentAt is set
    const blockedMarketing = shouldDeliverNotification({
      preferences: { ...basePrefs, marketingAnnouncements: true, marketingConsentAt: null },
      category: 'announcements',
      isMarketing: true,
    });
    expect(blockedMarketing.inApp).toBe(false);
    expect(blockedMarketing.email).toBe(false);
    expect(blockedMarketing.blockedReason).toBe('skipped_preference');

    // Explicit marketing consent allows delivery
    const allowedMarketing = shouldDeliverNotification({
      preferences: {
        ...basePrefs,
        marketingAnnouncements: true,
        marketingConsentAt: new Date().toISOString(),
      },
      category: 'announcements',
      isMarketing: true,
    });
    expect(allowedMarketing.inApp).toBe(true);
    expect(allowedMarketing.email).toBe(true);

    // Category opt-out disables delivery for reservations
    const mutedRes = shouldDeliverNotification({
      preferences: { ...basePrefs, reservationUpdates: false },
      category: 'reservations',
    });
    expect(mutedRes.inApp).toBe(false);
    expect(mutedRes.email).toBe(false);

    // Essential security alerts always bypass inApp opt-out
    const securityAlert = shouldDeliverNotification({
      preferences: { ...basePrefs, inAppEnabled: false },
      category: 'security',
      isEssentialSecurity: true,
    });
    expect(securityAlert.inApp).toBe(true);
  });

  it('enforces 15-minute sender-only message edit window and authorized soft-deletion', () => {
    const now = Date.now();
    const fiveMinAgo = new Date(now - 5 * 60 * 1000).toISOString();
    const twentyMinAgo = new Date(now - 20 * 60 * 1000).toISOString();

    expect(
      canEditMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-a',
        createdAt: fiveMinAgo,
        nowMs: now,
      }).allowed,
    ).toBe(true);

    expect(
      canEditMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-b',
        createdAt: fiveMinAgo,
        nowMs: now,
      }).allowed,
    ).toBe(false);

    expect(
      canEditMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-a',
        createdAt: twentyMinAgo,
        nowMs: now,
      }).allowed,
    ).toBe(false);

    expect(
      canEditMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-a',
        createdAt: fiveMinAgo,
        isDeleted: true,
        nowMs: now,
      }).allowed,
    ).toBe(false);

    expect(
      canSoftDeleteMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-a',
      }).allowed,
    ).toBe(true);

    expect(
      canSoftDeleteMessage({
        senderUserId: 'user-a',
        currentUserId: 'user-b',
      }).allowed,
    ).toBe(false);

    expect(
      canSoftDeleteMessage({
        senderUserId: 'user-a',
        currentUserId: 'admin-1',
        isAdmin: true,
      }).allowed,
    ).toBe(true);
  });

  it('blocks executable, script, SVG, HTML, and oversized attachments while allowing valid media/PDFs', () => {
    expect(
      validateMessageAttachmentFile({
        fileName: 'floor-plan.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 240_000,
      }).ok,
    ).toBe(true);

    expect(
      validateMessageAttachmentFile({
        fileName: 'apartment-living-room.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 1_200_000,
      }).ok,
    ).toBe(true);

    expect(
      validateMessageAttachmentFile({
        fileName: 'payload.exe',
        mimeType: 'application/octet-stream',
        fileSizeBytes: 1024,
      }).ok,
    ).toBe(false);

    expect(
      validateMessageAttachmentFile({
        fileName: 'vector.svg',
        mimeType: 'image/svg+xml',
        fileSizeBytes: 2048,
      }).ok,
    ).toBe(false);

    expect(
      validateMessageAttachmentFile({
        fileName: 'huge-scan.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 12 * 1024 * 1024,
      }).ok,
    ).toBe(false);
  });

  it('validates support tickets, admin announcements, and bilingual Cameroon FAQs', () => {
    expect(CAMEROON_SUPPORT_FAQS.length).toBeGreaterThanOrEqual(5);
    expect(
      CAMEROON_SUPPORT_FAQS.every((f) => f.questionEn && f.questionFr && f.answerEn && f.answerFr),
    ).toBe(true);

    expect(
      createSupportTicketSchema.safeParse({
        category: 'payment_readiness',
        priority: 'high',
        subject: 'Question on MTN Mobile Money reservation hold',
        description: 'Does my XAF reservation quote hold my room while I arrange payment?',
      }).success,
    ).toBe(true);

    expect(
      createAnnouncementSchema.safeParse({
        titleEn: 'Cameroon Holiday Support Hours',
        titleFr: 'Horaires de support jours feries Cameroun',
        bodyEn: 'Support reviews remain active throughout Cameroon holidays.',
        bodyFr: 'Notre equipe support reste disponible durant les jours feries.',
        targetAudience: 'all_users',
        publishMode: 'publish_now',
      }).success,
    ).toBe(true);
  });

  it('renders transactional email templates safely and handles unconfigured vs Resend retry delivery', async () => {
    const tpl = buildTransactionalEmailTemplate({
      recipientName: 'Nadia <Admin>',
      language: 'en',
      title: 'Reservation Confirmed',
      body: 'Your Yaounde guesthouse booking is confirmed.',
      actionUrl: '/reservations',
      category: 'reservations',
    });
    expect(tpl.subject).toContain('Reservation Confirmed');
    expect(tpl.html).toContain('Nadia &lt;Admin&gt;');
    expect(tpl.html).not.toContain('Nadia <Admin>');

    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM_ADDRESS;

    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM_ADDRESS;
    expect(getEmailProviderStatus().configured).toBe(false);
    expect(typeof getPushProviderStatus().configured).toBe('boolean');

    const skipped = await sendResendEmail({
      recipientEmail: 'guest@example.cm',
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
    });
    expect(skipped.status).toBe('skipped_unconfigured');

    process.env.RESEND_API_KEY = 're_test_dummy_key';
    process.env.EMAIL_FROM_ADDRESS = 'notifications@rentcam.cm';

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'msg_resend_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const retried = await sendResendEmail({
      recipientEmail: 'guest@example.cm',
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      fetchImpl: mockFetch,
      retryDelayMs: 1,
    });

    expect(retried.status).toBe('sent');
    expect(retried.attemptCount).toBe(2);
    expect(retried.providerMessageId).toBe('msg_resend_123');

    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.EMAIL_FROM_ADDRESS;
    else process.env.EMAIL_FROM_ADDRESS = prevFrom;
  });
});

describe('Phase 8 Server Communication & Auth Protection Routes', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createApiApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('serves Phase 8 health status and public bilingual Cameroon Support FAQs', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { phase?: number };
    expect(health.phase).toBe(8);

    const faqRes = await fetch(`${baseUrl}/api/support/faqs?q=Mobile%20Money`);
    expect(faqRes.status).toBe(200);
    const faqJson = (await faqRes.json()) as { faqs: unknown[]; paymentReadiness: { currency: string } };
    expect(faqJson.faqs.length).toBeGreaterThanOrEqual(1);
    expect(faqJson.paymentReadiness.currency).toBe('XAF');
  });

  it('blocks unauthenticated access to all private Phase 8 messaging, notification, push, support, and admin endpoints', async () => {
    const protectedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/notifications' },
      { method: 'GET', path: '/api/notifications/unread-count' },
      { method: 'POST', path: '/api/notifications/read-all' },
      { method: 'GET', path: '/api/notifications/preferences' },
      { method: 'PUT', path: '/api/notifications/preferences', body: { emailEnabled: false } },
      { method: 'POST', path: '/api/push/subscribe', body: { endpoint: 'https://push.example/1', keys: { p256dh: 'abcdefgh', auth: '1234' } } },
      { method: 'GET', path: '/api/messages/conversations' },
      { method: 'POST', path: '/api/messages/conversations', body: { conversationType: 'general_support' } },
      { method: 'GET', path: '/api/support/tickets' },
      { method: 'POST', path: '/api/support/tickets', body: { category: 'account', subject: 'Help', description: 'Cannot open dashboard' } },
      { method: 'GET', path: '/api/admin/support/tickets' },
      { method: 'GET', path: '/api/admin/announcements' },
      { method: 'POST', path: '/api/admin/announcements', body: { titleEn: 'Test', titleFr: 'Test', bodyEn: 'Hello world', bodyFr: 'Bonjour' } },
      { method: 'GET', path: '/api/admin/communications/status' },
      { method: 'POST', path: '/api/admin/communications/run-reminders' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      expect(res.status, `${ep.method} ${ep.path} must reject without Bearer token`).toBe(401);
    }
  });
});
