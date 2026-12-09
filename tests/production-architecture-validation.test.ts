import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createApiApp,
  mountProductionPortalRoutes,
  shouldRunBackgroundJobs,
} from '../server';
import { runScheduledCommunicationTasks } from '../server/reminderScheduler';
import { syncGeneratedVisualAssetsToSupabase } from '../server/visualAssetsSync';
import {
  resolvePortalTargetFromEnv,
  resolveServeSurface,
} from '../shared/security/portalConfig';

async function startTempServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

function createApiMockSupabase(options: {
  tokens?: Record<string, { id: string; email: string }>;
  rolesByUser?: Record<string, string[]>;
  profilesByUser?: Record<string, { id: string; is_suspended: boolean; deleted_at: string | null }>;
} = {}): SupabaseClient {
  return {
    auth: {
      async getUser(token: string) {
        const user = options.tokens?.[token];
        if (!user) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        return { data: { user }, error: null };
      },
    },
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const state = { head: false };
      const execute = async () => {
        const userId =
          typeof filters.id === 'string'
            ? filters.id
            : typeof filters.user_id === 'string'
              ? filters.user_id
              : '';
        if (table === 'user_roles') {
          const rows = (options.rolesByUser?.[userId] ?? []).map((role) => ({ role }));
          return { data: rows, error: null, count: rows.length };
        }
        if (table === 'profiles') {
          if (state.head) return { data: null, error: null, count: 1 };
          const profile = userId ? options.profilesByUser?.[userId] ?? null : { id: 'ok' };
          return { data: profile, error: null, count: profile ? 1 : 0 };
        }
        return { data: [{ id: 'row-1' }], error: null, count: 1 };
      };
      const builder: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.head) state.head = true;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return builder;
        },
        in() {
          return builder;
        },
        is() {
          return builder;
        },
        order() {
          return builder;
        },
        range() {
          return builder;
        },
        limit() {
          return Promise.resolve(execute());
        },
        maybeSingle() {
          return Promise.resolve(execute());
        },
        then(onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

describe('Production Architecture Final Technical Validation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NODE_ENV = 'production';
    process.env.APP_TARGET = 'api';
    process.env.PUBLIC_APP_URL = 'https://rentcam.com';
    process.env.ADMIN_APP_URL = 'https://admin.rentcam.com';
    process.env.ADMIN_HOSTNAMES = 'admin.rentcam.com';
    process.env.ALLOWED_ORIGINS = 'https://rentcam.com,https://www.rentcam.com,https://admin.rentcam.com';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('supports dedicated APP_TARGET=api mode without frontend bundles or HTML fallbacks', async () => {
    expect(resolvePortalTargetFromEnv('api')).toBe('api');
    expect(resolvePortalTargetFromEnv(' API ')).toBe('api');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/api/health' })).toBe('api');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/api' })).toBe('api');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/index.html' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/admin' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/admin.html' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'api', pathname: '/explore' })).toBe('not_found');

    const mockClient = createApiMockSupabase({
      tokens: {
        'user-token': { id: 'u1', email: 'user@rentcam.com' },
        'admin-token': { id: 'a1', email: 'admin@rentcam.com' },
      },
      rolesByUser: {
        u1: ['regular_user'],
        a1: ['admin'],
      },
      profilesByUser: {
        u1: { id: 'u1', is_suspended: false, deleted_at: null },
        a1: { id: 'a1', is_suspended: false, deleted_at: null },
      },
    });

    const app = createApiApp({ serviceClientFactory: () => mockClient });
    mountProductionPortalRoutes(app, {
      appTarget: 'api',
      distRoot: '/non-existent-dist-dir-should-not-matter',
      adminHostnames: ['admin.rentcam.com'],
    });

    const srv = await startTempServer(app);
    try {
      const healthRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://rentcam.com' },
      });
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get('access-control-allow-origin')).toBe('https://rentcam.com');
      const healthJson = await healthRes.json();
      expect(healthJson.ok).toBe(true);
      expect(healthJson.appTarget).toBe('api');
      expect(healthJson.schemaReady).toBe(true);

      const wwwCorsRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://www.rentcam.com' },
      });
      expect(wwwCorsRes.status).toBe(200);
      expect(wwwCorsRes.headers.get('access-control-allow-origin')).toBe('https://www.rentcam.com');

      const adminCorsRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://admin.rentcam.com' },
      });
      expect(adminCorsRes.status).toBe(200);
      expect(adminCorsRes.headers.get('access-control-allow-origin')).toBe('https://admin.rentcam.com');

      const blockedOriginRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.example.org' },
      });
      expect(blockedOriginRes.status).toBe(403);

      // Non-API routes NEVER serve HTML on api.rentcam.com
      for (const nonApiPath of ['/', '/index.html', '/admin', '/admin.html', '/explore', '/assets/app.js']) {
        const res = await fetch(`${srv.baseUrl}${nonApiPath}`);
        expect(res.status).toBe(404);
        expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
        expect(res.headers.get('content-type')).toContain('application/json');
        const body = await res.json();
        expect(body.error).toBe('Not Found');
      }

      // Admin RBAC enforcement still active on api.rentcam.com
      expect((await fetch(`${srv.baseUrl}/api/admin/overview`)).status).toBe(401);
      expect(
        (
          await fetch(`${srv.baseUrl}/api/admin/overview`, {
            headers: { Authorization: 'Bearer user-token' },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fetch(`${srv.baseUrl}/api/admin/session`, {
            headers: { Authorization: 'Bearer admin-token' },
          })
        ).status,
      ).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it('evaluates background job toggle cleanly via ENABLE_BACKGROUND_JOBS', () => {
    expect(shouldRunBackgroundJobs({} as NodeJS.ProcessEnv)).toBe(true);
    expect(shouldRunBackgroundJobs({ ENABLE_BACKGROUND_JOBS: 'true' } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(shouldRunBackgroundJobs({ ENABLE_BACKGROUND_JOBS: 'false' } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(shouldRunBackgroundJobs({ ENABLE_BACKGROUND_JOBS: '0' } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(shouldRunBackgroundJobs({ ENABLE_BACKGROUND_JOBS: 'off' } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });

  it('prevents duplicate announcement publishing, reservation expiry, and overlapping scheduler runs', async () => {
    const dbState = {
      announcements: [
        {
          id: 'ann-1',
          title_en: 'System Update',
          title_fr: 'Mise a jour',
          body_en: 'Maintenance window tonight.',
          body_fr: 'Maintenance ce soir.',
          target_audience: 'all_users',
          is_marketing: false,
          is_essential_notice: true,
          action_url: null,
          status: 'scheduled',
          scheduled_for: '2026-01-01T00:00:00Z',
          created_by: 'admin-1',
        },
      ],
      reservations: [
        {
          id: 'res-1',
          booking_reference: 'RC-1001',
          guest_user_id: 'guest-1',
          hold_expires_at: '2026-01-01T00:00:00Z',
          status: 'pending',
          guesthouses: { owner_user_id: 'host-1', name: 'Villa Akwa' },
        },
      ],
      reminderKeys: new Set<string>(),
      notificationsInserted: [] as Array<{ idempotency_key?: string }>,
      emailLogs: 0,
      profiles: [{ id: 'user-1', full_name: 'Buyer One', email: 'buyer@rentcam.com', preferred_language: 'en' }],
    };

    const makeStatefulClient = (slowProbeMs = 0): SupabaseClient =>
      ({
        from(table: string) {
          const ctx: {
            op: 'select' | 'update' | 'insert' | 'upsert';
            payload: Record<string, unknown> | null;
            eqFilters: Record<string, unknown>;
            inFilters: Record<string, unknown[]>;
          } = {
            op: 'select',
            payload: null,
            eqFilters: {},
            inFilters: {},
          };

          const execute = async () => {
            if (table === 'scheduled_reminder_logs') {
              if (slowProbeMs > 0 && ctx.op === 'select') {
                await new Promise((r) => setTimeout(r, slowProbeMs));
              }
              if (ctx.op === 'insert' && ctx.payload) {
                const key = String(ctx.payload.reminder_key);
                if (dbState.reminderKeys.has(key)) {
                  return { data: null, error: { code: '23505', message: 'duplicate key' } };
                }
                dbState.reminderKeys.add(key);
                return { data: ctx.payload, error: null };
              }
              return { data: [{ id: 'ok' }], error: null };
            }

            if (table === 'admin_announcements') {
              if (ctx.op === 'select') {
                const rows = dbState.announcements.filter((a) => a.status === ctx.eqFilters.status);
                return { data: rows, error: null };
              }
              if (ctx.op === 'update' && ctx.payload) {
                const target = dbState.announcements.find(
                  (a) =>
                    a.id === ctx.eqFilters.id &&
                    (!ctx.eqFilters.status || a.status === ctx.eqFilters.status),
                );
                if (!target) return { data: null, error: null };
                Object.assign(target, ctx.payload);
                return { data: { id: target.id }, error: null };
              }
            }

            if (table === 'reservations') {
              if (ctx.op === 'select') {
                const rows = dbState.reservations.filter((r) => {
                  if (ctx.eqFilters.status && r.status !== ctx.eqFilters.status) return false;
                  if (ctx.inFilters.status && !ctx.inFilters.status.includes(r.status)) return false;
                  return true;
                });
                return { data: rows, error: null };
              }
              if (ctx.op === 'update' && ctx.payload) {
                const target = dbState.reservations.find(
                  (r) =>
                    r.id === ctx.eqFilters.id &&
                    (!ctx.inFilters.status || ctx.inFilters.status.includes(r.status)),
                );
                if (!target) return { data: null, error: null };
                Object.assign(target, ctx.payload);
                return { data: { id: target.id }, error: null };
              }
            }

            if (table === 'profiles') {
              if (ctx.eqFilters.id) {
                const p = dbState.profiles.find((row) => row.id === ctx.eqFilters.id) ?? null;
                return { data: p, error: null };
              }
              return { data: dbState.profiles, error: null };
            }

            if (table === 'notification_preferences') {
              return { data: null, error: null };
            }

            if (table === 'notifications') {
              if (ctx.op === 'select') {
                const existing = dbState.notificationsInserted.find(
                  (n) => n.idempotency_key === ctx.eqFilters.idempotency_key,
                );
                return { data: existing ? { id: 'notif-existing' } : null, error: null };
              }
              if (ctx.op === 'insert' && ctx.payload) {
                dbState.notificationsInserted.push(ctx.payload as { idempotency_key?: string });
                return { data: { id: `notif-${dbState.notificationsInserted.length}` }, error: null };
              }
            }

            if (table === 'email_delivery_logs' && ctx.op === 'insert') {
              dbState.emailLogs += 1;
              return { data: { id: `email-${dbState.emailLogs}` }, error: null };
            }

            return { data: [], error: null };
          };

          const builder: Record<string, unknown> = {
            select() {
              return builder;
            },
            update(payload: Record<string, unknown>) {
              ctx.op = 'update';
              ctx.payload = payload;
              return builder;
            },
            insert(payload: Record<string, unknown>) {
              ctx.op = 'insert';
              ctx.payload = payload;
              return {
                select() {
                  return builder;
                },
                maybeSingle() {
                  return Promise.resolve(execute());
                },
                single() {
                  return Promise.resolve(execute());
                },
                then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
                  return Promise.resolve(execute()).then(onFulfilled, onRejected);
                },
              };
            },
            upsert() {
              ctx.op = 'upsert';
              return Promise.resolve({ error: null });
            },
            eq(col: string, val: unknown) {
              ctx.eqFilters[col] = val;
              return builder;
            },
            in(col: string, vals: unknown[]) {
              ctx.inFilters[col] = vals;
              return builder;
            },
            is() {
              return builder;
            },
            not() {
              return builder;
            },
            gte() {
              return builder;
            },
            lte() {
              return builder;
            },
            limit() {
              return Promise.resolve(execute());
            },
            maybeSingle() {
              return Promise.resolve(execute());
            },
            single() {
              return Promise.resolve(execute());
            },
            then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
              return Promise.resolve(execute()).then(onFulfilled, onRejected);
            },
          };
          return builder;
        },
      }) as unknown as SupabaseClient;

    // 1. Overlapping ticks in the same Node process share a single execution
    const [concurrentA, concurrentB] = await Promise.all([
      runScheduledCommunicationTasks(makeStatefulClient(25)),
      runScheduledCommunicationTasks(makeStatefulClient(25)),
    ]);
    expect(concurrentA.publishedScheduledAnnouncements).toBe(1);
    expect(concurrentA.expiredReservationsProcessed).toBe(1);
    expect(concurrentB.deduplicated).toBe(true);

    // 2. Subsequent execution (simulating a second API instance against same DB) publishes 0 duplicates
    const secondInstanceSummary = await runScheduledCommunicationTasks(makeStatefulClient(0));
    expect(secondInstanceSummary.publishedScheduledAnnouncements).toBe(0);
    expect(secondInstanceSummary.expiredReservationsProcessed).toBe(0);
    expect(dbState.notificationsInserted.filter((n) => n.idempotency_key === 'announcement:ann-1:user-1')).toHaveLength(1);
    expect(dbState.notificationsInserted.filter((n) => n.idempotency_key === 'res-expired:res-1')).toHaveLength(1);
  });

  it('deduplicates concurrent startup visual asset sync calls and skips existing uploads', async () => {
    let uploadCalls = 0;
    let listCalls = 0;
    const mockStorageClient = {
      storage: {
        async getBucket() {
          return { data: { id: 'marketplace-assets', public: true }, error: null };
        },
        from() {
          return {
            async list() {
              listCalls += 1;
              await new Promise((r) => setTimeout(r, 15));
              return { data: [], error: null };
            },
            async upload() {
              uploadCalls += 1;
              return { error: null };
            },
            getPublicUrl(p: string) {
              return { data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/marketplace-assets/${p}` } };
            },
          };
        },
      },
      from() {
        return {
          upsert() {
            return Promise.resolve({ error: null });
          },
          update() {
            return {
              eq() {
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      },
    } as unknown as SupabaseClient;

    const [res1, res2] = await Promise.all([
      syncGeneratedVisualAssetsToSupabase(mockStorageClient),
      syncGeneratedVisualAssetsToSupabase(mockStorageClient),
    ]);

    expect(res1.storageReady).toBe(true);
    expect(res1).toEqual(res2);
    // Single-flight deduplication ensures only 1 set of folder list calls (4 folders) & 1 upload pass ran
    expect(listCalls).toBe(4);
    expect(uploadCalls).toBe(res1.totalAssets);
  });

  it('validates clean Cloudflare Pages dist/public and dist/admin artifacts when built', () => {
    const publicDir = path.resolve(process.cwd(), 'dist/public');
    const adminDir = path.resolve(process.cwd(), 'dist/admin');
    const swPushPublic = path.resolve(process.cwd(), 'public/sw-push.js');
    expect(fs.existsSync(swPushPublic)).toBe(true);

    if (fs.existsSync(publicDir)) {
      const publicHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf-8');
      expect(publicHtml).toMatch(/src="\/assets\/public-[^"]+\.js"/);
      expect(publicHtml).toMatch(/href="\/assets\/public-[^"]+\.css"/);
      expect(fs.existsSync(path.join(publicDir, 'sw-push.js'))).toBe(true);
      expect(fs.existsSync(path.join(publicDir, '_headers'))).toBe(true);
      expect(fs.existsSync(path.join(publicDir, 'admin.html'))).toBe(false);

      const publicJsFiles = fs.readdirSync(path.join(publicDir, 'assets')).filter((f) => f.endsWith('.js'));
      for (const file of publicJsFiles) {
        const content = fs.readFileSync(path.join(publicDir, 'assets', file), 'utf-8');
        expect(content).not.toContain('AdminConsole');
        expect(content).not.toContain('AdminTrustSafetyPanel');
        expect(content).not.toContain('AdminCommunicationPanel');
        expect(content).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
      }
    }

    if (fs.existsSync(adminDir)) {
      expect(fs.existsSync(path.join(adminDir, 'admin.html'))).toBe(true);
      expect(fs.existsSync(path.join(adminDir, 'index.html'))).toBe(true);
      expect(fs.existsSync(path.join(adminDir, 'sw-push.js'))).toBe(true);
      const adminHeaders = fs.readFileSync(path.join(adminDir, '_headers'), 'utf-8');
      expect(adminHeaders).toContain('X-Robots-Tag: noindex, nofollow');

      const adminHtml = fs.readFileSync(path.join(adminDir, 'index.html'), 'utf-8');
      expect(adminHtml).toMatch(/src="\/assets\/admin-[^"]+\.js"/);
      expect(adminHtml).toMatch(/href="\/assets\/admin-[^"]+\.css"/);
      expect(adminHtml).toContain('noindex, nofollow');

      const adminJsFiles = fs.readdirSync(path.join(adminDir, 'assets')).filter((f) => f.endsWith('.js'));
      for (const file of adminJsFiles) {
        const content = fs.readFileSync(path.join(adminDir, 'assets', file), 'utf-8');
        expect(content).not.toContain('MarketplacePortal');
        expect(content).not.toContain('PublicAccountModal');
        expect(content).not.toContain('PublicBottomNav');
        expect(content).not.toContain('GuesthouseMarketplace');
      }
    }
  });
});
