export type DepartmentScope = "progettazione" | "produzione";
export type DepartmentLevel = "none" | "read" | "write";

export const departmentPermissionKey = (scope: DepartmentScope, department: string) =>
  `${scope}_${department === "stampa3d" ? "stampa_3d" : department}`;

/** Explicit department permissions restrict, never expand, the existing page access. */
export const departmentAllowed = (
  permissions: Record<string, DepartmentLevel>,
  admin: boolean,
  scope: DepartmentScope,
  department: string,
  required: DepartmentLevel,
  legacyAllowed: boolean,
) => {
  if (admin) return true;
  const level = permissions[departmentPermissionKey(scope, department)];
  if (level === undefined) return legacyAllowed;
  return legacyAllowed && (required === "read" ? level === "read" || level === "write" : level === "write");
};