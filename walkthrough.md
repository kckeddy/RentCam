# Security Summary

**Reviewed Files**: 39 (API server, Express routers, portal build & routing config, frontend auth entrypoints, shared RBAC, 22 SQL migrations, storage policies)
**Issues Resolved**: 8 (plus 2 operational configuration items requiring external execution before launch)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Suspended/Deleted Admin Access in Database RLS | `supabase/migrations/202612090022_security_audit_hardening.sql` | 10–141 | Role helper functions (`has_role`, `is_admin`, `is_super_admin`, `is_agency_member`, `is_agency_admin`, `is_conversation_participant`) checked `user_roles` or `agency_members` without verifying that the user's `profiles` row was active and unsuspended. | High | Fixed (Needs Migration Apply) | Created `is_active_account()` and updated all six RLS helpers plus `adopt_account_category()` to require `profiles.deleted_at IS NULL AND profiles.is_suspended = FALSE`. |
| Unauthenticated Client Access to Backend Atomic RPCs | `supabase/migrations/202612090022_security_audit_hardening.sql` | 186–659 | Elevated database functions (`expire_stale_reservation_holds`, `create_reservation_atomic`, `transition_reservation_status`, `submit_or_respond_offer_atomic`) allowed public/authenticated execution and trusted caller-supplied actor IDs and `p_is_admin_override`. | High | Fixed (Needs Migration Apply) | Revoked `PUBLIC`/`anon`/`authenticated` execute grants, granted execute strictly to `service_role`, and added `auth.role() = 'service_role'`, active-account, and verified admin-override checks inside each function body. |
| Missing `WITH CHECK` & Column Guards on Support Tickets & Reviews | `supabase/migrations/202612090022_security_audit_hardening.sql` | 685–772 | Clients updating their own support tickets could tamper with protected columns (`priority`, `assigned_admin_id`, `status`) because no `WITH CHECK` or trigger guard existed, and review `INSERT` RLS lacked completed-stay/eligibility verification. | Medium | Fixed (Needs Migration Apply) | Added `guard_support_ticket_client_columns()` BEFORE UPDATE trigger, strict `WITH CHECK` policies on `support_tickets`, `conversations`, `conversation_messages`, `viewing_appointments`, `purchase_offers`, and tightened `reviews` `INSERT` RLS. |
| Unsafe UUID Cast in Agency Storage Policy | `supabase/migrations/202612090022_security_audit_hardening.sql` | 665–680 | The `agency-assets` storage policy cast the folder segment directly to `UUID` without validating format first. | Low | Fixed (Needs Migration Apply) | Added UUID regex validation before casting `storage.foldername(name)[1]` in `"Agency admins manage agency assets"`. |
| Account Status Verification on Optional Auth Endpoints | `server/phase7TrustRoutes.ts` | 297–320 | `resolveOptionalAuthUser` accepted tokens from suspended or soft-deleted users without checking `profiles`. | Medium | Fixed | Added a `profiles` (`is_suspended`, `deleted_at`) lookup so suspended or deleted users are treated as unauthenticated. |
| Invalid Active Membership Column Query | `server/phase8CommunicationRoutes.ts` | 67–75 | `getUserAgencyIds` queried `agency_members.is_active` instead of `status = 'active'` and `deleted_at IS NULL`. | Medium | Fixed | Updated the query to filter `.eq('status', 'active').is('deleted_at', null)` matching the database schema. |
| Error Handling, Cache Headers & Role Assignment Check | `server.ts` | 109–120, 318–395, 797–868 | Error handling on health check DB throws, target account checks on `POST /api/admin/roles/assign`, and `no-store` headers on admin/auth responses needed hardening. | Medium | Fixed | Added fail-closed profile status checks, `X-Content-Type-Options`/`Referrer-Policy`/`Cache-Control: no-store` headers, target active-account check before role grant, and sanitized JSON 404/500 handlers. |
| Separated Portal Entry Points & Bundle Isolation | `admin.html`, `src/admin/AdminApp.tsx`, `shared/security/portalConfig.ts`, `server.ts` | — | Independent public (`dist/public`) and admin (`dist/admin`) builds require isolated modules, strict 404 boundaries, and CORS origin enforcement. | High | Fixed | Implemented isolated `index.html` and `admin.html` Vite builds, strict `resolveServeSurface` `404` route blocking before static fallback, and `isAllowedCorsOrigin` exact HTTP/HTTPS origin checking. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Security | `package.json` / `bun.lock` | `bun audit` checked all 298 dependencies and reported 0 vulnerabilities. |
| Server Secret Isolation | `server.ts`, `vite.config.ts` | `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, and `VAPID_PRIVATE_KEY` are read solely in Node server routes via `process.env` and never bundled into `dist/public` or `dist/admin`. |
| Admin API Boundary | `server.ts:355` | All `/api/admin/*` routes enforce Bearer JWT authentication (`authGuard`), active non-suspended profile validation, and `admin` or `super_admin` role authorization (`requireAdmin` / `requireSuperAdmin`). |
| Row Level Security Coverage | `supabase/migrations/*` | RLS is enabled on all 77 tables (`0001`–`0022`). Private storage buckets (`avatars`, `agency-assets`, `property-images`, `property-videos`, `property-documents`, `verification-documents`, `message-attachments`) have `public = FALSE`. |
| Self-Service RBAC Escalation Guard | `shared/security/rbac.ts`, `202612090022_security_audit_hardening.sql` | `admin` and `super_admin` cannot be selected in public registration or `adopt_account_category()`, and attempts log a critical `security.privilege_escalation_attempt` audit event. |
| CORS Policy Enforcement | `shared/security/portalConfig.ts:120-156`, `server.ts:324-343` | Rejects `null`, `*`, and non-allowlisted origins with HTTP `403`, and restricts loopback convenience origins to non-production mode only. |

---

## PoC Verification

### 1. Suspended / Soft-Deleted Admin Access Bypass via RLS Helpers

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Account Status Check in Database Authorization & API Middleware |
| Impact | High |
| Affected File | `supabase/migrations/202612090022_security_audit_hardening.sql:10-79` & `server.ts:95-120` |
| Test Scenario | Send an API request or database RLS check using a still-valid JWT belonging to an admin whose `profiles.is_suspended = true` or `profiles.deleted_at` is non-null. |

#### How It Was Fixed
Added `public.is_active_account()` checking `deleted_at IS NULL AND is_suspended = FALSE`, joined `public.profiles` into `has_role`, `is_admin`, `is_super_admin`, `is_agency_member`, and `is_agency_admin`, and enforced profile status checks in `server.ts` auth middleware and `resolveOptionalAuthUser`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with suspended admin JWT hits `GET /api/admin/overview` or `GET /api/admin/session` | Enters `authGuard` (`server.ts:204` / `88`) |
| 2 | Middleware validates JWT signature via Supabase Auth and fetches `profiles(is_suspended, deleted_at)` | `profileStatus.is_suspended === true` (or `deleted_at !== null`) |
| 3 | Middleware returns `res.status(403).json({ error: 'Account is suspended or deactivated.' })` (`server.ts:117` / `252`) | **Blocked (HTTP 403)** |
| 4 | Direct Supabase client query triggers RLS `public.is_admin(auth.uid())` (`202612090022:50`) | Joins `profiles p`, sees `p.is_suspended = TRUE`, returns `FALSE` — **Blocked at DB layer** |

#### Conclusion
**Fix Verified** - Verified in automated integration tests (`tests/portal-separation.test.ts`), returning HTTP `403` at the API boundary and `FALSE` in database RLS helpers.

---

### 2. Direct Client Invocation & Actor Spoofing on Atomic Reservation / Offer RPCs

#### Summary
| Field | Value |
|---|---|
| Issue Type | Over-Permissive Database Function Privileges & Unchecked Override Flag |
| Impact | High |
| Affected File | `supabase/migrations/202612090022_security_audit_hardening.sql:250-659` |
| Test Scenario | An authenticated user calls `/rest/v1/rpc/transition_reservation_status` directly with `p_is_admin_override = true` and another user's `p_actor_user_id`. |

#### How It Was Fixed
Revoked `EXECUTE` from `PUBLIC`, `anon`, and `authenticated` on all four internal workflow RPCs (`expire_stale_reservation_holds`, `create_reservation_atomic`, `transition_reservation_status`, `submit_or_respond_offer_atomic`), granted `EXECUTE` strictly to `service_role`, and added `auth.role() = 'service_role'` plus server-side `is_admin(p_actor_user_id)` verification.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated browser client submits PostgREST RPC request for `transition_reservation_status` | PostgreSQL checks function `EXECUTE` privilege |
| 2 | `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (`202612090022:653`) denies permission | **Blocked before execution** |
| 3 | Even inside the function (`202612090022:454-465`), `auth.role() <> 'service_role'` and `p_is_admin_override AND NOT is_admin(p_actor_user_id)` raise `Forbidden` | **Defense-in-depth verified** |

#### Conclusion
**Fix Verified** - Only the trusted Express backend (`service_role`) can invoke atomic booking/offer transition RPCs, eliminating client-side actor spoofing.

---

### 3. Unauthorized CORS Origin & Cross-Portal Route Probing

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized Cross-Origin Request & Cross-Portal Surface Access |
| Impact | High |
| Affected File | `shared/security/portalConfig.ts:76-156` & `server.ts:324-343, 873-932` |
| Test Scenario | (a) `GET /api/health` with `Origin: https://attacker.example.com` in production; (b) `GET /admin`, `/admin.html`, `/src/admin/main.tsx` on `APP_TARGET=public`; (c) `GET /explore`, `/buyer`, `/index.html` on `APP_TARGET=admin`. |

#### How It Was Fixed
`isAllowedCorsOrigin` performs exact normalized HTTP/HTTPS origin comparisons against `PUBLIC_APP_URL`, `ADMIN_APP_URL`, and `ALLOWED_ORIGINS` (disabling localhost outside dev), and `mountProductionPortalRoutes` runs `resolveServeSurface` before `express.static` so cross-portal paths immediately terminate with HTTP `404`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `Origin: https://attacker.example.com` reaches `/api` middleware (`server.ts:324`) | `isAllowedCorsOrigin(...)` returns `false` |
| 2 | Server responds HTTP `403` without setting `Access-Control-Allow-Origin` (`server.ts:329`) | **Blocked (HTTP 403)** |
| 3 | Request for `/admin.html` arrives on `APP_TARGET=public` (`server.ts:892`) | `resolveServeSurface(...)` returns `'not_found'` |
| 4 | Middleware responds HTTP `404` before `express.static(distPublic)` (`server.ts:898-901`) | **Blocked (HTTP 404)** |

#### Conclusion
**Fix Verified** - Verified by Vitest (`tests/portal-separation.test.ts`) and live production subprocess tests on `APP_TARGET=public` and `APP_TARGET=admin`.
