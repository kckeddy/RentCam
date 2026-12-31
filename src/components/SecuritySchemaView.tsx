import { Database, Lock, ShieldCheck } from 'lucide-react';
import { ACCOUNT_CATEGORY_METADATA } from '../../shared/security/rbac';
import type { SupportedLanguage } from '../../shared/types/domain';

const CORE_TABLES = [
  { name: 'profiles', rls: 'Owner + Admin read; Guard trigger blocks status/role tampering', scope: 'Phase 1' },
  { name: 'user_roles', rls: 'Owner read; Super Admin / service_role write only', scope: 'Phase 1' },
  { name: 'agencies', rls: 'Active agency members + Owner + Admin only', scope: 'Phase 1' },
  { name: 'agency_members', rls: 'Agency owner/manager write; member read', scope: 'Phase 1' },
  { name: 'user_preferences', rls: 'Strictly owner read/write (auth.uid() = user_id)', scope: 'Phase 1' },
  { name: 'countries / regions / cities', rls: 'Public read-only; admin managed', scope: 'Phase 1' },
  { name: 'audit_logs', rls: 'Append-only server/trigger write; Admin read-only', scope: 'Phase 1' },
  { name: 'properties / guesthouses / payments', rls: 'RLS enabled; BIGINT minor-unit money; locked until Phase 2', scope: 'Phase 2 Anchor' },
];

export function SecuritySchemaView({ language }: { language: SupportedLanguage }) {
  return (
    <div className="space-y-8">
      <div className="border-b border-[#E2E4DF] pb-6">
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#141A17]">
          {language === 'fr'
            ? 'Architecture Base de Donnees & Securite RLS'
            : 'PostgreSQL Schema, RLS Policies & Role Boundaries'}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#4B5750]">
          {language === 'fr'
            ? 'Migrations versionnees dans supabase/migrations/, politique Row Level Security activee sur chaque table et elevation de role cote serveur uniquement.'
            : 'Versioned migrations under supabase/migrations/, Row Level Security enforced on all user-facing tables, and strict server-side role elevation.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <ShieldCheck className="h-4 w-4 text-[#14532D]" />
            <span>Privilege Escalation Guard</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#4B5750]">
            Database trigger <code className="font-mono text-[#141A17]">guard_profile_sensitive_columns</code> and RPC{' '}
            <code className="font-mono text-[#141A17]">adopt_account_category</code> block client attempts to assign{' '}
            <code className="font-mono">admin</code> or <code className="font-mono">super_admin</code> and log attempts as critical audit events.
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <Lock className="h-4 w-4 text-[#14532D]" />
            <span>Zero Client Secrets</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#4B5750]">
            <code className="font-mono text-[#141A17]">SUPABASE_SERVICE_ROLE_KEY</code> stays strictly inside{' '}
            <code className="font-mono">server.ts</code> and Supabase Edge Functions. Mobile tokens persist in{' '}
            <code className="font-mono">expo-secure-store</code>.
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E4DF] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#141A17]">
            <Database className="h-4 w-4 text-[#14532D]" />
            <span>Integer Minor-Unit Money</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#4B5750]">
            All monetary fields across <code className="font-mono">properties</code>, <code className="font-mono">room_types</code>,{' '}
            <code className="font-mono">reservations</code>, and <code className="font-mono">payments</code> use{' '}
            <code className="font-mono">BIGINT</code> minor units with XAF default.
          </p>
        </div>
      </div>

      {/* Table Matrix */}
      <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <h3 className="font-display text-base font-semibold text-[#141A17]">
          PostgreSQL Migrations & RLS Coverage
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E4DF] text-xs text-[#4B5750]">
                <th className="py-2.5 pr-4 font-medium">Table / Group</th>
                <th className="py-2.5 pr-4 font-medium">Security Policy</th>
                <th className="py-2.5 text-right font-medium">Phase</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {CORE_TABLES.map((t) => (
                <tr key={t.name} className="hover:bg-[#F7F7F5]/60">
                  <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-[#141A17]">{t.name}</td>
                  <td className="py-2.5 pr-4 text-xs text-[#4B5750]">{t.rls}</td>
                  <td className="py-2.5 text-right font-mono text-xs text-[#14532D]">{t.scope}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Account Categories */}
      <section className="rounded-xl border border-[#E2E4DF] bg-white p-6">
        <h3 className="font-display text-base font-semibold text-[#141A17]">
          7 Supported Account Categories & Assignment Authority
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E4DF] text-xs text-[#4B5750]">
                <th className="py-2.5 pr-4 font-medium">Role Identifier</th>
                <th className="py-2.5 pr-4 font-medium">Label</th>
                <th className="py-2.5 pr-4 font-medium">Capabilities</th>
                <th className="py-2.5 text-right font-medium">Assignment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEFEA]">
              {Object.values(ACCOUNT_CATEGORY_METADATA).map((cat) => (
                <tr key={cat.code}>
                  <td className="py-2.5 pr-4 font-mono text-xs text-[#141A17]">{cat.code}</td>
                  <td className="py-2.5 pr-4 font-medium text-[#141A17]">
                    {language === 'fr' ? cat.titleFr : cat.titleEn}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-[#4B5750]">
                    {language === 'fr' ? cat.descriptionFr : cat.descriptionEn}
                  </td>
                  <td className="py-2.5 text-right text-xs font-medium">
                    {cat.selfSelectable ? (
                      <span className="text-[#15803D]">Self-service upgrade</span>
                    ) : (
                      <span className="text-[#B45309]">Trusted server only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
