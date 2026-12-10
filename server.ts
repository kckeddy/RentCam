import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  CAMEROON_CITIES,
  CAMEROON_REGIONS,
  CURRENCY_METADATA,
  PAYMENT_READINESS_PROVIDERS,
  SUPPORTED_COUNTRIES,
} from './shared/constants/cameroon';
import {
  isAllowedCorsOrigin,
  parseCsvList,
  resolvePortalTargetFromEnv,
  resolveServeSurface,
} from './shared/security/portalConfig';
import { hasAdminAccess, hasSuperAdminAccess } from './shared/security/rbac';
import type { AppRole } from './shared/types/domain';
import { createMarketplaceRouter } from './server/marketplaceRoutes';
import { createPhase3OwnerRouter } from './server/phase3OwnerRoutes';
import { createPhase4GuesthouseRouter } from './server/phase4GuesthouseRoutes';
import { createPhase5TransactionsRouter } from './server/phase5SalesAndTransactionsRoutes';
import { createPhase6GeoRouter } from './server/phase6GeoRoutes';
import { createPhase7TrustRouter } from './server/phase7TrustRoutes';
import { createPhase8CommunicationRouter } from './server/phase8CommunicationRoutes';
import { runScheduledCommunicationTasks } from './server/reminderScheduler';
import {
  ensureUserProfileExists,
  FRIENDLY_SCHEMA_PENDING_MESSAGE,
  isMissingSchemaTableError,
  readCompleteSchemaSql,
} from './server/schemaUtils';
import {
  getMarketplaceVisualAssets,
  syncGeneratedVisualAssetsToSupabase,
} from './server/visualAssetsSync';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthenticatedRequest extends Request {
  authUserId?: string;
  authUserEmail?: string;
  authUserMeta?: Record<string, unknown>;
  authRoles?: AppRole[];
  schemaPending?: boolean;
}

function getServerSupabaseConfig() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  return { supabaseUrl, serviceRoleKey, anonKey };
}

function createServiceClient(): SupabaseClient | null {
  const { supabaseUrl, serviceRoleKey } = getServerSupabaseConfig();
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function requireAuthenticatedUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.authUserId && req.authRoles) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required: missing Bearer token.' });
    return;
  }

  const serviceClient = createServiceClient();
  if (!serviceClient) {
    res.status(503).json({
      error: 'Supabase server credentials (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) are not configured.',
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  const { data: userData, error } = await serviceClient.auth.getUser(token);
  if (error || !userData.user) {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
    return;
  }

  const [{ data: roleRows, error: roleError }, { data: profileStatus, error: profileStatusErr }] =
    await Promise.all([
      serviceClient
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .eq('is_active', true),
      serviceClient
        .from('profiles')
        .select('is_suspended, deleted_at')
        .eq('id', userData.user.id)
        .maybeSingle(),
    ]);

  if (profileStatusErr) {
    if (!isMissingSchemaTableError(profileStatusErr)) {
      res.status(503).json({ error: 'Unable to verify account status.' });
      return;
    }
  } else if (profileStatus) {
    const statusRow = profileStatus as { is_suspended?: boolean; deleted_at?: string | null };
    if (statusRow.deleted_at || statusRow.is_suspended) {
      res.status(403).json({ error: 'Account is suspended or deactivated.' });
      return;
    }
  }

  req.authUserId = userData.user.id;
  req.authUserEmail = userData.user.email ?? '';
  req.authUserMeta = (userData.user.user_metadata ?? {}) as Record<string, unknown>;

  if (roleError) {
    if (isMissingSchemaTableError(roleError)) {
      req.authRoles = ['regular_user'];
      req.schemaPending = true;
      next();
      return;
    }
    res.status(500).json({ error: 'Unable to verify user authorization roles.' });
    return;
  }

  let resolvedRoles = (roleRows ?? []).map((r) => r.role as AppRole);
  if (resolvedRoles.length === 0) {
    const boot = await ensureUserProfileExists(serviceClient, {
      id: userData.user.id,
      email: userData.user.email,
      user_metadata: req.authUserMeta,
    });
    if (boot.schemaPending) {
      req.schemaPending = true;
    } else if (boot.ok) {
      const { data: refreshedRoles } = await serviceClient
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .eq('is_active', true);
      resolvedRoles = (refreshedRoles ?? []).map((r) => r.role as AppRole);
    }
    if (resolvedRoles.length === 0) {
      resolvedRoles = ['regular_user'];
    }
  }

  req.authRoles = resolvedRoles;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authRoles || !hasAdminAccess(req.authRoles)) {
    res.status(403).json({ error: 'Forbidden: verified admin or super_admin role required.' });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authRoles || !hasSuperAdminAccess(req.authRoles)) {
    res.status(403).json({ error: 'Forbidden: verified super_admin role required.' });
    return;
  }
  next();
}

const assignRoleSchema = z.object({
  targetUserId: z.string().uuid(),
  role: z.enum([
    'regular_user',
    'property_owner',
    'independent_agent',
    'real_estate_agency',
    'guesthouse_operator',
    'admin',
    'super_admin',
  ]),
  reason: z.string().trim().min(3).max(240),
});

export interface ApiAppOptions {
  serviceClientFactory?: () => SupabaseClient | null;
}

function createAuthMiddlewareSet(getServiceClient: () => SupabaseClient | null) {
  async function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    if (req.authUserId && req.authRoles) {
      next();
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required: missing Bearer token.' });
      return;
    }

    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({
        error: 'Supabase server credentials (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) are not configured.',
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Authentication required: empty Bearer token.' });
      return;
    }

    const { data: userData, error } = await serviceClient.auth.getUser(token);
    if (error || !userData.user) {
      res.status(401).json({ error: 'Invalid or expired authentication session.' });
      return;
    }

    const [{ data: roleRows, error: roleError }, { data: profileStatus, error: profileStatusErr }] =
      await Promise.all([
        serviceClient
          .from('user_roles')
          .select('role')
          .eq('user_id', userData.user.id)
          .eq('is_active', true),
        serviceClient
          .from('profiles')
          .select('is_suspended, deleted_at')
          .eq('id', userData.user.id)
          .maybeSingle(),
      ]);

    if (profileStatusErr) {
      if (!isMissingSchemaTableError(profileStatusErr)) {
        res.status(503).json({ error: 'Unable to verify account status.' });
        return;
      }
    } else if (profileStatus) {
      const statusRow = profileStatus as { is_suspended?: boolean; deleted_at?: string | null };
      if (statusRow.deleted_at || statusRow.is_suspended) {
        res.status(403).json({ error: 'Account is suspended or deactivated.' });
        return;
      }
    }

    req.authUserId = userData.user.id;
    req.authUserEmail = userData.user.email ?? '';
    req.authUserMeta = (userData.user.user_metadata ?? {}) as Record<string, unknown>;

    if (roleError) {
      if (isMissingSchemaTableError(roleError)) {
        req.authRoles = ['regular_user'];
        req.schemaPending = true;
        next();
        return;
      }
      res.status(500).json({ error: 'Unable to verify user authorization roles.' });
      return;
    }

    let resolvedRoles = (roleRows ?? []).map((r) => r.role as AppRole);
    if (resolvedRoles.length === 0) {
      const boot = await ensureUserProfileExists(serviceClient, {
        id: userData.user.id,
        email: userData.user.email,
        user_metadata: req.authUserMeta,
      });
      if (boot.schemaPending) {
        req.schemaPending = true;
      } else if (boot.ok) {
        const { data: refreshedRoles } = await serviceClient
          .from('user_roles')
          .select('role')
          .eq('user_id', userData.user.id)
          .eq('is_active', true);
        resolvedRoles = (refreshedRoles ?? []).map((r) => r.role as AppRole);
      }
      if (resolvedRoles.length === 0) {
        resolvedRoles = ['regular_user'];
      }
    }

    req.authRoles = resolvedRoles;
    next();
  }

  return authMiddleware;
}

export function createApiApp(options: ApiAppOptions = {}) {
  const getServiceClient = options.serviceClientFactory ?? createServiceClient;
  const authGuard = options.serviceClientFactory
    ? createAuthMiddlewareSet(getServiceClient)
    : requireAuthenticatedUser;

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const configuredCorsOrigins = [
    process.env.PUBLIC_APP_URL ?? '',
    process.env.ADMIN_APP_URL ?? '',
    process.env.APP_URL ?? '',
    ...parseCsvList(process.env.ALLOWED_ORIGINS),
  ].filter(Boolean);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const reqHost = req.get('x-forwarded-host') || req.get('host');
    if (origin) {
      if (!isAllowedCorsOrigin(origin, configuredCorsOrigins, reqHost)) {
        res.status(403).json({ error: 'Origin not allowed by RENTCAM CORS policy.' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(['/api/admin', '/api/auth'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use('/api/trust/documents/upload', express.json({ limit: '15mb' }));
  app.use(/^\/api\/messages\/conversations\/[^/]+\/attachments$/, express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Defense-in-depth guard: every /api/admin/* endpoint enforces server-side JWT + admin role check
  app.use('/api/admin', authGuard, requireAdmin);

  app.get('/api/health', async (_req, res) => {
    const { supabaseUrl, serviceRoleKey, anonKey } = getServerSupabaseConfig();
    const supabaseClientConfigured = Boolean(supabaseUrl && anonKey);
    const supabaseAdminConfigured = Boolean(supabaseUrl && serviceRoleKey);

    let schemaReady: boolean | null = null;
    let schemaMessage: string | undefined;

    if (supabaseAdminConfigured) {
      const serviceClient = getServiceClient();
      if (serviceClient) {
        try {
          const [{ error: profilesErr }, { error: propertiesErr }] = await Promise.all([
            serviceClient.from('profiles').select('id').limit(1),
            serviceClient.from('properties').select('id').limit(1),
          ]);
          if (isMissingSchemaTableError(profilesErr) || isMissingSchemaTableError(propertiesErr)) {
            schemaReady = false;
            schemaMessage = FRIENDLY_SCHEMA_PENDING_MESSAGE;
          } else if (!profilesErr && !propertiesErr) {
            schemaReady = true;
          } else {
            schemaReady = false;
            schemaMessage = 'Database health query returned an error.';
          }
        } catch {
          res.status(503).json({
            ok: false,
            phase: 8,
            launchMarket: 'CM',
            defaultCurrency: 'XAF',
            appTarget: resolvePortalTargetFromEnv(process.env.APP_TARGET),
            supabaseClientConfigured,
            supabaseAdminConfigured,
            schemaReady: false,
            error: 'Database connectivity check failed.',
          });
          return;
        }
      }
    }

    res.json({
      ok: true,
      phase: 8,
      launchMarket: 'CM',
      defaultCurrency: 'XAF',
      appTarget: resolvePortalTargetFromEnv(process.env.APP_TARGET),
      supabaseClientConfigured,
      supabaseAdminConfigured,
      schemaReady,
      ...(schemaMessage ? { schemaMessage } : {}),
    });
  });

  app.get('/api/auth/public-config', (_req, res) => {
    const { supabaseUrl, anonKey } = getServerSupabaseConfig();
    const trimmedUrl = supabaseUrl.trim();
    const trimmedAnonKey = anonKey.trim();
    const validUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : '';
    const configured = Boolean(validUrl && trimmedAnonKey);
    res.json({
      configured,
      supabaseUrl: configured ? validUrl : '',
      supabaseAnonKey: configured ? trimmedAnonKey : '',
    });
  });

  app.get('/api/schema/setup-sql', (req, res) => {
    const sql = readCompleteSchemaSql();
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', 'attachment; filename="RENTCAM_COMPLETE_SCHEMA.sql"');
    }
    res.type('text/plain; charset=utf-8').send(sql);
  });

  app.get('/api/marketplace/visual-assets', async (_req, res) => {
    const result = await getMarketplaceVisualAssets(getServiceClient());
    res.json(result);
  });

  app.get('/api/admin/session', authGuard, requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({
      authenticated: true,
      authorized: true,
      userId: req.authUserId,
      email: req.authUserEmail ?? '',
      roles: req.authRoles ?? [],
      isSuperAdmin: hasSuperAdminAccess(req.authRoles ?? []),
      schemaPending: Boolean(req.schemaPending),
    });
  });

  app.post('/api/admin/storage/sync-visual-assets', authGuard, requireAdmin, async (req, res) => {
    const forceUpload = Boolean(req.body && typeof req.body === 'object' && req.body.forceUpload);
    const result = await syncGeneratedVisualAssetsToSupabase(getServiceClient(), { forceUpload });
    if (!result.storageReady) {
      res.status(503).json(result);
      return;
    }
    res.json(result);
  });

  app.use(
    '/api',
    createMarketplaceRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.use(
    '/api',
    createPhase3OwnerRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
    }),
  );

  app.use(
    '/api',
    createPhase4GuesthouseRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.use(
    '/api',
    createPhase5TransactionsRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.use(
    '/api',
    createPhase6GeoRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.use(
    '/api',
    createPhase7TrustRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.use(
    '/api',
    createPhase8CommunicationRouter({
      createServiceClient: getServiceClient,
      requireAuthenticatedUser: authGuard,
      requireAdmin,
    }),
  );

  app.get('/api/locations/cameroon', async (_req, res) => {
    const serviceClient = createServiceClient();
    if (serviceClient) {
      const [{ data: regions }, { data: cities }] = await Promise.all([
        serviceClient.from('regions').select('id, code, name_en, name_fr, capital_city').order('name_en'),
        serviceClient.from('cities').select('id, slug, name_en, name_fr, is_major_hub, region_id').order('name_en'),
      ]);

      if (regions && cities && regions.length > 0) {
        res.json({
          source: 'supabase',
          countries: SUPPORTED_COUNTRIES,
          regions,
          cities,
          currencies: Object.values(CURRENCY_METADATA),
          paymentProviders: PAYMENT_READINESS_PROVIDERS,
        });
        return;
      }
    }

    res.json({
      source: 'reference_seed',
      countries: SUPPORTED_COUNTRIES,
      regions: CAMEROON_REGIONS,
      cities: CAMEROON_CITIES,
      currencies: Object.values(CURRENCY_METADATA),
      paymentProviders: PAYMENT_READINESS_PROVIDERS,
    });
  });

  app.get('/api/auth/me', authGuard, async (req: AuthenticatedRequest, res) => {
    const serviceClient = getServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({
        userId: req.authUserId,
        roles: req.authRoles ?? ['regular_user'],
        profile: null,
        schemaPending: true,
        message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
      });
      return;
    }

    const selectCols =
      'id, full_name, email, phone_number, preferred_language, primary_account_category, verification_status, onboarding_completed, created_at';

    let { data: profile, error } = await serviceClient
      .from('profiles')
      .select(selectCols)
      .eq('id', req.authUserId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({
          userId: req.authUserId,
          roles: req.authRoles ?? ['regular_user'],
          profile: null,
          schemaPending: true,
          message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
        });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    if (!profile) {
      const boot = await ensureUserProfileExists(serviceClient, {
        id: req.authUserId,
        email: req.authUserEmail,
        user_metadata: req.authUserMeta,
      });
      if (boot.schemaPending) {
        res.json({
          userId: req.authUserId,
          roles: req.authRoles ?? ['regular_user'],
          profile: null,
          schemaPending: true,
          message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
        });
        return;
      }
      if (boot.ok) {
        const retry = await serviceClient
          .from('profiles')
          .select(selectCols)
          .eq('id', req.authUserId)
          .maybeSingle();
        profile = retry.data;
      }
    }

    res.json({
      userId: req.authUserId,
      roles: req.authRoles ?? [],
      profile,
    });
  });

  app.get('/api/admin/overview', authGuard, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({
        counts: { users: 0, agencies: 0, auditLogs: 0, activeCities: 0 },
        schemaPending: true,
        message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
      });
      return;
    }

    const [
      usersCount,
      agenciesCount,
      auditCount,
      citiesCount,
      publishedListingsCount,
      pendingListingsCount,
      guesthousesCount,
      reservationsCount,
      openReportsCount,
      openTicketsCount,
    ] = await Promise.all([
      serviceClient.from('profiles').select('id', { count: 'exact', head: true }).is('deleted_at', null),
      serviceClient.from('agencies').select('id', { count: 'exact', head: true }).is('deleted_at', null),
      serviceClient.from('audit_logs').select('id', { count: 'exact', head: true }),
      serviceClient.from('cities').select('id', { count: 'exact', head: true }).eq('is_active', true),
      serviceClient.from('properties').select('id', { count: 'exact', head: true }).eq('moderation_status', 'approved').is('deleted_at', null),
      serviceClient.from('properties').select('id', { count: 'exact', head: true }).eq('moderation_status', 'pending_review').is('deleted_at', null),
      serviceClient.from('guesthouses').select('id', { count: 'exact', head: true }).is('deleted_at', null),
      serviceClient.from('reservations').select('id', { count: 'exact', head: true }),
      serviceClient.from('property_reports').select('id', { count: 'exact', head: true }).in('status', ['open', 'reviewing']),
      serviceClient.from('support_tickets').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress', 'awaiting_user']).is('deleted_at', null),
    ]);

    if (
      isMissingSchemaTableError(usersCount.error) ||
      isMissingSchemaTableError(agenciesCount.error) ||
      isMissingSchemaTableError(auditCount.error) ||
      (usersCount.error && !usersCount.error.message) ||
      (agenciesCount.error && !agenciesCount.error.message)
    ) {
      res.json({
        counts: { users: 0, agencies: 0, auditLogs: 0, activeCities: 0 },
        schemaPending: true,
        message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
      });
      return;
    }

    res.json({
      counts: {
        users: usersCount.count ?? 0,
        agencies: agenciesCount.count ?? 0,
        auditLogs: auditCount.count ?? 0,
        activeCities: citiesCount.count ?? 0,
      },
      analytics: {
        publishedListings: publishedListingsCount.count ?? 0,
        pendingListings: pendingListingsCount.count ?? 0,
        guesthouses: guesthousesCount.count ?? 0,
        reservations: reservationsCount.count ?? 0,
        openReports: openReportsCount.count ?? 0,
        openSupportTickets: openTicketsCount.count ?? 0,
      },
    });
  });

  app.get('/api/admin/users', authGuard, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    if (req.schemaPending) {
      res.json({ users: [], total: 0, limit, offset, schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const { data, error, count } = await serviceClient
      .from('profiles')
      .select('id, full_name, email, phone_number, preferred_language, primary_account_category, verification_status, is_suspended, created_at', { count: 'exact' })
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ users: [], total: 0, limit, offset, schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ users: data ?? [], total: count ?? 0, limit, offset });
  });

  app.get('/api/admin/agencies', authGuard, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ agencies: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const { data, error } = await serviceClient
      .from('agencies')
      .select('id, name, slug, email, phone_number, verification_status, created_at, agency_members(count)')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ agencies: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ agencies: data ?? [] });
  });

  app.get('/api/admin/audit-logs', authGuard, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const serviceClient = getServiceClient();
    if (!serviceClient) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({ logs: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
      return;
    }

    const { data, error } = await serviceClient
      .from('audit_logs')
      .select('id, actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingSchemaTableError(error)) {
        res.json({ logs: [], schemaPending: true, message: FRIENDLY_SCHEMA_PENDING_MESSAGE });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ logs: data ?? [] });
  });

  app.post('/api/admin/roles/assign', authGuard, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const parsed = assignRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid role assignment payload.' });
      return;
    }

    const serviceClient = getServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Server client unavailable.' });
      return;
    }

    const { targetUserId, role, reason } = parsed.data;
    const { data: targetProfile } = await serviceClient
      .from('profiles')
      .select('id, is_suspended, deleted_at')
      .eq('id', targetUserId)
      .maybeSingle();

    if (!targetProfile || targetProfile.deleted_at || targetProfile.is_suspended) {
      res.status(400).json({ error: 'Target account must exist and be active (not suspended or deleted).' });
      return;
    }

    const { error: upsertErr } = await serviceClient.from('user_roles').upsert(
      {
        user_id: targetUserId,
        role,
        granted_by: req.authUserId,
        granted_reason: reason,
        is_active: true,
      },
      { onConflict: 'user_id,role' },
    );

    if (upsertErr) {
      res.status(400).json({ error: upsertErr.message });
      return;
    }

    if (role === 'admin' || role === 'super_admin') {
      await serviceClient
        .from('profiles')
        .update({ primary_account_category: role })
        .eq('id', targetUserId);
    }

    await serviceClient.from('audit_logs').insert({
      actor_user_id: req.authUserId,
      actor_role: 'super_admin',
      action: 'admin.role_assigned',
      resource_type: 'user_roles',
      resource_id: targetUserId,
      severity: role === 'admin' || role === 'super_admin' ? 'warning' : 'info',
      new_state: { role, reason },
    });

    res.json({ ok: true, targetUserId, role });
  });

  // Return structured JSON 404 for unknown API paths instead of SPA HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized JSON error handler for API requests (never leaks stack traces or env secrets)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err && 'status' in err && typeof (err as { status?: number }).status === 'number'
        ? Number((err as { status?: number }).status)
        : 500;
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    const safeMessage =
      safeStatus === 400
        ? 'Malformed JSON request payload.'
        : process.env.NODE_ENV === 'production'
          ? 'Internal server error.'
          : err instanceof Error
            ? err.message
            : 'Internal server error.';
    if (safeStatus >= 500) {
      console.error('RENTCAM API unhandled error:', err instanceof Error ? err.message : 'Unknown error');
    }
    res.status(safeStatus).json({ error: safeMessage });
  });

  return app;
}

export function shouldRunBackgroundJobs(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.ENABLE_BACKGROUND_JOBS ?? '').trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') {
    return false;
  }
  return true;
}

export function mountProductionPortalRoutes(
  app: express.Express,
  options: {
    appTarget: ReturnType<typeof resolvePortalTargetFromEnv>;
    distRoot?: string;
    adminHostnames?: readonly string[];
  },
): void {
  const distRoot = options.distRoot ?? path.resolve(__dirname, 'dist');
  const distPublic = path.join(distRoot, 'public');
  const distAdmin = path.join(distRoot, 'admin');
  const adminHostnames = options.adminHostnames ?? [];
  const { appTarget } = options;

  app.use((req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      next();
      return;
    }
    const surface = resolveServeSurface({
      appTarget,
      hostHeader: req.get('x-forwarded-host') || req.get('host'),
      pathname: req.path,
      adminHostnames,
    });
    if (surface === 'not_found') {
      if (appTarget === 'api') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.status(404).json({ error: 'Not Found' });
        return;
      }
      res.status(404).type('text/plain').send('Not Found');
      return;
    }
    if (surface === 'admin') {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  if (appTarget === 'api') {
    app.use((_req, res) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.status(404).json({ error: 'Not Found' });
    });
    return;
  }

  if (appTarget === 'public') {
    app.use(express.static(distPublic, { index: false }));
    app.get('*', (_req, res) => {
      const publicIndex = path.join(distPublic, 'index.html');
      if (!fs.existsSync(publicIndex)) {
        res.status(503).type('text/plain').send('Public bundle not built (dist/public/index.html missing).');
        return;
      }
      res.sendFile(publicIndex);
    });
    return;
  }

  if (appTarget === 'admin') {
    app.use(express.static(distAdmin, { index: false }));
    app.get('*', (_req, res) => {
      const adminHtml = path.join(distAdmin, 'admin.html');
      const fallbackIndexHtml = path.join(distAdmin, 'index.html');
      const targetEntry = fs.existsSync(adminHtml) ? adminHtml : fallbackIndexHtml;
      if (!fs.existsSync(targetEntry)) {
        res.status(503).type('text/plain').send('Admin bundle not built (dist/admin/admin.html missing).');
        return;
      }
      res.sendFile(targetEntry);
    });
    return;
  }

  // dual mode (local preview / single-host staging)
  app.use(express.static(distRoot, { index: false }));
  app.get('*', (req, res) => {
    const surface = resolveServeSurface({
      appTarget,
      hostHeader: req.get('x-forwarded-host') || req.get('host'),
      pathname: req.path,
      adminHostnames,
    });
    if (surface === 'not_found') {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }
    const entryFile =
      surface === 'admin' && fs.existsSync(path.join(distRoot, 'admin.html'))
        ? 'admin.html'
        : 'index.html';
    const fullEntryPath = path.join(distRoot, entryFile);
    if (!fs.existsSync(fullEntryPath)) {
      res.status(503).type('text/plain').send('Application bundle not built.');
      return;
    }
    res.sendFile(fullEntryPath);
  });
}

function logStartupEnvironmentAudit(appTarget: string) {
  const { supabaseUrl, serviceRoleKey, anonKey } = getServerSupabaseConfig();
  if (process.env.NODE_ENV === 'production') {
    const warnings: string[] = [];
    if (!supabaseUrl) {
      warnings.push('SUPABASE_URL missing');
    } else if (appTarget !== 'api' && !anonKey) {
      warnings.push('VITE_SUPABASE_ANON_KEY missing');
    }
    if (!serviceRoleKey) warnings.push('SUPABASE_SERVICE_ROLE_KEY missing');
    if (!process.env.ALLOWED_ORIGINS && !process.env.PUBLIC_APP_URL && !process.env.ADMIN_APP_URL) {
      warnings.push('No ALLOWED_ORIGINS / PUBLIC_APP_URL / ADMIN_APP_URL configured');
    }
    if (warnings.length > 0) {
      console.warn(`RENTCAM production configuration warning (${appTarget}): ${warnings.join('; ')}`);
    }
  }
}

async function startServer() {
  const app = createApiApp();
  const port = Number(process.env.PORT) || 3000;
  const appTarget = resolvePortalTargetFromEnv(process.env.APP_TARGET);
  const adminHostnames = parseCsvList(process.env.ADMIN_HOSTNAMES);

  logStartupEnvironmentAudit(appTarget);

  if (appTarget === 'api') {
    mountProductionPortalRoutes(app, { appTarget, adminHostnames });
  } else if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    // Enforce portal surface boundary even in Vite dev mode when APP_TARGET=public or APP_TARGET=admin
    app.use((req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (appTarget === 'public' || appTarget === 'admin') {
        const surface = resolveServeSurface({
          appTarget,
          hostHeader: req.get('x-forwarded-host') || req.get('host'),
          pathname: req.path,
          adminHostnames,
        });
        if (surface === 'not_found') {
          res.status(404).type('text/plain').send('Not Found');
          return;
        }
      }
      next();
    });

    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const surface = resolveServeSurface({
        appTarget,
        hostHeader: req.get('x-forwarded-host') || req.get('host'),
        pathname: req.path,
        adminHostnames,
      });
      if (surface === 'not_found') {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      if (surface === 'admin') {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }

      const templatePath = path.resolve(
        __dirname,
        surface === 'admin' ? 'admin.html' : 'index.html',
      );
      try {
        const rawHtml = fs.readFileSync(templatePath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });
  } else {
    mountProductionPortalRoutes(app, { appTarget, adminHostnames });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('RENTCAM server error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).type('text/plain').send('Internal Server Error');
  });

  app.listen(port, '0.0.0.0', () => {
    const backgroundJobsEnabled = shouldRunBackgroundJobs();
    console.log(
      `RENTCAM server listening on http://0.0.0.0:${port} (target=${appTarget}, backgroundJobs=${backgroundJobsEnabled})`,
    );

    if (!backgroundJobsEnabled) {
      return;
    }

    void syncGeneratedVisualAssetsToSupabase(createServiceClient())
      .then((syncRes) => {
        if (syncRes.storageReady) {
          console.log(
            `RENTCAM visual assets synced to Supabase bucket "${syncRes.bucket}": ${syncRes.uploadedCount} uploaded, ${syncRes.existingCount} existing, dbTableSynced=${syncRes.dbTableSynced}`,
          );
          if (syncRes.errors.length > 0) {
            console.warn('RENTCAM visual assets sync warnings:', syncRes.errors.join(' | '));
          }
        }
      })
      .catch((err) => {
        console.warn('RENTCAM visual assets startup sync skipped:', err);
      });

    const runSchedulerSafely = () => {
      const client = createServiceClient();
      if (!client) return;
      void runScheduledCommunicationTasks(client).catch((err) => {
        console.warn('RENTCAM Phase 8 reminder scheduler tick skipped:', err);
      });
    };

    const initialTimer = setTimeout(runSchedulerSafely, 15_000);
    if (typeof initialTimer.unref === 'function') initialTimer.unref();

    const intervalTimer = setInterval(runSchedulerSafely, 5 * 60 * 1000);
    if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
  });
}

if (!process.env.VITEST && process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start RENTCAM server:', err);
    process.exit(1);
  });
}
