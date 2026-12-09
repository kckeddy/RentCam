import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { getAllowedOwnerActions, MEDIA_CONSTRAINTS } from '../../../shared/constants/marketplace';
import {
  hasMaterialListingChanges,
  listingDraftSaveSchema,
  ownerListingActionSchema,
  phase3PropertySubmissionSchema,
} from '../../../shared/validation/marketplace';
import {
  computePricePerSqmMinorUnits,
  convertSqmToHectares,
} from '../../../shared/validation/transactions';
import type {
  AgencyMembershipOption,
  ListingDraftRecord,
  ListingStatusHistoryItem,
  OwnerDashboardStats,
  OwnerListingAction,
  OwnerNotificationItem,
  PropertyListing,
  WizardMediaItem,
} from '../../../shared/types/marketplace';
import { mapMobileRowToPropertyListing, resolveMobileSignedMedia } from './marketplace';

const OWNER_PROPERTY_SELECT = `
  id, owner_user_id, agency_id, assigned_agent_user_id, title, description, property_type, listing_type,
  price_minor_units, currency_code, rental_period, neighbourhood, address,
  latitude, longitude, bedrooms, bathrooms, toilets, land_size_sqm, building_size_sqm,
  furnished_status, property_condition, advertiser_role, land_dimensions, zoning_type,
  land_documentation, additional_notes, rejection_reason, moderation_notes, submitted_at, wizard_step,
  availability_status, moderation_status, featured_status,
  view_count, is_negotiable, price_per_sqm_minor_units, ready_for_occupation, sold_declared_at,
  guesthouse_max_guests, guesthouse_rooms_count, created_at, updated_at,
  published_at, expires_at, deleted_at,
  property_categories(slug),
  countries(iso_code),
  regions(code),
  cities(slug, name_en),
  profiles!properties_owner_user_id_fkey(id, full_name, primary_account_category, verification_status),
  agencies(id, name, verification_status),
  property_images(id, property_id, storage_path, public_url, caption, is_cover, sort_order, media_type, storage_bucket, mime_type, file_size_bytes, width, height, duration_seconds),
  property_amenities(amenities(slug)),
  property_sale_details(*),
  land_specifications(*),
  commercial_specifications(*)
`;

export interface OwnerDashboardData {
  stats: OwnerDashboardStats;
  listings: PropertyListing[];
  drafts: ListingDraftRecord[];
  agencies: AgencyMembershipOption[];
  notifications: OwnerNotificationItem[];
  unreadNotificationsCount: number;
}

export async function fetchUserAgencies(userId: string): Promise<AgencyMembershipOption[]> {
  if (!supabase || !userId) return [];
  const { data: memberships } = await supabase
    .from('agency_members')
    .select('agency_id, member_role, status, agencies(id, name, verification_status)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);

  if (!memberships || memberships.length === 0) return [];

  const agencyIds = memberships.map((m) => String(m.agency_id));
  const { data: allMembers } = await supabase
    .from('agency_members')
    .select('agency_id, user_id, member_role, status, profiles!agency_members_user_id_fkey(full_name, email)')
    .in('agency_id', agencyIds)
    .eq('status', 'active')
    .is('deleted_at', null);

  return memberships.map((m) => {
    const agencyRel = m.agencies as unknown as {
      id?: string;
      name?: string;
      verification_status?: string;
    } | null;
    const role = String(m.member_role ?? 'agent') as AgencyMembershipOption['memberRole'];
    const membersForAgency = (allMembers ?? [])
      .filter((am) => String(am.agency_id) === String(m.agency_id))
      .map((am) => {
        const prof = am.profiles as unknown as { full_name?: string; email?: string } | null;
        return {
          userId: String(am.user_id),
          fullName: String(prof?.full_name ?? 'Agency Member'),
          email: String(prof?.email ?? ''),
          agencyRole: String(am.member_role ?? 'agent') as 'owner' | 'manager' | 'agent' | 'staff',
        };
      });

    return {
      id: String(agencyRel?.id ?? m.agency_id),
      name: String(agencyRel?.name ?? 'Verified Agency'),
      verificationStatus: (agencyRel?.verification_status ?? 'unverified') as AgencyMembershipOption['verificationStatus'],
      memberRole: role,
      canAssignAgents: role === 'owner' || role === 'manager',
      members: membersForAgency,
    };
  });
}

export async function fetchOwnerDashboardData(
  userId: string,
  agencyIdFilter?: string | null,
): Promise<{ data?: OwnerDashboardData; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };

  const agencies = await fetchUserAgencies(userId);
  const memberAgencyIds = agencies.map((a) => a.id);

  let propsQuery = supabase
    .from('properties')
    .select(OWNER_PROPERTY_SELECT)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false });

  if (agencyIdFilter && memberAgencyIds.includes(agencyIdFilter)) {
    propsQuery = propsQuery.eq('agency_id', agencyIdFilter);
  } else if (memberAgencyIds.length > 0) {
    propsQuery = propsQuery.or(
      `owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId},agency_id.in.(${memberAgencyIds.join(',')})`,
    );
  } else {
    propsQuery = propsQuery.or(`owner_user_id.eq.${userId},assigned_agent_user_id.eq.${userId}`);
  }

  let draftsQuery = supabase
    .from('property_listing_drafts')
    .select('*')
    .order('updated_at', { ascending: false });

  if (agencyIdFilter && memberAgencyIds.includes(agencyIdFilter)) {
    draftsQuery = draftsQuery.eq('agency_id', agencyIdFilter);
  } else {
    draftsQuery = draftsQuery.eq('owner_user_id', userId);
  }

  const [{ data: propRows, error: propErr }, { data: draftRows }, { data: notifRows }] =
    await Promise.all([
      propsQuery,
      draftsQuery,
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

  if (propErr) {
    return { error: propErr.message };
  }

  const rawListings = (propRows ?? []).map((row) =>
    mapMobileRowToPropertyListing(row as Record<string, unknown>),
  );

  // Real enquiry counts grouped by property_id
  const propIds = rawListings.map((l) => l.id);
  const enquiryCountsByProp: Record<string, number> = {};
  let totalEnquiries = 0;
  if (propIds.length > 0) {
    const { data: eqRows } = await supabase
      .from('enquiries')
      .select('property_id')
      .in('property_id', propIds);
    for (const row of eqRows ?? []) {
      const pid = String(row.property_id);
      enquiryCountsByProp[pid] = (enquiryCountsByProp[pid] ?? 0) + 1;
      totalEnquiries += 1;
    }
  }

  // Resolve assigned agent names from agency members if available
  const memberNameById = new Map<string, string>();
  for (const ag of agencies) {
    for (const m of ag.members) {
      memberNameById.set(m.userId, m.fullName);
    }
  }

  const enriched = rawListings.map((item) => ({
    ...item,
    enquiriesCount: enquiryCountsByProp[item.id] ?? 0,
    assignedAgentName: item.assignedAgentUserId
      ? memberNameById.get(item.assignedAgentUserId) ?? null
      : null,
  }));

  const listings = await resolveMobileSignedMedia(enriched);

  const drafts: ListingDraftRecord[] = (draftRows ?? []).map((d) => ({
    id: String(d.id),
    ownerUserId: String(d.owner_user_id),
    agencyId: d.agency_id ? String(d.agency_id) : null,
    propertyId: d.property_id ? String(d.property_id) : null,
    categorySlug: (d.category_slug ?? null) as ListingDraftRecord['categorySlug'],
    wizardStep: Number(d.wizard_step ?? 1),
    titlePreview: String(d.title_preview ?? 'Untitled draft'),
    draftPayload: (d.draft_payload ?? {}) as ListingDraftRecord['draftPayload'],
    createdAt: String(d.created_at),
    updatedAt: String(d.updated_at),
  }));

  const notifications: OwnerNotificationItem[] = (notifRows ?? []).map((n) => ({
    id: String(n.id),
    userId: String(n.user_id),
    propertyId: n.property_id ? String(n.property_id) : null,
    type: String(n.type) as OwnerNotificationItem['type'],
    titleEn: String(n.title_en ?? ''),
    titleFr: String(n.title_fr ?? ''),
    bodyEn: String(n.body_en ?? ''),
    bodyFr: String(n.body_fr ?? ''),
    isRead: Boolean(n.is_read),
    readAt: n.read_at ? String(n.read_at) : null,
    createdAt: String(n.created_at),
  }));

  const stats: OwnerDashboardStats = {
    total: listings.length,
    published: listings.filter(
      (l) =>
        (l.moderationStatus === 'published' ||
          l.moderationStatus === 'approved' ||
          l.moderationStatus === 'active' ||
          l.moderationStatus === 'under_offer') &&
        l.availabilityStatus === 'available',
    ).length,
    pending: listings.filter((l) => l.moderationStatus === 'pending_review').length,
    drafts:
      listings.filter((l) => l.moderationStatus === 'draft').length +
      drafts.filter((d) => !d.propertyId).length,
    rejected: listings.filter(
      (l) => l.moderationStatus === 'rejected' || l.moderationStatus === 'needs_correction',
    ).length,
    unavailable: listings.filter(
      (l) =>
        l.moderationStatus === 'withdrawn' ||
        l.moderationStatus === 'suspended' ||
        l.moderationStatus === 'expired' ||
        l.moderationStatus === 'sold' ||
        l.availabilityStatus !== 'available',
    ).length,
    totalEnquiries,
  };

  return {
    data: {
      stats,
      listings,
      drafts,
      agencies,
      notifications,
      unreadNotificationsCount: notifications.filter((n) => !n.isRead).length,
    },
  };
}

export async function fetchOwnerPropertyForEdit(
  propertyId: string,
): Promise<{ listing?: PropertyListing; history?: ListingStatusHistoryItem[]; error?: string }> {
  if (!supabase) return { error: 'Supabase not configured.' };

  const [{ data: propRow, error }, { data: histRows }] = await Promise.all([
    supabase.from('properties').select(OWNER_PROPERTY_SELECT).eq('id', propertyId).maybeSingle(),
    supabase
      .from('listing_status_history')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false }),
  ]);

  if (error || !propRow) {
    return { error: error?.message ?? 'Property not found.' };
  }

  const [withUrls] = await resolveMobileSignedMedia([
    mapMobileRowToPropertyListing(propRow as Record<string, unknown>),
  ]);

  const history: ListingStatusHistoryItem[] = (histRows ?? []).map((h) => ({
    id: String(h.id),
    propertyId: String(h.property_id),
    fromStatus: h.from_status ? String(h.from_status) : null,
    toStatus: String(h.to_status),
    actorUserId: h.actor_user_id ? String(h.actor_user_id) : null,
    actorRole: h.actor_role ? String(h.actor_role) : null,
    reason: h.reason ? String(h.reason) : null,
    notes: h.notes ? String(h.notes) : null,
    createdAt: String(h.created_at),
  }));

  return { listing: withUrls, history };
}

export async function saveMobileWizardDraft(
  userId: string,
  payload: unknown,
): Promise<{ draft?: ListingDraftRecord; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  const parsed = listingDraftSaveSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid draft payload.' };
  }

  const d = parsed.data;
  if (d.draftId) {
    const { data, error } = await supabase
      .from('property_listing_drafts')
      .update({
        agency_id: d.agencyId ?? null,
        property_id: d.propertyId ?? null,
        category_slug: d.categorySlug ?? null,
        wizard_step: d.wizardStep,
        title_preview: d.titlePreview || 'Untitled draft',
        draft_payload: d.draftPayload,
      })
      .eq('id', d.draftId)
      .eq('owner_user_id', userId)
      .select('*')
      .single();

    if (error || !data) return { error: error?.message ?? 'Could not save draft.' };
    return {
      draft: {
        id: String(data.id),
        ownerUserId: String(data.owner_user_id),
        agencyId: data.agency_id ? String(data.agency_id) : null,
        propertyId: data.property_id ? String(data.property_id) : null,
        categorySlug: (data.category_slug ?? null) as ListingDraftRecord['categorySlug'],
        wizardStep: Number(data.wizard_step ?? 1),
        titlePreview: String(data.title_preview ?? 'Untitled draft'),
        draftPayload: (data.draft_payload ?? {}) as ListingDraftRecord['draftPayload'],
        createdAt: String(data.created_at),
        updatedAt: String(data.updated_at),
      },
    };
  }

  const { data, error } = await supabase
    .from('property_listing_drafts')
    .insert({
      owner_user_id: userId,
      agency_id: d.agencyId ?? null,
      property_id: d.propertyId ?? null,
      category_slug: d.categorySlug ?? null,
      wizard_step: d.wizardStep,
      title_preview: d.titlePreview || 'Untitled draft',
      draft_payload: d.draftPayload,
    })
    .select('*')
    .single();

  if (error || !data) return { error: error?.message ?? 'Could not create draft.' };
  return {
    draft: {
      id: String(data.id),
      ownerUserId: String(data.owner_user_id),
      agencyId: data.agency_id ? String(data.agency_id) : null,
      propertyId: data.property_id ? String(data.property_id) : null,
      categorySlug: (data.category_slug ?? null) as ListingDraftRecord['categorySlug'],
      wizardStep: Number(data.wizard_step ?? 1),
      titlePreview: String(data.title_preview ?? 'Untitled draft'),
      draftPayload: (data.draft_payload ?? {}) as ListingDraftRecord['draftPayload'],
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    },
  };
}

export async function deleteMobileWizardDraft(
  userId: string,
  draftId: string,
): Promise<{ error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  const { error } = await supabase
    .from('property_listing_drafts')
    .delete()
    .eq('id', draftId)
    .eq('owner_user_id', userId);
  return error ? { error: error.message } : {};
}

async function syncMobilePhase5CategorySpecifications(
  propertyId: string,
  payload: ReturnType<typeof phase3PropertySubmissionSchema.parse>,
): Promise<void> {
  if (!supabase) return;

  if (payload.categorySlug === 'residential-buy' || payload.categorySlug === 'commercial-buy') {
    await supabase.from('property_sale_details').upsert(
      {
        property_id: propertyId,
        seller_type:
          payload.advertiserRole === 'agency_representative'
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
    await supabase.from('land_specifications').upsert(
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
    await supabase.from('commercial_specifications').upsert(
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

export async function submitOrSaveMobileProperty(
  userId: string,
  payload: unknown,
): Promise<{ id?: string; moderationStatus?: string; requiresReapproval?: boolean; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  const parsed = phase3PropertySubmissionSchema.safeParse(payload);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid listing details.' };
  }
  const d = parsed.data;

  // Idempotency guard on create
  if (!d.propertyId && d.idempotencyKey && !d.saveAsDraft) {
    const { data: existingIdem } = await supabase
      .from('properties')
      .select('id, moderation_status')
      .eq('owner_user_id', userId)
      .eq('idempotency_key', d.idempotencyKey)
      .maybeSingle();
    if (existingIdem) {
      return {
        id: String(existingIdem.id),
        moderationStatus: String(existingIdem.moderation_status),
      };
    }
  }

  // Verify agency membership if an agency is chosen
  if (d.agencyId) {
    const { data: mem } = await supabase
      .from('agency_members')
      .select('id')
      .eq('agency_id', d.agencyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();
    if (!mem) {
      return { error: 'You are not an active member of the selected agency.' };
    }
  }

  const [{ data: catRow }, { data: cmRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
    supabase.from('property_categories').select('id').eq('slug', d.categorySlug).maybeSingle(),
    supabase.from('countries').select('id').eq('iso_code', d.countryCode || 'CM').maybeSingle(),
    supabase.from('regions').select('id').eq('code', d.regionCode).maybeSingle(),
    supabase.from('cities').select('id').eq('slug', d.citySlug).maybeSingle(),
  ]);

  if (!catRow || !cmRow || !regRow || !cityRow) {
    return { error: 'Invalid category, region, or city selection.' };
  }

  let propertyId = d.propertyId ?? null;
  let targetModerationStatus: string = d.saveAsDraft ? 'draft' : 'pending_review';
  let requiresReapproval = false;

  const baseWrite: Record<string, unknown> = {
    agency_id: d.agencyId ?? null,
    assigned_agent_user_id: d.assignedAgentUserId ?? null,
    category_id: catRow.id,
    country_id: cmRow.id,
    region_id: regRow.id,
    city_id: cityRow.id,
    title: d.title,
    description: d.description,
    property_type: d.propertyType,
    listing_type: d.listingType,
    price_minor_units: d.priceMinorUnits,
    currency_code: d.currency,
    rental_period: d.listingType === 'buy' ? null : d.rentalPeriod ?? null,
    neighbourhood: d.neighbourhood || null,
    address: d.address || null,
    latitude: d.latitude ?? null,
    longitude: d.longitude ?? null,
    bedrooms: d.bedrooms ?? null,
    bathrooms: d.bathrooms ?? null,
    toilets: d.toilets ?? null,
    land_size_sqm: d.landSizeSqm ?? null,
    building_size_sqm: d.buildingSizeSqm ?? null,
    furnished_status: d.categorySlug === 'land-buy' ? 'not_applicable' : d.furnishedStatus,
    property_condition: d.propertyCondition,
    advertiser_role: d.advertiserRole,
    land_dimensions: d.landDimensions || null,
    zoning_type: d.zoningType ?? null,
    land_documentation: d.landDocumentation ?? null,
    additional_notes: d.additionalNotes || null,
    guesthouse_max_guests: d.guesthouseMaxGuests ?? null,
    guesthouse_rooms_count: d.guesthouseRoomsCount ?? null,
    is_negotiable: Boolean(d.isNegotiable),
    price_per_sqm_minor_units: computePricePerSqmMinorUnits(
      d.priceMinorUnits,
      d.categorySlug === 'land-buy' ? d.landSizeSqm : (d.buildingSizeSqm ?? d.landSizeSqm),
    ),
    ready_for_occupation: d.readyForOccupation ?? null,
    wizard_step: d.wizardStep,
  };

  if (propertyId) {
    const existingRes = await fetchOwnerPropertyForEdit(propertyId);
    if (existingRes.error || !existingRes.listing) {
      return { error: existingRes.error ?? 'Listing not found.' };
    }
    const existing = existingRes.listing;
    const isCurrentlyPublished =
      existing.moderationStatus === 'published' || existing.moderationStatus === 'approved';
    const materialChanged = hasMaterialListingChanges(existing, {
      title: d.title,
      description: d.description,
      categorySlug: d.categorySlug,
      propertyType: d.propertyType,
      listingType: d.listingType,
      priceMinorUnits: d.priceMinorUnits,
      currency: d.currency,
      rentalPeriod: d.listingType === 'buy' ? null : d.rentalPeriod ?? null,
      regionCode: d.regionCode,
      citySlug: d.citySlug,
      neighbourhood: d.neighbourhood || null,
      address: d.address || null,
      bedrooms: d.bedrooms ?? null,
      bathrooms: d.bathrooms ?? null,
      landSizeSqm: d.landSizeSqm ?? null,
      buildingSizeSqm: d.buildingSizeSqm ?? null,
      furnishedStatus: d.categorySlug === 'land-buy' ? 'not_applicable' : d.furnishedStatus,
      propertyCondition: d.propertyCondition,
      landDimensions: d.landDimensions || null,
      zoningType: d.zoningType ?? null,
      landDocumentation: d.landDocumentation ?? null,
    });

    if (!d.saveAsDraft) {
      if (isCurrentlyPublished && materialChanged) {
        targetModerationStatus = 'pending_review';
        requiresReapproval = true;
      } else if (isCurrentlyPublished && !materialChanged) {
        targetModerationStatus = existing.moderationStatus;
      } else {
        targetModerationStatus = 'pending_review';
      }
      baseWrite.submitted_at = new Date().toISOString();
    } else if (existing.moderationStatus === 'draft') {
      targetModerationStatus = 'draft';
    } else {
      targetModerationStatus = existing.moderationStatus;
    }

    baseWrite.moderation_status = targetModerationStatus;

    const { error: updErr } = await supabase
      .from('properties')
      .update(baseWrite)
      .eq('id', propertyId);

    if (updErr) return { error: updErr.message };
  } else {
    const { data: inserted, error: insErr } = await supabase
      .from('properties')
      .insert({
        ...baseWrite,
        owner_user_id: userId,
        availability_status: 'available',
        moderation_status: targetModerationStatus,
        featured_status: false,
        submitted_at: d.saveAsDraft ? null : new Date().toISOString(),
        idempotency_key: d.idempotencyKey ?? null,
      })
      .select('id, moderation_status')
      .single();

    if (insErr || !inserted) {
      return { error: insErr?.message ?? 'Unable to save property.' };
    }
    propertyId = String(inserted.id);
    targetModerationStatus = String(inserted.moderation_status);
  }

  await syncMobilePhase5CategorySpecifications(propertyId, d);

  // Sync media items (images + videos)
  await supabase.from('property_images').delete().eq('property_id', propertyId);
  if (d.media.length > 0) {
    await supabase.from('property_images').insert(
      d.media.map((m, idx) => ({
        property_id: propertyId,
        storage_path: m.storagePath,
        public_url: null,
        caption: m.caption ?? null,
        is_cover: m.isCover,
        sort_order: idx,
        media_type: m.mediaType,
        storage_bucket: m.storageBucket,
        mime_type: m.mimeType,
        file_size_bytes: m.fileSizeBytes,
        width: m.width ?? null,
        height: m.height ?? null,
        duration_seconds: m.durationSeconds ?? null,
      })),
    );
  } else if (d.imageUrls.length > 0) {
    await supabase.from('property_images').insert(
      d.imageUrls.map((url, idx) => ({
        property_id: propertyId,
        storage_path: url,
        public_url: url,
        is_cover: idx === 0,
        sort_order: idx,
        media_type: 'image',
        storage_bucket: 'property-images',
      })),
    );
  }

  // Sync amenities
  await supabase.from('property_amenities').delete().eq('property_id', propertyId);
  if (d.amenities.length > 0) {
    const { data: amenityRows } = await supabase
      .from('amenities')
      .select('id')
      .in('slug', d.amenities);
    if (amenityRows && amenityRows.length > 0) {
      await supabase.from('property_amenities').insert(
        amenityRows.map((a) => ({ property_id: propertyId, amenity_id: a.id })),
      );
    }
  }

  // Record submission + notification when submitted for admin review
  if (!d.saveAsDraft && targetModerationStatus === 'pending_review') {
    await Promise.all([
      supabase.from('listing_submissions').insert({
        property_id: propertyId,
        submitted_by_user_id: userId,
        agency_id: d.agencyId ?? null,
        advertiser_role: d.advertiserRole,
        submission_number: 1,
        idempotency_key: d.idempotencyKey ?? null,
        snapshot: { title: d.title, categorySlug: d.categorySlug, priceMinorUnits: d.priceMinorUnits },
      }),
      supabase.from('notifications').insert({
        user_id: userId,
        property_id: propertyId,
        type: 'listing_submitted',
        title_en: requiresReapproval ? 'Updated listing sent for re-approval' : 'Listing submitted for approval',
        title_fr: requiresReapproval ? 'Annonce mise a jour soumise pour revalidation' : 'Annonce soumise pour validation',
        body_en: `"${d.title}" is pending administrator review before appearing publicly.`,
        body_fr: `"${d.title}" est en attente de validation par un administrateur avant publication.`,
      }),
    ]);
  }

  if (d.draftId) {
    await supabase.from('property_listing_drafts').delete().eq('id', d.draftId).eq('owner_user_id', userId);
  }

  return { id: propertyId, moderationStatus: targetModerationStatus, requiresReapproval };
}

export async function performMobileOwnerAction(
  userId: string,
  propertyId: string,
  action: OwnerListingAction,
  options?: { assignedAgentUserId?: string | null },
): Promise<{ newId?: string; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required.' };
  const parsed = ownerListingActionSchema.safeParse({
    action,
    assignedAgentUserId: options?.assignedAgentUserId,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid listing action.' };
  }

  const existingRes = await fetchOwnerPropertyForEdit(propertyId);
  if (existingRes.error || !existingRes.listing) {
    return { error: existingRes.error ?? 'Listing not found.' };
  }
  const existing = existingRes.listing;
  const allowed = getAllowedOwnerActions(
    existing.moderationStatus,
    existing.availabilityStatus,
    existing.listingType,
  );

  if (action !== 'assign_agent' && !allowed.includes(action)) {
    return { error: `Action "${action}" is not permitted while status is "${existing.moderationStatus}".` };
  }

  if (action === 'delete_draft') {
    const { error } = await supabase
      .from('properties')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'withdraw') {
    const { error } = await supabase
      .from('properties')
      .update({ moderation_status: 'withdrawn', availability_status: 'unavailable' })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'mark_unavailable') {
    const { error } = await supabase
      .from('properties')
      .update({ availability_status: 'unavailable' })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'mark_available' || action === 'reopen_available') {
    const { error } = await supabase
      .from('properties')
      .update({
        availability_status: 'available',
        moderation_status: existing.moderationStatus === 'under_offer' ? 'published' : existing.moderationStatus,
      })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'mark_under_offer') {
    const { error } = await supabase
      .from('properties')
      .update({
        moderation_status: 'under_offer',
        availability_status: 'available',
      })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'declare_sold') {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('properties')
      .update({
        moderation_status: 'sold',
        availability_status: 'sold',
        sold_declared_at: nowIso,
        sold_declared_by: userId,
      })
      .eq('id', propertyId);
    if (error) return { error: error.message };
    await supabase.from('notifications').insert({
      user_id: existing.ownerId,
      property_id: propertyId,
      type: 'listing_marked_sold',
      title_en: 'Listing marked as sold (seller declared)',
      title_fr: 'Bien declare vendu',
      body_en: `"${existing.title}" has been marked sold as declared by seller/agency and removed from active discovery.`,
      body_fr: `"${existing.title}" a ete declare vendu et retire des recherches actives.`,
    });
    return {};
  }

  if (action === 'resubmit') {
    const { error } = await supabase
      .from('properties')
      .update({
        moderation_status: 'pending_review',
        availability_status: 'available',
        submitted_at: new Date().toISOString(),
      })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'assign_agent') {
    const { error } = await supabase
      .from('properties')
      .update({ assigned_agent_user_id: options?.assignedAgentUserId ?? null })
      .eq('id', propertyId);
    return error ? { error: error.message } : {};
  }

  if (action === 'duplicate') {
    const [{ data: catRow }, { data: cmRow }, { data: regRow }, { data: cityRow }] = await Promise.all([
      supabase.from('property_categories').select('id').eq('slug', existing.categorySlug).maybeSingle(),
      supabase.from('countries').select('id').eq('iso_code', existing.countryCode).maybeSingle(),
      supabase.from('regions').select('id').eq('code', existing.regionCode).maybeSingle(),
      supabase.from('cities').select('id').eq('slug', existing.citySlug).maybeSingle(),
    ]);
    if (!catRow || !cmRow || !regRow || !cityRow) {
      return { error: 'Failed to copy location or category.' };
    }
    const { data: cloned, error } = await supabase
      .from('properties')
      .insert({
        owner_user_id: userId,
        agency_id: existing.agencyId,
        category_id: catRow.id,
        country_id: cmRow.id,
        region_id: regRow.id,
        city_id: cityRow.id,
        title: `${existing.title} (Copy)`.slice(0, 140),
        description: existing.description,
        property_type: existing.propertyType,
        listing_type: existing.listingType,
        price_minor_units: existing.priceMinorUnits,
        currency_code: existing.currency,
        rental_period: existing.rentalPeriod,
        neighbourhood: existing.neighbourhood,
        address: existing.address,
        latitude: existing.latitude,
        longitude: existing.longitude,
        bedrooms: existing.bedrooms,
        bathrooms: existing.bathrooms,
        toilets: existing.toilets,
        land_size_sqm: existing.landSizeSqm,
        building_size_sqm: existing.buildingSizeSqm,
        furnished_status: existing.furnishedStatus,
        property_condition: existing.propertyCondition ?? 'good',
        advertiser_role: existing.advertiserRole ?? 'individual_owner',
        land_dimensions: existing.landDimensions ?? null,
        zoning_type: existing.zoningType ?? null,
        land_documentation: existing.landDocumentation ?? null,
        additional_notes: existing.additionalNotes ?? null,
        guesthouse_max_guests: existing.guesthouseMaxGuests,
        guesthouse_rooms_count: existing.guesthouseRoomsCount,
        availability_status: 'available',
        moderation_status: 'draft',
        featured_status: false,
        wizard_step: 9,
      })
      .select('id')
      .single();

    if (error || !cloned) return { error: error?.message ?? 'Could not duplicate listing.' };
    return { newId: String(cloned.id) };
  }

  return {};
}

export async function markMobileNotificationRead(
  userId: string,
  notificationId?: string,
): Promise<void> {
  if (!supabase || !userId) return;
  if (notificationId) {
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notificationId)
      .eq('user_id', userId);
  } else {
    await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('is_read', false);
  }
}

export interface MobilePickMediaAsset {
  file?: File;
  uri?: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  mediaType: 'image' | 'video';
}

async function optimizeWebImageIfNeeded(
  file: File,
): Promise<{ blob: Blob; mimeType: string; width?: number; height?: number }> {
  if (
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    !file.type.startsWith('image/') ||
    file.size <= 450 * 1024
  ) {
    return { blob: file, mimeType: file.type || 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: file, mimeType: file.type, width: img.width, height: img.height });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ blob: file, mimeType: file.type, width: targetW, height: targetH });
            return;
          }
          resolve({ blob, mimeType: outType, width: targetW, height: targetH });
        },
        outType,
        0.84,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: file.type || 'image/jpeg' });
    };
    img.src = objectUrl;
  });
}

export async function uploadMobilePropertyMedia(
  userId: string,
  propertyFolderId: string,
  asset: MobilePickMediaAsset,
  sortOrder: number,
  isCover: boolean,
  onProgress?: (pct: number) => void,
): Promise<{ item?: WizardMediaItem; error?: string }> {
  if (!supabase || !userId) return { error: 'Authentication required to upload media.' };

  const isVideo = asset.mediaType === 'video';
  const bucket = isVideo ? 'property-videos' : 'property-images';
  const allowedMimes: readonly string[] = isVideo
    ? MEDIA_CONSTRAINTS.allowedVideoMimeTypes
    : MEDIA_CONSTRAINTS.allowedImageMimeTypes;

  if (!allowedMimes.includes(asset.mimeType)) {
    return {
      error: isVideo
        ? 'Unsupported video format. Use MP4, WEBM, or MOV.'
        : 'Unsupported image format. Use JPEG, PNG, or WEBP.',
    };
  }

  onProgress?.(15);

  let uploadBody: Blob;
  let finalMime = asset.mimeType;
  let width: number | undefined;
  let height: number | undefined;

  if (asset.file) {
    if (!isVideo) {
      const opt = await optimizeWebImageIfNeeded(asset.file);
      uploadBody = opt.blob;
      finalMime = opt.mimeType;
      width = opt.width;
      height = opt.height;
    } else {
      uploadBody = asset.file;
    }
  } else if (asset.uri) {
    const resp = await fetch(asset.uri);
    uploadBody = await resp.blob();
  } else {
    return { error: 'No media file selected.' };
  }

  const maxBytes = isVideo ? MEDIA_CONSTRAINTS.maxVideoBytes : MEDIA_CONSTRAINTS.maxImageBytes;
  if (uploadBody.size > maxBytes) {
    return {
      error: isVideo ? 'Video exceeds 50 MB limit.' : 'Image exceeds 10 MB limit.',
    };
  }

  onProgress?.(45);

  const safeName = asset.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `${userId}/${propertyFolderId}/${Date.now()}-${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from(bucket)
    .upload(storagePath, uploadBody, {
      contentType: finalMime,
      upsert: false,
    });

  if (uploadErr) {
    return { error: uploadErr.message };
  }

  onProgress?.(85);
  const { data: signedData } = await supabase.storage.from(bucket).createSignedUrl(storagePath, 3600);
  onProgress?.(100);

  return {
    item: {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      mediaType: asset.mediaType,
      storageBucket: bucket,
      storagePath,
      previewUrl: signedData?.signedUrl ?? asset.uri ?? null,
      mimeType: finalMime,
      fileSizeBytes: uploadBody.size,
      width: width ?? null,
      height: height ?? null,
      isCover,
      sortOrder,
      uploadStatus: 'uploaded',
      progressPct: 100,
    },
  };
}
