-- Migration: 202611260005_rls_policies_and_security_functions.sql
-- Purpose: Enable Row Level Security (RLS) on all tables, prevent privilege escalation,
-- enforce agency membership authorization, and auto-provision profiles on auth signup.

-- ============================================================================
-- 1. SECURITY DEFINER AUTHORIZATION HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_role(target_user_id UUID, required_role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role = required_role
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role IN ('admin', 'super_admin')
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = target_user_id
      AND ur.role = 'super_admin'
      AND ur.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_member(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.status = 'active'
      AND am.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_agency_admin(target_agency_id UUID, target_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.agency_members am
    WHERE am.agency_id = target_agency_id
      AND am.user_id = target_user_id
      AND am.member_role IN ('owner', 'manager')
      AND am.status = 'active'
      AND am.deleted_at IS NULL
  );
$$;

-- ============================================================================
-- 2. AUTH SIGNUP PROVISIONING TRIGGER (Never grants admin/super_admin)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_cm_id UUID;
BEGIN
  SELECT id INTO default_cm_id
  FROM public.countries
  WHERE iso_code = 'CM'
  LIMIT 1;

  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    country_id,
    preferred_language,
    primary_account_category
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), ''),
    default_cm_id,
    CASE
      WHEN NEW.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
      ELSE 'en'::public.supported_language
    END,
    'regular_user'::public.account_category
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role, granted_reason)
  VALUES (NEW.id, 'regular_user', 'Initial registration default role')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_preferences (user_id, preferred_language, preferred_currency)
  VALUES (
    NEW.id,
    CASE
      WHEN NEW.raw_user_meta_data->>'preferred_language' = 'fr' THEN 'fr'::public.supported_language
      ELSE 'en'::public.supported_language
    END,
    'XAF'
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (
    NEW.id,
    'regular_user',
    'user.registered',
    'profiles',
    NEW.id,
    'info',
    jsonb_build_object('email', NEW.email)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 3. TRUSTED ACCOUNT CATEGORY UPGRADE & PROFILE PROTECTION TRIGGERS
-- ============================================================================

-- Prevent users from mutating protected profile columns directly via client UPDATE
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow trusted server/service_role or super_admin calls
  IF auth.role() = 'service_role' OR public.is_super_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
    RAISE EXCEPTION 'Unauthorized modification of verification_status';
  END IF;

  IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended THEN
    RAISE EXCEPTION 'Unauthorized modification of is_suspended';
  END IF;

  IF NEW.primary_account_category IN ('admin', 'super_admin')
     AND NEW.primary_account_category IS DISTINCT FROM OLD.primary_account_category THEN
    RAISE EXCEPTION 'Privilege escalation prohibited: cannot self-assign admin category';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_sensitive_columns();

-- Safe RPC for a regular user to adopt owner / agent / agency / guesthouse category
-- without needing a second account. Explicitly blocks admin/super_admin.
CREATE OR REPLACE FUNCTION public.adopt_account_category(target_category public.account_category)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  updated_profile public.profiles;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF target_category IN ('admin', 'super_admin') THEN
    INSERT INTO public.audit_logs (actor_user_id, action, resource_type, resource_id, severity, metadata)
    VALUES (uid, 'security.privilege_escalation_attempt', 'user_roles', uid, 'critical',
            jsonb_build_object('attempted_category', target_category::TEXT));
    RAISE EXCEPTION 'Administrator roles can only be assigned by a trusted server operation';
  END IF;

  INSERT INTO public.user_roles (user_id, role, granted_by, granted_reason)
  VALUES (uid, target_category::TEXT::public.app_role, uid, 'Self-service marketplace category selection')
  ON CONFLICT (user_id, role) DO UPDATE SET is_active = TRUE, updated_at = NOW();

  UPDATE public.profiles
  SET primary_account_category = target_category,
      updated_at = NOW()
  WHERE id = uid
  RETURNING * INTO updated_profile;

  INSERT INTO public.audit_logs (actor_user_id, actor_role, action, resource_type, resource_id, severity, metadata)
  VALUES (uid, target_category::TEXT::public.app_role, 'profile.category_adopted', 'profiles', uid, 'info',
          jsonb_build_object('category', target_category::TEXT));

  RETURN updated_profile;
END;
$$;

-- ============================================================================
-- 4. ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- ============================================================================

ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_moderations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guesthouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 5. RLS POLICIES
-- ============================================================================

-- Reference location & currency tables: public read-only, admin write
CREATE POLICY "Public read currencies" ON public.currencies FOR SELECT USING (TRUE);
CREATE POLICY "Public read countries" ON public.countries FOR SELECT USING (TRUE);
CREATE POLICY "Public read regions" ON public.regions FOR SELECT USING (TRUE);
CREATE POLICY "Public read cities" ON public.cities FOR SELECT USING (TRUE);
CREATE POLICY "Public read property_categories" ON public.property_categories FOR SELECT USING (TRUE);
CREATE POLICY "Authenticated read payment_providers" ON public.payment_providers
  FOR SELECT TO authenticated USING (TRUE);

-- Profiles: strictly private to owner or verified admins (unauthenticated blocked)
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin(auth.uid()));

CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND deleted_at IS NULL)
  WITH CHECK (
    auth.uid() = id
    AND primary_account_category NOT IN ('admin', 'super_admin')
  );

CREATE POLICY "Admins manage profiles" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- User Roles: users can view own roles; only super_admin/service_role can grant/revoke
CREATE POLICY "Users view own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin(auth.uid()));

CREATE POLICY "Super admins manage roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.is_super_admin(auth.uid()))
  WITH CHECK (public.is_super_admin(auth.uid()));

-- User Preferences: strictly private to owner
CREATE POLICY "Users manage own preferences" ON public.user_preferences
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Agencies: members see their own agency; admins see all; verified creation by owner
CREATE POLICY "Agency members and admins read agencies" ON public.agencies
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      owner_user_id = auth.uid()
      OR public.is_agency_member(id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

CREATE POLICY "Authenticated users create own agency" ON public.agencies
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND verification_status = 'pending'
  );

CREATE POLICY "Agency admins update own agency" ON public.agencies
  FOR UPDATE TO authenticated
  USING (
    owner_user_id = auth.uid()
    OR public.is_agency_admin(id, auth.uid())
    OR public.is_admin(auth.uid())
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    OR public.is_agency_admin(id, auth.uid())
    OR public.is_admin(auth.uid())
  );

-- Agency Members: authorized strictly by agency membership or admin
CREATE POLICY "Agency members read roster" ON public.agency_members
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      user_id = auth.uid()
      OR public.is_agency_member(agency_id, auth.uid())
      OR public.is_admin(auth.uid())
    )
  );

CREATE POLICY "Agency admins manage roster" ON public.agency_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_agency_admin(agency_id, auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.agencies a
      WHERE a.id = agency_id AND a.owner_user_id = auth.uid()
    )
  );

CREATE POLICY "Agency admins update roster" ON public.agency_members
  FOR UPDATE TO authenticated
  USING (public.is_agency_admin(agency_id, auth.uid()) OR public.is_admin(auth.uid()))
  WITH CHECK (public.is_agency_admin(agency_id, auth.uid()) OR public.is_admin(auth.uid()));

-- Audit Logs: admin read-only, no client update/delete
CREATE POLICY "Admins read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

-- Phase 2+ Tables: locked down by default until Phase 2 activation
CREATE POLICY "Owners and admins access draft properties" ON public.properties
  FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Owners and admins access property media" ON public.property_media
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.properties p
      WHERE p.id = property_id AND (p.owner_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

CREATE POLICY "Admins read listing moderations" ON public.listing_moderations
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

CREATE POLICY "Operators and admins read guesthouses" ON public.guesthouses
  FOR SELECT TO authenticated
  USING (operator_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Operators and admins read room types" ON public.room_types
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.guesthouses g
      WHERE g.id = guesthouse_id AND (g.operator_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

CREATE POLICY "Guests and admins read reservations" ON public.reservations
  FOR SELECT TO authenticated
  USING (guest_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Participants read enquiries" ON public.enquiries
  FOR SELECT TO authenticated
  USING (sender_user_id = auth.uid() OR recipient_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Participants read messages" ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.enquiries e
      WHERE e.id = enquiry_id
        AND (e.sender_user_id = auth.uid() OR e.recipient_user_id = auth.uid() OR public.is_admin(auth.uid()))
    )
  );

CREATE POLICY "Authors and admins read reviews" ON public.reviews
  FOR SELECT TO authenticated
  USING (author_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Payers and admins read payments" ON public.payments
  FOR SELECT TO authenticated
  USING (payer_user_id = auth.uid() OR public.is_admin(auth.uid()));

CREATE POLICY "Subscribers and admins read subscriptions" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (subscriber_user_id = auth.uid() OR public.is_admin(auth.uid()));
