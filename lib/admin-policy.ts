import type { Configuration, Employee, StoredEmployee, WorkspaceRole } from "./workspace-data";

export const PERMISSIONS = [
  { id: "employees.manage", name: "직원 계정 관리" },
  { id: "departments.manage", name: "부서 관리" },
  { id: "titles.manage", name: "직급·직책 관리" },
  { id: "roles.assign", name: "역할 배정" },
  { id: "permissions.manage", name: "역할별 접근 권한 관리" },
  { id: "workspace.reset", name: "데모 초기화" },
  { id: "shortcuts.manage", name: "외부 바로가기 관리" },
  { id: "notice.publish", name: "공지 게시" },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["id"];
export function hasAdminAccess(capabilities: readonly PermissionKey[]): boolean {
  return capabilities.some(permission => permission !== "notice.publish");
}

export interface RoleGrant {
  permission: PermissionKey;
  departmentId: string | null;
}
export type GrantScopes = Partial<Record<PermissionKey, string | null>>;
export type CatalogKind = "departments" | "ranks" | "positions";

export interface EmployeeInput {
  name: string;
  departmentId: string | null;
  rankId: string;
  positionId: string | null;
  extension: string;
  active: boolean;
  roleId?: string;
  avatar?: string;
}

export const GLOBAL_ONLY: ReadonlySet<PermissionKey> = new Set([
  "titles.manage", "permissions.manage", "workspace.reset", "shortcuts.manage",
]);

const recoveryPermissions: PermissionKey[] = [
  "employees.manage", "roles.assign", "permissions.manage", "workspace.reset",
];

export function availableScopes(
  actor: Pick<Employee, "roleId" | "departmentId" | "active"> | null,
  roles: WorkspaceRole[],
): GrantScopes {
  const scopes: GrantScopes = {};
  if (!actor?.active) return scopes;
  const role = roles.find(item => item.id === actor.roleId);
  for (const { permission, departmentId } of role?.grants ?? []) {
    if (departmentId === null || departmentId === actor.departmentId) scopes[permission] = departmentId;
  }
  return scopes;
}

export function assertPermission(scopes: GrantScopes, permission: PermissionKey, department?: string | null) {
  const scope = scopes[permission];
  if (scope === undefined || (department !== undefined && scope !== null && scope !== department)) {
    throw new Error("해당 작업을 수행할 관리 권한이 없습니다.");
  }
}

export function ensureRecoveryAccess(employees: StoredEmployee[], roles: WorkspaceRole[]) {
  const safe = employees.some(person => {
    const scopes = availableScopes(person, roles);
    return recoveryPermissions.every(permission => scopes[permission] === null);
  });
  if (!safe) throw new Error("마지막 관리 계정의 접근 권한을 유지해야 합니다. 다른 활성 관리자에게 먼저 권한을 부여해 주세요.");
}

function checkAuthority(scopes: GrantScopes, permission: PermissionKey, scope: string | null) {
  if (permission === "notice.publish") return;
  const allowed = scopes[permission];
  if (allowed !== null && allowed !== scope) {
    throw new Error("현재 계정의 관리 범위를 넘는 역할이나 권한을 부여할 수 없습니다.");
  }
}

export function checkEmployeeChange(
  scopes: GrantScopes,
  old: StoredEmployee | undefined,
  next: StoredEmployee,
  roles: WorkspaceRole[],
) {
  const fields = ["name", "departmentId", "rankId", "positionId", "extension", "avatar", "active"] as const;
  const profileChanged = !old || fields.some(field => old[field] !== next[field]);
  const roleChanged = old ? old.roleId !== next.roleId : next.roleId !== "employee";
  if (!profileChanged && !roleChanged) {
    const scope = scopes["employees.manage"];
    if (scope !== null && scope !== next.departmentId) assertPermission(scopes, "roles.assign", next.departmentId);
    return;
  }
  if (profileChanged) {
    assertPermission(scopes, "employees.manage", next.departmentId);
    if (old) assertPermission(scopes, "employees.manage", old.departmentId);
  }
  const before = availableScopes(old ?? null, roles);
  const after = availableScopes(next, roles);
  const gains = PERMISSIONS.filter(({ id }) =>
    after[id] !== undefined && before[id] !== after[id],
  );
  if (roleChanged || gains.length > 0) {
    assertPermission(scopes, "roles.assign", next.departmentId);
    if (old) assertPermission(scopes, "roles.assign", old.departmentId);
    for (const { id } of gains) checkAuthority(scopes, id, after[id]!);
  }
  if (roleChanged) {
    // 휴면·부서 이동 후에만 활성화될 관리 권한까지 배정자의 위임 범위에 속해야 한다.
    for (const role of roles.filter(item => item.id === old?.roleId || item.id === next.roleId)) {
      for (const grant of role.grants) checkAuthority(scopes, grant.permission, grant.departmentId);
    }
  }
}

export function validateRoleGrants(grants: RoleGrant[], configuration: Configuration) {
  if (!Array.isArray(grants)) throw new Error("역할에 부여할 권한을 확인해 주세요.");
  const accepted: RoleGrant[] = [];
  for (const grant of grants) {
    if (!grant || !PERMISSIONS.some(item => item.id === grant.permission)) throw new Error("지원하지 않는 권한입니다.");
    if (grant.departmentId !== null) {
      if (GLOBAL_ONLY.has(grant.permission)) throw new Error("이 권한은 전사 범위로만 설정할 수 있습니다.");
      if (!configuration.departments.some(item => item.id === grant.departmentId)) throw new Error("권한 부서를 확인해 주세요.");
    }
    const conflict = accepted.some(existing => existing.permission === grant.permission &&
      (existing.departmentId === null || grant.departmentId === null || existing.departmentId === grant.departmentId));
    if (conflict) throw new Error("같은 권한의 전사·부서 범위를 중복 지정할 수 없습니다.");
    accepted.push({ permission: grant.permission, departmentId: grant.departmentId });
  }
  return accepted;
}

export function newRecordId(prefix: string) {
  return prefix + "-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
}
