import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Building2, Calendar, Flag, Home, MessageSquare, ShieldAlert, Star, UserCheck, X } from 'lucide-react';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import type { CurrencyCode, SupportedLanguage } from '../../shared/types/domain';
import type { PublicReputationProfile } from '../../shared/types/trust';
import { ReviewsSection } from './ReviewsSection';
import { TrustBadgeBar } from './TrustBadgeBar';

export function ReputationProfileModal({
  targetType,
  targetId,
  language,
  session,
  onClose,
  onOpenAuth,
  onStartMessage,
}: {
  targetType: 'owner' | 'agency';
  targetId: string;
  language: SupportedLanguage;
  session: Session | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onStartMessage?: () => void;
}) {
  const t = getTranslations(language);
  const [profile, setProfile] = useState<PublicReputationProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<
    'suspicious_seller' | 'fake_agency' | 'suspected_scam' | 'abusive_behavior' | 'other'
  >(targetType === 'agency' ? 'fake_agency' : 'suspicious_seller');
  const [reportDetails, setReportDetails] = useState('');
  const [reportMsg, setReportMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/trust/reputation/${targetType}/${targetId}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled) return;
        if (!ok || !d.reputation) {
          setError(d.error || 'Unable to load reputation profile.');
        } else {
          setProfile(d.reputation);
        }
      })
      .catch(() => {
        if (!cancelled) setError('Unable to load reputation profile.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, targetType]);

  const handleSubmitProfileReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    const res = await fetch('/api/trust/reports', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        entityType: targetType === 'agency' ? 'agency' : 'profile',
        entityId: targetId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setReportMsg(json.error || 'Unable to submit report.');
      return;
    }
    setReportOpen(false);
    setReportDetails('');
    setReportMsg(json.confidentialReporterNotice || 'Report submitted confidentially.');
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E2E4DF] bg-[#F7F7F5] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E2E4DF] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#14532D] text-white">
              {targetType === 'agency' ? (
                <Building2 className="h-6 w-6" />
              ) : (
                <UserCheck className="h-6 w-6" />
              )}
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {profile?.displayName ?? t.trust.reputationProfileCta}
              </h3>
              {profile && (
                <p className="mt-0.5 flex items-center gap-2 text-xs text-[#4B5750]">
                  <Calendar className="h-3.5 w-3.5" />
                  Member since {new Date(profile.memberSince).toLocaleDateString()} ·{' '}
                  <span className="font-mono tabular-nums">{profile.activeListingsCount}</span> active listings
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E2E4DF] bg-white p-1.5 text-[#4B5750] hover:text-[#141A17]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && <p className="py-8 text-center text-sm text-[#4B5750]">Loading reputation profile...</p>}
        {error && (
          <p className="mt-4 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
            {error}
          </p>
        )}

        {profile && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TrustBadgeBar badges={profile.trustBadges} language={language} />
                <div className="flex items-center gap-2">
                  {profile.averageRating !== null ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFFBEB] px-2.5 py-1 text-xs font-bold text-[#92400E] tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-[#D97706] text-[#D97706]" />
                      {profile.averageRating.toFixed(1)} ({profile.reviewsCount})
                    </span>
                  ) : (
                    <span className="text-xs text-[#4B5750]">{t.trust.noReviewsYet}</span>
                  )}
                  {onStartMessage && !(targetType === 'owner' && session?.user?.id === targetId) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!session) {
                          onOpenAuth();
                          return;
                        }
                        onStartMessage();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0F4224]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>{t.communication.messagesTab}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2]"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {t.trust.reportUserOrAgency}
                  </button>
                </div>
              </div>

              {reportMsg && (
                <p className="mt-3 rounded-lg bg-[#EAF3EF] px-3 py-2 text-xs text-[#14532D]">{reportMsg}</p>
              )}

              {reportOpen && (
                <form onSubmit={handleSubmitProfileReport} className="mt-3 space-y-2 rounded-xl border border-[#B91C1C]/25 bg-[#FEF2F2] p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#991B1B]">
                    <ShieldAlert className="h-4 w-4" /> Confidential Safety Report
                  </p>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                    className="w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="suspicious_seller">Suspicious seller behaviour</option>
                    <option value="fake_agency">Fake or unauthorized agency claim</option>
                    <option value="suspected_scam">Suspected advance-fee scam</option>
                    <option value="abusive_behavior">Harassment or abusive conduct</option>
                    <option value="other">Other Trust & Safety issue</option>
                  </select>
                  <textarea
                    rows={2}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Provide details (your identity stays strictly private)..."
                    className="w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#991B1B] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Submit Confidential Report
                  </button>
                </form>
              )}
            </div>

            {profile.activeListings.length > 0 && (
              <div className="rounded-xl border border-[#E2E4DF] bg-white p-4">
                <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#4B5750]">
                  <Home className="h-3.5 w-3.5 text-[#14532D]" />
                  Active Approved Listings ({profile.activeListingsCount})
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  {profile.activeListings.map((item) => (
                    <div key={item.id} className="flex items-center gap-3 rounded-lg border border-[#E2E4DF] p-2.5">
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt={item.title}
                          className="h-14 w-16 shrink-0 rounded-md object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded-md bg-[#EFEFEA] text-xs text-[#4B5750]">
                          RENTCAM
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#141A17]">{item.title}</p>
                        <p className="text-[11px] text-[#4B5750]">{item.cityName}</p>
                        <p className="font-mono text-xs font-bold tabular-nums text-[#14532D]">
                          {formatMinorUnitsMoney(item.priceMinorUnits, item.currency as CurrencyCode, language)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <ReviewsSection
              language={language}
              session={session}
              ownerUserId={targetType === 'owner' ? targetId : undefined}
              agencyId={targetType === 'agency' ? targetId : undefined}
              onOpenAuth={onOpenAuth}
            />
          </div>
        )}
      </div>
    </div>
  );
}
