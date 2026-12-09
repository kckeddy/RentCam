import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp, mountProductionPortalRoutes } from '../server';
import {
  ADMIN_SIDEBAR_GROUPS,
  PUBLIC_SIDEBAR_GROUPS,
  buildAdminPath,
  buildPublicPath,
  getVisibleAdminSidebarGroups,
  getVisiblePublicSidebarGroups,
  parseAdminLocation,
  parsePublicLocation,
  resolveActiveAdminBottomNav,
  resolveActivePublicBottomNav,
} from '../shared/navigation/navigationConfig';
import { resolveServeSurface } from '../shared/security/portalConfig';

interface MockAuthUser {
  id: string;
  email: string;
}

interface MockServiceBehavior {
  tokens?: Record<string, MockAuthUser>;
  rolesByUser?: Record<string, string[]>;
  profilesByUser?: Record<string, { id: string; is_suspended: boolean; deleted_at: string | null }>;
}

function createMockServiceClient(behavior: MockServiceBehavior): SupabaseClient {
  return {
    auth: {
      async getUser(token: string) {
        const user = behavior.tokens?.[token];
        if (!user) {
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        }
        return { data: { user }, error: null };
      },
    },
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const state = { head: false };

      const executeQuery = async () => {
        const userId =
          typeof filters.id === 'string'
            ? filters.id
            : typeof filters.user_id === 'string'
              ? filters.user_id
              : '';

        if (table === 'user_roles') {
          const roles = (behavior.rolesByUser?.[userId] ?? []).map((role) => ({ role }));
          return { data: roles, error: null, count: roles.length };
        }
        if (table === 'profiles') {
          if (state.head) return { data: null, error: null, count: 1 };
          const profile = userId ? behavior.profilesByUser?.[userId] ?? null : { id: 'ok' };
          return { data: profile, error: null, count: profile ? 1 : 0 };
        }
        if (table === 'conversation_participants') {
          return {
            data: [
              { unread_count: 2, is_archived: false },
              { unread_count: 5, is_archived: true },
              { unread_count: 1, is_archived: false },
            ],
            error: null,
            count: 3,
          };
        }
        if (table === 'conversations' || table === 'conversation_messages') {
          if (state.head) return { data: null, error: null, count: 4 };
          return { data: [], error: null, count: 0 };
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
        or() {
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

describe('Mobile Navigation Redesign, RBAC Visibility & New Oversight APIs', () => {
  const originalEnv = { ...process.env };
  let tempDistRoot = '';

  beforeEach(() => {
    process.env = { ...originalEnv };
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

  it('filters public sidebar groups by role without exposing any admin items', () => {
    const allPublicIds = PUBLIC_SIDEBAR_GROUPS.flatMap((g) => g.items.map((i) => i.id));
    expect(allPublicIds).not.toContain('overview');
    expect(allPublicIds).not.toContain('database-rls');
    expect(allPublicIds).not.toContain('fraud-reports');

    const guestGroups = getVisiblePublicSidebarGroups({ isAuthenticated: false, roles: [] });
    const guestIds = guestGroups.flatMap((g) => g.items.map((i) => i.id));
    expect(guestIds).toContain('buy-properties');
    expect(guestIds).toContain('about-rentcam');
    expect(guestIds).not.toContain('my-properties');
    expect(guestIds).not.toContain('agency-dashboard');

    const regularUserIds = getVisiblePublicSidebarGroups({
      isAuthenticated: true,
      roles: ['regular_user'],
    }).flatMap((g) => g.items.map((i) => i.id));
    expect(regularUserIds).toContain('my-dashboard');
    expect(regularUserIds).not.toContain('my-properties');
    expect(regularUserIds).not.toContain('agency-dashboard');

    const ownerIds = getVisiblePublicSidebarGroups({
      isAuthenticated: true,
      roles: ['property_owner'],
    }).flatMap((g) => g.items.map((i) => i.id));
    expect(ownerIds).toContain('my-properties');
    expect(ownerIds).not.toContain('agency-dashboard');

    const agencyIds = getVisiblePublicSidebarGroups({
      isAuthenticated: true,
      roles: ['real_estate_agency'],
    }).flatMap((g) => g.items.map((i) => i.id));
    expect(agencyIds).toContain('my-properties');
    expect(agencyIds).toContain('agency-dashboard');
  });

  it('filters admin sidebar groups strictly by admin and super_admin privileges', () => {
    const allAdminIds = ADMIN_SIDEBAR_GROUPS.flatMap((g) => g.items.map((i) => i.id));
    expect(allAdminIds).not.toContain('buy-properties');
    expect(allAdminIds).not.toContain('guesthouses-stays');

    expect(getVisibleAdminSidebarGroups(['regular_user', 'property_owner'])).toEqual([]);

    const adminIds = getVisibleAdminSidebarGroups(['admin']).flatMap((g) => g.items.map((i) => i.id));
    expect(adminIds).toContain('overview');
    expect(adminIds).toContain('fraud-reports');
    expect(adminIds).toContain('messages-oversight');
    expect(adminIds).not.toContain('database-rls');

    const superAdminIds = getVisibleAdminSidebarGroups(['super_admin']).flatMap((g) =>
      g.items.map((i) => i.id),
    );
    expect(superAdminIds).toContain('database-rls');
    expect(superAdminIds).toContain('security-settings');
  });

  it('round-trips public and admin URL paths and resolves active bottom nav tabs', () => {
    const explorePath = buildPublicPath({
      view: 'explore',
      categorySlug: 'land-buy',
      exploreDisplayMode: 'map',
    });
    expect(explorePath).toBe('/explore?category=land-buy&mode=map');
    expect(parsePublicLocation('/explore', '?category=land-buy&mode=map')).toEqual({
      view: 'explore',
      categorySlug: 'land-buy',
      activeHomeCard: undefined,
      exploreDisplayMode: 'map',
    });

    const infoPath = buildPublicPath({ view: 'info', infoSlug: 'safety' });
    expect(infoPath).toBe('/info/safety');
    expect(parsePublicLocation('/info/safety', '')).toEqual({ view: 'info', infoSlug: 'safety' });

    const ownerAgencyPath = buildPublicPath({
      view: 'owner',
      ownerWorkspace: 'listings',
      agencyFilterOnly: true,
    });
    expect(ownerAgencyPath).toBe('/owner?scope=agency');
    expect(parsePublicLocation('/owner', '?scope=agency')).toEqual({
      view: 'owner',
      ownerWorkspace: undefined,
      agencyFilterOnly: true,
    });

    expect(resolveActivePublicBottomNav({ view: 'home', accountModalOpen: false })).toBe('home');
    expect(resolveActivePublicBottomNav({ view: 'guesthouses', accountModalOpen: false })).toBe('explore');
    expect(resolveActivePublicBottomNav({ view: 'saved', accountModalOpen: false })).toBe('saved');
    expect(resolveActivePublicBottomNav({ view: 'messages', accountModalOpen: false })).toBe('messages');
    expect(resolveActivePublicBottomNav({ view: 'home', accountModalOpen: true })).toBe('account');

    expect(buildAdminPath({ itemId: 'reviews-ratings', section: 'trustSafety', trustSubTab: 'reviews' })).toBe(
      '/admin/reviews',
    );
    expect(parseAdminLocation('/admin/reviews')).toEqual({
      itemId: 'reviews-ratings',
      section: 'trustSafety',
      trustSubTab: 'reviews',
      commSubTab: undefined,
    });
    expect(parseAdminLocation('/admin/rls-governance').section).toBe('rlsGovernance');

    expect(resolveActiveAdminBottomNav('overview', false)).toBe('overview');
    expect(resolveActiveAdminBottomNav('approvals', false)).toBe('listings');
    expect(resolveActiveAdminBottomNav('users', false)).toBe('users');
    expect(resolveActiveAdminBottomNav('reports', false)).toBe('reports');
    expect(resolveActiveAdminBottomNav('analytics', false)).toBe('more');
    expect(resolveActiveAdminBottomNav('overview', true)).toBe('more');
  });

  it('blocks /info public information pages from admin portal deployments while serving them on public portal', async () => {
    expect(resolveServeSurface({ appTarget: 'public', pathname: '/info/about' })).toBe('public');
    expect(resolveServeSurface({ appTarget: 'admin', pathname: '/info/about' })).toBe('not_found');

    tempDistRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rentcam-nav-dist-'));
    fs.mkdirSync(path.join(tempDistRoot, 'public'), { recursive: true });
    fs.mkdirSync(path.join(tempDistRoot, 'admin'), { recursive: true });
    fs.writeFileSync(path.join(tempDistRoot, 'public', 'index.html'), '<html>PUBLIC_OK</html>');
    fs.writeFileSync(path.join(tempDistRoot, 'admin', 'admin.html'), '<html>ADMIN_OK</html>');

    const publicApp = createApiApp({ serviceClientFactory: () => createMockServiceClient({}) });
    mountProductionPortalRoutes(publicApp, { appTarget: 'public', distRoot: tempDistRoot });
    const pubSrv = await startTempServer(publicApp);
    try {
      const res = await fetch(`${pubSrv.baseUrl}/info/privacy`);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('PUBLIC_OK');
    } finally {
      await pubSrv.close();
    }

    const adminApp = createApiApp({ serviceClientFactory: () => createMockServiceClient({}) });
    mountProductionPortalRoutes(adminApp, { appTarget: 'admin', distRoot: tempDistRoot });
    const admSrv = await startTempServer(adminApp);
    try {
      const res = await fetch(`${admSrv.baseUrl}/info/privacy`);
      expect(res.status).toBe(404);
    } finally {
      await admSrv.close();
    }
  });

  it('enforces auth and returns expected payloads on unread-count and admin oversight endpoints', async () => {
    const mockClient = createMockServiceClient({
      tokens: {
        'user-jwt': { id: 'user-1', email: 'user@rentcam.com' },
        'admin-jwt': { id: 'admin-1', email: 'admin@rentcam.com' },
      },
      rolesByUser: {
        'user-1': ['regular_user'],
        'admin-1': ['admin'],
      },
      profilesByUser: {
        'user-1': { id: 'user-1', is_suspended: false, deleted_at: null },
        'admin-1': { id: 'admin-1', is_suspended: false, deleted_at: null },
      },
    });

    const app = createApiApp({ serviceClientFactory: () => mockClient });
    const srv = await startTempServer(app);
    try {
      // Unauthenticated user rejected
      expect((await fetch(`${srv.baseUrl}/api/messages/unread-count`)).status).toBe(401);
      expect((await fetch(`${srv.baseUrl}/api/admin/transactions/viewings`)).status).toBe(401);
      expect((await fetch(`${srv.baseUrl}/api/admin/messages/oversight`)).status).toBe(401);

      // Authenticated user gets real non-archived unread sum (2 + 1 = 3)
      const unreadRes = await fetch(`${srv.baseUrl}/api/messages/unread-count`, {
        headers: { Authorization: 'Bearer user-jwt' },
      });
      expect(unreadRes.status).toBe(200);
      expect(await unreadRes.json()).toEqual({ unreadCount: 3 });

      // Regular user gets 403 on all new admin endpoints
      for (const endpoint of [
        '/api/admin/transactions/viewings',
        '/api/admin/transactions/offers',
        '/api/admin/moderation/history',
        '/api/admin/messages/oversight',
      ]) {
        const res = await fetch(`${srv.baseUrl}${endpoint}`, {
          headers: { Authorization: 'Bearer user-jwt' },
        });
        expect(res.status).toBe(403);
      }

      // Verified admin succeeds on all new oversight endpoints
      const viewingsRes = await fetch(`${srv.baseUrl}/api/admin/transactions/viewings`, {
        headers: { Authorization: 'Bearer admin-jwt' },
      });
      expect(viewingsRes.status).toBe(200);
      expect(await viewingsRes.json()).toEqual({ viewings: [] });

      const offersRes = await fetch(`${srv.baseUrl}/api/admin/transactions/offers`, {
        headers: { Authorization: 'Bearer admin-jwt' },
      });
      expect(offersRes.status).toBe(200);
      expect(await offersRes.json()).toEqual({ offers: [] });

      const historyRes = await fetch(`${srv.baseUrl}/api/admin/moderation/history`, {
        headers: { Authorization: 'Bearer admin-jwt' },
      });
      expect(historyRes.status).toBe(200);
      expect(await historyRes.json()).toEqual({ history: [] });

      const oversightRes = await fetch(`${srv.baseUrl}/api/admin/messages/oversight`, {
        headers: { Authorization: 'Bearer admin-jwt' },
      });
      expect(oversightRes.status).toBe(200);
      expect(await oversightRes.json()).toEqual({
        stats: {
          totalConversations: 4,
          totalMessages: 4,
          reportedMessagesCount: 0,
        },
        recentConversations: [],
        reportedMessages: [],
      });
    } finally {
      await srv.close();
    }
  });
});
