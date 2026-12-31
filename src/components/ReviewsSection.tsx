import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { CheckCircle2, Edit3, Flag, MessageSquare, ShieldAlert, Star } from 'lucide-react';
import { RentcamSkeletonList } from './brand/RentcamLoader';
import { getTranslations } from '../../shared/i18n/translations';
import type { SupportedLanguage } from '../../shared/types/domain';
import type { ReviewEligibilityOption, ReviewRecord } from '../../shared/types/trust';

function StarRow({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-[#D97706]" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3.5 w-3.5 ${n <= Math.round(rating) ? 'fill-[#D97706] text-[#D97706]' : 'text-[#D8D4CA]'}`}
        />
      ))}
    </span>
  );
}

export function ReviewsSection({
  language,
  session,
  propertyId,
  guesthouseId,
  ownerUserId,
  agencyId,
  onOpenAuth,
}: {
  language: SupportedLanguage;
  session: Session | null;
  propertyId?: string;
  guesthouseId?: string;
  ownerUserId?: string;
  agencyId?: string;
  onOpenAuth?: () => void;
}) {
  const t = getTranslations(language);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [reviewsCount, setReviewsCount] = useState(0);
  const [breakdown, setBreakdown] = useState<{
    communication: number | null;
    accuracy: number | null;
    professionalism: number | null;
    responsiveness: number | null;
  }>({ communication: null, accuracy: null, professionalism: null, responsiveness: null });
  const [eligibilities, setEligibilities] = useState<ReviewEligibilityOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [selectedRef, setSelectedRef] = useState('');
  const [rating, setRating] = useState(5);
  const [commRating, setCommRating] = useState(5);
  const [accRating, setAccRating] = useState(5);
  const [profRating, setProfRating] = useState(5);
  const [respRating, setRespRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit / Reply / Report state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editComment, setEditComment] = useState('');
  const [editRating, setEditRating] = useState(5);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportNote, setReportNote] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (propertyId) qs.set('propertyId', propertyId);
      if (guesthouseId) qs.set('guesthouseId', guesthouseId);
      if (ownerUserId) qs.set('ownerUserId', ownerUserId);
      if (agencyId) qs.set('agencyId', agencyId);

      const headers: HeadersInit = session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {};

      const [revRes, eligRes] = await Promise.all([
        fetch(`/api/trust/reviews?${qs.toString()}`, { headers }),
        session?.access_token
          ? fetch(`/api/trust/reviews/eligibility?${qs.toString()}`, { headers })
          : Promise.resolve(null),
      ]);

      if (revRes.ok) {
        const j = await revRes.json();
        setReviews(j.reviews ?? []);
        setAverageRating(j.averageRating ?? null);
        setReviewsCount(j.reviewsCount ?? 0);
        if (j.breakdown) setBreakdown(j.breakdown);
      }

      if (eligRes && eligRes.ok) {
        const ej = await eligRes.json();
        const opts: ReviewEligibilityOption[] = (ej.options ?? []).filter(
          (o: ReviewEligibilityOption) => !o.alreadyReviewed,
        );
        setEligibilities(opts);
        if (opts[0] && !selectedRef) setSelectedRef(opts[0].eligibilityReferenceId);
      } else {
        setEligibilities([]);
      }
    } finally {
      setLoading(false);
    }
  }, [agencyId, guesthouseId, ownerUserId, propertyId, selectedRef, session?.access_token]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = eligibilities.find((o) => o.eligibilityReferenceId === selectedRef);
    if (!chosen || !session?.access_token) return;
    setSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/trust/reviews', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          targetType: chosen.targetType,
          propertyId: chosen.propertyId,
          guesthouseId: chosen.guesthouseId,
          targetUserId: chosen.targetUserId,
          agencyId: chosen.agencyId,
          reservationId: chosen.reservationId,
          eligibilityType: chosen.eligibilityType,
          eligibilityReferenceId: chosen.eligibilityReferenceId,
          rating,
          communicationRating: commRating,
          accuracyRating: accRating,
          professionalismRating: profRating,
          responsivenessRating: respRating,
          title: title.trim() || undefined,
          comment: comment.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not submit review.');
      setTitle('');
      setComment('');
      setFeedback(
        json.moderationStatus === 'flagged'
          ? 'Review submitted and queued for Trust & Safety spam inspection.'
          : 'Verified review published.',
      );
      await loadReviews();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (reviewId: string) => {
    if (!session?.access_token) return;
    setErrorMsg(null);
    const res = await fetch(`/api/trust/reviews/${reviewId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ rating: editRating, comment: editComment }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(json.error || 'Unable to edit review.');
      return;
    }
    setEditingId(null);
    setFeedback('Review updated within edit window.');
    loadReviews();
  };

  const handleSendResponse = async (reviewId: string) => {
    if (!session?.access_token || !replyBody.trim()) return;
    setErrorMsg(null);
    const res = await fetch(`/api/trust/reviews/${reviewId}/response`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ body: replyBody.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(json.error || 'Unable to post response.');
      return;
    }
    setReplyingId(null);
    setReplyBody('');
    setFeedback('Public response published.');
    loadReviews();
  };

  const handleReportReview = async (reviewId: string) => {
    if (!session?.access_token) {
      onOpenAuth?.();
      return;
    }
    const res = await fetch('/api/trust/reports', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        entityType: 'review',
        entityId: reviewId,
        reason: 'fake_review',
        details: reportNote.trim() || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(json.error || 'Unable to submit report.');
      return;
    }
    setReportingId(null);
    setReportNote('');
    setFeedback('Confidential review report sent to Trust & Safety.');
  };

  return (
    <section className="rounded-xl border border-[#E2E4DF] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-display text-sm font-bold text-[#141A17]">{t.trust.reviewsTitle}</h4>
          <p className="text-[11px] text-[#4B5750]">
            {language === 'fr'
              ? 'Reserves aux sejours termines et transactions verifiees uniquement.'
              : 'Restricted strictly to completed stays and verified interactions — never fabricated.'}
          </p>
        </div>

        <div className="text-right">
          {averageRating !== null ? (
            <div className="flex items-center gap-2">
              <StarRow rating={averageRating} />
              <span className="font-mono text-sm font-bold tabular-nums text-[#141A17]">
                {averageRating.toFixed(1)}
              </span>
              <span className="text-xs text-[#4B5750] tabular-nums">({reviewsCount})</span>
            </div>
          ) : (
            <span className="text-xs font-medium text-[#4B5750]">{t.trust.noReviewsYet}</span>
          )}
        </div>
      </div>

      {reviewsCount > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-[#F7F7F5] p-2.5 text-[11px] sm:grid-cols-4">
          {(['communication', 'accuracy', 'professionalism', 'responsiveness'] as const).map((k) => (
            <div key={k} className="flex items-center justify-between gap-2">
              <span className="capitalize text-[#4B5750]">{k}</span>
              <span className="font-mono font-semibold tabular-nums text-[#141A17]">
                {breakdown[k] !== null ? `${breakdown[k]!.toFixed(1)}/5` : '—'}
              </span>
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <p className="mt-3 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          {errorMsg}
        </p>
      )}
      {feedback && (
        <p className="mt-3 rounded-lg border border-[#14532D]/30 bg-[#EAF3EF] px-3 py-2 text-xs text-[#14532D]">
          {feedback}
        </p>
      )}

      {eligibilities.length > 0 && (
        <form onSubmit={handleSubmitReview} className="mt-4 space-y-3 rounded-xl border border-[#D8D4CA] bg-[#FBFBF9] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#14532D]">{t.trust.writeReviewCta}</span>
            <select
              value={selectedRef}
              onChange={(e) => setSelectedRef(e.target.value)}
              className="rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1 text-xs"
            >
              {eligibilities.map((opt) => (
                <option key={opt.eligibilityReferenceId} value={opt.eligibilityReferenceId}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-5">
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Overall</span>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rounded border border-[#E2E4DF] bg-white px-2 py-1 font-mono"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n} ★</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span>Communication</span>
              <select value={commRating} onChange={(e) => setCommRating(Number(e.target.value))} className="rounded border border-[#E2E4DF] bg-white px-2 py-1 font-mono">
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span>Accuracy</span>
              <select value={accRating} onChange={(e) => setAccRating(Number(e.target.value))} className="rounded border border-[#E2E4DF] bg-white px-2 py-1 font-mono">
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span>Professionalism</span>
              <select value={profRating} onChange={(e) => setProfRating(Number(e.target.value))} className="rounded border border-[#E2E4DF] bg-white px-2 py-1 font-mono">
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span>Responsiveness</span>
              <select value={respRating} onChange={(e) => setRespRating(Number(e.target.value))} className="rounded border border-[#E2E4DF] bg-white px-2 py-1 font-mono">
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Headline (optional)"
            className="w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs"
          />
          <textarea
            required
            minLength={8}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share your honest experience..."
            className="w-full rounded-lg border border-[#E2E4DF] bg-white px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#14532D] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
          >
            {submitting ? 'Publishing...' : 'Publish Verified Review'}
          </button>
        </form>
      )}

      <div className="mt-4 space-y-3">
        {loading ? (
          <RentcamSkeletonList rows={2} />
        ) : reviews.length === 0 ? (
          <p className="rounded-lg bg-[#F7F7F5] px-3 py-2.5 text-xs text-[#4B5750]">
            {language === 'fr'
              ? 'Aucun avis verifie publie pour le moment.'
              : 'No verified reviews published yet. Only guests or buyers with completed verified interactions may submit feedback.'}
          </p>
        ) : (
          reviews.map((rev) => (
            <div key={rev.id} className="rounded-xl border border-[#E2E4DF] p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#141A17]">{rev.authorDisplayName}</span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#EAF3EF] px-1.5 py-0.5 text-[10px] font-medium text-[#14532D]">
                    <CheckCircle2 className="h-3 w-3" />
                    {rev.eligibilityType.replace(/_/g, ' ')}
                  </span>
                  {rev.editedAt && <span className="text-[10px] text-[#4B5750]">(Edited)</span>}
                </div>
                <div className="flex items-center gap-2">
                  <StarRow rating={rev.rating} />
                  <span className="text-[11px] text-[#4B5750] tabular-nums">
                    {new Date(rev.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>

              {editingId === rev.id ? (
                <div className="mt-2 space-y-2 rounded-lg bg-[#F7F7F5] p-2.5">
                  <select
                    value={editRating}
                    onChange={(e) => setEditRating(Number(e.target.value))}
                    className="rounded border border-[#E2E4DF] bg-white px-2 py-1 text-xs"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>{n} ★</option>
                    ))}
                  </select>
                  <textarea
                    rows={2}
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                    className="w-full rounded border border-[#E2E4DF] bg-white px-2 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(rev.id)}
                      className="rounded bg-[#14532D] px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded border border-[#E2E4DF] bg-white px-3 py-1 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {rev.title && <p className="mt-1.5 font-semibold text-[#141A17]">{rev.title}</p>}
                  {rev.comment && <p className="mt-1 leading-relaxed text-[#4B5750]">{rev.comment}</p>}
                </>
              )}

              {rev.response && (
                <div className="mt-2.5 rounded-lg border border-[#E2E4DF] bg-[#FBFBF9] p-2.5">
                  <p className="text-[11px] font-semibold text-[#14532D]">
                    Response from {rev.response.responderName}
                  </p>
                  <p className="mt-1 text-xs text-[#4B5750]">{rev.response.body}</p>
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#4B5750]">
                {rev.canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(rev.id);
                      setEditRating(rev.rating);
                      setEditComment(rev.comment ?? '');
                    }}
                    className="inline-flex items-center gap-1 font-medium text-[#14532D] hover:underline"
                  >
                    <Edit3 className="h-3 w-3" /> Edit review
                  </button>
                )}
                {rev.canRespond && !rev.response && (
                  <button
                    type="button"
                    onClick={() => setReplyingId(rev.id)}
                    className="inline-flex items-center gap-1 font-medium text-[#14532D] hover:underline"
                  >
                    <MessageSquare className="h-3 w-3" /> Post public response
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setReportingId((prev) => (prev === rev.id ? null : rev.id))}
                  className="inline-flex items-center gap-1 text-[#991B1B] hover:underline"
                >
                  <Flag className="h-3 w-3" /> Report review
                </button>
              </div>

              {replyingId === rev.id && (
                <div className="mt-2 space-y-2 rounded-lg bg-[#F7F7F5] p-2.5">
                  <textarea
                    rows={2}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Write one public response..."
                    className="w-full rounded border border-[#E2E4DF] bg-white px-2 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleSendResponse(rev.id)}
                      className="rounded bg-[#14532D] px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Publish Response
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyingId(null)}
                      className="rounded border border-[#E2E4DF] bg-white px-3 py-1 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {reportingId === rev.id && (
                <div className="mt-2 space-y-2 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] p-2.5">
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-[#991B1B]">
                    <ShieldAlert className="h-3.5 w-3.5" /> Confidential review report
                  </p>
                  <input
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder="Reason or details (fake review, harassment, spam)..."
                    className="w-full rounded border border-[#E2E4DF] bg-white px-2.5 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleReportReview(rev.id)}
                    className="rounded bg-[#991B1B] px-3 py-1 text-[11px] font-semibold text-white"
                  >
                    Submit Report
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
