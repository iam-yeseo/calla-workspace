import { AVATARS, type Configuration, type DemoData, type StoredEmployee } from "./workspace-data";
import {
  assertPermission, availableScopes, checkEmployeeChange, ensureRecoveryAccess,
  newRecordId, validateRoleGrants, type CatalogKind, type EmployeeInput, type RoleGrant,
} from "./admin-policy";

function label(value: string, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > 60) {
    throw new Error(fieldName + "은 1~60자로 입력해 주세요.");
  }
  return value.trim();
}

export function changedEmployee(
  data: DemoData,
  actor: StoredEmployee,
  employeeId: string | null,
  input: EmployeeInput,
  expected?: EmployeeInput,
): StoredEmployee {
  const { configuration: config, employees } = data;
  const old = employeeId === null ? undefined : employees.find(employee => employee.id === employeeId);
  if (employeeId !== null && !old) throw new Error("변경할 직원을 찾을 수 없습니다.");
  const scopes = availableScopes(actor, config.roles);
  if (scopes["employees.manage"] === undefined && scopes["roles.assign"] === undefined) {
    throw new Error("직원 정보를 변경할 권한이 없습니다.");
  }
  if (!input || typeof input !== "object") throw new Error("직원 정보를 확인해 주세요.");
  const name = label(input.name, "직원 이름");
  const extension = typeof input.extension === "string" ? input.extension.trim() : "";
  if (!/^\d{3,4}$/.test(extension)) throw new Error("가상 사내 내선은 숫자 3~4자리로 입력해 주세요.");
  const avatar = input.avatar ?? old?.avatar ?? AVATARS[0];
  if (!AVATARS.some(item => item === avatar)) throw new Error("목록에서 프로필 색상을 선택해 주세요.");
  const roleId = input.roleId ?? old?.roleId ?? "employee";
  if (!config.roles.some(role => role.id === roleId) || !config.ranks.some(rank => rank.id === input.rankId) ||
      (input.departmentId !== null && !config.departments.some(dept => dept.id === input.departmentId)) ||
      (input.positionId !== null && !config.positions.some(position => position.id === input.positionId)) ||
      typeof input.active !== "boolean") {
    throw new Error("직원의 부서, 직급, 직책, 역할과 활동 상태를 확인해 주세요.");
  }
  const next: StoredEmployee = {
    id: old?.id ?? newRecordId("emp"), name, extension, avatar, roleId,
    departmentId: input.departmentId, rankId: input.rankId, positionId: input.positionId, active: input.active,
    // 관리자가 인사 정보를 고쳐도 본인이 고른 화면 설정은 그대로 둔다.
    ...(old?.timeFormat ? { timeFormat: old.timeFormat } : {}),
  };
  checkEmployeeChange(scopes, old, next, config.roles);
  if (old && expected) {
    const fields = ["name", "departmentId", "rankId", "positionId", "extension", "active"] as const;
    if (fields.some(field => old[field] !== expected[field]) ||
        expected.roleId !== undefined && old.roleId !== expected.roleId ||
        expected.avatar !== undefined && old.avatar !== expected.avatar) {
      throw new Error("다른 곳에서 직원 정보가 변경되었습니다. 창을 닫고 최신 정보를 다시 열어 주세요.");
    }
  }
  ensureRecoveryAccess([...employees.filter(person => person.id !== next.id), next], config.roles);
  return next;
}

export function changedCatalog(
  data: DemoData,
  actor: StoredEmployee,
  kind: CatalogKind,
  id: string | null,
  name: string,
  expectedName?: string,
): Configuration {
  if (kind !== "departments" && kind !== "ranks" && kind !== "positions") throw new Error("지원하지 않는 관리 목록입니다.");
  const config = data.configuration;
  const scopes = availableScopes(actor, config.roles);
  assertPermission(scopes, kind === "departments" ? "departments.manage" : "titles.manage", kind === "departments" ? id : null);
  const entries = config[kind];
  if (id !== null && !entries.some(item => item.id === id)) throw new Error("수정할 항목을 찾을 수 없습니다.");
  if (id !== null && expectedName !== undefined && entries.find(item => item.id === id)?.name !== expectedName) {
    throw new Error("다른 곳에서 항목 이름이 변경되었습니다. 최신 정보를 다시 열어 주세요.");
  }
  const newName = label(name, "항목 이름");
  if (entries.some(item => item.id !== id && item.name.toLocaleLowerCase("ko") === newName.toLocaleLowerCase("ko"))) {
    throw new Error("같은 이름의 항목이 이미 있습니다.");
  }
  const updated = id === null ? [...entries, { id: newRecordId(kind), name: newName }] :
    entries.map(item => item.id === id ? { ...item, name: newName } : item);
  return { ...config, [kind]: updated };
}

export function changedGrants(
  data: DemoData,
  actor: StoredEmployee,
  roleId: string,
  grants: RoleGrant[],
  expected?: RoleGrant[],
): Configuration {
  const config = data.configuration;
  assertPermission(availableScopes(actor, config.roles), "permissions.manage", null);
  const current = config.roles.find(role => role.id === roleId);
  if (!current) throw new Error("변경할 역할을 찾을 수 없습니다.");
  if (expected && (current.grants.length !== expected.length || current.grants.some(grant =>
    !expected.some(other => grant.permission === other.permission && grant.departmentId === other.departmentId),
  ))) throw new Error("다른 곳에서 역할 권한이 변경되었습니다. 최신 정보를 다시 열어 주세요.");
  const updated = validateRoleGrants(grants, config);
  const roles = config.roles.map(role => role.id === roleId ? { ...role, grants: updated } : role);
  ensureRecoveryAccess(data.employees, roles);
  return { ...config, roles };
}
