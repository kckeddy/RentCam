# RENTCAM Deployment Architecture & Pre-Phase 9 Operations Guide

## 1. Portal Separation Overview

RENTCAM operates two independent frontend web applications backed by a single shared Express + Supabase backend:

| Surface | Entry HTML | Frontend Root | Build Output | Start Script | Production URL |
|---|---|---|---|---|---|
| **Public Marketplace** | `index.html` | `src/main.tsx` (`src/App.tsx`) | `dist/public/` (`index.html`, `_headers`, `sw-push.js`) | `npm run start:public` (`APP_TARGET=public`) or Cloudflare Pages | `https://rentcam.com` (+ `www.rentcam.com`) |
| **Administration Portal** | `admin.html` (+ copied `index.html` for CF Pages SPA) | `src/admin/main.tsx` (`src/admin/AdminApp.tsx`) | `dist/admin/` (`admin.html`, `index.html`, `_headers`, `sw-push.js`) | `npm run start:admin` (`APP_TARGET=admin`) or Cloudflare Pages | `https://admin.rentcam.com` |
| **Dedicated Backend API** | None (API-only JSON) | N/A | None required | `npm run start:api` (`APP_TARGET=api`) | `https://api.rentcam.com` |
| **Unified Dev / Staging** | Both | Both (host/path switched) | `dist/` | `npm run dev` / `npm run start` (`APP_TARGET=dual`) | Local preview (`localhost:3000`) |

### Security Boundaries Between Portals
- `npm run build:public` compiles **only** `index.html` into `dist/public/`. Administrator UI modules (`AdminConsole`, `AdminTrustSafetyPanel`, `AdminCommunicationPanel`, `AdminApp`, `admin.html`) are excluded from the public bundle.
- `npm run build:admin` compiles **only** `admin.html` into `dist/admin/`, copies `admin.html` to `dist/admin/index.html` for Cloudflare Pages SPA root/nested refreshes, and emits `dist/admin/_headers` with `X-Robots-Tag: noindex, nofollow`. Public marketplace screens (`MarketplacePortal`, `BuyerDashboard`, `OwnerDashboard`, `GuesthouseMarketplace`, `PublicAccountModal`) are excluded from the admin bundle.
- When `APP_TARGET=api`, `server.ts` serves `/api/*` routes only without requiring `dist/public` or `dist/admin` and returns HTTP `404` JSON `{ error: 'Not Found' }` with `X-Robots-Tag: noindex, nofollow` on every non-API path.
- When `APP_TARGET=public`, `server.ts` enforces HTTP `404` on `/admin`, `/admin/*`, `/admin.html`, and `/src/admin/*` before static file serving or SPA fallback.
- When `APP_TARGET=admin`, `server.ts` adds `X-Robots-Tag: noindex, nofollow` and enforces HTTP `404` on public marketplace routes (`/explore`, `/guesthouses`, `/reservations`, `/buyer`, `/owner`, `/saved`, `/verification`, `/messages`, `/notifications`, `/support`, `/info`, `/index.html`, `/src/app.tsx`, `/src/main.tsx`).
- Every `/api/admin/*` route enforces server-side JWT verification (`requireAuthenticatedUser`), active non-suspended/non-deleted profile validation, and `admin` / `super_admin` RBAC checks (`requireAdmin` / `requireSuperAdmin`).

---

## 2. Independent Build & Runtime Commands

```bash
# 1. Build independent frontend bundles (Cloudflare Pages)
VITE_API_BASE_URL=https://api.rentcam.com npm run build:public    # Outputs dist/public/
VITE_API_BASE_URL=https://api.rentcam.com npm run build:admin     # Outputs dist/admin/

# 2. Typecheck & automated verification
npm run lint
npm test

# 3. Run dedicated backend API or single-portal services
NODE_ENV=production APP_TARGET=api ENABLE_BACKGROUND_JOBS=true PORT=3000 npm run start:api
NODE_ENV=production APP_TARGET=public PORT=3000 npm run start:public
NODE_ENV=production APP_TARGET=admin  PORT=3001 npm run start:admin
```

If frontend portals are hosted on Cloudflare Pages and the API runs on `https://api.rentcam.com`, set `VITE_API_BASE_URL=https://api.rentcam.com` at Vite build time so `src/lib/api.ts` rewrites `/api/*` requests to the shared API server. Leave `VITE_API_BASE_URL` blank when each deployment serves `/api/*` from the same origin or reverse proxy.

---

## 3. Exact Production Environment Variables

| Variable | Scope | Required | Example Production Value | Purpose |
|---|---|---|---|---|
| `NODE_ENV` | Server | Yes | `production` | Enables production static serving, strict CORS (disables localhost bypass), and sanitized error responses. |
| `PORT` | Server | Yes | `3000` | Listening HTTP port (`server.ts` binds `0.0.0.0:$PORT`). |
| `APP_TARGET` | Server | Yes | `api` (or `public` / `admin`) | `api` serves `/api/*` only; `public`/`admin` lock frontend surfaces (`dual` only for local dev/preview). |
| `ENABLE_BACKGROUND_JOBS` | Server | Recommended | `true` (one primary API instance only; `false` on standbys) | Controls startup `syncGeneratedVisualAssetsToSupabase` and the 5-minute `runScheduledCommunicationTasks` loop. |
| `PUBLIC_APP_URL` | Server | Yes | `https://rentcam.com` | Canonical origin of the public marketplace; added to CORS allowlist and verification/email links. |
| `ADMIN_APP_URL` | Server | Yes | `https://admin.rentcam.com` | Canonical origin of the admin portal; added to CORS allowlist. |
| `ADMIN_HOSTNAMES` | Server | Yes | `admin.rentcam.com` | Hostnames treated as admin surface when host-based routing or dual staging is active. Do not include `admin.rentcam.cm` unless explicitly owned and routed. |
| `ALLOWED_ORIGINS` | Server | Yes | `https://rentcam.com,https://www.rentcam.com,https://admin.rentcam.com` | Comma-separated exact HTTP/HTTPS origin allowlist enforced by CORS middleware (`403` otherwise). |
| `VITE_API_BASE_URL` | Frontend Build | Optional | `https://api.rentcam.com` (or empty if same-origin proxy) | Base origin prepended to `/api/*` fetch requests by `src/lib/api.ts`. |
| `VITE_SUPABASE_URL` | Frontend Build | Yes | `https://<project-ref>.supabase.co` | Public Supabase project URL for browser auth & Realtime. |
| `VITE_SUPABASE_ANON_KEY` | Frontend Build | Yes | `<supabase-anon-key>` | Public Supabase anon key (safe for browser; enforces PostgreSQL RLS). |
| `SUPABASE_URL` | Server Only | Yes | `https://<project-ref>.supabase.co` | Server Supabase URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server Only | Yes | `<service-role-secret>` | Server-only elevated key. **NEVER** prefix with `VITE_` or include in frontend builds. |
| `RESEND_API_KEY` | Server Only | Optional | `<resend-api-key>` | Phase 8 transactional email delivery provider key. |
| `EMAIL_FROM_ADDRESS` | Server Only | Optional | `RENTCAM <noreply@rentcam.com>` | Verified sender identity for notification emails. |
| `EMAIL_REPLY_TO` | Server Only | Optional | `support@rentcam.com` | Reply-to header for notification emails. |
| `VAPID_PUBLIC_KEY` | Server Only | Optional | `<vapid-public-key>` | Browser Web Push VAPID public key. |
| `VAPID_PRIVATE_KEY` | Server Only | Optional | `<vapid-private-key>` | Browser Web Push VAPID private key (server only). |
| `VAPID_SUBJECT` | Server Only | Optional | `mailto:support@rentcam.com` | Contact URI for Web Push VAPID claims. |

---

## 4. Required External Infrastructure (Not Configured Inside This Repository)

DNS records, TLS certificates, hosting bindings, and Supabase dashboard URL settings cannot be verified from source files alone and must be provisioned in your DNS registrar and Supabase project dashboard before launch:

### A. DNS Records Required (To Be Configured in Registrar / Cloudflare)
| Hostname | Target Type | Purpose | Repository Status |
|---|---|---|---|
| `rentcam.com` | `A` / `ALIAS` / `ANAME` | Routes apex domain to public hosting / load balancer | **Not yet configured externally** |
| `www.rentcam.com` | `CNAME` -> `rentcam.com` (or hosting target) | Redirects `www` traffic to canonical public marketplace | **Not yet configured externally** |
| `admin.rentcam.com` | `CNAME` / `A` | Routes dedicated admin subdomain to admin deployment (`APP_TARGET=admin`) | **Not yet configured externally** |
| `api.rentcam.com` *(optional)* | `CNAME` / `A` | Shared backend origin if portals are edge-hosted separately | **Not yet configured externally** |

### B. Supabase Authentication URL Configuration (Dashboard -> Authentication -> URL Configuration)
- **Site URL**: `https://rentcam.com`
- **Additional Redirect URLs**:
  - `https://rentcam.com/**`
  - `https://www.rentcam.com/**`
  - `https://admin.rentcam.com/**`

### C. Database Migration Prerequisite
Apply migrations `0001` through `0022` (or execute the regenerated `supabase/RENTCAM_COMPLETE_SCHEMA.sql`) against the live Supabase PostgreSQL instance. Migration `202612090022_security_audit_hardening.sql` adds:
- Active non-suspended/non-deleted account checks across all RLS role helpers (`is_active_account`, `is_admin`, `is_super_admin`, `has_role`, `is_agency_member`, `is_agency_admin`, `is_conversation_participant`).
- `service_role`-only execution restrictions on atomic reservation/offer RPCs (`create_reservation_atomic`, `transition_reservation_status`, `expire_stale_reservation_holds`, `submit_or_respond_offer_atomic`).
- UUID path guards for `agency-assets` storage, support ticket immutable column triggers, and tightened `WITH CHECK` policies.

---

## 5. Health Check, Monitoring, Backup & Recovery

- **Health Check Endpoint**: `GET /api/health` returns JSON `{ ok, phase, launchMarket: "CM", defaultCurrency: "XAF", appTarget, supabaseClientConfigured, supabaseAdminConfigured, schemaReady }`. On database connectivity failure, it returns HTTP `503` with `{ ok: false, schemaReady: false, error: "Database connectivity check failed." }` without exposing secrets or stack traces.
- **Database Backups & Point-in-Time Recovery (PITR)**:
  - Enable Supabase daily automated backups (and PITR on Pro/Team plans before Phase 9 live financial transactions).
  - Test restoring a snapshot to a staging branch prior to enabling mobile money or card payment webhooks in Phase 9.
- **Server Startup / Graceful Operations**:
  - `server.ts` logs startup configuration warnings in production if `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or CORS origin env vars are missing.
  - Background timers (`syncGeneratedVisualAssetsToSupabase` and `runScheduledCommunicationTasks`) use `.unref()` and catch errors cleanly so transient database errors do not crash the HTTP server.
