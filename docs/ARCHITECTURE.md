# RENTCAM Phase 1 Architecture

## 1. Multi-Surface Design

RENTCAM separates presentation, domain rules, and privileged backend operations:

- **Mobile Client (`/mobile`)**: Expo Router manages public onboarding/auth routes and protected `(onboarding)` / `(tabs)` routes. Supabase session tokens are stored in `expo-secure-store` (iOS Keychain / Android Keystore), never AsyncStorage.
- **Web Administration (`/src` + `/server.ts`)**: Protected admin portal requiring a valid Supabase JWT and an active `admin` or `super_admin` record in `public.user_roles`.
- **Shared Core (`/shared`)**: Pure TypeScript validation (`+237` Cameroon numbers, MTN/Orange prefix readiness), integer minor-unit currency formatting (`XAF`), EN/FR translations, and RBAC permission boundaries.

## 2. Single-Account Multi-Role Progression

Every new user registers as `regular_user` via the `on_auth_user_created` PostgreSQL trigger. When a user decides to list a property, act as an agent, register an agency, or operate a guesthouse, `adopt_account_category(target_category)` adds the marketplace role without creating a duplicate account—while rejecting any attempt to self-assign `admin` or `super_admin`.

## 3. Monetary Safety

All monetary columns across future-compatible tables (`properties.price_minor_units`, `room_types.nightly_rate_minor_units`, `reservations.total_minor_units`, `payments.amount_minor_units`, `subscriptions.amount_minor_units`) use `BIGINT` minor units paired with `currency_code CHAR(3)` defaulting to `XAF`.
