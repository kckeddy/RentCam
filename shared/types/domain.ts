export type AccountCategory =
  | 'regular_user'
  | 'property_owner'
  | 'independent_agent'
  | 'real_estate_agency'
  | 'guesthouse_operator'
  | 'admin'
  | 'super_admin';

export type AppRole = AccountCategory;

export type VerificationStatus =
  | 'unverified'
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'suspended';

export type SupportedLanguage = 'en' | 'fr';

export type CurrencyCode = 'XAF' | 'XOF' | 'NGN' | 'KES' | 'GHS' | 'USD' | 'EUR';

export type AgencyMemberRole = 'owner' | 'manager' | 'agent' | 'viewer';

export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'removed';

export type MobileMoneyProviderCode = 'mtn_momo' | 'orange_money';

export interface Country {
  id: string;
  isoCode: string;
  iso3Code: string;
  nameEn: string;
  nameFr: string;
  phoneDialCode: string;
  phoneRegex: string;
  defaultCurrency: CurrencyCode;
  defaultLanguage: SupportedLanguage;
  isLaunchMarket: boolean;
  isActive: boolean;
}

export interface Region {
  id: string;
  countryCode: string;
  code: string;
  nameEn: string;
  nameFr: string;
  capitalCity: string;
}

export interface City {
  id: string;
  countryCode: string;
  regionCode: string;
  nameEn: string;
  nameFr: string;
  slug: string;
  isMajorHub: boolean;
}

export interface UserProfile {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  email: string;
  phoneNumber: string | null;
  phoneVerified: boolean;
  countryCode: string;
  regionCode: string | null;
  citySlug: string | null;
  preferredLanguage: SupportedLanguage;
  primaryAccountCategory: AccountCategory;
  verificationStatus: VerificationStatus;
  onboardingCompleted: boolean;
  isSuspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Agency {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string;
  registrationNumber: string | null;
  email: string;
  phoneNumber: string;
  countryCode: string;
  citySlug: string | null;
  addressLine: string | null;
  description: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface AgencyMember {
  id: string;
  agencyId: string;
  userId: string;
  memberRole: AgencyMemberRole;
  status: MembershipStatus;
  joinedAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorRole: AppRole | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  severity: 'info' | 'warning' | 'critical';
  metadata: Record<string, unknown>;
  createdAt: string;
}
