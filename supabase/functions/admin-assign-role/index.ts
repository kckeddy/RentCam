// Supabase Edge Function: admin-assign-role
// Trusted server-side operation for assigning or revoking privileged roles.
// Never expose SUPABASE_SERVICE_ROLE_KEY to clients.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const ALLOWED_ROLES = [
  'regular_user',
  'property_owner',
  'independent_agent',
  'real_estate_agency',
  'guesthouse_operator',
  'admin',
  'super_admin',
] as const;

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server configuration incomplete' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Missing bearer token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const token = authHeader.slice(7);
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData.user) {
    return new Response(JSON.stringify({ error: 'Invalid or expired session token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const actorId = userData.user.id;
  const { data: actorRoles } = await adminClient
    .from('user_roles')
    .select('role')
    .eq('user_id', actorId)
    .eq('is_active', true);

  const isSuperAdmin = (actorRoles ?? []).some((r) => r.role === 'super_admin');
  if (!isSuperAdmin) {
    await adminClient.from('audit_logs').insert({
      actor_user_id: actorId,
      action: 'security.unauthorized_role_grant_attempt',
      resource_type: 'user_roles',
      severity: 'critical',
    });

    return new Response(JSON.stringify({ error: 'Forbidden: super_admin role required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const body = await req.json().catch(() => null);
  const targetUserId = body?.targetUserId;
  const role = body?.role;
  const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 240) : 'Assigned by super_admin';

  if (typeof targetUserId !== 'string' || !ALLOWED_ROLES.includes(role)) {
    return new Response(JSON.stringify({ error: 'Invalid targetUserId or role' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { error: upsertErr } = await adminClient
    .from('user_roles')
    .upsert(
      {
        user_id: targetUserId,
        role,
        granted_by: actorId,
        granted_reason: reason,
        is_active: true,
      },
      { onConflict: 'user_id,role' },
    );

  if (upsertErr) {
    return new Response(JSON.stringify({ error: upsertErr.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (role === 'admin' || role === 'super_admin') {
    await adminClient
      .from('profiles')
      .update({ primary_account_category: role })
      .eq('id', targetUserId);
  }

  await adminClient.from('audit_logs').insert({
    actor_user_id: actorId,
    actor_role: 'super_admin',
    action: 'admin.role_assigned',
    resource_type: 'user_roles',
    resource_id: targetUserId,
    severity: role === 'super_admin' || role === 'admin' ? 'warning' : 'info',
    new_state: { role, reason },
  });

  return new Response(JSON.stringify({ ok: true, targetUserId, role }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
