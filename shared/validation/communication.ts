import { z } from 'zod';
import type {
  NotificationCategory,
  NotificationPreferencesRecord,
  SupportFaqItem,
} from '../types/communication';
import type { SupportedLanguage } from '../types/domain';

export const MESSAGE_EDIT_WINDOW_MINUTES = 15;
export const MAX_MESSAGE_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_MESSAGE_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
] as const;

export const DANGEROUS_ATTACHMENT_EXTENSIONS = [
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.msi',
  '.js',
  '.mjs',
  '.cjs',
  '.vbs',
  '.scr',
  '.ps1',
  '.apk',
  '.dmg',
  '.html',
  '.htm',
  '.svg',
  '.php',
];

export const DEFAULT_NOTIFICATION_PREFERENCES: Omit<
  NotificationPreferencesRecord,
  'userId' | 'updatedAt'
> = {
  inAppEnabled: true,
  emailEnabled: true,
  pushEnabled: false,
  newMessages: true,
  reservationUpdates: true,
  viewingAppointments: true,
  purchaseOffers: true,
  propertyActivity: true,
  verificationUpdates: true,
  supportUpdates: true,
  marketingAnnouncements: false,
  marketingConsentAt: null,
  marketingConsentSource: null,
  preferredTimezone: 'Africa/Douala',
};

export const startOrGetConversationSchema = z.object({
  conversationType: z
    .enum([
      'property_enquiry',
      'property_purchase',
      'rental_enquiry',
      'guesthouse_reservation',
      'agency_communication',
      'general_support',
    ])
    .default('property_enquiry'),
  propertyId: z.string().uuid().optional().nullable(),
  guesthouseId: z.string().uuid().optional().nullable(),
  reservationId: z.string().uuid().optional().nullable(),
  purchaseOfferId: z.string().uuid().optional().nullable(),
  viewingAppointmentId: z.string().uuid().optional().nullable(),
  agencyId: z.string().uuid().optional().nullable(),
  recipientUserId: z.string().uuid().optional().nullable(),
  subject: z.string().trim().min(2).max(180).optional(),
  initialMessage: z.string().trim().min(1).max(2500).optional(),
});

export const sendRichMessageSchema = z.object({
  body: z.string().trim().max(2500).optional().default(''),
  attachmentIds: z.array(z.string().uuid()).max(5).optional().default([]),
  replyToMessageId: z.string().uuid().optional().nullable(),
});

export const editMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message text cannot be empty.').max(2500),
});

export const reportMessageSchema = z.object({
  reason: z.enum([
    'suspected_scam',
    'abusive_behavior',
    'unauthorized_payment_request',
    'spam_or_solicitation',
    'other',
  ]),
  details: z.string().trim().min(5).max(1200).optional(),
});

export const uploadMessageAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(ALLOWED_MESSAGE_ATTACHMENT_MIME_TYPES),
  fileSizeBytes: z.number().int().positive().max(MAX_MESSAGE_ATTACHMENT_BYTES),
  base64Data: z.string().min(4).max(15_000_000),
});

export const updateNotificationPreferencesSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  newMessages: z.boolean().optional(),
  reservationUpdates: z.boolean().optional(),
  viewingAppointments: z.boolean().optional(),
  purchaseOffers: z.boolean().optional(),
  propertyActivity: z.boolean().optional(),
  verificationUpdates: z.boolean().optional(),
  supportUpdates: z.boolean().optional(),
  marketingAnnouncements: z.boolean().optional(),
  marketingConsentSource: z.string().trim().max(80).optional(),
  preferredTimezone: z.string().trim().min(2).max(60).optional(),
});

export const registerPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({
    p256dh: z.string().min(8).max(512),
    auth: z.string().min(4).max(256),
  }),
  deviceLabel: z.string().trim().max(120).optional(),
});

export const createSupportTicketSchema = z.object({
  category: z.enum([
    'account',
    'listing',
    'reservation',
    'payment_readiness',
    'safety_report',
    'verification',
    'technical',
    'other',
  ]),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  subject: z.string().trim().min(3).max(180),
  description: z.string().trim().min(10).max(4000),
  propertyId: z.string().uuid().optional().nullable(),
  reservationId: z.string().uuid().optional().nullable(),
});

export const replySupportTicketSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  isInternalNote: z.boolean().optional().default(false),
});

export const adminUpdateSupportTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedAdminId: z.string().uuid().nullable().optional(),
});

export const createAnnouncementSchema = z.object({
  titleEn: z.string().trim().min(3).max(180),
  titleFr: z.string().trim().min(3).max(180),
  bodyEn: z.string().trim().min(5).max(4000),
  bodyFr: z.string().trim().min(5).max(4000),
  targetAudience: z
    .enum(['all_users', 'property_owners', 'tenants_buyers', 'agencies', 'guesthouse_operators'])
    .default('all_users'),
  isMarketing: z.boolean().default(false),
  isEssentialNotice: z.boolean().default(false),
  actionUrl: z.string().trim().max(240).optional().nullable(),
  publishMode: z.enum(['publish_now', 'schedule', 'draft']).default('publish_now'),
  scheduledFor: z.string().datetime().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export function validateMessageAttachmentFile(input: {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
}): { ok: boolean; sanitizedFileName: string; error?: string } {
  const cleanName = input.fileName
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  if (!cleanName) {
    return { ok: false, sanitizedFileName: 'attachment', error: 'Invalid file name.' };
  }

  const lower = cleanName.toLowerCase();
  if (DANGEROUS_ATTACHMENT_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return {
      ok: false,
      sanitizedFileName: cleanName,
      error: 'Executable, script, SVG, or HTML files are blocked for security.',
    };
  }

  if (
    !(ALLOWED_MESSAGE_ATTACHMENT_MIME_TYPES as readonly string[]).includes(input.mimeType)
  ) {
    return {
      ok: false,
      sanitizedFileName: cleanName,
      error: 'Only JPG, PNG, WebP images, PDF, or plain text files are allowed.',
    };
  }

  if (!Number.isFinite(input.fileSizeBytes) || input.fileSizeBytes <= 0) {
    return { ok: false, sanitizedFileName: cleanName, error: 'Attachment file cannot be empty.' };
  }

  if (input.fileSizeBytes > MAX_MESSAGE_ATTACHMENT_BYTES) {
    return {
      ok: false,
      sanitizedFileName: cleanName,
      error: 'Attachment exceeds the 10 MB limit.',
    };
  }

  return { ok: true, sanitizedFileName: cleanName };
}

export function canEditMessage(input: {
  senderUserId: string;
  currentUserId: string;
  createdAt: string;
  editExpiresAt?: string | null;
  isDeleted?: boolean;
  nowMs?: number;
  windowMinutes?: number;
}): { allowed: boolean; reason?: string } {
  if (input.senderUserId !== input.currentUserId) {
    return { allowed: false, reason: 'Only the original sender can edit a message.' };
  }
  if (input.isDeleted) {
    return { allowed: false, reason: 'Deleted messages cannot be edited.' };
  }
  const now = input.nowMs ?? Date.now();
  const windowMins = input.windowMinutes ?? MESSAGE_EDIT_WINDOW_MINUTES;
  const deadlineMs = input.editExpiresAt
    ? new Date(input.editExpiresAt).getTime()
    : new Date(input.createdAt).getTime() + windowMins * 60 * 1000;

  if (!Number.isFinite(deadlineMs) || now > deadlineMs) {
    return {
      allowed: false,
      reason: `Message editing is limited to ${windowMins} minutes after sending.`,
    };
  }
  return { allowed: true };
}

export function canSoftDeleteMessage(input: {
  senderUserId: string;
  currentUserId: string;
  isAdmin?: boolean;
  isDeleted?: boolean;
}): { allowed: boolean; reason?: string } {
  if (input.isDeleted) {
    return { allowed: false, reason: 'Message has already been removed.' };
  }
  if (input.senderUserId === input.currentUserId || input.isAdmin) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'You do not have permission to delete this message.' };
}

export function mapNotificationTypeToCategory(type: string): NotificationCategory {
  if (type === 'message_received' || type === 'message_reported') return 'messages';
  if (type === 'enquiry_received') return 'enquiries';
  if (type.startsWith('reservation_')) return 'reservations';
  if (type.startsWith('viewing_')) return 'viewings';
  if (type.startsWith('offer_')) return 'offers';
  if (type.startsWith('listing_') || type === 'property_reported') return 'listings';
  if (type.includes('_verification_')) return 'verification';
  if (type.startsWith('review_') || type === 'trust_report_resolved') return 'reviews';
  if (type === 'admin_announcement') return 'announcements';
  if (type.startsWith('support_ticket_')) return 'support';
  if (type.startsWith('account_')) return 'security';
  return 'general';
}

export function buildNotificationActionUrl(input: {
  type: string;
  category?: NotificationCategory;
  resourceType?: string | null;
  resourceId?: string | null;
}): string {
  const category = input.category ?? mapNotificationTypeToCategory(input.type);
  if (category === 'messages' || input.resourceType === 'conversation') {
    return input.resourceId
      ? `#portal=messages&conversationId=${input.resourceId}`
      : '#portal=messages';
  }
  if (category === 'reservations') {
    return '#portal=reservations';
  }
  if (category === 'offers' || category === 'viewings') {
    return category === 'offers' ? '#portal=buyer&tab=offers' : '#portal=buyer&tab=viewings';
  }
  if (category === 'verification') {
    return '#portal=verification';
  }
  if (category === 'support') {
    return input.resourceId
      ? `#portal=support&ticketId=${input.resourceId}`
      : '#portal=support';
  }
  if (category === 'listings') {
    return '#portal=owner';
  }
  if (category === 'announcements') {
    return '#portal=notifications&filter=announcements';
  }
  return '#portal=notifications';
}

export function shouldDeliverNotification(input: {
  preferences: Omit<NotificationPreferencesRecord, 'userId' | 'updatedAt'>;
  category: NotificationCategory;
  isEssentialSecurity?: boolean;
  isMarketing?: boolean;
}): {
  inApp: boolean;
  email: boolean;
  push: boolean;
  blockedReason?: string;
} {
  if (input.isEssentialSecurity) {
    return {
      inApp: true,
      email: input.preferences.emailEnabled,
      push: false,
    };
  }

  if (input.isMarketing) {
    const consented =
      input.preferences.marketingAnnouncements && Boolean(input.preferences.marketingConsentAt);
    if (!consented) {
      return {
        inApp: false,
        email: false,
        push: false,
        blockedReason: 'skipped_preference',
      };
    }
    return {
      inApp: input.preferences.inAppEnabled,
      email: input.preferences.emailEnabled,
      push: input.preferences.pushEnabled,
    };
  }

  let categoryEnabled = true;
  switch (input.category) {
    case 'messages':
    case 'enquiries':
      categoryEnabled = input.preferences.newMessages;
      break;
    case 'reservations':
      categoryEnabled = input.preferences.reservationUpdates;
      break;
    case 'viewings':
      categoryEnabled = input.preferences.viewingAppointments;
      break;
    case 'offers':
      categoryEnabled = input.preferences.purchaseOffers;
      break;
    case 'listings':
    case 'reviews':
      categoryEnabled = input.preferences.propertyActivity;
      break;
    case 'verification':
      categoryEnabled = input.preferences.verificationUpdates;
      break;
    case 'support':
      categoryEnabled = input.preferences.supportUpdates;
      break;
    case 'announcements':
    case 'security':
    case 'general':
      categoryEnabled = true;
      break;
  }

  if (!categoryEnabled) {
    return {
      inApp: false,
      email: false,
      push: false,
      blockedReason: 'skipped_preference',
    };
  }

  return {
    inApp: input.preferences.inAppEnabled,
    email: input.preferences.emailEnabled,
    push: input.preferences.pushEnabled,
  };
}

export function formatDoualaTimestamp(iso: string | Date, lang: SupportedLanguage = 'en'): string {
  const dt = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  try {
    return dt.toLocaleString(lang === 'fr' ? 'fr-CM' : 'en-GB', {
      timeZone: 'Africa/Douala',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return dt.toISOString();
  }
}

export const CAMEROON_SUPPORT_FAQS: SupportFaqItem[] = [
  {
    id: 'faq-rent-contact',
    category: 'listing',
    questionEn: 'How do I safely enquire about a house, apartment, or land plot in Cameroon?',
    questionFr: 'Comment contacter en toute securite un proprietaire ou une agence au Cameroun ?',
    answerEn:
      'Use the in-app Message Seller / Agency or Schedule Viewing buttons directly on the approved property card. RENTCAM keeps your phone number and email private while recording an auditable conversation thread.',
    answerFr:
      'Utilisez les boutons Contacter le vendeur ou Planifier une visite sur la fiche du bien approuve. RENTCAM protege vos coordonnees privees tout en conservant un historique securise.',
  },
  {
    id: 'faq-payments-momo',
    category: 'payment_readiness',
    questionEn: 'Can I pay online with MTN Mobile Money or Orange Money right now?',
    questionFr: 'Puis-je payer en ligne par MTN Mobile Money ou Orange Money des maintenant ?',
    answerEn:
      'RENTCAM prepares all amounts in XAF (FCFA) and includes MTN Mobile Money & Orange Money architecture for future checkout phases. Currently, reservations and purchase offers record intent without collecting online payments — never transfer advance fees to unverified strangers.',
    answerFr:
      'RENTCAM affiche tous les montants en XAF (FCFA) et prepare l’integration MTN Mobile Money / Orange Money. Actuellement, aucun paiement en ligne n’est preleve ; ne versez jamais d’avance a un tiers non verifie.',
  },
  {
    id: 'faq-guesthouse-booking',
    category: 'reservation',
    questionEn: 'How do guesthouse & short-stay check-in reminders and cancellations work?',
    questionFr: 'Comment fonctionnent les rappels d’arrivee et annulations en maison d’hotes ?',
    answerEn:
      'Every guesthouse defines its own cancellation window and Africa/Douala check-in/out schedule. RENTCAM dispatches automatic in-app and email reminders before check-in and when a pending booking request nears expiry.',
    answerFr:
      'Chaque maison d’hotes definit ses regles d’annulation et horaires (Africa/Douala). RENTCAM envoie des rappels automatiques avant l’arrivee et avant l’expiration des demandes en attente.',
  },
  {
    id: 'faq-verification',
    category: 'verification',
    questionEn: 'Who can view the ID card, passport, or land documents I upload for verification?',
    questionFr: 'Qui peut consulter ma CNI, mon passeport ou mes documents de propriete ?',
    answerEn:
      'Identity, agency, and property verification documents are stored inside strictly private Supabase Storage buckets accessible only via short-lived signed URLs for the submitting owner and authorized RENTCAM Trust reviewers.',
    answerFr:
      'Vos pieces d’identite et documents sont stockes dans des compartiments prives accessibles uniquement par lien signe temporaire pour vous et les moderateurs habilites RENTCAM.',
  },
  {
    id: 'faq-title-land',
    category: 'listing',
    questionEn: 'Does a purchase offer or "Declared Titre Foncier" badge guarantee legal ownership?',
    questionFr: 'Une offre d’achat ou la mention Titre Foncier garantit-elle la propriete juridique ?',
    answerEn:
      'No. Title declarations reflect seller statements unless a Document Verified badge is explicitly awarded, and formal land/property transfers in Cameroon must be completed with a licensed notary and MINDCAF.',
    answerFr:
      'Non. La mention reflete la declaration du vendeur sauf badge de document verifie ; toute transaction definitive au Cameroun doit passer devant notaire et MINDCAF.',
  },
  {
    id: 'faq-message-rules',
    category: 'safety_report',
    questionEn: 'Can I edit, delete, or report suspicious messages in chat?',
    questionFr: 'Puis-je modifier, supprimer ou signaler un message suspect dans le chat ?',
    answerEn:
      'You can edit your own sent message within 15 minutes or remove it cleanly (keeping a safety audit placeholder). If someone pressures you to pay off-platform, click Report on the message so Trust & Safety can investigate immediately.',
    answerFr:
      'Vous pouvez modifier votre message dans les 15 minutes ou le retirer (avec trace d’audit). En cas de sollicitation suspecte ou tentative d’arnaque, utilisez Signaler sur le message.',
  },
  {
    id: 'faq-push-email',
    category: 'account',
    questionEn: 'Why should I enable notifications or browser push alerts?',
    questionFr: 'Pourquoi activer les notifications par e-mail ou push navigateur ?',
    answerEn:
      'Instant alerts notify you when an operator confirms your stay, a buyer submits an offer, or a landlord proposes a viewing time. Push alerts are strictly optional and never expose private message text on your lock screen.',
    answerFr:
      'Les alertes vous informent des confirmations de sejour, offres d’achat et rendez-vous de visite. Les notifications push sont optionnelles et n’affichent aucun contenu sensible.',
  },
];
