import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Hotel,
  ImagePlus,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import {
  addDaysToDateOnly,
  getDoualaTodayDateString,
} from '../../shared/validation/guesthouse';
import { webSupabase } from '../lib/supabase';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  CancellationPolicyType,
  GuesthouseSummary,
  MaintenanceBlockReason,
  ReservationRecord,
  RoomAvailabilityDay,
  RoomCategorySlug,
  RoomMaintenanceBlock,
  RoomTypeRecord,
} from '../../shared/types/guesthouse';

type OperatorSubTab = 'rooms' | 'calendar' | 'reservations' | 'policies';

export function OperatorGuesthouseManager({
  language,
  session,
}: {
  language: SupportedLanguage;
  session: Session | null;
}) {
  const t = getTranslations(language);
  const todayStr = useMemo(() => getDoualaTodayDateString(), []);

  const [subTab, setSubTab] = useState<OperatorSubTab>('rooms');
  const [guesthouses, setGuesthouses] = useState<GuesthouseSummary[]>([]);
  const [selectedGhId, setSelectedGhId] = useState<string>('');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [calendarViewMode, setCalendarViewMode] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [calendarStart, setCalendarStart] = useState(todayStr);
  const [calendarsByRt, setCalendarsByRt] = useState<Record<string, RoomAvailabilityDay[]>>({});
  const [blocks, setBlocks] = useState<RoomMaintenanceBlock[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Room Category Form
  const [editingRtId, setEditingRtId] = useState<string | null>(null);
  const [rtName, setRtName] = useState('');
  const [rtDesc, setRtDesc] = useState('');
  const [rtCategory, setRtCategory] = useState<RoomCategorySlug>('deluxe');
  const [rtRate, setRtRate] = useState('35000');
  const [rtWeekendRate, setRtWeekendRate] = useState('');
  const [rtAdults, setRtAdults] = useState('2');
  const [rtChildren, setRtChildren] = useState('1');
  const [rtMaxGuests, setRtMaxGuests] = useState('3');
  const [rtRoomsCount, setRtRoomsCount] = useState('4');
  const [rtBed, setRtBed] = useState('1 King Bed');
  const [rtMinStay, setRtMinStay] = useState('1');
  const [rtMaxStay, setRtMaxStay] = useState('30');
  const [rtBreakfast, setRtBreakfast] = useState(false);

  // Maintenance Block Form
  const [blockRtId, setBlockRtId] = useState('');
  const [blockStart, setBlockStart] = useState(todayStr);
  const [blockEnd, setBlockEnd] = useState(addDaysToDateOnly(todayStr, 2));
  const [blockUnits, setBlockUnits] = useState('1');
  const [blockReason, setBlockReason] = useState<MaintenanceBlockReason>('maintenance');
  const [blockNotes, setBlockNotes] = useState('');

  // Guesthouse Details & Policy Form
  const [checkInTime, setCheckInTime] = useState('14:00');
  const [checkOutTime, setCheckOutTime] = useState('11:00');
  const [houseRules, setHouseRules] = useState('');
  const [contactPhone, setContactPhone] = useState('+237');
  const [contactEmail, setContactEmail] = useState('');
  const [cleaningFee, setCleaningFee] = useState('0');
  const [holdExpiryHours, setHoldExpiryHours] = useState('24');
  const [policyType, setPolicyType] = useState<CancellationPolicyType>('moderate');
  const [cutoffHours, setCutoffHours] = useState('48');

  // Rejection reason per reservation
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const selectedGh = useMemo(
    () => guesthouses.find((g) => g.id === selectedGhId) ?? guesthouses[0] ?? null,
    [guesthouses, selectedGhId],
  );

  const loadOperatorData = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const [ghRes, resRes] = await Promise.all([
        fetch('/api/operator/guesthouses', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        }),
        fetch('/api/operator/reservations', {
          headers: { Authorization: `Bearer ${session.access_token}` },
        }),
      ]);
      const [ghJson, resJson] = await Promise.all([ghRes.json(), resRes.json()]);
      if (!ghRes.ok) throw new Error(ghJson.error || 'Unable to load operator guesthouses.');
      const list: GuesthouseSummary[] = ghJson.guesthouses ?? [];
      setGuesthouses(list);
      setReservations(resJson.reservations ?? []);
      if (list.length > 0 && !selectedGhId) {
        setSelectedGhId(list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operator data.');
    } finally {
      setLoading(false);
    }
  }, [selectedGhId, session?.access_token]);

  useEffect(() => {
    loadOperatorData();
  }, [loadOperatorData]);

  useEffect(() => {
    if (!selectedGh) return;
    setCheckInTime(selectedGh.details?.checkInTime ?? '14:00');
    setCheckOutTime(selectedGh.details?.checkOutTime ?? '11:00');
    setHouseRules(selectedGh.details?.houseRules ?? '');
    setContactPhone(selectedGh.details?.contactPhone ?? '+237');
    setContactEmail(selectedGh.details?.contactEmail ?? '');
    setCleaningFee(String(selectedGh.details?.cleaningFeeMinorUnits ?? 0));
    setHoldExpiryHours(String(selectedGh.details?.holdExpiryHours ?? 24));
    if (selectedGh.cancellationPolicy) {
      setPolicyType(selectedGh.cancellationPolicy.policyType);
      setCutoffHours(String(selectedGh.cancellationPolicy.freeCancellationHoursBeforeCheckin));
    }
    if ((selectedGh.roomTypes ?? []).length > 0 && !blockRtId) {
      setBlockRtId(selectedGh.roomTypes![0].id);
    }
  }, [blockRtId, selectedGh]);

  const loadCalendar = useCallback(async () => {
    if (!session?.access_token || !selectedGh) return;
    const span = calendarViewMode === 'daily' ? 3 : calendarViewMode === 'weekly' ? 14 : 30;
    const end = addDaysToDateOnly(calendarStart, span);
    const res = await fetch(
      `/api/operator/guesthouses/${selectedGh.id}/calendar?startDate=${calendarStart}&endDate=${end}`,
      { headers: { Authorization: `Bearer ${session.access_token}` } },
    );
    const json = await res.json();
    if (res.ok) {
      setCalendarsByRt(json.calendarsByRoomType ?? {});
      setBlocks(json.maintenanceBlocks ?? []);
    }
  }, [calendarStart, calendarViewMode, selectedGh, session?.access_token]);

  useEffect(() => {
    if (subTab === 'calendar') {
      loadCalendar();
    }
  }, [loadCalendar, subTab]);

  const handleSaveRoomType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedGh) return;
    setError(null);
    setFeedback(null);

    const payload = {
      guesthouseId: selectedGh.id,
      name: rtName.trim(),
      description: rtDesc.trim(),
      roomCategory: rtCategory,
      nightlyRateMinorUnits: Math.trunc(Number(rtRate) || 0),
      weekendRateMinorUnits: rtWeekendRate.trim() ? Math.trunc(Number(rtWeekendRate)) : null,
      seasonalPricing: [],
      maxAdults: Number(rtAdults) || 2,
      maxChildren: Number(rtChildren) || 0,
      maxGuests: Number(rtMaxGuests) || 2,
      roomsCount: Number(rtRoomsCount) || 1,
      bedConfiguration: rtBed.trim() || '1 Queen Bed',
      minStayNights: Number(rtMinStay) || 1,
      maxStayNights: Number(rtMaxStay) || 30,
      amenities: [],
      breakfastIncluded: rtBreakfast,
      isActive: true,
    };

    const url = editingRtId
      ? `/api/operator/room-types/${editingRtId}`
      : '/api/operator/room-types';
    const method = editingRtId ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Could not save room category.');
      return;
    }

    setFeedback(editingRtId ? 'Room category updated.' : 'Room category created with unit inventory.');
    setEditingRtId(null);
    setRtName('');
    setRtDesc('');
    loadOperatorData();
  };

  const handleRoomPhotoUpload = async (roomTypeId: string, file: File) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);

    const sigRes = await fetch(`/api/operator/room-types/${roomTypeId}/images/signed-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        mimeType: file.type || 'image/jpeg',
        fileSizeBytes: file.size,
      }),
    });
    const sigJson = await sigRes.json();
    if (!sigRes.ok) {
      setError(sigJson.error || 'Upload authorization failed.');
      return;
    }

    if (webSupabase && sigJson.token) {
      const { error: upErr } = await webSupabase.storage
        .from(sigJson.bucket)
        .uploadToSignedUrl(sigJson.storagePath, sigJson.token, file, {
          contentType: file.type || 'image/jpeg',
        });
      if (upErr) {
        setError(upErr.message);
        return;
      }
    }

    const attRes = await fetch(`/api/operator/room-types/${roomTypeId}/images`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        storagePath: sigJson.storagePath,
        mimeType: file.type || 'image/jpeg',
        fileSizeBytes: file.size,
        isCover: true,
      }),
    });
    if (!attRes.ok) {
      const attErr = await attRes.json().catch(() => ({}));
      setError(attErr.error || 'Could not save room photo metadata.');
      return;
    }

    setFeedback('Room photo uploaded to private encrypted storage.');
    loadOperatorData();
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedGh || !blockRtId) return;
    setError(null);
    setFeedback(null);

    const res = await fetch('/api/operator/maintenance-blocks', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        guesthouseId: selectedGh.id,
        roomTypeId: blockRtId,
        startDate: blockStart,
        endDate: blockEnd,
        unitsBlocked: Number(blockUnits) || 1,
        reasonType: blockReason,
        reasonNotes: blockNotes.trim() || null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Unable to block room dates.');
      return;
    }
    setFeedback('Availability dates blocked.');
    setBlockNotes('');
    loadCalendar();
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/operator/maintenance-blocks/${blockId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      setFeedback('Maintenance block removed.');
      loadCalendar();
    }
  };

  const handleToggleDateClosed = async (rtId: string, day: RoomAvailabilityDay) => {
    if (!session?.access_token || !selectedGh) return;
    const res = await fetch('/api/operator/availability-overrides', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        guesthouseId: selectedGh.id,
        roomTypeId: rtId,
        stayDate: day.stayDate,
        isClosed: !day.isClosed,
      }),
    });
    if (res.ok) {
      loadCalendar();
    }
  };

  const handleTransitionReservation = async (
    reservationId: string,
    nextStatus: 'accepted' | 'rejected' | 'confirmed' | 'cancelled' | 'completed' | 'no_show',
  ) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);
    const reason = rejectReasons[reservationId]?.trim();
    const res = await fetch(`/api/operator/reservations/${reservationId}/transition`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        nextStatus,
        reason: reason || (nextStatus === 'cancelled' ? 'Cancelled by operator' : undefined),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Could not update reservation.');
      return;
    }
    setFeedback(`Reservation updated to "${nextStatus}".`);
    loadOperatorData();
    if (subTab === 'calendar') loadCalendar();
  };

  const handleSaveDetailsAndPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedGh) return;
    setError(null);
    setFeedback(null);

    const [dRes, pRes] = await Promise.all([
      fetch(`/api/operator/guesthouses/${selectedGh.id}/details`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          checkInTime,
          checkOutTime,
          houseRules: houseRules.trim() || null,
          contactPhone: contactPhone.trim() || null,
          contactEmail: contactEmail.trim() || null,
          cleaningFeeMinorUnits: Math.trunc(Number(cleaningFee) || 0),
          holdExpiryHours: Number(holdExpiryHours) || 24,
        }),
      }),
      fetch(`/api/operator/guesthouses/${selectedGh.id}/cancellation-policy`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          policyType,
          nameEn: `${policyType.replace(/_/g, ' ')} Policy`,
          nameFr: `Politique ${policyType.replace(/_/g, ' ')}`,
          descriptionEn: `Free cancellation up to ${Number(cutoffHours) || 0} hours before check-in.`,
          descriptionFr: `Annulation gratuite jusqu'a ${Number(cutoffHours) || 0} heures avant l'arrivee.`,
          freeCancellationHoursBeforeCheckin: Number(cutoffHours) || 0,
          refundPercentageBeforeCutoff: policyType === 'non_refundable' ? 0 : 100,
          refundPercentageAfterCutoff: policyType === 'flexible' ? 50 : 0,
        }),
      }),
    ]);

    if (!dRes.ok || !pRes.ok) {
      const errJson = await (!dRes.ok ? dRes : pRes).json().catch(() => ({}));
      setError(errJson.error || 'Could not save hospitality details or policy.');
      return;
    }

    setFeedback('Guesthouse details & cancellation policy updated.');
    loadOperatorData();
  };

  if (loading && guesthouses.length === 0) {
    return (
      <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 text-sm text-[#4F5B54]">
        Loading hospitality properties...
      </div>
    );
  }

  if (guesthouses.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center">
        <Hotel className="mx-auto h-10 w-10 text-[#0F3D2E]" />
        <h3 className="mt-3 font-display text-lg font-bold text-[#141A17]">
          No Guesthouse or Short-Stay Properties Yet
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#4F5B54]">
          Submit a listing under category <strong>Guesthouses & Short Stays</strong> using the 9-Step Property Submission Wizard. Once created, you can configure room categories, nightly XAF rates, availability calendars, and manage reservations right here.
        </p>
      </div>
    );
  }

  const ghReservations = reservations.filter(
    (r) => !selectedGh || r.guesthouseId === selectedGh.id,
  );
  const pendingCount = ghReservations.filter(
    (r) => r.status === 'pending' || r.status === 'accepted',
  ).length;
  const confirmedCount = ghReservations.filter((r) => r.status === 'confirmed').length;

  return (
    <div className="space-y-6">
      {/* Header & Property Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-5">
        <div>
          <h3 className="font-display text-lg font-bold text-[#141A17]">
            {t.hospitality.operatorConsoleTitle}
          </h3>
          <p className="text-xs text-[#4F5B54]">{t.hospitality.operatorConsoleSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedGh?.id ?? ''}
            onChange={(e) => setSelectedGhId(e.target.value)}
            className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs font-semibold text-[#141A17]"
          >
            {guesthouses.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.moderationStatus || 'pending'})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadOperatorData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs font-semibold text-[#141A17]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Approval Status Banner */}
      {selectedGh &&
        selectedGh.moderationStatus !== 'approved' &&
        selectedGh.moderationStatus !== 'published' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              This guesthouse is currently <strong>{selectedGh.moderationStatus}</strong>. You can configure rooms, pricing, and calendar blocks now; public reservations open automatically once an administrator approves the listing.
            </span>
          </div>
        )}

      {/* Operator Hospitality KPIs */}
      {selectedGh && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
              Room Categories
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#141A17]">
              {selectedGh.roomTypesCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
              Total Room Units
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#141A17]">
              {selectedGh.totalRoomUnits}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
              Pending Requests
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#B68D40]">
              {pendingCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
              Confirmed Stays
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#0F3D2E]">
              {confirmedCount}
            </p>
          </div>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'rooms', label: 'Rooms & Photos' },
            { id: 'calendar', label: 'Availability Calendar & Blocks' },
            { id: 'reservations', label: `Reservations (${ghReservations.length})` },
            { id: 'policies', label: 'Details & Cancellation Policy' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
              subTab === item.id
                ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                : 'border-[#E2DFD7] bg-white text-[#4F5B54]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-[#86EFAC] bg-[#F0FDF4] p-3 text-xs text-[#166534]">
          {feedback}
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 1: ROOM CATEGORIES & PHOTOS
         ==================================================================== */}
      {subTab === 'rooms' && selectedGh && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            {(selectedGh.roomTypes ?? []).map((rt) => (
              <div
                key={rt.id}
                className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="font-display text-base font-bold text-[#141A17]">
                      {rt.name}
                    </h4>
                    <p className="font-mono text-xs text-[#4F5B54]">
                      {rt.roomsCount} units · Max {rt.maxGuests} guests ({rt.maxAdults}A/{rt.maxChildren}C) · {rt.bedConfiguration}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-[#0F3D2E]">
                      {formatMinorUnitsMoney(rt.nightlyRateMinorUnits, rt.currency, language)} / night
                    </p>
                    {rt.weekendRateMinorUnits && (
                      <p className="font-mono text-[11px] text-[#78837C]">
                        Fri/Sat: {formatMinorUnitsMoney(rt.weekendRateMinorUnits, rt.currency, language)}
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-xs text-[#4F5B54]">{rt.description}</p>

                {rt.images.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pt-1">
                    {rt.images.map((im) => (
                      <img
                        key={im.id}
                        src={im.publicUrl || ''}
                        alt={rt.name}
                        className="h-16 w-24 shrink-0 rounded-lg border border-[#E2DFD7] object-cover"
                      />
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRtId(rt.id);
                      setRtName(rt.name);
                      setRtDesc(rt.description);
                      setRtCategory(rt.roomCategory);
                      setRtRate(String(rt.nightlyRateMinorUnits));
                      setRtWeekendRate(rt.weekendRateMinorUnits ? String(rt.weekendRateMinorUnits) : '');
                      setRtAdults(String(rt.maxAdults));
                      setRtChildren(String(rt.maxChildren));
                      setRtMaxGuests(String(rt.maxGuests));
                      setRtRoomsCount(String(rt.roomsCount));
                      setRtBed(rt.bedConfiguration);
                      setRtMinStay(String(rt.minStayNights));
                      setRtMaxStay(String(rt.maxStayNights));
                      setRtBreakfast(rt.breakfastIncluded);
                    }}
                    className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                  >
                    Edit Category
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-[#0F3D2E]">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>Upload Room Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleRoomPhotoUpload(rt.id, f);
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleSaveRoomType}
            className="h-fit rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3 lg:col-span-5"
          >
            <h4 className="font-display text-base font-bold text-[#141A17]">
              {editingRtId ? 'Edit Room Category' : 'Add Room Category'}
            </h4>
            <label className="block text-xs font-medium text-[#4F5B54]">
              Room Category Name
              <input
                type="text"
                required
                value={rtName}
                onChange={(e) => setRtName(e.target.value)}
                placeholder="Deluxe Ocean View Suite"
                className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-[#4F5B54]">
                Type
                <select
                  value={rtCategory}
                  onChange={(e) => setRtCategory(e.target.value as RoomCategorySlug)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 text-xs"
                >
                  <option value="standard">Standard</option>
                  <option value="deluxe">Deluxe</option>
                  <option value="studio">Studio</option>
                  <option value="suite">Suite</option>
                  <option value="apartment_unit">Apartment Unit</option>
                  <option value="family_room">Family Room</option>
                  <option value="villa_unit">Villa Unit</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Inventory Units
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={rtRoomsCount}
                  onChange={(e) => setRtRoomsCount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-[#4F5B54]">
                Nightly Rate (XAF)
                <input
                  type="number"
                  min={1000}
                  value={rtRate}
                  onChange={(e) => setRtRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Fri/Sat Rate (Optional)
                <input
                  type="number"
                  min={1000}
                  value={rtWeekendRate}
                  onChange={(e) => setRtWeekendRate(e.target.value)}
                  placeholder="42000"
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs font-medium text-[#4F5B54]">
                Max Adults
                <input
                  type="number"
                  min={1}
                  value={rtAdults}
                  onChange={(e) => setRtAdults(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Max Children
                <input
                  type="number"
                  min={0}
                  value={rtChildren}
                  onChange={(e) => setRtChildren(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Max Guests
                <input
                  type="number"
                  min={1}
                  value={rtMaxGuests}
                  onChange={(e) => setRtMaxGuests(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-[#4F5B54]">
              Bed Configuration
              <input
                type="text"
                value={rtBed}
                onChange={(e) => setRtBed(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-[#4F5B54]">
              Description
              <textarea
                rows={3}
                required
                value={rtDesc}
                onChange={(e) => setRtDesc(e.target.value)}
                placeholder="Air-conditioned suite with private balcony, high-speed fiber Wi-Fi, and generator backup."
                className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-[#141A17]">
              <input
                type="checkbox"
                checked={rtBreakfast}
                onChange={(e) => setRtBreakfast(e.target.checked)}
                className="h-4 w-4 accent-[#0F3D2E]"
              />
              <span>Breakfast included</span>
            </label>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 rounded-lg bg-[#0F3D2E] py-2.5 text-xs font-semibold text-white"
              >
                {editingRtId ? 'Save Changes' : 'Create Room Category'}
              </button>
              {editingRtId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRtId(null);
                    setRtName('');
                    setRtDesc('');
                  }}
                  className="rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs font-semibold text-[#4F5B54]"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 2: DAILY / WEEKLY / MONTHLY CALENDAR & MAINTENANCE BLOCKS
         ==================================================================== */}
      {subTab === 'calendar' && selectedGh && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-white p-4">
            <div className="flex items-center gap-2">
              {(['daily', 'weekly', 'monthly'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCalendarViewMode(m)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize ${
                    calendarViewMode === m
                      ? 'border-[#0F3D2E] bg-[#0F3D2E] text-white'
                      : 'border-[#E2DFD7] bg-white text-[#4F5B54]'
                  }`}
                >
                  {m} View
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={calendarStart}
                onChange={(e) => setCalendarStart(e.target.value)}
                className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          <div className="space-y-4">
            {(selectedGh.roomTypes ?? []).map((rt) => {
              const days = calendarsByRt[rt.id] ?? [];
              return (
                <div
                  key={rt.id}
                  className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-[#141A17]">
                      {rt.name} ({rt.roomsCount} units)
                    </h4>
                    <span className="text-[11px] text-[#78837C]">
                      Click any date cell to close/reopen room category for that night
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-2 sm:grid-cols-7 lg:grid-cols-10">
                    {days.map((d) => (
                      <button
                        key={d.stayDate}
                        type="button"
                        onClick={() => handleToggleDateClosed(rt.id, d)}
                        className={`rounded-lg border p-2 text-left font-mono text-[10px] transition-colors ${
                          d.isClosed
                            ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                            : d.availableUnits === 0
                              ? 'border-[#E2DFD7] bg-[#F3F4F6] text-[#6B7280]'
                              : 'border-[#E2DFD7] bg-[#F7F6F2] text-[#141A17] hover:border-[#0F3D2E]'
                        }`}
                      >
                        <div className="font-bold">{d.stayDate.slice(5)}</div>
                        <div>
                          {d.isClosed ? 'CLOSED' : `${d.availableUnits}/${d.totalUnits} free`}
                        </div>
                        <div className="text-[9px] text-[#78837C]">
                          B:{d.blockedUnits} · R:{d.reservedUnits}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Maintenance & Offline Hold Blocks */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateBlock}
              className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3 lg:col-span-5"
            >
              <h4 className="font-display text-base font-bold text-[#141A17]">
                {t.hospitality.blockDatesAction}
              </h4>
              <label className="block text-xs font-medium text-[#4F5B54]">
                Room Category
                <select
                  value={blockRtId}
                  onChange={(e) => setBlockRtId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
                >
                  {(selectedGh.roomTypes ?? []).map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-[#4F5B54]">
                  Start Date
                  <input
                    type="date"
                    value={blockStart}
                    onChange={(e) => setBlockStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  End Date
                  <input
                    type="date"
                    value={blockEnd}
                    onChange={(e) => setBlockEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-[#4F5B54]">
                  Units to Block
                  <input
                    type="number"
                    min={1}
                    value={blockUnits}
                    onChange={(e) => setBlockUnits(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-[#4F5B54]">
                  Reason
                  <select
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value as MaintenanceBlockReason)}
                    className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-2.5 py-2 text-xs"
                  >
                    <option value="maintenance">Maintenance</option>
                    <option value="renovation">Renovation</option>
                    <option value="owner_hold">Owner Hold</option>
                    <option value="walk_in_offline">Walk-in / Offline Guest</option>
                    <option value="inspection">Inspection</option>
                  </select>
                </label>
              </div>
              <input
                type="text"
                value={blockNotes}
                onChange={(e) => setBlockNotes(e.target.value)}
                placeholder="Optional note (e.g. AC servicing)"
                className="w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0F3D2E] py-2.5 text-xs font-semibold text-white"
              >
                Save Availability Block
              </button>
            </form>

            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3 lg:col-span-7">
              <h4 className="font-display text-base font-bold text-[#141A17]">
                Active Maintenance & Hold Blocks
              </h4>
              {blocks.length === 0 ? (
                <p className="text-xs text-[#4F5B54]">No active date blocks in this window.</p>
              ) : (
                <div className="space-y-2">
                  {blocks.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-mono font-bold text-[#141A17]">
                          {b.startDate} → {b.endDate} · {b.unitsBlocked} unit(s)
                        </p>
                        <p className="text-[#4F5B54]">
                          {b.reasonType.replace(/_/g, ' ')} {b.reasonNotes ? `· ${b.reasonNotes}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBlock(b.id)}
                        className="rounded-lg border border-[#FCA5A5] p-1.5 text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 3: OPERATOR RESERVATION QUEUE & HISTORY
         ==================================================================== */}
      {subTab === 'reservations' && (
        <div className="space-y-3">
          {ghReservations.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 text-xs text-[#4F5B54]">
              No reservation requests for this guesthouse yet.
            </div>
          ) : (
            ghReservations.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#0F3D2E]">
                        {r.bookingReference}
                      </span>
                      <span className="rounded bg-[#F7F6F2] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#141A17]">
                        {r.status}
                      </span>
                    </div>
                    <h4 className="mt-1 font-display text-base font-bold text-[#141A17]">
                      {r.guestContactName || 'Guest'} — {r.roomTypeName} ({r.roomsRequested} room)
                    </h4>
                    <p className="font-mono text-xs text-[#4F5B54]">
                      {r.checkInDate} → {r.checkOutDate} ({r.nightsCount} nights) · {r.adultsCount}A/{r.childrenCount}C
                    </p>
                    <p className="mt-0.5 text-xs text-[#78837C]">
                      {r.guestContactPhone} · {r.guestContactEmail}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-base font-bold text-[#0F3D2E]">
                      {formatMinorUnitsMoney(r.totalMinorUnits, r.currency, language)}
                    </p>
                    <p className="text-[11px] text-[#78837C]">Payment: Phase 4 unpaid hold</p>
                  </div>
                </div>

                {r.specialRequests && (
                  <p className="rounded-lg bg-[#F7F6F2] p-2.5 text-xs text-[#4F5B54]">
                    Special request: {r.specialRequests}
                  </p>
                )}

                {(r.status === 'pending' || r.status === 'accepted' || r.status === 'confirmed') && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleTransitionReservation(r.id, 'accepted')}
                        className="rounded-lg border border-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-[#0F3D2E]"
                      >
                        {t.hospitality.acceptRequestAction}
                      </button>
                    )}
                    {(r.status === 'pending' || r.status === 'accepted') && (
                      <button
                        type="button"
                        onClick={() => handleTransitionReservation(r.id, 'confirmed')}
                        className="rounded-lg bg-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        {t.hospitality.confirmBookingAction}
                      </button>
                    )}
                    {r.status === 'confirmed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTransitionReservation(r.id, 'completed')}
                          className="rounded-lg bg-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {t.hospitality.markCompletedAction}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTransitionReservation(r.id, 'no_show')}
                          className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 text-xs font-semibold text-[#4F5B54]"
                        >
                          {t.hospitality.markNoShowAction}
                        </button>
                      </>
                    )}
                    {(r.status === 'pending' || r.status === 'accepted') && (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={rejectReasons[r.id] ?? ''}
                          onChange={(e) =>
                            setRejectReasons((prev) => ({ ...prev, [r.id]: e.target.value }))
                          }
                          placeholder="Reason if declining..."
                          className="min-w-[160px] flex-1 rounded-lg border border-[#E2DFD7] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleTransitionReservation(r.id, 'rejected')}
                          className="rounded-lg border border-[#FCA5A5] px-3 py-1.5 text-xs font-semibold text-[#B91C1C]"
                        >
                          {t.hospitality.rejectRequestAction}
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTransitionReservation(r.id, 'cancelled')}
                      className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 text-xs font-semibold text-[#4F5B54]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ====================================================================
          SUB-TAB 4: GUESTHOUSE DETAILS & CANCELLATION POLICY
         ==================================================================== */}
      {subTab === 'policies' && selectedGh && (
        <form
          onSubmit={handleSaveDetailsAndPolicy}
          className="grid grid-cols-1 gap-6 rounded-2xl border border-[#E2DFD7] bg-white p-6 md:grid-cols-2"
        >
          <div className="space-y-3">
            <h4 className="font-display text-base font-bold text-[#141A17]">
              Check-in, Fees & Operator Contact
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#4F5B54]">
                Check-in Time
                <input
                  type="text"
                  value={checkInTime}
                  onChange={(e) => setCheckInTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Check-out Time
                <input
                  type="text"
                  value={checkOutTime}
                  onChange={(e) => setCheckOutTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#4F5B54]">
                Reception Phone (+237)
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Contact Email
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#4F5B54]">
                Cleaning Fee (XAF)
                <input
                  type="number"
                  min={0}
                  value={cleaningFee}
                  onChange={(e) => setCleaningFee(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Pending Hold Expiry (hours)
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={holdExpiryHours}
                  onChange={(e) => setHoldExpiryHours(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="font-display text-base font-bold text-[#141A17]">
              House Rules & Cancellation Policy
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#4F5B54]">
                Policy Type
                <select
                  value={policyType}
                  onChange={(e) => setPolicyType(e.target.value as CancellationPolicyType)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
                >
                  <option value="flexible">Flexible</option>
                  <option value="moderate">Moderate</option>
                  <option value="strict">Strict</option>
                  <option value="non_refundable">Non-refundable</option>
                </select>
              </label>
              <label className="text-xs font-medium text-[#4F5B54]">
                Free Cancellation Hours Before Check-in
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={cutoffHours}
                  onChange={(e) => setCutoffHours(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-[#4F5B54]">
              House Rules
              <textarea
                rows={4}
                value={houseRules}
                onChange={(e) => setHouseRules(e.target.value)}
                placeholder="Valid government ID required at check-in. Quiet hours after 22:00."
                className="mt-1 w-full rounded-lg border border-[#E2DFD7] px-3 py-2 text-xs"
              />
            </label>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F3D2E] py-2.5 text-xs font-semibold text-white"
            >
              Save Details & Cancellation Policy
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
