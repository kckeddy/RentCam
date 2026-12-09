import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import {
  evaluateCancellationEligibility,
  getDoualaTodayDateString,
} from '../../shared/validation/guesthouse';
import type { SupportedLanguage } from '../../shared/types/domain';
import type { ReservationRecord, ReservationStatus } from '../../shared/types/guesthouse';

type GuestResTab = 'upcoming' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'all';

const STATUS_STYLES: Record<ReservationStatus, string> = {
  pending: 'bg-[#FEF3C7] text-[#92400E]',
  accepted: 'bg-[#E0F2FE] text-[#075985]',
  confirmed: 'bg-[#DCFCE7] text-[#166534]',
  completed: 'bg-[#F3F4F6] text-[#374151]',
  cancelled: 'bg-[#FEE2E2] text-[#991B1B]',
  rejected: 'bg-[#FEE2E2] text-[#991B1B]',
  expired: 'bg-[#F3F4F6] text-[#6B7280]',
  no_show: 'bg-[#FEE2E2] text-[#991B1B]',
};

export function GuestReservationsPanel({
  language,
  session,
  onOpenAuth,
  onBrowseGuesthouses,
  onMessageGuesthouse,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  onBrowseGuesthouses: () => void;
  onMessageGuesthouse?: (reservation: ReservationRecord) => void;
}) {
  const t = getTranslations(language);
  const todayStr = useMemo(() => getDoualaTodayDateString(), []);

  const [tab, setTab] = useState<GuestResTab>('upcoming');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ReservationRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const loadReservations = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/reservations/my', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load reservations.');
      setReservations(json.reservations ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reservations.');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    loadReservations();
  }, [loadReservations]);

  const filtered = useMemo(() => {
    return reservations.filter((r) => {
      if (tab === 'all') return true;
      if (tab === 'upcoming') {
        return ['pending', 'accepted', 'confirmed'].includes(r.status) && r.checkOutDate >= todayStr;
      }
      if (tab === 'pending') return r.status === 'pending' || r.status === 'accepted';
      if (tab === 'confirmed') return r.status === 'confirmed';
      if (tab === 'completed') return r.status === 'completed';
      if (tab === 'cancelled') {
        return ['cancelled', 'rejected', 'expired', 'no_show'].includes(r.status);
      }
      return true;
    });
  }, [reservations, tab, todayStr]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !session?.access_token) return;
    setCancelling(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/reservations/${cancelTarget.id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          reason: cancelReason.trim() || 'Cancelled by guest',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Cancellation failed.');
      setFeedback(`Reservation ${cancelTarget.bookingReference ?? ''} cancelled and room inventory released.`);
      setCancelTarget(null);
      setCancelReason('');
      loadReservations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setCancelling(false);
    }
  };

  if (!session) {
    return (
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center">
        <Calendar className="mx-auto h-10 w-10 text-[#0F3D2E]" />
        <h2 className="mt-3 font-display text-xl font-bold text-[#141A17]">
          {t.hospitality.myReservationsTitle}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4F5B54]">
          Sign in to view your reservation requests, track confirmations, and manage upcoming stays in Cameroon.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 rounded-lg bg-[#0F3D2E] px-5 py-2.5 text-xs font-semibold text-white"
        >
          {t.auth.signInCta}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-6">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            {t.hospitality.myReservationsTitle}
          </h2>
          <p className="mt-1 text-sm text-[#4F5B54]">{t.hospitality.myReservationsSubtitle}</p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadReservations}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] bg-white px-3.5 py-2 text-xs font-semibold text-[#141A17]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onBrowseGuesthouses}
            className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white"
          >
            {t.hospitality.sectionTitle}
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'upcoming', en: 'Upcoming', fr: 'A venir' },
            { id: 'pending', en: 'Pending / Accepted', fr: 'En attente' },
            { id: 'confirmed', en: 'Confirmed', fr: 'Confirmees' },
            { id: 'completed', en: 'Completed', fr: 'Terminees' },
            { id: 'cancelled', en: 'Cancelled / Expired', fr: 'Annulees / Expirees' },
            { id: 'all', en: 'All', fr: 'Toutes' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold ${
              tab === item.id
                ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                : 'border-[#E2DFD7] bg-white text-[#4F5B54]'
            }`}
          >
            {language === 'fr' ? item.fr : item.en}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-[#86EFAC] bg-[#F0FDF4] p-3.5 text-xs text-[#166534]">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-sm text-[#4F5B54]">
          Loading your reservations...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center">
          <p className="font-display text-base font-bold text-[#141A17]">No reservations in this view</p>
          <p className="mt-1 text-xs text-[#4F5B54]">
            Browse approved guesthouses and short-stay apartments to request a stay.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((r) => {
            const elig = evaluateCancellationEligibility({
              status: r.status,
              checkInDate: r.checkInDate,
              policy: r.cancellationPolicySnapshot,
            });
            return (
              <div
                key={r.id}
                className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#0F3D2E]">
                        {r.bookingReference || r.id.slice(0, 8)}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${STATUS_STYLES[r.status]}`}
                      >
                        {r.status}
                      </span>
                      <span className="font-mono text-[11px] text-[#78837C]">
                        Phase 4 · Payment not yet collected
                      </span>
                    </div>
                    <h3 className="mt-1 font-display text-lg font-bold text-[#141A17]">
                      {r.guesthouseName} — {r.roomTypeName}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#4F5B54]">
                      <MapPin className="h-3.5 w-3.5 text-[#0F3D2E]" />
                      <span>
                        {r.guesthouseNeighbourhood ? `${r.guesthouseNeighbourhood}, ` : ''}
                        {r.guesthouseCity}
                      </span>
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-lg font-bold tabular-nums text-[#0F3D2E]">
                      {formatMinorUnitsMoney(r.totalMinorUnits, r.currency, language)}
                    </p>
                    <p className="font-mono text-xs text-[#4F5B54]">
                      {r.checkInDate} → {r.checkOutDate} · {r.nightsCount} night(s)
                    </p>
                    <p className="text-[11px] text-[#78837C]">
                      {r.roomsRequested} room(s) · {r.adultsCount} adult(s), {r.childrenCount} child(ren)
                    </p>
                  </div>
                </div>

                {(r.operatorContactPhone || r.operatorContactEmail) && (
                  <div className="flex flex-wrap items-center gap-4 border-t border-[#E2DFD7] pt-3 text-xs text-[#4F5B54]">
                    <span className="font-semibold text-[#141A17]">Guesthouse Contact:</span>
                    {r.operatorContactPhone && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="h-3 w-3 text-[#0F3D2E]" />
                        {r.operatorContactPhone}
                      </span>
                    )}
                    {r.operatorContactEmail && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3 text-[#0F3D2E]" />
                        {r.operatorContactEmail}
                      </span>
                    )}
                  </div>
                )}

                {r.rejectionReason && (
                  <p className="rounded-lg bg-[#FEF2F2] p-2.5 text-xs text-[#B91C1C]">
                    Operator note: {r.rejectionReason}
                  </p>
                )}
                {r.cancellationReason && (
                  <p className="rounded-lg bg-[#F7F6F2] p-2.5 text-xs text-[#4F5B54]">
                    Cancellation reason: {r.cancellationReason}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DFD7] pt-3">
                  <div className="text-[11px] text-[#78837C]">
                    {r.holdExpiresAt && (r.status === 'pending' || r.status === 'accepted') && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3" />
                        Hold expires: {new Date(r.holdExpiresAt).toLocaleString()}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onMessageGuesthouse && (
                      <button
                        type="button"
                        onClick={() => onMessageGuesthouse(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D2E]/35 bg-[#EEF5F1] px-3.5 py-1.5 text-xs font-semibold text-[#0F3D2E] hover:bg-[#E0EFE8]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{language === 'fr' ? 'Contacter l’hote' : 'Message Host'}</span>
                      </button>
                    )}

                    {elig.canCancel && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t.hospitality.cancelBookingAction}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cancellation Confirmation Dialog */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-[#141A17]">
              Cancel Reservation {cancelTarget.bookingReference}
            </h3>
            <p className="text-xs leading-relaxed text-[#4F5B54]">
              {evaluateCancellationEligibility({
                status: cancelTarget.status,
                checkInDate: cancelTarget.checkInDate,
                policy: cancelTarget.cancellationPolicySnapshot,
              }).withinFreeWindow
                ? 'This cancellation is within the free cancellation window.'
                : 'Notice: This request may fall outside the free cancellation cutoff in the guesthouse policy.'}
            </p>
            <label className="block text-xs font-medium text-[#4F5B54]">
              Reason for cancellation (optional)
              <textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-[#E2DFD7] px-4 py-2 text-xs font-semibold text-[#141A17]"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancel}
                className="rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
