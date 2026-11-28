export type CompanyRole = "owner" | "accountant" | "viewer";
const rank: Record<CompanyRole, number> = { viewer: 1, accountant: 2, owner: 3 };
export function hasCompanyRole(user: { admin?: boolean; roles: Record<string, CompanyRole> } | null, companyId: string, required: CompanyRole) {
  if (!user) return false;
  if (user.admin) return true;
  const role = user.roles[companyId];
  return role !== undefined && rank[role] >= rank[required];
}
/** Passwords and second factors belong to the global user, not to one company. */
export function canResetUserPassword(actor: { admin?: boolean }) {
  return actor.admin === true;
}
export function safeLocalPath(value: string) {
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/";
}
