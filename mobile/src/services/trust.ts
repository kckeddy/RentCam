import { supabase } from '../lib/supabase';
import { derivePublicTrustBadges, sanitizePublicTrustText } from '../../../shared/validation/trust';
import type {
  PublicReputationProfile,
  ReportEntityType,
  ReviewRecord,
  TrustReportReason,
  VerificationWorkflowStatus,
} from '../../../shared/types/trust';

export async function fetchMobileReviews(filters: {
  propertyId?: string;
  guesthouseId?: string;
  ownerUserId?: string;
  agencyId?: string;
}): Promise<{
  reviews: ReviewRecord[];
  averageRating: number | null;
  reviewsCount: number;
}> {
  if (!supabase) return { reviews: [], averageRating: null, reviewsCount: 0 };

  let query = supabase
    .from('reviews')
    .select(
      `
      id, target_type, property_id, guesthouse_id, target_user_id, agency_id, reservation_id,
      author_user_id, eligibility_type, rating, communication_rating, accuracy_rating,
      professionalism_rating, responsiveness_rating, title, comment, moderation_status,
      edited_at, created_at,
      profiles!reviews_author_user_id_fkey(full_name),
      review_responses(id, review_id, responder_user_id, agency_id, body, moderation_status, created_at, updated_at, profiles!review_responses_responder_user_id_fkey(full_name))
    `,
    )
    .is('deleted_at', null)
    .eq('moderation_status', 'published')
    .order('created_at', { ascending: false })
    .limit(30);

  if (filters.propertyId) query = query.eq('property_id', filters.propertyId);
  if (filters.guesthouseId) query = query.eq('guesthouse_id', filters.guesthouseId);
  if (filters.ownerUserId) query = query.eq('target_user_id', filters.ownerUserId);
  if (filters.agencyId) query = query.eq('agency_id', filters.agencyId);

  const { data, error } = await query;
  if (error || !data) return { reviews: [], averageRating: null, reviewsCount: 0 };

  const reviews: ReviewRecord[] = data.map((row: Record<string, unknown>) => {
    const authorRel = row.profiles as { full_name?: string } | null;
    const respRaw = Array.isArray(row.review_responses)
      ? (row.review_responses[0] as Record<string, unknown> | undefined)
      : (row.review_responses as Record<string, unknown> | null | undefined);
    const respProf = respRaw?.profiles as { full_name?: string } | null | undefined;

    return {
      id: String(row.id),
      targetType: (row.target_type ?? 'property') as ReviewRecord['targetType'],
      propertyId: row.property_id ? String(row.property_id) : null,
      guesthouseId: row.guesthouse_id ? String(row.guesthouse_id) : null,
      targetUserId: row.target_user_id ? String(row.target_user_id) : null,
      agencyId: row.agency_id ? String(row.agency_id) : null,
      reservationId: row.reservation_id ? String(row.reservation_id) : null,
      authorUserId: String(row.author_user_id),
      authorDisplayName: sanitizePublicTrustText(String(authorRel?.full_name || 'Verified Reviewer')),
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
      comment: sanitizePublicTrustText(String(row.comment ?? '')),
      moderationStatus: (row.moderation_status ?? 'published') as ReviewRecord['moderationStatus'],
      spamFlags: [],
      spamScore: 0,
      editedAt: row.edited_at ? String(row.edited_at) : null,
      editCount: 0,
      editDeadlineAt: null,
      canEdit: false,
      canRespond: false,
      createdAt: String(row.created_at),
      response: respRaw
        ? {
            id: String(respRaw.id),
            reviewId: String(respRaw.review_id),
            responderUserId: String(respRaw.responder_user_id),
            responderName: sanitizePublicTrustText(String(respProf?.full_name || 'Advertiser')),
            agencyId: respRaw.agency_id ? String(respRaw.agency_id) : null,
            body: sanitizePublicTrustText(String(respRaw.body ?? '')),
            moderationStatus: (respRaw.moderation_status ?? 'published') as 'published' | 'hidden' | 'removed',
            createdAt: String(respRaw.created_at),
            updatedAt: String(respRaw.updated_at ?? respRaw.created_at),
          }
        : null,
    };
  });

  const averageRating =
    reviews.length > 0
      ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 100) / 100
      : null;

  return {
    reviews,
    averageRating,
    reviewsCount: reviews.length,
  };
}

export async function submitMobileTrustReport(
  reporterUserId: string,
  input: {
    entityType: ReportEntityType;
    entityId: string;
    reason: TrustReportReason;
    details?: string;
  },
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };

  const { error } = await supabase.from('trust_reports').insert({
    entity_type: input.entityType,
    entity_id: input.entityId,
    property_id: input.entityType === 'property' ? input.entityId : null,
    target_user_id: input.entityType === 'profile' ? input.entityId : null,
    target_agency_id: input.entityType === 'agency' ? input.entityId : null,
    target_review_id: input.entityType === 'review' ? input.entityId : null,
    reporter_user_id: reporterUserId,
    reason: input.reason,
    details: input.details?.trim() || null,
    status: 'open',
  });

  if (error) {
    // Graceful fallback to legacy property_reports table if Phase 7 table is not yet applied
    if (input.entityType === 'property') {
      const legacyReason =
        input.reason === 'suspected_scam' ||
        input.reason === 'fake_property' ||
        input.reason === 'unauthorized_listing' ||
        input.reason === 'suspicious_seller'
          ? 'suspected_fraud'
          : input.reason;
      const legacy = await supabase.from('property_reports').insert({
        property_id: input.entityId,
        reporter_user_id: reporterUserId,
        reason: legacyReason,
        details: input.details?.trim() || null,
      });
      if (legacy.error) return { ok: false, error: legacy.error.message };
      return { ok: true };
    }
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

export async function fetchMobileIdentityStatus(
  userId: string,
): Promise<{
  workflowStatus: VerificationWorkflowStatus;
  adminFeedback: string | null;
  countryCode: string;
  documentType: string | null;
  verifiedAt: string | null;
} | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('identity_verification_applications')
    .select('workflow_status, admin_feedback, country_code, document_type, verified_at')
    .eq('user_id', userId)
    .eq('is_current', true)
    .is('deleted_at', null)
    .maybeSingle();

  if (error || !data) return null;
  return {
    workflowStatus: (data.workflow_status ?? 'NOT_SUBMITTED') as VerificationWorkflowStatus,
    adminFeedback: data.admin_feedback ? String(data.admin_feedback) : null,
    countryCode: String(data.country_code ?? 'CM'),
    documentType: data.document_type ? String(data.document_type) : null,
    verifiedAt: data.verified_at ? String(data.verified_at) : null,
  };
}

export async function fetchMobileReputationSummary(
  targetType: 'owner' | 'agency',
  targetId: string,
): Promise<PublicReputationProfile | null> {
  if (!supabase) return null;

  if (targetType === 'owner') {
    const [{ data: prof }, revRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, avatar_url, primary_account_category, verification_status, created_at')
        .eq('id', targetId)
        .maybeSingle(),
      fetchMobileReviews({ ownerUserId: targetId }),
    ]);

    if (!prof) return null;
    const identityVerified = prof.verification_status === 'verified';
    return {
      targetType: 'owner',
      targetId: String(prof.id),
      displayName: sanitizePublicTrustText(String(prof.full_name || 'RENTCAM Member')),
      avatarUrl: prof.avatar_url ? String(prof.avatar_url) : null,
      memberSince: String(prof.created_at),
      accountCategory: String(prof.primary_account_category ?? 'property_owner'),
      identityVerified,
      agencyVerified: false,
      activeListingsCount: 0,
      averageRating: revRes.averageRating,
      reviewsCount: revRes.reviewsCount,
      trustBadges: derivePublicTrustBadges({
        identityVerified,
        ownerCreatedAt: String(prof.created_at),
      }),
      reviews: revRes.reviews,
      activeListings: [],
    };
  }

  const [{ data: ag }, revRes] = await Promise.all([
    supabase
      .from('agencies')
      .select('id, name, display_name, logo_url, country_code, verification_status, verified_at, created_at')
      .eq('id', targetId)
      .maybeSingle(),
    fetchMobileReviews({ agencyId: targetId }),
  ]);

  if (!ag) return null;
  const agencyVerified = ag.verification_status === 'verified';
  return {
    targetType: 'agency',
    targetId: String(ag.id),
    displayName: sanitizePublicTrustText(String(ag.display_name || ag.name || 'Agency')),
    avatarUrl: ag.logo_url ? String(ag.logo_url) : null,
    memberSince: String(ag.created_at),
    countryCode: String(ag.country_code ?? 'CM'),
    identityVerified: false,
    agencyVerified,
    verifiedAt: ag.verified_at ? String(ag.verified_at) : null,
    activeListingsCount: 0,
    averageRating: revRes.averageRating,
    reviewsCount: revRes.reviewsCount,
    trustBadges: derivePublicTrustBadges({
      agencyVerified,
      ownerCreatedAt: String(ag.created_at),
    }),
    reviews: revRes.reviews,
    activeListings: [],
  };
}
