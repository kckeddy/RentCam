# RENTCAM — Final Production Architecture, Operations & Recovery Runbook (Pre-Phase 9)

> **Scope & Status Notice**
> This document defines the validated production architecture for RENTCAM (Phases 1–8) without modifying live DNS, deploying live infrastructure, executing live SQL, or activating Phase 9 payments.
> - **Validated Architecture**: Cloudflare Pages (`rentcam.com` + `admin.rentcam.com`) + Single Dedicated Express API (`api.rentcam.com` on Hetzner CX23) + Existing Supabase (PostgreSQL, Auth, Realtime, Storage).
> - **Verified in Repo**: `APP_TARGET=api`, `ENABLE_BACKGROUND_JOBS`, scheduler/asset-sync concurrency safety, Cloudflare Pages clean `dist/public` and `dist/admin` outputs, `npm run lint`, and 15 automated Vitest suites (113 tests).
> - **Phase 9 Payments**: Explicitly deferred; payment providers remain in readiness/metadata state (`unpaid_phase4` / `sandbox`).

---

## 1. Validated Production Architecture

| Component | Host / Origin | Provider / Runtime | Build / Start Command | Responsibilities & Security Boundary |
|---|---|---|---|---|
| **Public Marketplace** | `https://rentcam.com`, `https://www.rentcam.com` | Cloudflare Pages (`dist/public/`) | `VITE_API_BASE_URL=https://api.rentcam.com npm run build:public` | Public SPA (`index.html`), root-relative `/assets/public-*.js|css`, `/sw-push.js`, `_headers`. Zero admin UI or server secrets. |
| **Admin Portal** | `https://admin.rentcam.com` | Cloudflare Pages (`dist/admin/`) | `VITE_API_BASE_URL=https://api.rentcam.com npm run build:admin` | Isolated Admin SPA (`admin.html` + copied `index.html` for CF Pages SPA fallback), `_headers` (`X-Robots-Tag: noindex, nofollow`, `X-Frame-Options: DENY`), `/sw-push.js`. Zero public UI or server secrets. |
| **Shared API & Scheduler** | `https://api.rentcam.com` | Node 22 + Express (`server.ts`) on Hetzner CX23 behind TLS proxy (Caddy/Nginx) | `NODE_ENV=production APP_TARGET=api ENABLE_BACKGROUND_JOBS=true PORT=3000 npm run start:api` | Serves `/api/*` only (`404` JSON + `noindex` on non-API paths, no frontend bundle required). Validates JWTs, active profiles, RBAC, CORS, geocoding/email/push secrets, startup `marketplace-assets` sync, and 5-minute reminder loop. |
| **Database, Auth, Realtime, Storage** | `https://<project-ref>.supabase.co` | Existing Supabase Project | Migrations `0001`–`0022` (or `RENTCAM_COMPLETE_SCHEMA.sql`) | PostgreSQL + RLS, Auth, Realtime (`notifications`, `conversation_messages`, `conversation_participants`), and 8 Storage buckets (`marketplace-assets`, `property-images`, `property-videos`, `property-documents`, `verification-documents`, `message-attachments`, `avatars`, `agency-assets`). |

### API-Only Backend Verification (`APP_TARGET=api`)
- `shared/security/portalConfig.ts`: `resolvePortalTargetFromEnv('api')` -> `'api'`; `resolveServeSurface` returns `'api'` strictly for `/api` and `/api/*`, and `'not_found'` for every other path (`/`, `/index.html`, `/admin`, `/admin.html`, `/explore`, `/assets/*`).
- `server.ts`: Under `APP_TARGET=api`, `mountProductionPortalRoutes` never mounts static HTML or Vite dev middleware and never checks `dist/public` or `dist/admin`. Non-`/api/*` requests receive HTTP `404` JSON `{ error: 'Not Found' }` with `X-Robots-Tag: noindex, nofollow`.
- `/api/health`: Works standalone without frontend files (`200 { ok: true, appTarget: "api", schemaReady: true }`, or `503` if DB fails).
- CORS & RBAC: Rejects unauthorized origins, `null`, `*`, and non-production loopback origins with `403` when `NODE_ENV=production`. Permits exact `https://rentcam.com`, `https://www.rentcam.com`, `https://admin.rentcam.com`. All `/api/admin/*` routes enforce JWT + non-suspended/non-deleted profile + `admin`/`super_admin` RBAC.

### Cloudflare Pages SPA Routing & Asset Verification
- **Public (`dist/public/`)**: No top-level `404.html` and no looping `/* /index.html 200` `_redirects` rule, so Cloudflare Pages' native SPA fallback serves `dist/public/index.html` with HTTP `200` on `/`, `/explore`, `/guesthouses`, `/reservations`, `/buyer`, `/owner`, `/saved`, `/verification`, `/messages`, `/notifications`, `/support`, `/info/*`, and browser refreshes. Optional Cloudflare Redirect Rule or WAF rule can return `404` on `/admin*` at edge (though zero admin code exists in `dist/public`).
- **Admin (`dist/admin/`)**: `vite.config.ts` copies `admin.html` -> `dist/admin/index.html` and writes `dist/admin/_headers` (`X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`). Visiting `https://admin.rentcam.com/` or refreshing `/admin/overview`, `/admin/listings`, `/admin/users`, etc. resolves `dist/admin/index.html` cleanly with `200`.
- **Asset & Service Worker Paths**: Both HTML entry points load root-relative `/assets/...` JS/CSS bundles and register `/sw-push.js` from root (`/dist/public/sw-push.js` and `/dist/admin/sw-push.js`), ensuring nested routes resolve cleanly.

---

## 2. Background Scheduler & Startup Sync Safety
RENTCAM runs two background mechanisms inside `server.ts` without any paid external queue:
1. **`syncGeneratedVisualAssetsToSupabase` (`server/visualAssetsSync.ts`)**: Runs once on startup and via `POST /api/admin/storage/sync-visual-assets`.
   - Deduplicates concurrent non-forced in-process runs (`activeVisualSyncPromise`).
   - Checks `marketplace-assets` bucket folders first and skips existing files; metadata upserts are idempotent on `asset_key`.
2. **`runScheduledCommunicationTasks` (`server/reminderScheduler.ts`)**: Runs 15 seconds after boot and every 5 minutes (`setInterval(...).unref()`).
   - **Process Toggle (`ENABLE_BACKGROUND_JOBS`)**: Set `ENABLE_BACKGROUND_JOBS=true` on the single active `api.rentcam.com` instance and `ENABLE_BACKGROUND_JOBS=false` on any extra/standby Node process.
   - **In-Process Mutex**: `inFlightSchedulerPromise` prevents overlapping 5-minute ticks or concurrent manual admin triggers from double-executing.
   - **Multi-Instance DB Atomicity**:
     - Step 1 (`admin_announcements`): Atomically transitions `WHERE id = $1 AND status = 'scheduled'` -> `'published'` with `.select('id').maybeSingle()` before dispatching audience alerts.
     - Step 4 (`reservations` overdue holds): Atomically transitions `WHERE id = $1 AND status IN ('pending', 'accepted')` -> `'expired'` with `.select('id').maybeSingle()` before notifying.
     - Steps 2, 3, 4 (expiring holds), 5, 6, 7: Claim slots via `scheduled_reminder_logs.reminder_key` (`UNIQUE` index `23505`) and insert into `notifications` with `(user_id, idempotency_key)` uniqueness.

---

## 3. Supabase Migration Procedure (Pre-Execution Reference)

Inspect existing state first (read-only):
```sql
SELECT
  to_regclass('public.profiles') AS profiles_table,
  to_regclass('public.properties') AS properties_table,
  to_regclass('public.marketplace_visual_assets') AS visual_assets_table,
  to_regclass('public.support_tickets') AS support_tickets_table,
  EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_active_account'
  ) AS has_0022_is_active_account;
```
- **Fresh DB**: Execute `supabase/RENTCAM_COMPLETE_SCHEMA.sql` (migrations `0001`–`0022` in order) after taking a baseline dump.
- **Existing DB (`0001`–`0021` applied)**: Execute pending `supabase/migrations/202612090022_security_audit_hardening.sql` + `NOTIFY pgrst, 'reload schema';`.
- **Supabase Auth URL Configuration**:
  - **Site URL**: `https://rentcam.com`
  - **Redirect URLs**: `https://rentcam.com/**`, `https://www.rentcam.com/**`, `https://admin.rentcam.com/**`, `rentcam://auth/callback`, `rentcam://reset-password`

---

## 4. Supabase Backup & Disaster Recovery Architecture

### What Supabase Automated Backups Include vs. Exclude
| Asset / Layer | Supabase Free ($0) | Supabase Pro ($25/mo) | Excluded Even on Pro/Team |
|---|---|---|---|
| **PostgreSQL Schema, Auth Tables & App Data** | **NO automated backups** (also pauses after 7 days inactivity) | **Daily automated backups** (7-day retention); PITR is optional paid add-on (~$100/mo) | Logical `.sql` download may require direct `pg_dump` when physical backups are active |
| **Supabase Storage Objects** (`property-images`, `property-videos`, `verification-documents`, `property-documents`, `message-attachments`, `avatars`, `agency-assets`, `marketplace-assets`) | **Not backed up** | **Not backed up** (DB metadata `storage.objects` is in Postgres, actual binary blobs are **excluded**) | Object blobs if deleted/corrupted in Storage |
| **Verification & Identity Documents** (`verification-documents`, `property-documents`) | **Not backed up** | **Not backed up** | Binary files + strict PII confidentiality |
| **Secrets, Env Vars & Hosting Config** | **Not backed up** | **Not backed up** | `.env`, Cloudflare Pages settings, Caddyfile, systemd units, VAPID/Resend keys |

### Separate Recovery Procedures & Low-Cost External Backup Strategy

Recommended low-cost offsite target: **Cloudflare R2** (10 GB free/month, zero egress fees, ~$0.015/GB thereafter) or **Backblaze B2** / **Hetzner Storage Box** (~€3.20/mo for 1 TB), encrypted client-side with `age` or `gpg` using a separate offline decryption key.

1. **PostgreSQL Database Recovery**
   - *Preventive*: Nightly cron on CX23 (or GitHub Actions / backup runner) executes `pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges`, encrypts with `age -r <PUBLIC_KEY>`, and uploads to private R2/B2 bucket `rentcam-backups-encrypted/db/` (retention: 14 daily, 8 weekly, 6 monthly; lifecycle auto-expire).
   - *Recovery*: Restore Supabase Pro daily snapshot from Dashboard (or restore latest decrypted `.dump` via `pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$NEW_DB_URL"` onto a fresh branch/project), then run `NOTIFY pgrst, 'reload schema';` and run Section 3 verification queries.
2. **Public & Listing Media Recovery (`property-images`, `property-videos`, `avatars`, `agency-assets`, `marketplace-assets`)**
   - *Preventive*: Nightly incremental sync via S3-compatible Supabase Storage endpoint (or Storage REST/Service Key script) mirroring `property-images`, `property-videos`, `avatars`, `agency-assets` into encrypted R2/B2 archive. Note: `marketplace-assets` is already backed by Git (`src/assets/images/`) and auto-resyncs via `syncGeneratedVisualAssetsToSupabase`.
   - *Recovery*: Re-create missing buckets via `RENTCAM_COMPLETE_SCHEMA.sql`, upload recovered objects preserving exact `storage_path` prefixes (`{property_id}/...`, `{agency_id}/...`), verify DB `property_images.storage_path` matches.
3. **Verification, Identity & Private Transaction Documents (`verification-documents`, `property-documents`, `message-attachments`)**
   - *Security Constraints*: Contains sensitive Cameroon CNI/passport scans, NIU/tax records, RCCM certificates, land titles, and private message attachments.
     - **Encryption at Rest**: Always encrypt files client-side (`age` asymmetric key where only the offline recovery key can decrypt; backup server only holds the **public** encryption key!).
     - **Access Control**: Dedicated scoped R2/B2 API token with write/list permission only on `rentcam-backups-encrypted/sensitive-docs/` (no delete permission from the CX23 server—prevents ransomware/compromise wipe using R2 Object Lock / B2 Bucket Lock or write-only credentials!).
     - **Retention**: Mirror active retention + 30-day soft-delete window; purge expired verification docs per platform compliance policy.
   - *Recovery*: Retrieve encrypted archive from R2/B2, decrypt offline on trusted operator workstation, verify checksums against `identity_verifications` / `agency_verifications` / `property_verification_requests`, and restore via `service_role` upload to original private bucket paths (`public = FALSE`).
4. **Environment Variables & Hosting Configuration**
   - *Preventive*: Store canonical secrets (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `RESEND_API_KEY`, `VAPID_PRIVATE_KEY`, backup decryption private key) in a team password manager / encrypted KeePassXC vault offline; store non-secret templates (`Caddyfile`, systemd unit, Cloudflare `_headers` rules) in Git.
   - *Recovery*: Re-provision CX23 VM or Cloudflare Pages project, inject env secrets from vault, re-run `npm ci && npm run start:api`.

---

## 5. Hetzner CX23 Sizing, Reliability & Hardening (`api.rentcam.com`)

### Measured Repository & Runtime Footprint
- **Repository sizes on disk**: `src/` = **13 MB** (~12 MB images), `supabase/` = **695 KB**, `public/` = **1.5 KB**, `node_modules` (full dev+runtime) = **228 MB** (~100 MB runtime-only; built `dist/public` + `dist/admin` are NOT hosted on `api.rentcam.com`).
- **Node (`APP_TARGET=api`) Estimated Footprint**:
  - Idle Node + `tsx` RSS: **~95–140 MB RAM** (Vite is NOT loaded in `APP_TARGET=api`).
  - Peak workload spikes (`15mb` JSON document/attachment upload routes, startup `marketplace-assets` 13-image check, 5-minute scheduler sweep): **+40–100 MB transient RAM**.
  - Reverse proxy (Caddy/Nginx TLS): **~25–40 MB RAM**.
  - **Total estimated active RAM**: **~200–350 MB** out of **4,096 MB (4 GB)** on **Hetzner CX23** (2 vCPU, 4 GB RAM, 40 GB NVMe SSD, 20 TB EU traffic, ~€5.49–€5.99/mo + VAT).
- **Verdict**: **Hetzner CX23 is adequate for launch and initial Phase 9 scale**, with >3.5 GB free RAM and 20 TB bandwidth. (Add a 2 GB Linux swap file as an OOM safety net.)

### Production Host Hardening Checklist (`api.rentcam.com`)
1. **TLS & Reverse Proxy (Caddy or Nginx)**:
   - Run Express on `127.0.0.1:3000` (or bind `PORT=3000` behind firewall blocking external port 3000) and terminate HTTPS (`TLS 1.2+`) via Caddy (`reverse_proxy 127.0.0.1:3000`) with automatic Let's Encrypt certs, **or** Cloudflare Full (Strict) SSL with Cloudflare Origin CA cert on CX23.
2. **Firewall & SSH**:
   - Hetzner Cloud Firewall + UFW: Allow **only** TCP `443` (HTTPS, optionally `80` for ACME/redirect) and SSH `22` (key-only authentication, `PasswordAuthentication no`, restrict SSH to admin IP/VPN where possible). Never expose port `3000` publicly.
3. **Process Supervision & Restarts (`systemd` or `pm2`)**:
   - Configure `systemd` service (`rentcam-api.service`) running as non-root user `rentcam` with `Restart=always`, `RestartSec=5`, `NODE_ENV=production`, `APP_TARGET=api`, `ENABLE_BACKGROUND_JOBS=true`, `EnvironmentFile=/etc/rentcam/api.env` (`chmod 600`).
4. **Monitoring, Disk & Logs**:
   - Configure free external health monitoring (UptimeRobot / Better Stack / Cloudflare Health Check) polling `https://api.rentcam.com/api/health` every 1–5 minutes expecting HTTP `200` and `"schemaReady":true`.
   - Configure `journald` size cap (`SystemMaxUse=500M` in `/etc/systemd/journald.conf`) + disk alert at >75% of 40 GB SSD.
5. **Fast Rollback Procedure**:
   - Keep tagged release directories (`/opt/rentcam/releases/<git-sha>`) with a symlink `/opt/rentcam/current`; rollback is `ln -sfn /opt/rentcam/releases/<prev-sha> /opt/rentcam/current && sudo systemctl restart rentcam-api`. Roll back Cloudflare Pages in 1 click via **Deployments -> Rollback to this deployment**.

---

## 6. Deployment Steps (Execute Only When Ready to Launch)

### A. Shared Backend (`https://api.rentcam.com` on Hetzner CX23)
1. Provision CX23 (Ubuntu 24.04 LTS, Falkenstein/Nuremberg/Helsinki), install Node 22 LTS + Caddy, create non-root `rentcam` user.
2. Clone repo, install dependencies (`npm ci`), create `/etc/rentcam/api.env` (`chmod 600`) with:
   - `NODE_ENV=production`, `PORT=3000`, `APP_TARGET=api`, `ENABLE_BACKGROUND_JOBS=true`
   - `PUBLIC_APP_URL=https://rentcam.com`, `ADMIN_APP_URL=https://admin.rentcam.com`, `ADMIN_HOSTNAMES=admin.rentcam.com`
   - `ALLOWED_ORIGINS=https://rentcam.com,https://www.rentcam.com,https://admin.rentcam.com`
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus optional `RESEND_API_KEY`, `VAPID_*`, `GEOCODER_PROVIDER=nominatim`.
3. Configure Caddy (`api.rentcam.com -> reverse_proxy 127.0.0.1:3000`) and `systemd` unit running `npm run start:api`.
4. Point DNS `A` record for `api.rentcam.com` to CX23 IPv4 and verify `GET https://api.rentcam.com/api/health` returns `200`.

### B. Public Marketplace (`https://rentcam.com`, `https://www.rentcam.com` on Cloudflare Pages)
1. Create Cloudflare Pages project `rentcam-public`.
2. Build command: `npm run build:public` · Output directory: `dist/public`.
3. Build environment variables (both Production & Preview):
   - `VITE_API_BASE_URL=https://api.rentcam.com`
   - `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<anon-key>`
4. Attach custom domains `rentcam.com` & `www.rentcam.com` in Cloudflare Pages (and optionally configure a Redirect Rule redirecting `www.rentcam.com` -> `https://rentcam.com`).

### C. Admin Portal (`https://admin.rentcam.com` on Cloudflare Pages)
1. Create separate Cloudflare Pages project `rentcam-admin`.
2. Build command: `npm run build:admin` · Output directory: `dist/admin`.
3. Build environment variables:
   - `VITE_API_BASE_URL=https://api.rentcam.com`
   - `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<anon-key>`
   - **Never** add `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, or `VAPID_PRIVATE_KEY` to Cloudflare Pages env vars.
4. Attach custom domain `admin.rentcam.com`; optionally add Cloudflare Zero Trust Access policy (free up to 50 users) in front of `admin.rentcam.com` for an extra perimeter layer.

---

## 7. Services Cost Matrix, Remaining Blockers & Pre-Launch Test Sequence

### Cost & Plan Assessment
| Service | Tier | Cost / Month | Necessary vs Optional | Why |
|---|---|---|---|---|
| **Cloudflare Pages + DNS** (2 projects) | Free | **$0** | Necessary | Unlimited bandwidth for static `dist/public` & `dist/admin`, edge TLS, `_headers` support. |
| **Hetzner Cloud CX23** (`api.rentcam.com`) | Entry VM | **~€5.49–€5.99 (~$6–$6.50)** | Necessary | Dedicated Express backend (`APP_TARGET=api`), zero cold starts, 4 GB RAM, 20 TB bandwidth. |
| **Supabase** | **Pro** (launch) / Free (dev only) | **$25** (Pro) / $0 (Free) | **Pro strongly recommended for production** | Free pauses after 7 days inactivity, has 500 MB DB / 1 GB Storage caps, and **zero automated backups**. Pro removes auto-pause and adds 8 GB DB, 100 GB Storage, daily DB backups. |
| **Offsite Encrypted Backups** (Cloudflare R2 / Hetzner Storage Box) | Free / Entry | **$0 – €3.20** | **Necessary** | Supabase backups exclude Storage objects (`verification-documents`, `property-images`, etc.). |
| **Resend** (Email) | Free -> Pro | **$0** (3,000/mo free) -> $20 | Optional at day 0 | In-app notifications & messaging work without it; free tier covers early launch email alerts. |
| **Redis / Managed Queue / Mapbox** | N/A | **$0** | Optional / Not needed | Built-in single-flight + Postgres atomic claims + Nominatim/OSM cover Phases 1–8 cleanly. |
| **Estimated Launch Total** | | **~$31–$35/mo** *(with Supabase Pro)* or **~$6–$7/mo** *(if temporarily testing on Supabase Free—not recommended for real user data)* | | |

### Remaining Blockers Before Going Live
1. Provision live Supabase Pro project (or verify existing live DB state) and run migrations `0001`–`0022` (or `RENTCAM_COMPLETE_SCHEMA.sql`).
2. Configure Supabase Auth Site URL (`https://rentcam.com`) and Redirect URLs (`rentcam.com`, `www.rentcam.com`, `admin.rentcam.com`).
3. Provision Hetzner CX23 + Cloudflare Pages projects + DNS records (`rentcam.com`, `www.rentcam.com`, `admin.rentcam.com`, `api.rentcam.com`) + HTTPS.
4. Set production env secrets on CX23 (`/etc/rentcam/api.env`) and public `VITE_*` vars on Cloudflare Pages, and configure automated encrypted backups (DB + Storage buckets).
5. Bootstrap the first `super_admin` user and execute full pre-launch smoke tests + backup restore drill.

### Pre-Launch Smoke & Failure-Recovery Test Sequence
1. Verify `GET https://api.rentcam.com/api/health` returns `200` (`appTarget: "api"`, `schemaReady: true`), and `https://api.rentcam.com/` + `/admin` return `404` JSON (never HTML).
2. Verify CORS rejects `https://unauthorized.example` (`403`) and accepts `https://rentcam.com`, `https://www.rentcam.com`, `https://admin.rentcam.com`.
3. Verify `https://rentcam.com` loads `/`, `/explore`, `/guesthouses`, `/info/about` with clean browser refresh (`200`), zero console/asset errors, `/sw-push.js` loads (`200`), and zero admin UI exists.
4. Verify `https://admin.rentcam.com` loads `/` and `/admin/overview` + `/admin/listings` on browser refresh (`200`), returns `X-Robots-Tag: noindex, nofollow`, rejects non-admin login with `403`, and admits `super_admin` (`200`).
5. Run end-to-end E2E smoke test: sign up -> verify email redirect -> create listing & upload photo (`property-images`) -> admin approves -> verify map & search -> create reservation hold -> send message + private attachment (`message-attachments`) -> test Realtime badge + email log.
6. Run backup & restore drill: verify automated encrypted `pg_dump` + Storage sync to R2/B2 and restore DB dump onto a temporary staging database before admitting live users.
