import { PERMISSIONS, type GrantScopes, type PermissionKey, type RoleGrant } from "./admin-policy";
import type { ActivitySnapshot } from "./activity";
import { emptyShortcuts, type ShortcutSettings } from "./communications";

export const AVATARS = ["indigo", "teal", "violet", "amber", "rose", "blue"] as const;

// 시각 표시 방식. 직원이 내 프로필에서 고르며 기본값은 ‘오전/오후’다.
export const TIME_FORMATS = ["12h", "24h"] as const;
export type TimeFormat = typeof TIME_FORMATS[number];

export interface CatalogEntry {
  id: string;
  name: string;
}

export interface Employee {
  id: string;
  name: string;
  departmentId: string | null;
  roleId: string;
  rankId: string;
  positionId: string | null;
  rank: string;
  position: string;
  extension: string;
  avatar: string;
  active: boolean;
}

export interface WorkspaceSnapshot {
  employees: Employee[];
  current: Employee | null;
  departments: CatalogEntry[];
  roles: CatalogEntry[];
  ranks: CatalogEntry[];
  positions: CatalogEntry[];
  capabilities: PermissionKey[];
  grantScopes: GrantScopes;
  roleGrants: Record<string, RoleGrant[]>;
  activity: ActivitySnapshot;
  shortcuts: ShortcutSettings;
  /** 현재 계정의 개인 화면 설정. 다른 직원의 목록에는 싣지 않는다. */
  preferences: { timeFormat: TimeFormat };
}

export type StoredEmployee = Omit<Employee, "rank" | "position"> & { timeFormat?: TimeFormat };

export interface WorkspaceRole extends CatalogEntry {
  grants: RoleGrant[];
}

export interface Configuration {
  id: "workspace";
  schemaVersion: 2;
  seedVersion: 2;
  seededAt: string;
  generation: string;
  departments: CatalogEntry[];
  roles: WorkspaceRole[];
  ranks: CatalogEntry[];
  positions: CatalogEntry[];
  shortcuts?: ShortcutSettings;
}

export interface DemoData {
  configuration: Configuration;
  employees: StoredEmployee[];
}

// 가상 인사 기록이다. 직급·직책의 표시 문구와 업무 권한은 별도 목록에 둔다.
export function createDemoData(): DemoData {
  const configuration: Configuration = {
    id: "workspace",
    schemaVersion: 2,
    seedVersion: 2,
    shortcuts: emptyShortcuts(),
    seededAt: new Date().toISOString(),
    generation: crypto.getRandomValues(new Uint32Array(4)).join("-"),
    departments: [
      { id: "management", name: "경영지원팀" },
      { id: "sales", name: "영업팀" },
      { id: "tech", name: "기술영업팀" },
      { id: "rental", name: "렌탈팀" },
      { id: "installation", name: "시공팀" },
    ],
    roles: [
      { id: "employee", name: "일반 직원", grants: [] },
      { id: "lead", name: "부서 책임자", grants: [{ permission: "notice.publish", departmentId: null }] },
      { id: "executive", name: "경영진", grants: [] },
      { id: "admin", name: "시스템 관리자", grants: PERMISSIONS.filter(item => item.id !== "notice.publish").map(item => ({ permission: item.id, departmentId: null })) },
    ],
    ranks: [
      { id: "associate", name: "사원" },
      { id: "senior", name: "대리" },
      { id: "manager", name: "과장" },
      { id: "director", name: "이사" },
    ],
    positions: [
      { id: "member", name: "팀원" },
      { id: "lead", name: "팀장" },
      { id: "executive", name: "경영진" },
    ],
  };

  function staff(
    id: string,
    name: string,
    departmentId: string | null,
    roleId: string,
    rankId: string,
    positionId: string,
    extension: string,
    avatar: (typeof AVATARS)[number],
  ): StoredEmployee {
    return { id, name, departmentId, roleId, rankId, positionId, extension, avatar, active: true };
  }

  const employees = [
    staff("emp-sales", "한서윤", "sales", "employee", "senior", "member", "201", "indigo"),
    staff("emp-tech", "김도현", "tech", "employee", "senior", "member", "301", "teal"),
    staff("emp-admin", "이정민", "management", "admin", "manager", "member", "101", "violet"),
    staff("emp-director", "정유진", null, "executive", "director", "executive", "100", "amber"),
    staff("emp-management-lead", "박시온", "management", "lead", "manager", "lead", "102", "blue"),
    staff("emp-management-member", "유하린", "management", "employee", "associate", "member", "103", "rose"),
    staff("emp-sales-lead", "서지우", "sales", "lead", "manager", "lead", "202", "teal"),
    staff("emp-sales-member-1", "최민재", "sales", "employee", "associate", "member", "203", "blue"),
    staff("emp-sales-member-2", "윤서진", "sales", "employee", "senior", "member", "204", "rose"),
    staff("emp-tech-lead", "문지안", "tech", "lead", "manager", "lead", "302", "violet"),
    staff("emp-tech-member", "강이준", "tech", "employee", "associate", "member", "303", "amber"),
    staff("emp-rental-lead", "임현우", "rental", "lead", "manager", "lead", "401", "indigo"),
    staff("emp-rental-member", "조아영", "rental", "employee", "associate", "member", "402", "rose"),
    staff("emp-install-lead", "권태준", "installation", "lead", "manager", "lead", "501", "blue"),
    staff("emp-install-member", "송나은", "installation", "employee", "associate", "member", "502", "teal"),
  ];
  return { configuration, employees };
}
