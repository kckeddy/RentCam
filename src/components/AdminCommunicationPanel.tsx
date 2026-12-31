import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  BellRing,
  CalendarClock,
  LifeBuoy,
  Mail,
  Megaphone,
  Play,
  RefreshCw,
  Send,
} from 'lucide-react';
import { formatDoualaTimestamp } from '../../shared/validation/communication';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  AdminAnnouncementRecord,
  AnnouncementAudience,
  EmailProviderStatus,
  PushProviderStatus,
  ScheduledReminderLogRecord,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
} from '../../shared/types/communication';

export function AdminCommunicationPanel({
  language,
  session,
  initialSubTab,
  navigationNonce,
}: {
  language: SupportedLanguage;
  session: Session | null;
  initialSubTab?: 'support' | 'announcements' | 'audit';
  navigationNonce?: number;
}) {
  const [subTab, setSubTab] = useState<'support' | 'announcements' | 'audit'>(initialSubTab ?? 'support');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab, navigationNonce]);

  // Support Queue
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>('all');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketRecord | null>(null);
  const [adminReplyBody, setAdminReplyBody] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);

  // Announcements
  const [announcements, setAnnouncements] = useState<AdminAnnouncementRecord[]>([]);
  const [titleEn, setTitleEn] = useState('');
  const [titleFr, setTitleFr] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [bodyFr, setBodyFr] = useState('');
  const [audience, setAudience] = useState<AnnouncementAudience>('all_users');
  const [isMarketing, setIsMarketing] = useState(false);
  const [isEssentialNotice, setIsEssentialNotice] = useState(true);
  const [publishMode, setPublishMode] = useState<'publish_now' | 'schedule' | 'draft'>('publish_now');
  const [scheduledForInput, setScheduledForInput] = useState('');
  const [creatingAnn, setCreatingAnn] = useState(false);

  // Delivery & Scheduler Audit
  const [emailProvider, setEmailProvider] = useState<EmailProviderStatus | null>(null);
  const [pushProvider, setPushProvider] = useState<PushProviderStatus | null>(null);
  const [recentEmails, setRecentEmails] = useState<Array<Record<string, unknown>>>([]);
  const [recentReminders, setRecentReminders] = useState<ScheduledReminderLogRecord[]>([]);
  const [runningReminders, setRunningReminders] = useState(false);

  const loadData = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    const headers = { Authorization: `Bearer ${session.access_token}` };
    try {
      const [tRes, aRes, sRes] = await Promise.all([
        fetch(`/api/admin/support/tickets?status=${encodeURIComponent(ticketStatusFilter)}`, { headers }),
        fetch('/api/admin/announcements', { headers }),
        fetch('/api/admin/communications/status', { headers }),
      ]);
      const [tJson, aJson, sJson] = await Promise.all([
        tRes.json().catch(() => ({})),
        aRes.json().catch(() => ({})),
        sRes.json().catch(() => ({})),
      ]);
      if (tRes.ok) setTickets(tJson.tickets ?? []);
      if (aRes.ok) setAnnouncements(aJson.announcements ?? []);
      if (sRes.ok) {
        setEmailProvider(sJson.emailProvider ?? null);
        setPushProvider(sJson.pushProvider ?? null);
        setRecentEmails(sJson.recentEmails ?? []);
        setRecentReminders(sJson.recentReminders ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load communications workspace.');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, ticketStatusFilter]);

  const inspectTicket = async (ticketId: string) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/support/tickets/${ticketId}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ticket) setSelectedTicket(json.ticket);
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpdateTicketMeta = async (
    ticketId: string,
    patch: { status?: SupportTicketStatus; priority?: SupportTicketPriority },
  ) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/support/tickets/${ticketId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(patch),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Could not update ticket.');
      return;
    }
    setFeedback('Ticket updated.');
    await Promise.all([inspectTicket(ticketId), loadData()]);
  };

  const handlePostAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !selectedTicket || !adminReplyBody.trim()) return;
    const res = await fetch(`/api/support/tickets/${selectedTicket.id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        body: adminReplyBody.trim(),
        isInternalNote: replyInternal,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to post reply.');
      return;
    }
    setAdminReplyBody('');
    setReplyInternal(false);
    setFeedback(replyInternal ? 'Internal staff note saved.' : 'Reply dispatched to user.');
    await Promise.all([inspectTicket(selectedTicket.id), loadData()]);
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    setCreatingAnn(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/announcements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          titleEn: titleEn.trim(),
          titleFr: titleFr.trim(),
          bodyEn: bodyEn.trim(),
          bodyFr: bodyFr.trim(),
          targetAudience: audience,
          isMarketing,
          isEssentialNotice,
          publishMode,
          scheduledFor:
            publishMode === 'schedule' && scheduledForInput
              ? new Date(scheduledForInput).toISOString()
              : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to save announcement.');
      setTitleEn('');
      setTitleFr('');
      setBodyEn('');
      setBodyFr('');
      setScheduledForInput('');
      setFeedback(
        publishMode === 'publish_now'
          ? `Announcement published (${json.deliveryStats?.notifiedCount ?? 0} recipients notified).`
          : 'Announcement saved.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save announcement.');
    } finally {
      setCreatingAnn(false);
    }
  };

  const handlePublishExisting = async (id: string) => {
    if (!session?.access_token) return;
    const res = await fetch(`/api/admin/announcements/${id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (res.ok) {
      setFeedback('Announcement published to target audience.');
      await loadData();
    }
  };

  const handleCancelScheduled = async (id: string) => {
    if (!session?.access_token) return;
    await fetch(`/api/admin/announcements/${id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    await loadData();
  };

  const handleRunRemindersNow = async () => {
    if (!session?.access_token) return;
    setRunningReminders(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/communications/run-reminders', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Scheduler run failed.');
      setFeedback(
        `Scheduler pass complete: ${json.summary?.sentCount ?? 0} dispatched, ${json.summary?.expiredHoldsCount ?? 0} holds expired, ${json.summary?.publishedAnnouncements ?? 0} scheduled announcements published.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scheduler run failed.');
    } finally {
      setRunningReminders(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E4DF] bg-white p-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('support')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              subTab === 'support'
                ? 'bg-[#14532D] text-white'
                : 'bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            <LifeBuoy className="h-3.5 w-3.5" />
            <span>Support Tickets ({tickets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('announcements')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              subTab === 'announcements'
                ? 'bg-[#14532D] text-white'
                : 'bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            <Megaphone className="h-3.5 w-3.5" />
            <span>Announcements ({announcements.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              subTab === 'audit'
                ? 'bg-[#14532D] text-white'
                : 'bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Email / Push & Reminders</span>
          </button>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17] hover:border-[#14532D] hover:bg-[#ECF5EF] rentcam-press"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#14532D] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>
      {loading && <div aria-hidden="true" className="rounded-full rentcam-loading-hairline" />}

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

      {/* TAB 1: SUPPORT QUEUE */}
      {subTab === 'support' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#141A17]">Ticket Queue</h3>
              <select
                value={ticketStatusFilter}
                onChange={(e) => setTicketStatusFilter(e.target.value)}
                className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold"
              >
                <option value="all">All Statuses</option>
                <option value="OPEN">OPEN</option>
                <option value="IN_PROGRESS">IN PROGRESS</option>
                <option value="WAITING_FOR_USER">WAITING FOR USER</option>
                <option value="RESOLVED">RESOLVED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </div>

            <div className="max-h-[480px] space-y-2 overflow-y-auto">
              {tickets.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#4B5750]">No support tickets match filter.</p>
              ) : (
                tickets.map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => inspectTicket(tk.id)}
                    className={`w-full rounded-xl border p-3 text-left ${
                      selectedTicket?.id === tk.id
                        ? 'border-[#14532D] bg-[#ECF5EF]'
                        : 'border-[#E2E4DF] bg-[#F7F7F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                      <span className="font-bold text-[#14532D]">{tk.ticketNumber}</span>
                      <span className="rounded bg-white px-2 py-0.5 font-bold uppercase text-[#141A17]">
                        {tk.status} · {tk.priority}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[#141A17]">{tk.subject}</p>
                    <p className="mt-0.5 text-[11px] text-[#4B5750]">
                      {tk.userName || tk.userEmail || tk.userId.slice(0, 8)} ·{' '}
                      {tk.category.replace(/_/g, ' ')}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 lg:col-span-7">
            {!selectedTicket ? (
              <p className="py-16 text-center text-xs text-[#4B5750]">
                Select a ticket on the left to inspect conversation, update status, or post internal staff notes.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEFEA] pb-3">
                  <div>
                    <p className="font-mono text-xs font-bold text-[#14532D]">
                      {selectedTicket.ticketNumber} · {selectedTicket.userName || 'Member'} ({selectedTicket.userEmail || ''})
                    </p>
                    <h4 className="font-display text-base font-bold text-[#141A17]">
                      {selectedTicket.subject}
                    </h4>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <select
                      value={selectedTicket.status}
                      onChange={(e) =>
                        handleUpdateTicketMeta(selectedTicket.id, {
                          status: e.target.value as SupportTicketStatus,
                        })
                      }
                      className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="WAITING_FOR_USER">WAITING_FOR_USER</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                    <select
                      value={selectedTicket.priority}
                      onChange={(e) =>
                        handleUpdateTicketMeta(selectedTicket.id, {
                          priority: e.target.value as SupportTicketPriority,
                        })
                      }
                      className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                </div>

                <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {(selectedTicket.messages ?? []).map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl p-3 text-xs ${
                        m.isInternalNote
                          ? 'border border-[#F28C28]/40 bg-[#FAF6EC] text-[#6B4F12]'
                          : m.senderRole === 'user'
                            ? 'border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                            : 'bg-[#14532D] text-white'
                      }`}
                    >
                      <p className="text-[10px] font-bold uppercase opacity-80">
                        {m.senderName} {m.isInternalNote ? '· INTERNAL STAFF NOTE' : ''}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                      <p className="mt-1 font-mono text-[10px] opacity-70">
                        {formatDoualaTimestamp(m.createdAt, language)}
                      </p>
                    </div>
                  ))}
                </div>

                <form onSubmit={handlePostAdminReply} className="space-y-2 border-t border-[#EFEFEA] pt-3">
                  <textarea
                    rows={2}
                    value={adminReplyBody}
                    onChange={(e) => setAdminReplyBody(e.target.value)}
                    placeholder={
                      replyInternal
                        ? 'Add internal admin note (hidden from user)...'
                        : 'Write a public support reply (triggers in-app + email notification)...'
                    }
                    className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-2.5 text-xs"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B4F12]">
                      <input
                        type="checkbox"
                        checked={replyInternal}
                        onChange={(e) => setReplyInternal(e.target.checked)}
                        className="accent-[#F28C28]"
                      />
                      <span>Internal staff note only</span>
                    </label>
                    <button
                      type="submit"
                      disabled={!adminReplyBody.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{replyInternal ? 'Save Internal Note' : 'Send Support Reply'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ANNOUNCEMENTS */}
      {subTab === 'announcements' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateAnnouncement}
            className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-5 lg:col-span-5"
          >
            <h3 className="font-display text-base font-bold text-[#141A17]">
              Broadcast Platform Announcement
            </h3>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as AnnouncementAudience)}
                className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold"
              >
                <option value="all_users">All Users</option>
                <option value="property_owners">Property Owners & Agents</option>
                <option value="tenants_buyers">Tenants & Buyers</option>
                <option value="agencies">Real Estate Agencies</option>
                <option value="guesthouse_operators">Guesthouse Operators</option>
              </select>

              <select
                value={publishMode}
                onChange={(e) => setPublishMode(e.target.value as typeof publishMode)}
                className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs font-semibold"
              >
                <option value="publish_now">Publish Immediately</option>
                <option value="schedule">Schedule Future Publish</option>
                <option value="draft">Save Draft</option>
              </select>
            </div>

            {publishMode === 'schedule' && (
              <label className="block text-xs font-medium text-[#4B5750]">
                Scheduled Publish Time
                <input
                  type="datetime-local"
                  required
                  value={scheduledForInput}
                  onChange={(e) => setScheduledForInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs"
                />
              </label>
            )}

            <input
              type="text"
              required
              minLength={4}
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="Title (English)"
              className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              minLength={4}
              value={titleFr}
              onChange={(e) => setTitleFr(e.target.value)}
              placeholder="Titre (Francais)"
              className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs"
            />
            <textarea
              required
              minLength={10}
              rows={2}
              value={bodyEn}
              onChange={(e) => setBodyEn(e.target.value)}
              placeholder="Message body (English)"
              className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-2.5 text-xs"
            />
            <textarea
              required
              minLength={10}
              rows={2}
              value={bodyFr}
              onChange={(e) => setBodyFr(e.target.value)}
              placeholder="Contenu du message (Francais)"
              className="w-full rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] p-2.5 text-xs"
            />

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 font-medium text-[#141A17]">
                <input
                  type="checkbox"
                  checked={isEssentialNotice}
                  onChange={(e) => {
                    setIsEssentialNotice(e.target.checked);
                    if (e.target.checked) setIsMarketing(false);
                  }}
                  className="accent-[#14532D]"
                />
                <span>Essential Service Notice</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-medium text-[#6B4F12]">
                <input
                  type="checkbox"
                  checked={isMarketing}
                  onChange={(e) => {
                    setIsMarketing(e.target.checked);
                    if (e.target.checked) setIsEssentialNotice(false);
                  }}
                  className="accent-[#F28C28]"
                />
                <span>Optional Marketing (Opt-in only)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={creatingAnn}
              className="w-full rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50"
            >
              {creatingAnn ? 'Processing...' : publishMode === 'publish_now' ? 'Broadcast Now' : 'Save Announcement'}
            </button>
          </form>

          <div className="space-y-3 rounded-xl border border-[#E2E4DF] bg-white p-5 lg:col-span-7">
            <h3 className="font-display text-base font-bold text-[#141A17]">
              Announcements History ({announcements.length})
            </h3>
            {announcements.length === 0 ? (
              <p className="text-xs text-[#4B5750]">No platform announcements created yet.</p>
            ) : (
              <div className="space-y-3">
                {announcements.map((a) => (
                  <div key={a.id} className="rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-3.5 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase text-[#14532D]">
                        {a.status} · {a.targetAudience.replace(/_/g, ' ')}
                        {a.isMarketing ? ' · Marketing' : ' · Essential'}
                      </span>
                      <span className="font-mono text-[10px] text-[#78837C]">
                        Notified: {a.recipientsNotifiedCount} · Emails: {a.emailsQueuedCount}
                      </span>
                    </div>
                    <p className="font-semibold text-[#141A17]">
                      {language === 'fr' ? a.titleFr : a.titleEn}
                    </p>
                    <p className="text-[#4B5750]">
                      {language === 'fr' ? a.bodyFr : a.bodyEn}
                    </p>
                    {a.scheduledFor && a.status === 'scheduled' && (
                      <p className="flex items-center gap-1 font-mono text-[10px] text-[#92400E]">
                        <CalendarClock className="h-3 w-3" />
                        Scheduled for {formatDoualaTimestamp(a.scheduledFor, language)}
                      </p>
                    )}
                    {(a.status === 'draft' || a.status === 'scheduled') && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handlePublishExisting(a.id)}
                          className="rounded-md bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Publish Now
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelScheduled(a.id)}
                          className="rounded-md border border-[#B91C1C]/30 px-2.5 py-1 text-[11px] font-semibold text-[#991B1B]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: EMAIL / PUSH / REMINDERS AUDIT */}
      {subTab === 'audit' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#141A17]">
                <Mail className="h-4 w-4 text-[#14532D]" /> Email Adapter
              </p>
              <p className="text-xs text-[#4B5750]">{emailProvider?.message}</p>
            </div>
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#141A17]">
                <BellRing className="h-4 w-4 text-[#14532D]" /> Web Push (VAPID)
              </p>
              <p className="text-xs text-[#4B5750]">{pushProvider?.message}</p>
            </div>
            <div className="flex flex-col justify-between rounded-xl border border-[#E2E4DF] bg-white p-4 space-y-2">
              <div>
                <p className="text-xs font-bold text-[#141A17]">Scheduled Reminder Engine</p>
                <p className="text-[11px] text-[#4B5750]">
                  Runs check-in, hold expiry, viewing, listing expiry, and offer reminders.
                </p>
              </div>
              <button
                type="button"
                disabled={runningReminders}
                onClick={handleRunRemindersNow}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{runningReminders ? 'Running...' : 'Run Scheduler Pass Now'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3">
              <h4 className="font-display text-sm font-bold text-[#141A17]">
                Recent Email Delivery Audit ({recentEmails.length})
              </h4>
              {recentEmails.length === 0 ? (
                <p className="text-xs text-[#4B5750]">No email events logged yet.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {recentEmails.map((em) => (
                    <div
                      key={String(em.id)}
                      className="rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span className="font-bold text-[#14532D]">{String(em.status)}</span>
                        <span>{formatDoualaTimestamp(String(em.created_at), language)}</span>
                      </div>
                      <p className="mt-0.5 font-semibold text-[#141A17]">
                        {String(em.event_type)} → {String(em.recipient_email)}
                      </p>
                      {Boolean(em.last_error) && (
                        <p className="text-[11px] text-[#991B1B]">{String(em.last_error)}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#E2E4DF] bg-white p-5 space-y-3">
              <h4 className="font-display text-sm font-bold text-[#141A17]">
                Recent Scheduled Reminders ({recentReminders.length})
              </h4>
              {recentReminders.length === 0 ? (
                <p className="text-xs text-[#4B5750]">No scheduled reminders dispatched yet.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {recentReminders.map((rem) => (
                    <div
                      key={rem.id}
                      className="rounded-lg border border-[#EFEFEA] bg-[#F7F7F5] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span className="font-bold text-[#14532D]">{rem.reminderType}</span>
                        <span>{formatDoualaTimestamp(rem.dispatchedAt, language)}</span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-[#4B5750]">
                        {rem.entityType} · {rem.reminderKey}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
