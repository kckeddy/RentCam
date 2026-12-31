import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Gavel,
  Hotel,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { OperatorGuesthouseManager } from './OperatorGuesthouseManager';
import { VerificationCentre } from './VerificationCentre';
import { TrustBadgeBar } from './TrustBadgeBar';
import { RentcamSectionLoader } from './brand/RentcamLoader';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import {
  DOCUMENT_TYPE_META,
  getAllowedOwnerActions,
  LEGAL_DISCLAIMER_EN,
  LEGAL_DISCLAIMER_FR,
  LISTING_STATUS_META,
} from '../../shared/constants/marketplace';
import { getTranslations } from '../../shared/i18n/translations';
import { formatDoualaDateTime } from '../../shared/validation/transactions';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  AgencyMembershipOption,
  ConversationMessageRecord,
  ConversationRecord,
  ListingDraftRecord,
  OwnerDashboardStats,
  OwnerDashboardTab,
  OwnerListingAction,
  OwnerNotificationItem,
  PropertyDocumentRecord,
  PropertyListing,
  PurchaseOfferRecord,
  ViewingAppointmentRecord,
} from '../../shared/types/marketplace';
import { PropertyPhoto } from './PropertyMedia';

const TABS: { id: OwnerDashboardTab; labelEn: string; labelFr: string }[] = [
  { id: 'all', labelEn: 'All', labelFr: 'Tout' },
  { id: 'published', labelEn: 'Published', labelFr: 'Publiees' },
  { id: 'pending', labelEn: 'Pending', labelFr: 'En attente' },
  { id: 'drafts', labelEn: 'Drafts', labelFr: 'Brouillons' },
  { id: 'rejected', labelEn: 'Rejected', labelFr: 'Refusees' },
  { id: 'unavailable', labelEn: 'Unavailable', labelFr: 'Indisponibles' },
];

export function OwnerDashboard({
  language,
  session,
  onStartNewListing,
  onEditListing,
  onResumeDraft,
  onInspectProperty,
  onAgenciesLoaded,
  onOpenFullMessaging,
  initialWorkspace,
  agencyScopeOnly,
  navigationNonce,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onStartNewListing: () => void;
  onEditListing: (property: PropertyListing) => void;
  onResumeDraft: (draft: ListingDraftRecord) => void;
  onInspectProperty: (property: PropertyListing) => void;
  onAgenciesLoaded?: (agencies: AgencyMembershipOption[]) => void;
  onOpenFullMessaging?: (conversationId?: string) => void;
  initialWorkspace?: 'listings' | 'hospitality' | 'messages' | 'viewings' | 'offers' | 'verification';
  agencyScopeOnly?: boolean;
  navigationNonce?: number;
}) {
  const t = getTranslations(language);
  const [workspaceMode, setWorkspaceMode] = useState<
    'listings' | 'hospitality' | 'messages' | 'viewings' | 'offers' | 'verification'
  >(initialWorkspace ?? 'listings');
  const [activeTab, setActiveTab] = useState<OwnerDashboardTab>('all');
  const [selectedAgencyId, setSelectedAgencyId] = useState<string>('');
  const [stats, setStats] = useState<OwnerDashboardStats | null>(null);
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [drafts, setDrafts] = useState<ListingDraftRecord[]>([]);
  const [agencies, setAgencies] = useState<AgencyMembershipOption[]>([]);
  const [notifications, setNotifications] = useState<OwnerNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);

  // Phase 5 Seller Transactions State
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [selectedConv, setSelectedConv] = useState<ConversationRecord | null>(null);
  const [convMessages, setConvMessages] = useState<ConversationMessageRecord[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [viewings, setViewings] = useState<ViewingAppointmentRecord[]>([]);
  const [rescheduleViewingId, setRescheduleViewingId] = useState<string | null>(null);
  const [altDate, setAltDate] = useState('');
  const [altTime, setAltTime] = useState('10:00');
  const [viewingNoteInput, setViewingNoteInput] = useState('');

  const [offers, setOffers] = useState<PurchaseOfferRecord[]>([]);
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [counterAmountInput, setCounterAmountInput] = useState('');
  const [counterNoteInput, setCounterNoteInput] = useState('');

  // Private documents & Declare Sold confirmation
  const [expandedDocsPropertyId, setExpandedDocsPropertyId] = useState<string | null>(null);
  const [docsByProperty, setDocsByProperty] = useState<Record<string, PropertyDocumentRecord[]>>({});
  const [docsLoadingId, setDocsLoadingId] = useState<string | null>(null);
  const [confirmSoldPropertyId, setConfirmSoldPropertyId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const qs = selectedAgencyId ? `?agencyId=${encodeURIComponent(selectedAgencyId)}` : '';
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const [dashRes, convRes, viewRes, offerRes] = await Promise.all([
        fetch(`/api/owner/dashboard${qs}`, { headers }),
        fetch('/api/transactions/conversations', { headers }),
        fetch('/api/transactions/viewings', { headers }),
        fetch('/api/transactions/offers', { headers }),
      ]);
      const json = await dashRes.json().catch(() => ({}));
      if (!dashRes.ok) {
        throw new Error(json.error || 'Unable to load Owner Dashboard.');
      }
      setStats(json.stats);
      setListings(json.listings ?? []);
      setDrafts(json.drafts ?? []);
      setAgencies(json.agencies ?? []);
      setNotifications(json.notifications ?? []);
      onAgenciesLoaded?.(json.agencies ?? []);

      if (convRes.ok) {
        const cJson = await convRes.json().catch(() => ({}));
        setConversations(cJson.conversations ?? []);
      }
      if (viewRes.ok) {
        const vJson = await viewRes.json().catch(() => ({}));
        setViewings(vJson.viewings ?? []);
      }
      if (offerRes.ok) {
        const oJson = await offerRes.json().catch(() => ({}));
        setOffers(oJson.offers ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Owner Dashboard.');
    } finally {
      setLoading(false);
    }
  }, [onAgenciesLoaded, selectedAgencyId, session?.access_token]);

  useEffect(() => {
    if (initialWorkspace) {
      setWorkspaceMode(initialWorkspace);
    }
  }, [initialWorkspace, navigationNonce]);

  useEffect(() => {
    if (agencyScopeOnly && agencies.length > 0 && !selectedAgencyId) {
      setSelectedAgencyId(agencies[0].id);
    } else if (agencyScopeOnly === false) {
      setSelectedAgencyId('');
    }
  }, [agencyScopeOnly, agencies, selectedAgencyId, navigationNonce]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handlePropertyAction = async (
    property: PropertyListing,
    action: Exclude<OwnerListingAction, 'view' | 'edit'>,
    assignedAgentUserId?: string | null,
  ) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/owner/properties/${property.id}/actions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ action, assignedAgentUserId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Action failed.');
      return;
    }
    setConfirmSoldPropertyId(null);
    setFeedback(`Listing "${property.title}" updated (${action.replace(/_/g, ' ')}).`);
    loadDashboard();
  };

  const handleRequestPropertyDocVerification = async (property: PropertyListing) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);
    const claimType =
      property.categorySlug === 'land-buy'
        ? 'land_title_review'
        : property.categorySlug === 'guesthouse-short-stay'
          ? 'guesthouse_permit'
          : property.agencyId
            ? 'agency_mandate'
            : 'owner_authority';
    const res = await fetch(`/api/trust/property/${property.id}/verification-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        claimType,
        applicantNotes: 'Submitted from Owner Dashboard for independent document verification badge.',
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to submit property document verification request.');
      return;
    }
    setFeedback(
      language === 'fr'
        ? `Demande de verification documentaire envoyee pour "${property.title}" (independante de la publication).`
        : `Document verification requested for "${property.title}" (tracked independently from listing publication).`,
    );
    loadDashboard();
  };

  const togglePropertyDocuments = async (propertyId: string) => {
    if (expandedDocsPropertyId === propertyId) {
      setExpandedDocsPropertyId(null);
      return;
    }
    setExpandedDocsPropertyId(propertyId);
    if (!session?.access_token) return;
    setDocsLoadingId(propertyId);
    try {
      const res = await fetch(`/api/owner/properties/${propertyId}/documents`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setDocsByProperty((prev) => ({ ...prev, [propertyId]: json.documents ?? [] }));
      } else {
        setError(json.error || 'Unable to load private supporting documents.');
      }
    } finally {
      setDocsLoadingId(null);
    }
  };

  const openThread = async (conv: ConversationRecord) => {
    if (!session?.access_token) return;
    setSelectedConv(conv);
    const res = await fetch(`/api/transactions/conversations/${conv.id}/messages`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      const json = await res.json().catch(() => ({}));
      setConvMessages(json.messages ?? []);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedConv || !replyText.trim()) return;
    setSendingReply(true);
    setError(null);
    try {
      const res = await fetch(`/api/transactions/conversations/${selectedConv.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ body: replyText.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to send reply.');
      setConvMessages((prev) => [...prev, json.message]);
      setReplyText('');
      loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleViewingResponse = async (
    viewingId: string,
    action: 'accept' | 'reject' | 'reschedule' | 'confirm' | 'cancel',
    options?: { alternateDate?: string; alternateTime?: string; notes?: string },
  ) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/transactions/viewings/${viewingId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        action,
        alternateDate: options?.alternateDate,
        alternateTime: options?.alternateTime,
        notes: options?.notes,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to update viewing appointment.');
      return;
    }
    setRescheduleViewingId(null);
    setViewingNoteInput('');
    setFeedback(`Viewing appointment updated (${action}).`);
    loadDashboard();
  };

  const handleOfferResponse = async (
    offerId: string,
    action: 'accept' | 'reject' | 'counter',
    options?: { counterAmountMinorUnits?: number; message?: string },
  ) => {
    if (!session?.access_token) return;
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/transactions/offers/${offerId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        action,
        counterAmountMinorUnits: options?.counterAmountMinorUnits,
        message: options?.message,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to respond to purchase offer.');
      return;
    }
    setCounterOfferId(null);
    setCounterAmountInput('');
    setCounterNoteInput('');
    setFeedback(`Purchase offer updated (${action}).`);
    loadDashboard();
  };

  const handleDeleteWizardDraft = async (draftId: string) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/owner/drafts/${draftId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      setFeedback('Draft deleted.');
      loadDashboard();
    }
  };

  const handleMarkNotifRead = async (notifId: string) => {
    if (!session?.access_token) return;
    await fetch(`/api/owner/notifications/${notifId}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)));
  };

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      if (activeTab === 'all') return true;
      if (activeTab === 'published') {
        return (
          (item.moderationStatus === 'approved' || item.moderationStatus === 'published') &&
          item.availabilityStatus === 'available'
        );
      }
      if (activeTab === 'pending') return item.moderationStatus === 'pending_review';
      if (activeTab === 'drafts') return item.moderationStatus === 'draft';
      if (activeTab === 'rejected') {
        return item.moderationStatus === 'rejected' || item.moderationStatus === 'needs_correction';
      }
      if (activeTab === 'unavailable') {
        return (
          item.moderationStatus === 'withdrawn' ||
          item.moderationStatus === 'suspended' ||
          item.moderationStatus === 'expired' ||
          item.availabilityStatus !== 'available'
        );
      }
      return true;
    });
  }, [activeTab, listings]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  if (!session) {
    return (
      <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center">
        <h2 className="font-display text-xl font-bold text-[#141A17]">{t.owner.dashboardTitle}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4B5750]">
          Sign in to create property listings, save drafts, track administrator approvals, and manage agency properties.
        </p>
        <button
          type="button"
          onClick={onStartNewListing}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
        >
          <Plus className="h-4 w-4" />
          <span>{t.owner.listYourProperty}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E4DF] bg-white p-6">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141A17]">{t.owner.dashboardTitle}</h2>
          <p className="mt-1 text-sm text-[#4B5750]">{t.owner.dashboardSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {agencies.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs">
              <Building2 className="h-3.5 w-3.5 text-[#14532D]" />
              <select
                value={selectedAgencyId}
                onChange={(e) => setSelectedAgencyId(e.target.value)}
                className="bg-transparent font-semibold text-[#141A17] focus:outline-none"
              >
                <option value="">All Personal & Agency</option>
                {agencies.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name} ({ag.memberRole})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowNotifications((s) => !s)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-white px-3.5 py-2 text-xs font-semibold text-[#141A17]"
          >
            <Bell className="h-3.5 w-3.5 text-[#14532D]" />
            <span>Notifications</span>
            {unreadCount > 0 && (
              <span className="rounded bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] text-white">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onStartNewListing}
            className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224]"
          >
            <Plus className="h-4 w-4" />
            <span>{t.owner.listYourProperty}</span>
          </button>
        </div>
      </div>

      {/* Workspace Mode Switch: Listings Portfolio, Seller Transactions & Hospitality */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2E4DF] bg-white p-2">
        <button
          type="button"
          onClick={() => setWorkspaceMode('listings')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'listings'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          <span>{language === 'fr' ? 'Portefeuille d’annonces' : 'Listings Portfolio'}</span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('offers')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'offers'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <Gavel className="h-3.5 w-3.5" />
          <span>
            {language === 'fr' ? 'Offres reçues' : 'Purchase Offers'} ({offers.filter((o) => o.sellerUserId === session.user.id || Boolean(o.agencyId)).length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('viewings')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'viewings'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>
            {language === 'fr' ? 'Visites planifiées' : 'Viewing Appointments'} ({viewings.filter((v) => v.sellerUserId === session.user.id || Boolean(v.agencyId)).length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('messages')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'messages'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>
            {language === 'fr' ? 'Messages acheteurs' : 'Buyer Messages'} ({conversations.length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('hospitality')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'hospitality'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <Hotel className="h-3.5 w-3.5" />
          <span>{t.hospitality.operatorConsoleTab}</span>
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceMode('verification')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            workspaceMode === 'verification'
              ? 'bg-[#14532D] text-white'
              : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t.trust.verificationCentreTitle}</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] p-3.5 text-xs font-semibold text-[#14532D]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-3.5 text-xs font-semibold text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {workspaceMode === 'verification' ? (
        <VerificationCentre
          language={language}
          session={session}
          agencies={agencies}
          onOpenAuth={onStartNewListing}
        />
      ) : workspaceMode === 'hospitality' ? (
        <OperatorGuesthouseManager language={language} session={session} />
      ) : workspaceMode === 'messages' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 rounded-xl border border-[#E2E4DF] bg-white p-4 lg:col-span-5">
            <div className="flex items-center justify-between pb-2">
              <h3 className="font-display text-sm font-bold text-[#141A17]">
                {language === 'fr' ? 'Fils de discussion' : 'Buyer & Tenant Threads'}
              </h3>
              <button
                type="button"
                onClick={loadDashboard}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D]"
              >
                <RefreshCw className="h-3 w-3" /> Refresh
              </button>
            </div>
            {conversations.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#4B5750]">
                No buyer or tenant conversations yet.
              </p>
            ) : (
              <div className="divide-y divide-[#EFEFEA]">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openThread(c)}
                    className={`w-full rounded-lg p-3 text-left transition-colors ${
                      selectedConv?.id === c.id ? 'bg-[#ECF5EF]' : 'hover:bg-[#F7F7F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-[#141A17]">{c.propertyTitle}</span>
                      {c.sellerUnreadCount > 0 && (
                        <span className="rounded bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] text-white">
                          {c.sellerUnreadCount}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-[#14532D]">
                      {c.buyerName} · {c.enquiryType.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-1 truncate text-xs text-[#4B5750]">{c.lastMessagePreview}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex min-h-[380px] flex-col justify-between rounded-xl border border-[#E2E4DF] bg-white p-4 lg:col-span-7">
            {!selectedConv ? (
              <div className="my-auto text-center text-xs text-[#4B5750]">
                Select a conversation thread on the left to read enquiries and reply.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEFEA] pb-3">
                  <div>
                    <p className="font-display text-sm font-bold text-[#141A17]">{selectedConv.propertyTitle}</p>
                    <p className="text-xs text-[#4B5750]">
                      Enquirer: {selectedConv.buyerName} · {selectedConv.propertyCity} ·{' '}
                      {formatMinorUnitsMoney(selectedConv.propertyPriceMinorUnits, 'XAF', language)}
                    </p>
                  </div>
                  {onOpenFullMessaging && (
                    <button
                      type="button"
                      onClick={() => onOpenFullMessaging(selectedConv.id)}
                      className="rounded-lg border border-[#14532D]/35 bg-[#ECF5EF] px-2.5 py-1.5 text-[11px] font-semibold text-[#14532D] hover:bg-[#E0EFE8]"
                    >
                      {language === 'fr' ? 'Messagerie temps reel' : 'Open Full Messenger'}
                    </button>
                  )}
                </div>

                <div className="my-3 flex-1 space-y-2.5 overflow-y-auto max-h-80 pr-1">
                  {convMessages.map((m) => {
                    const isSelf = m.senderUserId === session.user.id;
                    return (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-lg p-3 text-xs ${
                          isSelf
                            ? 'ml-auto bg-[#14532D] text-white'
                            : 'border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                        }`}
                      >
                        <p className="whitespace-pre-line">{m.body}</p>
                        <p className={`mt-1 font-mono text-[10px] ${isSelf ? 'text-[#DCE7E2]' : 'text-[#78837C]'}`}>
                          {m.senderRole} · {formatDoualaDateTime(m.createdAt, language)}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleSendReply} className="flex gap-2 border-t border-[#EFEFEA] pt-3">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={language === 'fr' ? 'Votre réponse à l’acheteur...' : 'Reply to buyer/tenant...'}
                    className="flex-1 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#141A17]"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{language === 'fr' ? 'Envoyer' : 'Send'}</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      ) : workspaceMode === 'viewings' ? (
        <div className="space-y-4 rounded-xl border border-[#E2E4DF] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {language === 'fr' ? 'Demandes de visites (Heure du Cameroun)' : 'Property Viewing Appointments (Africa/Douala)'}
              </h3>
              <p className="text-xs text-[#4B5750]">
                Accept, suggest an alternate time, confirm, or decline buyer viewing requests. Confirmed slots block double-booking automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          {viewings.filter((v) => v.sellerUserId === session.user.id || Boolean(v.agencyId)).length === 0 ? (
            <p className="text-sm text-[#4B5750]">No viewing requests received yet.</p>
          ) : (
            <div className="space-y-3">
              {viewings
                .filter((v) => v.sellerUserId === session.user.id || Boolean(v.agencyId))
                .map((v) => (
                  <div key={v.id} className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] uppercase text-[#14532D]">
                          {v.status} · {v.timezone}
                        </p>
                        <h4 className="font-display text-base font-bold text-[#141A17]">{v.propertyTitle}</h4>
                        <p className="text-xs text-[#4B5750]">
                          Buyer: <strong>{v.buyerName}</strong> · Requested slot: {v.preferredDate} at {v.preferredTime} ({formatDoualaDateTime(v.scheduledStartAt, language)})
                        </p>
                        {v.proposedAlternateDate && (
                          <p className="mt-1 text-xs font-medium text-[#B45309]">
                            Proposed alternate: {v.proposedAlternateDate} at {v.proposedAlternateTime}
                          </p>
                        )}
                        {v.meetingNotes && <p className="mt-1 text-xs text-[#4B5750]">Buyer note: {v.meetingNotes}</p>}
                      </div>
                    </div>

                    {rescheduleViewingId === v.id ? (
                      <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#E2E4DF] bg-white p-3 sm:grid-cols-4">
                        <input
                          type="date"
                          value={altDate}
                          onChange={(e) => setAltDate(e.target.value)}
                          className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                        />
                        <select
                          value={altTime}
                          onChange={(e) => setAltTime(e.target.value)}
                          className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                        >
                          {['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00'].map((slot) => (
                            <option key={slot} value={slot}>{slot}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={viewingNoteInput}
                          onChange={(e) => setViewingNoteInput(e.target.value)}
                          placeholder="Reason / meeting point..."
                          className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleViewingResponse(v.id, 'reschedule', {
                                alternateDate: altDate,
                                alternateTime: altTime,
                                notes: viewingNoteInput.trim() || undefined,
                              })
                            }
                            className="rounded-md bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Send Slot
                          </button>
                          <button
                            type="button"
                            onClick={() => setRescheduleViewingId(null)}
                            className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {v.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleViewingResponse(v.id, 'accept')}
                              className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Accept Slot
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleViewingId(v.id);
                                setAltDate(v.preferredDate);
                              }}
                              className="rounded-lg border border-[#14532D] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                            >
                              Suggest Alternate Time
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleViewingResponse(v.id, 'reject', {
                                  notes: 'Requested viewing slot unavailable.',
                                })
                              }
                              className="rounded-lg border border-[#B91C1C]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C]"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {v.status === 'accepted' && (
                          <button
                            type="button"
                            onClick={() => handleViewingResponse(v.id, 'confirm')}
                            className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Confirm Attendance
                          </button>
                        )}
                        {['pending', 'accepted', 'rescheduled', 'confirmed'].includes(v.status) && (
                          <button
                            type="button"
                            onClick={() =>
                              handleViewingResponse(v.id, 'cancel', {
                                notes: 'Cancelled by seller/agency.',
                              })
                            }
                            className="rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      ) : workspaceMode === 'offers' ? (
        <div className="space-y-4 rounded-xl border border-[#E2E4DF] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-[#141A17]">
                {language === 'fr' ? 'Offres d’achat reçues' : 'Incoming Purchase Offers & Counter-Offers'}
              </h3>
              <p className="mt-0.5 text-xs text-[#4B5750]">
                {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
              </p>
            </div>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          {offers.filter((o) => o.sellerUserId === session.user.id || Boolean(o.agencyId)).length === 0 ? (
            <p className="text-sm text-[#4B5750]">No purchase offers received yet.</p>
          ) : (
            <div className="space-y-4">
              {offers
                .filter((o) => o.sellerUserId === session.user.id || Boolean(o.agencyId))
                .map((offer) => (
                  <div key={offer.id} className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[11px] font-semibold uppercase text-[#14532D]">
                          {offer.status} · {offer.propertyCategorySlug}
                        </p>
                        <h4 className="font-display text-base font-bold text-[#141A17]">
                          {offer.propertyTitle}
                        </h4>
                        <p className="text-xs text-[#4B5750]">
                          Buyer: <strong>{offer.buyerName}</strong> · Asking:{' '}
                          <span className="font-mono">
                            {formatMinorUnitsMoney(offer.propertyAskingPriceMinorUnits, offer.currency, language)}
                          </span>
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-[#4B5750]">Offered Amount</p>
                        <p className="font-mono text-base font-bold text-[#14532D]">
                          {formatMinorUnitsMoney(offer.offerAmountMinorUnits, offer.currency, language)}
                        </p>
                        {offer.counterAmountMinorUnits !== null && (
                          <p className="font-mono text-xs font-semibold text-[#B45309]">
                            Counter: {formatMinorUnitsMoney(offer.counterAmountMinorUnits, offer.currency, language)}
                          </p>
                        )}
                      </div>
                    </div>

                    {offer.message && (
                      <p className="rounded-lg border border-[#E2E4DF] bg-white p-2.5 text-xs text-[#4B5750]">
                        <strong>Buyer message:</strong> {offer.message}
                        {offer.financingNote ? ` · Financing: ${offer.financingNote}` : ''}
                      </p>
                    )}

                    {offer.history.length > 0 && (
                      <div className="rounded-lg border border-[#E2E4DF] bg-white p-3">
                        <p className="text-[11px] font-semibold text-[#141A17]">Immutable Offer History</p>
                        <ul className="mt-1.5 space-y-1">
                          {offer.history.map((h) => (
                            <li key={h.id} className="font-mono text-[11px] text-[#4B5750]">
                              {formatDoualaDateTime(h.createdAt, language)} · {h.actorRole} → {h.toStatus} (
                              {formatMinorUnitsMoney(h.amountMinorUnits, offer.currency, language)})
                              {h.notes ? ` — ${h.notes}` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {offer.status === 'PENDING' && (
                      counterOfferId === offer.id ? (
                        <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#E2E4DF] bg-white p-3 sm:grid-cols-3">
                          <input
                            type="number"
                            min={1000}
                            step={1}
                            value={counterAmountInput}
                            onChange={(e) => setCounterAmountInput(e.target.value)}
                            placeholder="Counter amount (integer XAF)"
                            className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 font-mono text-xs"
                          />
                          <input
                            type="text"
                            value={counterNoteInput}
                            onChange={(e) => setCounterNoteInput(e.target.value)}
                            placeholder="Optional terms note..."
                            className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const parsedAmt = Math.trunc(Number(counterAmountInput));
                                if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
                                  setError('Enter a valid positive integer XAF counter-offer.');
                                  return;
                                }
                                handleOfferResponse(offer.id, 'counter', {
                                  counterAmountMinorUnits: parsedAmt,
                                  message: counterNoteInput.trim() || undefined,
                                });
                              }}
                              className="rounded-md bg-[#F28C28] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                            >
                              Send Counter
                            </button>
                            <button
                              type="button"
                              onClick={() => setCounterOfferId(null)}
                              className="rounded-md border border-[#E2E4DF] px-2.5 py-1.5 text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleOfferResponse(offer.id, 'accept')}
                            className="rounded-lg bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Accept Offer (Marks Under Offer)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCounterOfferId(offer.id);
                              setCounterAmountInput(String(offer.propertyAskingPriceMinorUnits));
                            }}
                            className="rounded-lg border border-[#F28C28] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141A17]"
                          >
                            Counter-Offer
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleOfferResponse(offer.id, 'reject', {
                                message: 'Offer declined by seller/agency.',
                              })
                            }
                            className="rounded-lg border border-[#B91C1C]/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C]"
                          >
                            Reject
                          </button>
                        </div>
                      )
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* KPI Metrics Grid (Single-Elevation, Tabular-Nums) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          { label: t.owner.totalListings, value: stats?.total ?? 0 },
          { label: t.owner.published, value: stats?.published ?? 0 },
          { label: t.owner.pendingApproval, value: stats?.pending ?? 0 },
          { label: t.owner.drafts, value: stats?.drafts ?? 0 },
          { label: t.owner.rejected, value: stats?.rejected ?? 0 },
          { label: t.owner.unavailable, value: stats?.unavailable ?? 0 },
          { label: t.owner.enquiries, value: stats?.totalEnquiries ?? 0 },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-[#E2E4DF] bg-white p-4">
            <p className="text-[11px] font-medium text-[#4B5750]">{kpi.label}</p>
            <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#141A17]">
              {loading ? '—' : kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Notifications Drawer */}
      {showNotifications && (
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[#141A17]">
              Listing Status Notifications
            </h3>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
          {notifications.length === 0 ? (
            <p className="mt-2 text-xs text-[#4B5750]">
              No listing status notifications recorded yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#EFEFEA]">
              {notifications.map((n) => (
                <div key={n.id} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-[#141A17]">
                      {language === 'fr' ? n.titleFr : n.titleEn}
                    </p>
                    <p className="mt-0.5 text-xs text-[#4B5750]">
                      {language === 'fr' ? n.bodyFr : n.bodyEn}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-[#78837C]">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkNotifRead(n.id)}
                      className="shrink-0 rounded border border-[#E2E4DF] px-2.5 py-1 text-[11px] font-semibold text-[#14532D]"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Resumable Wizard Drafts */}
      {(activeTab === 'all' || activeTab === 'drafts') && drafts.filter((d) => !d.propertyId).length > 0 && (
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5">
          <h3 className="font-display text-sm font-bold text-[#141A17]">
            Saved Wizard Drafts (Resume Later)
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {drafts
              .filter((d) => !d.propertyId)
              .map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-[#14532D]" />
                      <p className="truncate text-sm font-semibold text-[#141A17]">
                        {d.titlePreview || 'Untitled draft'}
                      </p>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[#4B5750]">
                      Step {d.wizardStep}/9 · {d.categorySlug || 'Unselected'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onResumeDraft(d)}
                      className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {t.owner.resumeDraft}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteWizardDraft(d.id)}
                      className="rounded-lg border border-[#B91C1C]/30 bg-white p-1.5 text-[#B91C1C]"
                      title="Delete draft"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 6 Status Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E4DF] bg-white p-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-[#14532D] text-white'
                : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
            }`}
          >
            {language === 'fr' ? tab.labelFr : tab.labelEn}
          </button>
        ))}
      </div>

      {/* Property List */}
      {filteredListings.length === 0 ? (
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-10 text-center">
          <p className="text-sm font-semibold text-[#141A17]">{t.owner.noListings}</p>
          <button
            type="button"
            onClick={onStartNewListing}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>{t.owner.listYourProperty}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredListings.map((item) => {
            const meta = LISTING_STATUS_META[item.moderationStatus] ?? LISTING_STATUS_META.draft;
            const allowedActions = getAllowedOwnerActions(
              item.moderationStatus,
              item.availabilityStatus,
              item.listingType,
            );
            const cover = item.images.find((i) => i.isCover)?.publicUrl ?? item.images[0]?.publicUrl ?? null;
            const itemAgency = agencies.find((a) => a.id === item.agencyId);

            return (
              <div
                key={item.id}
                className="flex flex-col gap-4 rounded-xl border border-[#E2E4DF] bg-white p-5 md:flex-row"
              >
                <div className="h-36 w-full shrink-0 overflow-hidden rounded-lg border border-[#E2E4DF] md:w-52">
                  <PropertyPhoto
                    src={cover}
                    alt={item.title}
                    categorySlug={item.categorySlug}
                    propertyType={item.propertyType}
                    language={language}
                    compact
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-[11px] uppercase tracking-wide text-[#4B5750]">
                        {language === 'fr' ? meta.labelFr : meta.labelEn}
                        {item.availabilityStatus !== 'available' ? ` · ${item.availabilityStatus}` : ''}
                        {item.agencyId && itemAgency ? ` · ${itemAgency.name}` : ''}
                      </p>
                      <h4 className="font-display text-base font-bold text-[#141A17]">
                        {item.title}
                      </h4>
                      <p className="text-xs text-[#4B5750]">
                        {item.neighbourhood ? `${item.neighbourhood}, ` : ''}
                        {item.cityName} · {item.categorySlug} · {item.enquiriesCount ?? 0} enquiries
                        {item.propertyVerificationStatus && item.propertyVerificationStatus !== 'NOT_SUBMITTED'
                          ? ` · Docs: ${item.propertyVerificationStatus}`
                          : ''}
                      </p>
                      <div className="mt-1.5">
                        <TrustBadgeBar badges={item.trustBadges} language={language} compact />
                      </div>
                    </div>

                    <p className="font-mono text-sm font-bold tabular-nums text-[#14532D]">
                      {formatMinorUnitsMoney(item.priceMinorUnits, item.currency, language)}
                      {item.rentalPeriod ? ` / ${item.rentalPeriod}` : ''}
                    </p>
                  </div>

                  {(item.rejectionReason || item.moderationNotes) &&
                    (item.moderationStatus === 'rejected' ||
                      item.moderationStatus === 'needs_correction' ||
                      item.moderationStatus === 'suspended') && (
                      <div className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] p-2.5 text-xs text-[#991B1B]">
                        <strong>Moderator note:</strong> {item.rejectionReason || item.moderationNotes}
                      </div>
                    )}

                  {/* Agency Responsible Agent Assignment */}
                  {item.agencyId && itemAgency?.canAssignAgents && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[#4B5750]">{t.owner.assignAgent}:</span>
                      <select
                        value={item.assignedAgentUserId ?? ''}
                        onChange={(e) =>
                          handlePropertyAction(item, 'assign_agent', e.target.value || null)
                        }
                        className="rounded-md border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs"
                      >
                        <option value="">Unassigned</option>
                        {itemAgency.members.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.fullName} ({m.agencyRole})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Status-Gated Owner Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {allowedActions.includes('view') && (
                      <button
                        type="button"
                        onClick={() => onInspectProperty(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                    )}

                    {allowedActions.includes('edit') && (
                      <button
                        type="button"
                        onClick={() => onEditListing(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#14532D] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                    )}

                    {allowedActions.includes('resubmit') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'resubmit')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> {t.owner.resubmit}
                      </button>
                    )}

                    {allowedActions.includes('mark_unavailable') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'mark_unavailable')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
                      >
                        <EyeOff className="h-3.5 w-3.5" /> {t.owner.markUnavailable}
                      </button>
                    )}

                    {allowedActions.includes('mark_available') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'mark_available')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#14532D]/40 bg-[#ECF5EF] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                      >
                        <Eye className="h-3.5 w-3.5" /> {t.owner.markAvailable}
                      </button>
                    )}

                    {allowedActions.includes('duplicate') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'duplicate')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                      >
                        <Copy className="h-3.5 w-3.5" /> {t.owner.duplicate}
                      </button>
                    )}

                    {allowedActions.includes('mark_under_offer') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'mark_under_offer')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#F28C28] bg-[#FEF9EE] px-3 py-1.5 text-xs font-semibold text-[#92400E]"
                      >
                        {language === 'fr' ? 'Marquer sous offre' : 'Mark Under Offer'}
                      </button>
                    )}

                    {allowedActions.includes('reopen_available') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'reopen_available')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#14532D]/40 bg-[#ECF5EF] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                      >
                        {language === 'fr' ? 'Remettre disponible' : 'Reopen Available'}
                      </button>
                    )}

                    {allowedActions.includes('declare_sold') && (
                      <button
                        type="button"
                        onClick={() => setConfirmSoldPropertyId(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#141A17] bg-[#141A17] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        {language === 'fr' ? 'Déclarer vendu' : 'Declare Sold'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => togglePropertyDocuments(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      <span>
                        {language === 'fr' ? 'Justificatifs privés' : 'Private Docs'} ({item.documentsCount ?? 0})
                      </span>
                    </button>

                    {item.propertyVerificationStatus !== 'VERIFIED' &&
                      item.propertyVerificationStatus !== 'PENDING' &&
                      item.propertyVerificationStatus !== 'UNDER_REVIEW' && (
                        <button
                          type="button"
                          onClick={() => handleRequestPropertyDocVerification(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#14532D]/35 bg-[#ECF5EF] px-3 py-1.5 text-xs font-semibold text-[#14532D]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>
                            {language === 'fr' ? 'Verifier documents du bien' : 'Request Doc Verification'}
                          </span>
                        </button>
                      )}

                    {allowedActions.includes('withdraw') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'withdraw')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C]"
                      >
                        {t.owner.withdraw}
                      </button>
                    )}

                    {allowedActions.includes('delete_draft') && (
                      <button
                        type="button"
                        onClick={() => handlePropertyAction(item, 'delete_draft')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {t.owner.deleteDraft}
                      </button>
                    )}
                  </div>

                  {confirmSoldPropertyId === item.id && (
                    <div className="mt-3 rounded-lg border border-[#B45309]/40 bg-[#FEF9EE] p-3 text-xs text-[#92400E] space-y-2">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                        <p>
                          <strong>Confirm Seller-Declared Sale:</strong> Declaring this property as sold removes it from active public discovery. RENTCAM records this as seller-declared and does not verify or execute legal property title transfer.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handlePropertyAction(item, 'declare_sold')}
                          className="rounded-md bg-[#141A17] px-3 py-1.5 font-semibold text-white"
                        >
                          Confirm Declare Sold
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSoldPropertyId(null)}
                          className="rounded-md border border-[#E2E4DF] bg-white px-3 py-1.5 font-semibold text-[#141A17]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {expandedDocsPropertyId === item.id && (
                    <div className="mt-3 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-xs space-y-2">
                      <p className="font-semibold text-[#141A17]">
                        Private Supporting Documents (Admin & Owner Access Only)
                      </p>
                      {docsLoadingId === item.id ? (
                        <RentcamSectionLoader label="Loading private documents…" compact />
                      ) : (docsByProperty[item.id] ?? []).length === 0 ? (
                        <p className="text-[#4B5750]">
                          No private documents uploaded yet. Edit the listing (Step 7) to upload title scans or site plans securely.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {(docsByProperty[item.id] ?? []).map((doc) => (
                            <div
                              key={doc.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E4DF] bg-white px-3 py-2"
                            >
                              <div>
                                <p className="font-semibold text-[#141A17]">{doc.title}</p>
                                <p className="text-[11px] text-[#4B5750]">
                                  {DOCUMENT_TYPE_META[doc.documentType]?.labelEn ?? doc.documentType} · Status:{' '}
                                  <span className="font-mono">{doc.reviewStatus}</span>
                                </p>
                              </div>
                              {doc.signedUrl && (
                                <a
                                  href={doc.signedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-md border border-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-[#14532D]"
                                >
                                  Open Signed Copy
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}
