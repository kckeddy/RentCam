import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  CreditCard,
  FileBarChart,
  Gavel,
  Globe2,
  History,
  Home,
  Hotel,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  ensureWebSupabaseClient,
  getWebSupabaseClient,
  useWebSupabaseState,
} from '../lib/supabase';
import { validateSignInFields } from '../../shared/validation/cameroon';
import { PropertyPhoto } from './PropertyMedia';
import { PropertyMapCanvas } from './PropertyMapCanvas';
import { AdminTrustSafetyPanel } from './AdminTrustSafetyPanel';
import { AdminCommunicationPanel } from './AdminCommunicationPanel';
import { SecuritySchemaView } from './SecuritySchemaView';
import { SlideOutDrawer } from './navigation/SlideOutDrawer';
import { AdminBottomNav } from '../admin/components/AdminBottomNav';
import { AdminSidebarNav } from '../admin/components/AdminSidebarNav';
import { getTranslations } from '../../shared/i18n/translations';
import {
  buildAdminAuthPath,
  buildAdminPath,
  parseAdminLocation,
  resolveActiveAdminBottomNav,
  type AdminBottomNavId,
  type AdminCommSubTab,
  type AdminSectionId,
  type AdminSidebarItem,
  type AdminSidebarItemId,
  type AdminTrustSubTab,
} from '../../shared/navigation/navigationConfig';
import { hasAdminAccess, hasSuperAdminAccess } from '../../shared/security/rbac';
import type { AppRole, SupportedLanguage } from '../../shared/types/domain';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  PAYMENT_READINESS_PROVIDERS,
  formatMinorUnitsMoney,
} from '../../shared/constants/cameroon';
import {
  CAMEROON_CITY_CENTROIDS,
  CAMEROON_DEFAULT_CENTER,
  isValidCoordinatePair,
  type CoordinateAuditFinding,
} from '../../shared/geo/geospatial';
import type {
  CoordinateStatus,
  DuplicateClusterItem,
  LocationVisibility,
  PropertyListing,
  PropertyReportRecord,
  PurchaseOfferRecord,
  ViewingAppointmentRecord,
} from '../../shared/types/marketplace';
import type { GuesthouseSummary, ReservationRecord } from '../../shared/types/guesthouse';

type AdminNavId = AdminSectionId;

interface ModerationHistoryRow {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyCity: string;
  actorName: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  notes: string | null;
  createdAt: string;
}

interface MessagesOversightState {
  stats: {
    totalConversations: number;
    totalMessages: number;
    reportedMessagesCount: number;
  };
  recentConversations: Array<{
    id: string;
    conversationType: string;
    subject: string;
    propertyTitle: string | null;
    buyerName: string;
    sellerName: string;
    status: string;
    lastMessageAt: string;
  }>;
  reportedMessages: Array<{
    id: string;
    messageId: string;
    conversationId: string | null;
    reporterName: string;
    reason: string;
    details: string | null;
    messagePreview: string;
    status: string;
    createdAt: string;
  }>;
}

interface OverviewCounts {
  users: number;
  agencies: number;
  auditLogs: number;
  activeCities: number;
}

interface OverviewAnalytics {
  publishedListings: number;
  pendingListings: number;
  guesthouses: number;
  reservations: number;
  openReports: number;
  openSupportTickets: number;
}

interface AdminUserRow {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  preferred_language: string;
  primary_account_category: string;
  verification_status: string;
  is_suspended: boolean;
  created_at: string;
}

interface AdminAgencyRow {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone_number: string;
  verification_status: string;
  created_at: string;
}

interface AuditLogRow {
  id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  severity: string;
  created_at: string;
}

export function AdminConsole({
  language,
  session,
  roles,
  onSessionRefresh,
  drawerOpen = false,
  onOpenDrawer,
  onCloseDrawer,
  statusNotice = null,
  onClearStatusNotice,
  onOpenForgotPassword,
}: {
  language: SupportedLanguage;
  session: Session | null;
  roles: AppRole[];
  onSessionRefresh: () => Promise<void>;
  drawerOpen?: boolean;
  onOpenDrawer?: () => void;
  onCloseDrawer?: () => void;
  statusNotice?: string | null;
  onClearStatusNotice?: () => void;
  onOpenForgotPassword?: () => void;
}) {
  const t = getTranslations(language);
  const initialParsed = useMemo(() => {
    if (typeof window === 'undefined') {
      return parseAdminLocation('/admin/overview');
    }
    return parseAdminLocation(window.location.pathname);
  }, []);

  const [activeSection, setActiveSection] = useState<AdminNavId>(initialParsed.section);
  const [activeSidebarItemId, setActiveSidebarItemId] = useState<AdminSidebarItemId>(initialParsed.itemId);
  const [trustSubTab, setTrustSubTab] = useState<AdminTrustSubTab>(initialParsed.trustSubTab ?? 'identity');
  const [commSubTab, setCommSubTab] = useState<AdminCommSubTab>(initialParsed.commSubTab ?? 'support');
  const [subNavNonce, setSubNavNonce] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const skipNextPushRef = useRef(false);

  const supabaseState = useWebSupabaseState();

  // Login state (no hardcoded credentials)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginTouched, setLoginTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Admin data state
  const [counts, setCounts] = useState<OverviewCounts | null>(null);
  const [analytics, setAnalytics] = useState<OverviewAnalytics | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [agencies, setAgencies] = useState<AdminAgencyRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [listingStatusFilter, setListingStatusFilter] = useState<string>('pending_review');
  const [listingCategoryFilter, setListingCategoryFilter] = useState<string>('all');
  const [moderationMsg, setModerationMsg] = useState<string | null>(null);
  const [inspectingListing, setInspectingListing] = useState<PropertyListing | null>(null);
  const [inspectHistory, setInspectHistory] = useState<{
    statusHistory: Array<{ id: string; from_status: string | null; to_status: string; reason: string | null; created_at: string }>;
    moderationHistory: Array<{ id: string; action: string; from_status: string | null; to_status: string; notes: string | null; created_at: string }>;
    documents: Array<{ id: string; title: string; documentType: string; reviewStatus: string; mimeType: string; fileSizeBytes: number; signedUrl: string | null; createdAt: string }>;
  } | null>(null);
  const [moderationReasonInput, setModerationReasonInput] = useState('');
  const [adminGuesthouses, setAdminGuesthouses] = useState<GuesthouseSummary[]>([]);
  const [adminReservations, setAdminReservations] = useState<ReservationRecord[]>([]);
  const [resStatusFilter, setResStatusFilter] = useState<string>('all');
  const [adminReports, setAdminReports] = useState<PropertyReportRecord[]>([]);
  const [duplicateClusters, setDuplicateClusters] = useState<DuplicateClusterItem[]>([]);
  const [adminViewings, setAdminViewings] = useState<ViewingAppointmentRecord[]>([]);
  const [adminOffers, setAdminOffers] = useState<PurchaseOfferRecord[]>([]);
  const [moderationHistory, setModerationHistory] = useState<ModerationHistoryRow[]>([]);
  const [messagesOversight, setMessagesOversight] = useState<MessagesOversightState | null>(null);
  const [reportResolutionNotes, setReportResolutionNotes] = useState<Record<string, string>>({});
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);
  const [accountFeedback, setAccountFeedback] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Super Admin role elevation form
  const [targetUserId, setTargetUserId] = useState('');
  const [targetRole, setTargetRole] = useState<AppRole>('admin');
  const [assignReason, setAssignReason] = useState('');
  const [assignResult, setAssignResult] = useState<string | null>(null);

  // Admin Location expansion form
  const [newCityRegion, setNewCityRegion] = useState('CE');
  const [newCityNameEn, setNewCityNameEn] = useState('');
  const [newCityNameFr, setNewCityNameFr] = useState('');
  const [newCitySlug, setNewCitySlug] = useState('');
  const [cityCreateFeedback, setCityCreateFeedback] = useState<string | null>(null);

  // Phase 6: Admin Locations & Map Audit state
  const [locAuditSummary, setLocAuditSummary] = useState<{
    total: number;
    verified: number;
    unverified: number;
    missing: number;
    invalid: number;
    flagged: number;
    mismatch: number;
  } | null>(null);
  const [locAuditListings, setLocAuditListings] = useState<
    Array<PropertyListing & { auditFinding: CoordinateAuditFinding | null }>
  >([]);
  const [locAuditFilter, setLocAuditFilter] = useState<'issues' | 'missing' | 'invalid_mismatch' | 'verified' | 'all'>('issues');
  const [locAuditReports, setLocAuditReports] = useState<
    Array<{
      id: string;
      property_id: string;
      reason: string;
      details: string | null;
      status: string;
      created_at: string;
    }>
  >([]);
  const [locAuditEvents, setLocAuditEvents] = useState<
    Array<{
      id: string;
      property_id: string;
      action: string;
      previous_status: string | null;
      new_status: string;
      notes: string | null;
      created_at: string;
    }>
  >([]);
  const [managedCountries, setManagedCountries] = useState<Array<Record<string, unknown>>>([]);
  const [managedRegions, setManagedRegions] = useState<Array<Record<string, unknown>>>([]);
  const [managedCities, setManagedCities] = useState<Array<Record<string, unknown>>>([]);

  const [editingLocListing, setEditingLocListing] = useState<
    (PropertyListing & { auditFinding: CoordinateAuditFinding | null }) | null
  >(null);
  const [editLat, setEditLat] = useState<string>('');
  const [editLng, setEditLng] = useState<string>('');
  const [editCoordStatus, setEditCoordStatus] = useState<CoordinateStatus>('verified');
  const [editVisibility, setEditVisibility] = useState<LocationVisibility>('approximate');
  const [editNeighbourhood, setEditNeighbourhood] = useState<string>('');
  const [editStreetLandmark, setEditStreetLandmark] = useState<string>('');
  const [editLocNotes, setEditLocNotes] = useState<string>('');
  const [locSaveFeedback, setLocSaveFeedback] = useState<string | null>(null);
  const [locSaving, setLocSaving] = useState(false);

  const [newCountryIso, setNewCountryIso] = useState('');
  const [newCountryNameEn, setNewCountryNameEn] = useState('');
  const [newCountryNameFr, setNewCountryNameFr] = useState('');
  const [newCountryCurrency, setNewCountryCurrency] = useState('XOF');
  const [newCountryDial, setNewCountryDial] = useState('+225');
  const [countryCreateFeedback, setCountryCreateFeedback] = useState<string | null>(null);

  const [newRegionCountry, setNewRegionCountry] = useState('CM');
  const [newRegionCode, setNewRegionCode] = useState('');
  const [newRegionNameEn, setNewRegionNameEn] = useState('');
  const [newRegionNameFr, setNewRegionNameFr] = useState('');
  const [regionCreateFeedback, setRegionCreateFeedback] = useState<string | null>(null);

  const isAdmin = hasAdminAccess(roles);
  const isSuperAdmin = hasSuperAdminAccess(roles);

  const navigateToAdminItem = useCallback((item: AdminSidebarItem) => {
    if (!item.section) return;
    if (item.superAdminOnly && !isSuperAdmin) return;
    setActiveSidebarItemId(item.id);
    if (item.trustSubTab) setTrustSubTab(item.trustSubTab);
    if (item.commSubTab) setCommSubTab(item.commSubTab);
    setSubNavNonce((n) => n + 1);
    setActiveSection(item.section);
    onCloseDrawer?.();
  }, [isSuperAdmin, onCloseDrawer]);

  const handleBottomNavSelect = (destination: AdminBottomNavId) => {
    switch (destination) {
      case 'overview':
        navigateToAdminItem({ id: 'overview', group: 'administration', section: 'overview', slug: '/admin/overview' });
        break;
      case 'listings':
        navigateToAdminItem({ id: 'approvals', group: 'marketplace', section: 'approvals', badgeType: 'pendingApprovals', slug: '/admin/approvals' });
        break;
      case 'users':
        navigateToAdminItem({ id: 'users', group: 'usersBusiness', section: 'users', slug: '/admin/users' });
        break;
      case 'reports':
        navigateToAdminItem({ id: 'fraud-reports', group: 'trustSafety', section: 'reports', badgeType: 'openReports', slug: '/admin/reports' });
        break;
      case 'more':
        if (drawerOpen) {
          onCloseDrawer?.();
        } else {
          onOpenDrawer?.();
        }
        break;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !session || !isAdmin) return;
    const targetPath = buildAdminPath({
      itemId: activeSidebarItemId,
      section: activeSection,
      trustSubTab,
      commSubTab,
    });
    if (skipNextPushRef.current) {
      skipNextPushRef.current = false;
      return;
    }
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ section: activeSection }, '', targetPath);
    }
  }, [activeSection, activeSidebarItemId, commSubTab, isAdmin, session, trustSubTab]);

  useEffect(() => {
    const onPopState = () => {
      skipNextPushRef.current = true;
      const parsed = parseAdminLocation(window.location.pathname);
      if (parsed.section === 'rlsGovernance' && !isSuperAdmin) {
        setActiveSection('overview');
        setActiveSidebarItemId('overview');
        return;
      }
      setActiveSidebarItemId(parsed.itemId);
      setActiveSection(parsed.section);
      if (parsed.trustSubTab) setTrustSubTab(parsed.trustSubTab);
      if (parsed.commSubTab) setCommSubTab(parsed.commSubTab);
      setSubNavNonce((n) => n + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isSuperAdmin]);

  const loadAdminData = useCallback(async () => {
    if (!session?.access_token || !isAdmin) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const headers = { Authorization: `Bearer ${session.access_token}` };
      const catParam =
        listingCategoryFilter !== 'all'
          ? `&categorySlug=${encodeURIComponent(listingCategoryFilter)}`
          : '';
      const [
        ovRes,
        usersRes,
        agRes,
        logRes,
        listRes,
        ghRes,
        resRes,
        repRes,
        dupRes,
        locRes,
        viewingsRes,
        offersRes,
        modHistRes,
        msgOvRes,
      ] = await Promise.all([
        fetch('/api/admin/overview', { headers }),
        fetch('/api/admin/users', { headers }),
        fetch('/api/admin/agencies', { headers }),
        fetch('/api/admin/audit-logs', { headers }),
        fetch(`/api/admin/listings?status=${encodeURIComponent(listingStatusFilter)}${catParam}`, { headers }),
        fetch('/api/admin/guesthouses', { headers }),
        fetch(`/api/admin/reservations?status=${encodeURIComponent(resStatusFilter)}`, { headers }),
        fetch('/api/admin/reports', { headers }),
        fetch('/api/admin/listings/duplicates', { headers }),
        fetch('/api/admin/locations/audit', { headers }),
        fetch('/api/admin/transactions/viewings', { headers }),
        fetch('/api/admin/transactions/offers', { headers }),
        fetch('/api/admin/moderation/history', { headers }),
        fetch('/api/admin/messages/oversight', { headers }),
      ]);

      if (!ovRes.ok) {
        if (ovRes.status === 401 || ovRes.status === 403) {
          await onSessionRefresh();
          return;
        }
        const errBody = await ovRes.json().catch(() => ({}));
        throw new Error(errBody.error || `Admin endpoint rejected request (${ovRes.status})`);
      }

      const [
        ovJson,
        usersJson,
        agJson,
        logJson,
        listJson,
        ghJson,
        resJson,
        repJson,
        dupJson,
        locJson,
        viewingsJson,
        offersJson,
        modHistJson,
        msgOvJson,
      ] = await Promise.all([
        ovRes.json(),
        usersRes.ok ? usersRes.json() : { users: [] },
        agRes.ok ? agRes.json() : { agencies: [] },
        logRes.ok ? logRes.json() : { logs: [] },
        listRes.ok ? listRes.json() : { listings: [] },
        ghRes.ok ? ghRes.json() : { guesthouses: [] },
        resRes.ok ? resRes.json() : { reservations: [] },
        repRes.ok ? repRes.json() : { reports: [] },
        dupRes.ok ? dupRes.json() : { clusters: [] },
        locRes.ok ? locRes.json() : null,
        viewingsRes.ok ? viewingsRes.json() : { viewings: [] },
        offersRes.ok ? offersRes.json() : { offers: [] },
        modHistRes.ok ? modHistRes.json() : { history: [] },
        msgOvRes.ok ? msgOvRes.json() : null,
      ]);

      setCounts(ovJson.counts);
      setAnalytics(ovJson.analytics ?? null);
      setUsers(usersJson.users ?? []);
      setAgencies(agJson.agencies ?? []);
      setAuditLogs(logJson.logs ?? []);
      setListings(listJson.listings ?? []);
      setAdminGuesthouses(ghJson.guesthouses ?? []);
      setAdminReservations(resJson.reservations ?? []);
      setAdminReports(repJson.reports ?? []);
      setDuplicateClusters(dupJson.clusters ?? []);
      setAdminViewings(viewingsJson.viewings ?? []);
      setAdminOffers(offersJson.offers ?? []);
      setModerationHistory(modHistJson.history ?? []);
      if (msgOvJson) {
        setMessagesOversight(msgOvJson);
      }
      if (locJson) {
        setLocAuditSummary(locJson.summary ?? null);
        setLocAuditListings(locJson.listings ?? []);
        setLocAuditReports(locJson.reports ?? []);
        setLocAuditEvents(locJson.auditEvents ?? []);
        setManagedCountries(locJson.countries ?? []);
        setManagedRegions(locJson.regions ?? []);
        setManagedCities(locJson.cities ?? []);
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setDataLoading(false);
    }
  }, [session?.access_token, isAdmin, listingStatusFilter, listingCategoryFilter, resStatusFilter, onSessionRefresh]);

  useEffect(() => {
    if (session && isAdmin) {
      loadAdminData();
    }
  }, [session, isAdmin, loadAdminData]);

  useEffect(() => {
    if (!inspectingListing || !session?.access_token || !isAdmin) {
      setInspectHistory(null);
      return;
    }
    fetch(`/api/admin/listings/${inspectingListing.id}/history`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json) setInspectHistory(json);
      })
      .catch(() => {});
  }, [inspectingListing, session?.access_token, isAdmin]);

  const signInValidation = validateSignInFields({ email, password }, language);

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setAuthError(null);
    setLoginTouched({ email: true, password: true });

    if (!signInValidation.isValid) {
      setAuthError(
        signInValidation.errors.email ??
          signInValidation.errors.password ??
          'Enter a valid administrator email and password.',
      );
      return;
    }

    setSigningIn(true);
    try {
      const supabase = await ensureWebSupabaseClient();
      if (!supabase) {
        setAuthError('Supabase client environment variables are not configured.');
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: signInValidation.normalizedEmail,
        password,
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      setPassword('');
      setLoginTouched({ email: false, password: false });
      await onSessionRefresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleRoleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignResult(null);
    if (!session?.access_token) return;
    const res = await fetch('/api/admin/roles/assign', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        targetUserId: targetUserId.trim(),
        role: targetRole,
        reason: assignReason.trim(),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAssignResult(body.error || `Rejected (${res.status})`);
      return;
    }
    setAssignResult(`Assigned ${body.role} to ${body.targetUserId}`);
    setTargetUserId('');
    setAssignReason('');
    loadAdminData();
  };

  const handleModerateListing = async (
    propertyId: string,
    decision: 'approved' | 'rejected' | 'changes_requested' | 'suspended',
    featuredStatus?: boolean,
    explicitNotes?: string,
  ) => {
    if (!session?.access_token) return;
    setModerationMsg(null);
    const notesText = explicitNotes?.trim() || moderationReasonInput.trim();
    if (decision !== 'approved' && notesText.length < 5) {
      setModerationMsg('Enter a clear reason (at least 5 characters) before rejecting, requesting corrections, or suspending.');
      return;
    }

    const res = await fetch(`/api/admin/listings/${propertyId}/moderate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        decision,
        featuredStatus,
        notes: notesText || `Approved via RENTCAM Admin Console`,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setModerationMsg(json.error || 'Moderation failed.');
      return;
    }
    setModerationMsg(`Listing ${propertyId} updated to ${json.moderationStatus}.`);
    setModerationReasonInput('');
    setInspectingListing(null);
    loadAdminData();
  };

  const handleCreateCity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    setCityCreateFeedback(null);
    const res = await fetch('/api/admin/locations/cities', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        regionCode: newCityRegion,
        nameEn: newCityNameEn,
        nameFr: newCityNameFr || newCityNameEn,
        slug: newCitySlug,
        isMajorHub: false,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setCityCreateFeedback(json.error || 'Failed to add city.');
      return;
    }
    setCityCreateFeedback(`Added city ${json.city?.name_en ?? newCityNameEn}.`);
    setNewCityNameEn('');
    setNewCityNameFr('');
    setNewCitySlug('');
    loadAdminData();
  };

  const openLocationEditor = (item: PropertyListing & { auditFinding: CoordinateAuditFinding | null }) => {
    setEditingLocListing(item);
    setEditLat(item.latitude !== null ? String(item.latitude) : '');
    setEditLng(item.longitude !== null ? String(item.longitude) : '');
    setEditCoordStatus(
      item.coordinateStatus && item.coordinateStatus !== 'missing'
        ? item.coordinateStatus
        : 'verified',
    );
    setEditVisibility(item.locationVisibility ?? 'approximate');
    setEditNeighbourhood(item.neighbourhood ?? '');
    setEditStreetLandmark(item.streetOrLandmark ?? '');
    setEditLocNotes('');
    setLocSaveFeedback(null);
  };

  const handleSaveLocationCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLocListing || !session?.access_token) return;
    setLocSaveFeedback(null);

    const parsedLat = editLat.trim() === '' ? null : Number(editLat.trim());
    const parsedLng = editLng.trim() === '' ? null : Number(editLng.trim());
    if ((parsedLat === null) !== (parsedLng === null)) {
      setLocSaveFeedback('Enter both latitude and longitude, or leave both empty.');
      return;
    }
    if (parsedLat !== null && parsedLng !== null && !isValidCoordinatePair(parsedLat, parsedLng)) {
      setLocSaveFeedback('Coordinates must be valid WGS84 values (excluding 0, 0).');
      return;
    }
    if (editLocNotes.trim().length < 4) {
      setLocSaveFeedback('Provide a brief audit note (at least 4 characters).');
      return;
    }

    setLocSaving(true);
    const res = await fetch(`/api/admin/locations/listings/${editingLocListing.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        latitude: parsedLat,
        longitude: parsedLng,
        coordinateStatus: editCoordStatus,
        locationVisibility: editVisibility,
        neighbourhood: editNeighbourhood.trim() || null,
        streetOrLandmark: editStreetLandmark.trim() || null,
        notes: editLocNotes.trim(),
      }),
    });
    setLocSaving(false);

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setLocSaveFeedback(json.error || `Location update failed (${res.status}).`);
      return;
    }
    setLocSaveFeedback(
      `Saved location status "${json.coordinateStatus}" for "${editingLocListing.title}".`,
    );
    setEditingLocListing(null);
    loadAdminData();
  };

  const handleCreateCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    setCountryCreateFeedback(null);
    const res = await fetch('/api/admin/locations/countries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        isoCode: newCountryIso.trim().toUpperCase(),
        nameEn: newCountryNameEn.trim(),
        nameFr: (newCountryNameFr || newCountryNameEn).trim(),
        defaultCurrency: newCountryCurrency.trim().toUpperCase() || 'XOF',
        phoneDialCode: newCountryDial.trim() || '+225',
        isLaunchMarket: false,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setCountryCreateFeedback(json.error || 'Failed to add country.');
      return;
    }
    setCountryCreateFeedback(`Added country ${json.country?.name_en ?? newCountryNameEn}.`);
    setNewCountryIso('');
    setNewCountryNameEn('');
    setNewCountryNameFr('');
    loadAdminData();
  };

  const handleCreateRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token) return;
    setRegionCreateFeedback(null);
    const res = await fetch('/api/admin/locations/regions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        countryCode: newRegionCountry.trim().toUpperCase() || 'CM',
        code: newRegionCode.trim().toUpperCase(),
        nameEn: newRegionNameEn.trim(),
        nameFr: (newRegionNameFr || newRegionNameEn).trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setRegionCreateFeedback(json.error || 'Failed to add region.');
      return;
    }
    setRegionCreateFeedback(`Added region ${json.region?.name_en ?? newRegionNameEn}.`);
    setNewRegionCode('');
    setNewRegionNameEn('');
    setNewRegionNameFr('');
    loadAdminData();
  };

  const handleReviewUser = async (
    userId: string,
    payload: { verificationStatus?: 'verified' | 'rejected' | 'pending'; isSuspended?: boolean },
  ) => {
    if (!session?.access_token) return;
    setAccountFeedback(null);
    const res = await fetch(`/api/admin/accounts/${userId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAccountFeedback(json.error || 'Unable to update user account.');
      return;
    }
    setAccountFeedback(`Updated user ${userId.slice(0, 8)} account review status.`);
    loadAdminData();
  };

  const handleReviewAgency = async (
    agencyId: string,
    verificationStatus: 'verified' | 'rejected' | 'pending',
  ) => {
    if (!session?.access_token) return;
    setAccountFeedback(null);
    const res = await fetch(`/api/admin/agencies/${agencyId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ verificationStatus }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAccountFeedback(json.error || 'Unable to update agency verification.');
      return;
    }
    setAccountFeedback(`Updated agency ${agencyId.slice(0, 8)} to ${verificationStatus}.`);
    loadAdminData();
  };

  const handleResolveReport = async (
    reportId: string,
    status: 'reviewing' | 'resolved' | 'dismissed',
    resolutionAction:
      | 'no_action'
      | 'listing_suspended'
      | 'corrections_requested'
      | 'marked_duplicate'
      | 'dismissed',
  ) => {
    if (!session?.access_token) return;
    setReportFeedback(null);
    const notes =
      reportResolutionNotes[reportId]?.trim() ||
      `Reviewed via Admin Console (${resolutionAction.replace(/_/g, ' ')})`;
    const res = await fetch(`/api/admin/reports/${reportId}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        status,
        resolutionAction,
        resolutionNotes: notes.length >= 5 ? notes : `${notes} — admin review`,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setReportFeedback(json.error || 'Unable to resolve report.');
      return;
    }
    setReportFeedback(`Report ${reportId.slice(0, 8)} marked ${status} (${resolutionAction}).`);
    loadAdminData();
  };

  // Protected Route Gate: Unauthenticated or Unauthorized Users (no module layout leaked)
  if (!session || !isAdmin) {
    const showEmailError =
      Boolean(signInValidation.errors.email) && (loginTouched.email || email.trim().length > 0);
    const showPasswordError = Boolean(signInValidation.errors.password) && loginTouched.password;

    return (
      <div className="mx-auto max-w-md">
        <div className="rounded-xl border border-[#E2DFD7] bg-white p-7">
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F3D2E]">
            <Lock className="h-4 w-4" />
            <span>Protected Administrator Gateway</span>
          </div>
          <h2 className="mt-2 font-display text-2xl font-bold text-[#141A17]">
            {t.admin.signInTitle}
          </h2>
          <p className="mt-1.5 text-sm text-[#4F5B54]">{t.admin.signInSubtitle}</p>

          {statusNotice && (
            <div
              role="status"
              data-testid="admin-sign-in-notice"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#0F3D2E]/25 bg-[#EEF5F1] p-4 text-xs leading-relaxed text-[#0F3D2E]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{statusNotice}</span>
            </div>
          )}

          {!supabaseState.checking && !supabaseState.configured && (
            <div className="mt-5 rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs leading-relaxed text-[#4F5B54]">
              <p className="font-semibold text-[#141A17]">Supabase credentials not configured</p>
              <p className="mt-1">
                Configure <code className="font-mono">VITE_SUPABASE_URL</code>,{' '}
                <code className="font-mono">VITE_SUPABASE_ANON_KEY</code>, and server-side{' '}
                <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in your environment secrets.
              </p>
            </div>
          )}

          {session && !isAdmin && (
            <div className="mt-5 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4" />
                <span>403 Forbidden — Insufficient Role</span>
              </div>
              <p className="mt-1">
                Signed in as <strong>{session.user.email}</strong>. Administrator routes reject ordinary accounts.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await getWebSupabaseClient()?.auth.signOut();
                  await onSessionRefresh();
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#991B1B]/30 bg-white px-3 py-1.5 font-medium text-[#991B1B] hover:bg-[#FEF2F2]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          )}

          <form onSubmit={handleAdminSignIn} noValidate className="mt-6 space-y-4">
            <label className="block text-xs font-medium text-[#4F5B54]">
              Administrator email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                aria-invalid={showEmailError}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setAuthError(null);
                }}
                onBlur={() => setLoginTouched((prev) => ({ ...prev, email: true }))}
                placeholder="admin@rentcam.com"
                className={`mt-1.5 w-full rounded-lg border bg-[#F7F6F2] px-3.5 py-2.5 text-sm text-[#141A17] focus:outline-none ${
                  showEmailError
                    ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                    : 'border-[#E2DFD7] focus:border-[#0F3D2E]'
                }`}
              />
              {showEmailError && (
                <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                  {signInValidation.errors.email}
                </span>
              )}
            </label>

            <div className="block text-xs font-medium text-[#4F5B54]">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="admin-sign-in-password">Password</label>
                <a
                  href={
                    typeof window !== 'undefined'
                      ? buildAdminAuthPath('forgot-password', window.location.pathname)
                      : '/forgot-password'
                  }
                  data-testid="admin-forgot-password-link"
                  onClick={(e) => {
                    if (
                      !onOpenForgotPassword ||
                      e.metaKey ||
                      e.ctrlKey ||
                      e.shiftKey ||
                      e.altKey ||
                      e.button !== 0
                    ) {
                      return;
                    }
                    e.preventDefault();
                    onOpenForgotPassword();
                  }}
                  className="text-xs font-semibold text-[#0F3D2E] hover:underline"
                >
                  {t.auth.forgotLink}
                </a>
              </div>
              <input
                id="admin-sign-in-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                aria-invalid={showPasswordError}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setAuthError(null);
                  onClearStatusNotice?.();
                }}
                onBlur={() => setLoginTouched((prev) => ({ ...prev, password: true }))}
                className={`mt-1.5 w-full rounded-lg border bg-[#F7F6F2] px-3.5 py-2.5 text-sm text-[#141A17] focus:outline-none ${
                  showPasswordError
                    ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                    : 'border-[#E2DFD7] focus:border-[#0F3D2E]'
                }`}
              />
              {showPasswordError && (
                <span className="mt-1 block text-[11px] font-medium text-[#B91C1C]">
                  {signInValidation.errors.password}
                </span>
              )}
            </div>

            {authError && (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {authError}
              </p>
            )}

            <button
              type="submit"
              data-testid="admin-sign-in-submit"
              disabled={signingIn || !signInValidation.isValid}
              className="w-full rounded-lg bg-[#0F3D2E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#195843] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {signingIn ? 'Verifying role...' : t.auth.signInCta}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleAdminSignOut = async () => {
    await getWebSupabaseClient()?.auth.signOut();
    onCloseDrawer?.();
    await onSessionRefresh();
  };

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      {/* Desktop Persistent / Collapsible Sidebar Navigation */}
      <aside
        className={`hidden shrink-0 rounded-xl border border-[#E2DFD7] bg-white p-3 transition-[width] duration-200 lg:flex lg:flex-col ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-72'
        }`}
      >
        <div className="mb-2 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] text-[#4F5B54] transition-colors hover:border-[#0F3D2E] hover:text-[#141A17]"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <AdminSidebarNav
          language={language}
          roles={roles}
          userEmail={session.user.email}
          activeItemId={activeSidebarItemId}
          pendingApprovalsCount={analytics?.pendingListings ?? 0}
          openReportsCount={analytics?.openReports ?? 0}
          openTicketsCount={analytics?.openSupportTickets ?? 0}
          compact={sidebarCollapsed}
          onSelectItem={navigateToAdminItem}
          onSignOut={handleAdminSignOut}
        />
      </aside>

      {/* Mobile & Tablet Slide-Out Navigation Drawer */}
      <SlideOutDrawer
        open={drawerOpen}
        onClose={() => onCloseDrawer?.()}
        ariaLabel={language === 'fr' ? 'Menu administration RENTCAM' : 'RENTCAM Administration Menu'}
        closeLabel={t.nav.closeMenu}
        headerContent={
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F3D2E] text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-[#0F3D2E]">RENTCAM Admin</p>
              <p className="truncate text-[11px] text-[#4F5B54]">Governance & Moderation</p>
            </div>
          </div>
        }
      >
        <AdminSidebarNav
          language={language}
          roles={roles}
          userEmail={session.user.email}
          activeItemId={activeSidebarItemId}
          pendingApprovalsCount={analytics?.pendingListings ?? 0}
          openReportsCount={analytics?.openReports ?? 0}
          openTicketsCount={analytics?.openSupportTickets ?? 0}
          onSelectItem={navigateToAdminItem}
          onSignOut={handleAdminSignOut}
        />
      </SlideOutDrawer>

      {/* Mobile & Tablet Fixed Bottom Bar (Authorized Admins Only) */}
      <AdminBottomNav
        language={language}
        activeDestination={resolveActiveAdminBottomNav(activeSection, drawerOpen)}
        pendingApprovalsCount={analytics?.pendingListings ?? 0}
        openReportsCount={analytics?.openReports ?? 0}
        onSelectDestination={handleBottomNavSelect}
      />

      {/* Main Content Viewport */}
      <div className="min-w-0 flex-1 space-y-6">
        {dataError && (
          <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
            {dataError}
          </div>
        )}

        {activeSection === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
                <p className="text-xs text-[#4F5B54]">Registered Profiles</p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                  {dataLoading ? '...' : counts?.users ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
                <p className="text-xs text-[#4F5B54]">Registered Agencies</p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                  {dataLoading ? '...' : counts?.agencies ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
                <p className="text-xs text-[#4F5B54]">Audit Log Events</p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                  {dataLoading ? '...' : counts?.auditLogs ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-5">
                <p className="text-xs text-[#4F5B54]">Active Cameroon Cities</p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                  {dataLoading ? '...' : counts?.activeCities ?? CAMEROON_CITIES.length}
                </p>
              </div>
            </div>

            {analytics && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Published Listings</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F3D2E]">
                    {analytics.publishedListings}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Pending Approval</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#B45309]">
                    {analytics.pendingListings}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Guesthouses</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                    {analytics.guesthouses}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Reservations</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                    {analytics.reservations}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Open Fraud Reports</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#B91C1C]">
                    {analytics.openReports}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                  <p className="text-xs text-[#4F5B54]">Open Support Tickets</p>
                  <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                    {analytics.openSupportTickets}
                  </p>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
              <h3 className="font-display text-base font-semibold text-[#141A17]">
                Recent Security & Account Audit Logs
              </h3>
              {auditLogs.length === 0 ? (
                <p className="mt-3 text-sm text-[#4F5B54]">
                  No audit events recorded yet. Events are automatically logged on registration, role changes, and agency invites.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                        <th className="py-2 pr-4 font-medium">Action</th>
                        <th className="py-2 pr-4 font-medium">Resource</th>
                        <th className="py-2 pr-4 font-medium">Severity</th>
                        <th className="py-2 text-right font-medium">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-4 font-mono text-xs text-[#141A17]">{log.action}</td>
                          <td className="py-2.5 pr-4 text-xs text-[#4F5B54]">{log.resource_type}</td>
                          <td className="py-2.5 pr-4 text-xs text-[#4F5B54]">{log.severity}</td>
                          <td className="py-2.5 text-right font-mono text-xs tabular-nums text-[#4F5B54]">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === 'users' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#141A17]">Registered Users & Seller Verification</h3>
              <p className="text-xs text-[#4F5B54]">
                Verify property owners/agents or suspend violating accounts. All reviews write to immutable audit logs.
              </p>
            </div>
            {accountFeedback && (
              <p className="rounded-lg bg-[#EEF5F1] p-3 text-xs font-semibold text-[#0F3D2E]">{accountFeedback}</p>
            )}
            {users.length === 0 ? (
              <p className="mt-3 text-sm text-[#4F5B54]">No user records found in Supabase profiles.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Name</th>
                      <th className="py-2.5 pr-4 font-medium">Email</th>
                      <th className="py-2.5 pr-4 font-medium">Category</th>
                      <th className="py-2.5 pr-4 font-medium">Verification</th>
                      <th className="py-2.5 pr-4 font-medium">Joined</th>
                      <th className="py-2.5 text-right font-medium">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-4 font-medium text-[#141A17]">
                          {u.full_name || '—'}
                          {u.is_suspended && (
                            <span className="ml-2 font-mono text-[10px] font-semibold text-[#B91C1C]">
                              [SUSPENDED]
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#4F5B54]">{u.email}</td>
                        <td className="py-2.5 pr-4 text-xs text-[#141A17]">{u.primary_account_category}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#4F5B54]">{u.verification_status}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-[#4F5B54]">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {u.verification_status !== 'verified' && (
                              <button
                                type="button"
                                onClick={() => handleReviewUser(u.id, { verificationStatus: 'verified' })}
                                className="rounded bg-[#0F3D2E] px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                Verify
                              </button>
                            )}
                            {u.verification_status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleReviewUser(u.id, { verificationStatus: 'rejected' })}
                                className="rounded border border-[#B91C1C]/30 px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C]"
                              >
                                Reject
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleReviewUser(u.id, { isSuspended: !u.is_suspended })}
                              className="rounded border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-[11px] font-semibold text-[#141A17]"
                            >
                              {u.is_suspended ? 'Reinstate' : 'Suspend'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSection === 'agencies' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#141A17]">Real-Estate Agencies</h3>
              <p className="text-xs text-[#4F5B54]">
                Approve or reject registered real-estate agencies before verified agency badges display publicly.
              </p>
            </div>
            {accountFeedback && (
              <p className="rounded-lg bg-[#EEF5F1] p-3 text-xs font-semibold text-[#0F3D2E]">{accountFeedback}</p>
            )}
            {agencies.length === 0 ? (
              <p className="mt-3 text-sm text-[#4F5B54]">
                No agencies registered yet. Agency accounts created in Phase 1 appear here for verification.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Agency</th>
                      <th className="py-2.5 pr-4 font-medium">Email</th>
                      <th className="py-2.5 pr-4 font-medium">Phone</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {agencies.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 pr-4 font-medium text-[#141A17]">{a.name}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#4F5B54]">{a.email}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#4F5B54]">{a.phone_number}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-[#4F5B54]">{a.verification_status}</td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {a.verification_status !== 'verified' && (
                              <button
                                type="button"
                                onClick={() => handleReviewAgency(a.id, 'verified')}
                                className="rounded bg-[#0F3D2E] px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                Verify Agency
                              </button>
                            )}
                            {a.verification_status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleReviewAgency(a.id, 'rejected')}
                                className="rounded border border-[#B91C1C]/30 px-2.5 py-1 text-[11px] font-semibold text-[#B91C1C]"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {(activeSection === 'listings' || activeSection === 'approvals') && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  {activeSection === 'approvals' ? 'Listing Approval Queue' : 'Property Listings'}
                </h3>
                <p className="text-xs text-[#4F5B54]">
                  Only listings with <code className="font-mono">moderation_status = approved</code> appear in public marketplace search.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={listingCategoryFilter}
                  onChange={(e) => setListingCategoryFilter(e.target.value)}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                >
                  <option value="all">All Categories</option>
                  <option value="residential-buy">Houses & Apts for Sale</option>
                  <option value="land-buy">Land & Plots for Sale</option>
                  <option value="commercial-rent">Commercial for Rent</option>
                  <option value="commercial-buy">Commercial for Sale</option>
                  <option value="residential-rent">Residential Rent</option>
                  <option value="guesthouse-short-stay">Guesthouses & Short Stay</option>
                </select>
                <div className="flex flex-wrap gap-1.5">
                  {(['pending_review', 'published', 'under_offer', 'sold', 'needs_correction', 'rejected', 'suspended', 'all'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setListingStatusFilter(status)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        listingStatusFilter === status
                          ? 'bg-[#0F3D2E] text-white'
                          : 'bg-[#F7F6F2] text-[#4F5B54]'
                      }`}
                    >
                      {status.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3">
              <label className="block text-xs font-medium text-[#4F5B54]">
                Moderation Notes / Rejection Reason (required for Reject, Request Corrections, or Suspend)
                <input
                  type="text"
                  value={moderationReasonInput}
                  onChange={(e) => setModerationReasonInput(e.target.value)}
                  placeholder="e.g. Photos are blurry or price/location requires verification..."
                  className="mt-1.5 w-full rounded-md border border-[#E2DFD7] bg-white px-3 py-2 text-xs text-[#141A17]"
                />
              </label>
            </div>

            {moderationMsg && (
              <p className="rounded-lg bg-[#EEF5F1] p-3 text-xs font-semibold text-[#0F3D2E]">
                {moderationMsg}
              </p>
            )}

            {listings.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">
                No property listings found for status filter "{listingStatusFilter}".
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Property</th>
                      <th className="py-2.5 pr-4 font-medium">City</th>
                      <th className="py-2.5 pr-4 font-medium">Price</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium">Moderation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {listings.map((item) => {
                      const thumb =
                        item.images.find((i) => i.isCover)?.publicUrl ??
                        item.images[0]?.publicUrl ??
                        null;
                      return (
                        <tr key={item.id}>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3">
                              <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E2DFD7]">
                                <PropertyPhoto
                                  src={thumb}
                                  alt={item.title}
                                  categorySlug={item.categorySlug}
                                  propertyType={item.propertyType}
                                  language={language}
                                  compact
                                />
                              </div>
                              <div>
                                <p className="font-semibold text-[#141A17]">{item.title}</p>
                                <p className="text-xs text-[#4F5B54]">
                                  {item.categorySlug} · {item.propertyType} · {item.images.length}{' '}
                                  media · {item.advertiserRole?.replace(/_/g, ' ') || 'owner'}
                                </p>
                              </div>
                            </div>
                          </td>
                        <td className="py-3 pr-4 text-xs text-[#4F5B54]">{item.cityName}</td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#141A17]">
                          {formatMinorUnitsMoney(item.priceMinorUnits, item.currency, language)}
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          <span className="font-mono text-[#141A17]">{item.moderationStatus}</span>
                          {item.featuredStatus ? ' · Featured' : ''}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectingListing(item)}
                              className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-xs font-semibold text-[#141A17]"
                            >
                              Inspect
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateListing(item.id, 'approved', false)}
                              className="rounded-md bg-[#0F3D2E] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateListing(item.id, 'approved', true)}
                              className="rounded-md bg-[#B68D40] px-2.5 py-1 text-xs font-semibold text-[#141A17]"
                            >
                              Feature
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateListing(item.id, 'changes_requested', false)}
                              className="rounded-md border border-[#B45309]/40 px-2.5 py-1 text-xs font-semibold text-[#B45309]"
                            >
                              Corrections
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateListing(item.id, 'rejected', false)}
                              className="rounded-md border border-[#B91C1C]/30 px-2.5 py-1 text-xs font-semibold text-[#B91C1C]"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateListing(item.id, 'suspended', false)}
                              className="rounded-md border border-[#991B1B]/40 bg-[#FEF2F2] px-2.5 py-1 text-xs font-semibold text-[#991B1B]"
                            >
                              Suspend
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {inspectingListing && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-[#4F5B54]">
                        {inspectingListing.moderationStatus} · {inspectingListing.categorySlug} · {inspectingListing.propertyType}
                      </p>
                      <h4 className="font-display text-xl font-bold text-[#141A17]">
                        {inspectingListing.title}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectingListing(null)}
                      className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 text-xs font-semibold"
                    >
                      Close
                    </button>
                  </div>

                  <p className="text-sm text-[#4F5B54]">{inspectingListing.description}</p>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs sm:grid-cols-4">
                    <div>
                      <span className="text-[#4F5B54]">Price</span>
                      <p className="mt-0.5 font-mono font-bold text-[#0F3D2E]">
                        {formatMinorUnitsMoney(inspectingListing.priceMinorUnits, inspectingListing.currency, language)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#4F5B54]">Location</span>
                      <p className="mt-0.5 font-semibold text-[#141A17]">
                        {inspectingListing.neighbourhood ? `${inspectingListing.neighbourhood}, ` : ''}{inspectingListing.cityName}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#4F5B54]">Condition</span>
                      <p className="mt-0.5 font-semibold text-[#141A17]">
                        {inspectingListing.propertyCondition || 'good'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#4F5B54]">Advertiser</span>
                      <p className="mt-0.5 font-semibold text-[#141A17]">
                        {inspectingListing.advertiser?.fullName || 'Owner'} ({inspectingListing.advertiserRole || 'owner'})
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#141A17]">
                      Submitted Photos & Videos ({inspectingListing.images.length})
                    </p>
                    {inspectingListing.images.length === 0 ? (
                      <p className="mt-1 text-xs text-[#4F5B54]">No media uploaded with this submission.</p>
                    ) : (
                      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {inspectingListing.images.map((m) => (
                          <div key={m.id} className="overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#141A17]">
                            {m.mediaType === 'video' ? (
                              m.publicUrl ? (
                                <video src={m.publicUrl} controls className="h-32 w-full object-cover" />
                              ) : (
                                <div className="flex h-32 items-center justify-center text-xs text-white">Video</div>
                              )
                            ) : (
                              <img
                                src={m.publicUrl || ''}
                                alt={m.caption || inspectingListing.title}
                                className="h-32 w-full object-cover"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Phase 5 Category Specifications Inspection */}
                  {(inspectingListing.saleDetails || inspectingListing.landSpec || inspectingListing.commercialSpec) && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs space-y-2">
                      <p className="font-semibold text-[#141A17]">Phase 5 Sales / Land / Commercial Specifications</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {inspectingListing.landSpec && (
                          <>
                            <p>Plot Size: <strong>{inspectingListing.landSpec.plotSizeSqm ?? '—'} m²</strong></p>
                            <p>Title Status: <strong>{inspectingListing.landSpec.titleStatus ?? '—'}</strong></p>
                            <p>Zoning: <strong>{inspectingListing.landSpec.zoningClassification ?? '—'}</strong></p>
                            <p>Utilities: <strong>{[inspectingListing.landSpec.roadAccess && 'Road', inspectingListing.landSpec.electricityAvailable && 'ENEO', inspectingListing.landSpec.waterAvailable && 'Water'].filter(Boolean).join(', ') || 'None specified'}</strong></p>
                          </>
                        )}
                        {inspectingListing.commercialSpec && (
                          <>
                            <p>Subtype: <strong>{inspectingListing.commercialSpec.commercialSubtype}</strong></p>
                            <p>Mode: <strong>{inspectingListing.commercialSpec.transactionMode}</strong></p>
                            <p>Floor Area: <strong>{inspectingListing.commercialSpec.floorAreaSqm ?? '—'} m²</strong></p>
                            <p>Parking / Floors: <strong>{inspectingListing.commercialSpec.parkingSpaces} / {inspectingListing.commercialSpec.floorsCount}</strong></p>
                          </>
                        )}
                        {inspectingListing.saleDetails && (
                          <>
                            <p>Ready: <strong>{inspectingListing.saleDetails.readyForOccupation ? 'Yes' : 'No'}</strong></p>
                            <p>Negotiable: <strong>{inspectingListing.saleDetails.isNegotiable ? 'Yes' : 'No'}</strong></p>
                            <p>Year Built: <strong>{inspectingListing.saleDetails.yearBuilt ?? '—'}</strong></p>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Admin-Only Private Supporting Documents */}
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 text-xs space-y-2">
                    <p className="font-semibold text-[#141A17]">
                      Private Supporting Documents ({inspectHistory?.documents.length ?? inspectingListing.documentsCount ?? 0})
                    </p>
                    {!inspectHistory ? (
                      <p className="text-[#4F5B54]">Loading private documents & moderation history...</p>
                    ) : inspectHistory.documents.length === 0 ? (
                      <p className="text-[#4F5B54]">No private supporting documents attached to this listing.</p>
                    ) : (
                      <div className="space-y-2">
                        {inspectHistory.documents.map((doc) => (
                          <div
                            key={doc.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2DFD7] bg-white px-3 py-2"
                          >
                            <div>
                              <p className="font-semibold text-[#141A17]">{doc.title}</p>
                              <p className="text-[11px] text-[#4F5B54]">
                                {doc.documentType} · {doc.mimeType} · {Math.round(doc.fileSizeBytes / 1024)} KB ·{' '}
                                <span className="font-mono">{doc.reviewStatus}</span>
                              </p>
                            </div>
                            {doc.signedUrl && (
                              <a
                                href={doc.signedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md bg-[#0F3D2E] px-3 py-1.5 text-[11px] font-semibold text-white"
                              >
                                Inspect Private Doc (15m Signed URL)
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {inspectHistory && inspectHistory.moderationHistory.length > 0 && (
                      <div className="border-t border-[#E2DFD7] pt-3">
                        <p className="font-semibold text-[#141A17]">Moderation History</p>
                        <ul className="mt-1 space-y-1">
                          {inspectHistory.moderationHistory.map((h) => (
                            <li key={h.id} className="font-mono text-[11px] text-[#4F5B54]">
                              {new Date(h.created_at).toLocaleString()} · {h.action} ({h.from_status || '—'} → {h.to_status})
                              {h.notes ? ` — ${h.notes}` : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeSection === 'settings' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
              <h3 className="font-display text-lg font-semibold text-[#141A17]">
                Platform Localization & Currency Configuration
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
                <div className="border-t border-[#EFECE6] pt-3">
                  <p className="text-xs text-[#4F5B54]">Launch Country</p>
                  <p className="mt-1 font-semibold text-[#141A17]">Cameroon (CM · {CAMEROON_REGIONS.length} regions)</p>
                </div>
                <div className="border-t border-[#EFECE6] pt-3">
                  <p className="text-xs text-[#4F5B54]">Default Currency</p>
                  <p className="mt-1 font-mono font-semibold text-[#141A17]">XAF (FCFA · 0 minor units)</p>
                </div>
                <div className="border-t border-[#EFECE6] pt-3">
                  <p className="text-xs text-[#4F5B54]">Payment Rails Prepared</p>
                  <p className="mt-1 font-semibold text-[#141A17]">
                    {PAYMENT_READINESS_PROVIDERS.map((p) => p.name).join(', ')}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
              <h3 className="font-display text-lg font-semibold text-[#141A17]">
                Expand Cameroon Marketplace Cities
              </h3>
              <p className="mt-1 text-xs text-[#4F5B54]">
                Add new active Cameroon cities via <code className="font-mono">/api/admin/locations/cities</code>.
              </p>
              <form onSubmit={handleCreateCity} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                <select
                  value={newCityRegion}
                  onChange={(e) => setNewCityRegion(e.target.value)}
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                >
                  {CAMEROON_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={newCityNameEn}
                  onChange={(e) => setNewCityNameEn(e.target.value)}
                  placeholder="City name (EN)"
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={newCityNameFr}
                  onChange={(e) => setNewCityNameFr(e.target.value)}
                  placeholder="City name (FR)"
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  required
                  value={newCitySlug}
                  onChange={(e) => setNewCitySlug(e.target.value)}
                  placeholder="slug-kebab-case"
                  className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#195843] sm:col-span-4 sm:w-fit"
                >
                  Add City
                </button>
              </form>
              {cityCreateFeedback && (
                <p className="mt-2 text-xs font-semibold text-[#0F3D2E]">{cityCreateFeedback}</p>
              )}
            </div>

            {isSuperAdmin && (
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  Super Admin Role Assignment
                </h3>
                <p className="mt-1 text-xs text-[#4F5B54]">
                  Trusted server operation via <code className="font-mono">/api/admin/roles/assign</code>. Logged to immutable audit_logs.
                </p>
                <form onSubmit={handleRoleAssign} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    placeholder="Target user UUID"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#141A17]"
                  />
                  <select
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value as AppRole)}
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#141A17]"
                  >
                    <option value="regular_user">regular_user</option>
                    <option value="property_owner">property_owner</option>
                    <option value="independent_agent">independent_agent</option>
                    <option value="real_estate_agency">real_estate_agency</option>
                    <option value="guesthouse_operator">guesthouse_operator</option>
                    <option value="admin">admin</option>
                    <option value="super_admin">super_admin</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={assignReason}
                    onChange={(e) => setAssignReason(e.target.value)}
                    placeholder="Audit reason"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#141A17]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#195843] sm:col-span-3 sm:w-fit"
                  >
                    Assign Role
                  </button>
                </form>
                {assignResult && <p className="mt-3 text-xs font-medium text-[#0F3D2E]">{assignResult}</p>}
              </div>
            )}
          </div>
        )}

        {activeSection === 'guesthouses' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div>
              <h3 className="font-display text-lg font-semibold text-[#141A17]">
                {t.admin.navItems.guesthouses}
              </h3>
              <p className="text-xs text-[#4F5B54]">
                Registered guesthouses and short-stay operations synced from Phase 3–4 listings. Only approved guesthouses are publicly bookable.
              </p>
            </div>

            {adminGuesthouses.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">No guesthouses registered yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Guesthouse</th>
                      <th className="py-2.5 pr-4 font-medium">City</th>
                      <th className="py-2.5 pr-4 font-medium">Room Types</th>
                      <th className="py-2.5 pr-4 font-medium">From Rate</th>
                      <th className="py-2.5 text-right font-medium">Approval</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {adminGuesthouses.map((gh) => (
                      <tr key={gh.id}>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-[#141A17]">{gh.name}</p>
                          <p className="text-xs text-[#4F5B54]">
                            {gh.guesthouseType.replace(/_/g, ' ')} · {gh.advertiser?.fullName || 'Operator'}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-[#4F5B54]">
                          {gh.neighbourhood ? `${gh.neighbourhood}, ` : ''}
                          {gh.cityName}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#141A17]">
                          {gh.roomTypes?.length ?? gh.roomTypesCount ?? 0}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#0F3D2E]">
                          {gh.startingNightlyRateMinorUnits !== null
                            ? formatMinorUnitsMoney(gh.startingNightlyRateMinorUnits, gh.defaultCurrency, language)
                            : '—'}
                        </td>
                        <td className="py-3 text-right font-mono text-xs text-[#141A17]">
                          {gh.moderationStatus || 'pending'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSection === 'reservations' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  {t.admin.navItems.reservations}
                </h3>
                <p className="text-xs text-[#4F5B54]">
                  Live guest stay bookings and request statuses across all Cameroon guesthouses.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'pending', 'accepted', 'confirmed', 'completed', 'cancelled', 'rejected', 'expired'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setResStatusFilter(st)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        resStatusFilter === st
                          ? 'bg-[#0F3D2E] text-white'
                          : 'bg-[#F7F6F2] text-[#4F5B54]'
                      }`}
                    >
                      {st}
                    </button>
                  ),
                )}
              </div>
            </div>

            {adminReservations.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">
                No reservations found for filter "{resStatusFilter}".
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Reference & Guest</th>
                      <th className="py-2.5 pr-4 font-medium">Guesthouse & Room</th>
                      <th className="py-2.5 pr-4 font-medium">Stay Dates</th>
                      <th className="py-2.5 pr-4 font-medium">Total</th>
                      <th className="py-2.5 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {adminReservations.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4">
                          <p className="font-mono text-xs font-semibold text-[#141A17]">
                            {r.bookingReference || r.id.slice(0, 8)}
                          </p>
                          <p className="text-xs text-[#4F5B54]">
                            {r.guestContactName || r.guestContactEmail || 'Guest'}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          <p className="font-semibold text-[#141A17]">{r.guesthouseName}</p>
                          <p className="text-[#4F5B54]">
                            {r.roomTypeName} · {r.roomsRequested} room(s)
                          </p>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#4F5B54]">
                          {r.checkInDate} → {r.checkOutDate} ({r.nightsCount}n)
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs font-bold tabular-nums text-[#0F3D2E]">
                          {formatMinorUnitsMoney(r.totalMinorUnits, r.currency, language)}
                        </td>
                        <td className="py-3 text-right font-mono text-xs font-semibold text-[#141A17]">
                          {r.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSection === 'reports' && (
          <div className="space-y-6">
            <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  Reported Listings Triage Queue
                </h3>
                <p className="text-xs text-[#4F5B54]">
                  Review user-submitted fraud, duplicate listing, or misleading pricing reports. Resolving can suspend or request corrections immediately.
                </p>
              </div>

              {reportFeedback && (
                <p className="rounded-lg bg-[#EEF5F1] p-3 text-xs font-semibold text-[#0F3D2E]">{reportFeedback}</p>
              )}

              {adminReports.length === 0 ? (
                <p className="text-sm text-[#4F5B54]">No property reports filed.</p>
              ) : (
                <div className="space-y-3">
                  {adminReports.map((rep) => (
                    <div key={rep.id} className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-[11px] font-semibold uppercase text-[#B45309]">
                            {rep.status} · Reason: {rep.reason.replace(/_/g, ' ')}
                          </p>
                          <h4 className="font-display text-sm font-bold text-[#141A17]">
                            {rep.propertyTitle} ({rep.propertyCity})
                          </h4>
                          <p className="text-xs text-[#4F5B54]">
                            Reported by {rep.reporterName} · Listing status:{' '}
                            <span className="font-mono">{rep.propertyModerationStatus}</span> ·{' '}
                            {new Date(rep.createdAt).toLocaleString()}
                          </p>
                          {rep.details && <p className="mt-1 text-xs text-[#141A17]">{rep.details}</p>}
                          {rep.resolutionNotes && (
                            <p className="mt-1 text-xs text-[#0F3D2E]">
                              Resolution: {rep.resolutionAction} — {rep.resolutionNotes}
                            </p>
                          )}
                        </div>
                      </div>

                      {(rep.status === 'open' || rep.status === 'reviewing') && (
                        <div className="space-y-2 border-t border-[#E2DFD7] pt-2.5">
                          <input
                            type="text"
                            value={reportResolutionNotes[rep.id] ?? ''}
                            onChange={(e) =>
                              setReportResolutionNotes((prev) => ({ ...prev, [rep.id]: e.target.value }))
                            }
                            placeholder="Resolution notes (min 5 chars)..."
                            className="w-full rounded-md border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleResolveReport(rep.id, 'resolved', 'listing_suspended')}
                              className="rounded-md bg-[#991B1B] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Suspend Listing
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveReport(rep.id, 'resolved', 'corrections_requested')}
                              className="rounded-md border border-[#B45309]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#B45309]"
                            >
                              Request Corrections
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveReport(rep.id, 'resolved', 'marked_duplicate')}
                              className="rounded-md border border-[#141A17]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#141A17]"
                            >
                              Mark Duplicate & Suspend
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveReport(rep.id, 'dismissed', 'dismissed')}
                              className="rounded-md border border-[#E2DFD7] bg-white px-3 py-1.5 text-xs font-semibold text-[#4F5B54]"
                            >
                              Dismiss Report
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  Suspected Duplicate Listing Clusters
                </h3>
                <p className="text-xs text-[#4F5B54]">
                  Automatically flagged listings sharing city, property type, ±10% asking price, and overlapping titles.
                </p>
              </div>

              {duplicateClusters.length === 0 ? (
                <p className="text-sm text-[#4F5B54]">No suspected duplicate clusters detected.</p>
              ) : (
                <div className="space-y-3">
                  {duplicateClusters.map((cluster) => (
                    <div key={cluster.clusterKey} className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4 space-y-2">
                      <p className="font-mono text-xs font-semibold text-[#0F3D2E]">
                        {cluster.citySlug} · {cluster.propertyType} · {cluster.listings.length} matching listings
                      </p>
                      <div className="divide-y divide-[#E2DFD7] rounded-lg border border-[#E2DFD7] bg-white">
                        {cluster.listings.map((item) => (
                          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div>
                              <p className="font-semibold text-[#141A17]">{item.title}</p>
                              <p className="text-[#4F5B54]">
                                {item.ownerName} · <span className="font-mono">{item.moderationStatus}</span>
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-[#0F3D2E]">
                                {formatMinorUnitsMoney(item.priceMinorUnits, 'XAF', language)}
                              </span>
                              {item.moderationStatus !== 'suspended' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleModerateListing(
                                      item.id,
                                      'suspended',
                                      false,
                                      'Suspended as suspected duplicate listing.',
                                    )
                                  }
                                  className="rounded border border-[#B91C1C]/30 px-2 py-1 text-[11px] font-semibold text-[#B91C1C]"
                                >
                                  Suspend
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeSection === 'locationsAudit' && (
          <div className="space-y-6">
            {/* Audit Summary Counters */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#4F5B54]">Total Audited</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#141A17]">
                  {locAuditSummary?.total ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#0F3D2E]">Verified Pins</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#0F3D2E]">
                  {locAuditSummary?.verified ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#4F5B54]">Unverified</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#141A17]">
                  {locAuditSummary?.unverified ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#B45309]">Missing Coords</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#B45309]">
                  {locAuditSummary?.missing ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#B91C1C]">Invalid / Flagged</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#B91C1C]">
                  {(locAuditSummary?.invalid ?? 0) + (locAuditSummary?.flagged ?? 0)}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2DFD7] bg-white p-4">
                <p className="text-[11px] font-medium text-[#991B1B]">City / Bounds Mismatch</p>
                <p className="mt-1 font-mono text-2xl font-bold text-[#991B1B]">
                  {locAuditSummary?.mismatch ?? 0}
                </p>
              </div>
            </div>

            {locSaveFeedback && (
              <div className="rounded-xl border border-[#0F3D2E]/25 bg-[#EEF5F1] px-4 py-3 text-xs font-semibold text-[#0F3D2E]">
                {locSaveFeedback}
              </div>
            )}

            {/* Interactive Coordinate Correction Drawer/Card */}
            {editingLocListing && (
              <form
                onSubmit={handleSaveLocationCorrection}
                className="space-y-4 rounded-xl border-2 border-[#0F3D2E] bg-white p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] font-semibold uppercase text-[#0F3D2E]">
                      Admin Coordinate Inspector & Pin Correction
                    </p>
                    <h4 className="font-display text-lg font-bold text-[#141A17]">
                      {editingLocListing.title}
                    </h4>
                    <p className="text-xs text-[#4F5B54]">
                      {editingLocListing.cityName} ({editingLocListing.regionCode}) · Current status:{' '}
                      <span className="font-mono font-semibold">
                        {editingLocListing.coordinateStatus ?? 'unverified'}
                      </span>
                      {editingLocListing.auditFinding && (
                        <span className="ml-2 text-[#B91C1C]">
                          — {editingLocListing.auditFinding.message}
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingLocListing(null)}
                    className="rounded-lg border border-[#E2DFD7] px-3 py-1.5 text-xs font-semibold text-[#4F5B54]"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-7">
                    <PropertyMapCanvas
                      language={language}
                      heightClass="h-[320px]"
                      center={
                        editLat && editLng && isValidCoordinatePair(Number(editLat), Number(editLng))
                          ? { lat: Number(editLat), lng: Number(editLng) }
                          : CAMEROON_CITY_CENTROIDS[editingLocListing.citySlug] ?? CAMEROON_DEFAULT_CENTER
                      }
                      zoom={editLat && editLng ? 14 : 12}
                      pickerMode
                      pickerCoords={
                        editLat && editLng && isValidCoordinatePair(Number(editLat), Number(editLng))
                          ? { lat: Number(editLat), lng: Number(editLng) }
                          : null
                      }
                      onPickCoordinates={(lat, lng) => {
                        setEditLat(lat.toFixed(6));
                        setEditLng(lng.toFixed(6));
                      }}
                      ariaLabel="Admin coordinate picker map"
                    />
                    <p className="mt-1.5 text-[11px] text-[#4F5B54]">
                      Click anywhere on the map or drag the marker to place the exact verified coordinate (stored internally; public approximate listings remain obfuscated).
                    </p>
                  </div>

                  <div className="space-y-3 lg:col-span-5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Latitude
                        <input
                          type="number"
                          step="0.000001"
                          value={editLat}
                          onChange={(e) => setEditLat(e.target.value)}
                          placeholder="e.g. 3.893800"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#141A17]"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Longitude
                        <input
                          type="number"
                          step="0.000001"
                          value={editLng}
                          onChange={(e) => setEditLng(e.target.value)}
                          placeholder="e.g. 11.514300"
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs text-[#141A17]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {CAMEROON_CITY_CENTROIDS[editingLocListing.citySlug] && (
                        <button
                          type="button"
                          onClick={() => {
                            const c = CAMEROON_CITY_CENTROIDS[editingLocListing.citySlug];
                            setEditLat(c.lat.toFixed(6));
                            setEditLng(c.lng.toFixed(6));
                          }}
                          className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-[11px] font-semibold text-[#141A17]"
                        >
                          Snap to {editingLocListing.cityName} Center
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditLat('');
                          setEditLng('');
                          setEditCoordStatus('missing');
                        }}
                        className="rounded-md border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-1 text-[11px] font-semibold text-[#4F5B54]"
                      >
                        Clear Pin (List Only)
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Coordinate Status
                        <select
                          value={editCoordStatus}
                          onChange={(e) => setEditCoordStatus(e.target.value as CoordinateStatus)}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 text-xs text-[#141A17]"
                        >
                          <option value="verified">verified</option>
                          <option value="unverified">unverified</option>
                          <option value="flagged">flagged</option>
                          <option value="invalid">invalid</option>
                          <option value="missing">missing</option>
                        </select>
                      </label>
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Public Location Visibility
                        <select
                          value={editVisibility}
                          onChange={(e) => setEditVisibility(e.target.value as LocationVisibility)}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-2.5 py-2 text-xs text-[#141A17]"
                        >
                          <option value="approximate">approximate (Privacy Shield)</option>
                          <option value="exact">exact (Public Pin)</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Neighbourhood
                        <input
                          type="text"
                          value={editNeighbourhood}
                          onChange={(e) => setEditNeighbourhood(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#141A17]"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#4F5B54]">
                        Street / Landmark
                        <input
                          type="text"
                          value={editStreetLandmark}
                          onChange={(e) => setEditStreetLandmark(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#141A17]"
                        />
                      </label>
                    </div>

                    <label className="block text-xs font-medium text-[#4F5B54]">
                      Audit Note (Required, min 4 chars)
                      <input
                        type="text"
                        required
                        value={editLocNotes}
                        onChange={(e) => setEditLocNotes(e.target.value)}
                        placeholder="e.g. Verified Bastos pin against site boundary"
                        className="mt-1 w-full rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs text-[#141A17]"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={locSaving}
                      className="w-full rounded-lg bg-[#0F3D2E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#195843] disabled:opacity-60"
                    >
                      {locSaving ? 'Saving Verification...' : 'Save Coordinate Verification'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Audited Property Coordinates Table */}
            <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#141A17]">
                    Property Coordinate Quality & Privacy Audit
                  </h3>
                  <p className="text-xs text-[#4F5B54]">
                    Detect missing coordinates, Null Island (0, 0), out-of-country pins, and &gt;65 km city mismatches. Every correction is written to{' '}
                    <code className="font-mono">location_audit_events</code>.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'issues', label: 'Issues Only' },
                      { id: 'missing', label: 'Missing' },
                      { id: 'invalid_mismatch', label: 'Invalid / Mismatch' },
                      { id: 'verified', label: 'Verified' },
                      { id: 'all', label: 'All' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setLocAuditFilter(f.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        locAuditFilter === f.id
                          ? 'bg-[#0F3D2E] text-white'
                          : 'bg-[#F7F6F2] text-[#4F5B54]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const filteredLocListings = locAuditListings.filter((item) => {
                  if (locAuditFilter === 'all') return true;
                  if (locAuditFilter === 'verified') return item.coordinateStatus === 'verified' && !item.auditFinding;
                  if (locAuditFilter === 'missing') return item.coordinateStatus === 'missing' || item.latitude === null;
                  if (locAuditFilter === 'invalid_mismatch') {
                    return (
                      item.coordinateStatus === 'invalid' ||
                      item.coordinateStatus === 'flagged' ||
                      item.auditFinding?.issueCode === 'invalid_coordinates' ||
                      item.auditFinding?.issueCode === 'outside_country_bounds' ||
                      item.auditFinding?.issueCode === 'city_mismatch'
                    );
                  }
                  return Boolean(item.auditFinding) || item.coordinateStatus !== 'verified';
                });

                if (filteredLocListings.length === 0) {
                  return (
                    <p className="text-sm text-[#4F5B54]">
                      No property listings match the "{locAuditFilter}" coordinate audit filter.
                    </p>
                  );
                }

                return (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                          <th className="py-2.5 pr-4 font-medium">Listing & City</th>
                          <th className="py-2.5 pr-4 font-medium">Coordinates</th>
                          <th className="py-2.5 pr-4 font-medium">Visibility / Precision</th>
                          <th className="py-2.5 pr-4 font-medium">Audit Finding</th>
                          <th className="py-2.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE6]">
                        {filteredLocListings.slice(0, 50).map((item) => (
                          <tr key={item.id}>
                            <td className="py-3 pr-4">
                              <p className="font-semibold text-[#141A17]">{item.title}</p>
                              <p className="text-xs text-[#4F5B54]">
                                {item.neighbourhood ? `${item.neighbourhood}, ` : ''}
                                {item.cityName} ({item.regionCode}) · {item.categorySlug}
                              </p>
                            </td>
                            <td className="py-3 pr-4 font-mono text-xs text-[#141A17]">
                              {item.latitude !== null && item.longitude !== null
                                ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`
                                : '— missing —'}
                            </td>
                            <td className="py-3 pr-4 font-mono text-xs text-[#4F5B54]">
                              {item.locationVisibility ?? 'approximate'} · {item.coordinateStatus ?? 'unverified'}
                            </td>
                            <td className="py-3 pr-4 text-xs">
                              {item.auditFinding ? (
                                <span
                                  className={`font-medium ${
                                    item.auditFinding.severity === 'critical'
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {item.auditFinding.message}
                                </span>
                              ) : (
                                <span className="font-medium text-[#0F3D2E]">Healthy coordinates</span>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openLocationEditor(item)}
                                className="rounded-md bg-[#0F3D2E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#195843]"
                              >
                                Inspect / Fix Pin
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Geography Expansion: Countries, Regions, Cities */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <div className="flex items-center gap-2">
                  <Globe2 className="h-4 w-4 text-[#0F3D2E]" />
                  <h3 className="font-display text-base font-semibold text-[#141A17]">
                    Expand Active Countries (Africa / International)
                  </h3>
                </div>
                <p className="text-xs text-[#4F5B54]">
                  Active countries: {managedCountries.length} · Cameroon (CM) remains default launch market.
                </p>
                <form onSubmit={handleCreateCountry} className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={newCountryIso}
                    onChange={(e) => setNewCountryIso(e.target.value)}
                    placeholder="ISO (e.g. CI, SN)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs uppercase"
                  />
                  <input
                    type="text"
                    required
                    value={newCountryNameEn}
                    onChange={(e) => setNewCountryNameEn(e.target.value)}
                    placeholder="Country Name (EN)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={newCountryNameFr}
                    onChange={(e) => setNewCountryNameFr(e.target.value)}
                    placeholder="Country Name (FR)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={newCountryCurrency}
                    onChange={(e) => setNewCountryCurrency(e.target.value)}
                    placeholder="Currency (e.g. XOF)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs uppercase"
                  />
                  <input
                    type="text"
                    value={newCountryDial}
                    onChange={(e) => setNewCountryDial(e.target.value)}
                    placeholder="Dial Code (e.g. +225)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#195843]"
                  >
                    Add Country
                  </button>
                </form>
                {countryCreateFeedback && (
                  <p className="text-xs font-semibold text-[#0F3D2E]">{countryCreateFeedback}</p>
                )}
              </div>

              <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h3 className="font-display text-base font-semibold text-[#141A17]">
                  Add Regions & Cities ({managedRegions.length} regions · {managedCities.length} cities)
                </h3>
                <form onSubmit={handleCreateRegion} className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    value={newRegionCountry}
                    onChange={(e) => setNewRegionCountry(e.target.value)}
                    placeholder="Country ISO (CM)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs uppercase"
                  />
                  <input
                    type="text"
                    required
                    value={newRegionCode}
                    onChange={(e) => setNewRegionCode(e.target.value)}
                    placeholder="Code (e.g. ABJ)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs uppercase"
                  />
                  <input
                    type="text"
                    required
                    value={newRegionNameEn}
                    onChange={(e) => setNewRegionNameEn(e.target.value)}
                    placeholder="Region EN"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0F3D2E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#195843]"
                  >
                    Add Region
                  </button>
                </form>
                {regionCreateFeedback && (
                  <p className="text-xs font-semibold text-[#0F3D2E]">{regionCreateFeedback}</p>
                )}

                <form onSubmit={handleCreateCity} className="grid grid-cols-1 gap-2.5 border-t border-[#EFECE6] pt-3 sm:grid-cols-4">
                  <select
                    value={newCityRegion}
                    onChange={(e) => setNewCityRegion(e.target.value)}
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  >
                    {CAMEROON_REGIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.nameEn}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={newCityNameEn}
                    onChange={(e) => setNewCityNameEn(e.target.value)}
                    placeholder="City name (EN)"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={newCitySlug}
                    onChange={(e) => setNewCitySlug(e.target.value)}
                    placeholder="city-slug"
                    className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-[#0F3D2E] px-3 py-2 text-xs font-semibold text-[#0F3D2E] hover:bg-[#EEF5F1]"
                  >
                    Add City
                  </button>
                </form>
                {cityCreateFeedback && (
                  <p className="text-xs font-semibold text-[#0F3D2E]">{cityCreateFeedback}</p>
                )}
              </div>
            </div>

            {/* Location Reports & Audit Events */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h3 className="font-display text-base font-semibold text-[#141A17]">
                  Wrong Location / Coordinate Reports ({locAuditReports.length})
                </h3>
                {locAuditReports.length === 0 ? (
                  <p className="text-xs text-[#4F5B54]">
                    No location-specific property reports submitted yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {locAuditReports.map((rep) => (
                      <div key={rep.id} className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3 text-xs">
                        <p className="font-mono font-semibold text-[#B45309]">
                          {rep.reason.replace(/_/g, ' ')} · {rep.status}
                        </p>
                        <p className="mt-0.5 text-[#4F5B54]">
                          Listing ID: <span className="font-mono">{rep.property_id}</span>
                        </p>
                        {rep.details && <p className="mt-1 text-[#141A17]">{rep.details}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h3 className="font-display text-base font-semibold text-[#141A17]">
                  Recent Location Audit Trail ({locAuditEvents.length})
                </h3>
                {locAuditEvents.length === 0 ? (
                  <p className="text-xs text-[#4F5B54]">No coordinate audit events recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {locAuditEvents.slice(0, 10).map((ev) => (
                      <div key={ev.id} className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3 text-xs">
                        <p className="font-mono font-semibold text-[#0F3D2E]">
                          {ev.action} ({ev.previous_status ?? '—'} → {ev.new_status})
                        </p>
                        <p className="mt-0.5 text-[#4F5B54]">
                          {ev.notes || 'No notes'} · {new Date(ev.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeSection === 'analytics' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#0F3D2E]" />
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  Platform Analytics & Operational Throughput
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#4F5B54]">
                Real-time marketplace metrics aggregated across profiles, listings, hospitality, and Trust & Safety queues.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Published Listings</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F3D2E]">
                    {analytics?.publishedListings ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Pending Review Queue</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#B45309]">
                    {analytics?.pendingListings ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Viewing Requests</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                    {adminViewings.length}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Purchase Offers</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                    {adminOffers.length}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-[#E2DFD7] p-4">
                  <p className="text-xs font-semibold text-[#141A17]">Verified Map Pins</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F3D2E]">
                    {locAuditSummary?.verified ?? 0} / {locAuditSummary?.total ?? 0}
                  </p>
                  <p className="mt-1 text-[11px] text-[#4F5B54]">
                    {locAuditSummary?.mismatch ?? 0} city mismatches flagged
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] p-4">
                  <p className="text-xs font-semibold text-[#141A17]">Messaging Volume</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                    {messagesOversight?.stats.totalConversations ?? 0} threads
                  </p>
                  <p className="mt-1 text-[11px] text-[#4F5B54]">
                    {messagesOversight?.stats.totalMessages ?? 0} total messages stored
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] p-4">
                  <p className="text-xs font-semibold text-[#141A17]">Hospitality & Stays</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#141A17]">
                    {analytics?.guesthouses ?? 0} guesthouses
                  </p>
                  <p className="mt-1 text-[11px] text-[#4F5B54]">
                    {analytics?.reservations ?? 0} reservations tracked
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'viewings' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-[#141A17]">
                  <Calendar className="h-5 w-5 text-[#0F3D2E]" />
                  <span>Viewing Appointments Oversight ({adminViewings.length})</span>
                </h3>
                <p className="text-xs text-[#4F5B54]">
                  Scheduled property viewings across buyers, tenants, owners, and agencies in Africa/Douala time.
                </p>
              </div>
            </div>

            {adminViewings.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">No viewing appointments recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Property</th>
                      <th className="py-2.5 pr-4 font-medium">Buyer / Tenant</th>
                      <th className="py-2.5 pr-4 font-medium">Seller / Agency</th>
                      <th className="py-2.5 pr-4 font-medium">Requested Slot</th>
                      <th className="py-2.5 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {adminViewings.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-[#141A17]">{v.propertyTitle}</p>
                          <p className="text-xs text-[#4F5B54]">{v.propertyCity}</p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-[#141A17]">{v.buyerName}</td>
                        <td className="py-3 pr-4 text-xs text-[#4F5B54]">{v.sellerName}</td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#4F5B54]">
                          {v.preferredDate} · {v.preferredTime}
                        </td>
                        <td className="py-3 text-right font-mono text-xs font-semibold text-[#0F3D2E]">
                          {v.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSection === 'offers' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div>
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-[#141A17]">
                <Gavel className="h-5 w-5 text-[#0F3D2E]" />
                <span>Purchase Offers Oversight ({adminOffers.length})</span>
              </h3>
              <p className="text-xs text-[#4F5B54]">
                Audit-logged purchase offers, counter-offers, and acceptances for houses, apartments, land, and commercial sales.
              </p>
            </div>

            {adminOffers.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">No purchase offers submitted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] text-xs text-[#4F5B54]">
                      <th className="py-2.5 pr-4 font-medium">Property</th>
                      <th className="py-2.5 pr-4 font-medium">Buyer → Seller</th>
                      <th className="py-2.5 pr-4 font-medium">Offer Amount</th>
                      <th className="py-2.5 pr-4 font-medium">Asking</th>
                      <th className="py-2.5 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE6]">
                    {adminOffers.map((o) => (
                      <tr key={o.id}>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-[#141A17]">{o.propertyTitle}</p>
                          <p className="text-xs text-[#4F5B54]">{o.propertyCity}</p>
                        </td>
                        <td className="py-3 pr-4 text-xs text-[#4F5B54]">
                          {o.buyerName} → {o.sellerName}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs font-bold tabular-nums text-[#0F3D2E]">
                          {formatMinorUnitsMoney(o.offerAmountMinorUnits, o.currency, language)}
                          {o.counterAmountMinorUnits !== null && (
                            <span className="block text-[11px] font-medium text-[#B45309]">
                              Counter: {formatMinorUnitsMoney(o.counterAmountMinorUnits, o.currency, language)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#4F5B54]">
                          {formatMinorUnitsMoney(o.propertyAskingPriceMinorUnits, o.currency, language)}
                        </td>
                        <td className="py-3 text-right font-mono text-xs font-semibold text-[#141A17]">
                          {o.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSection === 'moderationHistory' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div>
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-[#141A17]">
                <History className="h-5 w-5 text-[#0F3D2E]" />
                <span>Listing Moderation History ({moderationHistory.length})</span>
              </h3>
              <p className="text-xs text-[#4F5B54]">
                Immutable decision log across property approvals, correction requests, rejections, and suspensions.
              </p>
            </div>

            {moderationHistory.length === 0 ? (
              <p className="text-sm text-[#4F5B54]">No moderation actions recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {moderationHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#141A17]">
                        {item.propertyTitle} ({item.propertyCity})
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#0F3D2E]">
                        {item.action} · {item.fromStatus ?? '—'} → {item.toStatus} · by {item.actorName}
                      </p>
                      {item.notes && <p className="mt-1 text-[#4F5B54]">{item.notes}</p>}
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#78837C]">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeSection === 'messagesOversight' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-[#141A17]">
                <MessageSquare className="h-5 w-5 text-[#0F3D2E]" />
                <span>Messaging Oversight & Reported Content</span>
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Active Conversations</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#141A17]">
                    {messagesOversight?.stats.totalConversations ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Messages Exchanged</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F3D2E]">
                    {messagesOversight?.stats.totalMessages ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="text-xs text-[#4F5B54]">Reported Messages</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#B91C1C]">
                    {messagesOversight?.stats.reportedMessagesCount ?? 0}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h4 className="font-display text-base font-semibold text-[#141A17]">
                  Reported Messages ({messagesOversight?.reportedMessages.length ?? 0})
                </h4>
                {!messagesOversight || messagesOversight.reportedMessages.length === 0 ? (
                  <p className="text-xs text-[#4F5B54]">No message abuse reports filed.</p>
                ) : (
                  <div className="space-y-2.5">
                    {messagesOversight.reportedMessages.map((rep) => (
                      <div key={rep.id} className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3 text-xs">
                        <p className="font-mono font-semibold text-[#B91C1C]">
                          {rep.reason} · {rep.status} · Reported by {rep.reporterName}
                        </p>
                        <p className="mt-1 text-[#141A17]">{rep.messagePreview}</p>
                        {rep.details && <p className="mt-1 text-[#4F5B54]">Notes: {rep.details}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-6">
                <h4 className="font-display text-base font-semibold text-[#141A17]">
                  Recent Conversation Threads ({messagesOversight?.recentConversations.length ?? 0})
                </h4>
                {!messagesOversight || messagesOversight.recentConversations.length === 0 ? (
                  <p className="text-xs text-[#4F5B54]">No conversations recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {messagesOversight.recentConversations.map((conv) => (
                      <div key={conv.id} className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3 text-xs">
                        <p className="font-semibold text-[#141A17]">{conv.subject}</p>
                        <p className="mt-0.5 text-[#4F5B54]">
                          {conv.buyerName} ↔ {conv.sellerName} ·{' '}
                          <span className="font-mono">{conv.conversationType}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeSection === 'trustSafety' && (
          <AdminTrustSafetyPanel
            language={language}
            session={session}
            initialSubTab={trustSubTab}
            navigationNonce={subNavNonce}
          />
        )}

        {activeSection === 'communications' && (
          <AdminCommunicationPanel
            language={language}
            session={session}
            initialSubTab={commSubTab}
            navigationNonce={subNavNonce}
          />
        )}

        {activeSection === 'rlsGovernance' && isSuperAdmin && (
          <div className="space-y-6">
            <SecuritySchemaView language={language} />
          </div>
        )}

        {activeSection === 'adminProfile' && (
          <div className="space-y-4 rounded-xl border border-[#E2DFD7] bg-white p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F3D2E] text-white">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  {t.admin.sidebarItems.adminProfile}
                </h3>
                <p className="font-mono text-xs text-[#4F5B54]">{session.user.email}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 border-t border-[#EFECE6] pt-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[#4F5B54]">Administrator ID</p>
                <p className="mt-1 font-mono font-semibold text-[#141A17]">{session.user.id}</p>
              </div>
              <div>
                <p className="text-[#4F5B54]">Verified Roles</p>
                <p className="mt-1 font-mono font-semibold text-[#0F3D2E]">{roles.join(', ')}</p>
              </div>
              <div>
                <p className="text-[#4F5B54]">Interface Language</p>
                <p className="mt-1 font-semibold text-[#141A17]">
                  {language === 'fr' ? 'Francais' : 'English'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'securitySettings' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-[#0F3D2E]" />
                <h3 className="font-display text-lg font-semibold text-[#141A17]">
                  {t.admin.sidebarItems.securitySettings}
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="font-semibold text-[#141A17]">Portal Separation & CORS Policy</p>
                  <p className="mt-1 leading-relaxed text-[#4F5B54]">
                    Admin endpoints enforce <code className="font-mono">requireAdmin</code> on every API route with <code className="font-mono">Cache-Control: no-store</code> and isolated origin checks.
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-4">
                  <p className="font-semibold text-[#141A17]">Recent Security Audit Events</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F3D2E]">
                    {counts?.auditLogs ?? auditLogs.length}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      navigateToAdminItem({
                        id: 'overview',
                        group: 'administration',
                        section: 'overview',
                        slug: '/admin/overview',
                      })
                    }
                    className="mt-2 font-semibold text-[#0F3D2E] hover:underline"
                  >
                    Inspect Audit Logs →
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeSection === 'payments' && (
          <div className="rounded-xl border border-[#E2DFD7] bg-white p-8">
            <p className="font-mono text-xs text-[#B45309]">Future Payments Phase</p>
            <h3 className="mt-2 font-display text-xl font-semibold text-[#141A17]">
              {t.admin.navItems.payments}
            </h3>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#4F5B54]">
              MTN Mobile Money and Orange Money adapters remain staged behind schema anchors (<code className="font-mono text-xs">0004</code>–<code className="font-mono text-xs">0014</code>). Phase 5 facilitates property offers, viewing appointments, and buyer-seller negotiations without processing online payments.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
