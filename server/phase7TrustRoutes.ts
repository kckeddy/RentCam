import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchPlatformNotification } from './notificationService';
import type { AppRole } from '../shared/types/domain';
import type {
  AgencyVerificationRecord,
  CountryVerificationRule,
  DataRetentionPolicyRecord,
  IdentityVerificationRecord,
  PublicReputationProfile,
  ReviewEligibilityOption,
  ReviewRecord,
  TrustReportRecord,
  VerificationDocumentRecord,
  VerificationWorkflowStatus,
} from '../shared/types/trust';
import {
  adminVerificationDecisionSchema,
  agencyVerificationSubmitSchema,
  createReviewSchema,
  derivePublicTrustBadges,
  editReviewSchema,
  identityVerificationSubmitSchema,
  inspectReviewSpamSignals,
  isWithinReviewEditWindow,
  moderateReviewSchema,
  moderateTrustReportSchema,
  propertyVerificationRequestSchema,
  REVIEW_EDIT_WINDOW_HOURS,
  reviewResponseSchema,
  sanitizePublicTrustText,
  submitTrustReportSchema,
  updateRetentionPolicySchema,
  verificationDocUploadRequestSchema,
} from '../shared/validation/trust';
import { sanitizePublicPropertyLocation } from '../shared/geo/geospatial';
import { FRIENDLY_SCHEMA_PENDING_MESSAGE, isMissingSchemaTableError } from './schemaUtils';
import { mapSupabasePropertyRow, PROPERTY_SELECT_QUERY, resolvePropertySignedMedia } from './marketplaceRoutes';

export interface TrustAuthRequest extends Request {
  authUserId?: string;
  authUserEmail?: string;
  authRoles?: AppRole[];
  schemaPending?: boolean;
}

interface TrustRouteDeps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: TrustAuthRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: TrustAuthRequest, res: Response, next: NextFunction) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// In-memory sliding-window safeguard layered in addition to DB duplicate/history checks
const reportRateWindow = new Map<string, number[]>();
const MAX_REPORTS_PER_HOUR = 8;

function checkReportRateLimit(userId: string, nowMs = Date.now()): boolean {
  const cutoff = nowMs - 60 * 60 * 1000;
  const recent = (reportRateWindow.get(userId) ?? []).filter((ts) => ts >= cutoff);
  if (recent.length >= MAX_REPORTS_PER_HOUR) {
    reportRateWindow.set(userId, recent);
    return false;
  }
  recent.push(nowMs);
  reportRateWindow.set(userId, recent);
  return true;
}

function extFromMime(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

function mapDocRow(row: Record<string, unknown>): VerificationDocumentRecord {
  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    targetType: (row.target_type ?? 'identity') as VerificationDocumentRecord['targetType'],
    documentType: String(row.document_type ?? 'other'),
    documentLabel: String(row.document_label ?? 'Document'),
    storageBucket: (row.storage_bucket ?? 'verification-documents') as VerificationDocumentRecord['storageBucket'],
    storagePath: String(row.storage_path ?? ''),
    mimeType: String(row.mime_type ?? 'application/pdf'),
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    reviewStatus: (row.review_status ?? 'pending') as VerificationDocumentRecord['reviewStatus'],
    retentionExpiresAt: row.retention_expires_at ? String(row.retention_expires_at) : null,
    purgedAt: row.purged_at ? String(row.purged_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapIdentityApp(
  row: Record<string, unknown>,
  docs: VerificationDocumentRecord[],
): IdentityVerificationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    countryCode: String(row.country_code ?? 'CM'),
    legalName: String(row.legal_name ?? ''),
    documentType: (row.document_type ?? 'national_id') as IdentityVerificationRecord['documentType'],
    documentLast4: row.document_last4 ? String(row.document_last4) : null,
    issuingCountryCode: String(row.issuing_country_code ?? 'CM'),
    workflowStatus: (row.workflow_status ?? 'PENDING') as VerificationWorkflowStatus,
    applicantNotes: row.applicant_notes ? String(row.applicant_notes) : null,
    adminFeedback: row.admin_feedback ? String(row.admin_feedback) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    retentionExpiresAt: row.retention_expires_at ? String(row.retention_expires_at) : null,
    submissionCount: Number(row.submission_count ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    documents: docs,
  };
}

function mapAgencyApp(
  row: Record<string, unknown>,
  docs: VerificationDocumentRecord[],
): AgencyVerificationRecord {
  return {
    id: String(row.id),
    agencyId: String(row.agency_id),
    submittedByUserId: String(row.submitted_by_user_id),
    registeredBusinessName: String(row.registered_business_name ?? ''),
    displayName: String(row.display_name ?? ''),
    registrationNumber: String(row.registration_number ?? ''),
    taxIdentifier: row.tax_identifier ? String(row.tax_identifier) : null,
    countryCode: String(row.country_code ?? 'CM'),
    businessAddress: String(row.business_address ?? ''),
    officialEmail: String(row.official_email ?? ''),
    officialPhone: String(row.official_phone ?? ''),
    authorizedRepresentativeName: String(row.authorized_representative_name ?? ''),
    authorizedRepresentativeRole: String(row.authorized_representative_role ?? 'Managing Director'),
    workflowStatus: (row.workflow_status ?? 'PENDING') as VerificationWorkflowStatus,
    applicantNotes: row.applicant_notes ? String(row.applicant_notes) : null,
    adminFeedback: row.admin_feedback ? String(row.admin_feedback) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    retentionExpiresAt: row.retention_expires_at ? String(row.retention_expires_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    documents: docs,
  };
}

function mapReviewRow(
  row: Record<string, unknown>,
  viewerUserId?: string,
  viewerAdminAgencyIds: Set<string> = new Set(),
): ReviewRecord {
  const authorProf = row.profiles as { full_name?: string } | null;
  const respRaw = Array.isArray(row.review_responses)
    ? (row.review_responses[0] as Record<string, unknown> | undefined)
    : (row.review_responses as Record<string, unknown> | null | undefined);
  const respProf = respRaw?.profiles as { full_name?: string } | null | undefined;

  const createdAt = String(row.created_at);
  const editDeadlineAt = row.edit_deadline_at ? String(row.edit_deadline_at) : null;
  const authorUserId = String(row.author_user_id);
  const targetUserId = row.target_user_id ? String(row.target_user_id) : null;
  const agencyId = row.agency_id ? String(row.agency_id) : null;
  const hasActiveResponse = Boolean(respRaw && !respRaw.deleted_at);

  const canRespond = Boolean(
    viewerUserId &&
      !hasActiveResponse &&
      (targetUserId === viewerUserId || (agencyId && viewerAdminAgencyIds.has(agencyId))),
  );

  return {
    id: String(row.id),
    authorUserId,
    authorDisplayName: sanitizePublicTrustText(String(authorProf?.full_name || 'RENTCAM Member')),
    targetType: (row.target_type ?? 'property') as ReviewRecord['targetType'],
    propertyId: row.property_id ? String(row.property_id) : null,
    guesthouseId: row.guesthouse_id ? String(row.guesthouse_id) : null,
    targetUserId,
    agencyId,
    reservationId: row.reservation_id ? String(row.reservation_id) : null,
    eligibilityType: (row.eligibility_type ?? 'completed_stay') as ReviewRecord['eligibilityType'],
    rating: Number(row.rating ?? 5),
    communicationRating:
      row.communication_rating !== null && row.communication_rating !== undefined
        ? Number(row.communication_rating)
        : null,
    accuracyRating:
      row.accuracy_rating !== null && row.accuracy_rating !== undefined
        ? Number(row.accuracy_rating)
        : null,
    professionalismRating:
      row.professionalism_rating !== null && row.professionalism_rating !== undefined
        ? Number(row.professionalism_rating)
        : null,
    responsivenessRating:
      row.responsiveness_rating !== null && row.responsiveness_rating !== undefined
        ? Number(row.responsiveness_rating)
        : null,
    title: row.title ? sanitizePublicTrustText(String(row.title)) : null,
    comment: row.comment ? sanitizePublicTrustText(String(row.comment)) : null,
    moderationStatus: (row.moderation_status ?? 'published') as ReviewRecord['moderationStatus'],
    spamFlags: Array.isArray(row.spam_flags) ? row.spam_flags.map(String) : [],
    spamScore: Number(row.spam_score ?? 0),
    editedAt: row.edited_at ? String(row.edited_at) : null,
    editCount: Number(row.edit_count ?? 0),
    editDeadlineAt,
    canEdit: Boolean(
      viewerUserId &&
        viewerUserId === authorUserId &&
        isWithinReviewEditWindow(createdAt, editDeadlineAt),
    ),
    canRespond,
    response:
      respRaw && !respRaw.deleted_at && respRaw.moderation_status === 'published'
        ? {
            id: String(respRaw.id),
            reviewId: String(respRaw.review_id),
            responderUserId: String(respRaw.responder_user_id),
            responderName: String(respProf?.full_name || 'Property Representative'),
            agencyId: respRaw.agency_id ? String(respRaw.agency_id) : null,
            body: sanitizePublicTrustText(String(respRaw.body ?? '')),
            moderationStatus: (respRaw.moderation_status ?? 'published') as 'published',
            createdAt: String(respRaw.created_at),
            updatedAt: String(respRaw.updated_at),
          }
        : null,
    createdAt,
  };
}

const DEFAULT_COUNTRY_RULES: CountryVerificationRule[] = [
  {
    countryCode: 'CM',
    verificationScope: 'individual',
    requiredDocuments: ['national_id', 'passport', 'drivers_license', 'resident_permit'],
    optionalDocuments: ['proof_of_address'],
    guidanceEn:
      'Upload one valid Cameroon government photo ID (CNI, Passport, Driver License, or Resident Permit). Files are stored privately and visible only to trust reviewers.',
    guidanceFr:
      'Televersez une piece d’identite officielle valide au Cameroun (CNI, Passeport, Permis ou Carte de sejour). Les documents restent strictement prives.',
  },
  {
    countryCode: 'CM',
    verificationScope: 'agency',
    requiredDocuments: ['rccm_certificate', 'niu_tax_card', 'authorized_rep_id'],
    optionalDocuments: ['agency_mandate_letter', 'office_lease_proof'],
    guidanceEn:
      'Provide Cameroon RCCM certificate, NIU Taxpayer Card, and an authorized representative ID.',
    guidanceFr:
      'Fournissez votre RCCM, carte de contribuable (NIU) et la piece du representant autorise.',
  },
  {
    countryCode: 'CM',
    verificationScope: 'property',
    requiredDocuments: ['ownership_or_mandate_evidence'],
    optionalDocuments: ['titre_foncier_scan', 'site_plan', 'building_permit', 'guesthouse_license'],
    guidanceEn:
      'Submit supporting authority documents (land title extract, ownership attestation, lease mandate, or guesthouse permit).',
    guidanceFr:
      'Soumettez vos justificatifs (extrait de titre foncier, attestation de propriete, mandat ou licence d’hebergement).',
  },
];

async function isAgencyAdminOrOwner(
  serviceClient: SupabaseClient,
  agencyId: string,
  userId: string,
): Promise<boolean> {
  const [{ data: ag }, { data: member }] = await Promise.all([
    serviceClient.from('agencies').select('owner_user_id').eq('id', agencyId).maybeSingle(),
    serviceClient
      .from('agency_members')
      .select('member_role')
      .eq('agency_id', agencyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .is('deleted_at', null)
      .maybeSingle(),
  ]);

  return Boolean(
    ag?.owner_user_id === userId ||
      member?.member_role === 'owner' ||
      member?.member_role === 'manager',
  );
}

async function resolveOptionalAuthUser(
  req: Request,
  serviceClient: SupabaseClient,
): Promise<{ userId: string | null; adminAgencyIds: Set<string> }> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return { userId: null, adminAgencyIds: new Set() };
  }
  const token = authHeader.slice(7).trim();
  const { data, error } = await serviceClient.auth.getUser(token);
  const candidateUserId = !error ? (data.user?.id ?? null) : null;
  if (!candidateUserId) {
    return { userId: null, adminAgencyIds: new Set() };
  }

  const { data: profileStatus } = await serviceClient
    .from('profiles')
    .select('is_suspended, deleted_at')
    .eq('id', candidateUserId)
    .maybeSingle();

  if (profileStatus && (profileStatus.is_suspended || profileStatus.deleted_at)) {
    return { userId: null, adminAgencyIds: new Set() };
  }

  const userId = candidateUserId;
  const adminAgencyIds = new Set<string>();
  const [{ data: owned }, { data: memberships }] = await Promise.all([
    serviceClient.from('agencies').select('id').eq('owner_user_id', userId).is('deleted_at', null),
    serviceClient
      .from('agency_members')
      .select('agency_id, member_role')
      .eq('user_id', userId)
      .eq('status', 'active')
      .in('member_role', ['owner', 'manager'])
      .is('deleted_at', null),
  ]);
  for (const a of owned ?? []) adminAgencyIds.add(String(a.id));
  for (const m of memberships ?? []) adminAgencyIds.add(String(m.agency_id));
  return { userId, adminAgencyIds };
}

export function createPhase7TrustRouter({
  createServiceClient,
  requireAuthenticatedUser,
  requireAdmin,
}: TrustRouteDeps) {
  const router = Router();

  // ============================================================================
  // 1. PUBLIC & AUTHENTICATED COUNTRY VERIFICATION RULES + RETENTION DISCLOSURE
  // ============================================================================

  router.get('/trust/verification-rules', async (req, res) => {
    const countryCode =
      typeof req.query.countryCode === 'string' && req.query.countryCode.trim()
        ? req.query.countryCode.trim().toUpperCase()
        : 'CM';

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({
        rules: DEFAULT_COUNTRY_RULES.filter((r) => r.countryCode === countryCode || countryCode === 'CM'),
        retentionSummary: [],
      });
      return;
    }

    const [{ data: rulesData, error: rulesErr }, { data: retData }] = await Promise.all([
      serviceClient
        .from('country_verification_rules')
        .select('*')
        .in('country_code', [countryCode, 'DEFAULT'])
        .eq('is_active', true),
      serviceClient.from('data_retention_policies').select('*').order('policy_key', { ascending: true }),
    ]);

    if (rulesErr) {
      if (isMissingSchemaTableError(rulesErr)) {
        res.json({
          rules: DEFAULT_COUNTRY_RULES,
          retentionSummary: [],
          schemaPending: true,
        });
        return;
      }
      res.status(500).json({ error: rulesErr.message });
      return;
    }

    const byScope = new Map<string, CountryVerificationRule>();
    for (const r of rulesData ?? []) {
      const cc = String(r.country_code);
      const scope = String(r.verification_scope) as CountryVerificationRule['verificationScope'];
      if (!byScope.has(scope) || cc === countryCode) {
        byScope.set(scope, {
          id: String(r.id),
          countryCode: cc,
          verificationScope: scope,
          requiredDocuments: Array.isArray(r.required_documents) ? r.required_documents.map(String) : [],
          optionalDocuments: Array.isArray(r.optional_documents) ? r.optional_documents.map(String) : [],
          guidanceEn: String(r.guidance_en ?? ''),
          guidanceFr: String(r.guidance_fr ?? ''),
        });
      }
    }

    const retentionSummary: DataRetentionPolicyRecord[] = (retData ?? []).map((p) => ({
      id: String(p.id),
      policyKey: String(p.policy_key),
      labelEn: String(p.label_en),
      labelFr: String(p.label_fr),
      retentionDays: Number(p.retention_days ?? 90),
      autoPurgeEnabled: Boolean(p.auto_purge_enabled),
      descriptionEn: String(p.description_en ?? ''),
      descriptionFr: String(p.description_fr ?? ''),
      lastPurgeRunAt: p.last_purge_run_at ? String(p.last_purge_run_at) : null,
    }));

    res.json({
      rules: byScope.size > 0 ? Array.from(byScope.values()) : DEFAULT_COUNTRY_RULES,
      retentionSummary,
    });
  });

  // ============================================================================
  // 2. INDIVIDUAL IDENTITY VERIFICATION
  // ============================================================================

  router.get('/trust/identity/me', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    if (req.schemaPending) {
      res.json({ application: null, profileVerificationStatus: 'unverified', schemaPending: true });
      return;
    }

    const [{ data: prof }, { data: appRow, error: appErr }] = await Promise.all([
      serviceClient.from('profiles').select('verification_status').eq('id', req.authUserId).maybeSingle(),
      serviceClient
        .from('identity_verification_applications')
        .select('*')
        .eq('user_id', req.authUserId)
        .eq('is_current', true)
        .is('deleted_at', null)
        .maybeSingle(),
    ]);

    if (appErr) {
      if (isMissingSchemaTableError(appErr)) {
        res.json({
          application: null,
          profileVerificationStatus: prof?.verification_status ?? 'unverified',
          schemaPending: true,
        });
        return;
      }
      res.status(500).json({ error: appErr.message });
      return;
    }

    let docs: VerificationDocumentRecord[] = [];
    if (appRow) {
      const { data: docRows } = await serviceClient
        .from('verification_documents')
        .select('*')
        .eq('identity_application_id', appRow.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });
      docs = (docRows ?? []).map((d) => mapDocRow(d as Record<string, unknown>));
    }

    res.json({
      application: appRow ? mapIdentityApp(appRow as Record<string, unknown>, docs) : null,
      profileVerificationStatus: prof?.verification_status ?? 'unverified',
    });
  });

  router.post('/trust/identity/submit', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const parsed = identityVerificationSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid identity verification payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing, error: exErr } = await serviceClient
      .from('identity_verification_applications')
      .select('id, workflow_status, submission_count')
      .eq('user_id', req.authUserId)
      .eq('is_current', true)
      .is('deleted_at', null)
      .maybeSingle();

    if (exErr) {
      if (isMissingSchemaTableError(exErr)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: exErr.message });
      return;
    }

    if (existing?.workflow_status === 'VERIFIED') {
      res.status(409).json({ error: 'Your identity is already verified.' });
      return;
    }

    const payload = parsed.data;
    let applicationId: string;

    if (existing) {
      const { data: updated, error: updErr } = await serviceClient
        .from('identity_verification_applications')
        .update({
          country_code: payload.countryCode.toUpperCase(),
          issuing_country_code: payload.issuingCountryCode.toUpperCase(),
          legal_name: payload.legalName,
          document_type: payload.documentType,
          document_last4: payload.documentLast4 || null,
          applicant_notes: payload.applicantNotes || null,
          workflow_status: 'PENDING',
          admin_feedback: null,
          submission_count: Number(existing.submission_count ?? 1) + 1,
        })
        .eq('id', existing.id)
        .select('id')
        .single();

      if (updErr || !updated) {
        res.status(400).json({ error: updErr?.message ?? 'Unable to update identity submission.' });
        return;
      }
      applicationId = String(updated.id);
    } else {
      const { data: inserted, error: insErr } = await serviceClient
        .from('identity_verification_applications')
        .insert({
          user_id: req.authUserId,
          country_code: payload.countryCode.toUpperCase(),
          issuing_country_code: payload.issuingCountryCode.toUpperCase(),
          legal_name: payload.legalName,
          document_type: payload.documentType,
          document_last4: payload.documentLast4 || null,
          applicant_notes: payload.applicantNotes || null,
          workflow_status: 'PENDING',
        })
        .select('id')
        .single();

      if (insErr || !inserted) {
        res.status(400).json({ error: insErr?.message ?? 'Unable to submit identity verification.' });
        return;
      }
      applicationId = String(inserted.id);
    }

    await Promise.all([
      serviceClient.from('profiles').update({ verification_status: 'pending' }).eq('id', req.authUserId),
      dispatchPlatformNotification(serviceClient, {
        userId: req.authUserId,
        type: 'identity_verification_submitted',
        titleEn: 'Identity verification submitted',
        titleFr: 'Verification d’identite soumise',
        bodyEn: 'Your verification details are queued for confidential Trust & Safety review.',
        bodyFr: 'Vos justificatifs ont ete soumis pour verification confidentielle par RENTCAM.',
      }),
      serviceClient.from('audit_logs').insert({
        actor_user_id: req.authUserId,
        action: 'trust.identity_submitted',
        resource_type: 'identity_verification_applications',
        resource_id: applicationId,
        severity: 'info',
        metadata: { documentType: payload.documentType, countryCode: payload.countryCode.toUpperCase() },
      }),
    ]);

    res.status(201).json({ ok: true, applicationId, workflowStatus: 'PENDING' });
  });

  // ============================================================================
  // 3. PRIVATE VERIFICATION DOCUMENT UPLOAD (NEVER EXPOSED PUBLICLY)
  // ============================================================================

  router.post('/trust/documents/upload', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const parsed = verificationDocUploadRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid document payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const data = parsed.data;
    if (data.targetType === 'agency') {
      if (!data.agencyId) {
        res.status(400).json({ error: 'agencyId is required for agency verification documents.' });
        return;
      }
      const allowed = await isAgencyAdminOrOwner(serviceClient, data.agencyId, req.authUserId);
      if (!allowed) {
        res.status(403).json({ error: 'Only agency owners or managers may upload agency verification files.' });
        return;
      }
    }

    if (data.targetType === 'property' && !data.propertyId) {
      res.status(400).json({ error: 'propertyId is required for property verification documents.' });
      return;
    }

    const bucket = data.targetType === 'property' ? 'property-documents' : 'verification-documents';
    const ext = extFromMime(data.mimeType);
    const fileId = crypto.randomUUID();
    const storagePath =
      data.targetType === 'property'
        ? `${req.authUserId}/${data.propertyId}/${fileId}.${ext}`
        : `${req.authUserId}/${data.targetType}/${fileId}.${ext}`;

    let signedUploadUrl: string | null = null;
    if (data.fileBase64) {
      const cleaned = data.fileBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleaned, 'base64');
      if (buf.length === 0 || buf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Uploaded file exceeds 10 MB limit or is empty.' });
        return;
      }
      const { error: uploadErr } = await serviceClient.storage.from(bucket).upload(storagePath, buf, {
        contentType: data.mimeType,
        upsert: false,
      });
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message });
        return;
      }
    } else {
      const { data: signed, error: signErr } = await serviceClient.storage
        .from(bucket)
        .createSignedUploadUrl(storagePath);
      if (signErr) {
        res.status(400).json({ error: signErr.message });
        return;
      }
      signedUploadUrl = signed?.signedUrl ?? null;
    }

    let identityAppId = data.targetType === 'identity' ? data.applicationId ?? null : null;
    let agencyAppId = data.targetType === 'agency' ? data.applicationId ?? null : null;
    let propertyReqId = data.targetType === 'property' ? data.applicationId ?? null : null;

    if (data.targetType === 'identity' && !identityAppId) {
      const { data: idApp } = await serviceClient
        .from('identity_verification_applications')
        .select('id')
        .eq('user_id', req.authUserId)
        .eq('is_current', true)
        .is('deleted_at', null)
        .maybeSingle();
      identityAppId = idApp?.id ? String(idApp.id) : null;
    }

    if (data.targetType === 'agency' && !agencyAppId && data.agencyId) {
      const { data: agApp } = await serviceClient
        .from('agency_verification_applications')
        .select('id')
        .eq('agency_id', data.agencyId)
        .eq('is_current', true)
        .is('deleted_at', null)
        .maybeSingle();
      agencyAppId = agApp?.id ? String(agApp.id) : null;
    }

    const { data: insertedDoc, error: docErr } = await serviceClient
      .from('verification_documents')
      .insert({
        owner_user_id: req.authUserId,
        target_type: data.targetType,
        identity_application_id: identityAppId,
        agency_application_id: agencyAppId,
        property_verification_request_id: propertyReqId,
        property_id: data.propertyId ?? null,
        agency_id: data.agencyId ?? null,
        document_type: data.documentType,
        document_label: data.documentLabel,
        storage_bucket: bucket,
        storage_path: storagePath,
        mime_type: data.mimeType,
        file_size_bytes: data.fileSizeBytes,
        review_status: 'pending',
      })
      .select('*')
      .single();

    if (docErr) {
      if (isMissingSchemaTableError(docErr)) {
        res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(400).json({ error: docErr.message });
      return;
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'trust.document_uploaded',
      resource_type: 'verification_documents',
      resource_id: String(insertedDoc.id),
      severity: 'info',
      metadata: { targetType: data.targetType, documentType: data.documentType, bucket },
    });

    res.status(201).json({
      document: mapDocRow(insertedDoc as Record<string, unknown>),
      signedUploadUrl,
    });
  });

  // ============================================================================
  // 4. AGENCY VERIFICATION (INDEPENDENT FROM INDIVIDUAL IDENTITY VERIFICATION)
  // ============================================================================

  router.get('/trust/agency/:agencyId', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const agencyId = req.params.agencyId;
    if (!UUID_RE.test(agencyId)) {
      res.status(400).json({ error: 'Invalid agency UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const allowed = await isAgencyAdminOrOwner(serviceClient, agencyId, req.authUserId);
    if (!allowed) {
      res.status(403).json({ error: 'Only agency owners or managers can manage agency verification.' });
      return;
    }

    const [{ data: agency }, { data: appRow, error: appErr }] = await Promise.all([
      serviceClient
        .from('agencies')
        .select('id, name, display_name, registration_number, tax_identifier, country_code, email, phone_number, address_line, verification_status, verification_workflow_status, verification_feedback, verified_at')
        .eq('id', agencyId)
        .maybeSingle(),
      serviceClient
        .from('agency_verification_applications')
        .select('*')
        .eq('agency_id', agencyId)
        .eq('is_current', true)
        .is('deleted_at', null)
        .maybeSingle(),
    ]);

    if (appErr && isMissingSchemaTableError(appErr)) {
      res.json({ agency, application: null, schemaPending: true });
      return;
    }

    let docs: VerificationDocumentRecord[] = [];
    if (appRow) {
      const { data: docRows } = await serviceClient
        .from('verification_documents')
        .select('*')
        .eq('agency_application_id', appRow.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });
      docs = (docRows ?? []).map((d) => mapDocRow(d as Record<string, unknown>));
    }

    res.json({
      agency,
      application: appRow ? mapAgencyApp(appRow as Record<string, unknown>, docs) : null,
    });
  });

  router.post('/trust/agency/:agencyId/submit', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const agencyId = req.params.agencyId;
    if (!UUID_RE.test(agencyId)) {
      res.status(400).json({ error: 'Invalid agency UUID.' });
      return;
    }

    const parsed = agencyVerificationSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid agency verification payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const allowed = await isAgencyAdminOrOwner(serviceClient, agencyId, req.authUserId);
    if (!allowed) {
      res.status(403).json({ error: 'Only agency owners or managers can submit agency verification.' });
      return;
    }

    const p = parsed.data;
    const { data: existing } = await serviceClient
      .from('agency_verification_applications')
      .select('id, workflow_status')
      .eq('agency_id', agencyId)
      .eq('is_current', true)
      .is('deleted_at', null)
      .maybeSingle();

    if (existing?.workflow_status === 'VERIFIED') {
      res.status(409).json({ error: 'Agency is already verified.' });
      return;
    }

    let applicationId: string;
    const fields = {
      agency_id: agencyId,
      submitted_by_user_id: req.authUserId,
      registered_business_name: p.registeredBusinessName,
      display_name: p.displayName,
      registration_number: p.registrationNumber,
      tax_identifier: p.taxIdentifier || null,
      country_code: p.countryCode.toUpperCase(),
      business_address: p.businessAddress,
      official_email: p.officialEmail,
      official_phone: p.officialPhone,
      authorized_representative_name: p.authorizedRepresentativeName,
      authorized_representative_role: p.authorizedRepresentativeRole,
      applicant_notes: p.applicantNotes || null,
      workflow_status: 'PENDING',
      admin_feedback: null,
    };

    if (existing) {
      const { data: upd, error: updErr } = await serviceClient
        .from('agency_verification_applications')
        .update(fields)
        .eq('id', existing.id)
        .select('id')
        .single();
      if (updErr || !upd) {
        res.status(400).json({ error: updErr?.message ?? 'Unable to update agency verification.' });
        return;
      }
      applicationId = String(upd.id);
    } else {
      const { data: ins, error: insErr } = await serviceClient
        .from('agency_verification_applications')
        .insert(fields)
        .select('id')
        .single();
      if (insErr || !ins) {
        res.status(400).json({ error: insErr?.message ?? 'Unable to submit agency verification.' });
        return;
      }
      applicationId = String(ins.id);
    }

    await Promise.all([
      serviceClient
        .from('agencies')
        .update({
          display_name: p.displayName,
          registration_number: p.registrationNumber,
          tax_identifier: p.taxIdentifier || null,
          country_code: p.countryCode.toUpperCase(),
          authorized_representative_name: p.authorizedRepresentativeName,
          verification_status: 'pending',
          verification_workflow_status: 'PENDING',
          verification_feedback: null,
        })
        .eq('id', agencyId),
      dispatchPlatformNotification(serviceClient, {
        userId: req.authUserId,
        type: 'agency_verification_submitted',
        titleEn: 'Agency verification submitted',
        titleFr: 'Verification d’agence soumise',
        bodyEn: `Verification request for "${p.displayName}" is queued for administrator review.`,
        bodyFr: `La demande de verification de "${p.displayName}" est en attente d’examen.`,
      }),
      serviceClient.from('audit_logs').insert({
        actor_user_id: req.authUserId,
        action: 'trust.agency_submitted',
        resource_type: 'agency_verification_applications',
        resource_id: applicationId,
        severity: 'info',
        metadata: { agencyId, countryCode: p.countryCode.toUpperCase() },
      }),
    ]);

    res.status(201).json({ ok: true, applicationId, workflowStatus: 'PENDING' });
  });

  // ============================================================================
  // 5. PROPERTY DOCUMENT VERIFICATION (SEPARATE FROM PUBLICATION MODERATION)
  // ============================================================================

  router.post(
    '/trust/property/:propertyId/verification-request',
    requireAuthenticatedUser,
    async (req: TrustAuthRequest, res) => {
      const propertyId = req.params.propertyId;
      if (!UUID_RE.test(propertyId)) {
        res.status(400).json({ error: 'Invalid property UUID.' });
        return;
      }

      const parsed = propertyVerificationRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid property verification payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: prop } = await serviceClient
        .from('properties')
        .select('id, owner_user_id, agency_id, title, property_verification_status')
        .eq('id', propertyId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!prop) {
        res.status(404).json({ error: 'Property not found.' });
        return;
      }

      const canManage =
        prop.owner_user_id === req.authUserId ||
        (prop.agency_id && (await isAgencyAdminOrOwner(serviceClient, String(prop.agency_id), req.authUserId)));

      if (!canManage) {
        res.status(403).json({ error: 'Forbidden: only the listing owner or agency manager may request document verification.' });
        return;
      }

      const p = parsed.data;
      const scope =
        p.claimType === 'agency_mandate'
          ? 'agency_authorized'
          : p.claimType === 'land_title_review'
            ? 'ownership_evidenced'
            : 'documents_reviewed';

      const { data: existing } = await serviceClient
        .from('property_verification_requests')
        .select('id')
        .eq('property_id', propertyId)
        .eq('is_current', true)
        .is('deleted_at', null)
        .maybeSingle();

      const fields = {
        property_id: propertyId,
        requested_by_user_id: req.authUserId,
        agency_id: prop.agency_id,
        claim_type: p.claimType,
        verification_scope: scope,
        workflow_status: 'PENDING',
        supporting_document_ids: p.supportingDocumentIds,
        applicant_notes: p.applicantNotes || null,
        admin_feedback: null,
      };

      let reqId: string;
      if (existing) {
        const { data: upd, error: updErr } = await serviceClient
          .from('property_verification_requests')
          .update(fields)
          .eq('id', existing.id)
          .select('id')
          .single();
        if (updErr || !upd) {
          res.status(400).json({ error: updErr?.message ?? 'Unable to update property verification request.' });
          return;
        }
        reqId = String(upd.id);
      } else {
        const { data: ins, error: insErr } = await serviceClient
          .from('property_verification_requests')
          .insert(fields)
          .select('id')
          .single();
        if (insErr || !ins) {
          res.status(400).json({ error: insErr?.message ?? 'Unable to submit property verification request.' });
          return;
        }
        reqId = String(ins.id);
      }

      await Promise.all([
        serviceClient
          .from('properties')
          .update({
            property_verification_status: 'PENDING',
            property_verification_scope: 'none',
          })
          .eq('id', propertyId),
        dispatchPlatformNotification(serviceClient, {
          userId: req.authUserId,
          propertyId,
          type: 'property_verification_submitted',
          titleEn: 'Property document review requested',
          titleFr: 'Demande de verification documentaire envoyee',
          bodyEn: `Supporting documents for "${prop.title}" have been queued for Trust & Safety review.`,
          bodyFr: `Les justificatifs pour "${prop.title}" ont ete transmis pour verification.`,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.property_verification_submitted',
          resource_type: 'property_verification_requests',
          resource_id: reqId,
          severity: 'info',
          metadata: { propertyId, claimType: p.claimType },
        }),
      ]);

      res.status(201).json({ ok: true, requestId: reqId, workflowStatus: 'PENDING' });
    },
  );

  // ============================================================================
  // 6. GENUINE EXPERIENCE-GATED REVIEWS, SUB-RATINGS, EDITS & RESPONSES
  // ============================================================================

  router.get('/trust/reviews', async (req, res) => {
    const propertyId = typeof req.query.propertyId === 'string' ? req.query.propertyId : undefined;
    const guesthouseId = typeof req.query.guesthouseId === 'string' ? req.query.guesthouseId : undefined;
    const ownerUserId = typeof req.query.ownerUserId === 'string' ? req.query.ownerUserId : undefined;
    const agencyId = typeof req.query.agencyId === 'string' ? req.query.agencyId : undefined;

    if (!propertyId && !guesthouseId && !ownerUserId && !agencyId) {
      res.status(400).json({ error: 'Provide propertyId, guesthouseId, ownerUserId, or agencyId.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.json({
        reviews: [],
        averageRating: null,
        reviewsCount: 0,
        breakdown: { communication: null, accuracy: null, professionalism: null, responsiveness: null },
      });
      return;
    }

    const viewer = await resolveOptionalAuthUser(req, serviceClient);

    let query = serviceClient
      .from('reviews')
      .select(
        `
        *,
        profiles!reviews_author_user_id_fkey(full_name),
        review_responses(*, profiles!review_responses_responder_user_id_fkey(full_name))
      `,
      )
      .is('deleted_at', null)
      .eq('moderation_status', 'published')
      .order('created_at', { ascending: false })
      .limit(50);

    if (propertyId) query = query.eq('property_id', propertyId);
    if (guesthouseId) query = query.eq('guesthouse_id', guesthouseId);
    if (ownerUserId) query = query.eq('target_user_id', ownerUserId);
    if (agencyId) query = query.eq('agency_id', agencyId);

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({
          reviews: [],
          averageRating: null,
          reviewsCount: 0,
          breakdown: { communication: null, accuracy: null, professionalism: null, responsiveness: null },
          schemaPending: true,
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const reviews = (data ?? []).map((r) =>
      mapReviewRow(r as Record<string, unknown>, viewer.userId ?? undefined, viewer.adminAgencyIds),
    );
    const reviewsCount = reviews.length;
    const avg = (vals: number[]) =>
      vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;

    res.json({
      reviews,
      averageRating: avg(reviews.map((r) => r.rating)),
      reviewsCount,
      breakdown: {
        communication: avg(reviews.map((r) => r.communicationRating).filter((x): x is number => x !== null)),
        accuracy: avg(reviews.map((r) => r.accuracyRating).filter((x): x is number => x !== null)),
        professionalism: avg(reviews.map((r) => r.professionalismRating).filter((x): x is number => x !== null)),
        responsiveness: avg(reviews.map((r) => r.responsivenessRating).filter((x): x is number => x !== null)),
      },
    });
  });

  router.get('/trust/reviews/eligibility', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    if (req.schemaPending) {
      res.json({ options: [], schemaPending: true });
      return;
    }

    const propertyId = typeof req.query.propertyId === 'string' ? req.query.propertyId : undefined;
    const targetUserId = typeof req.query.targetUserId === 'string' ? req.query.targetUserId : undefined;

    const [{ data: completedRes }, { data: verifiedElig }, { data: existingReviews }] = await Promise.all([
      serviceClient
        .from('reservations')
        .select('id, guesthouse_id, check_in_date, check_out_date, updated_at, guesthouses(id, name, property_id, operator_user_id, agency_id)')
        .eq('guest_user_id', req.authUserId)
        .eq('status', 'completed')
        .is('deleted_at', null),
      serviceClient
        .from('verified_review_eligibilities')
        .select('*')
        .eq('reviewer_user_id', req.authUserId),
      serviceClient
        .from('reviews')
        .select('reservation_id, eligibility_reference_id')
        .eq('author_user_id', req.authUserId)
        .is('deleted_at', null),
    ]);

    const reviewedResIds = new Set(
      (existingReviews ?? []).map((r) => r.reservation_id).filter((x): x is string => Boolean(x)),
    );
    const reviewedRefIds = new Set(
      (existingReviews ?? []).map((r) => r.eligibility_reference_id).filter((x): x is string => Boolean(x)),
    );

    const options: ReviewEligibilityOption[] = [];

    for (const r of completedRes ?? []) {
      const gh = r.guesthouses as unknown as {
        id?: string;
        name?: string;
        property_id?: string | null;
        operator_user_id?: string | null;
        agency_id?: string | null;
      } | null;

      if (propertyId && gh?.property_id !== propertyId) continue;
      if (targetUserId && gh?.operator_user_id !== targetUserId) continue;
      if (gh?.operator_user_id === req.authUserId) continue;

      const resId = String(r.id);
      options.push({
        eligibilityType: 'completed_stay',
        eligibilityReferenceId: `reservation:${resId}`,
        targetType: gh?.property_id ? 'property' : 'guesthouse',
        propertyId: gh?.property_id ?? null,
        guesthouseId: r.guesthouse_id ? String(r.guesthouse_id) : null,
        targetUserId: gh?.operator_user_id ?? null,
        agencyId: gh?.agency_id ?? null,
        reservationId: resId,
        label: `Completed stay at ${gh?.name ?? 'Guesthouse'} (${r.check_in_date ?? ''} → ${r.check_out_date ?? ''})`,
        completedAt: String(r.updated_at),
        alreadyReviewed: reviewedResIds.has(resId) || reviewedRefIds.has(`reservation:${resId}`),
      });
    }

    for (const el of verifiedElig ?? []) {
      if (el.expires_at && Date.parse(String(el.expires_at)) < Date.now()) continue;
      if (propertyId && el.property_id !== propertyId) continue;
      if (targetUserId && el.target_user_id !== targetUserId) continue;
      const refId = `elig:${el.id}`;
      options.push({
        eligibilityType: el.eligibility_type as ReviewEligibilityOption['eligibilityType'],
        eligibilityReferenceId: refId,
        targetType: el.target_type as ReviewEligibilityOption['targetType'],
        propertyId: el.property_id ? String(el.property_id) : null,
        guesthouseId: el.guesthouse_id ? String(el.guesthouse_id) : null,
        targetUserId: el.target_user_id ? String(el.target_user_id) : null,
        agencyId: el.agency_id ? String(el.agency_id) : null,
        reservationId: null,
        label: el.notes ? String(el.notes) : `Verified ${String(el.eligibility_type).replace(/_/g, ' ')}`,
        completedAt: String(el.created_at),
        alreadyReviewed: reviewedRefIds.has(refId),
      });
    }

    res.json({ options });
  });

  router.post('/trust/reviews', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const parsed = createReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid review payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const p = parsed.data;
    if (p.targetUserId && p.targetUserId === req.authUserId) {
      res.status(403).json({ error: 'Self-reviews are not permitted.' });
      return;
    }

    // Verify genuine completed interaction server-side
    let resolvedTargetUserId = p.targetUserId ?? null;
    let resolvedAgencyId = p.agencyId ?? null;
    let resolvedPropertyId = p.propertyId ?? null;
    let resolvedGuesthouseId = p.guesthouseId ?? null;

    if (p.eligibilityType === 'completed_stay') {
      if (!p.reservationId) {
        res.status(403).json({ error: 'A completed reservation is required to submit a stay review.' });
        return;
      }
      const { data: resRow } = await serviceClient
        .from('reservations')
        .select('id, guest_user_id, guesthouse_id, status, guesthouses(property_id, operator_user_id, agency_id)')
        .eq('id', p.reservationId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!resRow || resRow.guest_user_id !== req.authUserId || resRow.status !== 'completed') {
        res.status(403).json({
          error: 'Only guests with a completed stay reservation can publish a stay review.',
        });
        return;
      }

      const gh = resRow.guesthouses as unknown as {
        property_id?: string | null;
        operator_user_id?: string | null;
        agency_id?: string | null;
      } | null;

      if (gh?.operator_user_id === req.authUserId) {
        res.status(403).json({ error: 'Operators cannot review their own property.' });
        return;
      }
      resolvedGuesthouseId = resolvedGuesthouseId ?? String(resRow.guesthouse_id);
      resolvedPropertyId = resolvedPropertyId ?? (gh?.property_id ?? null);
      resolvedTargetUserId = resolvedTargetUserId ?? (gh?.operator_user_id ?? null);
      resolvedAgencyId = resolvedAgencyId ?? (gh?.agency_id ?? null);
    } else {
      const eligUuid = p.eligibilityReferenceId.replace(/^elig:/, '');
      if (!UUID_RE.test(eligUuid)) {
        res.status(403).json({
          error: 'Verified interaction eligibility record is required before reviewing.',
        });
        return;
      }
      const { data: eligRow } = await serviceClient
        .from('verified_review_eligibilities')
        .select('*')
        .eq('id', eligUuid)
        .eq('reviewer_user_id', req.authUserId)
        .maybeSingle();

      if (!eligRow || (eligRow.expires_at && Date.parse(String(eligRow.expires_at)) < Date.now())) {
        res.status(403).json({
          error: 'You do not have an active verified transaction or rental eligibility for this review.',
        });
        return;
      }
      resolvedPropertyId = resolvedPropertyId ?? (eligRow.property_id ? String(eligRow.property_id) : null);
      resolvedGuesthouseId = resolvedGuesthouseId ?? (eligRow.guesthouse_id ? String(eligRow.guesthouse_id) : null);
      resolvedTargetUserId = resolvedTargetUserId ?? (eligRow.target_user_id ? String(eligRow.target_user_id) : null);
      resolvedAgencyId = resolvedAgencyId ?? (eligRow.agency_id ? String(eligRow.agency_id) : null);
    }

    const spam = inspectReviewSpamSignals(`${p.title ?? ''} ${p.comment}`);
    if (spam.blocked) {
      res.status(400).json({
        error: 'Review blocked by Trust & Safety policy: abusive, coercive, or suspicious spam content detected.',
      });
      return;
    }

    const editDeadlineAt = new Date(Date.now() + REVIEW_EDIT_WINDOW_HOURS * 3600 * 1000).toISOString();
    const moderationStatus = spam.flags.length > 0 ? 'flagged' : 'published';

    const { data: inserted, error: insErr } = await serviceClient
      .from('reviews')
      .insert({
        author_user_id: req.authUserId,
        target_type: p.targetType,
        property_id: resolvedPropertyId,
        guesthouse_id: resolvedGuesthouseId,
        target_user_id: resolvedTargetUserId,
        agency_id: resolvedAgencyId,
        reservation_id: p.reservationId ?? null,
        eligibility_type: p.eligibilityType,
        eligibility_reference_id: p.eligibilityReferenceId,
        rating: p.rating,
        communication_rating: p.communicationRating ?? null,
        accuracy_rating: p.accuracyRating ?? null,
        professionalism_rating: p.professionalismRating ?? null,
        responsiveness_rating: p.responsivenessRating ?? null,
        title: p.title ?? null,
        comment: p.comment,
        moderation_status: moderationStatus,
        spam_flags: spam.flags,
        spam_score: spam.score,
        edit_deadline_at: editDeadlineAt,
      })
      .select('*, profiles!reviews_author_user_id_fkey(full_name)')
      .single();

    if (insErr) {
      if (/duplicate|unique/i.test(insErr.message)) {
        res.status(409).json({ error: 'You have already submitted a review for this completed experience.' });
        return;
      }
      res.status(400).json({ error: insErr.message });
      return;
    }

    if (resolvedTargetUserId) {
      await dispatchPlatformNotification(serviceClient, {
        userId: resolvedTargetUserId,
        propertyId: resolvedPropertyId,
        type: 'review_received',
        titleEn: 'New verified review received',
        titleFr: 'Nouvel avis verifie recu',
        bodyEn: `A verified ${p.rating}/5 review was posted on your profile/listing.`,
        bodyFr: `Un avis verifie (${p.rating}/5) a ete publie sur votre profil/annonce.`,
        sendEmail: true,
        sendPush: true,
      });
    }

    res.status(201).json({
      review: mapReviewRow(inserted as Record<string, unknown>, req.authUserId),
      moderationStatus,
    });
  });

  router.patch('/trust/reviews/:reviewId', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const reviewId = req.params.reviewId;
    if (!UUID_RE.test(reviewId)) {
      res.status(400).json({ error: 'Invalid review UUID.' });
      return;
    }

    const parsed = editReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid review update payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('reviews')
      .select('*')
      .eq('id', reviewId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }

    if (existing.author_user_id !== req.authUserId) {
      res.status(403).json({ error: 'You may only edit your own reviews.' });
      return;
    }

    if (!isWithinReviewEditWindow(String(existing.created_at), existing.edit_deadline_at ? String(existing.edit_deadline_at) : null)) {
      res.status(403).json({ error: `Reviews can only be edited within ${REVIEW_EDIT_WINDOW_HOURS} hours of posting.` });
      return;
    }

    const spam = inspectReviewSpamSignals(`${parsed.data.title ?? ''} ${parsed.data.comment}`);
    if (spam.blocked) {
      res.status(400).json({ error: 'Updated review blocked due to abusive or spam language.' });
      return;
    }

    await serviceClient.from('review_edit_history').insert({
      review_id: reviewId,
      editor_user_id: req.authUserId,
      previous_rating: existing.rating,
      new_rating: parsed.data.rating,
      previous_comment: existing.comment,
      new_comment: parsed.data.comment,
      edit_reason: parsed.data.editReason ?? null,
    });

    const { data: updated, error: updErr } = await serviceClient
      .from('reviews')
      .update({
        rating: parsed.data.rating,
        communication_rating: parsed.data.communicationRating ?? existing.communication_rating,
        accuracy_rating: parsed.data.accuracyRating ?? existing.accuracy_rating,
        professionalism_rating: parsed.data.professionalismRating ?? existing.professionalism_rating,
        responsiveness_rating: parsed.data.responsivenessRating ?? existing.responsiveness_rating,
        title: parsed.data.title ?? existing.title,
        comment: parsed.data.comment,
        spam_flags: spam.flags,
        spam_score: spam.score,
        moderation_status: spam.flags.length > 0 ? 'flagged' : 'published',
        edited_at: new Date().toISOString(),
        edit_count: Number(existing.edit_count ?? 0) + 1,
      })
      .eq('id', reviewId)
      .select('*, profiles!reviews_author_user_id_fkey(full_name)')
      .single();

    if (updErr) {
      res.status(400).json({ error: updErr.message });
      return;
    }

    res.json({ review: mapReviewRow(updated as Record<string, unknown>, req.authUserId) });
  });

  router.post('/trust/reviews/:reviewId/response', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const reviewId = req.params.reviewId;
    if (!UUID_RE.test(reviewId)) {
      res.status(400).json({ error: 'Invalid review UUID.' });
      return;
    }

    const parsed = reviewResponseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid response payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data: rev } = await serviceClient
      .from('reviews')
      .select('id, author_user_id, property_id, target_user_id, agency_id')
      .eq('id', reviewId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!rev) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }

    let authorized = rev.target_user_id === req.authUserId;
    if (!authorized && rev.agency_id) {
      authorized = await isAgencyAdminOrOwner(serviceClient, String(rev.agency_id), req.authUserId);
    }
    if (!authorized && rev.property_id) {
      const { data: prop } = await serviceClient
        .from('properties')
        .select('owner_user_id, agency_id')
        .eq('id', rev.property_id)
        .maybeSingle();
      if (prop?.owner_user_id === req.authUserId) authorized = true;
      else if (prop?.agency_id) {
        authorized = await isAgencyAdminOrOwner(serviceClient, String(prop.agency_id), req.authUserId);
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'Only the reviewed owner or authorized agency representative may reply.' });
      return;
    }

    const { data: existingResp } = await serviceClient
      .from('review_responses')
      .select('id')
      .eq('review_id', reviewId)
      .maybeSingle();

    if (existingResp) {
      res.status(409).json({ error: 'Only one public response is permitted per review.' });
      return;
    }

    const { data: inserted, error: insErr } = await serviceClient
      .from('review_responses')
      .insert({
        review_id: reviewId,
        responder_user_id: req.authUserId,
        agency_id: rev.agency_id ?? null,
        body: parsed.data.body,
        moderation_status: 'published',
      })
      .select('*, profiles!review_responses_responder_user_id_fkey(full_name)')
      .single();

    if (insErr) {
      res.status(400).json({ error: insErr.message });
      return;
    }

    await dispatchPlatformNotification(serviceClient, {
      userId: rev.author_user_id,
      propertyId: rev.property_id,
      type: 'review_response_received',
      titleEn: 'Response to your review',
      titleFr: 'Reponse a votre avis',
      bodyEn: 'The property owner or agency posted a public response to your review.',
      bodyFr: 'Le proprietaire ou l’agence a repondu publiquement a votre avis.',
      sendEmail: true,
      sendPush: true,
    });

    res.status(201).json({ response: inserted });
  });

  // ============================================================================
  // 7. SAFE PUBLIC REPUTATION PROFILES (ZERO PII, ZERO DOC NUMBERS)
  // ============================================================================

  router.get('/trust/reputation/:targetType/:targetId', async (req, res) => {
    const targetType = req.params.targetType;
    const targetId = req.params.targetId;
    if ((targetType !== 'owner' && targetType !== 'agency') || !UUID_RE.test(targetId)) {
      res.status(400).json({ error: 'Invalid reputation target type or UUID.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const viewer = await resolveOptionalAuthUser(req, serviceClient);
    const nowIso = new Date().toISOString();

    if (targetType === 'owner') {
      const { data: prof, error: profErr } = await serviceClient
        .from('profiles')
        .select('id, full_name, avatar_url, created_at, primary_account_category, verification_status')
        .eq('id', targetId)
        .is('deleted_at', null)
        .maybeSingle();

      if (profErr) {
        if (isMissingSchemaTableError(profErr)) {
          res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE });
          return;
        }
        res.status(500).json({ error: profErr.message });
        return;
      }

      if (!prof) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const [{ data: propsRows }, { data: revRows }] = await Promise.all([
        serviceClient
          .from('properties')
          .select(PROPERTY_SELECT_QUERY)
          .eq('owner_user_id', targetId)
          .is('deleted_at', null)
          .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
          .eq('availability_status', 'available')
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .order('published_at', { ascending: false })
          .limit(12),
        serviceClient
          .from('reviews')
          .select(
            '*, profiles!reviews_author_user_id_fkey(full_name), review_responses(*, profiles!review_responses_responder_user_id_fkey(full_name))',
          )
          .is('deleted_at', null)
          .eq('moderation_status', 'published')
          .eq('target_user_id', targetId)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      const listings = await Promise.all(
        (propsRows ?? []).map(async (r) => {
          const mapped = sanitizePublicPropertyLocation(mapSupabasePropertyRow(r as Record<string, unknown>));
          return resolvePropertySignedMedia(serviceClient, mapped);
        }),
      );

      const reviews = (revRows ?? []).map((r) =>
        mapReviewRow(r as Record<string, unknown>, viewer.userId ?? undefined, viewer.adminAgencyIds),
      );
      const averageRating =
        reviews.length > 0
          ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 100) / 100
          : null;

      const identityVerified = prof.verification_status === 'verified';
      const payload: PublicReputationProfile = {
        targetType: 'owner',
        targetId: String(prof.id),
        displayName: sanitizePublicTrustText(String(prof.full_name || 'RENTCAM Member')),
        avatarUrl: prof.avatar_url ? String(prof.avatar_url) : null,
        memberSince: String(prof.created_at),
        accountCategory: String(prof.primary_account_category ?? 'property_owner'),
        identityVerified,
        agencyVerified: false,
        activeListingsCount: listings.length,
        averageRating,
        reviewsCount: reviews.length,
        trustBadges: derivePublicTrustBadges({
          identityVerified,
          ownerCreatedAt: String(prof.created_at),
        }),
        reviews,
        activeListings: listings.map((l) => ({
          id: l.id,
          title: l.title,
          cityName: l.cityName,
          priceMinorUnits: l.priceMinorUnits,
          currency: l.currency,
          categorySlug: l.categorySlug,
          coverUrl: l.images.find((img) => img.isCover)?.publicUrl ?? l.images[0]?.publicUrl ?? null,
        })),
      };

      res.json({ reputation: payload });
      return;
    }

    // Agency reputation profile
    const { data: ag, error: agErr } = await serviceClient
      .from('agencies')
      .select('id, name, display_name, logo_url, country_code, verification_status, verified_at, created_at')
      .eq('id', targetId)
      .is('deleted_at', null)
      .maybeSingle();

    if (agErr) {
      res.status(500).json({ error: agErr.message });
      return;
    }
    if (!ag) {
      res.status(404).json({ error: 'Agency not found.' });
      return;
    }

    const [{ data: propsRows }, { data: revRows }] = await Promise.all([
      serviceClient
        .from('properties')
        .select(PROPERTY_SELECT_QUERY)
        .eq('agency_id', targetId)
        .is('deleted_at', null)
        .in('moderation_status', ['approved', 'published', 'active', 'under_offer'])
        .eq('availability_status', 'available')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('published_at', { ascending: false })
        .limit(12),
      serviceClient
        .from('reviews')
        .select(
          '*, profiles!reviews_author_user_id_fkey(full_name), review_responses(*, profiles!review_responses_responder_user_id_fkey(full_name))',
        )
        .is('deleted_at', null)
        .eq('moderation_status', 'published')
        .eq('agency_id', targetId)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    const listings = await Promise.all(
      (propsRows ?? []).map(async (r) => {
        const mapped = sanitizePublicPropertyLocation(mapSupabasePropertyRow(r as Record<string, unknown>));
        return resolvePropertySignedMedia(serviceClient, mapped);
      }),
    );

    const reviews = (revRows ?? []).map((r) =>
      mapReviewRow(r as Record<string, unknown>, viewer.userId ?? undefined, viewer.adminAgencyIds),
    );
    const averageRating =
      reviews.length > 0
        ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 100) / 100
        : null;

    const agencyVerified = ag.verification_status === 'verified';
    const payload: PublicReputationProfile = {
      targetType: 'agency',
      targetId: String(ag.id),
      displayName: sanitizePublicTrustText(String(ag.display_name || ag.name || 'Real Estate Agency')),
      avatarUrl: ag.logo_url ? String(ag.logo_url) : null,
      memberSince: String(ag.created_at),
      countryCode: String(ag.country_code ?? 'CM'),
      identityVerified: false,
      agencyVerified,
      verifiedAt: ag.verified_at ? String(ag.verified_at) : null,
      activeListingsCount: listings.length,
      averageRating,
      reviewsCount: reviews.length,
      trustBadges: derivePublicTrustBadges({
        agencyVerified,
        ownerCreatedAt: String(ag.created_at),
      }),
      reviews,
      activeListings: listings.map((l) => ({
        id: l.id,
        title: l.title,
        cityName: l.cityName,
        priceMinorUnits: l.priceMinorUnits,
        currency: l.currency,
        categorySlug: l.categorySlug,
        coverUrl: l.images.find((img) => img.isCover)?.publicUrl ?? l.images[0]?.publicUrl ?? null,
      })),
    };

    res.json({ reputation: payload });
  });

  // ============================================================================
  // 8. MULTI-ENTITY FRAUD & TRUST REPORTING (WITH RATE LIMITING & PRIVACY)
  // ============================================================================

  router.post('/trust/reports', requireAuthenticatedUser, async (req: TrustAuthRequest, res) => {
    const parsed = submitTrustReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid report payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (!checkReportRateLimit(req.authUserId)) {
      res.status(429).json({
        error: 'Report submission limit reached. Please allow up to an hour before submitting more reports.',
      });
      return;
    }

    const p = parsed.data;
    if (p.entityType === 'profile' && p.entityId === req.authUserId) {
      res.status(400).json({ error: 'You cannot report your own profile.' });
      return;
    }

    // Prevent duplicate unresolved report by same user for same entity
    const { data: dupCheck, error: dupErr } = await serviceClient
      .from('trust_reports')
      .select('id')
      .eq('reporter_user_id', req.authUserId)
      .eq('entity_type', p.entityType)
      .eq('entity_id', p.entityId)
      .in('status', ['open', 'under_review'])
      .maybeSingle();

    if (dupErr && isMissingSchemaTableError(dupErr)) {
      res.status(503).json({ error: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    if (dupCheck) {
      res.status(409).json({ error: 'You already have an active moderation report for this item.' });
      return;
    }

    const { data: inserted, error: insErr } = await serviceClient
      .from('trust_reports')
      .insert({
        entity_type: p.entityType,
        entity_id: p.entityId,
        property_id: p.entityType === 'property' ? p.entityId : null,
        target_user_id: p.entityType === 'profile' ? p.entityId : null,
        target_agency_id: p.entityType === 'agency' ? p.entityId : null,
        target_message_id: p.entityType === 'message' ? p.entityId : null,
        target_review_id: p.entityType === 'review' ? p.entityId : null,
        reporter_user_id: req.authUserId,
        reason: p.reason,
        details: p.details ?? null,
        status: 'open',
      })
      .select('id, status, created_at')
      .single();

    if (insErr) {
      res.status(400).json({ error: insErr.message });
      return;
    }

    if (p.entityType === 'property') {
      await serviceClient.from('property_reports').insert({
        property_id: p.entityId,
        reporter_user_id: req.authUserId,
        reason: p.reason,
        details: p.details ?? null,
        status: 'open',
      });
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      action: 'trust.report_submitted',
      resource_type: 'trust_reports',
      resource_id: String(inserted.id),
      severity: 'warning',
      metadata: { entityType: p.entityType, reason: p.reason },
    });

    res.status(201).json({
      ok: true,
      reportId: inserted.id,
      status: inserted.status,
      confidentialReporterNotice: 'Your identity as reporter is strictly confidential and never shared with the reported party.',
    });
  });

  // ============================================================================
  // 9. ADMIN TRUST & SAFETY CENTRE (PROTECTED BY requireAdmin)
  // ============================================================================

  router.get('/admin/trust/overview', requireAuthenticatedUser, requireAdmin, async (req: TrustAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }
    if (req.schemaPending) {
      res.json({
        identityApplications: [],
        agencyApplications: [],
        propertyVerifications: [],
        trustReports: [],
        flaggedReviews: [],
        retentionPolicies: [],
        accessLogs: [],
        schemaPending: true,
      });
      return;
    }

    const [
      { data: idApps, error: idErr },
      { data: agApps },
      { data: propReqs },
      { data: reports },
      { data: flaggedRevs },
      { data: retPolicies },
      { data: accessLogs },
      { data: allDocs },
    ] = await Promise.all([
      serviceClient
        .from('identity_verification_applications')
        .select('*')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(100),
      serviceClient
        .from('agency_verification_applications')
        .select('*')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(100),
      serviceClient
        .from('property_verification_requests')
        .select('*, properties(title)')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(100),
      serviceClient
        .from('trust_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(120),
      serviceClient
        .from('reviews')
        .select('*, profiles!reviews_author_user_id_fkey(full_name)')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(100),
      serviceClient.from('data_retention_policies').select('*').order('policy_key', { ascending: true }),
      serviceClient
        .from('verification_document_access_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      serviceClient
        .from('verification_documents')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(400),
    ]);

    if (idErr && isMissingSchemaTableError(idErr)) {
      res.json({
        identityApplications: [],
        agencyApplications: [],
        propertyVerifications: [],
        trustReports: [],
        flaggedReviews: [],
        retentionPolicies: [],
        accessLogs: [],
        schemaPending: true,
      });
      return;
    }

    const docsByIdentityApp = new Map<string, VerificationDocumentRecord[]>();
    const docsByAgencyApp = new Map<string, VerificationDocumentRecord[]>();
    for (const raw of allDocs ?? []) {
      const mapped = mapDocRow(raw as Record<string, unknown>);
      if (raw.identity_application_id) {
        const k = String(raw.identity_application_id);
        docsByIdentityApp.set(k, [...(docsByIdentityApp.get(k) ?? []), mapped]);
      }
      if (raw.agency_application_id) {
        const k = String(raw.agency_application_id);
        docsByAgencyApp.set(k, [...(docsByAgencyApp.get(k) ?? []), mapped]);
      }
    }

    res.json({
      identityApplications: (idApps ?? []).map((r) =>
        mapIdentityApp(r as Record<string, unknown>, docsByIdentityApp.get(String(r.id)) ?? []),
      ),
      agencyApplications: (agApps ?? []).map((r) =>
        mapAgencyApp(r as Record<string, unknown>, docsByAgencyApp.get(String(r.id)) ?? []),
      ),
      propertyVerifications: (propReqs ?? []).map((r) => ({
        id: String(r.id),
        propertyId: String(r.property_id),
        propertyTitle: (r.properties as { title?: string } | null)?.title ?? 'Property Listing',
        requestedByUserId: String(r.requested_by_user_id),
        agencyId: r.agency_id ? String(r.agency_id) : null,
        claimType: r.claim_type,
        verificationScope: r.verification_scope,
        workflowStatus: r.workflow_status,
        supportingDocumentIds: Array.isArray(r.supporting_document_ids) ? r.supporting_document_ids : [],
        applicantNotes: r.applicant_notes,
        adminFeedback: r.admin_feedback,
        reviewedAt: r.reviewed_at,
        verifiedAt: r.verified_at,
        createdAt: r.created_at,
        documents: (allDocs ?? [])
          .filter((d) => String(d.property_id ?? '') === String(r.property_id) || d.target_type === 'property')
          .map((d) => mapDocRow(d as Record<string, unknown>)),
      })),
      trustReports: (reports ?? []).map(
        (r): TrustReportRecord => ({
          id: String(r.id),
          entityType: r.entity_type,
          entityId: String(r.entity_id),
          propertyId: r.property_id ? String(r.property_id) : null,
          targetUserId: r.target_user_id ? String(r.target_user_id) : null,
          targetAgencyId: r.target_agency_id ? String(r.target_agency_id) : null,
          targetMessageId: r.target_message_id ? String(r.target_message_id) : null,
          targetReviewId: r.target_review_id ? String(r.target_review_id) : null,
          reporterUserId: String(r.reporter_user_id),
          reason: r.reason,
          details: r.details ? String(r.details) : null,
          status: r.status,
          resolutionAction: r.resolution_action ?? null,
          resolutionNotes: r.resolution_notes ?? null,
          resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
          resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
          createdAt: String(r.created_at),
        }),
      ),
      flaggedReviews: (flaggedRevs ?? []).map((r) => mapReviewRow(r as Record<string, unknown>)),
      retentionPolicies: (retPolicies ?? []).map((p) => ({
        id: String(p.id),
        policyKey: String(p.policy_key),
        labelEn: String(p.label_en),
        labelFr: String(p.label_fr),
        retentionDays: Number(p.retention_days ?? 90),
        autoPurgeEnabled: Boolean(p.auto_purge_enabled),
        descriptionEn: String(p.description_en ?? ''),
        descriptionFr: String(p.description_fr ?? ''),
        lastPurgeRunAt: p.last_purge_run_at ? String(p.last_purge_run_at) : null,
      })),
      accessLogs: accessLogs ?? [],
    });
  });

  router.get(
    '/admin/trust/documents/:docId/signed-url',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const docId = req.params.docId;
      if (!UUID_RE.test(docId)) {
        res.status(400).json({ error: 'Invalid document UUID.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: doc } = await serviceClient
        .from('verification_documents')
        .select('*')
        .eq('id', docId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!doc || doc.purged_at) {
        res.status(404).json({ error: 'Verification document not found or already purged.' });
        return;
      }

      const expiresInSec = 300; // 5-minute short-lived URL
      const { data: signed, error: signErr } = await serviceClient.storage
        .from(String(doc.storage_bucket))
        .createSignedUrl(String(doc.storage_path), expiresInSec);

      if (signErr || !signed?.signedUrl) {
        res.status(400).json({ error: signErr?.message ?? 'Unable to sign private document URL.' });
        return;
      }

      const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
      await Promise.all([
        serviceClient.from('verification_document_access_logs').insert({
          document_id: docId,
          actor_user_id: req.authUserId,
          actor_role: req.authRoles?.join(',') ?? 'admin',
          access_reason: 'admin_trust_review',
          signed_url_expires_at: expiresAt,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.sensitive_document_accessed',
          resource_type: 'verification_documents',
          resource_id: docId,
          severity: 'warning',
          metadata: { targetType: doc.target_type, ownerUserId: doc.owner_user_id },
        }),
      ]);

      res.json({ signedUrl: signed.signedUrl, expiresAt });
    },
  );

  router.post(
    '/admin/trust/identity/:applicationId/decision',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const applicationId = req.params.applicationId;
      if (!UUID_RE.test(applicationId)) {
        res.status(400).json({ error: 'Invalid application UUID.' });
        return;
      }

      const parsed = adminVerificationDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid decision payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: app } = await serviceClient
        .from('identity_verification_applications')
        .select('id, user_id, workflow_status')
        .eq('id', applicationId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!app) {
        res.status(404).json({ error: 'Identity verification application not found.' });
        return;
      }

      const d = parsed.data;
      const nowIso = new Date().toISOString();
      const expiresAt = d.decision === 'VERIFIED' && d.expiresInDays
        ? new Date(Date.now() + d.expiresInDays * 86400000).toISOString()
        : null;
      const retentionDays = d.decision === 'VERIFIED' ? 90 : 30;
      const retentionExpiresAt = new Date(Date.now() + retentionDays * 86400000).toISOString();

      await serviceClient
        .from('identity_verification_applications')
        .update({
          workflow_status: d.decision,
          admin_feedback: d.feedback ?? null,
          reviewed_by: req.authUserId,
          reviewed_at: nowIso,
          verified_at: d.decision === 'VERIFIED' ? nowIso : null,
          expires_at: expiresAt,
          retention_expires_at: retentionExpiresAt,
        })
        .eq('id', applicationId);

      const profileStatus =
        d.decision === 'VERIFIED'
          ? 'verified'
          : d.decision === 'REJECTED'
            ? 'rejected'
            : d.decision === 'EXPIRED'
              ? 'unverified'
              : 'pending';

      const notifType =
        d.decision === 'VERIFIED'
          ? 'identity_verification_approved'
          : d.decision === 'REJECTED'
            ? 'identity_verification_rejected'
            : d.decision === 'MORE_INFORMATION_REQUIRED'
              ? 'identity_verification_more_info'
              : 'identity_verification_under_review';

      await Promise.all([
        serviceClient.from('profiles').update({ verification_status: profileStatus }).eq('id', app.user_id),
        serviceClient
          .from('verification_documents')
          .update({
            review_status: d.decision === 'VERIFIED' ? 'reviewed' : d.decision === 'REJECTED' ? 'rejected' : 'pending',
            retention_expires_at: retentionExpiresAt,
          })
          .eq('identity_application_id', applicationId),
        dispatchPlatformNotification(serviceClient, {
          userId: app.user_id,
          type: notifType,
          titleEn: `Identity verification: ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          titleFr: `Verification d’identite : ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          bodyEn:
            d.decision === 'VERIFIED'
              ? 'Your identity verification has been approved. An Identity Verified indicator is now active.'
              : d.feedback || 'Your identity verification status has been updated by Trust & Safety.',
          bodyFr:
            d.decision === 'VERIFIED'
              ? 'Votre identite est verifiee. Le badge Identite verifiee est maintenant actif.'
              : d.feedback || 'Le statut de votre verification d’identite a ete mis a jour.',
          sendEmail: true,
          sendPush: true,
        }),
        serviceClient.from('moderation_actions').insert({
          actor_user_id: req.authUserId,
          target_type: 'identity_verification',
          target_id: applicationId,
          action: `decision_${d.decision.toLowerCase()}`,
          notes: d.feedback ?? null,
          previous_state: String(app.workflow_status),
          new_state: d.decision,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.identity_decision',
          resource_type: 'identity_verification_applications',
          resource_id: applicationId,
          severity: 'info',
          metadata: { decision: d.decision, targetUserId: app.user_id },
        }),
      ]);

      res.json({ ok: true, applicationId, workflowStatus: d.decision, profileVerificationStatus: profileStatus });
    },
  );

  router.post(
    '/admin/trust/agencies/:applicationId/decision',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const applicationId = req.params.applicationId;
      if (!UUID_RE.test(applicationId)) {
        res.status(400).json({ error: 'Invalid agency application UUID.' });
        return;
      }

      const parsed = adminVerificationDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid decision payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: app } = await serviceClient
        .from('agency_verification_applications')
        .select('id, agency_id, submitted_by_user_id, display_name, workflow_status')
        .eq('id', applicationId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!app) {
        res.status(404).json({ error: 'Agency verification application not found.' });
        return;
      }

      const d = parsed.data;
      const nowIso = new Date().toISOString();
      const agencyStatus =
        d.decision === 'VERIFIED' ? 'verified' : d.decision === 'REJECTED' ? 'rejected' : 'pending';
      const notifType =
        d.decision === 'VERIFIED'
          ? 'agency_verification_approved'
          : d.decision === 'REJECTED'
            ? 'agency_verification_rejected'
            : 'agency_verification_more_info';

      await Promise.all([
        serviceClient
          .from('agency_verification_applications')
          .update({
            workflow_status: d.decision,
            admin_feedback: d.feedback ?? null,
            reviewed_by: req.authUserId,
            reviewed_at: nowIso,
            verified_at: d.decision === 'VERIFIED' ? nowIso : null,
          })
          .eq('id', applicationId),
        serviceClient
          .from('agencies')
          .update({
            verification_status: agencyStatus,
            verification_workflow_status: d.decision,
            verification_feedback: d.feedback ?? null,
            verified_at: d.decision === 'VERIFIED' ? nowIso : null,
            verified_by: d.decision === 'VERIFIED' ? req.authUserId : null,
          })
          .eq('id', app.agency_id),
        serviceClient
          .from('verification_documents')
          .update({
            review_status: d.decision === 'VERIFIED' ? 'reviewed' : d.decision === 'REJECTED' ? 'rejected' : 'pending',
          })
          .eq('agency_application_id', applicationId),
        dispatchPlatformNotification(serviceClient, {
          userId: app.submitted_by_user_id,
          type: notifType,
          titleEn: `Agency verification: ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          titleFr: `Verification d’agence : ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          bodyEn:
            d.decision === 'VERIFIED'
              ? `"${app.display_name}" is now marked as a Verified Agency on RENTCAM.`
              : d.feedback || `Agency verification update for "${app.display_name}".`,
          bodyFr:
            d.decision === 'VERIFIED'
              ? `"${app.display_name}" est desormais marquee comme Agence verifiee sur RENTCAM.`
              : d.feedback || `Mise a jour de verification pour "${app.display_name}".`,
          sendEmail: true,
          sendPush: true,
        }),
        serviceClient.from('moderation_actions').insert({
          actor_user_id: req.authUserId,
          target_type: 'agency_verification',
          target_id: applicationId,
          action: `decision_${d.decision.toLowerCase()}`,
          notes: d.feedback ?? null,
          previous_state: String(app.workflow_status),
          new_state: d.decision,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.agency_decision',
          resource_type: 'agencies',
          resource_id: String(app.agency_id),
          severity: 'info',
          metadata: { decision: d.decision, applicationId },
        }),
      ]);

      res.json({ ok: true, applicationId, workflowStatus: d.decision, agencyVerificationStatus: agencyStatus });
    },
  );

  router.post(
    '/admin/trust/properties/:requestId/decision',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const requestId = req.params.requestId;
      if (!UUID_RE.test(requestId)) {
        res.status(400).json({ error: 'Invalid property verification request UUID.' });
        return;
      }

      const parsed = adminVerificationDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid decision payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: vReq } = await serviceClient
        .from('property_verification_requests')
        .select('id, property_id, requested_by_user_id, verification_scope, workflow_status, properties(title)')
        .eq('id', requestId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!vReq) {
        res.status(404).json({ error: 'Property verification request not found.' });
        return;
      }

      const d = parsed.data;
      const nowIso = new Date().toISOString();
      const nextScope = d.decision === 'VERIFIED' ? d.verificationScope ?? vReq.verification_scope ?? 'documents_reviewed' : 'none';
      const propTitle = (vReq.properties as { title?: string } | null)?.title ?? 'Property Listing';
      const notifType =
        d.decision === 'VERIFIED'
          ? 'property_verification_approved'
          : d.decision === 'REJECTED'
            ? 'property_verification_rejected'
            : 'property_verification_more_info';

      await Promise.all([
        serviceClient
          .from('property_verification_requests')
          .update({
            workflow_status: d.decision,
            verification_scope: d.verificationScope ?? vReq.verification_scope,
            admin_feedback: d.feedback ?? null,
            reviewed_by: req.authUserId,
            reviewed_at: nowIso,
            verified_at: d.decision === 'VERIFIED' ? nowIso : null,
          })
          .eq('id', requestId),
        serviceClient
          .from('properties')
          .update({
            property_verification_status: d.decision,
            property_verification_scope: nextScope,
            property_verified_at: d.decision === 'VERIFIED' ? nowIso : null,
            property_verified_by: d.decision === 'VERIFIED' ? req.authUserId : null,
          })
          .eq('id', vReq.property_id),
        dispatchPlatformNotification(serviceClient, {
          userId: vReq.requested_by_user_id,
          propertyId: vReq.property_id,
          type: notifType,
          titleEn: `Property documents: ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          titleFr: `Documents du bien : ${d.decision.replace(/_/g, ' ').toLowerCase()}`,
          bodyEn:
            d.decision === 'VERIFIED'
              ? `Documents for "${propTitle}" were reviewed (${nextScope.replace(/_/g, ' ')}).`
              : d.feedback || `Document review update for "${propTitle}".`,
          bodyFr:
            d.decision === 'VERIFIED'
              ? `Les documents pour "${propTitle}" ont ete examines.`
              : d.feedback || `Mise a jour documentaire pour "${propTitle}".`,
          sendEmail: true,
          sendPush: true,
        }),
        serviceClient.from('moderation_actions').insert({
          actor_user_id: req.authUserId,
          target_type: 'property_verification',
          target_id: requestId,
          action: `decision_${d.decision.toLowerCase()}`,
          notes: d.feedback ?? null,
          previous_state: String(vReq.workflow_status),
          new_state: d.decision,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.property_verification_decision',
          resource_type: 'properties',
          resource_id: String(vReq.property_id),
          severity: 'info',
          metadata: { decision: d.decision, scope: nextScope },
        }),
      ]);

      res.json({ ok: true, requestId, workflowStatus: d.decision, verificationScope: nextScope });
    },
  );

  router.post(
    '/admin/trust/reports/:reportId/moderate',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const reportId = req.params.reportId;
      if (!UUID_RE.test(reportId)) {
        res.status(400).json({ error: 'Invalid report UUID.' });
        return;
      }

      const parsed = moderateTrustReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid moderation payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: report } = await serviceClient
        .from('trust_reports')
        .select('*')
        .eq('id', reportId)
        .maybeSingle();

      if (!report) {
        res.status(404).json({ error: 'Trust report not found.' });
        return;
      }

      const d = parsed.data;
      const nowIso = new Date().toISOString();

      if (d.resolutionAction === 'listing_suspended' && report.property_id) {
        await serviceClient
          .from('properties')
          .update({
            moderation_status: 'suspended',
            rejection_reason: d.resolutionNotes ?? 'Suspended after Trust & Safety report.',
          })
          .eq('id', report.property_id);
      } else if (d.resolutionAction === 'listing_corrections_requested' && report.property_id) {
        await serviceClient
          .from('properties')
          .update({
            moderation_status: 'needs_correction',
            moderation_notes: d.resolutionNotes ?? 'Corrections requested following report.',
          })
          .eq('id', report.property_id);
      } else if (d.resolutionAction === 'user_suspended' && report.target_user_id) {
        await serviceClient
          .from('profiles')
          .update({ is_suspended: true, verification_status: 'suspended' })
          .eq('id', report.target_user_id);
      } else if (d.resolutionAction === 'agency_suspended' && report.target_agency_id) {
        await serviceClient
          .from('agencies')
          .update({ verification_status: 'suspended', verification_workflow_status: 'REJECTED' })
          .eq('id', report.target_agency_id);
      } else if (
        (d.resolutionAction === 'review_hidden' || d.resolutionAction === 'review_removed') &&
        report.target_review_id
      ) {
        await serviceClient
          .from('reviews')
          .update({
            moderation_status: d.resolutionAction === 'review_removed' ? 'removed' : 'hidden',
            moderated_by: req.authUserId,
            moderated_at: nowIso,
            moderation_notes: d.resolutionNotes ?? null,
          })
          .eq('id', report.target_review_id);
      }

      await Promise.all([
        serviceClient
          .from('trust_reports')
          .update({
            status: d.status,
            resolution_action: d.resolutionAction,
            resolution_notes: d.resolutionNotes ?? null,
            resolved_by: req.authUserId,
            resolved_at: d.status === 'resolved' || d.status === 'dismissed' ? nowIso : null,
          })
          .eq('id', reportId),
        serviceClient.from('moderation_actions').insert({
          actor_user_id: req.authUserId,
          target_type: 'trust_report',
          target_id: reportId,
          action: d.resolutionAction,
          notes: d.resolutionNotes ?? null,
          previous_state: String(report.status),
          new_state: d.status,
        }),
        dispatchPlatformNotification(serviceClient, {
          userId: report.reporter_user_id,
          propertyId: report.property_id,
          type: 'trust_report_resolved',
          titleEn: 'Safety report status updated',
          titleFr: 'Suivi de votre signalement',
          bodyEn: `Your ${report.entity_type} report has been marked ${d.status.replace(/_/g, ' ')}. Thank you for keeping RENTCAM safe.`,
          bodyFr: `Votre signalement (${report.entity_type}) a ete marque ${d.status.replace(/_/g, ' ')}. Merci de contribuer a la securite de RENTCAM.`,
          sendEmail: true,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.report_moderated',
          resource_type: 'trust_reports',
          resource_id: reportId,
          severity: d.resolutionAction === 'dismissed' ? 'info' : 'warning',
          metadata: { status: d.status, resolutionAction: d.resolutionAction },
        }),
      ]);

      res.json({ ok: true, reportId, status: d.status, resolutionAction: d.resolutionAction });
    },
  );

  router.post(
    '/admin/trust/reviews/:reviewId/moderate',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const reviewId = req.params.reviewId;
      if (!UUID_RE.test(reviewId)) {
        res.status(400).json({ error: 'Invalid review UUID.' });
        return;
      }

      const parsed = moderateReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid review moderation payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { data: rev } = await serviceClient
        .from('reviews')
        .select('id, moderation_status')
        .eq('id', reviewId)
        .maybeSingle();

      if (!rev) {
        res.status(404).json({ error: 'Review not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      await Promise.all([
        serviceClient
          .from('reviews')
          .update({
            moderation_status: parsed.data.moderationStatus,
            moderation_notes: parsed.data.notes ?? null,
            moderated_by: req.authUserId,
            moderated_at: nowIso,
          })
          .eq('id', reviewId),
        serviceClient.from('moderation_actions').insert({
          actor_user_id: req.authUserId,
          target_type: 'review',
          target_id: reviewId,
          action: `review_${parsed.data.moderationStatus}`,
          notes: parsed.data.notes ?? null,
          previous_state: String(rev.moderation_status),
          new_state: parsed.data.moderationStatus,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.review_moderated',
          resource_type: 'reviews',
          resource_id: reviewId,
          severity: 'info',
          metadata: { moderationStatus: parsed.data.moderationStatus },
        }),
      ]);

      res.json({ ok: true, reviewId, moderationStatus: parsed.data.moderationStatus });
    },
  );

  router.patch(
    '/admin/trust/retention',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const parsed = updateRetentionPolicySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid retention payload.' });
        return;
      }

      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const { error } = await serviceClient
        .from('data_retention_policies')
        .update({
          retention_days: parsed.data.retentionDays,
          auto_purge_enabled: parsed.data.autoPurgeEnabled,
          updated_by: req.authUserId,
        })
        .eq('policy_key', parsed.data.policyKey);

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({ ok: true });
    },
  );

  router.post(
    '/admin/trust/retention/purge',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: TrustAuthRequest, res) => {
      const serviceClient = createServiceClient();
      if (!serviceClient || !req.authUserId) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const { data: expiredDocs, error } = await serviceClient
        .from('verification_documents')
        .select('id, storage_bucket, storage_path')
        .is('purged_at', null)
        .is('deleted_at', null)
        .lte('retention_expires_at', nowIso)
        .limit(100);

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      let purgedCount = 0;
      for (const d of expiredDocs ?? []) {
        await serviceClient.storage.from(String(d.storage_bucket)).remove([String(d.storage_path)]);
        await serviceClient
          .from('verification_documents')
          .update({ review_status: 'purged', purged_at: nowIso, purged_by: req.authUserId })
          .eq('id', d.id);
        purgedCount += 1;
      }

      await Promise.all([
        serviceClient.from('data_retention_policies').update({ last_purge_run_at: nowIso }).neq('policy_key', ''),
        serviceClient.from('audit_logs').insert({
          actor_user_id: req.authUserId,
          action: 'trust.retention_purge_executed',
          resource_type: 'verification_documents',
          severity: 'info',
          metadata: { purgedCount },
        }),
      ]);

      res.json({ ok: true, purgedCount, ranAt: nowIso });
    },
  );

  return router;
}
