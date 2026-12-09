// Supabase Edge Function: agency-invite-member
// Verifies caller is an active owner/manager of the target agency before adding a team member.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const ALLOWED_AGENCY_ROLES = ['manager', 'agent', 'viewer'] as const;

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

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await adminClient.auth.getUser(authHeader.slice(7));
  if (userErr || !userData.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const actorId = userData.user.id;
  const body = await req.json().catch(() => null);
  const agencyId = body?.agencyId;
  const memberEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const memberRole = body?.memberRole;

  if (typeof agencyId !== 'string' || !memberEmail || !ALLOWED_AGENCY_ROLES.includes(memberRole)) {
    return new Response(JSON.stringify({ error: 'Invalid agency invitation payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data: membership } = await adminClient
    .from('agency_members')
    .select('member_role, status')
    .eq('agency_id', agencyId)
    .eq('user_id', actorId)
    .eq('status', 'active')
    .maybeSingle();

  const { data: agency } = await adminClient
    .from('agencies')
    .select('owner_user_id')
    .eq('id', agencyId)
    .maybeSingle();

  const isAuthorized =
    agency?.owner_user_id === actorId ||
    membership?.member_role === 'owner' ||
    membership?.member_role === 'manager';

  if (!isAuthorized) {
    return new Response(JSON.stringify({ error: 'Forbidden: agency owner or manager required' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data: invitee } = await adminClient
    .from('profiles')
    .select('id')
    .eq('email', memberEmail)
    .maybeSingle();

  if (!invitee) {
    return new Response(JSON.stringify({ error: 'No registered RENTCAM profile matches that email' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { error: insertErr } = await adminClient.from('agency_members').upsert(
    {
      agency_id: agencyId,
      user_id: invitee.id,
      member_role: memberRole,
      status: 'invited',
      invited_by: actorId,
    },
    { onConflict: 'agency_id,user_id' },
  );

  if (insertErr) {
    return new Response(JSON.stringify({ error: insertErr.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  await adminClient.from('audit_logs').insert({
    actor_user_id: actorId,
    action: 'agency.member_invited',
    resource_type: 'agency_members',
    resource_id: agencyId,
    severity: 'info',
    new_state: { invitee_id: invitee.id, member_role: memberRole },
  });

  return new Response(JSON.stringify({ ok: true, agencyId, inviteeId: invitee.id, memberRole }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
