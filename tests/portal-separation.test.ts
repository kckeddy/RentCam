import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp, mountProductionPortalRoutes } from '../server';
import {
  DEFAULT_ADMIN_HOSTNAMES,
  isAdminHostname,
  isAllowedCorsOrigin,
  resolvePortalTargetFromEnv,
  resolveServeSurface,
} from '../shared/security/portalConfig';
import { canSelfAssignCategory, hasAdminAccess, hasSuperAdminAccess } from '../shared/security/rbac';

interface MockAuthUser {
  id: string;
  email: string;
  user_metadata?: Record<string, unknown>;
}

interface MockServiceBehavior {
  tokens?: Record<string, MockAuthUser>;
  rolesByUser?: Record<string, string[]>;
  profilesByUser?: Record<
    string,
    { id: string; is_suspended: boolean; deleted_at: string | null; full_name?: string; email?: string }
  >;
  throwOnHealthQuery?: boolean;
}

function createMockServiceClient(behavior: MockServiceBehavior): SupabaseClient {
  return {
    auth: {
      async getUser(token: string) {
        const user = behavior.tokens?.[token];
        if (!user) {
          return { data: { user: null }, error: { message: 'JWT expired or invalid' } };
        }
        return { data: { user }, error: null };
      },
    },
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const state = { head: false };

      const executeQuery = async () => {
        if (behavior.throwOnHealthQuery) {
          throw new Error('ECONNREFUSED mock supabase connection failure');
        }
        const userId = typeof filters.id === 'string' ? filters.id : typeof filters.user_id === 'string' ? filters.user_id : '';
        if (table === 'user_roles') {
          const roles = (behavior.rolesByUser?.[userId] ?? []).map((role) => ({ role }));
          return { data: roles, error: null, count: roles.length };
        }
        if (table === 'profiles') {
          if (state.head) {
            return { data: null, error: null, count: 1 };
          }
          const profile = userId ? behavior.profilesByUser?.[userId] ?? null : { id: 'ok' };
          return { data: profile, error: null, count: profile ? 1 : 0 };
        }
        if (table === 'properties' || table === 'cities' || table === 'agencies' || table === 'audit_logs') {
          return { data: [{ id: 'row-1' }], error: null, count: 1 };
        }
        return { data: [], error: null, count: 0 };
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
          return Promise.resolve(executeQuery());
        },
        maybeSingle() {
          return Promise.resolve(executeQuery());
        },
        upsert() {
          return Promise.resolve({ error: null });
        },
        update() {
          return builder;
        },
        insert() {
          return Promise.resolve({ error: null });
        },
        then(onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) {
          return Promise.resolve(executeQuery()).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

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

describe('Portal Separation, Production Routing, CORS & Negative Auth Security', () => {
  const originalEnv = { ...process.env };
  let tempDistRoot = '';

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.PUBLIC_APP_URL = 'https://rentcam.com';
    process.env.ADMIN_APP_URL = 'https://admin.rentcam.com';
    process.env.ALLOWED_ORIGINS = 'https://rentcam.com,https://www.rentcam.com,https://admin.rentcam.com';
    process.env.ADMIN_HOSTNAMES = 'admin.rentcam.com,admin.localhost';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    if (tempDistRoot && fs.existsSync(tempDistRoot)) {
      fs.rmSync(tempDistRoot, { recursive: true, force: true });
      tempDistRoot = '';
    }
  });

  it('resolves portal targets and route boundaries strictly without cross-portal leakage', () => {
    expect(resolvePortalTargetFromEnv('public')).toBe('public');
    expect(resolvePortalTargetFromEnv('admin')).toBe('admin');
    expect(resolvePortalTargetFromEnv(undefined)).toBe('dual');

    // Public deployment blocks admin surface routes
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/' })).toBe('public');
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/explore' })).toBe('public');
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/admin' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/admin/users' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/admin.html' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/src/admin/main.tsx' })).toBe('not_found');

    // Admin deployment blocks public marketplace routes
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/' })).toBe('admin');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/admin' })).toBe('admin');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/explore' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/guesthouses' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/buyer' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/owner' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/index.html' })).toBe('not_found');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/src/main.tsx' })).toBe('not_found');

    // ADMIN_HOSTNAMES uses admin.rentcam.com consistently; admin.rentcam.cm is excluded unless explicitly added
    expect(DEFAULT_ADMIN_HOSTNAMES).toEqual(['admin.rentcam.com', 'admin.localhost']);
    expect(isAdminHostname('admin.rentcam.com')).toBe(true);
    expect(isAdminHostname('admin.rentcam.cm')).toBe(false);
    expect(isAdminHostname('admin.rentcam.cm', ['admin.rentcam.com', 'admin.rentcam.cm'])).toBe(true);
  });

  it('prevents self-assignment of admin or super_admin roles in RBAC helpers', () => {
    expect(canSelfAssignCategory('regular_user')).toBe(true);
    expect(canSelfAssignCategory('property_owner')).toBe(true);
    expect(canSelfAssignCategory('independent_agent')).toBe(true);
    expect(canSelfAssignCategory('real_estate_agency')).toBe(true);
    expect(canSelfAssignCategory('guesthouse_operator')).toBe(true);
    expect(canSelfAssignCategory('admin')).toBe(false);
    expect(canSelfAssignCategory('super_admin')).toBe(false);
    expect(hasAdminAccess(['regular_user', 'property_owner'])).toBe(false);
    expect(hasAdminAccess(['admin'])).toBe(true);
    expect(hasSuperAdminAccess(['admin'])).toBe(false);
    expect(hasSuperAdminAccess(['super_admin'])).toBe(true);
  });

  it('rejects unauthorized origins and wildcard/null origins under CORS policy in production', async () => {
    expect(
      isAllowedCorsOrigin('https://rentcam.com', ['https://rentcam.com', 'https://admin.rentcam.com'], null, 'production'),
    ).toBe(true);
    expect(
      isAllowedCorsOrigin('https://admin.rentcam.com', ['https://rentcam.com', 'https://admin.rentcam.com'], null, 'production'),
    ).toBe(true);
    expect(
      isAllowedCorsOrigin('https://evil-rentcam.com', ['https://rentcam.com', 'https://admin.rentcam.com'], 'rentcam.com', 'production'),
    ).toBe(false);
    expect(isAllowedCorsOrigin('null', ['https://rentcam.com'], null, 'production')).toBe(false);
    expect(isAllowedCorsOrigin('*', ['https://rentcam.com'], null, 'production')).toBe(false);
    expect(isAllowedCorsOrigin('http://localhost:3000', ['https://rentcam.com'], 'rentcam.com', 'production')).toBe(false);

    process.env.NODE_ENV = 'production';
    const app = createApiApp({
      serviceClientFactory: () => createMockServiceClient({}),
    });
    const srv = await startTempServer(app);
    try {
      const evilRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://attacker.example.com' },
      });
      expect(evilRes.status).toBe(403);
      const evilJson = await evilRes.json();
      expect(evilJson.error).toContain('CORS');

      const allowedRes = await fetch(`${srv.baseUrl}/api/health`, {
        headers: { Origin: 'https://admin.rentcam.com' },
      });
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers.get('access-control-allow-origin')).toBe('https://admin.rentcam.com');
    } finally {
      await srv.close();
    }
  });

  it('enforces 401/403 security guards against unauthenticated, non-admin, suspended, deleted, and bad-JWT requests', async () => {
    const mockClient = createMockServiceClient({
      tokens: {
        'user-jwt': { id: 'user-1', email: 'buyer@rentcam.com' },
        'admin-jwt': { id: 'admin-1', email: 'ops@rentcam.com' },
        'super-jwt': { id: 'super-1', email: 'super@rentcam.com' },
        'suspended-admin-jwt': { id: 'susp-1', email: 'suspended@rentcam.com' },
        'deleted-admin-jwt': { id: 'del-1', email: 'deleted@rentcam.com' },
      },
      rolesByUser: {
        'user-1': ['regular_user', 'property_owner'],
        'admin-1': ['admin'],
        'super-1': ['super_admin'],
        'susp-1': ['admin', 'super_admin'],
        'del-1': ['admin', 'super_admin'],
      },
      profilesByUser: {
        'user-1': { id: 'user-1', is_suspended: false, deleted_at: null },
        'admin-1': { id: 'admin-1', is_suspended: false, deleted_at: null },
        'super-1': { id: 'super-1', is_suspended: false, deleted_at: null },
        'susp-1': { id: 'susp-1', is_suspended: true, deleted_at: null },
        'del-1': { id: 'del-1', is_suspended: false, deleted_at: '2026-12-01T00:00:00Z' },
      },
    });

    const app = createApiApp({ serviceClientFactory: () => mockClient });
    const srv = await startTempServer(app);
    try {
      // 1. Unauthenticated requests -> 401
      const unauthAdmin = await fetch(`${srv.baseUrl}/api/admin/overview`);
      expect(unauthAdmin.status).toBe(401);
      expect(unauthAdmin.headers.get('cache-control')).toBe('no-store');

      const unauthSession = await fetch(`${srv.baseUrl}/api/admin/session`);
      expect(unauthSession.status).toBe(401);

      // 2. Expired or invalid JWT -> 401
      const badJwt = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { Authorization: 'Bearer expired.invalid.jwt' },
      });
      expect(badJwt.status).toBe(401);

      // 3. Authenticated non-admin -> 403
      const nonAdminOverview = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { Authorization: 'Bearer user-jwt' },
      });
      expect(nonAdminOverview.status).toBe(403);

      const nonAdminUsers = await fetch(`${srv.baseUrl}/api/admin/users`, {
        headers: { Authorization: 'Bearer user-jwt' },
      });
      expect(nonAdminUsers.status).toBe(403);

      // 4. Suspended admin -> 403
      const suspendedAdmin = await fetch(`${srv.baseUrl}/api/admin/overview`, {
        headers: { Authorization: 'Bearer suspended-admin-jwt' },
      });
      expect(suspendedAdmin.status).toBe(403);

      // 5. Soft-deleted account -> 403
      const deletedAdmin = await fetch(`${srv.baseUrl}/api/admin/session`, {
        headers: { Authorization: 'Bearer deleted-admin-jwt' },
      });
      expect(deletedAdmin.status).toBe(403);

      // 6. Regular admin cannot assign roles (requires super_admin) -> 403
      const adminAssignRole = await fetch(`${srv.baseUrl}/api/admin/roles/assign`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetUserId: '11111111-1111-4111-8111-111111111111',
          role: 'admin',
          reason: 'Escalation test',
        }),
      });
      expect(adminAssignRole.status).toBe(403);

      // 7. Super admin cannot assign roles to a suspended account -> 400
      const assignSuspended = await fetch(`${srv.baseUrl}/api/admin/roles/assign`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-jwt',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetUserId: '11111111-1111-4111-8111-111111111111',
          role: 'admin',
          reason: 'Attempt on missing or inactive account',
        }),
      });
      expect(assignSuspended.status).toBe(400);

      // 8. Verified active admin succeeds on /api/admin/session and /api/admin/overview -> 200
      const okSession = await fetch(`${srv.baseUrl}/api/admin/session`, {
        headers: { Authorization: 'Bearer admin-jwt' },
      });
      expect(okSession.status).toBe(200);
      const okJson = await okSession.json();
      expect(okJson.authorized).toBe(true);
      expect(okJson.roles).toContain('admin');

      // 9. Unknown API route returns JSON 404, malformed JSON returns JSON 400
      const unknownApi = await fetch(`${srv.baseUrl}/api/does-not-exist`);
      expect(unknownApi.status).toBe(404);
      const unknownJson = await unknownApi.json();
      expect(unknownJson.error).toBe('API endpoint not found.');

      const badJsonRes = await fetch(`${srv.baseUrl}/api/admin/roles/assign`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer super-jwt',
          'Content-Type': 'application/json',
        },
        body: '{malformed-json',
      });
      expect(badJsonRes.status).toBe(400);
      const badJsonBody = await badJsonRes.json();
      expect(badJsonBody.error).toBe('Malformed JSON request payload.');
    } finally {
      await srv.close();
    }
  });

  it('serves clean 503 JSON on /api/health when database check throws', async () => {
    const throwingClient = createMockServiceClient({ throwOnHealthQuery: true });
    const app = createApiApp({ serviceClientFactory: () => throwingClient });
    const srv = await startTempServer(app);
    try {
      const res = await fetch(`${srv.baseUrl}/api/health`);
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.schemaReady).toBe(false);
      expect(body.error).toBe('Database connectivity check failed.');
    } finally {
      await srv.close();
    }
  });

  it('serves strictly isolated dist/public and dist/admin surfaces in production HTTP routing', async () => {
    tempDistRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rentcam-dist-'));
    fs.mkdirSync(path.join(tempDistRoot, 'public', 'assets'), { recursive: true });
    fs.mkdirSync(path.join(tempDistRoot, 'admin', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tempDistRoot, 'public', 'index.html'), '<html><body>PUBLIC_PORTAL</body></html>');
    fs.writeFileSync(path.join(tempDistRoot, 'public', 'assets', 'public.js'), 'console.log("public");');
    fs.writeFileSync(path.join(tempDistRoot, 'admin', 'admin.html'), '<html><body>ADMIN_PORTAL</body></html>');
    fs.writeFileSync(path.join(tempDistRoot, 'admin', 'assets', 'admin.js'), 'console.log("admin");');

    // Public app server
    const publicApp = createApiApp({ serviceClientFactory: () => createMockServiceClient({}) });
    mountProductionPortalRoutes(publicApp, {
      appTarget: 'public',
      distRoot: tempDistRoot,
      adminHostnames: ['admin.rentcam.com'],
    });
    const publicSrv = await startTempServer(publicApp);
    try {
      expect((await fetch(`${publicSrv.baseUrl}/`)).status).toBe(200);
      expect(await (await fetch(`${publicSrv.baseUrl}/explore`)).text()).toContain('PUBLIC_PORTAL');
      expect((await fetch(`${publicSrv.baseUrl}/admin`)).status).toBe(404);
      expect((await fetch(`${publicSrv.baseUrl}/admin/users`)).status).toBe(404);
      expect((await fetch(`${publicSrv.baseUrl}/admin.html`)).status).toBe(404);
      expect((await fetch(`${publicSrv.baseUrl}/src/admin/main.tsx`)).status).toBe(404);
    } finally {
      await publicSrv.close();
    }

    // Admin app server
    const adminApp = createApiApp({ serviceClientFactory: () => createMockServiceClient({}) });
    mountProductionPortalRoutes(adminApp, {
      appTarget: 'admin',
      distRoot: tempDistRoot,
      adminHostnames: ['admin.rentcam.com'],
    });
    const adminSrv = await startTempServer(adminApp);
    try {
      const adminRoot = await fetch(`${adminSrv.baseUrl}/`);
      expect(adminRoot.status).toBe(200);
      expect(adminRoot.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      expect(await adminRoot.text()).toContain('ADMIN_PORTAL');
      expect((await fetch(`${adminSrv.baseUrl}/admin`)).status).toBe(200);
      expect((await fetch(`${adminSrv.baseUrl}/index.html`)).status).toBe(404);
      expect((await fetch(`${adminSrv.baseUrl}/explore`)).status).toBe(404);
      expect((await fetch(`${adminSrv.baseUrl}/guesthouses`)).status).toBe(404);
      expect((await fetch(`${adminSrv.baseUrl}/buyer`)).status).toBe(404);
      expect((await fetch(`${adminSrv.baseUrl}/owner`)).status).toBe(404);
    } finally {
      await adminSrv.close();
    }
  });
});
