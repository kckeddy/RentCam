import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Archive,
  ArrowLeft,
  BellOff,
  Check,
  CheckCheck,
  Edit3,
  FileText,
  Flag,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { RentcamButtonSpinner, RentcamSkeletonList } from './brand/RentcamLoader';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { getTranslations } from '../../shared/i18n/translations';
import {
  canEditMessage,
  canSoftDeleteMessage,
  formatDoualaTimestamp,
  MESSAGE_EDIT_WINDOW_MINUTES,
} from '../../shared/validation/communication';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  ConversationType,
  MessageAttachmentRecord,
  RichConversationMessageRecord,
  RichConversationRecord,
} from '../../shared/types/communication';
import { webSupabase } from '../lib/supabase';

export interface StartConversationContext {
  conversationType: ConversationType;
  propertyId?: string;
  guesthouseId?: string;
  reservationId?: string;
  agencyId?: string;
  recipientUserId?: string;
  subject?: string;
  initialMessage?: string;
}

const CONTEXT_FILTERS: { id: 'all' | ConversationType; en: string; fr: string }[] = [
  { id: 'all', en: 'All Threads', fr: 'Toutes' },
  { id: 'property_enquiry', en: 'Enquiries', fr: 'Demandes' },
  { id: 'property_purchase', en: 'Sales & Offers', fr: 'Achats' },
  { id: 'rental_enquiry', en: 'Rentals', fr: 'Locations' },
  { id: 'guesthouse_reservation', en: 'Guesthouses', fr: 'Maisons d’hotes' },
  { id: 'agency_communication', en: 'Agencies', fr: 'Agences' },
  { id: 'general_support', en: 'Support', fr: 'Support' },
];

const QUICK_EMOJIS = ['👋', '👍', '🏠', '📍', '📅', '🤝', '✅', '🙏'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CommunicationCentre({
  language,
  session,
  onOpenAuth,
  initialConversationId,
  pendingStartContext,
  onConsumedStartContext,
  onConversationActivity,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  initialConversationId?: string | null;
  pendingStartContext?: StartConversationContext | null;
  onConsumedStartContext?: () => void;
  onConversationActivity?: () => void;
}) {
  const t = getTranslations(language);
  const [conversations, setConversations] = useState<RichConversationRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<RichConversationMessageRecord[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);

  const [typeFilter, setTypeFilter] = useState<'all' | ConversationType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [loadingConvs, setLoadingConvs] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [composerText, setComposerText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachmentRecord[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  const [reportingMsgId, setReportingMsgId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<
    | 'suspected_scam'
    | 'abusive_behavior'
    | 'spam'
    | 'unauthorized_payment_request'
    | 'other'
  >('suspected_scam');
  const [reportDetails, setReportDetails] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const loadConversations = useCallback(async () => {
    if (!session?.access_token) return;
    setLoadingConvs(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (includeArchived) params.set('archived', 'true');

      const res = await fetch(`/api/messages/conversations?${params.toString()}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to load conversations.');
      const list: RichConversationRecord[] = json.conversations ?? [];
      setConversations(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        if (initialConversationId && list.some((c) => c.id === initialConversationId)) {
          return initialConversationId;
        }
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversations.');
    } finally {
      setLoadingConvs(false);
    }
  }, [session?.access_token, typeFilter, searchQuery, includeArchived, initialConversationId]);

  const loadMessages = useCallback(
    async (convId: string, beforeIso?: string) => {
      if (!session?.access_token) return;
      setLoadingMsgs(true);
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (beforeIso) params.set('before', beforeIso);
        const res = await fetch(`/api/messages/conversations/${convId}/messages?${params.toString()}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Unable to load messages.');
        const fetched: RichConversationMessageRecord[] = json.messages ?? [];
        setHasMoreMessages(Boolean(json.hasMore));
        if (beforeIso) {
          setMessages((prev) => [...fetched, ...prev]);
        } else {
          setMessages(fetched);
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)),
          );
          onConversationActivity?.();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load messages.');
      } finally {
        setLoadingMsgs(false);
      }
    },
    [session?.access_token, onConversationActivity],
  );

  // Handle deep-linked initial conversation ID
  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
    }
  }, [initialConversationId]);

  // Handle launching or resuming a conversation from Property / Agency / Guesthouse / Reservation CTA
  useEffect(() => {
    if (!pendingStartContext || !session?.access_token) return;
    let cancelled = false;
    setError(null);
    fetch('/api/messages/conversations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(pendingStartContext),
    })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(async ({ ok, d }) => {
        if (cancelled) return;
        if (!ok) {
          setError(d.error || 'Unable to start conversation.');
        } else if (d.conversationId) {
          setTypeFilter('all');
          await loadConversations();
          setSelectedId(String(d.conversationId));
          await loadMessages(String(d.conversationId));
        }
      })
      .catch(() => {
        if (!cancelled) setError('Unable to initialize conversation.');
      })
      .finally(() => {
        if (!cancelled) onConsumedStartContext?.();
      });

    return () => {
      cancelled = true;
    };
  }, [pendingStartContext, session?.access_token, onConsumedStartContext, loadConversations, loadMessages]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (selectedId) {
      loadMessages(selectedId);
    } else {
      setMessages([]);
    }
  }, [selectedId, loadMessages]);

  // Subscribe to Supabase Realtime updates for the active thread and inbox list
  useEffect(() => {
    if (!webSupabase || !session?.user?.id) return;
    const channel = webSupabase
      .channel(`rentcam-messaging-${session.user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversation_messages' },
        (payload) => {
          const rec = (payload.new || payload.old) as { conversation_id?: string } | undefined;
          if (rec?.conversation_id && rec.conversation_id === selectedId) {
            void loadMessages(selectedId);
          }
          void loadConversations();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        () => {
          void loadConversations();
        },
      )
      .subscribe();

    return () => {
      void webSupabase?.removeChannel(channel);
    };
  }, [session?.user?.id, selectedId, loadMessages, loadConversations]);

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedId || !session?.access_token) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Attachments must be 10 MB or smaller.');
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read selected file.'));
        reader.readAsDataURL(file);
      });

      const res = await fetch(`/api/messages/conversations/${selectedId}/attachments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          fileSizeBytes: file.size,
          base64Data,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.attachment) {
        throw new Error(json.error || 'Attachment upload rejected.');
      }
      setPendingAttachments((prev) => [...prev, json.attachment]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload attachment.');
    } finally {
      setUploading(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !session?.access_token) return;
    const trimmed = composerText.trim();
    if (!trimmed && pendingAttachments.length === 0) return;

    setSending(true);
    setError(null);
    setShowEmojiPicker(false);
    try {
      const res = await fetch(`/api/messages/conversations/${selectedId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          body: trimmed,
          attachmentIds: pendingAttachments.map((a) => a.id),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to send message.');

      setComposerText('');
      setPendingAttachments([]);
      await Promise.all([loadMessages(selectedId), loadConversations()]);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSaveEdit = async (messageId: string) => {
    if (!session?.access_token || !editingBody.trim() || !selectedId) return;
    setError(null);
    const res = await fetch(`/api/messages/${messageId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ body: editingBody.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to edit message.');
      return;
    }
    setEditingMsgId(null);
    setEditingBody('');
    await loadMessages(selectedId);
  };

  const handleConfirmDelete = async (messageId: string) => {
    if (!session?.access_token || !selectedId) return;
    setError(null);
    const res = await fetch(`/api/messages/${messageId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to delete message.');
      return;
    }
    setDeletingMsgId(null);
    await loadMessages(selectedId);
  };

  const handleReportMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !reportingMsgId || !selectedId) return;
    setError(null);
    const res = await fetch(`/api/messages/${reportingMsgId}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to submit message report.');
      return;
    }
    setReportingMsgId(null);
    setReportDetails('');
    setFeedback(json.confidentialReporterNotice || 'Message reported confidentially.');
    await loadMessages(selectedId);
  };

  const handleToggleThreadState = async (
    conv: RichConversationRecord,
    patch: { isArchived?: boolean; isMuted?: boolean },
  ) => {
    if (!session?.access_token) return;
    await fetch(`/api/messages/conversations/${conv.id}/state`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(patch),
    });
    await loadConversations();
  };

  if (!session) {
    return (
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-8 text-center">
        <MessageSquare className="mx-auto h-10 w-10 text-[#14532D]" />
        <h2 className="mt-3 font-display text-xl font-bold text-[#141A17]">
          {t.communication.conversationsTitle}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4B5750]">
          {language === 'fr'
            ? 'Connectez-vous pour discuter en temps reel avec les proprietaires, agences, acheteurs et maisons d’hotes sans exposer vos coordonnees privees.'
            : 'Sign in to message property owners, agencies, guesthouse hosts, and buyers in real time with privacy-protected profiles.'}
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
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2E4DF] bg-white p-5">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            {t.communication.conversationsTitle}
          </h2>
          <p className="mt-0.5 text-xs text-[#4B5750]">
            {t.communication.conversationsSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIncludeArchived((v) => !v)}
            className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              includeArchived
                ? 'border-[#14532D] bg-[#ECF5EF] text-[#14532D]'
                : 'border-[#E2E4DF] bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            {includeArchived
              ? language === 'fr'
                ? 'Masquer archives'
                : 'Showing Archived'
              : language === 'fr'
                ? 'Voir archives'
                : 'Include Archived'}
          </button>

          <button
            type="button"
            onClick={() => {
              void loadConversations();
              if (selectedId) void loadMessages(selectedId);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2E4DF] bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17] hover:bg-[#F7F7F5]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingConvs ? 'animate-spin' : ''}`} />
            <span>{language === 'fr' ? 'Actualiser' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Context Filter Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {CONTEXT_FILTERS.map((ctx) => (
          <button
            key={ctx.id}
            type="button"
            onClick={() => setTypeFilter(ctx.id)}
            className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              typeFilter === ctx.id
                ? 'border-[#14532D] bg-[#14532D] text-white'
                : 'border-[#E2E4DF] bg-white text-[#4B5750] hover:text-[#141A17]'
            }`}
          >
            {language === 'fr' ? ctx.fr : ctx.en}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#991B1B]">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#14532D]/30 bg-[#ECF5EF] px-4 py-2.5 text-xs font-medium text-[#14532D]">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Split Messenger Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Thread List Pane (hidden on mobile when a conversation is selected) */}
        <div
          className={`flex flex-col rounded-2xl border border-[#E2E4DF] bg-white lg:col-span-5 ${
            selectedConversation ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="border-b border-[#EFEFEA] p-3">
            <div className="flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#4B5750]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.communication.searchConversations}
                className="w-full bg-transparent text-xs text-[#141A17] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-[540px] flex-1 divide-y divide-[#EFEFEA] overflow-y-auto">
            {conversations.length === 0 ? (
              loadingConvs ? (
                <div className="p-3">
                  <RentcamSkeletonList rows={4} />
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-[#4B5750]">
                  {language === 'fr'
                    ? 'Aucune conversation active dans ce filtre.'
                    : 'No conversations in this category yet. Start one from any property, agency, guesthouse, or reservation.'}
                </div>
              )
            ) : (
              conversations.map((conv) => {
                const active = conv.id === selectedId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedId(conv.id)}
                    className={`flex w-full items-start gap-3 p-3.5 text-left transition-colors ${
                      active ? 'bg-[#ECF5EF]' : 'hover:bg-[#F7F7F5]'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#14532D] font-display text-xs font-bold text-white">
                      {conv.counterpartyName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1 truncate text-xs font-bold text-[#141A17]">
                          <span className="truncate">{conv.counterpartyName}</span>
                          {conv.counterpartyVerified && (
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#78837C] tabular-nums">
                          {formatDoualaTimestamp(conv.lastMessageAt, language)}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-[11px] font-semibold text-[#14532D]">
                        {conv.propertyTitle || conv.guesthouseName || conv.subject}
                      </p>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="line-clamp-1 text-xs text-[#4B5750]">
                          {conv.lastMessagePreview ||
                            (language === 'fr' ? 'Nouvelle discussion' : 'Conversation started')}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span className="shrink-0 rounded-md bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Conversation Pane */}
        <div
          className={`flex min-h-[540px] flex-col rounded-2xl border border-[#E2E4DF] bg-white lg:col-span-7 ${
            selectedConversation ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedConversation ? (
            <div className="my-auto p-10 text-center">
              <MessageSquare className="mx-auto h-9 w-9 text-[#78837C]" />
              <p className="mt-3 font-display text-base font-bold text-[#141A17]">
                {language === 'fr'
                  ? 'Selectionnez une conversation'
                  : 'Select a conversation thread'}
              </p>
              <p className="mt-1 text-xs text-[#4B5750]">
                {language === 'fr'
                  ? 'Vos echanges, pieces jointes et suivis apparaissent ici en temps reel.'
                  : 'Messages, private attachments, and read receipts appear here in real time.'}
              </p>
            </div>
          ) : (
            <>
              {/* Thread Top Context Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEFEA] p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    aria-label="Back to conversation list"
                    className="rounded-lg border border-[#E2E4DF] p-1.5 text-[#141A17] lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate font-display text-sm font-bold text-[#141A17]">
                        {selectedConversation.counterpartyName}
                      </h3>
                      {selectedConversation.counterpartyVerified && (
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#14532D]" />
                      )}
                      <span className="rounded bg-[#F7F7F5] px-2 py-0.5 font-mono text-[10px] uppercase text-[#4B5750]">
                        {selectedConversation.conversationType.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#4B5750]">
                      {selectedConversation.propertyTitle ||
                        selectedConversation.guesthouseName ||
                        selectedConversation.subject}
                      {selectedConversation.propertyPriceMinorUnits !== null
                        ? ` · ${formatMinorUnitsMoney(
                            selectedConversation.propertyPriceMinorUnits,
                            selectedConversation.propertyCurrency,
                            language,
                          )}`
                        : ''}
                      {selectedConversation.reservationRef
                        ? ` · Ref ${selectedConversation.reservationRef}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleThreadState(selectedConversation, {
                        isMuted: !selectedConversation.isMuted,
                      })
                    }
                    title={selectedConversation.isMuted ? 'Unmute alerts' : 'Mute alerts'}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      selectedConversation.isMuted
                        ? 'border-[#F28C28] bg-[#FAF6EC] text-[#6B4F12]'
                        : 'border-[#E2E4DF] bg-white text-[#4B5750]'
                    }`}
                  >
                    <BellOff className="h-3 w-3" />
                    <span>{selectedConversation.isMuted ? 'Muted' : 'Mute'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleToggleThreadState(selectedConversation, {
                        isArchived: !selectedConversation.isArchived,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4B5750] hover:text-[#141A17]"
                  >
                    <Archive className="h-3 w-3" />
                    <span>{selectedConversation.isArchived ? 'Unarchive' : 'Archive'}</span>
                  </button>
                </div>
              </div>

              {/* Privacy Reminder */}
              <div className="border-b border-[#EFEFEA] bg-[#F7F7F5] px-4 py-1.5 text-[11px] text-[#4B5750]">
                {language === 'fr'
                  ? 'Communication protegee RENTCAM : vos emails et numeros personnels restent confidentiels. Modifiable sous 15 min.'
                  : `RENTCAM protected chat: private phone/email stay hidden. Messages editable for ${MESSAGE_EDIT_WINDOW_MINUTES} min.`}
              </div>

              {/* Messages Feed */}
              <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[420px]">
                {hasMoreMessages && messages[0] && (
                  <div className="text-center">
                    <button
                      type="button"
                      disabled={loadingMsgs}
                      onClick={() => loadMessages(selectedConversation.id, messages[0].createdAt)}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1 text-[11px] font-semibold text-[#14532D] hover:bg-[#ECF5EF] disabled:opacity-60"
                    >
                      {loadingMsgs && <RentcamButtonSpinner size="xs" tone="green" />}
                      <span>{loadingMsgs ? 'Loading earlier messages…' : 'Load earlier messages'}</span>
                    </button>
                  </div>
                )}

                {messages.length === 0 && !loadingMsgs ? (
                  <p className="py-8 text-center text-xs text-[#4B5750]">
                    {language === 'fr'
                      ? 'Envoyez votre premier message ci-dessous.'
                      : 'No messages yet. Write below to start the conversation.'}
                  </p>
                ) : (
                  messages.map((m) => {
                    const isMine = m.senderUserId === session.user.id;
                    const editCheck = canEditMessage({
                      senderUserId: m.senderUserId,
                      currentUserId: session.user.id,
                      createdAt: m.createdAt,
                      editExpiresAt: m.editExpiresAt,
                      isDeleted: m.isDeleted,
                    });
                    const delCheck = canSoftDeleteMessage({
                      senderUserId: m.senderUserId,
                      currentUserId: session.user.id,
                      isAdmin: false,
                      isDeleted: m.isDeleted,
                    });

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs ${
                            m.isDeleted
                              ? 'border border-[#E2E4DF] bg-[#F7F7F5] italic text-[#78837C]'
                              : isMine
                                ? 'bg-[#14532D] text-white'
                                : 'border border-[#E2E4DF] bg-[#F7F7F5] text-[#141A17]'
                          }`}
                        >
                          {!isMine && !m.isDeleted && (
                            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[#14532D]">
                              {m.senderName}
                            </p>
                          )}

                          {editingMsgId === m.id ? (
                            <div className="space-y-2">
                              <textarea
                                rows={2}
                                value={editingBody}
                                onChange={(e) => setEditingBody(e.target.value)}
                                className="w-full rounded-lg border border-[#E2E4DF] bg-white p-2 text-xs text-[#141A17]"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(null);
                                    setEditingBody('');
                                  }}
                                  className="rounded border border-white/40 px-2 py-0.5 text-[11px]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(m.id)}
                                  className="rounded bg-[#F28C28] px-2.5 py-0.5 text-[11px] font-semibold text-[#141A17]"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                          )}

                          {/* Message Attachments */}
                          {!m.isDeleted && m.attachments.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              {m.attachments.map((att) => {
                                const isImg = att.mimeType.startsWith('image/');
                                return (
                                  <div
                                    key={att.id}
                                    className={`rounded-lg border p-2 ${
                                      isMine
                                        ? 'border-white/20 bg-white/10'
                                        : 'border-[#E2E4DF] bg-white'
                                    }`}
                                  >
                                    {isImg && att.signedUrl ? (
                                      <a
                                        href={att.signedUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="block space-y-1"
                                      >
                                        <img
                                          src={att.signedUrl}
                                          alt={att.fileName}
                                          className="max-h-40 rounded object-cover"
                                        />
                                        <span className="block truncate text-[10px] underline">
                                          {att.fileName} ({formatBytes(att.fileSizeBytes)})
                                        </span>
                                      </a>
                                    ) : (
                                      <a
                                        href={att.signedUrl ?? '#'}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex items-center gap-2 text-[11px] font-semibold underline"
                                      >
                                        <FileText className="h-3.5 w-3.5 shrink-0" />
                                        <span className="truncate">{att.fileName}</span>
                                        <span className="shrink-0 font-mono text-[10px]">
                                          {formatBytes(att.fileSizeBytes)}
                                        </span>
                                      </a>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Footer: Timestamp, Edited, Read Receipt */}
                          <div
                            className={`mt-1 flex items-center justify-end gap-1.5 font-mono text-[10px] ${
                              m.isDeleted
                                ? 'text-[#78837C]'
                                : isMine
                                  ? 'text-white/75'
                                  : 'text-[#78837C]'
                            }`}
                          >
                            {m.editedAt && !m.isDeleted && <span>(edited)</span>}
                            <span>{formatDoualaTimestamp(m.createdAt, language)}</span>
                            {isMine && !m.isDeleted && (
                              m.isRead ? (
                                <CheckCheck className="h-3 w-3" aria-label="Read" />
                              ) : (
                                <Check className="h-3 w-3" aria-label="Sent" />
                              )
                            )}
                          </div>
                        </div>

                        {/* Message Actions Row */}
                        {!m.isDeleted && (
                          <div className="mt-1 flex items-center gap-2.5 px-1 text-[10px] text-[#78837C]">
                            {editCheck.allowed && editingMsgId !== m.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(m.id);
                                  setEditingBody(m.body);
                                }}
                                className="inline-flex items-center gap-0.5 hover:text-[#141A17]"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                            )}
                            {delCheck.allowed && (
                              deletingMsgId === m.id ? (
                                <span className="inline-flex items-center gap-1.5 text-[#991B1B]">
                                  <span>Remove?</span>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDelete(m.id)}
                                    className="font-bold underline"
                                  >
                                    Yes
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingMsgId(null)}
                                    className="underline"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setDeletingMsgId(m.id)}
                                  className="inline-flex items-center gap-0.5 hover:text-[#B91C1C]"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>{t.communication.deleteMessageCta}</span>
                                </button>
                              )
                            )}
                            {!isMine && (
                              <button
                                type="button"
                                onClick={() => setReportingMsgId(m.id)}
                                className="inline-flex items-center gap-0.5 hover:text-[#B91C1C]"
                              >
                                <Flag className="h-3 w-3" />
                                <span>{t.communication.reportMessageCta}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Report Message Box */}
              {reportingMsgId && (
                <form
                  onSubmit={handleReportMessage}
                  className="mx-4 mb-3 space-y-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#991B1B]">
                      Report Suspicious / Abusive Message
                    </span>
                    <button type="button" onClick={() => setReportingMsgId(null)}>
                      <X className="h-3.5 w-3.5 text-[#991B1B]" />
                    </button>
                  </div>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                    className="w-full rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="suspected_scam">Suspected scam or fraud</option>
                    <option value="unauthorized_payment_request">Off-platform payment request</option>
                    <option value="abusive_behavior">Harassment or abusive language</option>
                    <option value="spam">Spam or unsolicited link</option>
                    <option value="other">Other safety concern</option>
                  </select>
                  <input
                    type="text"
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Additional details for Trust & Safety (kept confidential)..."
                    className="w-full rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#991B1B] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Submit Confidential Report
                  </button>
                </form>
              )}

              {/* Pending Attachments Bar */}
              {pendingAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2 border-t border-[#EFEFEA] bg-[#F7F7F5] px-4 py-2">
                  {pendingAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#141A17]"
                    >
                      <Paperclip className="h-3 w-3 text-[#14532D]" />
                      <span className="max-w-[160px] truncate">{att.fileName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id))
                        }
                        className="text-[#991B1B]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Emoji Picker Popover */}
              {showEmojiPicker && (
                <div className="flex flex-wrap gap-1.5 border-t border-[#EFEFEA] bg-white px-4 py-2">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setComposerText((prev) => `${prev}${em}`)}
                      className="rounded-lg border border-[#E2E4DF] px-2.5 py-1 text-sm hover:bg-[#F7F7F5]"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSendMessage}
                className="flex items-center gap-1.5 border-t border-[#EFEFEA] p-2.5 sm:gap-2 sm:p-3"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,image/jpeg,image/png,image/webp,application/pdf,text/plain"
                  onChange={handleAttachFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  title={t.communication.attachFileCta}
                  aria-label={t.communication.attachFileCta}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E4DF] text-[#4B5750] hover:text-[#14532D] disabled:opacity-50"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((v) => !v)}
                  title="Insert emoji"
                  aria-label="Insert emoji"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E4DF] text-[#4B5750] hover:text-[#14532D]"
                >
                  <Smile className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder={
                    uploading
                      ? 'Uploading private attachment...'
                      : language === 'fr'
                        ? 'Ecrire un message securise...'
                        : 'Write a secure message...'
                  }
                  className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-2 text-xs text-[#141A17] focus:border-[#14532D] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label={t.communication.sendMessageCta}
                  disabled={sending || uploading || (!composerText.trim() && pendingAttachments.length === 0)}
                  className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#14532D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0F4224] disabled:opacity-50 sm:px-4"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{t.communication.sendMessageCta}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
