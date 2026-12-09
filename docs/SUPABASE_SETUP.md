# Supabase Configuration & Migration Guide

## 1. Supabase Project & Authentication URL Setup

1. Create or open your Supabase project in the nearest region (`eu-west-1` or `eu-central-1` recommended for Cameroon latency).
2. In **Authentication -> URL Configuration**, set:
   - **Site URL**: `https://rentcam.com` *(for local development only: `http://localhost:3000`)*
   - **Redirect URLs**:
     - `https://rentcam.com/**`
     - `https://www.rentcam.com/**`
     - `https://admin.rentcam.com/**`
     - `rentcam://auth/callback`
     - `rentcam://reset-password`
3. Under **Authentication -> Providers -> Email**, enable **Confirm email** (`enable_confirmations = true`) and **Secure password change**.

## 2. Apply Database Migrations (`0001` – `0022`)

See `docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md` for full pre-flight inspection, backup, and rollback procedures before executing SQL against production.

- **Fresh / uninitialized database**: Run `supabase/RENTCAM_COMPLETE_SCHEMA.sql` in the Supabase SQL Editor (combines all 22 migrations `202611260001` through `202612090022` idempotently, backfills `auth.users`, and reloads PostgREST schema cache), **or** run `supabase db push` / all files in `supabase/migrations/` in exact lexicographical filename order (`0001` through `0022`).
- **Existing database already at migration `0021`**: Run pending migration `supabase/migrations/202612090022_security_audit_hardening.sql` followed by `NOTIFY pgrst, 'reload schema';`.

## 3. Deploy Edge Functions (Optional / If Used Directly)

```bash
supabase functions deploy admin-assign-role
supabase functions deploy agency-invite-member
```

## 4. Bootstrap First Super Administrator (Trusted Server-Side Only)

Never hardcode admin passwords or assign admin roles from client code. After registering your personal administrator account via normal signup and confirming email, run this once in the Supabase SQL Editor (as `postgres` / service role):

```sql
INSERT INTO public.user_roles (user_id, role, granted_reason, is_active)
SELECT id, 'super_admin', 'Initial platform bootstrap', TRUE
FROM auth.users
WHERE email = 'your-admin-email@rentcam.com'
ON CONFLICT (user_id, role) DO UPDATE SET is_active = TRUE;

UPDATE public.profiles
SET primary_account_category = 'super_admin',
    verification_status = 'verified'
WHERE email = 'your-admin-email@rentcam.com';
```
