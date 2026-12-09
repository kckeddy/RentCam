import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  Copy,
  Edit3,
  Eye,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../../shared/constants/cameroon';
import {
  DOCUMENT_TYPE_META,
  getAllowedOwnerActions,
  LISTING_STATUS_META,
} from '../../../shared/constants/marketplace';
import type {
  ConversationRecord,
  OwnerDashboardTab,
  OwnerListingAction,
  PropertyDocumentRecord,
  PropertyListing,
  PurchaseOfferRecord,
  ViewingAppointmentRecord,
} from '../../../shared/types/marketplace';
import { AnimatedEntrance, RentcamButton, RentcamCard, ScreenContainer } from '../src/components/ui/Primitives';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import {
  deleteMobileWizardDraft,
  fetchOwnerDashboardData,
  markMobileNotificationRead,
  performMobileOwnerAction,
  type OwnerDashboardData,
} from '../src/services/ownerListings';
import {
  fetchMobileConversations,
  fetchMobileOffers,
  fetchMobilePropertyDocuments,
  fetchMobileViewings,
  respondMobilePurchaseOffer,
  respondMobileViewing,
} from '../src/services/transactions';
import { colors, radius, spacing, typography } from '../src/theme/tokens';
import { TextInput } from 'react-native';

const TABS: { id: OwnerDashboardTab; en: string; fr: string }[] = [
  { id: 'all', en: 'All', fr: 'Tout' },
  { id: 'published', en: 'Published', fr: 'Publiees' },
  { id: 'pending', en: 'Pending', fr: 'En attente' },
  { id: 'drafts', en: 'Drafts', fr: 'Brouillons' },
  { id: 'rejected', en: 'Rejected', fr: 'Refusees' },
  { id: 'unavailable', en: 'Unavailable', fr: 'Indisponibles' },
];

export default function OwnerDashboardScreen() {
  const { user, setPostAuthRedirect } = useAuth();
  const { language, t } = useI18n();

  const [workspaceTab, setWorkspaceTab] = useState<'listings' | 'offers' | 'viewings' | 'messages'>('listings');
  const [tab, setTab] = useState<OwnerDashboardTab>('all');
  const [agencyFilter, setAgencyFilter] = useState<string | null>(null);
  const [data, setData] = useState<OwnerDashboardData | null>(null);
  const [sellerOffers, setSellerOffers] = useState<PurchaseOfferRecord[]>([]);
  const [sellerViewings, setSellerViewings] = useState<ViewingAppointmentRecord[]>([]);
  const [sellerConversations, setSellerConversations] = useState<ConversationRecord[]>([]);
  const [docsByProp, setDocsByProp] = useState<Record<string, PropertyDocumentRecord[]>>({});
  const [openDocsPropId, setOpenDocsPropId] = useState<string | null>(null);
  const [confirmSoldPropId, setConfirmSoldPropId] = useState<string | null>(null);
  const [counterOfferId, setCounterOfferId] = useState<string | null>(null);
  const [counterAmount, setCounterAmount] = useState('');
  const [counterNote, setCounterNote] = useState('');
  const [rescheduleViewingId, setRescheduleViewingId] = useState<string | null>(null);
  const [altDate, setAltDate] = useState('');
  const [altTime, setAltTime] = useState('10:00');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showNotifs, setShowNotifs] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    const [res, offersRes, viewingsRes, convsRes] = await Promise.all([
      fetchOwnerDashboardData(user.id, agencyFilter),
      fetchMobileOffers(user.id, 'seller'),
      fetchMobileViewings(user.id, 'seller'),
      fetchMobileConversations(user.id),
    ]);
    if (res.data) setData(res.data);
    if (res.error) setFeedback(res.error);
    setSellerOffers(offersRes);
    setSellerViewings(viewingsRes);
    setSellerConversations(convsRes.filter((c) => c.buyerUserId !== user.id));
    setLoading(false);
  }, [agencyFilter, user?.id]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const filteredListings = useMemo(() => {
    const items = data?.listings ?? [];
    if (tab === 'all') return items;
    if (tab === 'published') {
      return items.filter(
        (l) =>
          (l.moderationStatus === 'published' ||
            l.moderationStatus === 'approved' ||
            l.moderationStatus === 'active' ||
            l.moderationStatus === 'under_offer') &&
          l.availabilityStatus === 'available',
      );
    }
    if (tab === 'pending') return items.filter((l) => l.moderationStatus === 'pending_review');
    if (tab === 'drafts') return items.filter((l) => l.moderationStatus === 'draft');
    if (tab === 'rejected') {
      return items.filter(
        (l) => l.moderationStatus === 'rejected' || l.moderationStatus === 'needs_correction',
      );
    }
    return items.filter(
      (l) =>
        l.moderationStatus === 'withdrawn' ||
        l.moderationStatus === 'suspended' ||
        l.moderationStatus === 'expired' ||
        l.moderationStatus === 'sold' ||
        l.availabilityStatus !== 'available',
    );
  }, [data?.listings, tab]);

  if (!user) {
    return (
      <ScreenContainer>
        <RentcamCard style={styles.card}>
          <Text style={styles.title}>{t.owner.dashboardTitle}</Text>
          <Text style={styles.body}>{t.owner.dashboardSubtitle}</Text>
          <RentcamButton
            label={t.auth.signInCta}
            onPress={() => {
              setPostAuthRedirect('/owner-dashboard');
              router.replace({ pathname: '/(auth)/login', params: { redirect: '/owner-dashboard' } });
            }}
          />
        </RentcamCard>
      </ScreenContainer>
    );
  }

  const runAction = async (
    listing: PropertyListing,
    action: OwnerListingAction,
    assignedAgentUserId?: string | null,
  ) => {
    if (action === 'view') {
      router.push(`/property/${listing.id}`);
      return;
    }
    if (action === 'edit') {
      router.push({ pathname: '/submit-listing', params: { editPropertyId: listing.id } });
      return;
    }

    setBusyId(listing.id);
    setFeedback(null);
    const res = await performMobileOwnerAction(user.id, listing.id, action, {
      assignedAgentUserId,
    });
    setBusyId(null);

    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setConfirmSoldPropId(null);
    setFeedback(`Listing updated (${action.replace(/_/g, ' ')}).`);
    await loadDashboard();
  };

  const togglePropertyDocs = async (propertyId: string) => {
    if (openDocsPropId === propertyId) {
      setOpenDocsPropId(null);
      return;
    }
    setOpenDocsPropId(propertyId);
    if (!docsByProp[propertyId]) {
      const docs = await fetchMobilePropertyDocuments(propertyId);
      setDocsByProp((prev) => ({ ...prev, [propertyId]: docs }));
    }
  };

  const handleSellerOfferAction = async (
    offerId: string,
    action: 'accept' | 'counter' | 'reject',
  ) => {
    if (!user?.id) return;
    setBusyId(offerId);
    setFeedback(null);
    const res = await respondMobilePurchaseOffer(offerId, user.id, {
      action,
      counterAmountMinorUnits:
        action === 'counter' ? Number.parseInt(counterAmount.replace(/[^0-9]/g, ''), 10) : undefined,
      sellerNotes: counterNote.trim() || undefined,
    });
    setBusyId(null);
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setCounterOfferId(null);
    setCounterAmount('');
    setCounterNote('');
    setFeedback(`Offer updated (${action}).`);
    await loadDashboard();
  };

  const handleSellerViewingAction = async (
    viewingId: string,
    action: 'accept' | 'reschedule_propose' | 'reject',
  ) => {
    if (!user?.id) return;
    setBusyId(viewingId);
    setFeedback(null);
    const res = await respondMobileViewing(viewingId, user.id, {
      action,
      proposedAlternateDate: action === 'reschedule_propose' ? altDate.trim() : undefined,
      proposedAlternateTime: action === 'reschedule_propose' ? altTime.trim() : undefined,
    });
    setBusyId(null);
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setRescheduleViewingId(null);
    setAltDate('');
    setFeedback(`Viewing updated (${action.replace(/_/g, ' ')}).`);
    await loadDashboard();
  };

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        {/* Header */}
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.circleBtn}>
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>
              {t.owner.dashboardTitle}
            </Text>
          </View>
          <Pressable
            onPress={async () => {
              setShowNotifs((v) => !v);
              if (data && data.unreadNotificationsCount > 0) {
                await markMobileNotificationRead(user.id);
                loadDashboard();
              }
            }}
            style={styles.circleBtn}
          >
            <Bell size={18} color={colors.textPrimary} />
            {data && data.unreadNotificationsCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{data.unreadNotificationsCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        <View style={[styles.topCtaRow, { gap: 8 }]}>
          <Pressable
            onPress={() => router.push('/submit-listing')}
            style={styles.primaryCta}
          >
            <Plus size={16} color="#FFFFFF" />
            <Text style={styles.primaryCtaText}>{t.owner.listYourProperty}</Text>
          </Pressable>
          <RentcamButton
            label={t.hospitality.operatorConsoleTab}
            variant="secondary"
            onPress={() => router.push('/operator-hospitality')}
          />
        </View>

        {/* Notifications Panel */}
        {showNotifs && data ? (
          <RentcamCard style={styles.notifCard}>
            <Text style={styles.sectionHeading}>Notifications</Text>
            {data.notifications.length === 0 ? (
              <Text style={styles.body}>No listing alerts yet.</Text>
            ) : (
              data.notifications.slice(0, 6).map((n) => (
                <View key={n.id} style={styles.notifItem}>
                  <Text style={styles.notifTitle}>
                    {language === 'fr' ? n.titleFr : n.titleEn}
                  </Text>
                  <Text style={styles.notifBody}>
                    {language === 'fr' ? n.bodyFr : n.bodyEn}
                  </Text>
                </View>
              ))
            )}
          </RentcamCard>
        ) : null}

        {/* Agency Filter */}
        {data && data.agencies.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
            <View style={styles.chipRow}>
              <Pressable
                onPress={() => setAgencyFilter(null)}
                style={[styles.chip, !agencyFilter && styles.chipActive]}
              >
                <Text style={[styles.chipText, !agencyFilter && styles.chipTextActive]}>
                  All Accounts
                </Text>
              </Pressable>
              {data.agencies.map((ag) => (
                <Pressable
                  key={ag.id}
                  onPress={() => setAgencyFilter(ag.id)}
                  style={[styles.chip, agencyFilter === ag.id && styles.chipActive]}
                >
                  <Building2 size={12} color={agencyFilter === ag.id ? '#FFFFFF' : colors.primary} />
                  <Text style={[styles.chipText, agencyFilter === ag.id && styles.chipTextActive]}>
                    {ag.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : null}

        {/* KPI Cards */}
        {data ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
            <View style={styles.kpiRow}>
              {(
                [
                  { label: t.owner.totalListings, value: data.stats.total },
                  { label: t.owner.published, value: data.stats.published },
                  { label: t.owner.pendingApproval, value: data.stats.pending },
                  { label: t.owner.drafts, value: data.stats.drafts },
                  { label: t.owner.rejected, value: data.stats.rejected },
                  { label: t.owner.unavailable, value: data.stats.unavailable },
                  { label: t.owner.enquiries, value: data.stats.totalEnquiries },
                ] as const
              ).map((kpi) => (
                <RentcamCard key={kpi.label} style={styles.kpiCard}>
                  <Text style={styles.kpiVal}>{kpi.value}</Text>
                  <Text style={styles.kpiLabel}>{kpi.label}</Text>
                </RentcamCard>
              ))}
            </View>
          </ScrollView>
        ) : null}

        {/* Resumable Wizard Drafts */}
        {data && data.drafts.length > 0 && (tab === 'all' || tab === 'drafts') ? (
          <View style={styles.draftsSection}>
            <Text style={styles.sectionHeading}>Saved Wizard Drafts</Text>
            {data.drafts.map((d) => (
              <RentcamCard key={d.id} style={styles.draftCard}>
                <View style={styles.draftRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.listingTitle}>{d.titlePreview}</Text>
                    <Text style={styles.metaText}>
                      Step {d.wizardStep} / 9 · Updated {new Date(d.updatedAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      router.push({ pathname: '/submit-listing', params: { draftId: d.id } })
                    }
                    style={styles.smallPrimaryBtn}
                  >
                    <Text style={styles.smallPrimaryText}>{t.owner.resumeDraft}</Text>
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      await deleteMobileWizardDraft(user.id, d.id);
                      loadDashboard();
                    }}
                    style={styles.smallGhostBtn}
                  >
                    <Trash2 size={14} color={colors.error} />
                  </Pressable>
                </View>
              </RentcamCard>
            ))}
          </View>
        ) : null}

        {/* Workspace Mode Switcher */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
          <View style={styles.chipRow}>
            {(
              [
                { id: 'listings', label: `Listings (${data?.listings.length ?? 0})` },
                { id: 'offers', label: `Offers (${sellerOffers.length})` },
                { id: 'viewings', label: `Viewings (${sellerViewings.length})` },
                { id: 'messages', label: `Messages (${sellerConversations.length})` },
              ] as const
            ).map((ws) => (
              <Pressable
                key={ws.id}
                onPress={() => setWorkspaceTab(ws.id)}
                style={[styles.chip, workspaceTab === ws.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, workspaceTab === ws.id && styles.chipTextActive]}>
                  {ws.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>

        {workspaceTab === 'listings' ? (
          <>
            {/* Status Tabs */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hScroll}>
              <View style={styles.chipRow}>
                {TABS.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => setTab(item.id)}
                    style={[styles.chip, tab === item.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, tab === item.id && styles.chipTextActive]}>
                      {language === 'fr' ? item.fr : item.en}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </>
        ) : null}

        {feedback ? (
          <RentcamCard style={styles.feedbackCard}>
            <Text style={styles.feedbackText}>{feedback}</Text>
          </RentcamCard>
        ) : null}

        {workspaceTab === 'offers' ? (
          <View style={styles.listStack}>
            {sellerOffers.length === 0 ? (
              <RentcamCard style={styles.card}>
                <Text style={styles.body}>No purchase offers received yet.</Text>
              </RentcamCard>
            ) : (
              sellerOffers.map((offer) => (
                <RentcamCard key={offer.id} style={styles.listingCard}>
                  <Text style={styles.statusPillText}>{offer.status}</Text>
                  <Text style={styles.listingTitle}>{offer.propertyTitle}</Text>
                  <Text style={styles.priceText}>
                    Offer: {formatMinorUnitsMoney(offer.offerAmountMinorUnits, offer.currency, language)} ·
                    Asking: {formatMinorUnitsMoney(offer.propertyAskingPriceMinorUnits, offer.currency, language)}
                  </Text>
                  <Text style={styles.metaText}>
                    Buyer: {offer.buyerName} · {new Date(offer.createdAt).toLocaleDateString()}
                  </Text>
                  {offer.message ? <Text style={styles.body}>"{offer.message}"</Text> : null}
                  {offer.counterAmountMinorUnits ? (
                    <Text style={styles.metaText}>
                      Countered at: {formatMinorUnitsMoney(offer.counterAmountMinorUnits, offer.currency, language)}
                    </Text>
                  ) : null}
                  {offer.status === 'PENDING' || offer.status === 'COUNTERED' ? (
                    <View style={styles.actionsWrap}>
                      <Pressable
                        disabled={busyId === offer.id}
                        onPress={() => handleSellerOfferAction(offer.id, 'accept')}
                        style={styles.actionBtn}
                      >
                        <Text style={[styles.actionBtnText, { color: colors.success }]}>
                          {t.transactions.acceptOfferAction}
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setCounterOfferId(counterOfferId === offer.id ? null : offer.id);
                          setCounterAmount(String(offer.propertyAskingPriceMinorUnits));
                        }}
                        style={styles.actionBtn}
                      >
                        <Text style={styles.actionBtnText}>{t.transactions.counterOfferAction}</Text>
                      </Pressable>
                      <Pressable
                        disabled={busyId === offer.id}
                        onPress={() => handleSellerOfferAction(offer.id, 'reject')}
                        style={styles.actionBtn}
                      >
                        <Text style={[styles.actionBtnText, { color: colors.error }]}>
                          {t.transactions.rejectOfferAction}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {counterOfferId === offer.id ? (
                    <View style={{ gap: 6, marginTop: 6 }}>
                      <TextInput
                        value={counterAmount}
                        onChangeText={(txt) => setCounterAmount(txt.replace(/[^0-9]/g, ''))}
                        keyboardType="numeric"
                        placeholder="Counter amount (XAF)"
                        style={styles.inlineInput}
                      />
                      <TextInput
                        value={counterNote}
                        onChangeText={setCounterNote}
                        placeholder="Optional seller terms"
                        style={styles.inlineInput}
                      />
                      <RentcamButton
                        label="Send Counter-Offer"
                        loading={busyId === offer.id}
                        onPress={() => handleSellerOfferAction(offer.id, 'counter')}
                      />
                    </View>
                  ) : null}
                </RentcamCard>
              ))
            )}
          </View>
        ) : null}

        {workspaceTab === 'viewings' ? (
          <View style={styles.listStack}>
            {sellerViewings.length === 0 ? (
              <RentcamCard style={styles.card}>
                <Text style={styles.body}>No viewing requests yet.</Text>
              </RentcamCard>
            ) : (
              sellerViewings.map((v) => (
                <RentcamCard key={v.id} style={styles.listingCard}>
                  <Text style={styles.statusPillText}>{v.status.replace(/_/g, ' ')}</Text>
                  <Text style={styles.listingTitle}>{v.propertyTitle}</Text>
                  <Text style={styles.metaText}>
                    {v.buyerName} · {v.preferredDate} at {v.preferredTime} ({v.timezone})
                  </Text>
                  {v.meetingNotes ? <Text style={styles.body}>{v.meetingNotes}</Text> : null}
                  {v.status === 'pending' ? (
                    <View style={styles.actionsWrap}>
                      <Pressable
                        disabled={busyId === v.id}
                        onPress={() => handleSellerViewingAction(v.id, 'accept')}
                        style={styles.actionBtn}
                      >
                        <Text style={[styles.actionBtnText, { color: colors.success }]}>Accept</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          setRescheduleViewingId(rescheduleViewingId === v.id ? null : v.id)
                        }
                        style={styles.actionBtn}
                      >
                        <Text style={styles.actionBtnText}>Propose Alternate</Text>
                      </Pressable>
                      <Pressable
                        disabled={busyId === v.id}
                        onPress={() => handleSellerViewingAction(v.id, 'reject')}
                        style={styles.actionBtn}
                      >
                        <Text style={[styles.actionBtnText, { color: colors.error }]}>Decline</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {rescheduleViewingId === v.id ? (
                    <View style={{ gap: 6, marginTop: 6 }}>
                      <TextInput
                        value={altDate}
                        onChangeText={setAltDate}
                        placeholder="Alternate YYYY-MM-DD"
                        style={styles.inlineInput}
                      />
                      <TextInput
                        value={altTime}
                        onChangeText={setAltTime}
                        placeholder="HH:MM (e.g. 15:00)"
                        style={styles.inlineInput}
                      />
                      <RentcamButton
                        label="Send Alternate Slot"
                        loading={busyId === v.id}
                        onPress={() => handleSellerViewingAction(v.id, 'reschedule_propose')}
                      />
                    </View>
                  ) : null}
                </RentcamCard>
              ))
            )}
          </View>
        ) : null}

        {workspaceTab === 'messages' ? (
          <View style={styles.listStack}>
            {sellerConversations.length === 0 ? (
              <RentcamCard style={styles.card}>
                <Text style={styles.body}>No buyer conversations yet.</Text>
              </RentcamCard>
            ) : (
              sellerConversations.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() =>
                    router.push({ pathname: '/(tabs)/messages', params: { conversationId: c.id } })
                  }
                >
                  <RentcamCard style={styles.listingCard}>
                    <Text style={styles.statusPillText}>{c.buyerName}</Text>
                    <Text style={styles.listingTitle}>{c.propertyTitle}</Text>
                    <Text style={styles.body} numberOfLines={2}>
                      {c.lastMessagePreview || c.subject}
                    </Text>
                    <Text style={styles.metaText}>Tap to reply in Messages</Text>
                  </RentcamCard>
                </Pressable>
              ))
            )}
          </View>
        ) : null}

        {/* Listings */}
        {workspaceTab === 'listings' ? (
          loading ? (
            <RentcamCard style={styles.card}>
              <Text style={styles.body}>Loading your listings...</Text>
            </RentcamCard>
          ) : filteredListings.length === 0 ? (
            <RentcamCard style={styles.card}>
              <Text style={styles.body}>{t.owner.noListings}</Text>
              <RentcamButton
                label={t.owner.listYourProperty}
                onPress={() => router.push('/submit-listing')}
              />
            </RentcamCard>
          ) : (
            <View style={styles.listStack}>
              {filteredListings.map((item) => {
                const statusMeta = LISTING_STATUS_META[item.moderationStatus] ?? {
                  labelEn: item.moderationStatus,
                  labelFr: item.moderationStatus,
                  tone: 'neutral',
                };
                const allowed = getAllowedOwnerActions(
                  item.moderationStatus,
                  item.availabilityStatus,
                  item.listingType,
                );
                const coverUrl =
                  item.images.find((i) => i.isCover)?.publicUrl ??
                  item.images[0]?.publicUrl ??
                  null;
                const agencyForItem = data?.agencies.find((a) => a.id === item.agencyId);
                const docsForItem = docsByProp[item.id] ?? [];

                return (
                  <RentcamCard key={item.id} style={styles.listingCard}>
                    <View style={styles.listingTop}>
                      {coverUrl ? (
                        <Image source={{ uri: coverUrl }} style={styles.thumb} />
                      ) : (
                        <View style={styles.thumbFallback}>
                          <Text style={styles.thumbFallbackText}>RENTCAM</Text>
                        </View>
                      )}
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.statusPill}>
                          <Text style={styles.statusPillText}>
                            {language === 'fr' ? statusMeta.labelFr : statusMeta.labelEn}
                          </Text>
                        </View>
                        <Text style={styles.listingTitle} numberOfLines={2}>
                          {item.title}
                        </Text>
                        <Text style={styles.priceText}>
                          {formatMinorUnitsMoney(item.priceMinorUnits, item.currency, language)}
                          {item.rentalPeriod ? ` / ${item.rentalPeriod}` : ''}
                        </Text>
                        <Text style={styles.metaText}>
                          {item.cityName} · {item.viewCount ?? 0} views · {item.enquiriesCount ?? 0} enquiries
                        </Text>
                      </View>
                    </View>

                    {(item.rejectionReason || item.moderationNotes) ? (
                      <View style={styles.reasonBox}>
                        <AlertTriangle size={14} color="#92400E" />
                        <Text style={styles.reasonText}>
                          {item.rejectionReason || item.moderationNotes}
                        </Text>
                      </View>
                    ) : null}

                    {agencyForItem && agencyForItem.canAssignAgents && agencyForItem.members.length > 0 ? (
                      <View style={styles.assignRow}>
                        <Text style={styles.metaText}>{t.owner.assignAgent}:</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                          <View style={styles.chipRow}>
                            {agencyForItem.members.map((m) => {
                              const active = item.assignedAgentUserId === m.userId;
                              return (
                                <Pressable
                                  key={m.userId}
                                  onPress={() => runAction(item, 'assign_agent', m.userId)}
                                  style={[styles.miniChip, active && styles.miniChipActive]}
                                >
                                  <Text
                                    style={[styles.miniChipText, active && styles.miniChipTextActive]}
                                  >
                                    {m.fullName}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </ScrollView>
                      </View>
                    ) : null}

                    <View style={styles.actionsWrap}>
                      {allowed.includes('view') &&
                      ['published', 'approved', 'active', 'under_offer'].includes(item.moderationStatus) ? (
                        <Pressable onPress={() => runAction(item, 'view')} style={styles.actionBtn}>
                          <Eye size={13} color={colors.textPrimary} />
                          <Text style={styles.actionBtnText}>View</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('edit') ? (
                        <Pressable onPress={() => runAction(item, 'edit')} style={styles.actionBtn}>
                          <Edit3 size={13} color={colors.primary} />
                          <Text style={styles.actionBtnText}>Edit</Text>
                        </Pressable>
                      ) : null}
                      <Pressable onPress={() => togglePropertyDocs(item.id)} style={styles.actionBtn}>
                        <Text style={styles.actionBtnText}>Private Docs</Text>
                      </Pressable>
                      {allowed.includes('mark_under_offer') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'mark_under_offer')}
                          style={styles.actionBtn}
                        >
                          <Text style={styles.actionBtnText}>{t.transactions.markUnderOfferAction}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('reopen_available') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'reopen_available')}
                          style={styles.actionBtn}
                        >
                          <Text style={styles.actionBtnText}>{t.transactions.reopenAvailableAction}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('declare_sold') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() =>
                            setConfirmSoldPropId(confirmSoldPropId === item.id ? null : item.id)
                          }
                          style={styles.actionBtn}
                        >
                          <Text style={[styles.actionBtnText, { color: '#92400E' }]}>
                            {t.transactions.declareSoldAction}
                          </Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('resubmit') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'resubmit')}
                          style={styles.actionBtn}
                        >
                          <RefreshCw size={13} color={colors.primary} />
                          <Text style={styles.actionBtnText}>{t.owner.resubmit}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('duplicate') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'duplicate')}
                          style={styles.actionBtn}
                        >
                          <Copy size={13} color={colors.textPrimary} />
                          <Text style={styles.actionBtnText}>{t.owner.duplicate}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('mark_unavailable') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'mark_unavailable')}
                          style={styles.actionBtn}
                        >
                          <Text style={styles.actionBtnText}>{t.owner.markUnavailable}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('mark_available') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'mark_available')}
                          style={styles.actionBtn}
                        >
                          <Text style={styles.actionBtnText}>{t.owner.markAvailable}</Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('withdraw') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'withdraw')}
                          style={styles.actionBtn}
                        >
                          <Text style={[styles.actionBtnText, { color: colors.error }]}>
                            {t.owner.withdraw}
                          </Text>
                        </Pressable>
                      ) : null}
                      {allowed.includes('delete_draft') ? (
                        <Pressable
                          disabled={busyId === item.id}
                          onPress={() => runAction(item, 'delete_draft')}
                          style={styles.actionBtn}
                        >
                          <Trash2 size={13} color={colors.error} />
                          <Text style={[styles.actionBtnText, { color: colors.error }]}>
                            {t.owner.deleteDraft}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {confirmSoldPropId === item.id ? (
                      <View style={styles.reasonBox}>
                        <View style={{ flex: 1, gap: 6 }}>
                          <Text style={styles.reasonText}>
                            Confirm seller declaration: marking "{item.title}" as Sold removes it from active marketplace search.
                          </Text>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <RentcamButton
                              label="Confirm Declare Sold"
                              loading={busyId === item.id}
                              onPress={() => runAction(item, 'declare_sold')}
                              style={{ flex: 1 }}
                            />
                            <RentcamButton
                              label="Cancel"
                              variant="secondary"
                              onPress={() => setConfirmSoldPropId(null)}
                              style={{ flex: 1 }}
                            />
                          </View>
                        </View>
                      </View>
                    ) : null}

                    {openDocsPropId === item.id ? (
                      <View style={styles.docsBox}>
                        <Text style={styles.metaText}>
                          Private Supporting Documents ({docsForItem.length})
                        </Text>
                        {docsForItem.length === 0 ? (
                          <Text style={styles.metaText}>
                            No private documents uploaded yet. Edit listing Step 6 to upload.
                          </Text>
                        ) : (
                          docsForItem.map((doc) => (
                            <Text key={doc.id} style={styles.docLine}>
                              • {DOCUMENT_TYPE_META[doc.documentType]?.[language === 'fr' ? 'labelFr' : 'labelEn'] ?? doc.documentType} ({doc.reviewStatus})
                            </Text>
                          ))
                        )}
                      </View>
                    ) : null}
                  </RentcamCard>
                );
              })}
            </View>
          )
        ) : null}
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  circleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  title: { ...typography.heading, color: colors.textPrimary },
  body: { ...typography.body, fontSize: 13, color: colors.textSecondary },
  card: { padding: spacing.lg, gap: spacing.sm },
  topCtaRow: { marginBottom: spacing.md },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  primaryCtaText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  notifCard: { marginBottom: spacing.md, gap: 8 },
  notifItem: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 },
  notifTitle: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  notifBody: { fontSize: 12, color: colors.textSecondary },
  hScroll: { marginBottom: spacing.sm },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { minWidth: 108, paddingVertical: 10, paddingHorizontal: 12 },
  kpiVal: { fontSize: 20, fontWeight: '700', color: colors.primary },
  kpiLabel: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  draftsSection: { gap: 8, marginBottom: spacing.md },
  sectionHeading: { ...typography.caption, color: colors.textSecondary },
  draftCard: { padding: spacing.sm },
  draftRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  smallPrimaryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
  },
  smallPrimaryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  smallGhostBtn: { padding: 8 },
  feedbackCard: { backgroundColor: '#F0F6F3', marginBottom: spacing.sm },
  feedbackText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  listStack: { gap: spacing.sm, marginBottom: spacing.xl },
  listingCard: { gap: spacing.sm },
  listingTop: { flexDirection: 'row', gap: spacing.sm },
  thumb: { width: 84, height: 84, borderRadius: radius.sm, backgroundColor: colors.surfaceMuted },
  thumbFallback: {
    width: 84,
    height: 84,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbFallbackText: { fontSize: 10, fontWeight: '700', color: colors.accent },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: '#EEF5F1',
  },
  statusPillText: { fontSize: 11, fontWeight: '700', color: colors.primary },
  listingTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  priceText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  metaText: { fontSize: 12, color: colors.textSecondary },
  reasonBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderRadius: radius.sm,
    padding: 8,
  },
  reasonText: { flex: 1, fontSize: 12, color: '#92400E' },
  assignRow: { gap: 4 },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  miniChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  miniChipText: { fontSize: 11, fontWeight: '600', color: colors.textPrimary },
  miniChipTextActive: { color: '#FFFFFF' },
  actionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
  },
  actionBtnText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  inlineInput: {
    minHeight: 42,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    paddingHorizontal: 10,
    fontSize: 13,
    color: colors.textPrimary,
  },
  docsBox: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
    gap: 4,
  },
  docLine: { fontSize: 12, color: colors.textPrimary },
});
