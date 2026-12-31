import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ChevronDown,
  ChevronUp,
  HelpCircle,
  LifeBuoy,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { RentcamSkeletonList } from './brand/RentcamLoader';
import { getTranslations } from '../../shared/i18n/translations';
import { formatDoualaTimestamp } from '../../shared/validation/communication';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  SupportFaqItem,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRecord,
} from '../../shared/types/communication';

const TICKET_CATEGORIES: { id: SupportTicketCategory; en: string; fr: string }[] = [
  { id: 'account', en: 'Account & Sign-in', fr: 'Compte & Connexion' },
  { id: 'listing', en: 'Property Listings', fr: 'Annonces' },
  { id: 'reservation', en: 'Guesthouse Reservations', fr: 'Reservations' },
  { id: 'payment_readiness', en: 'Payments & XAF Pricing', fr: 'Paiements & XAF' },
  { id: 'verification', en: 'Identity / Agency Verification', fr: 'Verification' },
  { id: 'safety_report', en: 'Trust & Fraud Safety', fr: 'Securite & Fraude' },
  { id: 'technical', en: 'Technical / Map Issue', fr: 'Technique / Carte' },
  { id: 'other', en: 'Other Support Request', fr: 'Autre demande' },
];

export function SupportCentre({
  language,
  session,
  onOpenAuth,
  initialTicketId,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  initialTicketId?: string | null;
}) {
  const t = getTranslations(language);

  const [faqQuery, setFaqQuery] = useState('');
  const [faqCategory, setFaqCategory] = useState('all');
  const [faqs, setFaqs] = useState<SupportFaqItem[]>([]);
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<{
    noticeEn: string;
    noticeFr: string;
  } | null>(null);

  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [activeTicket, setActiveTicket] = useState<SupportTicketRecord | null>(null);
  const [loadingTickets, setLoadingTickets] = useState(false);

  const [ticketCat, setTicketCat] = useState<SupportTicketCategory>('listing');
  const [ticketPriority, setTicketPriority] = useState<SupportTicketPriority>('normal');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadFaqs = useCallback(async () => {
    const params = new URLSearchParams();
    if (faqQuery.trim()) params.set('q', faqQuery.trim());
    if (faqCategory !== 'all') params.set('category', faqCategory);
    const res = await fetch(`/api/support/faqs?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      setFaqs(json.faqs ?? []);
      setPaymentNotice(json.paymentReadiness ?? null);
    }
  }, [faqQuery, faqCategory]);

  const loadTickets = useCallback(async () => {
    if (!session?.access_token) return;
    setLoadingTickets(true);
    try {
      const res = await fetch('/api/support/tickets', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setTickets(json.tickets ?? []);
      }
    } finally {
      setLoadingTickets(false);
    }
  }, [session?.access_token]);

  const openTicketDetail = useCallback(
    async (ticketId: string) => {
      if (!session?.access_token) return;
      const res = await fetch(`/api/support/tickets/${ticketId}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ticket) {
        setActiveTicket(json.ticket);
      }
    },
    [session?.access_token],
  );

  useEffect(() => {
    void loadFaqs();
  }, [loadFaqs]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (initialTicketId && session?.access_token) {
      void openTicketDetail(initialTicketId);
    }
  }, [initialTicketId, session?.access_token, openTicketDetail]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) {
      onOpenAuth();
      return;
    }
    setSubmittingTicket(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          category: ticketCat,
          priority: ticketPriority,
          subject: ticketSubject.trim(),
          description: ticketDesc.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to create support ticket.');
      setTicketSubject('');
      setTicketDesc('');
      setFeedback(`Support ticket ${json.ticket.ticketNumber} opened.`);
      await loadTickets();
      await openTicketDetail(json.ticket.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create support ticket.');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleReplyTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !activeTicket || !replyText.trim()) return;
    setSendingReply(true);
    setError(null);
    try {
      const res = await fetch(`/api/support/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ body: replyText.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to send reply.');
      setReplyText('');
      await openTicketDetail(activeTicket.id);
      await loadTickets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleCloseTicket = async (ticketId: string) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/support/tickets/${ticketId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ status: 'CLOSED' }),
    });
    if (res.ok) {
      await openTicketDetail(ticketId);
      await loadTickets();
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#141A17]">
              {t.communication.supportTitle}
            </h2>
            <p className="mt-1 text-xs text-[#4B5750]">{t.communication.supportSubtitle}</p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[#F28C28]/40 bg-[#FAF6EC] px-3.5 py-2 text-xs text-[#6B4F12]">
            <Wallet className="h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{t.communication.paymentReadinessTitle}</p>
              <p className="text-[11px]">
                {paymentNotice
                  ? language === 'fr'
                    ? paymentNotice.noticeFr
                    : paymentNotice.noticeEn
                  : t.communication.paymentReadinessNote}
              </p>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs font-medium text-[#991B1B]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] p-3 text-xs font-medium text-[#14532D]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Searchable FAQ Guide */}
        <div className="space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-5 lg:col-span-6">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#14532D]" />
            <h3 className="font-display text-base font-bold text-[#141A17]">
              {language === 'fr' ? 'Questions frequentes (FAQ)' : 'Cameroon Marketplace FAQs'}
            </h3>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2">
              <Search className="h-3.5 w-3.5 text-[#4B5750]" />
              <input
                type="search"
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
                placeholder={language === 'fr' ? 'Rechercher dans la FAQ...' : 'Search help topics...'}
                className="w-full bg-transparent text-xs text-[#141A17] focus:outline-none"
              />
            </div>
            <select
              value={faqCategory}
              onChange={(e) => setFaqCategory(e.target.value)}
              className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold"
            >
              <option value="all">All Topics</option>
              <option value="general">General</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {language === 'fr' ? c.fr : c.en}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-[#EFEFEA] rounded-xl border border-[#E2E4DF]">
            {faqs.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="p-3.5">
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#141A17]"
                  >
                    <span>{language === 'fr' ? item.questionFr : item.questionEn}</span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-[#14532D]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[#4B5750]" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="mt-2 text-xs leading-relaxed text-[#4B5750]">
                      {language === 'fr' ? item.answerFr : item.answerEn}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Support Tickets Panel */}
        <div className="space-y-5 lg:col-span-6">
          {/* Open New Private Ticket */}
          <div className="rounded-2xl border border-[#E2E4DF] bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <LifeBuoy className="h-4 w-4 text-[#14532D]" />
                <h3 className="font-display text-base font-bold text-[#141A17]">
                  {t.communication.createTicketCta}
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14532D]">
                <ShieldCheck className="h-3.5 w-3.5" /> Private Support
              </span>
            </div>

            {!session ? (
              <div className="rounded-xl bg-[#F7F7F5] p-4 text-xs text-[#4B5750]">
                <p>Sign in to submit and track private support tickets with the RENTCAM team.</p>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="mt-3 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white"
                >
                  {t.auth.signInCta}
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreateTicket} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <select
                    value={ticketCat}
                    onChange={(e) => setTicketCat(e.target.value as SupportTicketCategory)}
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold"
                  >
                    {TICKET_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {language === 'fr' ? c.fr : c.en}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ticketPriority}
                    onChange={(e) => setTicketPriority(e.target.value as SupportTicketPriority)}
                    className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold"
                  >
                    <option value="low">Low Priority</option>
                    <option value="normal">Normal Priority</option>
                    <option value="high">High Priority</option>
                    <option value="urgent">Urgent (Safety / Access)</option>
                  </select>
                </div>

                <input
                  type="text"
                  required
                  minLength={4}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Short summary of your issue..."
                  className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs"
                />

                <textarea
                  required
                  minLength={12}
                  rows={3}
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                  placeholder="Describe what happened, including any listing reference or reservation code..."
                  className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-xs"
                />

                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
                >
                  {submittingTicket ? 'Submitting...' : t.communication.createTicketCta}
                </button>
              </form>
            )}
          </div>

          {/* My Tickets & Active Thread */}
          {session && (
            <div className="rounded-2xl border border-[#E2E4DF] bg-white p-5 space-y-4">
              <h3 className="font-display text-base font-bold text-[#141A17]">
                {t.communication.myTicketsTitle} ({tickets.length})
              </h3>

              {loadingTickets ? (
                <RentcamSkeletonList rows={3} />
              ) : tickets.length === 0 ? (
                <p className="text-xs text-[#4B5750]">You have not opened any support tickets yet.</p>
              ) : (
                <div className="space-y-2">
                  {tickets.map((tk) => (
                    <button
                      key={tk.id}
                      type="button"
                      onClick={() => openTicketDetail(tk.id)}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        activeTicket?.id === tk.id
                          ? 'border-[#14532D] bg-[#ECF5EF]'
                          : 'border-[#E2E4DF] bg-[#F7F7F5] hover:border-[#14532D]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#14532D]">
                          {tk.ticketNumber} · {tk.category.replace(/_/g, ' ')}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#141A17]">
                          {tk.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[#141A17]">{tk.subject}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#78837C]">
                        Updated {formatDoualaTimestamp(tk.lastReplyAt, language)}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {activeTicket && (
                <div className="space-y-3 border-t border-[#EFEFEA] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[11px] font-bold text-[#14532D]">
                        {activeTicket.ticketNumber} · {activeTicket.status}
                      </p>
                      <h4 className="font-display text-sm font-bold text-[#141A17]">
                        {activeTicket.subject}
                      </h4>
                    </div>
                    {activeTicket.status !== 'CLOSED' && (
                      <button
                        type="button"
                        onClick={() => handleCloseTicket(activeTicket.id)}
                        className="rounded-lg border border-[#E2E4DF] px-3 py-1 text-[11px] font-semibold text-[#4B5750] hover:text-[#141A17]"
                      >
                        Close Ticket
                      </button>
                    )}
                  </div>

                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {(activeTicket.messages ?? []).map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl p-3 text-xs ${
                          m.senderRole === 'user'
                            ? 'ml-auto max-w-[90%] bg-[#14532D] text-white'
                            : 'mr-auto max-w-[90%] border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                        }`}
                      >
                        <p className="font-semibold text-[10px] opacity-80">{m.senderName}</p>
                        <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                        <p className="mt-1 font-mono text-[10px] opacity-70">
                          {formatDoualaTimestamp(m.createdAt, language)}
                        </p>
                      </div>
                    ))}
                  </div>

                  {activeTicket.status !== 'CLOSED' && (
                    <form onSubmit={handleReplyTicket} className="flex gap-2">
                      <input
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Reply to RENTCAM Support..."
                        className="flex-1 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Reply</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
