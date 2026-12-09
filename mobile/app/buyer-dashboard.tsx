import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, Calendar, Handshake, MessageSquare, ShieldAlert } from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../shared/constants/cameroon';
import { LEGAL_DISCLAIMER_EN, LEGAL_DISCLAIMER_FR } from '../../shared/constants/marketplace';
import type { BuyerDashboardSummary, PropertyListing } from '../../shared/types/marketplace';
import { PropertyCard } from '../src/components/PropertyCard';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../src/components/ui/Primitives';
import { useAuth } from '../src/contexts/AuthContext';
import { useI18n } from '../src/contexts/I18nContext';
import { useMarketplace } from '../src/contexts/MarketplaceContext';
import { fetchRecentlyViewedProperties, fetchSavedProperties } from '../src/services/marketplace';
import {
  fetchMobileBuyerDashboard,
  respondMobilePurchaseOffer,
  respondMobileViewing,
} from '../src/services/transactions';
import { colors, radius, spacing, typography } from '../src/theme/tokens';

type BuyerTab = 'offers' | 'viewings' | 'messages' | 'saved';

export default function BuyerDashboardScreen() {
  const { user } = useAuth();
  const { language, t } = useI18n();
  const { savedIds, toggleSave } = useMarketplace();

  const [tab, setTab] = useState<BuyerTab>('offers');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<BuyerDashboardSummary>({
    conversations: [],
    viewings: [],
    offers: [],
    savedCount: 0,
    recentlyViewedCount: 0,
    notifications: [],
  });
  const [savedProps, setSavedProps] = useState<PropertyListing[]>([]);
  const [recentProps, setRecentProps] = useState<PropertyListing[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const [dashRes, saved, recent] = await Promise.all([
      fetchMobileBuyerDashboard(user.id),
      fetchSavedProperties(user.id),
      fetchRecentlyViewedProperties(user.id),
    ]);
    if (dashRes.error) {
      setFeedback({ tone: 'error', text: dashRes.error });
    }
    if (dashRes.data) {
      setSummary(dashRes.data);
    }
    setSavedProps(saved);
    setRecentProps(recent);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleOfferAction = async (
    offerId: string,
    action: 'accept_counter' | 'withdraw',
  ) => {
    if (!user?.id) return;
    setBusyId(offerId);
    setFeedback(null);
    const res = await respondMobilePurchaseOffer(offerId, user.id, { action });
    setBusyId(null);
    if (res.error) {
      setFeedback({ tone: 'error', text: res.error });
      return;
    }
    setFeedback({
      tone: 'success',
      text:
        action === 'accept_counter'
          ? language === 'fr'
            ? 'Contre-offre acceptee.'
            : 'Counter-offer accepted.'
          : language === 'fr'
            ? 'Offre retiree.'
            : 'Purchase offer withdrawn.',
    });
    loadAll();
  };

  const handleViewingAction = async (
    viewingId: string,
    action: 'confirm_alternate' | 'cancel',
  ) => {
    if (!user?.id) return;
    setBusyId(viewingId);
    setFeedback(null);
    const res = await respondMobileViewing(viewingId, user.id, { action });
    setBusyId(null);
    if (res.error) {
      setFeedback({ tone: 'error', text: res.error });
      return;
    }
    setFeedback({
      tone: 'success',
      text:
        action === 'confirm_alternate'
          ? language === 'fr'
            ? 'Nouveau creneau confirme.'
            : 'Alternate viewing slot confirmed.'
          : language === 'fr'
            ? 'Demande de visite annulee.'
            : 'Viewing request cancelled.',
    });
    loadAll();
  };

  if (!user) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <View style={styles.headerRow}>
            <Pressable onPress={() => router.back()} style={styles.backBtn}>
              <ArrowLeft size={18} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.title}>{t.transactions.buyerDashboardTab}</Text>
          </View>
          <RentcamCard style={styles.card}>
            <Text style={styles.heading}>
              {language === 'fr' ? 'Connectez-vous pour acceder a votre espace acheteur' : 'Sign in to access your Buyer Hub'}
            </Text>
            <Text style={styles.body}>
              {language === 'fr'
                ? 'Suivez vos offres d’achat, demandes de visite, conversations et biens sauvegardes.'
                : 'Track purchase offers, counter-offers, viewing appointments, conversations, and saved listings.'}
            </Text>
            <RentcamButton
              label={t.auth.signInCta}
              onPress={() => router.push({ pathname: '/(auth)/login', params: { redirect: '/buyer-dashboard' } })}
            />
          </RentcamCard>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button">
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t.transactions.buyerDashboardTab}</Text>
            <Text style={styles.subtitle}>
              {summary.offers.length} {language === 'fr' ? 'offres' : 'offers'} · {summary.viewings.length}{' '}
              {language === 'fr' ? 'visites' : 'viewings'} · {summary.conversations.length}{' '}
              {language === 'fr' ? 'discussions' : 'threads'}
            </Text>
          </View>
        </View>

        <RentcamCard style={styles.legalNoticeCard}>
          <View style={styles.legalNoticeRow}>
            <ShieldAlert size={16} color="#92400E" />
            <Text style={styles.legalNoticeText}>
              {language === 'fr' ? LEGAL_DISCLAIMER_FR : LEGAL_DISCLAIMER_EN}
            </Text>
          </View>
        </RentcamCard>

        {feedback ? (
          <RentcamCard
            style={[
              styles.feedbackCard,
              feedback.tone === 'error' ? styles.feedbackError : styles.feedbackSuccess,
            ]}
          >
            <Text
              style={[
                styles.feedbackText,
                feedback.tone === 'error' ? { color: colors.danger } : { color: colors.success },
              ]}
            >
              {feedback.text}
            </Text>
          </RentcamCard>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {(
            [
              { id: 'offers', label: `${language === 'fr' ? 'Offres' : 'Offers'} (${summary.offers.length})` },
              { id: 'viewings', label: `${language === 'fr' ? 'Visites' : 'Viewings'} (${summary.viewings.length})` },
              { id: 'messages', label: `${language === 'fr' ? 'Messages' : 'Messages'} (${summary.conversations.length})` },
              { id: 'saved', label: `${language === 'fr' ? 'Favoris & Vus' : 'Saved & Recent'} (${savedProps.length})` },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.id}
              onPress={() => setTab(item.id)}
              style={[styles.tabBtn, tab === item.id && styles.tabBtnActive]}
            >
              <Text style={[styles.tabBtnText, tab === item.id && styles.tabBtnTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {loading ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.body}>{language === 'fr' ? 'Chargement...' : 'Loading buyer activity...'}</Text>
          </RentcamCard>
        ) : null}

        {!loading && tab === 'offers' ? (
          summary.offers.length === 0 ? (
            <RentcamCard style={styles.card}>
              <Text style={styles.heading}>
                {language === 'fr' ? 'Aucune offre soumise' : 'No purchase offers yet'}
              </Text>
              <Text style={styles.body}>
                {language === 'fr'
                  ? 'Explorez les maisons, terrains ou locaux commerciaux a vendre pour faire une offre.'
                  : 'Explore homes, land plots, or commercial properties for sale and submit an offer.'}
              </Text>
              <RentcamButton
                label={t.marketplace.exploreAllCta}
                variant="secondary"
                onPress={() => router.push({ pathname: '/(tabs)/explore', params: { categorySlug: 'residential-buy' } })}
              />
            </RentcamCard>
          ) : (
            <View style={styles.list}>
              {summary.offers.map((offer) => (
                <RentcamCard key={offer.id} style={styles.card}>
                  <View style={styles.itemTop}>
                    <View style={styles.iconTitleRow}>
                      <Handshake size={15} color={colors.primary} />
                      <Text style={styles.metaText}>{offer.status}</Text>
                    </View>
                    <Text style={styles.metaText}>
                      {new Date(offer.createdAt).toLocaleDateString()}
                    </Text>
                  </View>

                  <Pressable onPress={() => router.push(`/property/${offer.propertyId}`)}>
                    <Text style={styles.heading}>{offer.propertyTitle}</Text>
                  </Pressable>
                  <Text style={styles.body}>
                    {offer.propertyCity} · {language === 'fr' ? 'Prix demande' : 'Asking'}:{' '}
                    {formatMinorUnitsMoney(offer.propertyAskingPriceMinorUnits, offer.currency, language)}
                  </Text>
                  <Text style={styles.offerAmount}>
                    {language === 'fr' ? 'Votre offre' : 'Your Offer'}:{' '}
                    {formatMinorUnitsMoney(offer.offerAmountMinorUnits, offer.currency, language)}
                  </Text>
                  {offer.counterAmountMinorUnits ? (
                    <Text style={styles.counterAmount}>
                      {language === 'fr' ? 'Contre-offre du vendeur' : 'Seller Counter-Offer'}:{' '}
                      {formatMinorUnitsMoney(offer.counterAmountMinorUnits, offer.currency, language)}
                    </Text>
                  ) : null}
                  {offer.sellerNotes ? (
                    <Text style={styles.noteText}>
                      {language === 'fr' ? 'Note vendeur' : 'Seller note'}: {offer.sellerNotes}
                    </Text>
                  ) : null}

                  {offer.history.length > 0 ? (
                    <View style={styles.historyBox}>
                      <Text style={styles.historyTitle}>
                        {language === 'fr' ? 'Historique' : 'Offer History'}
                      </Text>
                      {offer.history.map((h) => (
                        <Text key={h.id} style={styles.historyLine}>
                          {h.toStatus} · {formatMinorUnitsMoney(h.amountMinorUnits, offer.currency, language)} ·{' '}
                          {new Date(h.createdAt).toLocaleDateString()}
                        </Text>
                      ))}
                    </View>
                  ) : null}

                  <View style={styles.actionRow}>
                    {offer.status === 'COUNTERED' ? (
                      <RentcamButton
                        label={t.transactions.acceptCounterAction}
                        loading={busyId === offer.id}
                        onPress={() => handleOfferAction(offer.id, 'accept_counter')}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                    {offer.status === 'PENDING' || offer.status === 'COUNTERED' ? (
                      <RentcamButton
                        label={t.transactions.withdrawOfferAction}
                        variant="secondary"
                        loading={busyId === offer.id}
                        onPress={() => handleOfferAction(offer.id, 'withdraw')}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                </RentcamCard>
              ))}
            </View>
          )
        ) : null}

        {!loading && tab === 'viewings' ? (
          summary.viewings.length === 0 ? (
            <RentcamCard style={styles.card}>
              <Text style={styles.heading}>
                {language === 'fr' ? 'Aucune visite planifiee' : 'No viewing appointments yet'}
              </Text>
              <Text style={styles.body}>
                {language === 'fr'
                  ? 'Demandez une visite depuis la fiche de tout bien a louer ou a acheter.'
                  : 'Request a property viewing directly from any listing detail page.'}
              </Text>
            </RentcamCard>
          ) : (
            <View style={styles.list}>
              {summary.viewings.map((v) => (
                <RentcamCard key={v.id} style={styles.card}>
                  <View style={styles.itemTop}>
                    <View style={styles.iconTitleRow}>
                      <Calendar size={15} color={colors.primary} />
                      <Text style={styles.metaText}>{v.status.replace(/_/g, ' ')}</Text>
                    </View>
                    <Text style={styles.metaText}>{v.timezone}</Text>
                  </View>
                  <Pressable onPress={() => router.push(`/property/${v.propertyId}`)}>
                    <Text style={styles.heading}>{v.propertyTitle}</Text>
                  </Pressable>
                  <Text style={styles.body}>
                    {v.propertyCity} · {v.preferredDate} at {v.preferredTime}
                  </Text>
                  {v.proposedAlternateDate && v.proposedAlternateTime ? (
                    <Text style={styles.counterAmount}>
                      {language === 'fr' ? 'Nouveau creneau propose' : 'Proposed alternate'}:{' '}
                      {v.proposedAlternateDate} {v.proposedAlternateTime} ({v.timezone})
                    </Text>
                  ) : null}
                  {v.sellerResponseNotes ? (
                    <Text style={styles.noteText}>{v.sellerResponseNotes}</Text>
                  ) : null}
                  <View style={styles.actionRow}>
                    {v.status === 'reschedule_proposed' ? (
                      <RentcamButton
                        label={language === 'fr' ? 'Confirmer ce creneau' : 'Confirm Alternate'}
                        loading={busyId === v.id}
                        onPress={() => handleViewingAction(v.id, 'confirm_alternate')}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                    {v.status === 'pending' ||
                    v.status === 'accepted' ||
                    v.status === 'reschedule_proposed' ? (
                      <RentcamButton
                        label={language === 'fr' ? 'Annuler' : 'Cancel'}
                        variant="secondary"
                        loading={busyId === v.id}
                        onPress={() => handleViewingAction(v.id, 'cancel')}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                </RentcamCard>
              ))}
            </View>
          )
        ) : null}

        {!loading && tab === 'messages' ? (
          summary.conversations.length === 0 ? (
            <RentcamCard style={styles.card}>
              <Text style={styles.heading}>
                {language === 'fr' ? 'Aucune discussion' : 'No conversations yet'}
              </Text>
              <Text style={styles.body}>
                {language === 'fr'
                  ? 'Contactez un vendeur ou une agence depuis une annonce pour demarrer un fil.'
                  : 'Message a seller or agency from any listing to start a conversation.'}
              </Text>
            </RentcamCard>
          ) : (
            <View style={styles.list}>
              {summary.conversations.map((conv) => (
                <Pressable
                  key={conv.id}
                  onPress={() =>
                    router.push({ pathname: '/(tabs)/messages', params: { conversationId: conv.id } })
                  }
                >
                  <RentcamCard style={styles.card}>
                    <View style={styles.itemTop}>
                      <View style={styles.iconTitleRow}>
                        <MessageSquare size={15} color={colors.primary} />
                        <Text style={styles.metaText}>{conv.agencyName || conv.sellerName}</Text>
                      </View>
                      <Text style={styles.metaText}>
                        {new Date(conv.lastMessageAt).toLocaleDateString()}
                      </Text>
                    </View>
                    <Text style={styles.heading}>{conv.propertyTitle}</Text>
                    <Text style={styles.body} numberOfLines={2}>
                      {conv.lastMessagePreview || conv.subject}
                    </Text>
                  </RentcamCard>
                </Pressable>
              ))}
            </View>
          )
        ) : null}

        {!loading && tab === 'saved' ? (
          <View style={styles.list}>
            <Text style={styles.sectionHeading}>
              {language === 'fr' ? 'Biens sauvegardes' : 'Saved Listings'} ({savedProps.length})
            </Text>
            {savedProps.length === 0 ? (
              <RentcamCard style={styles.card}>
                <Text style={styles.body}>{t.marketplace.savedEmptyBody}</Text>
              </RentcamCard>
            ) : (
              savedProps.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  language={language}
                  saved={savedIds.includes(prop.id)}
                  onPress={() => router.push(`/property/${prop.id}`)}
                  onToggleSave={() => toggleSave(prop.id)}
                />
              ))
            )}
            {recentProps.length > 0 ? (
              <>
                <Text style={styles.sectionHeading}>{t.marketplace.recentlyViewedTitle}</Text>
                {recentProps.map((prop) => (
                  <PropertyCard
                    key={`rv-${prop.id}`}
                    property={prop}
                    language={language}
                    saved={savedIds.includes(prop.id)}
                    onPress={() => router.push(`/property/${prop.id}`)}
                    onToggleSave={() => toggleSave(prop.id)}
                  />
                ))}
              </>
            ) : null}
          </View>
        ) : null}
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...typography.display, color: colors.textPrimary },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  legalNoticeCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    marginBottom: spacing.md,
  },
  legalNoticeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  legalNoticeText: { flex: 1, fontSize: 12, lineHeight: 17, color: '#92400E' },
  feedbackCard: { marginBottom: spacing.sm },
  feedbackError: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  feedbackSuccess: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  feedbackText: { fontSize: 13, fontWeight: '600' },
  tabRow: { gap: 8, marginBottom: spacing.md },
  tabBtn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  tabBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabBtnText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  tabBtnTextActive: { color: '#FFFFFF' },
  list: { gap: spacing.sm },
  card: { padding: spacing.md, gap: 6 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, textTransform: 'capitalize' },
  heading: { ...typography.heading, color: colors.textPrimary },
  body: { ...typography.body, fontSize: 14, color: colors.textSecondary },
  offerAmount: { fontSize: 15, fontWeight: '700', color: colors.primary },
  counterAmount: { fontSize: 14, fontWeight: '700', color: '#B45309' },
  noteText: { fontSize: 13, color: colors.textPrimary },
  historyBox: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
    gap: 3,
  },
  historyTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  historyLine: { fontSize: 12, color: colors.textSecondary },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  sectionHeading: { ...typography.heading, color: colors.textPrimary, marginTop: spacing.xs },
});
