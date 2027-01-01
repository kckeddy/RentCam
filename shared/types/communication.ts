import type { CurrencyCode } from './domain';

export type NotificationCategory =
  | 'messages'
  | 'enquiries'
  | 'reservations'
  | 'viewings'
  | 'offers'
  | 'listings'
  | 'verification'
  | 'reviews'
  | 'announcements'
  | 'support'
  | 'security'
  | 'general';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  category: NotificationCategory;
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  actionUrl: string | null;
  resourceType: string | null;
  resourceId: string | null;
  isRead: boolean;
  readAt: string | null;
  archivedAt: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationPreferencesRecord {
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  newMessages: boolean;
  reservationUpdates: boolean;
  viewingAppointments: boolean;
  purchaseOffers: boolean;
  propertyActivity: boolean;
  verificationUpdates: boolean;
  supportUpdates: boolean;
  marketingAnnouncements: boolean;
  marketingConsentAt: string | null;
  marketingConsentSource: string | null;
  preferredTimezone: string;
  updatedAt: string;
}

export type EmailDeliveryStatus =
  | 'queued'
  | 'sent'
  | 'failed'
  | 'skipped_unconfigured'
  | 'skipped_preference';

export interface EmailProviderStatus {
  configured: boolean;
  provider: 'disabled' | 'supabase_default';
  fromConfigured: boolean;
  replyToConfigured: boolean;
  message: string;
}

export interface PushProviderStatus {
  configured: boolean;
  vapidPublicKey: string | null;
  subjectConfigured: boolean;
  message: string;
}

export interface PushSubscriptionSummary {
  id: string;
  endpoint: string;
  deviceLabel: string | null;
  isActive: boolean;
  lastSentAt: string | null;
  createdAt: string;
}

export type ConversationType =
  | 'property_enquiry'
  | 'property_purchase'
  | 'rental_enquiry'
  | 'guesthouse_reservation'
  | 'agency_communication'
  | 'general_support';

export interface MessageAttachmentRecord {
  id: string;
  conversationId: string;
  messageId: string | null;
  uploaderUserId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  signedUrl: string | null;
  createdAt: string;
}

export interface RichConversationRecord {
  id: string;
  conversationType: ConversationType;
  propertyId: string | null;
  propertyTitle: string | null;
  propertyCity: string | null;
  propertyCoverUrl: string | null;
  propertyPriceMinorUnits: number | null;
  propertyCurrency: CurrencyCode;
  guesthouseId: string | null;
  guesthouseName: string | null;
  reservationId: string | null;
  reservationRef: string | null;
  purchaseOfferId: string | null;
  viewingAppointmentId: string | null;
  agencyId: string | null;
  agencyName: string | null;
  buyerUserId: string;
  buyerName: string;
  sellerUserId: string | null;
  sellerName: string;
  subject: string;
  status: string;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  unreadCount: number;
  isArchived: boolean;
  isMuted: boolean;
  counterpartyUserId: string | null;
  counterpartyName: string;
  counterpartyVerified: boolean;
  createdAt: string;
}

export interface RichConversationMessageRecord {
  id: string;
  conversationId: string;
  senderUserId: string;
  senderName: string;
  senderRole: string;
  body: string;
  deliveryStatus: 'sent' | 'delivered' | 'read';
  isRead: boolean;
  readAt: string | null;
  editedAt: string | null;
  editExpiresAt: string | null;
  isDeleted: boolean;
  deletePolicyReason: string | null;
  isFlagged: boolean;
  replyToMessageId: string | null;
  attachments: MessageAttachmentRecord[];
  createdAt: string;
}

export type SupportTicketCategory =
  | 'account'
  | 'listing'
  | 'reservation'
  | 'payment_readiness'
  | 'safety_report'
  | 'verification'
  | 'technical'
  | 'other';

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export type SupportTicketStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_USER'
  | 'RESOLVED'
  | 'CLOSED';

export interface SupportTicketMessageRecord {
  id: string;
  ticketId: string;
  senderUserId: string;
  senderName: string;
  senderRole: 'user' | 'support_agent' | 'admin';
  body: string;
  isInternalNote: boolean;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketNumber: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  subject: string;
  description: string;
  propertyId: string | null;
  reservationId: string | null;
  assignedAdminId: string | null;
  lastReplyAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  messages?: SupportTicketMessageRecord[];
}

export interface SupportFaqItem {
  id: string;
  category: SupportTicketCategory | 'general';
  questionEn: string;
  questionFr: string;
  answerEn: string;
  answerFr: string;
}

export type AnnouncementAudience =
  | 'all_users'
  | 'property_owners'
  | 'tenants_buyers'
  | 'agencies'
  | 'guesthouse_operators';

export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'cancelled';

export interface AdminAnnouncementRecord {
  id: string;
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  targetAudience: AnnouncementAudience;
  isMarketing: boolean;
  isEssentialNotice: boolean;
  actionUrl: string | null;
  status: AnnouncementStatus;
  scheduledFor: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  createdBy: string;
  publishedBy: string | null;
  recipientsNotifiedCount: number;
  emailsQueuedCount: number;
  createdAt: string;
}

export interface ScheduledReminderLogRecord {
  id: string;
  reminderKey: string;
  reminderType: string;
  targetUserId: string;
  entityType: string;
  entityId: string;
  scheduledFor: string | null;
  dispatchedAt: string;
  status: 'sent' | 'skipped_preference' | 'failed';
  metadata: Record<string, unknown>;
}
