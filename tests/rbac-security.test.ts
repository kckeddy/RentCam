import { describe, expect, it } from 'vitest';
import {
  canManageAgencyMembers,
  canSelfAssignCategory,
  hasAdminAccess,
  hasSuperAdminAccess,
  isPrivilegedRole,
} from '../shared/security/rbac';
import { registerSchema } from '../shared/validation/cameroon';

describe('RBAC & Privilege Escalation Guards', () => {
  it('blocks self-assignment of admin and super_admin roles', () => {
    expect(canSelfAssignCategory('admin')).toBe(false);
    expect(canSelfAssignCategory('super_admin')).toBe(false);
    expect(isPrivilegedRole('admin')).toBe(true);
    expect(isPrivilegedRole('super_admin')).toBe(true);
  });

  it('allows single-account progression across non-privileged marketplace categories', () => {
    expect(canSelfAssignCategory('regular_user')).toBe(true);
    expect(canSelfAssignCategory('property_owner')).toBe(true);
    expect(canSelfAssignCategory('independent_agent')).toBe(true);
    expect(canSelfAssignCategory('real_estate_agency')).toBe(true);
    expect(canSelfAssignCategory('guesthouse_operator')).toBe(true);
  });

  it('enforces admin and agency manager authorization checks', () => {
    expect(hasAdminAccess(['regular_user', 'property_owner'])).toBe(false);
    expect(hasAdminAccess(['admin'])).toBe(true);
    expect(hasAdminAccess(['super_admin'])).toBe(true);
    expect(hasSuperAdminAccess(['admin'])).toBe(false);
    expect(hasSuperAdminAccess(['super_admin'])).toBe(true);
    expect(canManageAgencyMembers('owner')).toBe(true);
    expect(canManageAgencyMembers('manager')).toBe(true);
    expect(canManageAgencyMembers('agent')).toBe(false);
    expect(canManageAgencyMembers('viewer')).toBe(false);
  });

  it('enforces strong password rules on registration', () => {
    const weak = registerSchema.safeParse({
      fullName: 'Jean Mbarga',
      email: 'jean@example.cm',
      password: 'password',
      confirmPassword: 'password',
      preferredLanguage: 'fr',
    });
    expect(weak.success).toBe(false);

    const strong = registerSchema.safeParse({
      fullName: 'Jean Mbarga',
      email: 'jean@example.cm',
      password: 'Password237',
      confirmPassword: 'Password237',
      preferredLanguage: 'fr',
    });
    expect(strong.success).toBe(true);
  });
});
