import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { SUPPORTED_COUNTRIES } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import type { SupportedLanguage } from '../../shared/types/domain';
import type { AgencyMembershipOption } from '../../shared/types/marketplace';
import type {
  AgencyVerificationRecord,
  CountryVerificationRule,
  DataRetentionPolicyRecord,
  IdentityDocumentType,
  IdentityVerificationRecord,
  VerificationWorkflowStatus,
} from '../../shared/types/trust';

function StatusBanner({
  status,
  feedback,
  language,
}: {
  status: VerificationWorkflowStatus;
  feedback?: string | null;
  language: SupportedLanguage;
}) {
  const meta: Record<
    VerificationWorkflowStatus,
    { labelEn: string; labelFr: string; cls: string }
  > = {
    NOT_SUBMITTED: {
      labelEn: 'Not Submitted',
      labelFr: 'Non soumis',
      cls: 'border-[#E2E4DF] bg-[#F7F7F5] text-[#4B5750]',
    },
    PENDING: {
      labelEn: 'Pending Review',
      labelFr: 'En attente de revue',
      cls: 'border-[#B45309]/30 bg-[#FFFBEB] text-[#92400E]',
    },
    UNDER_REVIEW: {
      labelEn: 'Under Review',
      labelFr: 'En cours d’examen',
      cls: 'border-[#14532D]/30 bg-[#EAF3EF] text-[#14532D]',
    },
    VERIFIED: {
      labelEn: 'Verified',
      labelFr: 'Verifie',
      cls: 'border-[#14532D]/35 bg-[#EAF3EF] text-[#14532D]',
    },
    REJECTED: {
      labelEn: 'Rejected — Resubmission Allowed',
      labelFr: 'Refuse — Nouvelle soumission possible',
      cls: 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]',
    },
    MORE_INFORMATION_REQUIRED: {
      labelEn: 'More Information Required',
      labelFr: 'Informations complementaires requises',
      cls: 'border-[#B45309]/35 bg-[#FFFBEB] text-[#92400E]',
    },
    EXPIRED: {
      labelEn: 'Expired — Renewal Needed',
      labelFr: 'Expire — Renouvellement requis',
      cls: 'border-[#B45309]/30 bg-[#FFFBEB] text-[#92400E]',
    },
  };

  const info = meta[status];
  return (
    <div className={`rounded-xl border px-4 py-3 text-xs ${info.cls}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">
          {language === 'fr' ? info.labelFr : info.labelEn}
        </span>
        <span className="font-mono text-[11px] uppercase">{status}</span>
      </div>
      {feedback && (
        <p className="mt-1.5 leading-relaxed">
          <strong>{language === 'fr' ? 'Note de moderation :' : 'Reviewer feedback:'}</strong> {feedback}
        </p>
      )}
    </div>
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export function VerificationCentre({
  language,
  session,
  agencies,
  onOpenAuth,
}: {
  language: SupportedLanguage;
  session: Session | null;
  agencies: AgencyMembershipOption[];
  onOpenAuth: () => void;
}) {
  const t = getTranslations(language);
  const [tab, setTab] = useState<'identity' | 'agency' | 'retention'>('identity');
  const [countryCode, setCountryCode] = useState('CM');
  const [rules, setRules] = useState<CountryVerificationRule[]>([]);
  const [retentionPolicies, setRetentionPolicies] = useState<DataRetentionPolicyRecord[]>([]);
  const [identityApp, setIdentityApp] = useState<IdentityVerificationRecord | null>(null);
  const [profileStatus, setProfileStatus] = useState<string>('unverified');
  const [loading, setLoading] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Identity form state
  const [legalName, setLegalName] = useState('');
  const [docType, setDocType] = useState<IdentityDocumentType>('national_id');
  const [docLast4, setDocLast4] = useState('');
  const [applicantNotes, setApplicantNotes] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Agency verification state
  const manageableAgencies = agencies.filter((a) => a.canAssignAgents);
  const [selectedAgencyId, setSelectedAgencyId] = useState(manageableAgencies[0]?.id ?? '');
  const [agencyApp, setAgencyApp] = useState<AgencyVerificationRecord | null>(null);
  const [regBusinessName, setRegBusinessName] = useState('');
  const [agencyDisplayName, setAgencyDisplayName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [taxId, setTaxId] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [officialEmail, setOfficialEmail] = useState('');
  const [officialPhone, setOfficialPhone] = useState('+237');
  const [repName, setRepName] = useState('');
  const [repRole, setRepRole] = useState('Managing Director');
  const [agencyDocType, setAgencyDocType] = useState('rccm_certificate');

  const loadRules = useCallback(async (cc: string) => {
    const res = await fetch(`/api/trust/verification-rules?countryCode=${encodeURIComponent(cc)}`);
    if (res.ok) {
      const json = await res.json();
      setRules(json.rules ?? []);
      setRetentionPolicies(json.retentionSummary ?? []);
    }
  }, []);

  const loadIdentity = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/trust/identity/me', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setProfileStatus(json.profileVerificationStatus ?? 'unverified');
        if (json.application) {
          const app = json.application as IdentityVerificationRecord;
          setIdentityApp(app);
          setLegalName(app.legalName);
          setDocType(app.documentType);
          setDocLast4(app.documentLast4 ?? '');
          setCountryCode(app.countryCode);
          setApplicantNotes(app.applicantNotes ?? '');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  const loadAgencyVerification = useCallback(async () => {
    if (!session?.access_token || !selectedAgencyId) return;
    const res = await fetch(`/api/trust/agency/${selectedAgencyId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      if (json.application) {
        const app = json.application as AgencyVerificationRecord;
        setAgencyApp(app);
        setRegBusinessName(app.registeredBusinessName);
        setAgencyDisplayName(app.displayName);
        setRegNumber(app.registrationNumber);
        setTaxId(app.taxIdentifier ?? '');
        setBusinessAddress(app.businessAddress);
        setOfficialEmail(app.officialEmail);
        setOfficialPhone(app.officialPhone);
        setRepName(app.authorizedRepresentativeName);
        setRepRole(app.authorizedRepresentativeRole);
      } else if (json.agency) {
        setAgencyApp(null);
        setRegBusinessName(json.agency.name ?? '');
        setAgencyDisplayName(json.agency.display_name || json.agency.name || '');
        setRegNumber(json.agency.registration_number ?? '');
        setTaxId(json.agency.tax_identifier ?? '');
        setBusinessAddress(json.agency.address_line ?? '');
        setOfficialEmail(json.agency.email ?? '');
        setOfficialPhone(json.agency.phone_number ?? '+237');
      }
    }
  }, [selectedAgencyId, session?.access_token]);

  useEffect(() => {
    loadRules(countryCode);
  }, [countryCode, loadRules]);

  useEffect(() => {
    loadIdentity();
  }, [loadIdentity]);

  useEffect(() => {
    if (manageableAgencies.length > 0 && !selectedAgencyId) {
      setSelectedAgencyId(manageableAgencies[0].id);
    }
  }, [manageableAgencies, selectedAgencyId]);

  useEffect(() => {
    if (tab === 'agency' && selectedAgencyId) {
      loadAgencyVerification();
    }
  }, [tab, selectedAgencyId, loadAgencyVerification]);

  if (!session) {
    return (
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-8 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-[#14532D]" />
        <h3 className="mt-3 font-display text-xl font-bold text-[#141A17]">
          {t.trust.verificationCentreTitle}
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4B5750]">
          {t.trust.verificationCentreSubtitle}
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 rounded-xl bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
        >
          {t.auth.signInCta}
        </button>
      </div>
    );
  }

  const handleSubmitIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/trust/identity/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          countryCode,
          issuingCountryCode: countryCode,
          legalName,
          documentType: docType,
          documentLast4: docLast4.trim(),
          applicantNotes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to submit verification.');
      setFeedbackMsg(
        language === 'fr'
          ? 'Demande de verification soumise. Televersez maintenant votre justificatif prive ci-dessous.'
          : 'Identity verification submitted. Upload your supporting private ID document below.',
      );
      await loadIdentity();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadPrivateDocument = async (
    targetType: 'identity' | 'agency',
    documentType: string,
    documentLabel: string,
    file: File,
  ) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    setUploadingDoc(true);
    try {
      const base64 = await readFileAsBase64(file);
      const res = await fetch('/api/trust/documents/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          targetType,
          applicationId: targetType === 'identity' ? identityApp?.id : agencyApp?.id,
          agencyId: targetType === 'agency' ? selectedAgencyId : undefined,
          documentType,
          documentLabel,
          mimeType: file.type,
          fileSizeBytes: file.size,
          fileBase64: base64,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Document upload failed.');
      setFeedbackMsg(
        language === 'fr'
          ? 'Document televerse dans le coffre prive (acces administrateur journalise).'
          : 'Document stored in private verification storage with access audit logging.',
      );
      if (targetType === 'identity') await loadIdentity();
      else await loadAgencyVerification();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgencyId) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/trust/agency/${selectedAgencyId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          registeredBusinessName: regBusinessName,
          displayName: agencyDisplayName,
          registrationNumber: regNumber,
          taxIdentifier: taxId,
          countryCode,
          businessAddress,
          officialEmail,
          officialPhone,
          authorizedRepresentativeName: repName,
          authorizedRepresentativeRole: repRole,
          applicantNotes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Agency verification submission failed.');
      setFeedbackMsg(
        language === 'fr'
          ? 'Dossier de verification d’agence soumis pour examen administrateur.'
          : 'Agency verification submitted for Trust & Safety review.',
      );
      await loadAgencyVerification();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentIdentityRule = rules.find((r) => r.verificationScope === 'individual');
  const currentAgencyRule = rules.find((r) => r.verificationScope === 'agency');

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#141A17]">
              {t.trust.verificationCentreTitle}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-[#4B5750]">
              {t.trust.verificationCentreSubtitle}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#4B5750]">
            <Lock className="h-4 w-4 text-[#14532D]" />
            <span>
              {language === 'fr' ? 'Stockage prive chiffre' : 'Private non-public storage'} ·{' '}
              <strong className="font-mono">{profileStatus}</strong>
            </span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-b border-[#E2E4DF] pb-3">
          <button
            type="button"
            onClick={() => setTab('identity')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'identity'
                ? 'bg-[#14532D] text-white'
                : 'border border-[#E2E4DF] bg-white text-[#4B5750] hover:text-[#141A17]'
            }`}
          >
            {t.trust.identityTab}
          </button>
          <button
            type="button"
            onClick={() => setTab('agency')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'agency'
                ? 'bg-[#14532D] text-white'
                : 'border border-[#E2E4DF] bg-white text-[#4B5750] hover:text-[#141A17]'
            }`}
          >
            {t.trust.agencyTab}
          </button>
          <button
            type="button"
            onClick={() => setTab('retention')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'retention'
                ? 'bg-[#14532D] text-white'
                : 'border border-[#E2E4DF] bg-white text-[#4B5750] hover:text-[#141A17]'
            }`}
          >
            {t.trust.retentionTab}
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {feedbackMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#14532D]/30 bg-[#EAF3EF] px-4 py-2.5 text-xs text-[#14532D]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {tab === 'identity' && (
          <div className="mt-5 grid gap-6 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-3">
              <StatusBanner
                status={identityApp?.workflowStatus ?? 'NOT_SUBMITTED'}
                feedback={identityApp?.adminFeedback}
                language={language}
              />

              <form onSubmit={handleSubmitIdentity} className="space-y-4 rounded-xl border border-[#E2E4DF] p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr' ? 'Pays d’emission' : 'Issuing Country'}
                    </label>
                    <select
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                    >
                      {SUPPORTED_COUNTRIES.map((c) => (
                        <option key={c.isoCode} value={c.isoCode}>
                          {language === 'fr' ? c.nameFr : c.nameEn} ({c.isoCode})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr' ? 'Type de document' : 'Document Type'}
                    </label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as IdentityDocumentType)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
                    >
                      <option value="national_id">National ID / CNI</option>
                      <option value="passport">Passport</option>
                      <option value="drivers_license">Driver&apos;s License</option>
                      <option value="resident_permit">Resident Permit / Recipisse</option>
                      <option value="gov_id">Government ID</option>
                      <option value="other">Other Official ID</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr' ? 'Nom legal complet' : 'Full Legal Name (as on ID)'}
                    </label>
                    <input
                      type="text"
                      required
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="Jean-Paul Mbarga"
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr'
                        ? '4 derniers caracteres (optionnel)'
                        : 'Last 4 characters only (optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={docLast4}
                      onChange={(e) => setDocLast4(e.target.value)}
                      placeholder="4821"
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#141A17]">
                    {language === 'fr' ? 'Notes pour le verificateur' : 'Notes for Trust Reviewer (optional)'}
                  </label>
                  <textarea
                    rows={2}
                    value={applicantNotes}
                    onChange={(e) => setApplicantNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || loading || identityApp?.workflowStatus === 'VERIFIED'}
                  className="rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                >
                  {submitting
                    ? language === 'fr'
                      ? 'Envoi...'
                      : 'Submitting...'
                    : identityApp
                      ? language === 'fr'
                        ? 'Mettre a jour la demande'
                        : 'Update Identity Application'
                      : language === 'fr'
                        ? 'Soumettre la verification'
                        : 'Submit Identity Verification'}
                </button>
              </form>
            </div>

            <div className="space-y-4 lg:col-span-2">
              <div className="rounded-xl border border-[#E2E4DF] bg-[#FBFBF9] p-4">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#14532D]">
                  {language === 'fr' ? 'Exigences par pays' : 'Country Document Guidance'} ({countryCode})
                </h4>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4B5750]">
                  {language === 'fr' ? currentIdentityRule?.guidanceFr : currentIdentityRule?.guidanceEn}
                </p>
                {currentIdentityRule && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {currentIdentityRule.requiredDocuments.map((d) => (
                      <span
                        key={d}
                        className="rounded border border-[#D8D4CA] bg-white px-2 py-0.5 font-mono text-[10px] text-[#2D3832]"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#E2E4DF] p-4">
                <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#141A17]">
                  <Upload className="h-3.5 w-3.5 text-[#14532D]" />
                  {language === 'fr' ? 'Televerser un document prive' : 'Upload Private ID Document'}
                </h4>
                <p className="mt-1 text-[11px] text-[#4B5750]">
                  PDF, JPEG, PNG or WEBP · max 10 MB · never visible publicly.
                </p>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  disabled={uploadingDoc}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleUploadPrivateDocument('identity', docType, file.name, file);
                    }
                  }}
                  className="mt-2.5 block w-full text-xs text-[#4B5750] file:mr-3 file:rounded-lg file:border-0 file:bg-[#14532D] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                />

                {identityApp && identityApp.documents.length > 0 && (
                  <ul className="mt-3 space-y-2 border-t border-[#E2E4DF] pt-3">
                    {identityApp.documents.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#F7F7F5] px-3 py-2 text-[11px]"
                      >
                        <span className="flex items-center gap-1.5 truncate font-medium text-[#141A17]">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
                          {doc.documentLabel}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] uppercase text-[#4B5750]">
                          {doc.reviewStatus}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'agency' && (
          <div className="mt-5 space-y-4">
            {manageableAgencies.length === 0 ? (
              <div className="rounded-xl border border-[#E2E4DF] bg-[#FBFBF9] p-6 text-sm text-[#4B5750]">
                <Building2 className="mb-2 h-6 w-6 text-[#14532D]" />
                {language === 'fr'
                  ? 'Vous ne gerez actuellement aucune agence immobiliere. La verification d’agence est separee de la verification individuelle.'
                  : 'You do not manage an active real-estate agency on this account yet. Agency verification is independent from individual identity verification.'}
              </div>
            ) : (
              <div className="grid gap-6 lg:grid-cols-5">
                <div className="space-y-4 lg:col-span-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr' ? 'Selectionner une agence' : 'Select Agency'}
                    </label>
                    <select
                      value={selectedAgencyId}
                      onChange={(e) => setSelectedAgencyId(e.target.value)}
                      className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold"
                    >
                      {manageableAgencies.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.memberRole})
                        </option>
                      ))}
                    </select>
                  </div>

                  <StatusBanner
                    status={agencyApp?.workflowStatus ?? 'NOT_SUBMITTED'}
                    feedback={agencyApp?.adminFeedback}
                    language={language}
                  />

                  <form onSubmit={handleSubmitAgency} className="space-y-3 rounded-xl border border-[#E2E4DF] p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Registered Business Name</label>
                        <input
                          required
                          value={regBusinessName}
                          onChange={(e) => setRegBusinessName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Public Display Name</label>
                        <input
                          required
                          value={agencyDisplayName}
                          onChange={(e) => setAgencyDisplayName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">
                          Registration Number (e.g. RCCM)
                        </label>
                        <input
                          required
                          value={regNumber}
                          onChange={(e) => setRegNumber(e.target.value)}
                          placeholder="RC/YAO/2026/B/1234"
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Tax ID / NIU (optional)</label>
                        <input
                          value={taxId}
                          onChange={(e) => setTaxId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-[#141A17]">Business Address</label>
                      <input
                        required
                        value={businessAddress}
                        onChange={(e) => setBusinessAddress(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                      />
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Official Email</label>
                        <input
                          type="email"
                          required
                          value={officialEmail}
                          onChange={(e) => setOfficialEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Official Phone (+237...)</label>
                        <input
                          required
                          value={officialPhone}
                          onChange={(e) => setOfficialPhone(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Authorized Representative</label>
                        <input
                          required
                          value={repName}
                          onChange={(e) => setRepName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[#141A17]">Representative Role</label>
                        <input
                          required
                          value={repRole}
                          onChange={(e) => setRepRole(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || agencyApp?.workflowStatus === 'VERIFIED'}
                      className="rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                    >
                      {submitting ? 'Submitting...' : 'Submit Agency Verification'}
                    </button>
                  </form>
                </div>

                <div className="space-y-4 lg:col-span-2">
                  <div className="rounded-xl border border-[#E2E4DF] bg-[#FBFBF9] p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-[#14532D]">
                      Agency Documentation ({countryCode})
                    </h4>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#4B5750]">
                      {language === 'fr' ? currentAgencyRule?.guidanceFr : currentAgencyRule?.guidanceEn}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#E2E4DF] p-4">
                    <label className="text-xs font-semibold text-[#141A17]">Corporate Document Type</label>
                    <select
                      value={agencyDocType}
                      onChange={(e) => setAgencyDocType(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E2E4DF] px-3 py-2 text-xs"
                    >
                      <option value="rccm_certificate">RCCM / Trade Register Certificate</option>
                      <option value="niu_tax_card">NIU Taxpayer Card</option>
                      <option value="authorized_rep_id">Authorized Representative ID</option>
                      <option value="agency_mandate_letter">Agency Mandate Letter</option>
                    </select>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={uploadingDoc}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleUploadPrivateDocument('agency', agencyDocType, file.name, file);
                        }
                      }}
                      className="mt-3 block w-full text-xs text-[#4B5750] file:mr-3 file:rounded-lg file:border-0 file:bg-[#14532D] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                    />
                    {agencyApp && agencyApp.documents.length > 0 && (
                      <ul className="mt-3 space-y-2 border-t border-[#E2E4DF] pt-3">
                        {agencyApp.documents.map((doc) => (
                          <li
                            key={doc.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[#F7F7F5] px-3 py-2 text-[11px]"
                          >
                            <span className="truncate font-medium text-[#141A17]">{doc.documentLabel}</span>
                            <span className="font-mono text-[10px] uppercase text-[#4B5750]">
                              {doc.reviewStatus}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'retention' && (
          <div className="mt-5 space-y-3">
            <div className="rounded-xl border border-[#E2E4DF] bg-[#FBFBF9] p-4 text-xs leading-relaxed text-[#4B5750]">
              <strong className="text-[#141A17]">
                {language === 'fr' ? 'Confidentialite & Journalisation :' : 'Privacy & Access Audit Rules:'}
              </strong>{' '}
              Identity and agency verification documents are stored in private non-public storage buckets. Only the
              uploader and authorized administrators can generate short-lived signed links, and every administrator
              view is recorded with actor and timestamp. Public listings and notifications never display ID numbers or
              document images.
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {retentionPolicies.map((pol) => (
                <div key={pol.id} className="rounded-xl border border-[#E2E4DF] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#141A17]">
                      {language === 'fr' ? pol.labelFr : pol.labelEn}
                    </h4>
                    <span className="flex items-center gap-1 rounded bg-[#F7F7F5] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#14532D]">
                      <Clock className="h-3 w-3" />
                      {pol.retentionDays}d
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#4B5750]">
                    {language === 'fr' ? pol.descriptionFr : pol.descriptionEn}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
