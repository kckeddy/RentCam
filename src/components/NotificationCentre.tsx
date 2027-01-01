import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Archive,
  Bell,
  BellRing,
  CheckCheck,
  ExternalLink,
  Mail,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
} from 'lucide-react';
import { RentcamSkeletonList } from './brand/RentcamLoader';
import { getTranslations } from '../../shared/i18n/translations';
import { formatDoualaTimestamp } from '../../shared/validation/communication';
import type { SupportedLanguage } from '../../shared/types/domain';
import type {
  EmailProviderStatus,
  NotificationCategory,
  NotificationPreferencesRecord,
  NotificationRecord,
  PushProviderStatus,
  PushSubscriptionSummary,
} from '../../shared/types/communication';

const CATEGORY_OPTIONS: { id: 'all' | NotificationCategory; en: string; fr: string }[] = [
  { id: 'all', en: 'All Categories', fr: 'Toutes categories' },
  { id: 'messages', en: 'Messages', fr: 'Messages' },
  { id: 'enquiries', en: 'Enquiries', fr: 'Demandes' },
  { id: 'reservations', en: 'Reservations', fr: 'Reservations' },
  { id: 'viewings', en: 'Viewings', fr: 'Visites' },
  { id: 'offers', en: 'Purchase Offers', fr: 'Offres' },
  { id: 'listings', en: 'Listings', fr: 'Annonces' },
  { id: 'verification', en: 'Verification', fr: 'Verifications' },
  { id: 'reviews', en: 'Reviews', fr: 'Avis' },
  { id: 'announcements', en: 'Announcements', fr: 'Annonces admin' },
  { id: 'support', en: 'Support', fr: 'Support' },
  { id: 'security', en: 'Security', fr: 'Securite' },
];

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationCentre({
  language,
  session,
  onOpenAuth,
  onNavigateActionUrl,
  onUnreadChanged,
  initialTab,
  navigationNonce,
}: {
  language: SupportedLanguage;
  session: Session | null;
  onOpenAuth: () => void;
  onNavigateActionUrl?: (actionUrl: string, notification: NotificationRecord) => void;
  onUnreadChanged?: (unreadCount: number) => void;
  initialTab?: 'feed' | 'preferences';
  navigationNonce?: number;
}) {
  const t = getTranslations(language);
  const [subTab, setSubTab] = useState<'feed' | 'preferences'>(initialTab ?? 'feed');
  const [category, setCategory] = useState<'all' | NotificationCategory>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setSubTab(initialTab);
    }
  }, [initialTab, navigationNonce]);

  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<NotificationPreferencesRecord | null>(null);
  const [emailProvider, setEmailProvider] = useState<EmailProviderStatus | null>(null);
  const [pushProvider, setPushProvider] = useState<PushProviderStatus | null>(null);
  const [pushSubs, setPushSubs] = useState<PushSubscriptionSummary[]>([]);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (category !== 'all') params.set('category', category);
      if (unreadOnly) params.set('unreadOnly', 'true');

      const res = await fetch(`/api/notifications?${params.toString()}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to load notifications.');
      setNotifications(json.notifications ?? []);
      const count = Number(json.unreadCount ?? 0);
      setUnreadCount(count);
      onUnreadChanged?.(count);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, category, unreadOnly, onUnreadChanged]);

  const loadPreferences = useCallback(async () => {
    if (!session?.access_token) return;
    const res = await fetch('/api/notifications/preferences', {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setPrefs(json.preferences ?? null);
      setEmailProvider(json.emailProvider ?? null);
      setPushProvider(json.pushProvider ?? null);
      setPushSubs(json.pushSubscriptions ?? []);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void loadNotifications();
    void loadPreferences();
  }, [loadNotifications, loadPreferences]);

  const handleMarkRead = async (id: string) => {
    if (!session?.access_token) return;
    await fetch(`/api/notifications/${id}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    await loadNotifications();
  };

  const handleMarkAllRead = async () => {
    if (!session?.access_token) return;
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    await loadNotifications();
  };

  const handleArchive = async (id: string) => {
    if (!session?.access_token) return;
    await fetch(`/api/notifications/${id}/archive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    await loadNotifications();
  };

  const handleDelete = async (id: string) => {
    if (!session?.access_token) return;
    await fetch(`/api/notifications/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    await loadNotifications();
  };

  const handleUpdatePref = async (patch: Partial<NotificationPreferencesRecord>) => {
    if (!session?.access_token || !prefs) return;
    setSavingPrefs(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update preferences.');
      setPrefs(json.preferences);
      setFeedback(language === 'fr' ? 'Preferences mises a jour.' : 'Preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleEnableBrowserPush = async () => {
    if (!session?.access_token) return;
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setError('This browser does not support Web Push notifications.');
      return;
    }
    if (!pushProvider?.configured || !pushProvider.vapidPublicKey) {
      setError(pushProvider?.message || 'VAPID public key is not configured on this server.');
      return;
    }

    setPushBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const permission = await window.Notification.requestPermission();
      if (permission !== 'granted') {
        throw new Error('Browser notification permission was not granted.');
      }

      const registration = await navigator.serviceWorker.register('/sw-push.js');
      const readyReg = await navigator.serviceWorker.ready;
      const appServerKey = urlBase64ToUint8Array(pushProvider.vapidPublicKey);
      const sub = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });

      const subJson = sub.toJSON();
      if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
        throw new Error('Browser returned incomplete push subscription keys.');
      }

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
          deviceLabel: navigator.userAgent.includes('Mobile') ? 'Mobile Browser' : 'Desktop Browser',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to register push subscription.');

      void registration;
      setFeedback('Browser push notifications enabled for this device.');
      await loadPreferences();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableBrowserPush = async () => {
    if (!session?.access_token) return;
    setPushBusy(true);
    setError(null);
    try {
      let endpoint = '';
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw-push.js');
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          endpoint = sub.endpoint;
          await sub.unsubscribe();
        }
      }
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ endpoint }),
      });
      setFeedback('Browser push alerts disabled.');
      await loadPreferences();
    } finally {
      setPushBusy(false);
    }
  };

  if (!session) {
    return (
      <div className="rounded-2xl border border-[#E2E4DF] bg-white p-8 text-center">
        <Bell className="mx-auto h-10 w-10 text-[#14532D]" />
        <h2 className="mt-3 font-display text-xl font-bold text-[#141A17]">
          {t.communication.notificationCentreTitle}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4B5750]">
          {t.communication.notificationCentreSubtitle}
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-5 rounded-lg bg-[#14532D] px-5 py-2.5 text-xs font-semibold text-white"
        >
          {t.auth.signInCta}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2E4DF] bg-white p-5">
        <div>
          <h2 className="font-display text-xl font-bold text-[#141A17]">
            {t.communication.notificationCentreTitle}
          </h2>
          <p className="mt-0.5 text-xs text-[#4B5750]">
            {t.communication.notificationCentreSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('feed')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              subTab === 'feed'
                ? 'bg-[#14532D] text-white'
                : 'border border-[#E2E4DF] bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            <span>
              {language === 'fr' ? 'Boite de reception' : 'Inbox'} ({unreadCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('preferences')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              subTab === 'preferences'
                ? 'bg-[#14532D] text-white'
                : 'border border-[#E2E4DF] bg-[#F7F7F5] text-[#4B5750]'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>{language === 'fr' ? 'Preferences' : 'Preferences'}</span>
          </button>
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

      {subTab === 'feed' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E4DF] bg-white p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {language === 'fr' ? opt.fr : opt.en}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4DF] bg-[#F7F7F5] px-3 py-1.5 text-xs font-semibold text-[#141A17]">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => setUnreadOnly(e.target.checked)}
                  className="accent-[#14532D]"
                />
                <span>{t.communication.unreadFilter}</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadNotifications}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E4DF] px-3 py-1.5 text-xs font-semibold text-[#4B5750]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={unreadCount === 0}
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>{t.communication.markAllRead}</span>
              </button>
            </div>
          </div>

          {/* List */}
          <div className="divide-y divide-[#EFEFEA] rounded-2xl border border-[#E2E4DF] bg-white">
            {notifications.length === 0 ? (
              loading ? (
                <div className="p-4">
                  <RentcamSkeletonList rows={4} />
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-[#4B5750]">
                  {t.communication.noNotifications}
                </div>
              )
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-start justify-between gap-4 p-4 ${
                    n.isRead ? 'bg-white' : 'bg-[#ECF5EF]/60'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#EFEFEA] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#4B5750]">
                        {n.category}
                      </span>
                      {!n.isRead && (
                        <span className="rounded bg-[#14532D] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          UNREAD
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-[#78837C]">
                        {formatDoualaTimestamp(n.createdAt, language)}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#141A17]">
                      {language === 'fr' ? n.titleFr : n.titleEn}
                    </h3>
                    <p className="text-xs leading-relaxed text-[#4B5750]">
                      {language === 'fr' ? n.bodyFr : n.bodyEn}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {n.actionUrl && onNavigateActionUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.isRead) void handleMarkRead(n.id);
                          onNavigateActionUrl(n.actionUrl!, n);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open</span>
                      </button>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="rounded-lg border border-[#E2E4DF] px-2.5 py-1.5 text-[11px] font-semibold text-[#14532D]"
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleArchive(n.id)}
                      title={t.communication.archiveAction}
                      className="rounded-lg border border-[#E2E4DF] p-1.5 text-[#4B5750] hover:text-[#141A17]"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(n.id)}
                      title={t.communication.deleteAction}
                      className="rounded-lg border border-[#E2E4DF] p-1.5 text-[#991B1B] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'preferences' && prefs && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-[#E2E4DF] bg-white p-5 lg:col-span-7">
            <div>
              <h3 className="font-display text-base font-bold text-[#141A17]">
                {t.communication.preferencesTitle}
              </h3>
              <p className="mt-0.5 text-xs text-[#4B5750]">
                {t.communication.preferencesSubtitle}
              </p>
            </div>

            <div className="space-y-2.5 border-t border-[#EFEFEA] pt-3">
              <p className="text-xs font-bold uppercase tracking-wide text-[#4B5750]">
                Delivery Channels
              </p>
              {(
                [
                  { key: 'inAppEnabled', label: 'In-app Notification Centre' },
                  { key: 'emailEnabled', label: 'Transactional Email Alerts' },
                  { key: 'pushEnabled', label: 'Browser Push Alerts (when subscribed)' },
                ] as const
              ).map((ch) => (
                <label
                  key={ch.key}
                  className="flex items-center justify-between rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] px-3.5 py-2.5 text-xs font-semibold text-[#141A17]"
                >
                  <span>{ch.label}</span>
                  <input
                    type="checkbox"
                    disabled={savingPrefs}
                    checked={Boolean(prefs[ch.key])}
                    onChange={(e) => handleUpdatePref({ [ch.key]: e.target.checked })}
                    className="h-4 w-4 accent-[#14532D]"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-2.5 border-t border-[#EFEFEA] pt-3">
              <p className="text-xs font-bold uppercase tracking-wide text-[#4B5750]">
                Activity Categories
              </p>
              {(
                [
                  { key: 'newMessages', label: 'Direct Messages & Enquiries' },
                  { key: 'reservationUpdates', label: 'Short-Stay Reservations & Check-In Reminders' },
                  { key: 'viewingAppointments', label: 'Property Viewing Appointments' },
                  { key: 'purchaseOffers', label: 'Purchase Offers & Counter-Offers' },
                  { key: 'propertyActivity', label: 'Listing Moderation & Expiry Reminders' },
                  { key: 'verificationUpdates', label: 'Identity, Agency & Document Verification' },
                  { key: 'supportUpdates', label: 'Customer Support Ticket Replies' },
                ] as const
              ).map((cat) => (
                <label
                  key={cat.key}
                  className="flex items-center justify-between rounded-xl border border-[#E2E4DF] px-3.5 py-2 text-xs text-[#141A17]"
                >
                  <span>{cat.label}</span>
                  <input
                    type="checkbox"
                    disabled={savingPrefs}
                    checked={Boolean(prefs[cat.key])}
                    onChange={(e) => handleUpdatePref({ [cat.key]: e.target.checked })}
                    className="h-4 w-4 accent-[#14532D]"
                  />
                </label>
              ))}

              <label className="flex items-start justify-between gap-3 rounded-xl border border-[#F28C28]/40 bg-[#FAF6EC] px-3.5 py-3 text-xs text-[#6B4F12]">
                <div>
                  <span className="font-semibold">{t.communication.marketingOptInLabel}</span>
                  {prefs.marketingConsentAt && (
                    <p className="mt-0.5 font-mono text-[10px]">
                      Opted in: {formatDoualaTimestamp(prefs.marketingConsentAt, language)}
                    </p>
                  )}
                </div>
                <input
                  type="checkbox"
                  disabled={savingPrefs}
                  checked={prefs.marketingAnnouncements}
                  onChange={(e) =>
                    handleUpdatePref({
                      marketingAnnouncements: e.target.checked,
                      marketingConsentSource: 'notification_preferences_ui',
                    })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#14532D]"
                />
              </label>

              <div className="flex items-start gap-2 rounded-xl border border-[#E2E4DF] bg-[#F7F7F5] p-3 text-[11px] text-[#4B5750]">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#14532D]" />
                <span>{t.communication.essentialSecurityNote}</span>
              </div>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            {/* Email Provider Status */}
            <div className="rounded-2xl border border-[#E2E4DF] bg-white p-5 space-y-2">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#14532D]" />
                <h4 className="font-display text-sm font-bold text-[#141A17]">
                  Transactional Email Delivery
                </h4>
              </div>
              <p className="text-xs leading-relaxed text-[#4B5750]">
                {emailProvider?.message || 'Checking email provider configuration...'}
              </p>
              <p className="font-mono text-[11px] text-[#14532D]">
                Provider:{' '}
                {emailProvider?.provider === 'disabled'
                  ? 'Supabase Auth mailer only'
                  : (emailProvider?.provider ?? 'Supabase Auth mailer only')}{' '}
                · Status: {emailProvider?.configured ? 'Ready' : 'Paused (In-app active)'}
              </p>
            </div>

            {/* Browser Push Configuration */}
            <div className="rounded-2xl border border-[#E2E4DF] bg-white p-5 space-y-3">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-[#14532D]" />
                <h4 className="font-display text-sm font-bold text-[#141A17]">
                  {t.communication.pushTitle}
                </h4>
              </div>
              <p className="text-xs leading-relaxed text-[#4B5750]">
                {t.communication.pushDescription}
              </p>

              <div className="rounded-lg bg-[#F7F7F5] p-2.5 text-[11px] text-[#4B5750]">
                {pushProvider?.message}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pushBusy || !pushProvider?.configured}
                  onClick={handleEnableBrowserPush}
                  className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {pushBusy ? 'Configuring...' : t.communication.pushEnableCta}
                </button>
                {pushSubs.length > 0 && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleDisableBrowserPush}
                    className="rounded-lg border border-[#B91C1C]/30 px-4 py-2 text-xs font-semibold text-[#991B1B]"
                  >
                    {t.communication.pushDisableCta}
                  </button>
                )}
              </div>

              {pushSubs.length > 0 && (
                <div className="border-t border-[#EFEFEA] pt-2.5 space-y-1">
                  <p className="text-[11px] font-semibold text-[#141A17]">
                    Active Subscriptions ({pushSubs.length})
                  </p>
                  {pushSubs.map((s) => (
                    <p key={s.id} className="truncate font-mono text-[10px] text-[#4B5750]">
                      {s.deviceLabel || 'Web Browser'} · {s.endpoint.slice(0, 48)}...
                    </p>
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
