# RENTCAM — Phase 2 Marketplace & Foundation

**Tagline:** Find. Rent. Stay. Buy.  
**Launch Market:** Cameroon (`CM`, `XAF`, `+237`, English & French)

## Repository Structure

- `mobile/` — React Native + Expo + TypeScript + Expo Router mobile application (Phase 1 onboarding/auth/profile + Phase 2 Home, Explore, Saved, Messages, Property Details, Submit Listing, and Location/GPS selector).
- `supabase/` — Versioned PostgreSQL migrations (`0001`–`0008`), RLS policies, moderation/profile security triggers, Cameroon cities & neighbourhoods seed data, Storage bucket rules (`property-images`, `user-avatars`, `agency-logos`), and Edge Functions (`admin-assign-role`, `agency-invite-member`).
- `shared/` — Shared TypeScript domain & marketplace types, RBAC permission boundaries, Cameroon localization data, category/subcategory/amenity definitions, integer minor-unit currency formatting, and Zod validation schemas.
- `server.ts` & `server/marketplaceRoutes.ts` — Express server + Vite middleware serving the Web Portal, Administration Console, and verified `/api/*` marketplace & moderation endpoints.
- `src/` — React + TypeScript Web Marketplace Portal (`MarketplacePortal.tsx`), Administration Console with Listing Approval Queue & City Expansion (`AdminConsole.tsx`), interactive Mobile Preview (`MobilePreview.tsx`), Cameroon Readiness, and Schema & RLS Explorer.
- `tests/` — Vitest automated unit, security/RBAC, migration audit, Phase 2 marketplace, and Express API tests (`tests/fixtures/` holds dev-only property fixtures).
- `docs/` — Architecture, Supabase provisioning, and GitHub workflow documentation.

## Quick Start

1. Copy `.env.example` to `.env` and populate your Supabase project URL, anon key, and server-side service role key.
2. Install root dependencies and run tests:
   ```bash
   npm install
   npm test
   npm run lint
   npm run dev
   ```
3. To run the Expo mobile app independently:
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
