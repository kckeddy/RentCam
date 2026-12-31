import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dispatchPlatformNotification } from './notificationService';
import {
  hasMaterialListingChanges,
  listingDraftSaveSchema,
  mediaDescriptorSchema,
  ownerListingActionSchema,
  phase3PropertySubmissionSchema,
  signedUploadRequestSchema,
} from '../shared/validation/marketplace';
import type {
  AgencyMembershipOption,
  OwnerDashboardStats,
  PropertyListing,
} from '../shared/types/marketplace';
import {
  computePricePerSqmMinorUnits,
  convertSqmToHectares,
} from '../shared/validation/transactions';
import {
  executePropertyQueryWithExtendedFallback,
  mapSupabasePropertyRow,
  PROPERTY_SELECT_QUERY,
  resolvePropertySignedMedia,
  type MarketplaceAuthRequest,
} from './marketplaceRoutes';
import {
  resolveEffectiveCoordinateStatus,
  resolveEffectiveLocationPrecision,
} from '../shared/geo/geospatial';
import {
  FRIENDLY_SCHEMA_PENDING_MESSAGE,
  isMissingSchemaTableError,
  stripExtendedLocationColumns,
} from './schemaUtils';

async function syncPhase5CategorySpecifications(
  serviceClient: SupabaseClient,
  propertyId: string,
  payload: ReturnType<typeof phase3PropertySubmissionSchema.parse>,
) {
  if (payload.categorySlug === 'residential-buy' || payload.categorySlug === 'commercial-buy') {
    await serviceClient.from('property_sale_details').upsert(
      {
        property_id: propertyId,
        seller_type: payload.advertiserRole === 'agency_representative'
          ? 'agency_representative'
          : payload.advertiserRole === 'independent_agent'
            ? 'independent_agent'
            : 'individual_owner',
        year_built: payload.yearBuilt ?? null,
        ready_for_occupation: payload.readyForOccupation ?? true,
        is_negotiable: Boolean(payload.isNegotiable),
        title_deed_available:
          payload.landDocumentation === 'titre_foncier' ||
          payload.landDocumentation === 'land_certificate',
        ownership_claim_type: payload.landDocumentation || null,
      },
      { onConflict: 'property_id' },
    );
  }

  if (payload.categorySlug === 'land-buy') {
    const plotSqm = payload.landSizeSqm ?? null;
    await serviceClient.from('land_specifications').upsert(
      {
        property_id: propertyId,
        plot_size_sqm: plotSqm,
        plot_size_hectares: convertSqmToHectares(plotSqm),
        dimensions_label: payload.landDimensions || null,
        road_access: payload.roadAccess ?? true,
        electricity_available: payload.electricityAvailable ?? false,
        water_available: payload.waterAvailable ?? false,
        zoning_classification: payload.zoningType || null,
        title_status: payload.landDocumentation || null,
        is_negotiable: Boolean(payload.isNegotiable),
        price_per_plot_minor_units: payload.pricePerPlotMinorUnits ?? payload.priceMinorUnits,
        price_per_sqm_minor_units: computePricePerSqmMinorUnits(payload.priceMinorUnits, plotSqm),
      },
      { onConflict: 'property_id' },
    );
  }

  if (payload.categorySlug === 'commercial-rent' || payload.categorySlug === 'commercial-buy') {
    const validSubtypes = new Set([
      'shop',
      'office',
      'warehouse',
      'commercial_building',
      'business_premises',
      'hotel',
      'restaurant',
      'industrial_property',
    ]);
    await serviceClient.from('commercial_specifications').upsert(
      {
        property_id: propertyId,
        commercial_subtype: validSubtypes.has(payload.propertyType) ? payload.propertyType : 'office',
        transaction_mode: payload.categorySlug === 'commercial-buy' ? 'sale' : 'rent',
        floor_area_sqm: payload.commercialFloorAreaSqm ?? payload.buildingSizeSqm ?? null,
        parking_spaces: payload.commercialParkingSpaces ?? 0,
        floors_count: payload.commercialFloorsCount ?? 1,
        accessibility_notes: payload.commercialAccessibility || null,
        permitted_usage: payload.commercialPermittedUsage || null,
        facilities: payload.commercialFacilities ?? [],
        loading_bay: Boolean(payload.commercialLoadingBay),
        three_phase_power: Boolean(payload.commercialThreePhasePower),
      },
      { onConflict: 'property_id' },
    );
  }
}

interface Phase3RouteDeps {
  createServiceClient: () => SupabaseClient | null;
  requireAuthenticatedUser: (req: MarketplaceAuthRequest, res: Response, next: NextFunction) => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    default:
      return 'bin';
  }
}

async function getUserAgencyMemberships(
  serviceClient: SupabaseClient,
  userId: string,
): Promise<AgencyMembershipOption[]> {
  const { data: myRows } = await serviceClient
    .from('agency_members')
    .select('agency_id, member_role, agencies(id, name, verification_status)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);

  if (!myRows || myRows.length === 0) return [];

  const agencyIds = myRows.map((r) => String(r.agency_id));
  const { data: rosterRows } = await serviceClient
    .from('agency_members')
    .select('agency_id, user_id, member_role, profiles!agency_members_user_id_fkey(id, full_name, email)')
    .in('agency_id', agencyIds)
    .eq('status', 'active')
    .is('deleted_at', null);

  const membersByAgency = new Map<string, AgencyMembershipOption['members']>();
  for (const r of rosterRows ?? []) {
    const aid = String(r.agency_id);
    const prof = r.profiles as unknown as { id?: string; full_name?: string; email?: string } | null;
    const list = membersByAgency.get(aid) ?? [];
    list.push({
      userId: String(r.user_id),
      fullName: String(prof?.full_name || prof?.email || 'Agency Member'),
      email: String(prof?.email ?? ''),
      agencyRole: (r.member_role ?? 'agent') as AgencyMembershipOption['memberRole'],
    });
    membersByAgency.set(aid, list);
  }

  return myRows.map((row) => {
    const ag = row.agencies as unknown as {
      id?: string;
      name?: string;
      verification_status?: string;
    } | null;
    const role = (row.member_role ?? 'agent') as AgencyMembershipOption['memberRole'];
    const id = String(row.agency_id);
    return {
      id,
      name: String(ag?.name ?? 'Agency'),
      verificationStatus: (ag?.verification_status ?? 'pending') as AgencyMembershipOption['verificationStatus'],
      memberRole: role,
      canAssignAgents: role === 'owner' || role === 'manager',
      members: membersByAgency.get(id) ?? [],
    };
  });
}

async function canUserManageProperty(
  serviceClient: SupabaseClient,
  propertyId: string,
  userId: string,
): Promise<{
  allowed: boolean;
  isAgencyAdmin: boolean;
  propertyRow?: Record<string, unknown>;
}> {
  const { data: prop } = await serviceClient
    .from('properties')
    .select(PROPERTY_SELECT_QUERY)
    .eq('id', propertyId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!prop) return { allowed: false, isAgencyAdmin: false };
  const row = prop as unknown as Record<string, unknown>;
  const ownerId = String(row.owner_user_id);
  const assignedId = row.assigned_agent_user_id ? String(row.assigned_agent_user_id) : null;
  const agencyId = row.agency_id ? String(row.agency_id) : null;

  if (ownerId === userId) {
    return { allowed: true, isAgencyAdmin: true, propertyRow: row };
  }

  if (agencyId) {
    const { data: member } = await serviceClient
      .from('agency_members')
      .select('member_role')
      .eq('agency_id', agencyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .is('deleted_at', null)
      .maybeSingle();

    if (member) {
      return {
        allowed: true,
        isAgencyAdmin: member.member_role === 'owner' || member.member_role === 'manager',
        propertyRow: row,
      };
    }
  }

  if (assignedId === userId) {
    return { allowed: true, isAgencyAdmin: false, propertyRow: row };
  }

  return { allowed: false, isAgencyAdmin: false };
}

export function createPhase3OwnerRouter({
  createServiceClient,
  requireAuthenticatedUser,
}: Phase3RouteDeps) {
  const router = Router();

  // ============================================================================
  // 1. OWNER & AGENCY DASHBOARD OVERVIEW
  // ============================================================================
  router.get('/owner/dashboard', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    if (req.schemaPending) {
      res.json({
        listings: [],
        drafts: [],
        notifications: [],
        agencies: [],
        stats: {
          totalListings: 0,
          publishedCount: 0,
          pendingReviewCount: 0,
          needsCorrectionCount: 0,
          draftsCount: 0,
          totalEnquiries: 0,
          unreadNotifications: 0,
        },
        schemaPending: true,
        message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
      });
      return;
    }

    const userId = req.authUserId;
    const agencyFilter = typeof req.query.agencyId === 'string' && UUID_RE.test(req.query.agencyId)
      ? req.query.agencyId
      : null;

    const agencies = await getUserAgencyMemberships(serviceClient, userId);
    const agencyIds = agencies.map((a) => a.id);

    if (agencyFilter && !agencyIds.includes(agencyFilter)) {
      res.status(403).json({ error: 'Forbidden: you are not an active member of this agency.' });
      return;
    }

    let propQuery = serviceClient
      .from('properties')
      .select(PROPERTY_SELECT_QUERY)
      .is('deleted_at', null)
      .order('updated_at', { ascending: false });

    if (agencyFilter) {
      propQuery = propQuery.eq('agency_id', agencyFilter);
    } else if (agencyIds.length > 0) {
      propQuery = propQuery.or(
        `owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`,
      );
    } else {
      propQuery = propQuery.or(`owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId}`);
    }

    let draftQuery = serviceClient
      .from('property_listing_drafts')
      .select('*')
      .is('deleted_at', null)
      .order('updated_at', { ascending: false });

    if (agencyFilter) {
      draftQuery = draftQuery.eq('agency_id', agencyFilter);
    } else if (agencyIds.length > 0) {
      draftQuery = draftQuery.or(`owner_user_id.eq.${userId},agency_id.in.(${agencyIds.join(',')})`);
    } else {
      draftQuery = draftQuery.eq('owner_user_id', userId);
    }

    const [{ data: propRows, error: propErr }, { data: draftRows }, { data: notifRows }] =
      await Promise.all([
        propQuery,
        draftQuery,
        serviceClient
          .from('notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(25),
      ]);

    if (propErr) {
      if (isMissingSchemaTableError(propErr)) {
        res.json({
          listings: [],
          drafts: [],
          notifications: [],
          agencies: [],
          stats: {
            totalListings: 0,
            publishedCount: 0,
            pendingReviewCount: 0,
            needsCorrectionCount: 0,
            draftsCount: 0,
            totalEnquiries: 0,
            unreadNotifications: 0,
          },
          schemaPending: true,
          message: FRIENDLY_SCHEMA_PENDING_MESSAGE,
        });
        return;
      }
      res.status(500).json({ error: propErr.message });
      return;
    }

    const propertyIds = (propRows ?? []).map((p) => String(p.id));
    const enquiryCountMap = new Map<string, number>();

    if (propertyIds.length > 0) {
      const { data: enquiryRows } = await serviceClient
        .from('enquiries')
        .select('property_id')
        .in('property_id', propertyIds);

      for (const e of enquiryRows ?? []) {
        const pid = String(e.property_id);
        enquiryCountMap.set(pid, (enquiryCountMap.get(pid) ?? 0) + 1);
      }
    }

    const mappedListings = await Promise.all(
      (propRows ?? []).map(async (row) => {
        const mapped = mapSupabasePropertyRow(row as Record<string, unknown>);
        mapped.enquiriesCount = enquiryCountMap.get(mapped.id) ?? 0;
        return resolvePropertySignedMedia(serviceClient, mapped);
      }),
    );

    const standaloneDrafts = (draftRows ?? []).map((d) => ({
      id: String(d.id),
      ownerUserId: String(d.owner_user_id),
      agencyId: d.agency_id ? String(d.agency_id) : null,
      propertyId: d.property_id ? String(d.property_id) : null,
      categorySlug: d.category_slug ?? null,
      wizardStep: Number(d.wizard_step ?? 1),
      titlePreview: String(d.title_preview ?? 'Untitled draft'),
      draftPayload: (d.draft_payload ?? {}) as Record<string, unknown>,
      createdAt: String(d.created_at),
      updatedAt: String(d.updated_at),
    }));

    const propertyDraftCount = mappedListings.filter((p) => p.moderationStatus === 'draft').length;
    const stats: OwnerDashboardStats = {
      total: mappedListings.length + standaloneDrafts.filter((d) => !d.propertyId).length,
      published: mappedListings.filter(
        (p) =>
          (p.moderationStatus === 'approved' || p.moderationStatus === 'published') &&
          p.availabilityStatus === 'available',
      ).length,
      pending: mappedListings.filter((p) => p.moderationStatus === 'pending_review').length,
      drafts: propertyDraftCount + standaloneDrafts.filter((d) => !d.propertyId).length,
      rejected: mappedListings.filter(
        (p) => p.moderationStatus === 'rejected' || p.moderationStatus === 'needs_correction',
      ).length,
      unavailable: mappedListings.filter(
        (p) =>
          p.moderationStatus === 'withdrawn' ||
          p.moderationStatus === 'suspended' ||
          p.moderationStatus === 'expired' ||
          p.availabilityStatus !== 'available',
      ).length,
      totalEnquiries: Array.from(enquiryCountMap.values()).reduce((sum, n) => sum + n, 0),
    };

    const notifications = (notifRows ?? []).map((n) => ({
      id: String(n.id),
      userId: String(n.user_id),
      propertyId: n.property_id ? String(n.property_id) : null,
      type: n.type,
      titleEn: String(n.title_en),
      titleFr: String(n.title_fr),
      bodyEn: String(n.body_en),
      bodyFr: String(n.body_fr),
      isRead: Boolean(n.is_read),
      readAt: n.read_at ? String(n.read_at) : null,
      createdAt: String(n.created_at),
    }));

    res.json({
      stats,
      listings: mappedListings,
      drafts: standaloneDrafts,
      agencies,
      notifications,
    });
  });

  // ============================================================================
  // 2. SINGLE MANAGED LISTING + STATUS HISTORY
  // ============================================================================
  router.get('/owner/properties/:id', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: 'Invalid listing request.' });
      return;
    }

    const access = await canUserManageProperty(serviceClient, propertyId, req.authUserId);
    if (!access.allowed || !access.propertyRow) {
      res.status(403).json({ error: 'Forbidden: you do not have permission to access this listing.' });
      return;
    }

    const mapped = await resolvePropertySignedMedia(
      serviceClient,
      mapSupabasePropertyRow(access.propertyRow),
    );

    const { data: historyRows } = await serviceClient
      .from('listing_status_history')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });

    res.json({
      property: mapped,
      statusHistory: (historyRows ?? []).map((h) => ({
        id: String(h.id),
        propertyId: String(h.property_id),
        fromStatus: h.from_status ? String(h.from_status) : null,
        toStatus: String(h.to_status),
        actorUserId: h.actor_user_id ? String(h.actor_user_id) : null,
        actorRole: h.actor_role ? String(h.actor_role) : null,
        reason: h.reason ? String(h.reason) : null,
        notes: h.notes ? String(h.notes) : null,
        createdAt: String(h.created_at),
      })),
    });
  });

  // ============================================================================
  // 3. RESUMABLE WIZARD DRAFTS
  // ============================================================================
  router.post('/owner/drafts', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = listingDraftSaveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid draft payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { draftId, propertyId, agencyId, categorySlug, wizardStep, titlePreview, draftPayload } = parsed.data;

    if (agencyId) {
      const { data: member } = await serviceClient
        .from('agency_members')
        .select('id')
        .eq('agency_id', agencyId)
        .eq('user_id', req.authUserId)
        .eq('status', 'active')
        .is('deleted_at', null)
        .maybeSingle();
      if (!member) {
        res.status(403).json({ error: 'Forbidden: you are not an active member of the selected agency.' });
        return;
      }
    }

    if (draftId) {
      const { data: existing } = await serviceClient
        .from('property_listing_drafts')
        .select('id, owner_user_id, agency_id')
        .eq('id', draftId)
        .is('deleted_at', null)
        .maybeSingle();

      if (!existing) {
        res.status(404).json({ error: 'Draft not found.' });
        return;
      }
      if (String(existing.owner_user_id) !== req.authUserId) {
        res.status(403).json({ error: 'Forbidden: draft belongs to another user.' });
        return;
      }

      const { data: updated, error } = await serviceClient
        .from('property_listing_drafts')
        .update({
          agency_id: agencyId ?? null,
          property_id: propertyId ?? null,
          category_slug: categorySlug ?? null,
          wizard_step: wizardStep,
          title_preview: titlePreview,
          draft_payload: draftPayload,
        })
        .eq('id', draftId)
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({ draft: updated });
      return;
    }

    const { data: inserted, error } = await serviceClient
      .from('property_listing_drafts')
      .insert({
        owner_user_id: req.authUserId,
        agency_id: agencyId ?? null,
        property_id: propertyId ?? null,
        category_slug: categorySlug ?? null,
        wizard_step: wizardStep,
        title_preview: titlePreview,
        draft_payload: draftPayload,
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.status(201).json({ draft: inserted });
  });

  router.delete('/owner/drafts/:draftId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const draftId = req.params.draftId;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(draftId)) {
      res.status(400).json({ error: 'Invalid draft ID.' });
      return;
    }

    const { data: existing } = await serviceClient
      .from('property_listing_drafts')
      .select('id, owner_user_id')
      .eq('id', draftId)
      .is('deleted_at', null)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ error: 'Draft not found.' });
      return;
    }
    if (String(existing.owner_user_id) !== req.authUserId) {
      res.status(403).json({ error: 'Forbidden: cannot delete another user draft.' });
      return;
    }

    await serviceClient
      .from('property_listing_drafts')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', draftId);

    res.json({ ok: true });
  });

  // ============================================================================
  // 4. CREATE OR UPDATE 9-STEP PROPERTY LISTING (WITH RE-APPROVAL ON MATERIAL EDIT)
  // ============================================================================
  router.post('/owner/properties', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = phase3PropertySubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid listing payload.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const payload = parsed.data;
    const userId = req.authUserId;

    // Idempotency protection against double submission
    if (payload.idempotencyKey) {
      const { data: dup } = await serviceClient
        .from('properties')
        .select('id, moderation_status')
        .eq('owner_user_id', userId)
        .eq('idempotency_key', payload.idempotencyKey)
        .is('deleted_at', null)
        .maybeSingle();

      if (dup) {
        res.status(200).json({
          id: dup.id,
          moderationStatus: dup.moderation_status,
          idempotentReplay: true,
        });
        return;
      }
    }

    if (payload.agencyId) {
      const { data: member } = await serviceClient
        .from('agency_members')
        .select('member_role')
        .eq('agency_id', payload.agencyId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .is('deleted_at', null)
        .maybeSingle();

      if (!member) {
        res.status(403).json({ error: 'Forbidden: you are not an active member of this agency.' });
        return;
      }

      if (payload.assignedAgentUserId) {
        const { data: agentMember } = await serviceClient
          .from('agency_members')
          .select('id')
          .eq('agency_id', payload.agencyId)
          .eq('user_id', payload.assignedAgentUserId)
          .eq('status', 'active')
          .is('deleted_at', null)
          .maybeSingle();

        if (!agentMember) {
          res.status(400).json({ error: 'Assigned agent must be an active member of the same agency.' });
          return;
        }
      }
    } else if (payload.assignedAgentUserId) {
      res.status(400).json({ error: 'Cannot assign an agency agent without an active agency.' });
      return;
    }

    const [{ data: catRow }, { data: cmRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
      serviceClient.from('property_categories').select('id').eq('slug', payload.categorySlug).maybeSingle(),
      serviceClient.from('countries').select('id').eq('iso_code', payload.countryCode || 'CM').maybeSingle(),
      serviceClient.from('regions').select('id').eq('code', payload.regionCode).maybeSingle(),
      serviceClient.from('cities').select('id').eq('slug', payload.citySlug).maybeSingle(),
    ]);

    if (!catRow || !cmRow || !regRow || !cityRow) {
      res.status(400).json({ error: 'Invalid category, country, region, or city selection.' });
      return;
    }

    const initialStatus = payload.saveAsDraft ? 'draft' : 'pending_review';
    const nowIso = new Date().toISOString();

    const createPayload: Record<string, unknown> = {
      owner_user_id: userId,
      agency_id: payload.agencyId ?? null,
      assigned_agent_user_id: payload.assignedAgentUserId ?? null,
      category_id: catRow.id,
      country_id: cmRow.id,
      region_id: regRow.id,
      city_id: cityRow.id,
      title: payload.title,
      description: payload.description,
      property_type: payload.propertyType,
      listing_type: payload.listingType,
      property_condition: payload.propertyCondition,
      advertiser_role: payload.advertiserRole,
      price_minor_units: payload.priceMinorUnits,
      currency_code: payload.currency,
      rental_period: payload.listingType === 'buy' ? null : (payload.rentalPeriod ?? null),
      division: payload.division || null,
      subdivision: payload.subdivision || null,
      neighbourhood: payload.neighbourhood || null,
      street_name: payload.streetName || null,
      address: payload.address || null,
      street_or_landmark: payload.streetOrLandmark || null,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      location_visibility: payload.locationVisibility,
      location_precision: resolveEffectiveLocationPrecision(
        payload.latitude,
        payload.longitude,
        payload.locationVisibility,
      ),
      coordinate_status: resolveEffectiveCoordinateStatus(payload.latitude, payload.longitude),
      coordinate_source:
        payload.coordinateSource ??
        (payload.latitude !== null && payload.latitude !== undefined ? 'owner_pin' : 'none'),
      bedrooms: payload.bedrooms ?? null,
      bathrooms: payload.bathrooms ?? null,
      toilets: payload.toilets ?? null,
      building_size_sqm: payload.buildingSizeSqm ?? null,
      land_size_sqm: payload.landSizeSqm ?? null,
      furnished_status: payload.categorySlug === 'land-buy' ? 'not_applicable' : payload.furnishedStatus,
      land_dimensions: payload.landDimensions || null,
      zoning_type: payload.zoningType ?? null,
      land_documentation: payload.landDocumentation ?? null,
      additional_notes: payload.additionalNotes || null,
      guesthouse_max_guests: payload.guesthouseMaxGuests ?? null,
      guesthouse_rooms_count: payload.guesthouseRoomsCount ?? null,
      is_negotiable: Boolean(payload.isNegotiable),
      price_per_sqm_minor_units: computePricePerSqmMinorUnits(
        payload.priceMinorUnits,
        payload.categorySlug === 'land-buy' ? payload.landSizeSqm : (payload.buildingSizeSqm ?? payload.landSizeSqm),
      ),
      ready_for_occupation: payload.readyForOccupation ?? null,
      availability_status: 'available',
      moderation_status: initialStatus,
      featured_status: false,
      submitted_at: payload.saveAsDraft ? null : nowIso,
      wizard_step: payload.wizardStep,
      idempotency_key: payload.idempotencyKey ?? null,
    };

    const { data: inserted, error } = await executePropertyQueryWithExtendedFallback((useExtended) =>
      serviceClient
        .from('properties')
        .insert(useExtended ? createPayload : stripExtendedLocationColumns(createPayload))
        .select('id, moderation_status')
        .single(),
    );

    if (error || !inserted) {
      res.status(400).json({ error: error?.message ?? 'Unable to create property listing.' });
      return;
    }

    await syncPhase5CategorySpecifications(serviceClient, inserted.id, payload);

    // Insert uploaded media descriptors (with owner/property confinement check) or external URLs
    const mediaRows: Array<{
      property_id: string;
      storage_path: string;
      public_url: string | null;
      media_type: 'image' | 'video';
      storage_bucket: 'property-images' | 'property-videos';
      mime_type: string;
      file_size_bytes: number;
      width: number | null;
      height: number | null;
      duration_seconds: number | null;
      caption: string | null;
      is_cover: boolean;
      sort_order: number;
      uploaded_by: string;
    }> = payload.media.map((m, idx) => ({
      property_id: inserted.id,
      storage_path: m.storagePath,
      public_url: null,
      media_type: m.mediaType,
      storage_bucket: m.storageBucket,
      mime_type: m.mimeType,
      file_size_bytes: m.fileSizeBytes,
      width: m.width ?? null,
      height: m.height ?? null,
      duration_seconds: m.durationSeconds ?? null,
      caption: m.caption ?? null,
      is_cover: m.mediaType === 'image' ? m.isCover : false,
      sort_order: m.sortOrder ?? idx,
      uploaded_by: userId,
    }));

    if (mediaRows.length === 0 && payload.imageUrls.length > 0) {
      payload.imageUrls.forEach((url, idx) => {
        mediaRows.push({
          property_id: inserted.id,
          storage_path: url,
          public_url: url,
          media_type: 'image',
          storage_bucket: 'property-images',
          mime_type: 'image/jpeg',
          file_size_bytes: 0,
          width: null,
          height: null,
          duration_seconds: null,
          caption: null,
          is_cover: idx === 0,
          sort_order: idx,
          uploaded_by: userId,
        });
      });
    }

    if (mediaRows.length > 0) {
      if (!mediaRows.some((m) => m.is_cover && m.media_type === 'image')) {
        const firstImg = mediaRows.find((m) => m.media_type === 'image');
        if (firstImg) firstImg.is_cover = true;
      }
      await serviceClient.from('property_images').insert(mediaRows);
    }

    if (payload.amenities.length > 0) {
      const { data: amenityRows } = await serviceClient
        .from('amenities')
        .select('id')
        .in('slug', payload.amenities);
      if (amenityRows && amenityRows.length > 0) {
        await serviceClient.from('property_amenities').insert(
          amenityRows.map((a) => ({ property_id: inserted.id, amenity_id: a.id })),
        );
      }
    }

    if (!payload.saveAsDraft) {
      await Promise.all([
        serviceClient.from('listing_submissions').insert({
          property_id: inserted.id,
          submitted_by_user_id: userId,
          agency_id: payload.agencyId ?? null,
          advertiser_role: payload.advertiserRole,
          submission_number: 1,
          idempotency_key: payload.idempotencyKey ?? null,
          snapshot: { title: payload.title, categorySlug: payload.categorySlug, priceMinorUnits: payload.priceMinorUnits },
        }),
        dispatchPlatformNotification(serviceClient, {
          userId,
          propertyId: inserted.id,
          type: 'listing_submitted',
          titleEn: 'Listing submitted for review',
          titleFr: 'Annonce soumise pour validation',
          bodyEn: `Your listing "${payload.title}" is pending administrator approval before appearing publicly.`,
          bodyFr: `Votre annonce "${payload.title}" est en attente de validation par un administrateur.`,
        }),
        serviceClient.from('audit_logs').insert({
          actor_user_id: userId,
          action: 'listing.submitted',
          resource_type: 'properties',
          resource_id: inserted.id,
          severity: 'info',
          metadata: { categorySlug: payload.categorySlug, agencyId: payload.agencyId ?? null },
        }),
      ]);
    }

    if (payload.draftId && UUID_RE.test(payload.draftId)) {
      await serviceClient
        .from('property_listing_drafts')
        .update({ deleted_at: nowIso, property_id: inserted.id })
        .eq('id', payload.draftId)
        .eq('owner_user_id', userId);
    }

    res.status(201).json({
      id: inserted.id,
      moderationStatus: inserted.moderation_status,
    });
  });

  router.patch('/owner/properties/:id', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const parsed = phase3PropertySubmissionSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid property UUID.' : (parsed.error.issues[0]?.message ?? 'Invalid listing payload.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const access = await canUserManageProperty(serviceClient, propertyId, userId);
    if (!access.allowed || !access.propertyRow) {
      res.status(403).json({ error: 'Forbidden: you cannot edit this listing.' });
      return;
    }

    const existing = mapSupabasePropertyRow(access.propertyRow);
    const payload = parsed.data;

    if (payload.agencyId) {
      const { data: member } = await serviceClient
        .from('agency_members')
        .select('member_role')
        .eq('agency_id', payload.agencyId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .is('deleted_at', null)
        .maybeSingle();

      if (!member) {
        res.status(403).json({ error: 'Forbidden: you are not an active member of this agency.' });
        return;
      }
    }

    const [{ data: catRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
      serviceClient.from('property_categories').select('id').eq('slug', payload.categorySlug).maybeSingle(),
      serviceClient.from('regions').select('id').eq('code', payload.regionCode).maybeSingle(),
      serviceClient.from('cities').select('id').eq('slug', payload.citySlug).maybeSingle(),
    ]);

    if (!catRow || !regRow || !cityRow) {
      res.status(400).json({ error: 'Invalid category, region, or city selection.' });
      return;
    }

    const materialChanged = hasMaterialListingChanges(existing, payload);
    const wasPublic =
      existing.moderationStatus === 'approved' || existing.moderationStatus === 'published';

    let nextStatus = existing.moderationStatus;
    if (payload.saveAsDraft && existing.moderationStatus === 'draft') {
      nextStatus = 'draft';
    } else if (!payload.saveAsDraft && (existing.moderationStatus === 'draft' || existing.moderationStatus === 'rejected' || existing.moderationStatus === 'needs_correction' || existing.moderationStatus === 'withdrawn')) {
      nextStatus = 'pending_review';
    } else if (wasPublic && materialChanged) {
      nextStatus = 'pending_review';
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      agency_id: payload.agencyId ?? existing.agencyId,
      assigned_agent_user_id: payload.assignedAgentUserId ?? existing.assignedAgentUserId ?? null,
      category_id: catRow.id,
      region_id: regRow.id,
      city_id: cityRow.id,
      title: payload.title,
      description: payload.description,
      property_type: payload.propertyType,
      listing_type: payload.listingType,
      property_condition: payload.propertyCondition,
      advertiser_role: payload.advertiserRole,
      price_minor_units: payload.priceMinorUnits,
      currency_code: payload.currency,
      rental_period: payload.listingType === 'buy' ? null : (payload.rentalPeriod ?? null),
      division: payload.division || null,
      subdivision: payload.subdivision || null,
      neighbourhood: payload.neighbourhood || null,
      street_name: payload.streetName || null,
      address: payload.address || null,
      street_or_landmark: payload.streetOrLandmark || null,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      location_visibility: payload.locationVisibility,
      location_precision: resolveEffectiveLocationPrecision(
        payload.latitude,
        payload.longitude,
        payload.locationVisibility,
      ),
      coordinate_status:
        (existing.latitude ?? null) === (payload.latitude ?? null) &&
        (existing.longitude ?? null) === (payload.longitude ?? null) &&
        existing.coordinateStatus === 'verified'
          ? 'verified'
          : resolveEffectiveCoordinateStatus(payload.latitude, payload.longitude),
      coordinate_source:
        payload.coordinateSource ??
        (payload.latitude !== null && payload.latitude !== undefined ? 'owner_pin' : 'none'),
      bedrooms: payload.bedrooms ?? null,
      bathrooms: payload.bathrooms ?? null,
      toilets: payload.toilets ?? null,
      building_size_sqm: payload.buildingSizeSqm ?? null,
      land_size_sqm: payload.landSizeSqm ?? null,
      furnished_status: payload.categorySlug === 'land-buy' ? 'not_applicable' : payload.furnishedStatus,
      land_dimensions: payload.landDimensions || null,
      zoning_type: payload.zoningType ?? null,
      land_documentation: payload.landDocumentation ?? null,
      additional_notes: payload.additionalNotes || null,
      guesthouse_max_guests: payload.guesthouseMaxGuests ?? null,
      guesthouse_rooms_count: payload.guesthouseRoomsCount ?? null,
      is_negotiable: Boolean(payload.isNegotiable),
      price_per_sqm_minor_units: computePricePerSqmMinorUnits(
        payload.priceMinorUnits,
        payload.categorySlug === 'land-buy' ? payload.landSizeSqm : (payload.buildingSizeSqm ?? payload.landSizeSqm),
      ),
      ready_for_occupation: payload.readyForOccupation ?? null,
      moderation_status: nextStatus,
      published_at: nextStatus === 'pending_review' ? null : existing.publishedAt,
      submitted_at: nextStatus === 'pending_review' ? nowIso : existing.submittedAt ?? null,
      wizard_step: payload.wizardStep,
    };

    const { error: updateErr } = await executePropertyQueryWithExtendedFallback((useExtended) =>
      serviceClient
        .from('properties')
        .update(useExtended ? updatePayload : stripExtendedLocationColumns(updatePayload))
        .eq('id', propertyId),
    );

    if (updateErr) {
      res.status(400).json({ error: updateErr.message });
      return;
    }

    await syncPhase5CategorySpecifications(serviceClient, propertyId, payload);

    // Replace amenities cleanly
    await serviceClient.from('property_amenities').delete().eq('property_id', propertyId);
    if (payload.amenities.length > 0) {
      const { data: amenityRows } = await serviceClient
        .from('amenities')
        .select('id')
        .in('slug', payload.amenities);
      if (amenityRows && amenityRows.length > 0) {
        await serviceClient.from('property_amenities').insert(
          amenityRows.map((a) => ({ property_id: propertyId, amenity_id: a.id })),
        );
      }
    }

    // Replace media metadata if submitted
    if (payload.media.length > 0) {
      await serviceClient.from('property_images').delete().eq('property_id', propertyId);
      const rows = payload.media.map((m, idx) => ({
        property_id: propertyId,
        storage_path: m.storagePath,
        public_url: null,
        media_type: m.mediaType,
        storage_bucket: m.storageBucket,
        mime_type: m.mimeType,
        file_size_bytes: m.fileSizeBytes,
        width: m.width ?? null,
        height: m.height ?? null,
        duration_seconds: m.durationSeconds ?? null,
        caption: m.caption ?? null,
        is_cover: m.mediaType === 'image' ? m.isCover : false,
        sort_order: m.sortOrder ?? idx,
        uploaded_by: userId,
      }));
      if (!rows.some((r) => r.is_cover && r.media_type === 'image')) {
        const firstImg = rows.find((r) => r.media_type === 'image');
        if (firstImg) firstImg.is_cover = true;
      }
      await serviceClient.from('property_images').insert(rows);
    }

    if (nextStatus === 'pending_review' && nextStatus !== existing.moderationStatus) {
      const { count: prevSubCount } = await serviceClient
        .from('listing_submissions')
        .select('id', { count: 'exact', head: true })
        .eq('property_id', propertyId);

      await Promise.all([
        serviceClient.from('listing_submissions').insert({
          property_id: propertyId,
          submitted_by_user_id: userId,
          agency_id: payload.agencyId ?? existing.agencyId,
          advertiser_role: payload.advertiserRole,
          submission_number: (prevSubCount ?? 0) + 1,
          snapshot: { title: payload.title, priceMinorUnits: payload.priceMinorUnits, reason: wasPublic ? 'material_edit_reapproval' : 'resubmission' },
        }),
        dispatchPlatformNotification(serviceClient, {
          userId: existing.ownerId,
          propertyId,
          type: 'listing_submitted',
          titleEn: wasPublic ? 'Edited listing awaiting re-approval' : 'Listing submitted for review',
          titleFr: wasPublic ? 'Annonce modifiee en attente de re-validation' : 'Annonce soumise pour validation',
          bodyEn: wasPublic
            ? `Material edits to "${payload.title}" require administrator re-approval before public visibility.`
            : `Your listing "${payload.title}" has been submitted for administrator approval.`,
          bodyFr: wasPublic
            ? `Les modifications sur "${payload.title}" necessitent une nouvelle validation admin.`
            : `Votre annonce "${payload.title}" a ete soumise pour validation.`,
        }),
      ]);
    }

    res.json({
      id: propertyId,
      moderationStatus: nextStatus,
      reapprovalRequired: wasPublic && materialChanged,
    });
  });

  // ============================================================================
  // 5. OWNER & AGENCY STATUS-GATED ACTIONS
  // ============================================================================
  router.post('/owner/properties/:id/actions', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const parsed = ownerListingActionSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid property UUID.' : (parsed.error.issues[0]?.message ?? 'Invalid action.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const userId = req.authUserId;
    const access = await canUserManageProperty(serviceClient, propertyId, userId);
    if (!access.allowed || !access.propertyRow) {
      res.status(403).json({ error: 'Forbidden: you do not manage this listing.' });
      return;
    }

    const prop = mapSupabasePropertyRow(access.propertyRow);
    const { action, assignedAgentUserId } = parsed.data;

    if (action === 'withdraw') {
      if (prop.moderationStatus === 'suspended') {
        res.status(400).json({ error: 'Suspended listings cannot be withdrawn by the owner.' });
        return;
      }
      await serviceClient
        .from('properties')
        .update({
          moderation_status: 'withdrawn',
          availability_status: 'unavailable',
          published_at: null,
        })
        .eq('id', propertyId);

      res.json({ ok: true, moderationStatus: 'withdrawn', availabilityStatus: 'unavailable' });
      return;
    }

    if (action === 'mark_unavailable') {
      await serviceClient
        .from('properties')
        .update({ availability_status: 'unavailable' })
        .eq('id', propertyId);

      res.json({ ok: true, moderationStatus: prop.moderationStatus, availabilityStatus: 'unavailable' });
      return;
    }

    if (action === 'mark_available' || action === 'reopen_available') {
      if (!['approved', 'published', 'active', 'under_offer'].includes(prop.moderationStatus)) {
        res.status(400).json({ error: 'Only approved or active listings can be marked available.' });
        return;
      }
      await serviceClient
        .from('properties')
        .update({
          availability_status: 'available',
          moderation_status: prop.moderationStatus === 'under_offer' ? 'published' : prop.moderationStatus,
        })
        .eq('id', propertyId);

      res.json({
        ok: true,
        moderationStatus: prop.moderationStatus === 'under_offer' ? 'published' : prop.moderationStatus,
        availabilityStatus: 'available',
      });
      return;
    }

    if (action === 'mark_under_offer') {
      if (!['approved', 'published', 'active'].includes(prop.moderationStatus)) {
        res.status(400).json({ error: 'Only published or active listings can be marked under offer.' });
        return;
      }
      await serviceClient
        .from('properties')
        .update({ moderation_status: 'under_offer', availability_status: 'available' })
        .eq('id', propertyId);

      res.json({ ok: true, moderationStatus: 'under_offer', availabilityStatus: 'available' });
      return;
    }

    if (action === 'declare_sold') {
      if (!['approved', 'published', 'active', 'under_offer'].includes(prop.moderationStatus)) {
        res.status(400).json({ error: 'Only active or under-offer listings can be declared sold.' });
        return;
      }
      const nowIso = new Date().toISOString();
      await serviceClient
        .from('properties')
        .update({
          moderation_status: 'sold',
          availability_status: 'sold',
          sold_declared_at: nowIso,
          sold_declared_by: userId,
        })
        .eq('id', propertyId);

      await dispatchPlatformNotification(serviceClient, {
        userId: prop.ownerId,
        propertyId,
        type: 'listing_marked_sold',
        titleEn: 'Listing marked as sold (seller declared)',
        titleFr: 'Bien declare vendu',
        bodyEn: `"${prop.title}" has been marked sold as declared by seller/agency and removed from active discovery.`,
        bodyFr: `"${prop.title}" a ete declare vendu et retire des recherches actives.`,
        sendEmail: true,
      });

      res.json({ ok: true, moderationStatus: 'sold', availabilityStatus: 'sold', soldDeclaredAt: nowIso });
      return;
    }

    if (action === 'resubmit') {
      if (!['rejected', 'needs_correction', 'withdrawn', 'expired'].includes(prop.moderationStatus)) {
        res.status(400).json({ error: `Cannot resubmit listing from status ${prop.moderationStatus}.` });
        return;
      }
      const nowIso = new Date().toISOString();
      await serviceClient
        .from('properties')
        .update({
          moderation_status: 'pending_review',
          availability_status: 'available',
          submitted_at: nowIso,
          published_at: null,
        })
        .eq('id', propertyId);

      await dispatchPlatformNotification(serviceClient, {
        userId: prop.ownerId,
        propertyId,
        type: 'listing_submitted',
        titleEn: 'Listing resubmitted for approval',
        titleFr: 'Annonce soumise a nouveau',
        bodyEn: `"${prop.title}" has been resubmitted to the administrator queue.`,
        bodyFr: `"${prop.title}" a ete soumise a nouveau pour validation.`,
      });

      res.json({ ok: true, moderationStatus: 'pending_review' });
      return;
    }

    if (action === 'delete_draft') {
      if (prop.moderationStatus !== 'draft') {
        res.status(400).json({ error: 'Only draft listings can be permanently deleted; use Withdraw for submitted/published listings.' });
        return;
      }
      await serviceClient
        .from('properties')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', propertyId);

      res.json({ ok: true, deleted: true });
      return;
    }

    if (action === 'duplicate') {
      const { data: rawSource } = await serviceClient
        .from('properties')
        .select('*')
        .eq('id', propertyId)
        .single();

      if (!rawSource) {
        res.status(404).json({ error: 'Source listing not found.' });
        return;
      }

      const clonePayload: Record<string, unknown> = {
        owner_user_id: userId,
        agency_id: rawSource.agency_id,
        category_id: rawSource.category_id,
        country_id: rawSource.country_id,
        region_id: rawSource.region_id,
        city_id: rawSource.city_id,
        title: `${String(rawSource.title)} (Copy)`.slice(0, 140),
        description: rawSource.description,
        property_type: rawSource.property_type,
        listing_type: rawSource.listing_type,
        property_condition: rawSource.property_condition ?? 'good',
        advertiser_role: rawSource.advertiser_role ?? 'individual_owner',
        price_minor_units: rawSource.price_minor_units,
        currency_code: rawSource.currency_code,
        rental_period: rawSource.rental_period,
        division: rawSource.division ?? null,
        subdivision: rawSource.subdivision ?? null,
        neighbourhood: rawSource.neighbourhood,
        street_name: rawSource.street_name ?? null,
        address: rawSource.address,
        street_or_landmark: rawSource.street_or_landmark ?? null,
        latitude: rawSource.latitude,
        longitude: rawSource.longitude,
        location_visibility: rawSource.location_visibility ?? 'approximate',
        location_precision: rawSource.location_precision ?? (rawSource.latitude != null ? 'approximate' : 'missing'),
        coordinate_status: rawSource.latitude != null ? 'unverified' : 'missing',
        coordinate_source: rawSource.coordinate_source ?? 'none',
        bedrooms: rawSource.bedrooms,
        bathrooms: rawSource.bathrooms,
        toilets: rawSource.toilets,
        land_size_sqm: rawSource.land_size_sqm,
        building_size_sqm: rawSource.building_size_sqm,
        furnished_status: rawSource.furnished_status,
        land_dimensions: rawSource.land_dimensions,
        zoning_type: rawSource.zoning_type,
        land_documentation: rawSource.land_documentation,
        additional_notes: rawSource.additional_notes,
        guesthouse_max_guests: rawSource.guesthouse_max_guests,
        guesthouse_rooms_count: rawSource.guesthouse_rooms_count,
        availability_status: 'available',
        moderation_status: 'draft',
        featured_status: false,
        published_at: null,
        wizard_step: 9,
      };

      const { data: cloned, error: cloneErr } = await executePropertyQueryWithExtendedFallback((useExtended) =>
        serviceClient
          .from('properties')
          .insert(useExtended ? clonePayload : stripExtendedLocationColumns(clonePayload))
          .select('id')
          .single(),
      );

      if (cloneErr || !cloned) {
        res.status(400).json({ error: cloneErr?.message ?? 'Unable to duplicate listing.' });
        return;
      }

      res.status(201).json({ ok: true, duplicatedPropertyId: cloned.id });
      return;
    }

    if (action === 'assign_agent') {
      if (!prop.agencyId || !access.isAgencyAdmin) {
        res.status(403).json({ error: 'Only agency owners or managers can assign responsible agents.' });
        return;
      }
      if (assignedAgentUserId) {
        const { data: agentMember } = await serviceClient
          .from('agency_members')
          .select('id')
          .eq('agency_id', prop.agencyId)
          .eq('user_id', assignedAgentUserId)
          .eq('status', 'active')
          .is('deleted_at', null)
          .maybeSingle();
        if (!agentMember) {
          res.status(400).json({ error: 'Target agent is not an active member of this agency.' });
          return;
        }
      }
      await serviceClient
        .from('properties')
        .update({ assigned_agent_user_id: assignedAgentUserId ?? null })
        .eq('id', propertyId);

      res.json({ ok: true, assignedAgentUserId: assignedAgentUserId ?? null });
    }
  });

  // ============================================================================
  // 6. SECURE MEDIA UPLOAD URLS, METADATA, COVER SELECTION & REORDERING
  // ============================================================================
  router.post('/owner/media/signed-upload', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const parsed = signedUploadRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid media upload descriptor.' });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Storage service unavailable.' });
      return;
    }

    const { propertyId, mediaType, mimeType } = parsed.data;
    const access = await canUserManageProperty(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot upload media to a listing you do not manage.' });
      return;
    }

    const bucket = mediaType === 'video' ? 'property-videos' : 'property-images';
    const ext = extensionFromMime(mimeType);
    const storagePath = `${req.authUserId}/${propertyId}/${crypto.randomUUID()}.${ext}`;

    const { data, error } = await serviceClient.storage.from(bucket).createSignedUploadUrl(storagePath);
    if (error || !data) {
      res.status(400).json({ error: error?.message ?? 'Unable to generate signed upload URL.' });
      return;
    }

    res.json({
      bucket,
      storagePath,
      signedUrl: data.signedUrl,
      token: data.token,
    });
  });

  router.post('/owner/properties/:id/media', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const propertyId = req.params.id;
    const parsed = mediaDescriptorSchema.safeParse(req.body);
    if (!parsed.success || !UUID_RE.test(propertyId)) {
      res.status(400).json({ error: parsed.success ? 'Invalid property UUID.' : (parsed.error.issues[0]?.message ?? 'Invalid media metadata.') });
      return;
    }

    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const access = await canUserManageProperty(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot attach media to this listing.' });
      return;
    }

    const item = parsed.data;
    const expectedPrefix = `${req.authUserId}/${propertyId}/`;
    if (!item.storagePath.startsWith(expectedPrefix) && !item.storagePath.includes(`/${propertyId}/`)) {
      res.status(403).json({ error: 'Invalid storage path ownership scope.' });
      return;
    }

    if (item.isCover && item.mediaType === 'image') {
      await serviceClient
        .from('property_images')
        .update({ is_cover: false })
        .eq('property_id', propertyId);
    }

    const { data: inserted, error } = await serviceClient
      .from('property_images')
      .insert({
        property_id: propertyId,
        storage_path: item.storagePath,
        public_url: null,
        media_type: item.mediaType,
        storage_bucket: item.storageBucket,
        mime_type: item.mimeType,
        file_size_bytes: item.fileSizeBytes,
        width: item.width ?? null,
        height: item.height ?? null,
        duration_seconds: item.durationSeconds ?? null,
        caption: item.caption ?? null,
        is_cover: item.mediaType === 'image' ? item.isCover : false,
        sort_order: item.sortOrder,
        uploaded_by: req.authUserId,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      res.status(400).json({ error: error?.message ?? 'Unable to record media.' });
      return;
    }

    const { data: signed } = await serviceClient.storage
      .from(item.storageBucket)
      .createSignedUrl(item.storagePath, 3600);

    res.status(201).json({
      media: {
        id: inserted.id,
        propertyId: inserted.property_id,
        storagePath: inserted.storage_path,
        publicUrl: signed?.signedUrl ?? null,
        mediaType: inserted.media_type,
        storageBucket: inserted.storage_bucket,
        mimeType: inserted.mime_type,
        fileSizeBytes: inserted.file_size_bytes,
        isCover: inserted.is_cover,
        sortOrder: inserted.sort_order,
      },
    });
  });

  router.delete('/owner/properties/:id/media/:mediaId', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const { id: propertyId, mediaId } = req.params;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(propertyId) || !UUID_RE.test(mediaId)) {
      res.status(400).json({ error: 'Invalid media deletion request.' });
      return;
    }

    const access = await canUserManageProperty(serviceClient, propertyId, req.authUserId);
    if (!access.allowed) {
      res.status(403).json({ error: 'Forbidden: cannot modify media on this listing.' });
      return;
    }

    const { data: mediaRow } = await serviceClient
      .from('property_images')
      .select('id, storage_path, storage_bucket')
      .eq('id', mediaId)
      .eq('property_id', propertyId)
      .maybeSingle();

    if (!mediaRow) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }

    if (mediaRow.storage_path && !String(mediaRow.storage_path).startsWith('http')) {
      const bucket = String(mediaRow.storage_bucket || 'property-images');
      await serviceClient.storage.from(bucket).remove([String(mediaRow.storage_path)]);
    }

    await serviceClient.from('property_images').delete().eq('id', mediaId).eq('property_id', propertyId);
    res.json({ ok: true });
  });

  // ============================================================================
  // 7. IN-APP OWNER NOTIFICATIONS
  // ============================================================================
  router.get('/owner/notifications', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId) {
      res.status(503).json({ error: 'Database unavailable.' });
      return;
    }

    const { data, error } = await serviceClient
      .from('notifications')
      .select('*')
      .eq('user_id', req.authUserId)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ notifications: data ?? [] });
  });

  router.post('/owner/notifications/:id/read', requireAuthenticatedUser, async (req: MarketplaceAuthRequest, res) => {
    const notifId = req.params.id;
    const serviceClient = createServiceClient();
    if (!serviceClient || !req.authUserId || !UUID_RE.test(notifId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    await serviceClient
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notifId)
      .eq('user_id', req.authUserId);

    res.json({ ok: true });
  });

  return router;
}
