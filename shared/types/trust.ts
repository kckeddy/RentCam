export type VerificationWorkflowStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'MORE_INFORMATION_REQUIRED'
  | 'EXPIRED';

export type IdentityDocumentType =
  | 'national_id'
  | 'passport'
  | 'drivers_license'
  | 'resident_permit'
  | 'gov_id'
  | 'other';

export type PropertyVerificationScope =
  | 'none'
  | 'documents_reviewed'
  | 'ownership_evidenced'
  | 'agency_authorized';

export type PropertyVerificationClaimType =
  | 'owner_authority'
  | 'land_title_review'
  | 'agency_mandate'
  | 'guesthouse_permit';

export type TrustBadgeCode =
  | 'identity_verified'
  | 'verified_agency'
  | 'listing_reviewed'
  | 'documents_reviewed'
  | 'new_member'
  | 'established_member';

export interface TrustBadgeDescriptor {
  code: TrustBadgeCode;
  labelEn: string;
  labelFr: string;
  explanationEn: string;
  explanationFr: string;
  tone: 'emerald' | 'slate' | 'amber' | 'neutral';
}

export interface CountryVerificationRule {
  id?: string;
  countryCode: string;
  verificationScope: 'individual' | 'agency' | 'property';
  requiredDocuments: string[];
  optionalDocuments: string[];
  guidanceEn: string;
  guidanceFr: string;
}

export interface VerificationDocumentRecord {
  id: string;
  ownerUserId: string;
  targetType: 'identity' | 'agency' | 'property';
  documentType: string;
  documentLabel: string;
  storageBucket: 'verification-documents' | 'property-documents';
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  reviewStatus: 'pending' | 'reviewed' | 'rejected' | 'purged';
  retentionExpiresAt: string | null;
  purgedAt: string | null;
  createdAt: string;
}

export interface IdentityVerificationRecord {
  id: string;
  userId: string;
  countryCode: string;
  legalName: string;
  documentType: IdentityDocumentType;
  documentLast4: string | null;
  issuingCountryCode: string;
  workflowStatus: VerificationWorkflowStatus;
  applicantNotes: string | null;
  adminFeedback: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  retentionExpiresAt: string | null;
  submissionCount: number;
  createdAt: string;
  updatedAt: string;
  documents: VerificationDocumentRecord[];
}

export interface AgencyVerificationRecord {
  id: string;
  agencyId: string;
  submittedByUserId: string;
  registeredBusinessName: string;
  displayName: string;
  registrationNumber: string;
  taxIdentifier: string | null;
  countryCode: string;
  businessAddress: string;
  officialEmail: string;
  officialPhone: string;
  authorizedRepresentativeName: string;
  authorizedRepresentativeRole: string;
  workflowStatus: VerificationWorkflowStatus;
  applicantNotes: string | null;
  adminFeedback: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  retentionExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  documents: VerificationDocumentRecord[];
}

export interface PropertyVerificationRequestRecord {
  id: string;
  propertyId: string;
  requestedByUserId: string;
  agencyId: string | null;
  claimType: PropertyVerificationClaimType;
  verificationScope: Exclude<PropertyVerificationScope, 'none'>;
  workflowStatus: VerificationWorkflowStatus;
  supportingDocumentIds: string[];
  applicantNotes: string | null;
  adminFeedback: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  propertyTitle?: string;
}

export type ReviewTargetType = 'property' | 'guesthouse' | 'owner' | 'agency';
export type ReviewEligibilityType =
  | 'completed_stay'
  | 'verified_rental'
  | 'verified_transaction'
  | 'admin_verified_interaction';

export interface ReviewResponseRecord {
  id: string;
  reviewId: string;
  responderUserId: string;
  responderName: string;
  agencyId: string | null;
  body: string;
  moderationStatus: 'published' | 'hidden' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface ReviewRecord {
  id: string;
  authorUserId: string;
  authorDisplayName: string;
  targetType: ReviewTargetType;
  propertyId: string | null;
  guesthouseId: string | null;
  targetUserId: string | null;
  agencyId: string | null;
  reservationId: string | null;
  eligibilityType: ReviewEligibilityType;
  rating: number;
  communicationRating: number | null;
  accuracyRating: number | null;
  professionalismRating: number | null;
  responsivenessRating: number | null;
  title: string | null;
  comment: string | null;
  moderationStatus: 'published' | 'flagged' | 'hidden' | 'removed';
  spamFlags: string[];
  spamScore?: number;
  editedAt: string | null;
  editCount: number;
  editDeadlineAt: string | null;
  canEdit: boolean;
  canRespond: boolean;
  response: ReviewResponseRecord | null;
  createdAt: string;
}

export interface ReviewEligibilityOption {
  eligibilityType: ReviewEligibilityType;
  eligibilityReferenceId: string;
  targetType: ReviewTargetType;
  propertyId: string | null;
  guesthouseId: string | null;
  targetUserId: string | null;
  agencyId: string | null;
  reservationId: string | null;
  label: string;
  completedAt: string;
  alreadyReviewed: boolean;
}

export type ReportEntityType = 'property' | 'profile' | 'agency' | 'message' | 'review';
export type TrustReportReason =
  | 'suspected_scam'
  | 'fake_property'
  | 'misleading_pricing'
  | 'already_taken'
  | 'unauthorized_listing'
  | 'suspicious_seller'
  | 'fake_agency'
  | 'abusive_behavior'
  | 'spam'
  | 'fake_review'
  | 'inaccurate_info'
  | 'wrong_location'
  | 'inappropriate_content'
  | 'other';

export type TrustReportResolutionAction =
  | 'no_action'
  | 'warning_issued'
  | 'listing_suspended'
  | 'listing_corrections_requested'
  | 'user_suspended'
  | 'agency_suspended'
  | 'review_hidden'
  | 'review_removed'
  | 'message_flagged'
  | 'dismissed';

export interface TrustReportRecord {
  id: string;
  entityType: ReportEntityType;
  entityId: string;
  propertyId: string | null;
  targetUserId: string | null;
  targetAgencyId: string | null;
  targetMessageId: string | null;
  targetReviewId: string | null;
  reporterUserId: string;
  reason: TrustReportReason;
  details: string | null;
  status: 'open' | 'under_review' | 'resolved' | 'dismissed';
  resolutionAction: TrustReportResolutionAction | null;
  resolutionNotes: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  entitySummary?: string;
}

export interface PublicReputationProfile {
  targetType: 'owner' | 'agency';
  targetId: string;
  displayName: string;
  avatarUrl: string | null;
  memberSince: string;
  accountCategory?: string;
  countryCode?: string;
  identityVerified: boolean;
  agencyVerified: boolean;
  verifiedAt?: string | null;
  activeListingsCount: number;
  averageRating: number | null;
  reviewsCount: number;
  trustBadges: TrustBadgeDescriptor[];
  reviews: ReviewRecord[];
  activeListings: Array<{
    id: string;
    title: string;
    cityName: string;
    priceMinorUnits: number;
    currency: string;
    categorySlug: string;
    coverUrl: string | null;
  }>;
}

export interface DataRetentionPolicyRecord {
  id: string;
  policyKey: string;
  labelEn: string;
  labelFr: string;
  retentionDays: number;
  autoPurgeEnabled: boolean;
  descriptionEn: string;
  descriptionFr: string;
  lastPurgeRunAt: string | null;
}

export const TRUST_BADGE_CATALOG: Record<TrustBadgeCode, TrustBadgeDescriptor> = {
  identity_verified: {
    code: 'identity_verified',
    labelEn: 'Identity Verified',
    labelFr: 'Identite verifiee',
    explanationEn:
      'Government ID reviewed by RENTCAM Trust & Safety. Confirms identity document check, not legal title to any property.',
    explanationFr:
      'Piece d’identite officielle examinee par RENTCAM. Atteste le controle d’identite, sans garantir les titres fonciers.',
    tone: 'emerald',
  },
  verified_agency: {
    code: 'verified_agency',
    labelEn: 'Verified Agency',
    labelFr: 'Agence verifiee',
    explanationEn:
      'Business registration (e.g. RCCM/NIU) and authorized representative records reviewed by RENTCAM administrators.',
    explanationFr:
      'Immatriculation (RCCM/NIU) et representant autorise verifies par l’equipe RENTCAM.',
    tone: 'emerald',
  },
  listing_reviewed: {
    code: 'listing_reviewed',
    labelEn: 'Listing Reviewed',
    labelFr: 'Annonce examinee',
    explanationEn:
      'Approved by RENTCAM moderation for marketplace standards. Does not replace independent legal or notary checks.',
    explanationFr:
      'Annonce validee par la moderation RENTCAM. Ne remplace pas une verification notariale ou fonciere.',
    tone: 'slate',
  },
  documents_reviewed: {
    code: 'documents_reviewed',
    labelEn: 'Documents Reviewed',
    labelFr: 'Documents examines',
    explanationEn:
      'Supporting ownership or mandate files were reviewed by an administrator. Buyers must still conduct official registry checks.',
    explanationFr:
      'Des justificatifs ont ete examines par un administrateur. Verifiez toujours les registres officiels avant toute transaction.',
    tone: 'emerald',
  },
  new_member: {
    code: 'new_member',
    labelEn: 'New Member',
    labelFr: 'Nouveau membre',
    explanationEn:
      'Recently joined RENTCAM (within the last 90 days). Always view properties in person before sending money.',
    explanationFr:
      'Membre inscrit recemment (moins de 90 jours). Visitez toujours le bien avant tout paiement.',
    tone: 'neutral',
  },
  established_member: {
    code: 'established_member',
    labelEn: 'Established Member',
    labelFr: 'Membre etabli',
    explanationEn:
      'Active RENTCAM member for over 90 days with an account in good standing.',
    explanationFr:
      'Membre actif sur RENTCAM depuis plus de 90 jours sans incident.',
    tone: 'slate',
  },
};
