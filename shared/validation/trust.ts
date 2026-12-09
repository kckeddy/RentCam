import { z } from 'zod';
import {
  TRUST_BADGE_CATALOG,
  type TrustBadgeDescriptor,
  type VerificationWorkflowStatus,
} from '../types/trust';

export const VERIFICATION_WORKFLOW_STATUSES: readonly VerificationWorkflowStatus[] = [
  'NOT_SUBMITTED',
  'PENDING',
  'UNDER_REVIEW',
  'VERIFIED',
  'REJECTED',
  'MORE_INFORMATION_REQUIRED',
  'EXPIRED',
] as const;

export const ALLOWED_VERIFICATION_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const MAX_VERIFICATION_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
export const REVIEW_EDIT_WINDOW_HOURS = 48;

export const identityVerificationSubmitSchema = z.object({
  countryCode: z.string().trim().min(2).max(4).default('CM'),
  issuingCountryCode: z.string().trim().min(2).max(4).default('CM'),
  legalName: z.string().trim().min(2, 'Legal full name is required').max(160),
  documentType: z.enum([
    'national_id',
    'passport',
    'drivers_license',
    'resident_permit',
    'gov_id',
    'other',
  ]),
  documentLast4: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{2,6}$/, 'Provide only the last 2–6 characters, never the full ID number')
    .optional()
    .or(z.literal('')),
  applicantNotes: z.string().trim().max(800).optional(),
});

export const verificationDocUploadRequestSchema = z.object({
  targetType: z.enum(['identity', 'agency', 'property']),
  applicationId: z.string().uuid().optional(),
  agencyId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  documentType: z.string().trim().min(2).max(80),
  documentLabel: z.string().trim().min(2).max(160),
  mimeType: z.enum(ALLOWED_VERIFICATION_MIME_TYPES),
  fileSizeBytes: z.number().int().min(1).max(MAX_VERIFICATION_DOC_BYTES),
  fileBase64: z.string().min(8).optional(),
});

export const agencyVerificationSubmitSchema = z.object({
  registeredBusinessName: z.string().trim().min(2, 'Registered business name is required').max(180),
  displayName: z.string().trim().min(2, 'Public display name is required').max(140),
  registrationNumber: z.string().trim().min(2, 'Registration number (e.g. RCCM) is required').max(100),
  taxIdentifier: z.string().trim().max(100).optional().or(z.literal('')),
  countryCode: z.string().trim().min(2).max(4).default('CM'),
  businessAddress: z.string().trim().min(4, 'Business address is required').max(280),
  officialEmail: z.string().trim().email('Valid official email required').max(160),
  officialPhone: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{7,14}$/, 'International format required (e.g. +237677000000)'),
  authorizedRepresentativeName: z.string().trim().min(2, 'Authorized representative name required').max(140),
  authorizedRepresentativeRole: z.string().trim().min(2).max(100).default('Managing Director'),
  applicantNotes: z.string().trim().max(800).optional(),
});

export const propertyVerificationRequestSchema = z.object({
  claimType: z.enum(['owner_authority', 'land_title_review', 'agency_mandate', 'guesthouse_permit']),
  supportingDocumentIds: z.array(z.string().uuid()).max(12).default([]),
  applicantNotes: z.string().trim().max(1000).optional(),
});

export const adminVerificationDecisionSchema = z
  .object({
    decision: z.enum([
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'MORE_INFORMATION_REQUIRED',
      'EXPIRED',
    ]),
    feedback: z.string().trim().max(1000).optional(),
    expiresInDays: z.number().int().min(7).max(1825).optional(),
    verificationScope: z
      .enum(['documents_reviewed', 'ownership_evidenced', 'agency_authorized'])
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (
      (val.decision === 'REJECTED' || val.decision === 'MORE_INFORMATION_REQUIRED') &&
      (!val.feedback || val.feedback.trim().length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Clear feedback (at least 5 characters) is required when rejecting or requesting more information.',
        path: ['feedback'],
      });
    }
  });

export const createReviewSchema = z.object({
  targetType: z.enum(['property', 'guesthouse', 'owner', 'agency']),
  propertyId: z.string().uuid().nullable().optional(),
  guesthouseId: z.string().uuid().nullable().optional(),
  targetUserId: z.string().uuid().nullable().optional(),
  agencyId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  eligibilityType: z.enum([
    'completed_stay',
    'verified_rental',
    'verified_transaction',
    'admin_verified_interaction',
  ]),
  eligibilityReferenceId: z.string().trim().min(1).max(120),
  rating: z.number().int().min(1).max(5),
  communicationRating: z.number().int().min(1).max(5).nullable().optional(),
  accuracyRating: z.number().int().min(1).max(5).nullable().optional(),
  professionalismRating: z.number().int().min(1).max(5).nullable().optional(),
  responsivenessRating: z.number().int().min(1).max(5).nullable().optional(),
  title: z.string().trim().max(140).optional(),
  comment: z.string().trim().min(8, 'Please share at least 8 characters about your experience').max(2500),
});

export const editReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  communicationRating: z.number().int().min(1).max(5).nullable().optional(),
  accuracyRating: z.number().int().min(1).max(5).nullable().optional(),
  professionalismRating: z.number().int().min(1).max(5).nullable().optional(),
  responsivenessRating: z.number().int().min(1).max(5).nullable().optional(),
  title: z.string().trim().max(140).optional(),
  comment: z.string().trim().min(8).max(2500),
  editReason: z.string().trim().max(240).optional(),
});

export const reviewResponseSchema = z.object({
  body: z.string().trim().min(3, 'Response must be at least 3 characters').max(1500),
});

export const submitTrustReportSchema = z.object({
  entityType: z.enum(['property', 'profile', 'agency', 'message', 'review']),
  entityId: z.string().uuid(),
  reason: z.enum([
    'suspected_scam',
    'fake_property',
    'misleading_pricing',
    'already_taken',
    'unauthorized_listing',
    'suspicious_seller',
    'fake_agency',
    'abusive_behavior',
    'spam',
    'fake_review',
    'inaccurate_info',
    'wrong_location',
    'inappropriate_content',
    'other',
  ]),
  details: z.string().trim().max(2000).optional(),
});

export const moderateTrustReportSchema = z.object({
  status: z.enum(['under_review', 'resolved', 'dismissed']),
  resolutionAction: z.enum([
    'no_action',
    'warning_issued',
    'listing_suspended',
    'listing_corrections_requested',
    'user_suspended',
    'agency_suspended',
    'review_hidden',
    'review_removed',
    'message_flagged',
    'dismissed',
  ]),
  resolutionNotes: z.string().trim().max(1200).optional(),
});

export const moderateReviewSchema = z.object({
  moderationStatus: z.enum(['published', 'flagged', 'hidden', 'removed']),
  notes: z.string().trim().max(800).optional(),
});

export const updateRetentionPolicySchema = z.object({
  policyKey: z.string().trim().min(2).max(80),
  retentionDays: z.number().int().min(0).max(3650),
  autoPurgeEnabled: z.boolean(),
});

/**
 * Pure helper detecting spam, external phishing links, or abusive/harassment patterns
 * in review copy without relying on any external API.
 */
export function inspectReviewSpamSignals(text: string): {
  flags: string[];
  score: number;
  blocked: boolean;
} {
  const normalized = text.trim();
  const flags: string[] = [];
  let score = 0;

  if (/https?:\/\/|wa\.me\/|t\.me\/|bit\.ly\//i.test(normalized)) {
    flags.push('external_link');
    score += 35;
  }

  if (/(\bwhatsapp\b|\btelegram\b).*?\+?[0-9]{6,}/i.test(normalized)) {
    flags.push('off_platform_solicitation');
    score += 30;
  }

  if (/(.)\1{7,}/.test(normalized)) {
    flags.push('repetitive_characters');
    score += 25;
  }

  const words = normalized.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 6) {
    const uniqueRatio = new Set(words).size / words.length;
    if (uniqueRatio < 0.35) {
      flags.push('repetitive_words');
      score += 35;
    }
  }

  if (/\b(kill|scammer\s+die|threat|extort|blackmail|bribe)\b/i.test(normalized)) {
    flags.push('abusive_or_coercive_language');
    score += 60;
  }

  return {
    flags,
    score,
    blocked: score >= 80,
  };
}

/**
 * Checks whether a review edit is still allowed (within configurable window).
 */
export function isWithinReviewEditWindow(
  createdAtIso: string,
  editDeadlineAtIso?: string | null,
  now: Date = new Date(),
): boolean {
  const deadlineMs = editDeadlineAtIso
    ? Date.parse(editDeadlineAtIso)
    : Date.parse(createdAtIso) + REVIEW_EDIT_WINDOW_HOURS * 3600 * 1000;
  if (Number.isNaN(deadlineMs)) return false;
  return now.getTime() <= deadlineMs;
}

/**
 * Builds transparent, database-backed public trust badges (never fabricated).
 */
export function derivePublicTrustBadges(input: {
  identityVerified?: boolean;
  agencyVerified?: boolean;
  moderationStatus?: string | null;
  propertyVerificationStatus?: string | null;
  ownerCreatedAt?: string | null;
  now?: Date;
}): TrustBadgeDescriptor[] {
  const badges: TrustBadgeDescriptor[] = [];
  if (input.identityVerified) {
    badges.push(TRUST_BADGE_CATALOG.identity_verified);
  }
  if (input.agencyVerified) {
    badges.push(TRUST_BADGE_CATALOG.verified_agency);
  }
  if (input.propertyVerificationStatus === 'VERIFIED') {
    badges.push(TRUST_BADGE_CATALOG.documents_reviewed);
  } else if (
    input.moderationStatus &&
    ['approved', 'published', 'active', 'under_offer'].includes(input.moderationStatus)
  ) {
    badges.push(TRUST_BADGE_CATALOG.listing_reviewed);
  }

  if (input.ownerCreatedAt) {
    const createdMs = Date.parse(input.ownerCreatedAt);
    const nowMs = (input.now ?? new Date()).getTime();
    if (!Number.isNaN(createdMs)) {
      const ageDays = (nowMs - createdMs) / (1000 * 60 * 60 * 24);
      badges.push(
        ageDays >= 90
          ? TRUST_BADGE_CATALOG.established_member
          : TRUST_BADGE_CATALOG.new_member,
      );
    }
  }

  return badges;
}

/**
 * Redacts private/sensitive fields from public profile or notification payloads.
 */
export function sanitizePublicTrustText(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\b[A-Z]{1,3}[- ]?\d{6,14}\b/g, '[REDACTED_DOC]')
    .replace(/\b\d{9,16}\b/g, '[REDACTED_NUM]')
    .trim();
}
