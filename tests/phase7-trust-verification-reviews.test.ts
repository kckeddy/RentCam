import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';
import {
  adminVerificationDecisionSchema,
  agencyVerificationSubmitSchema,
  createReviewSchema,
  derivePublicTrustBadges,
  identityVerificationSubmitSchema,
  inspectReviewSpamSignals,
  isWithinReviewEditWindow,
  moderateReviewSchema,
  moderateTrustReportSchema,
  propertyVerificationRequestSchema,
  reviewResponseSchema,
  sanitizePublicTrustText,
  submitTrustReportSchema,
  updateRetentionPolicySchema,
  verificationDocUploadRequestSchema,
} from '../shared/validation/trust';

describe('Phase 7 Trust, Verification, Reviews & Safety Logic', () => {
  it('validates individual identity verification submissions without allowing full ID numbers', () => {
    const valid = identityVerificationSubmitSchema.safeParse({
      countryCode: 'CM',
      issuingCountryCode: 'CM',
      legalName: 'Amadou Bello',
      documentType: 'national_id',
      documentLast4: '4921',
      applicantNotes: 'CNI front/back and selfie enclosed',
    });
    expect(valid.success).toBe(true);

    // Rejects full 10-digit ID string stored in documentLast4
    const oversized = identityVerificationSubmitSchema.safeParse({
      countryCode: 'CM',
      legalName: 'Amadou Bello',
      documentType: 'national_id',
      documentLast4: '112233445566',
    });
    expect(oversized.success).toBe(false);
  });

  it('validates private verification document upload constraints (max 10 MB, approved MIME)', () => {
    expect(
      verificationDocUploadRequestSchema.safeParse({
        targetType: 'identity',
        documentType: 'cni_front',
        documentLabel: 'CNI Recto',
        mimeType: 'image/jpeg',
        fileSizeBytes: 512000,
      }).success,
    ).toBe(true);

    expect(
      verificationDocUploadRequestSchema.safeParse({
        targetType: 'identity',
        documentType: 'cni_front',
        documentLabel: 'Executable',
        mimeType: 'application/x-msdownload',
        fileSizeBytes: 1024,
      }).success,
    ).toBe(false);

    expect(
      verificationDocUploadRequestSchema.safeParse({
        targetType: 'agency',
        documentType: 'rccm',
        documentLabel: 'Huge PDF',
        mimeType: 'application/pdf',
        fileSizeBytes: 25 * 1024 * 1024,
      }).success,
    ).toBe(false);
  });

  it('validates agency verification corporate details and international Cameroon E.164 phone', () => {
    expect(
      agencyVerificationSubmitSchema.safeParse({
        registeredBusinessName: 'Bastos Premier Immobilier SARL',
        displayName: 'Bastos Premier Immobilier',
        registrationNumber: 'RC/YAO/2024/B/1420',
        taxIdentifier: 'M042416551234A',
        countryCode: 'CM',
        businessAddress: 'Avenue Jean Paul II, Bastos, Yaounde',
        officialEmail: 'contact@bastospremier.cm',
        officialPhone: '+237677112233',
        authorizedRepresentativeName: 'Nadine Kamga',
        authorizedRepresentativeRole: 'Gerante',
      }).success,
    ).toBe(true);

    expect(
      agencyVerificationSubmitSchema.safeParse({
        registeredBusinessName: 'Bad Phone SARL',
        displayName: 'Bad Phone',
        registrationNumber: 'RC/123',
        countryCode: 'CM',
        businessAddress: 'Douala Bonapriso',
        officialEmail: 'bad@example.com',
        officialPhone: '677112233',
        authorizedRepresentativeName: 'Test Rep',
      }).success,
    ).toBe(false);
  });

  it('enforces mandatory reviewer feedback when rejecting or requesting more verification info', () => {
    expect(
      adminVerificationDecisionSchema.safeParse({
        decision: 'VERIFIED',
      }).success,
    ).toBe(true);

    expect(
      adminVerificationDecisionSchema.safeParse({
        decision: 'REJECTED',
        feedback: 'ok',
      }).success,
    ).toBe(false);

    expect(
      adminVerificationDecisionSchema.safeParse({
        decision: 'MORE_INFORMATION_REQUIRED',
        feedback: 'Back side of Cameroon CNI is cropped; please upload an uncropped scan.',
      }).success,
    ).toBe(true);
  });

  it('derives independent badges for individual, agency, property docs, and moderation review', () => {
    const badgesIndividualOnly = derivePublicTrustBadges({
      identityVerified: true,
      agencyVerified: false,
      propertyVerificationStatus: 'NOT_SUBMITTED',
      moderationStatus: 'published',
      ownerCreatedAt: new Date(Date.now() - 240 * 86400000).toISOString(),
    });
    expect(badgesIndividualOnly.map((b) => b.code)).toContain('identity_verified');
    expect(badgesIndividualOnly.map((b) => b.code)).toContain('listing_reviewed');
    expect(badgesIndividualOnly.map((b) => b.code)).toContain('established_member');
    expect(badgesIndividualOnly.map((b) => b.code)).not.toContain('verified_agency');
    expect(badgesIndividualOnly.map((b) => b.code)).not.toContain('documents_reviewed');

    const badgesWithDocs = derivePublicTrustBadges({
      identityVerified: false,
      agencyVerified: true,
      propertyVerificationStatus: 'VERIFIED',
      moderationStatus: 'published',
    });
    expect(badgesWithDocs.map((b) => b.code)).toContain('verified_agency');
    expect(badgesWithDocs.map((b) => b.code)).toContain('documents_reviewed');
    expect(badgesWithDocs.map((b) => b.code)).not.toContain('identity_verified');
  });

  it('validates genuine-experience reviews, spam detection, edit window, and PII redaction', () => {
    const reviewParse = createReviewSchema.safeParse({
      targetType: 'property',
      propertyId: '11111111-1111-4111-8111-111111111111',
      reservationId: '22222222-2222-4222-8222-222222222222',
      eligibilityType: 'completed_stay',
      eligibilityReferenceId: 'reservation:22222222-2222-4222-8222-222222222222',
      rating: 5,
      communicationRating: 5,
      accuracyRating: 5,
      professionalismRating: 5,
      responsivenessRating: 4,
      title: 'Clean suite in Bonapriso',
      comment: 'Check-in was smooth and the backup generator worked during the power cut.',
    });
    expect(reviewParse.success).toBe(true);

    const cleanSpam = inspectReviewSpamSignals('Very clean guesthouse in Bastos with reliable water.');
    expect(cleanSpam.flags).toEqual([]);
    expect(cleanSpam.blocked).toBe(false);

    const phishingSpam = inspectReviewSpamSignals(
      'Contact my whatsapp +237677000000 on https://bit.ly/fake-promo now!!! threat',
    );
    expect(phishingSpam.flags.length).toBeGreaterThanOrEqual(2);
    expect(phishingSpam.score).toBeGreaterThan(50);

    expect(isWithinReviewEditWindow(new Date().toISOString())).toBe(true);
    expect(
      isWithinReviewEditWindow(new Date(Date.now() - 72 * 3600 * 1000).toISOString()),
    ).toBe(false);

    const cleaned = sanitizePublicTrustText('<script>alert(1)</script> Reach me at +237677889900 or test@example.com');
    expect(cleaned).not.toContain('<script>');
    expect(cleaned).not.toContain('677889900');
    expect(cleaned).not.toContain('test@example.com');
  });

  it('validates multi-entity trust reports, moderation actions, and retention schemas', () => {
    expect(
      submitTrustReportSchema.safeParse({
        entityType: 'property',
        entityId: '11111111-1111-4111-8111-111111111111',
        reason: 'suspected_scam',
        details: 'Advertiser asked for Mobile Money reservation fee before visit.',
      }).success,
    ).toBe(true);

    expect(
      moderateTrustReportSchema.safeParse({
        status: 'resolved',
        resolutionAction: 'listing_suspended',
        resolutionNotes: 'Listing suspended pending ownership verification.',
      }).success,
    ).toBe(true);

    expect(
      moderateReviewSchema.safeParse({
        moderationStatus: 'hidden',
        notes: 'Contains off-platform solicitation links.',
      }).success,
    ).toBe(true);

    expect(
      propertyVerificationRequestSchema.safeParse({
        claimType: 'land_title_review',
        supportingDocumentIds: ['11111111-1111-4111-8111-111111111111'],
      }).success,
    ).toBe(true);

    expect(
      reviewResponseSchema.safeParse({
        body: 'Thank you for staying with us in Douala!',
      }).success,
    ).toBe(true);

    expect(
      updateRetentionPolicySchema.safeParse({
        policyKey: 'identity_verified_purge',
        retentionDays: 90,
        autoPurgeEnabled: true,
      }).success,
    ).toBe(true);
  });

  it('verifies private storage bucket, anti-self-verification guards, and non-public rules in SQL', () => {
    const mig0017 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202612020017_phase7_trust_verification_reviews_fraud.sql'),
      'utf8',
    );
    const mig0018 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/202612020018_phase7_trust_rls_security_and_rpcs.sql'),
      'utf8',
    );

    expect(mig0017).toContain("'verification-documents'");
    expect(mig0017).toContain('public = FALSE');
    expect(mig0017).toContain('author_user_id <> target_user_id');
    expect(mig0018).toContain('guard_identity_application_columns');
    expect(mig0018).toContain('guard_agency_application_columns');
    expect(mig0018).toContain('guard_property_verification_columns');
    expect(mig0018).toContain("bucket_id = 'verification-documents'");
  });
});

describe('Phase 7 Express Trust, Verification, Reviews & Admin API Contracts', () => {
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('reports Phase 7 in /api/health and serves Cameroon/global verification rules publicly', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.phase).toBeGreaterThanOrEqual(7);

    const rulesRes = await fetch(`${baseUrl}/api/trust/verification-rules?countryCode=CM`);
    expect(rulesRes.status).toBe(200);
    const rulesJson = await rulesRes.json();
    expect(Array.isArray(rulesJson.rules)).toBe(true);
    expect(rulesJson.rules.some((r: { countryCode: string }) => r.countryCode === 'CM')).toBe(true);
    expect(Array.isArray(rulesJson.retentionSummary)).toBe(true);
  });

  it('serves public reviews endpoint with breakdown structure and validates query params', async () => {
    const badRes = await fetch(`${baseUrl}/api/trust/reviews`);
    expect(badRes.status).toBe(400);

    const okRes = await fetch(
      `${baseUrl}/api/trust/reviews?propertyId=11111111-1111-4111-8111-111111111111`,
    );
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(Array.isArray(json.reviews)).toBe(true);
    expect(json).toHaveProperty('breakdown');
  });

  it('validates public reputation profile parameters strictly', async () => {
    const badType = await fetch(`${baseUrl}/api/trust/reputation/invalid/11111111-1111-4111-8111-111111111111`);
    expect(badType.status).toBe(400);

    const badId = await fetch(`${baseUrl}/api/trust/reputation/owner/not-a-uuid`);
    expect(badId.status).toBe(400);
  });

  it('enforces authentication (401) on private identity, upload, agency, review write, report & admin routes', async () => {
    const protectedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/trust/identity/me' },
      { method: 'POST', path: '/api/trust/identity/submit', body: {} },
      { method: 'POST', path: '/api/trust/documents/upload', body: {} },
      {
        method: 'GET',
        path: '/api/trust/agency/11111111-1111-4111-8111-111111111111',
      },
      {
        method: 'POST',
        path: '/api/trust/agency/11111111-1111-4111-8111-111111111111/submit',
        body: {},
      },
      {
        method: 'POST',
        path: '/api/trust/property/11111111-1111-4111-8111-111111111111/verification-request',
        body: {},
      },
      { method: 'GET', path: '/api/trust/reviews/eligibility' },
      { method: 'POST', path: '/api/trust/reviews', body: {} },
      { method: 'POST', path: '/api/trust/reports', body: {} },
      { method: 'GET', path: '/api/admin/trust/overview' },
      {
        method: 'GET',
        path: '/api/admin/trust/documents/11111111-1111-4111-8111-111111111111/signed-url',
      },
      {
        method: 'POST',
        path: '/api/admin/trust/identity/11111111-1111-4111-8111-111111111111/decision',
        body: {},
      },
      {
        method: 'POST',
        path: '/api/admin/trust/reports/11111111-1111-4111-8111-111111111111/moderate',
        body: {},
      },
      { method: 'POST', path: '/api/admin/trust/retention/purge' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      expect(res.status).toBe(401);
    }
  });
});
