import type { AccountCategory, AgencyMemberRole, AppRole } from '../types/domain';

export const SELF_SERVICE_CATEGORIES: readonly AccountCategory[] = [
  'regular_user',
  'property_owner',
  'independent_agent',
  'real_estate_agency',
  'guesthouse_operator',
] as const;

export const PRIVILEGED_ROLES: readonly AppRole[] = ['admin', 'super_admin'] as const;

/**
 * Checks whether a user can adopt a category via self-service without a second account.
 * Admin and Super Admin roles are strictly excluded from self-assignment.
 */
export function canSelfAssignCategory(category: AccountCategory): boolean {
  return (SELF_SERVICE_CATEGORIES as readonly string[]).includes(category);
}

export function isPrivilegedRole(role: AppRole): boolean {
  return (PRIVILEGED_ROLES as readonly string[]).includes(role);
}

export function hasAdminAccess(roles: readonly AppRole[]): boolean {
  return roles.some((role) => role === 'admin' || role === 'super_admin');
}

export function hasSuperAdminAccess(roles: readonly AppRole[]): boolean {
  return roles.includes('super_admin');
}

export function canManageAgencyMembers(memberRole: AgencyMemberRole | null): boolean {
  return memberRole === 'owner' || memberRole === 'manager';
}

export const ACCOUNT_CATEGORY_METADATA: Record<
  AccountCategory,
  {
    code: AccountCategory;
    selfSelectable: boolean;
    titleEn: string;
    titleFr: string;
    descriptionEn: string;
    descriptionFr: string;
  }
> = {
  regular_user: {
    code: 'regular_user',
    selfSelectable: true,
    titleEn: 'Regular User',
    titleFr: 'Utilisateur standard',
    descriptionEn: 'Browse, rent, book guesthouses, or buy verified homes and land.',
    descriptionFr: 'Rechercher, louer, reserver une maison d’hotes ou acheter un bien.',
  },
  property_owner: {
    code: 'property_owner',
    selfSelectable: true,
    titleEn: 'Property Owner',
    titleFr: 'Proprietaire',
    descriptionEn: 'List houses, apartments, land, or commercial spaces you own directly.',
    descriptionFr: 'Publier directement vos maisons, appartements, terrains ou locaux.',
  },
  independent_agent: {
    code: 'independent_agent',
    selfSelectable: true,
    titleEn: 'Independent Agent',
    titleFr: 'Agent immobilier independant',
    descriptionEn: 'Represent property owners across Cameroon with verified credentials.',
    descriptionFr: 'Accompagner les proprietaires au Cameroun avec un profil verifie.',
  },
  real_estate_agency: {
    code: 'real_estate_agency',
    selfSelectable: true,
    titleEn: 'Real-Estate Agency',
    titleFr: 'Agence immobiliere',
    descriptionEn: 'Operate a company workspace with multi-member team permissions.',
    descriptionFr: 'Gerer un espace agence avec plusieurs collaborateurs autorises.',
  },
  guesthouse_operator: {
    code: 'guesthouse_operator',
    selfSelectable: true,
    titleEn: 'Guesthouse Operator',
    titleFr: "Gestionnaire de maison d'hotes",
    descriptionEn: 'Manage short-stay residences, furnished rooms, and guest bookings.',
    descriptionFr: 'Gerer des residences meublees, chambres et courts sejours.',
  },
  admin: {
    code: 'admin',
    selfSelectable: false,
    titleEn: 'Administrator',
    titleFr: 'Administrateur',
    descriptionEn: 'Assigned exclusively by trusted server operations.',
    descriptionFr: 'Attribue uniquement par une operation serveur de confiance.',
  },
  super_admin: {
    code: 'super_admin',
    selfSelectable: false,
    titleEn: 'Super Administrator',
    titleFr: 'Super administrateur',
    descriptionEn: 'Full platform governance and security oversight.',
    descriptionFr: 'Gouvernance complete de la plateforme et securite.',
  },
};
