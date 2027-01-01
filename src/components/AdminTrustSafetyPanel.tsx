import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  FileCheck2,
  Flag,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  AgencyVerificationRecord,
  DataRetentionPolicyRecord,
  IdentityVerificationRecord,
  PropertyVerificationScope,
  ReviewRecord,
  TrustReportRecord,
  VerificationDocumentRecord,
  VerificationWorkflowStatus,
} from '../../shared/types/trust';

type TrustSubTab = 'identity' | 'agencies' | 'properties' | 'reports' | 'reviews' | 'retention';

interface AdminPropertyVerificationItem {
  id: string;
  propertyId: string;
  propertyTitle: string;
  requestedByUserId: string;
  agencyId: string | null;
  claimType: string;
  verificationScope: PropertyVerificationScope;
  workflowStatus: VerificationWorkflowStatus;
  supportingDocumentIds: string[];
  applicantNotes: string | null;
  adminFeedback: string | null;
  reviewedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  documents: VerificationDocumentRecord[];
}

interface DocumentAccessLogRow {
  id: string;
  document_id: string;
  actor_user_id: string;
  actor_role: string | null;
  access_reason: string;
  signed_url_expires_at: string | null;
  created_at: string;
}

const WORKFLOW_BADGE: Record<VerificationWorkflowStatus, string> = {
  NOT_SUBMITTED: 'border-[#E2E4DF] bg-[#F7F7F5] text-[#4B5750]',
  PENDING: 'border-[#B45309]/30 bg-[#FFFBEB] text-[#92400E]',
  UNDER_REVIEW: 'border-[#14532D]/30 bg-[#ECF5EF] text-[#14532D]',
  VERIFIED: 'border-[#14532D]/35 bg-[#EAF3EF] text-[#14532D]',
  REJECTED: 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]',
  MORE_INFORMATION_REQUIRED: 'border-[#B45309]/35 bg-[#FFFBEB] text-[#92400E]',
  EXPIRED: 'border-[#B45309]/30 bg-[#FFFBEB] text-[#92400E]',
};

export function AdminTrustSafetyPanel({
  language,
  session,
  initialSubTab,
  navigationNonce,
}: {
  language: SupportedLanguage;
  session: Session | null;
  initialSubTab?: TrustSubTab;
  navigationNonce?: number;
}) {
  const [subTab, setSubTab] = useState<TrustSubTab>(initialSubTab ?? 'identity');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab, navigationNonce]);

  const [identityApps, setIdentityApps] = useState<IdentityVerificationRecord[]>([]);
  const [agencyApps, setAgencyApps] = useState<AgencyVerificationRecord[]>([]);
  const [propertyReqs, setPropertyReqs] = useState<AdminPropertyVerificationItem[]>([]);
  const [trustReports, setTrustReports] = useState<TrustReportRecord[]>([]);
  const [flaggedReviews, setFlaggedReviews] = useState<ReviewRecord[]>([]);
  const [retentionPolicies, setRetentionPolicies] = useState<DataRetentionPolicyRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<DocumentAccessLogRow[]>([]);

  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [propertyScopes, setPropertyScopes] = useState<Record<string, PropertyVerificationScope>>({});
  const [reportActions, setReportActions] = useState<Record<string, string>>({});
  const [signedDocPreview, setSignedDocPreview] = useState<{
    docId: string;
    fileName: string;
    mimeType: string;
    signedUrl: string;
    expiresAt: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/trust/overview', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `Unable to load Trust & Safety centre (${res.status})`);
      }
      setSchemaPending(Boolean(json.schemaPending));
      setIdentityApps(json.identityApplications ?? []);
      setAgencyApps(json.agencyApplications ?? []);
      setPropertyReqs(json.propertyVerifications ?? []);
      setTrustReports(json.trustReports ?? []);
      setFlaggedReviews(json.flaggedReviews ?? []);
      setRetentionPolicies(json.retentionPolicies ?? []);
      setAccessLogs(json.accessLogs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Trust & Safety overview.');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleInspectPrivateDoc = async (doc: VerificationDocumentRecord) => {
    if (!session?.access_token) return;
    setError(null);
    setBusyId(doc.id);
    try {
      const res = await fetch(`/api/admin/trust/documents/${doc.id}/signed-url`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Unable to generate 5-minute signed URL.');
      }
      setSignedDocPreview({
        docId: doc.id,
        fileName: doc.documentLabel || doc.documentType,
        mimeType: doc.mimeType,
        signedUrl: json.signedUrl,
        expiresAt: json.expiresAt,
      });
      loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document signing failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerificationDecision = async (
    kind: 'identity' | 'agencies' | 'properties',
    recordId: string,
    decision: 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'MORE_INFORMATION_REQUIRED' | 'EXPIRED',
  ) => {
    if (!session?.access_token) return;
    const note = (decisionNotes[recordId] ?? '').trim();
    if ((decision === 'REJECTED' || decision === 'MORE_INFORMATION_REQUIRED') && note.length < 4) {
      setError(
        language === 'fr'
          ? 'Veuillez saisir un motif detaille (4+ caracteres) avant de refuser ou demander un complement.'
          : 'Please provide clear reviewer feedback (4+ characters) before rejecting or requesting more info.',
      );
      return;
    }

    setBusyId(recordId);
    setError(null);
    setFeedback(null);
    try {
      const endpoint =
        kind === 'identity'
          ? `/api/admin/trust/identity/${recordId}/decision`
          : kind === 'agencies'
            ? `/api/admin/trust/agencies/${recordId}/decision`
            : `/api/admin/trust/properties/${recordId}/decision`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          decision,
          feedback: note || undefined,
          verificationScope: kind === 'properties' ? propertyScopes[recordId] : undefined,
          expiresInDays: kind === 'identity' && decision === 'VERIFIED' ? 730 : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Decision rejected.');
      setFeedback(`Updated ${kind} verification record (${decision}).`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateReport = async (
    reportId: string,
    status: 'under_review' | 'resolved' | 'dismissed',
  ) => {
    if (!session?.access_token) return;
    setBusyId(reportId);
    setError(null);
    setFeedback(null);
    const resolutionAction =
      status === 'dismissed'
        ? 'dismissed'
        : reportActions[reportId] || 'warning_issued';

    try {
      const res = await fetch(`/api/admin/trust/reports/${reportId}/moderate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          status,
          resolutionAction,
          resolutionNotes: (decisionNotes[reportId] ?? '').trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to moderate report.');
      setFeedback(`Report moderated (${status} · ${resolutionAction}).`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to moderate report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateReview = async (
    reviewId: string,
    moderationStatus: 'published' | 'hidden' | 'removed',
  ) => {
    if (!session?.access_token) return;
    setBusyId(reviewId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/trust/reviews/${reviewId}/moderate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          moderationStatus,
          notes: (decisionNotes[reviewId] ?? '').trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to update review.');
      setFeedback(`Review status changed to ${moderationStatus}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to moderate review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateRetention = async (policy: DataRetentionPolicyRecord, retentionDays: number, autoPurgeEnabled: boolean) => {
    if (!session?.access_token) return;
    setBusyId(policy.policyKey);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/trust/retention', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          policyKey: policy.policyKey,
          retentionDays,
          autoPurgeEnabled,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to update retention policy.');
      setFeedback(`Updated retention policy "${policy.policyKey}".`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retention update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunPurge = async () => {
    if (!session?.access_token) return;
    setBusyId('purge');
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/trust/retention/purge', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to run purge.');
      setFeedback(`Retention purge completed: ${json.purgedCount ?? 0} expired verification document(s) removed.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purge failed.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingIdentityCount = identityApps.filter((a) => ['PENDING', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED'].includes(a.workflowStatus)).length;
  const pendingAgencyCount = agencyApps.filter((a) => ['PENDING', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED'].includes(a.workflowStatus)).length;
  const pendingPropCount = propertyReqs.filter((p) => ['PENDING', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED'].includes(p.workflowStatus)).length;
  const openReportsCount = trustReports.filter((r) => r.status === 'open' || r.status === 'under_review').length;
  const spamReviewCount = flaggedReviews.filter((r) => (r.spamScore ?? 0) > 0 || r.moderationStatus !== 'published').length;

  const filterStatus = <T extends { workflowStatus: VerificationWorkflowStatus }>(rows: T[]) =>
    statusFilter === 'all'
      ? rows
      : statusFilter === 'pending_queue'
        ? rows.filter((r) => ['PENDING', 'UNDER_REVIEW', 'MORE_INFORMATION_REQUIRED'].includes(r.workflowStatus))
        : rows.filter((r) => r.workflowStatus === statusFilter);

  return (
    <div className="space-y-6">
      {/* KPI Header */}
      <div className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wide text-[#14532D]">
              Phase 7 Trust & Safety Operations
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-[#141A17]">
              Identity, Agency, Property Verification & Fraud Moderation
            </h3>
            <p className="mt-1 text-xs text-[#4B5750]">
              Private verification files reside in encrypted non-public storage. Opening any document creates an immutable access audit log entry.
            </p>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs font-semibold text-[#141A17] hover:border-[#14532D] hover:bg-[#ECF5EF] rentcam-press"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#14532D] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Queues</span>
          </button>
        </div>
        {loading && <div aria-hidden="true" className="mt-4 rounded-full rentcam-loading-hairline" />}

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: 'Identity Queue', value: pendingIdentityCount, tab: 'identity' as TrustSubTab },
            { label: 'Agency Queue', value: pendingAgencyCount, tab: 'agencies' as TrustSubTab },
            { label: 'Property Docs Queue', value: pendingPropCount, tab: 'properties' as TrustSubTab },
            { label: 'Open Fraud Reports', value: openReportsCount, tab: 'reports' as TrustSubTab },
            { label: 'Flagged / Mod Reviews', value: spamReviewCount, tab: 'reviews' as TrustSubTab },
          ].map((kpi) => (
            <button
              key={kpi.tab}
              type="button"
              onClick={() => setSubTab(kpi.tab)}
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                subTab === kpi.tab
                  ? 'border-[#14532D] bg-[#ECF5EF]'
                  : 'border-[#E2E4DF] bg-[#F7F7F5] hover:border-[#14532D]/50'
              }`}
            >
              <p className="text-[11px] font-medium text-[#4B5750]">{kpi.label}</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                {kpi.value}
              </p>
            </button>
          ))}
        </div>
      </div>

      {schemaPending && (
        <div className="rounded-xl border border-[#B45309]/35 bg-[#FFFBEB] p-4 text-xs text-[#92400E]">
          Phase 7 Trust & Safety database migrations (`0017` and `0018` or `RENTCAM_COMPLETE_SCHEMA.sql`) have not yet been applied in Supabase. Apply them to activate live verification queues.
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] p-3.5 text-xs font-semibold text-[#14532D]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-3.5 text-xs font-semibold text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Signed Private Document Viewer Drawer */}
      {signedDocPreview && (
        <div className="rounded-xl border border-[#14532D]/40 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
                <Lock className="h-3.5 w-3.5" />
                <span>Private Document Signed Access (Logged · 5-Min Expiry)</span>
              </p>
              <p className="font-mono text-[11px] text-[#4B5750]">
                {signedDocPreview.fileName} · Expires {new Date(signedDocPreview.expiresAt).toLocaleTimeString()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={signedDocPreview.signedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Open Signed Copy in Tab
              </a>
              <button
                type="button"
                onClick={() => setSignedDocPreview(null)}
                className="rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
              >
                Close Preview
              </button>
            </div>
          </div>
          {signedDocPreview.mimeType.startsWith('image/') && (
            <img
              src={signedDocPreview.signedUrl}
              alt={signedDocPreview.fileName}
              className="max-h-96 rounded-lg border border-[#E2E4DF] object-contain bg-[#F7F7F5]"
            />
          )}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E4DF] bg-white p-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'identity', label: 'Identity Queue', icon: ShieldCheck },
              { id: 'agencies', label: 'Agency Queue', icon: Building2 },
              { id: 'properties', label: 'Property Docs', icon: FileCheck2 },
              { id: 'reports', label: 'Trust & Fraud Reports', icon: Flag },
              { id: 'reviews', label: 'Reviews & Spam', icon: Star },
              { id: 'retention', label: 'Retention & Access Logs', icon: Lock },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                  subTab === t.id
                    ? 'bg-[#14532D] text-white'
                    : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {(subTab === 'identity' || subTab === 'agencies' || subTab === 'properties') && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
          >
            <option value="all">All Statuses</option>
            <option value="pending_queue">Actionable Queue</option>
            <option value="PENDING">PENDING</option>
            <option value="UNDER_REVIEW">UNDER_REVIEW</option>
            <option value="MORE_INFORMATION_REQUIRED">MORE_INFO_REQUIRED</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="EXPIRED">EXPIRED</option>
          </select>
        )}
      </div>

      {/* 1. IDENTITY VERIFICATION QUEUE */}
      {subTab === 'identity' && (
        <div className="space-y-4">
          {filterStatus(identityApps).length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-xs text-[#4B5750]">
              No individual identity verification submissions match this filter.
            </div>
          ) : (
            filterStatus(identityApps).map((app) => (
              <div key={app.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-display text-base font-bold text-[#141A17]">
                        {app.legalName}
                      </h4>
                      <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${WORKFLOW_BADGE[app.workflowStatus]}`}>
                        {app.workflowStatus}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-[#4B5750]">
                      Country: {app.countryCode} · Doc: {app.documentType} · Last 4: ****{app.documentLast4 || '----'} · User: {app.userId.slice(0, 8)}
                    </p>
                    {(app.issuingCountryCode || app.expiresAt) && (
                      <p className="mt-0.5 text-xs text-[#4B5750]">
                        Issuing Country: {app.issuingCountryCode} {app.expiresAt ? `· Expires: ${app.expiresAt.slice(0, 10)}` : ''}
                      </p>
                    )}
                    {app.applicantNotes && (
                      <p className="mt-1.5 rounded-lg bg-[#F7F7F5] p-2.5 text-xs text-[#141A17]">
                        <strong>Applicant note:</strong> {app.applicantNotes}
                      </p>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-[#78837C]">
                    Updated {new Date(app.updatedAt).toLocaleString()}
                  </p>
                </div>

                {/* Private Supporting Documents */}
                <div className="rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] p-3">
                  <p className="text-[11px] font-semibold text-[#141A17]">
                    Private Verification Files ({app.documents.length})
                  </p>
                  {app.documents.length === 0 ? (
                    <p className="mt-1 text-xs text-[#991B1B]">No verification files attached yet.</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {app.documents.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          disabled={busyId === doc.id || Boolean(doc.purgedAt)}
                          onClick={() => handleInspectPrivateDoc(doc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#14532D]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#ECF5EF] disabled:opacity-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>
                            {doc.documentLabel || doc.documentType}
                            {doc.purgedAt ? ' [PURGED]' : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Moderation Decision Bar */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEFEA] pt-3">
                  <input
                    type="text"
                    value={decisionNotes[app.id] ?? app.adminFeedback ?? ''}
                    onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [app.id]: e.target.value }))}
                    placeholder="Reviewer feedback (required for Reject or Request Info)..."
                    className="w-full min-w-0 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs sm:min-w-[220px] sm:flex-1 sm:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('identity', app.id, 'UNDER_REVIEW')}
                    className="rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                  >
                    Mark Under Review
                  </button>
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('identity', app.id, 'VERIFIED')}
                    className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Approve Identity
                  </button>
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('identity', app.id, 'MORE_INFORMATION_REQUIRED')}
                    className="rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] px-3 py-1.5 text-xs font-semibold text-[#92400E]"
                  >
                    Request Info
                  </button>
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('identity', app.id, 'REJECTED')}
                    className="rounded-lg border border-[#B91C1C]/35 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B]"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 2. AGENCY VERIFICATION QUEUE */}
      {subTab === 'agencies' && (
        <div className="space-y-4">
          {filterStatus(agencyApps).length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-xs text-[#4B5750]">
              No agency verification submissions match this filter.
            </div>
          ) : (
            filterStatus(agencyApps).map((app) => (
              <div key={app.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-display text-base font-bold text-[#141A17]">
                        {app.displayName} ({app.registeredBusinessName})
                      </h4>
                      <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${WORKFLOW_BADGE[app.workflowStatus]}`}>
                        {app.workflowStatus}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-[#4B5750]">
                      RCCM/Reg: {app.registrationNumber} {app.taxIdentifier ? `· NIU/Tax: ${app.taxIdentifier}` : ''} · {app.countryCode}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4B5750]">
                      Rep: {app.authorizedRepresentativeName} ({app.authorizedRepresentativeRole}) · {app.officialEmail} · {app.officialPhone}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4B5750]">Address: {app.businessAddress}</p>
                  </div>
                  <p className="font-mono text-[11px] text-[#78837C]">
                    {new Date(app.updatedAt).toLocaleString()}
                  </p>
                </div>

                <div className="rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] p-3">
                  <p className="text-[11px] font-semibold text-[#141A17]">
                    Corporate Documents ({app.documents.length})
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {app.documents.length === 0 ? (
                      <span className="text-xs text-[#991B1B]">No files uploaded.</span>
                    ) : (
                      app.documents.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          disabled={busyId === doc.id}
                          onClick={() => handleInspectPrivateDoc(doc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#14532D]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{doc.documentLabel || doc.documentType}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEFEA] pt-3">
                  <input
                    type="text"
                    value={decisionNotes[app.id] ?? app.adminFeedback ?? ''}
                    onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [app.id]: e.target.value }))}
                    placeholder="Corporate review notes..."
                    className="w-full min-w-0 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs sm:min-w-[220px] sm:flex-1 sm:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('agencies', app.id, 'VERIFIED')}
                    className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Approve Agency
                  </button>
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('agencies', app.id, 'MORE_INFORMATION_REQUIRED')}
                    className="rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] px-3 py-1.5 text-xs font-semibold text-[#92400E]"
                  >
                    Request Info
                  </button>
                  <button
                    type="button"
                    disabled={busyId === app.id}
                    onClick={() => handleVerificationDecision('agencies', app.id, 'REJECTED')}
                    className="rounded-lg border border-[#B91C1C]/35 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B]"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 3. PROPERTY DOCUMENT VERIFICATION QUEUE */}
      {subTab === 'properties' && (
        <div className="space-y-4">
          {filterStatus(propertyReqs).length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-xs text-[#4B5750]">
              No property document verification requests match this filter.
            </div>
          ) : (
            filterStatus(propertyReqs).map((req) => (
              <div key={req.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-display text-base font-bold text-[#141A17]">
                        {req.propertyTitle}
                      </h4>
                      <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${WORKFLOW_BADGE[req.workflowStatus]}`}>
                        {req.workflowStatus}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-[#4B5750]">
                      Claim: {req.claimType} · Scope: {req.verificationScope} · Property: {req.propertyId.slice(0, 8)}
                    </p>
                    {req.applicantNotes && (
                      <p className="mt-1 text-xs text-[#4B5750]">{req.applicantNotes}</p>
                    )}
                  </div>
                  <select
                    value={propertyScopes[req.id] ?? req.verificationScope}
                    onChange={(e) =>
                      setPropertyScopes((prev) => ({
                        ...prev,
                        [req.id]: e.target.value as PropertyVerificationScope,
                      }))
                    }
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="documents_reviewed">documents_reviewed</option>
                    <option value="ownership_evidenced">ownership_evidenced</option>
                    <option value="agency_authorized">agency_authorized</option>
                  </select>
                </div>

                {req.documents.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {req.documents.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => handleInspectPrivateDoc(doc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#14532D]/30 bg-[#F7F7F5] px-3 py-1 text-xs font-semibold text-[#14532D]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{doc.documentLabel || doc.documentType}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEFEA] pt-3">
                  <input
                    type="text"
                    value={decisionNotes[req.id] ?? req.adminFeedback ?? ''}
                    onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                    placeholder="Document review note (separate from listing publication status)..."
                    className="w-full min-w-0 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs sm:min-w-[220px] sm:flex-1 sm:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => handleVerificationDecision('properties', req.id, 'VERIFIED')}
                    className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Approve Docs Badge
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => handleVerificationDecision('properties', req.id, 'MORE_INFORMATION_REQUIRED')}
                    className="rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] px-3 py-1.5 text-xs font-semibold text-[#92400E]"
                  >
                    Request Info
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => handleVerificationDecision('properties', req.id, 'REJECTED')}
                    className="rounded-lg border border-[#B91C1C]/35 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B]"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 4. MULTI-ENTITY TRUST & FRAUD REPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          {trustReports.length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-xs text-[#4B5750]">
              No trust or fraud reports submitted yet.
            </div>
          ) : (
            trustReports.map((rep) => (
              <div key={rep.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#B91C1C]" />
                      <span className="font-mono text-xs font-bold uppercase text-[#141A17]">
                        {rep.entityType} · {rep.reason.replace(/_/g, ' ')}
                      </span>
                      <span className="rounded border border-[#E2E4DF] bg-[#F7F7F5] px-2 py-0.5 font-mono text-[10px]">
                        {rep.status}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[#4B5750]">
                      Target ID: {rep.entityId} · Confidential Reporter: #{rep.reporterUserId.slice(0, 6)}
                    </p>
                    {rep.details && (
                      <p className="mt-1.5 rounded-lg bg-[#F7F7F5] p-2.5 text-xs text-[#141A17]">
                        {rep.details}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-[#78837C]">
                    {new Date(rep.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEFEA] pt-3">
                  <select
                    value={reportActions[rep.id] ?? rep.resolutionAction ?? 'warning_issued'}
                    onChange={(e) => setReportActions((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="warning_issued">warning_issued</option>
                    <option value="listing_suspended">listing_suspended</option>
                    <option value="listing_corrections_requested">listing_corrections_requested</option>
                    <option value="user_suspended">user_suspended</option>
                    <option value="agency_suspended">agency_suspended</option>
                    <option value="review_hidden">review_hidden</option>
                    <option value="review_removed">review_removed</option>
                    <option value="no_action">no_action</option>
                  </select>
                  <input
                    type="text"
                    value={decisionNotes[rep.id] ?? rep.resolutionNotes ?? ''}
                    onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                    placeholder="Moderation resolution notes..."
                    className="w-full min-w-0 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs sm:min-w-[200px] sm:flex-1 sm:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === rep.id}
                    onClick={() => handleModerateReport(rep.id, 'resolved')}
                    className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Execute & Resolve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rep.id}
                    onClick={() => handleModerateReport(rep.id, 'dismissed')}
                    className="rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. REVIEW MODERATION & SPAM DETECTION */}
      {subTab === 'reviews' && (
        <div className="space-y-4">
          {flaggedReviews.length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-xs text-[#4B5750]">
              No reviews submitted yet.
            </div>
          ) : (
            flaggedReviews.map((rev) => (
              <div key={rev.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#141A17]">{rev.authorDisplayName}</span>
                      <span className="font-mono text-xs font-semibold text-[#D97706]">
                        {rev.rating}/5 ★
                      </span>
                      <span className="rounded border border-[#E2E4DF] bg-[#F7F7F5] px-2 py-0.5 font-mono text-[10px]">
                        {rev.moderationStatus}
                      </span>
                      {(rev.spamScore ?? 0) > 0 && (
                        <span className="rounded border border-[#B91C1C]/30 bg-[#FEF2F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#991B1B]">
                          Spam score {rev.spamScore}: {rev.spamFlags.join(', ')}
                        </span>
                      )}
                    </div>
                    {rev.title && <p className="mt-1 text-xs font-semibold text-[#141A17]">{rev.title}</p>}
                    <p className="mt-1 text-xs leading-relaxed text-[#4B5750]">{rev.comment}</p>
                  </div>
                  <span className="font-mono text-[11px] text-[#78837C]">
                    {new Date(rev.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEFEA] pt-2.5">
                  <input
                    type="text"
                    value={decisionNotes[rev.id] ?? ''}
                    onChange={(e) => setDecisionNotes((prev) => ({ ...prev, [rev.id]: e.target.value }))}
                    placeholder="Moderation note..."
                    className="w-full min-w-0 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs sm:min-w-[200px] sm:flex-1 sm:py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === rev.id}
                    onClick={() => handleModerateReview(rev.id, 'published')}
                    className="rounded-lg border border-[#14532D]/30 px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                  >
                    Restore / Publish
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rev.id}
                    onClick={() => handleModerateReview(rev.id, 'hidden')}
                    className="rounded-lg border border-[#B45309]/40 bg-[#FFFBEB] px-3 py-1.5 text-xs font-semibold text-[#92400E]"
                  >
                    Hide Review
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rev.id}
                    onClick={() => handleModerateReview(rev.id, 'removed')}
                    className="rounded-lg border border-[#B91C1C]/35 bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#991B1B]"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 6. RETENTION POLICIES & DOCUMENT ACCESS AUDIT LOGS */}
      {subTab === 'retention' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-[#E2E4DF] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-base font-bold text-[#141A17]">
                Verification Data Retention Policies
              </h4>
              <button
                type="button"
                disabled={busyId === 'purge'}
                onClick={handleRunPurge}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B91C1C] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Run Expired Doc Purge</span>
              </button>
            </div>
            <div className="space-y-3">
              {retentionPolicies.map((pol) => (
                <div key={pol.policyKey} className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3.5 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#141A17]">{pol.labelEn}</span>
                    <span className="font-mono text-[11px] text-[#14532D]">{pol.retentionDays} days</span>
                  </div>
                  <p className="text-[#4B5750]">{pol.descriptionEn}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === pol.policyKey}
                      onClick={() => handleUpdateRetention(pol, Math.max(7, pol.retentionDays - 15), pol.autoPurgeEnabled)}
                      className="rounded border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold"
                    >
                      -15d
                    </button>
                    <button
                      type="button"
                      disabled={busyId === pol.policyKey}
                      onClick={() => handleUpdateRetention(pol, pol.retentionDays + 30, pol.autoPurgeEnabled)}
                      className="rounded border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold"
                    >
                      +30d
                    </button>
                    <button
                      type="button"
                      disabled={busyId === pol.policyKey}
                      onClick={() => handleUpdateRetention(pol, pol.retentionDays, !pol.autoPurgeEnabled)}
                      className="rounded border border-[#14532D]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#14532D]"
                    >
                      Auto-Purge: {pol.autoPurgeEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-5">
            <h4 className="font-display text-base font-bold text-[#141A17]">
              Sensitive Document Access Audit Trail ({accessLogs.length})
            </h4>
            {accessLogs.length === 0 ? (
              <p className="text-xs text-[#4B5750]">No private document signed URLs generated yet.</p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {accessLogs.map((log) => (
                  <div key={log.id} className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-xs">
                    <p className="font-mono font-semibold text-[#14532D]">
                      Doc #{log.document_id.slice(0, 8)} · Actor #{log.actor_user_id.slice(0, 8)} ({log.actor_role ?? 'admin'})
                    </p>
                    <p className="mt-0.5 text-[#4B5750]">
                      Reason: {log.access_reason} · {new Date(log.created_at).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
