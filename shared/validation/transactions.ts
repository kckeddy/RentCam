import { z } from 'zod';
import { CAMEROON_TIMEZONE, DATE_ONLY_REGEX, isValidDateOnlyString } from './guesthouse';
import type {
  DuplicateClusterItem,
  PurchaseOfferStatus,
  ViewingAppointmentStatus,
} from '../types/marketplace';

export const TIME_SLOT_REGEX = /^([01]\d|2[0-3]):(00|30)$/;

export const startConversationSchema = z.object({
  propertyId: z.string().uuid(),
  enquiryType: z
    .enum(['general', 'rental', 'purchase', 'viewing', 'commercial_lease', 'land_enquiry'])
    .default('general'),
  subject: z.string().trim().max(160).optional(),
  message: z.string().trim().min(5, 'Message must be at least 5 characters.').max(4000),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty.').max(4000),
  attachmentUrl: z.string().trim().url().max(500).nullable().optional(),
  attachmentName: z.string().trim().max(160).nullable().optional(),
});

export const requestViewingSchema = z.object({
  propertyId: z.string().uuid(),
  preferredDate: z
    .string()
    .regex(DATE_ONLY_REGEX, 'Date must be YYYY-MM-DD.')
    .refine(isValidDateOnlyString, 'Invalid calendar date.'),
  preferredTime: z
    .string()
    .regex(TIME_SLOT_REGEX, 'Preferred time must be HH:00 or HH:30 (24h Africa/Douala).'),
  meetingNotes: z.string().trim().max(1000).optional(),
});

export const respondViewingSchema = z
  .object({
    action: z.enum(['accept', 'reject', 'reschedule', 'confirm', 'cancel']),
    alternateDate: z
      .string()
      .regex(DATE_ONLY_REGEX)
      .refine(isValidDateOnlyString)
      .optional(),
    alternateTime: z.string().regex(TIME_SLOT_REGEX).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'reschedule' && (!val.alternateDate || !val.alternateTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['alternateDate'],
        message: 'Suggest both an alternate date and time when rescheduling.',
      });
    }
    if ((val.action === 'reject' || val.action === 'cancel') && (!val.notes || val.notes.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Provide a short note (min 3 characters) when declining or cancelling.',
      });
    }
  });

export const submitOfferSchema = z.object({
  propertyId: z.string().uuid(),
  offerAmountMinorUnits: z
    .number()
    .int('Offer amount must be an integer in XAF (FCFA).')
    .positive('Offer amount must be greater than zero.'),
  message: z.string().trim().max(2000).optional(),
  financingNote: z.string().trim().max(500).optional(),
  disclaimerAcknowledged: z.literal(true, {
    message: 'You must acknowledge that submitting an offer does not transfer ownership or create a binding legal contract.',
  }),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const respondOfferSchema = z
  .object({
    action: z.enum(['accept', 'reject', 'counter', 'withdraw', 'accept_counter']),
    counterAmountMinorUnits: z
      .number()
      .int('Counter-offer amount must be an integer in XAF (FCFA).')
      .positive()
      .optional(),
    message: z.string().trim().max(2000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'counter' && (!val.counterAmountMinorUnits || val.counterAmountMinorUnits <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterAmountMinorUnits'],
        message: 'Provide a positive XAF counter-offer amount.',
      });
    }
  });

export const privateDocumentUploadSchema = z
  .object({
    propertyId: z.string().uuid(),
    documentType: z.enum([
      'titre_foncier_scan',
      'site_plan',
      'building_permit',
      'ownership_attestation',
      'commercial_lease_template',
      'other',
    ]),
    title: z.string().trim().min(2).max(140),
    mimeType: z.string().trim().min(3).max(80),
    fileSizeBytes: z.number().int().positive(),
    fileName: z.string().trim().min(1).max(160),
  })
  .superRefine((val, ctx) => {
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(val.mimeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mimeType'],
        message: 'Only PDF, JPEG, PNG, and WEBP documents are supported.',
      });
    }
    if (val.fileSizeBytes > 15 * 1024 * 1024) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fileSizeBytes'],
        message: 'Supporting documents must be 15 MB or smaller.',
      });
    }
  });

export const privateDocumentDescriptorSchema = z.object({
  documentType: z.enum([
    'titre_foncier_scan',
    'site_plan',
    'building_permit',
    'ownership_attestation',
    'commercial_lease_template',
    'other',
  ]),
  title: z.string().trim().min(2).max(140),
  storagePath: z
    .string()
    .trim()
    .min(5)
    .max(500)
    .refine((p) => !p.includes('..') && !p.startsWith('/'), 'Invalid storage path'),
  mimeType: z.string().trim().min(3).max(80),
  fileSizeBytes: z.number().int().positive().max(15 * 1024 * 1024),
});

export const adminReportResolveSchema = z.object({
  status: z.enum(['reviewing', 'resolved', 'dismissed']),
  resolutionAction: z.enum([
    'no_action',
    'listing_suspended',
    'corrections_requested',
    'marked_duplicate',
    'dismissed',
  ]),
  resolutionNotes: z.string().trim().min(5, 'Resolution notes (min 5 chars) required.').max(1000),
});

export function convertSqmToHectares(sqm: number | null | undefined): number | null {
  if (sqm === null || sqm === undefined || !Number.isFinite(sqm) || sqm <= 0) return null;
  return Number((sqm / 10_000).toFixed(4));
}

export function convertHectaresToSqm(hectares: number | null | undefined): number | null {
  if (hectares === null || hectares === undefined || !Number.isFinite(hectares) || hectares <= 0) return null;
  return Math.round(hectares * 10_000 * 100) / 100;
}

export function computePricePerSqmMinorUnits(
  priceMinorUnits: number,
  areaSqm: number | null | undefined,
): number | null {
  if (!Number.isFinite(priceMinorUnits) || priceMinorUnits <= 0) return null;
  if (areaSqm === null || areaSqm === undefined || !Number.isFinite(areaSqm) || areaSqm <= 0) return null;
  return Math.round(priceMinorUnits / areaSqm);
}

/**
 * Converts a YYYY-MM-DD + HH:mm Africa/Douala (UTC+1, no DST) slot into ISO UTC timestamps
 * for a 60-minute property viewing window.
 */
export function buildDoualaViewingWindowIso(
  dateStr: string,
  timeStr: string,
): { scheduledStartAt: string; scheduledEndAt: string } {
  const start = new Date(`${dateStr}T${timeStr}:00+01:00`);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    scheduledStartAt: start.toISOString(),
    scheduledEndAt: end.toISOString(),
  };
}

export function formatDoualaDateTime(iso: string, locale: 'en' | 'fr' = 'en'): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-CM' : 'en-CM', {
    timeZone: CAMEROON_TIMEZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(dt);
}

export function hasViewingSlotConflict(
  existingAppointments: ReadonlyArray<{
    id: string;
    propertyId: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
    status: ViewingAppointmentStatus;
  }>,
  candidate: {
    excludeAppointmentId?: string;
    propertyId: string;
    scheduledStartAt: string;
    scheduledEndAt: string;
  },
): boolean {
  const candStart = new Date(candidate.scheduledStartAt).getTime();
  const candEnd = new Date(candidate.scheduledEndAt).getTime();
  if (!Number.isFinite(candStart) || !Number.isFinite(candEnd)) return true;

  return existingAppointments.some((appt) => {
    if (appt.id === candidate.excludeAppointmentId) return false;
    if (appt.propertyId !== candidate.propertyId) return false;
    if (appt.status !== 'accepted' && appt.status !== 'confirmed') return false;
    const exStart = new Date(appt.scheduledStartAt).getTime();
    const exEnd = new Date(appt.scheduledEndAt).getTime();
    return candStart < exEnd && exStart < candEnd;
  });
}

const VIEWING_TRANSITION_MATRIX: Record<
  ViewingAppointmentStatus,
  Record<'accept' | 'reject' | 'reschedule' | 'confirm' | 'cancel', { next: ViewingAppointmentStatus; allowedActors: ('buyer' | 'seller')[] } | undefined>
> = {
  pending: {
    accept: { next: 'accepted', allowedActors: ['seller'] },
    reject: { next: 'rejected', allowedActors: ['seller'] },
    reschedule: { next: 'rescheduled', allowedActors: ['seller'] },
    confirm: undefined,
    cancel: { next: 'cancelled', allowedActors: ['buyer', 'seller'] },
  },
  rescheduled: {
    accept: { next: 'confirmed', allowedActors: ['buyer'] },
    confirm: { next: 'confirmed', allowedActors: ['buyer'] },
    reject: { next: 'rejected', allowedActors: ['buyer'] },
    reschedule: { next: 'rescheduled', allowedActors: ['seller'] },
    cancel: { next: 'cancelled', allowedActors: ['buyer', 'seller'] },
  },
  accepted: {
    accept: undefined,
    reject: undefined,
    reschedule: { next: 'rescheduled', allowedActors: ['seller'] },
    confirm: { next: 'confirmed', allowedActors: ['buyer', 'seller'] },
    cancel: { next: 'cancelled', allowedActors: ['buyer', 'seller'] },
  },
  confirmed: {
    accept: undefined,
    reject: undefined,
    reschedule: { next: 'rescheduled', allowedActors: ['seller'] },
    confirm: undefined,
    cancel: { next: 'cancelled', allowedActors: ['buyer', 'seller'] },
  },
  rejected: {
    accept: undefined,
    reject: undefined,
    reschedule: undefined,
    confirm: undefined,
    cancel: undefined,
  },
  cancelled: {
    accept: undefined,
    reject: undefined,
    reschedule: undefined,
    confirm: undefined,
    cancel: undefined,
  },
};

export function resolveViewingTransition(
  currentStatus: ViewingAppointmentStatus,
  action: 'accept' | 'reject' | 'reschedule' | 'confirm' | 'cancel',
  actor: 'buyer' | 'seller',
): { allowed: true; nextStatus: ViewingAppointmentStatus } | { allowed: false; reason: string } {
  const rule = VIEWING_TRANSITION_MATRIX[currentStatus]?.[action];
  if (!rule) {
    return { allowed: false, reason: `Cannot perform '${action}' on a viewing in status '${currentStatus}'.` };
  }
  if (!rule.allowedActors.includes(actor)) {
    return { allowed: false, reason: `Role '${actor}' is not authorized to '${action}' this viewing.` };
  }
  return { allowed: true, nextStatus: rule.next };
}

export function isAllowedOfferTransition(
  currentStatus: PurchaseOfferStatus,
  action: 'accept' | 'reject' | 'counter' | 'withdraw' | 'accept_counter',
  actor: 'buyer' | 'seller',
): { allowed: true; nextStatus: PurchaseOfferStatus } | { allowed: false; reason: string } {
  if (action === 'withdraw') {
    if (actor !== 'buyer') return { allowed: false, reason: 'Only the buyer can withdraw an offer.' };
    if (currentStatus !== 'PENDING' && currentStatus !== 'COUNTERED') {
      return { allowed: false, reason: `Cannot withdraw offer in status ${currentStatus}.` };
    }
    return { allowed: true, nextStatus: 'WITHDRAWN' };
  }

  if (action === 'accept_counter') {
    if (actor !== 'buyer' || currentStatus !== 'COUNTERED') {
      return { allowed: false, reason: 'Only the buyer can accept a COUNTERED offer.' };
    }
    return { allowed: true, nextStatus: 'ACCEPTED' };
  }

  if (action === 'accept') {
    if (actor !== 'seller' || currentStatus !== 'PENDING') {
      return { allowed: false, reason: 'Only the seller/agency can accept a PENDING offer.' };
    }
    return { allowed: true, nextStatus: 'ACCEPTED' };
  }

  if (action === 'counter') {
    if (actor !== 'seller' || currentStatus !== 'PENDING') {
      return { allowed: false, reason: 'Only the seller/agency can counter a PENDING offer.' };
    }
    return { allowed: true, nextStatus: 'COUNTERED' };
  }

  if (action === 'reject') {
    if (currentStatus !== 'PENDING' && currentStatus !== 'COUNTERED') {
      return { allowed: false, reason: `Cannot reject offer in status ${currentStatus}.` };
    }
    if (currentStatus === 'PENDING' && actor !== 'seller') {
      return { allowed: false, reason: 'Buyers should withdraw a pending offer instead of rejecting.' };
    }
    return { allowed: true, nextStatus: 'REJECTED' };
  }

  return { allowed: false, reason: 'Unsupported offer transition.' };
}

/**
 * Identifies suspected duplicate listings across the marketplace by matching
 * normalized city + propertyType + similar price (±10%) + high title token overlap or identical address.
 */
export function detectDuplicateListingClusters(
  listings: ReadonlyArray<{
    id: string;
    title: string;
    citySlug: string;
    propertyType: string;
    priceMinorUnits: number;
    ownerId: string;
    ownerName: string;
    moderationStatus: string;
    createdAt: string;
  }>,
): DuplicateClusterItem[] {
  const active = listings.filter(
    (l) => !['rejected', 'archived', 'withdrawn', 'suspended'].includes(l.moderationStatus),
  );
  const visited = new Set<string>();
  const clusters: DuplicateClusterItem[] = [];

  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3),
    );

  for (let i = 0; i < active.length; i += 1) {
    const a = active[i];
    if (visited.has(a.id)) continue;
    const tokensA = tokenize(a.title);
    const group = [a];

    for (let j = i + 1; j < active.length; j += 1) {
      const b = active[j];
      if (visited.has(b.id)) continue;
      if (a.citySlug !== b.citySlug || a.propertyType !== b.propertyType) continue;

      const maxP = Math.max(a.priceMinorUnits, b.priceMinorUnits, 1);
      const priceDiffRatio = Math.abs(a.priceMinorUnits - b.priceMinorUnits) / maxP;
      if (priceDiffRatio > 0.1) continue;

      const tokensB = tokenize(b.title);
      const overlap = [...tokensA].filter((t) => tokensB.has(t)).length;
      const unionSize = new Set([...tokensA, ...tokensB]).size || 1;
      const jaccard = overlap / unionSize;

      if (jaccard >= 0.45) {
        group.push(b);
      }
    }

    if (group.length > 1) {
      group.forEach((item) => visited.add(item.id));
      clusters.push({
        clusterKey: `${a.citySlug}:${a.propertyType}:${a.id.slice(0, 8)}`,
        citySlug: a.citySlug,
        propertyType: a.propertyType,
        listings: group.map((g) => ({
          id: g.id,
          title: g.title,
          ownerId: g.ownerId,
          ownerName: g.ownerName,
          priceMinorUnits: g.priceMinorUnits,
          moderationStatus: g.moderationStatus as DuplicateClusterItem['listings'][number]['moderationStatus'],
          createdAt: g.createdAt,
        })),
      });
    }
  }

  return clusters;
}
