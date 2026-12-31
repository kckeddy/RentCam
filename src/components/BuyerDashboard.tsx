import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  Eye,
  Gavel,
  MessageSquare,
  RefreshCw,
  Send,
} from 'lucide-react';
import { RentcamSkeletonStats } from './brand/RentcamLoader';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { LEGAL_DISCLAIMER_EN, LEGAL_DISCLAIMER_FR } from '../../shared/constants/marketplace';
import { getTranslations } from '../../shared/i18n/translations';
import { formatDoualaDateTime } from '../../shared/validation/transactions';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  BuyerDashboardSummary,
  ConversationMessageRecord,
  ConversationRecord,
  PropertyListing,
} from '../../shared/types/marketplace';
import { PropertyPhoto } from './PropertyMedia';

type BuyerHubTab = 'offers' | 'viewings' | 'messages' | 'saved' | 'notifications';

export function BuyerDashboard({
  language,
  session,
  onOpenAuth,
  onSelectProperty,
  onOpenFullMessaging,
  initialTab,
  navigationNonce,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  onSelectProperty: (prop: PropertyListing) => void;
  onOpenFullMessaging?: (conversationId?: string) => void;
  initialTab?: BuyerHubTab;
  navigationNonce?: number;
}) {
  const t = getTranslations(language);
  const [activeTab, setActiveTab] = useState<BuyerHubTab>(initialTab ?? 'offers');
  const [data, setData] = useState<BuyerDashboardSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, navigationNonce]);

  // Conversation thread drawer state
  const [selectedConv, setSelectedConv] = useState<ConversationRecord | null>(null);
  const [messages, setMessages] = useState<ConversationMessageRecord[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const loadBuyerDashboard = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/buyer/dashboard', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to load Buyer Hub.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Buyer Hub.');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    loadBuyerDashboard();
  }, [loadBuyerDashboard]);

  const loadThread = async (conv: ConversationRecord) => {
    if (!session?.access_token) return;
    setSelectedConv(conv);
    const res = await fetch(`/api/transactions/conversations/${conv.id}/messages`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      const json = await res.json();
      setMessages(json.messages ?? []);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedConv || !replyText.trim()) return;
    setSendingMsg(true);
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
      setMessages((prev) => [...prev, json.message]);
      setReplyText('');
      loadBuyerDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleOfferAction = async (
    offerId: string,
    action: 'accept_counter' | 'reject' | 'withdraw',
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
      body: JSON.stringify({ action }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to update offer.');
      return;
    }
    setFeedback(`Purchase offer updated (${action.replace(/_/g, ' ')}).`);
    loadBuyerDashboard();
  };

  const handleViewingAction = async (
    viewingId: string,
    action: 'accept' | 'reject' | 'cancel',
    notes?: string,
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
      body: JSON.stringify({ action, notes }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to update viewing.');
      return;
    }
    setFeedback(`Viewing appointment updated.`);
    loadBuyerDashboard();
  };

  if (!session) {
    return (
      <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center">
        <h2 className="font-display text-xl font-bold text-[#141A17]">
          {t.transactions.buyerDashboardTab}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4B5750]">
          Sign in to manage purchase offers, view scheduled property inspections, message sellers, and review saved properties.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0F4224]"
        >
          {t.auth.signInCta}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E4DF] bg-white p-6">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            {t.transactions.buyerDashboardTab}
          </h2>
          <p className="mt-1 text-sm text-[#4B5750]">
            Track your offers, viewing appointments (Africa/Douala), seller messages, and saved listings.
          </p>
        </div>
        <button
          type="button"
          onClick={loadBuyerDashboard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2 text-xs font-semibold text-[#14532D]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      {loading && !data ? (
        <RentcamSkeletonStats count={5} columnsClassName="grid-cols-2 sm:grid-cols-5" />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 rentcam-fade-in">
          {[
            { label: 'Purchase Offers', value: data?.offers.length ?? 0 },
            { label: 'Viewings', value: data?.viewings.length ?? 0 },
            { label: 'Conversations', value: data?.conversations.length ?? 0 },
            { label: 'Saved Properties', value: data?.savedProperties.length ?? 0 },
            { label: 'Recently Viewed', value: data?.recentlyViewed.length ?? 0 },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-[#E2E4DF] bg-white p-4 rentcam-card-hover">
              <p className="text-[11px] font-medium text-[#4B5750]">{kpi.label}</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                {kpi.value}
              </p>
            </div>
          ))}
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
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-[#E2E4DF] bg-white p-2">
        {(
          [
            { id: 'offers', label: `Offers (${data?.offers.length ?? 0})`, icon: Gavel },
            { id: 'viewings', label: `Viewings (${data?.viewings.length ?? 0})`, icon: Calendar },
            { id: 'messages', label: `Messages (${data?.conversations.length ?? 0})`, icon: MessageSquare },
            { id: 'saved', label: `Saved & Viewed`, icon: Bookmark },
            { id: 'notifications', label: `Alerts (${data?.notifications.length ?? 0})`, icon: Bell },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
                activeTab === tab.id
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#4B5750] hover:bg-[#F7F7F5] hover:text-[#141A17]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB: OFFERS */}
      {activeTab === 'offers' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#F28C28]/40 bg-[#FAF6EC] p-3.5 text-xs text-[#6B4F12]">
            {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
          </div>

          {!data || data.offers.length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-sm text-[#4B5750]">
              You have not submitted any purchase offers yet. Open any property, land plot, or commercial sale listing to submit an offer.
            </div>
          ) : (
            data.offers.map((offer) => (
              <div
                key={offer.id}
                className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wide text-[#4B5750]">
                      {offer.status} · {offer.propertyCity} · Seller: {offer.sellerName}
                    </p>
                    <h3 className="font-display text-base font-bold text-[#141A17]">
                      {offer.propertyTitle}
                    </h3>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-base font-bold tabular-nums text-[#14532D]">
                      Offer: {formatMinorUnitsMoney(offer.offerAmountMinorUnits, offer.currency, language)}
                    </p>
                    {offer.counterAmountMinorUnits !== null && (
                      <p className="font-mono text-xs font-semibold tabular-nums text-[#B45309]">
                        Counter-Offer: {formatMinorUnitsMoney(offer.counterAmountMinorUnits, offer.currency, language)}
                      </p>
                    )}
                    <p className="font-mono text-[11px] text-[#78837C]">
                      Asking: {formatMinorUnitsMoney(offer.propertyAskingPriceMinorUnits, offer.currency, language)}
                    </p>
                  </div>
                </div>

                {offer.sellerNotes && (
                  <p className="rounded-lg bg-[#F7F7F5] p-2.5 text-xs text-[#4B5750]">
                    <strong>Seller response:</strong> {offer.sellerNotes}
                  </p>
                )}

                {offer.history.length > 0 && (
                  <div className="border-t border-[#EFEFEA] pt-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#78837C]">
                      Offer History
                    </p>
                    <div className="mt-1.5 space-y-1 text-xs text-[#4B5750]">
                      {offer.history.map((h) => (
                        <p key={h.id} className="font-mono text-[11px]">
                          {formatDoualaDateTime(h.createdAt, language)} · {h.toStatus} ·{' '}
                          {formatMinorUnitsMoney(h.amountMinorUnits, offer.currency, language)}
                          {h.notes ? ` — ${h.notes}` : ''}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {offer.status === 'COUNTERED' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOfferAction(offer.id, 'accept_counter')}
                        className="rounded-lg bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        {t.transactions.acceptCounterAction}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOfferAction(offer.id, 'reject')}
                        className="rounded-lg border border-[#B91C1C]/30 px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C]"
                      >
                        Decline Counter
                      </button>
                    </>
                  )}
                  {(offer.status === 'PENDING' || offer.status === 'COUNTERED') && (
                    <button
                      type="button"
                      onClick={() => handleOfferAction(offer.id, 'withdraw')}
                      className="rounded-lg border border-[#E2E4DF] px-3.5 py-1.5 text-xs font-semibold text-[#4B5750]"
                    >
                      {t.transactions.withdrawOfferAction}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: VIEWINGS */}
      {activeTab === 'viewings' && (
        <div className="space-y-4">
          {!data || data.viewings.length === 0 ? (
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-8 text-center text-sm text-[#4B5750]">
              No property viewing appointments scheduled yet.
            </div>
          ) : (
            data.viewings.map((v) => (
              <div key={v.id} className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wide text-[#4B5750]">
                      {v.status} · {v.propertyCity} · {v.sellerName}
                    </p>
                    <h3 className="font-display text-base font-bold text-[#141A17]">
                      {v.propertyTitle}
                    </h3>
                    <p className="mt-1 font-mono text-xs text-[#14532D]">
                      {formatDoualaDateTime(v.scheduledStartAt, language)} ({v.timezone})
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {v.status === 'rescheduled' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleViewingAction(v.id, 'accept')}
                          className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirm New Time
                        </button>
                        <button
                          type="button"
                          onClick={() => handleViewingAction(v.id, 'reject', 'Time does not fit schedule')}
                          className="rounded-lg border border-[#B91C1C]/30 px-3 py-1.5 text-xs font-semibold text-[#B91C1C]"
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {(v.status === 'pending' || v.status === 'accepted' || v.status === 'confirmed') && (
                      <button
                        type="button"
                        onClick={() => handleViewingAction(v.id, 'cancel', 'Cancelled by buyer')}
                        className="rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
                      >
                        Cancel Viewing
                      </button>
                    )}
                  </div>
                </div>
                {v.proposedAlternateDate && v.status === 'rescheduled' && (
                  <p className="rounded-lg bg-[#FAF6EC] p-2.5 text-xs text-[#6B4F12]">
                    Seller proposed alternate slot:{' '}
                    <strong className="font-mono">
                      {v.proposedAlternateDate} at {v.proposedAlternateTime} (Africa/Douala)
                    </strong>
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: MESSAGES */}
      {activeTab === 'messages' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-2 rounded-xl border border-[#E2E4DF] bg-white p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#141A17]">Threads</h3>
              {onOpenFullMessaging && (
                <button
                  type="button"
                  onClick={() => onOpenFullMessaging(selectedConv?.id)}
                  className="text-[11px] font-semibold text-[#14532D] hover:underline"
                >
                  {language === 'fr' ? 'Ouvrir messagerie temps reel' : 'Open Full Messenger'}
                </button>
              )}
            </div>
            {!data || data.conversations.length === 0 ? (
              <p className="text-xs text-[#4B5750]">No active seller conversations yet.</p>
            ) : (
              data.conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => loadThread(conv)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    selectedConv?.id === conv.id
                      ? 'border-[#14532D] bg-[#ECF5EF]'
                      : 'border-[#E2E4DF] bg-[#F7F7F5] hover:border-[#14532D]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-bold text-[#141A17]">{conv.propertyTitle}</p>
                    {conv.buyerUnreadCount > 0 && (
                      <span className="rounded bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] text-white">
                        {conv.buyerUnreadCount}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#4B5750]">
                    {conv.agencyName || conv.sellerName} · {conv.propertyCity}
                  </p>
                  <p className="mt-1 line-clamp-1 text-xs text-[#4B5750]">{conv.lastMessagePreview}</p>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-[#E2E4DF] bg-white p-5 lg:col-span-7">
            {!selectedConv ? (
              <p className="my-12 text-center text-xs text-[#4B5750]">
                Select a conversation thread to view messages and reply to the seller or agency.
              </p>
            ) : (
              <>
                <div className="border-b border-[#EFEFEA] pb-3">
                  <p className="font-display text-sm font-bold text-[#141A17]">
                    {selectedConv.propertyTitle}
                  </p>
                  <p className="text-xs text-[#4B5750]">
                    With {selectedConv.agencyName || selectedConv.sellerName} ·{' '}
                    {formatMinorUnitsMoney(selectedConv.propertyPriceMinorUnits, 'XAF', language)}
                  </p>
                </div>

                <div className="my-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
                  {messages.map((m) => {
                    const isMine = m.senderUserId === session.user.id;
                    return (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-xl p-3 text-xs ${
                          isMine
                            ? 'ml-auto bg-[#14532D] text-white'
                            : 'bg-[#F7F7F5] text-[#141A17]'
                        }`}
                      >
                        <p>{m.body}</p>
                        <p
                          className={`mt-1 font-mono text-[10px] ${
                            isMine ? 'text-white/70' : 'text-[#78837C]'
                          }`}
                        >
                          {formatDoualaDateTime(m.createdAt, language)}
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
                    placeholder="Write a reply..."
                    className="flex-1 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#141A17]"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB: SAVED & RECENTLY VIEWED */}
      {activeTab === 'saved' && (
        <div className="space-y-6">
          <div>
            <h3 className="mb-3 font-display text-base font-bold text-[#141A17]">
              Saved Properties ({data?.savedProperties.length ?? 0})
            </h3>
            {!data || data.savedProperties.length === 0 ? (
              <p className="rounded-xl border border-[#E2E4DF] bg-white p-6 text-xs text-[#4B5750]">
                No saved properties yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {data.savedProperties.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => onSelectProperty(prop)}
                    className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-white text-left hover:border-[#14532D]"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <PropertyPhoto
                        src={prop.images.find((i) => i.isCover)?.publicUrl ?? prop.images[0]?.publicUrl}
                        alt={prop.title}
                        categorySlug={prop.categorySlug}
                        propertyType={prop.propertyType}
                        language={language}
                      />
                    </div>
                    <div className="p-3.5">
                      <p className="font-mono text-sm font-bold text-[#14532D]">
                        {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-[#141A17]">
                        {prop.title}
                      </p>
                      <p className="text-xs text-[#4B5750]">{prop.cityName}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-[#141A17]">
              <Eye className="h-4 w-4 text-[#14532D]" />
              <span>Recently Viewed ({data?.recentlyViewed.length ?? 0})</span>
            </h3>
            {!data || data.recentlyViewed.length === 0 ? (
              <p className="rounded-xl border border-[#E2E4DF] bg-white p-6 text-xs text-[#4B5750]">
                Properties you inspect appear here.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {data.recentlyViewed.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => onSelectProperty(prop)}
                    className="overflow-hidden rounded-xl border border-[#E2E4DF] bg-white text-left hover:border-[#14532D]"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <PropertyPhoto
                        src={prop.images.find((i) => i.isCover)?.publicUrl ?? prop.images[0]?.publicUrl}
                        alt={prop.title}
                        categorySlug={prop.categorySlug}
                        propertyType={prop.propertyType}
                        language={language}
                      />
                    </div>
                    <div className="p-3.5">
                      <p className="font-mono text-sm font-bold text-[#14532D]">
                        {formatMinorUnitsMoney(prop.priceMinorUnits, prop.currency, language)}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-[#141A17]">
                        {prop.title}
                      </p>
                      <p className="text-xs text-[#4B5750]">{prop.cityName}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: NOTIFICATIONS */}
      {activeTab === 'notifications' && (
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 divide-y divide-[#EFEFEA]">
          {!data || data.notifications.length === 0 ? (
            <p className="py-4 text-xs text-[#4B5750]">No transaction alerts yet.</p>
          ) : (
            data.notifications.map((n) => (
              <div key={n.id} className="py-3">
                <p className="text-xs font-semibold text-[#141A17]">
                  {language === 'fr' ? n.titleFr : n.titleEn}
                </p>
                <p className="mt-0.5 text-xs text-[#4B5750]">
                  {language === 'fr' ? n.bodyFr : n.bodyEn}
                </p>
                <p className="mt-1 font-mono text-[10px] text-[#78837C]">
                  {formatDoualaDateTime(n.createdAt, language)}
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
