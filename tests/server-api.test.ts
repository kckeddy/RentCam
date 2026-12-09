import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  const app = createApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Express API Authentication & Localization Endpoints', () => {
  it('returns health check with Cameroon XAF defaults and no secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.launchMarket).toBe('CM');
    expect(body.defaultCurrency).toBe('XAF');
    expect(JSON.stringify(body)).not.toContain('SERVICE_ROLE');
  });

  it('returns Cameroon regions and cities from /api/locations/cameroon', async () => {
    const res = await fetch(`${baseUrl}/api/locations/cameroon`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.regions).toHaveLength(10);
    expect(body.cities.length).toBeGreaterThanOrEqual(12);
  });

  it('rejects unauthenticated requests to protected user and admin routes with 401', async () => {
    const protectedEndpoints = [
      { method: 'GET', path: '/api/auth/me' },
      { method: 'GET', path: '/api/admin/overview' },
      { method: 'GET', path: '/api/admin/users' },
      { method: 'GET', path: '/api/admin/agencies' },
      { method: 'GET', path: '/api/admin/audit-logs' },
      { method: 'POST', path: '/api/admin/roles/assign' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, { method: ep.method });
      expect(res.status).toBe(401);
    }
  });

  it('serves the idempotent complete schema SQL and detects missing schema cache errors', async () => {
    const { isMissingSchemaTableError } = await import('../server/schemaUtils');
    expect(
      isMissingSchemaTableError({
        code: 'PGRST205',
        message: "Could not find the table 'public.profiles' in the schema cache",
      }),
    ).toBe(true);
    expect(isMissingSchemaTableError({ message: 'Invalid credentials' })).toBe(false);

    const res = await fetch(`${baseUrl}/api/schema/setup-sql`);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('CREATE TABLE IF NOT EXISTS public.profiles');
    expect(text).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it('exposes /api/marketplace/visual-assets and guards /api/admin/storage/sync-visual-assets with 401', async () => {
    const assetsRes = await fetch(`${baseUrl}/api/marketplace/visual-assets`);
    expect(assetsRes.status).toBe(200);
    const assetsBody = await assetsRes.json();
    expect(assetsBody.bucket).toBe('marketplace-assets');
    expect(Array.isArray(assetsBody.assets)).toBe(true);

    const syncRes = await fetch(`${baseUrl}/api/admin/storage/sync-visual-assets`, { method: 'POST' });
    expect(syncRes.status).toBe(401);
  });
});
