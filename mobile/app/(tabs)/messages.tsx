import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, MessageSquare, Send } from 'lucide-react-native';
import { formatMinorUnitsMoney } from '../../../shared/constants/cameroon';
import type { ConversationMessageRecord, ConversationRecord } from '../../../shared/types/marketplace';
import {
  AnimatedEntrance,
  RentcamButton,
  RentcamCard,
  ScreenContainer,
} from '../../src/components/ui/Primitives';
import { useAuth } from '../../src/contexts/AuthContext';
import { useI18n } from '../../src/contexts/I18nContext';
import { supabase } from '../../src/lib/supabase';
import {
  fetchMobileConversationMessages,
  fetchMobileConversations,
  sendMobileConversationMessage,
} from '../../src/services/transactions';
import { colors, radius, spacing, typography } from '../../src/theme/tokens';

interface EnquiryItem {
  id: string;
  enquiry_type: string;
  message: string;
  status: string;
  created_at: string;
  properties: { title?: string } | null;
}

export default function MessagesScreen() {
  const params = useLocalSearchParams<{ conversationId?: string }>();
  const { user } = useAuth();
  const { language, t } = useI18n();

  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [activeConv, setActiveConv] = useState<ConversationRecord | null>(null);
  const [messages, setMessages] = useState<ConversationMessageRecord[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    if (!user?.id) {
      setConversations([]);
      setEnquiries([]);
      return;
    }
    setLoading(true);
    const [convList, eqRes] = await Promise.all([
      fetchMobileConversations(user.id),
      supabase
        ? supabase
            .from('enquiries')
            .select('id, enquiry_type, message, status, created_at, properties(title)')
            .or(`sender_user_id.eq.${user.id},recipient_user_id.eq.${user.id}`)
            .order('created_at', { ascending: false })
            .limit(15)
        : Promise.resolve({ data: [] }),
    ]);
    setConversations(convList);
    setEnquiries(((eqRes as { data: unknown[] | null }).data as EnquiryItem[]) ?? []);
    setLoading(false);

    if (params.conversationId) {
      const target = convList.find((c) => c.id === params.conversationId);
      if (target) {
        setActiveConv(target);
      }
    }
  }, [params.conversationId, user?.id]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const loadThread = useCallback(
    async (conv: ConversationRecord) => {
      if (!user?.id) return;
      setLoadingThread(true);
      setFeedback(null);
      const res = await fetchMobileConversationMessages(conv.id, user.id);
      if (res.error) setFeedback(res.error);
      setMessages(res.messages);
      setLoadingThread(false);
    },
    [user?.id],
  );

  useEffect(() => {
    if (activeConv) {
      loadThread(activeConv);
    }
  }, [activeConv, loadThread]);

  const handleSendReply = async () => {
    if (!user?.id || !activeConv || !replyText.trim()) return;
    setSending(true);
    setFeedback(null);
    const res = await sendMobileConversationMessage(activeConv.id, user.id, replyText.trim());
    setSending(false);
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setReplyText('');
    await loadThread(activeConv);
    loadInbox();
  };

  if (!user) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <Text style={styles.title}>{t.nav.messages}</Text>
          <RentcamCard style={styles.card}>
            <Text style={styles.heading}>
              {language === 'fr' ? 'Connectez-vous pour vos messages' : 'Sign in to view conversations'}
            </Text>
            <Text style={styles.body}>
              {language === 'fr'
                ? 'Discutez avec les vendeurs, agents et agences directement depuis chaque annonce.'
                : 'Message property sellers, agents, and agencies securely from any listing once signed in.'}
            </Text>
            <View style={styles.ctaWrap}>
              <RentcamButton label={t.auth.signInCta} onPress={() => router.push('/(auth)/login')} />
            </View>
          </RentcamCard>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  if (activeConv) {
    return (
      <ScreenContainer>
        <AnimatedEntrance>
          <View style={styles.threadHeader}>
            <Pressable
              onPress={() => {
                setActiveConv(null);
                setMessages([]);
              }}
              accessibilityRole="button"
              style={styles.backBtn}
            >
              <ArrowLeft size={18} color={colors.textPrimary} />
              <Text style={styles.backText}>{language === 'fr' ? 'Boite' : 'Inbox'}</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push(`/property/${activeConv.propertyId}`)}
              style={{ flex: 1 }}
            >
              <Text style={styles.threadTitle} numberOfLines={1}>
                {activeConv.propertyTitle}
              </Text>
              <Text style={styles.threadMeta} numberOfLines={1}>
                {activeConv.propertyCity} ·{' '}
                {formatMinorUnitsMoney(activeConv.propertyPriceMinorUnits, 'XAF', language)}
              </Text>
            </Pressable>
          </View>

          {feedback ? (
            <RentcamCard style={styles.feedbackCard}>
              <Text style={styles.feedbackText}>{feedback}</Text>
            </RentcamCard>
          ) : null}

          <ScrollView style={styles.threadMessages} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {loadingThread ? (
              <Text style={styles.body}>
                {language === 'fr' ? 'Chargement des messages...' : 'Loading thread...'}
              </Text>
            ) : messages.length === 0 ? (
              <Text style={styles.body}>
                {language === 'fr' ? 'Aucun message dans ce fil.' : 'No messages in this thread yet.'}
              </Text>
            ) : (
              messages.map((m) => {
                const mine = m.senderUserId === user.id;
                return (
                  <View
                    key={m.id}
                    style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}
                  >
                    <Text style={[styles.bubbleRole, mine && { color: '#D1FAE5' }]}>
                      {mine ? (language === 'fr' ? 'Vous' : 'You') : m.senderRole} ·{' '}
                      {new Date(m.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                    <Text style={[styles.bubbleBody, mine && { color: '#FFFFFF' }]}>{m.body}</Text>
                  </View>
                );
              })
            )}
          </ScrollView>

          <View style={styles.composerRow}>
            <TextInput
              value={replyText}
              onChangeText={setReplyText}
              placeholder={language === 'fr' ? 'Ecrire votre message...' : 'Write your message...'}
              placeholderTextColor={colors.textMuted}
              multiline
              style={styles.composerInput}
            />
            <Pressable
              onPress={handleSendReply}
              disabled={sending || !replyText.trim()}
              accessibilityRole="button"
              style={[
                styles.sendBtn,
                (sending || !replyText.trim()) && { opacity: 0.45 },
              ]}
            >
              <Send size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        </AnimatedEntrance>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <AnimatedEntrance>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{t.nav.messages}</Text>
          <Pressable
            onPress={() => router.push('/buyer-dashboard')}
            accessibilityRole="button"
            style={styles.hubBtn}
          >
            <Text style={styles.hubBtnText}>{t.transactions.buyerDashboardTab}</Text>
          </Pressable>
        </View>

        {loading ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.body}>
              {language === 'fr' ? 'Chargement des conversations...' : 'Loading conversations...'}
            </Text>
          </RentcamCard>
        ) : conversations.length === 0 && enquiries.length === 0 ? (
          <RentcamCard style={styles.card}>
            <Text style={styles.heading}>
              {language === 'fr' ? 'Aucune conversation pour le moment' : 'No conversations yet'}
            </Text>
            <Text style={styles.body}>
              {language === 'fr'
                ? 'Lorsque vous contactez un vendeur, demandez une visite ou soumettez une offre, le fil apparait ici.'
                : 'When you contact a seller, request a viewing, or discuss a purchase offer, your threads appear here.'}
            </Text>
          </RentcamCard>
        ) : (
          <View style={styles.list}>
            {conversations.map((conv) => {
              const isBuyer = conv.buyerUserId === user.id;
              const unread = isBuyer ? conv.buyerUnreadCount : conv.sellerUnreadCount;
              const counterparty = isBuyer ? conv.agencyName || conv.sellerName : conv.buyerName;
              return (
                <Pressable key={conv.id} onPress={() => setActiveConv(conv)}>
                  <RentcamCard style={styles.card}>
                    <View style={styles.convTop}>
                      <Text style={styles.label}>
                        {conv.enquiryType.replace(/_/g, ' ')} · {counterparty}
                      </Text>
                      {unread > 0 ? (
                        <Text style={styles.unreadCount}>{unread} new</Text>
                      ) : null}
                    </View>
                    <Text style={styles.heading}>{conv.propertyTitle}</Text>
                    <Text style={styles.body} numberOfLines={2}>
                      {conv.lastMessagePreview || conv.subject}
                    </Text>
                    <View style={styles.convFooter}>
                      <Text style={styles.timestamp}>
                        {conv.propertyCity} · {new Date(conv.lastMessageAt).toLocaleDateString()}
                      </Text>
                      <View style={styles.openThreadRow}>
                        <MessageSquare size={13} color={colors.primary} />
                        <Text style={styles.openThreadText}>
                          {language === 'fr' ? 'Ouvrir' : 'Open thread'}
                        </Text>
                      </View>
                    </View>
                  </RentcamCard>
                </Pressable>
              );
            })}

            {enquiries.length > 0 ? (
              <Text style={styles.sectionSubheading}>
                {language === 'fr' ? 'Demandes anterieures' : 'Direct Enquiries'}
              </Text>
            ) : null}
            {enquiries.map((item) => (
              <RentcamCard key={item.id} style={styles.card}>
                <Text style={styles.label}>
                  {item.enquiry_type.replace(/_/g, ' ')} · {item.status}
                </Text>
                <Text style={styles.heading}>{item.properties?.title ?? 'Property Enquiry'}</Text>
                <Text style={styles.body}>{item.message}</Text>
                <Text style={styles.timestamp}>{new Date(item.created_at).toLocaleDateString()}</Text>
              </RentcamCard>
            ))}
          </View>
        )}
      </AnimatedEntrance>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  title: {
    ...typography.display,
    color: colors.textPrimary,
  },
  hubBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  hubBtnText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  list: { gap: spacing.sm },
  card: { padding: spacing.md, gap: 6 },
  convTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { ...typography.caption, color: colors.accent, textTransform: 'capitalize' },
  unreadCount: { fontSize: 11, fontWeight: '700', color: colors.primary },
  heading: { ...typography.heading, color: colors.textPrimary },
  body: { ...typography.body, color: colors.textSecondary, fontSize: 14 },
  convFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  timestamp: { ...typography.caption, color: colors.textMuted },
  openThreadRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  openThreadText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  sectionSubheading: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  ctaWrap: { marginTop: spacing.sm },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingRight: 8,
  },
  backText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  threadTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  threadMeta: { fontSize: 12, color: colors.textSecondary },
  feedbackCard: { backgroundColor: '#FEF2F2', borderColor: '#FECACA', marginBottom: 8 },
  feedbackText: { fontSize: 12, color: colors.danger },
  threadMessages: { maxHeight: 420, marginBottom: spacing.sm },
  bubble: {
    padding: spacing.sm,
    borderRadius: radius.md,
    maxWidth: '86%',
  },
  bubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: colors.primary,
  },
  bubbleTheirs: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubbleRole: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: 3,
    textTransform: 'capitalize',
  },
  bubbleBody: {
    fontSize: 14,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingTop: spacing.xs,
  },
  composerInput: {
    flex: 1,
    minHeight: 46,
    maxHeight: 110,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textPrimary,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
