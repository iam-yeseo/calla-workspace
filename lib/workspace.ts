import {
  AVATARS,
  TIME_FORMATS,
  createDemoData,
  type CatalogEntry,
  type Configuration,
  type DemoData,
  type Employee,
  type StoredEmployee,
  type TimeFormat,
  type WorkspaceSnapshot,
} from "./workspace-data";

import { activityForAccount, createActivityData, seoulDate, type ActivityData } from "./activity";
import { reconcileTaskProgress, storedActivity, StoredActivityError } from "./stored-activity";
import { addSeedNotifications, monthlySeedEvents, seedMessageAttachments, seedWorkLogs } from "./activity-seed";
import {
  addNotice, changeNotice, changedShortcut, emptyShortcuts, publicShortcuts,
  type CreateNoticeInput, type UpdateNoticeInput, type NotificationTarget, type ShortcutKind,
} from "./communications";
import { addTask, changeTaskChecklist, changeTaskStatus, addWorkLog, changeWorkLog } from "./task-commands";
import type { ChecklistChange, CreateTaskInput, CreateWorkLogInput, EditWorkLogInput, TaskStatusInput } from "./task-types";
import {
  appendMessage, attachmentMetadata, directConversation, groupConversation, inviteMembers, leaveGroup, reactToMessage,
  readMessages, recordDepartmentMove, removeMessage, reviseMessage, taskSource, type MessengerContext,
} from "./messenger-commands";
import type { CreateGroupInput, EditMessageInput, SendMessageInput } from "./messenger-types";
import {
  assertPermission, availableScopes, PERMISSIONS, validateRoleGrants,
  type CatalogKind, type EmployeeInput, type PermissionKey, type RoleGrant,
} from "./admin-policy";
import { changedCatalog, changedEmployee, changedGrants } from "./admin-commands";

export { GLOBAL_ONLY, PERMISSIONS, hasAdminAccess } from "./admin-policy";
export type { CatalogKind, EmployeeInput, GrantScopes, PermissionKey, RoleGrant } from "./admin-policy";
export { AVATARS, TIME_FORMATS };
export type { CatalogEntry, Employee, TimeFormat, WorkspaceSnapshot };
export type { AttachmentMeta, CreateGroupInput, EditMessageInput, SendMessageInput } from "./messenger-types";
export type { ChecklistChange, ChecklistItem, CreateTaskInput, CreateWorkLogInput, EditWorkLogInput, TaskStatusInput, WorkLog } from "./task-types";
export type {
  CreateNoticeInput, UpdateNoticeInput, VisibleNotification, NotificationTarget, ShortcutKind, ShortcutSetting, ShortcutSettings,
} from "./communications";

const DATABASE = "work-os-demo";
// v6: 체크리스트 진행률. 버전을 올려 체크리스트를 모르는 이전 버전 탭이 같은 저장소에 쓰지 못하게 한다.
// v7: 그룹 초대·나가기와 안내 메시지. 안내 메시지와 한 명만 남은 그룹을 모르는 이전 버전 탭이 함께 쓰지 못하게 한다.
const DATABASE_VERSION = 7;
const SESSION = "work-os.session";
const REVISION = "work-os.revision";
const CHANGE = "work-os:change";
const REFRESH = "work-os:refresh";
const ACCOUNT = "work-os:account";
const BLOBS = "attachmentBlobs";
const STORES = ["configuration", "employees", "activity", BLOBS];

interface WorkspaceData extends DemoData {
  activity: ActivityData;
}

interface LegacyRole extends CatalogEntry {
  permissions: string[];
}

function migrateConfiguration(previous: Omit<Configuration, "schemaVersion" | "seedVersion" | "roles"> &
  { schemaVersion: number; seedVersion: number; roles: LegacyRole[] }): Configuration {
  if (!previous || previous.schemaVersion !== 1 || previous.seedVersion !== 1 ||
      !Array.isArray(previous.roles) || !previous.roles.every(role => Array.isArray(role.permissions))) {
    throw new Error("이전 버전의 데모 구성을 확인해 주세요.");
  }
  return {
    ...previous, schemaVersion: 2, seedVersion: 2,
    roles: previous.roles.map(({ id, name, permissions }) => ({
      id, name, grants: PERMISSIONS
        .filter(rule => permissions.includes(rule.id) || (id === "admin" && rule.id !== "notice.publish" && rule.id !== "workspace.reset" && rule.id !== "shortcuts.manage"))
        .map(rule => ({ permission: rule.id, departmentId: null })),
    })),
  };
}

const storageFailures = new WeakSet<Error>();

function storageError(cause: unknown): Error {
  const error = new Error(storageMessage(cause));
  storageFailures.add(error);
  return error;
}

/**
 * 저장소를 열거나 쓰지 못해 난 오류인지 알려 준다. 권한·충돌처럼 저장된 내용을 보고 명령을 거절한 경우와 달리
 * 이 창이 보던 내용이 낡았다는 뜻이 아니므로, 화면을 다시 읽지 않고 입력을 둔 채 다시 시도하면 된다.
 */
export function isStorageFailure(error: unknown): boolean {
  return error instanceof Error && storageFailures.has(error);
}

const accountMismatches = new WeakSet<Error>();

/**
 * 명령을 보낸 직원이 이 브라우저에서 지금 사용 중인 계정이 아니어서 거절된 오류인지 알려 준다. 다른 창에서
 * 계정을 바꾸거나 로그아웃했는데 이 창이 그 알림을 놓친 경우다. 이 오류가 나면 이 창이 그리던 화면은 더 이상
 * 현재 계정의 것이 아니므로, 구독자에게 알려(subscribeWorkspace의 onAccountChange) 화면을 닫게 한다.
 */
export function isAccountMismatch(error: unknown): boolean {
  return error instanceof Error && accountMismatches.has(error);
}

function storageMessage(cause: unknown): string {
  const name = typeof cause === "object" && cause !== null && "name" in cause ? cause.name : "";
  if (name === "QuotaExceededError") {
    return "브라우저 저장 공간이 부족합니다. 공간을 확보한 뒤 다시 시도해 주세요.";
  }
  if (name === "VersionError") {
    return "더 새로운 버전의 데모 데이터가 있습니다. 앱을 새로고침해 주세요.";
  }
  if (name === "SecurityError" || name === "InvalidStateError") {
    return "이 브라우저에서 사이트 저장소에 접근할 수 없습니다. 사이트 데이터 설정을 확인해 주세요.";
  }
  if (name === "NotFoundError") {
    return "저장된 데모 데이터 구성을 찾을 수 없습니다. 기존 데이터는 유지됩니다. 다른 브라우저 프로필에서 데모를 열 수 있습니다.";
  }
  return "데모 데이터를 열거나 저장하지 못했습니다. 브라우저 설정을 확인한 뒤 다시 시도해 주세요.";
}

function putInitialActivity(tx: IDBTransaction, seededAt: string, staff: StoredEmployee[]) {
  const activity = createActivityData(seededAt);
  addSeedNotifications(activity, staff);
  tx.objectStore("activity").put({ id: "workspace", value: activity });
  const store = tx.objectStore(BLOBS);
  for (const { meta, blob } of seedMessageAttachments()) store.put({ id: meta.id, blob });
}

function migrateShortcuts(configuration: Configuration): Configuration {
  const previousAdmin: readonly PermissionKey[] = [
    "employees.manage", "departments.manage", "titles.manage", "roles.assign", "permissions.manage", "workspace.reset",
  ];
  const roles = configuration.roles.map(role => {
    const global = new Set(role.grants.filter(grant => grant.departmentId === null).map(grant => grant.permission));
    if (role.id !== "admin" || role.grants.some(grant => grant.permission === "shortcuts.manage") ||
      !previousAdmin.every(key => global.has(key))) return role;
    return { ...role, grants: [...role.grants, { permission: "shortcuts.manage" as const, departmentId: null }] };
  });
  return { ...configuration, roles, shortcuts: configuration.shortcuts ?? emptyShortcuts() };
}

function migrateStoredActivity(tx: IDBTransaction, fail: (cause: unknown) => void, oldVersion: number) {
  const store = tx.objectStore("activity");
  const config = tx.objectStore("configuration").get("workspace");
  const employees = tx.objectStore("employees").getAll() as IDBRequest<StoredEmployee[]>;
  const previous = store.get("workspace");
  previous.onsuccess = () => {
    try {
      if (oldVersion < 6) reconcileTaskProgress(previous.result?.value);
      const data = storedActivity(previous.result?.value);
      validateData(config.result, employees.result);
      // 일지·월간 일정·초기 알림·바로가기 권한은 v5까지의 이관에서 한 번만 보강한다. v5에서 올라올 때 다시
      // 실행하면 관리자가 그 뒤에 직접 회수한 권한을 되살리므로, v5→v6은 업무 진행률만 맞춘다.
      if (oldVersion < 5) {
        const demoDate = seoulDate(new Date(config.result.seededAt));
        if (data.workLogs === undefined) {
          const ids = new Set(employees.result.map(person => person.id));
          data.workLogs = seedWorkLogs(demoDate).filter(log => ids.has(log.authorId));
        }
        if (data.events.some(item => item.id === "event-company-demo")) {
          const existing = new Set(data.events.map(item => item.id));
          data.events.push(...monthlySeedEvents(demoDate).filter(item => !existing.has(item.id)));
        }
        addSeedNotifications(data, employees.result);
        tx.objectStore("configuration").put(migrateShortcuts(config.result));
      }
      store.put({ id: "workspace", value: data });
    } catch (cause) {
      fail(cause);
    }
  };
}

function openDatabase(existingOnly = false): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = existingOnly ? window.indexedDB.open(DATABASE) : window.indexedDB.open(DATABASE, DATABASE_VERSION);
    } catch (cause) {
      reject(storageError(cause));
      return;
    }
    let blocked = false;
    let migrationError: Error | undefined;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("다른 탭에서 이전 버전의 데모를 사용 중입니다. 해당 탭을 닫고 다시 시도해 주세요."));
    };
    request.onupgradeneeded = (event) => {
      const tx = request.transaction!;
      if (blocked || existingOnly) {
        tx.abort();
        return;
      }
      const fail = (cause: unknown) => {
        // 이전 버전은 이관이 완료될 때까지 활동 복구용 초기화 대상으로 취급하지 않는다.
        migrationError = cause instanceof Error && !(cause instanceof DOMException)
          ? new Error(cause.message) : storageError(cause);
        tx.abort();
      };
      try {
        const db = request.result;
        if (event.oldVersion < 3) db.createObjectStore(BLOBS, { keyPath: "id" });
        // 기존 업무·메시지·첨부·세션을 보존하면서 구버전에서 누락된 시연 데이터만 보강한다.
        if (event.oldVersion >= 2) {
          migrateStoredActivity(tx, fail, event.oldVersion);
          return;
        }
        db.createObjectStore("activity", { keyPath: "id" });
        if (event.oldVersion === 0) {
          const config = db.createObjectStore("configuration", { keyPath: "id" });
          const employees = db.createObjectStore("employees", { keyPath: "id" });
          const seed = createDemoData();
          config.add(seed.configuration);
          for (const employee of seed.employees) employees.add(employee);
          putInitialActivity(tx, seed.configuration.seededAt, seed.employees);
          return;
        }
        // v1의 가상 세션 세대, 직원·프로필 및 조직 ID를 유지한 상태에서 권한과 활동을 추가한다.
        const config = tx.objectStore("configuration");
        const read = config.get("workspace");
        const employees = tx.objectStore("employees").getAll();
        employees.onsuccess = () => {
          try {
            const next = migrateShortcuts(migrateConfiguration(read.result));
            validateData(next, employees.result);
            config.put(next);
            putInitialActivity(tx, next.seededAt, employees.result);
          } catch (cause) {
            fail(cause);
          }
        };
      } catch (cause) {
        fail(cause);
      }
    };
    request.onerror = () => reject(migrationError ?? storageError(request.error));
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      if (existingOnly && db.version !== DATABASE_VERSION) {
        db.close();
        reject(new Error("현재 버전의 데모 저장소를 확인할 수 없습니다."));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function isCatalog(value: unknown): value is CatalogEntry[] {
  const seen = new Set<string>();
  return Array.isArray(value) && value.every(entry => {
    if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.name !== "string" || seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

function validateData(configuration: Configuration | undefined, employees: StoredEmployee[]): DemoData {
  if (!configuration || configuration.schemaVersion !== 2 || configuration.seedVersion !== 2 ||
      typeof configuration.generation !== "string" || !configuration.generation ||
      typeof configuration.seededAt !== "string" || !Number.isFinite(Date.parse(configuration.seededAt)) ||
      !isCatalog(configuration.roles) || !configuration.roles.every(role => Array.isArray(role.grants)) ||
      !isCatalog(configuration.departments) || !isCatalog(configuration.ranks) || !isCatalog(configuration.positions)) {
    throw new Error("저장된 데모 구성을 읽을 수 없습니다. 이 버전과 호환되는지 확인해 주세요.");
  }
  for (const role of configuration.roles) validateRoleGrants(role.grants, configuration);
  const valid = employees.every(person =>
    typeof person.id === "string" && typeof person.name === "string" && typeof person.active === "boolean" &&
    typeof person.avatar === "string" && typeof person.extension === "string" &&
    (person.timeFormat === undefined || TIME_FORMATS.includes(person.timeFormat)) &&
    configuration.roles.some(role => role.id === person.roleId) &&
    configuration.ranks.some(rank => rank.id === person.rankId) &&
    (person.positionId === null || configuration.positions.some(position => position.id === person.positionId)) &&
    (person.departmentId === null || configuration.departments.some(dept => dept.id === person.departmentId)),
  );
  if (!valid) throw new Error("직원 데이터의 참조 정보를 읽을 수 없습니다. 저장된 데이터 버전을 확인해 주세요.");
  return { configuration, employees };
}

// 각 명령은 같은 트랜잭션 안에서 최신 계정·권한을 확인하고 레코드를 변경한다.
async function withStoredWorkspace<T>(
  mode: IDBTransactionMode,
  run: (data: DemoData, tx: IDBTransaction, savedActivity: unknown) => T,
  readActivity = true,
): Promise<T> {
  const db = await openDatabase(!readActivity);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(readActivity || mode === "readwrite" ? STORES : ["configuration", "employees"], mode);
      const config = tx.objectStore("configuration").get("workspace");
      const people = tx.objectStore("employees").getAll();
      const activity = readActivity ? tx.objectStore("activity").get("workspace") : null;
      let result: T;
      let commandError: unknown;
      let completedReads = 0;
      const ready = () => {
        completedReads += 1;
        if (completedReads !== (activity ? 3 : 2)) return;
        try {
          result = run(validateData(config.result, people.result), tx, activity?.result?.value);
        } catch (cause) {
          commandError = cause instanceof DOMException ? storageError(cause) : cause;
          tx.abort();
        }
      };
      config.onsuccess = ready;
      people.onsuccess = ready;
      if (activity) activity.onsuccess = ready;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(commandError ?? storageError(tx.error));
    });
  } catch (cause) {
    // 계정 확인은 모두 이 트랜잭션 안에서 하므로, 어느 명령이 거절되든 여기서 한 번 알린다. 호출한 화면이
    // 거절을 받기 전에 구독자가 먼저 화면을 닫는다.
    if (isAccountMismatch(cause)) window.dispatchEvent(new Event(ACCOUNT));
    throw cause instanceof DOMException ? storageError(cause) : cause;
  } finally {
    db.close();
  }
}

function withWorkspace<T>(
  mode: IDBTransactionMode, run: (data: WorkspaceData, tx: IDBTransaction) => T,
): Promise<T> {
  return withStoredWorkspace(mode, (data, tx, savedActivity) =>
    run({ ...data, activity: storedActivity(savedActivity) }, tx));
}

interface Session {
  employeeId: string;
  generation: string;
}

function session(): Session | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(SESSION);
  } catch (cause) {
    throw storageError(cause);
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null &&
        "employeeId" in parsed && typeof parsed.employeeId === "string" &&
        "generation" in parsed && typeof parsed.generation === "string") {
      return { employeeId: parsed.employeeId, generation: parsed.generation };
    }
  } catch {
    // 유효하지 않은 포인터로는 어떤 계정도 열지 않는다.
  }
  return null;
}

function setSession(value: Session | null) {
  try {
    if (value) window.localStorage.setItem(SESSION, JSON.stringify(value));
    else window.localStorage.removeItem(SESSION);
  } catch (cause) {
    throw storageError(cause);
  }
}

function activeEmployee(data: DemoData): StoredEmployee | null {
  const selected = session();
  if (!selected || selected.generation !== data.configuration.generation) return null;
  return data.employees.find(person => person.id === selected.employeeId && person.active) ?? null;
}

function requireActor(data: DemoData, actorId: string): StoredEmployee {
  const actor = activeEmployee(data);
  if (!actor || actor.id !== actorId) {
    const error = new Error("사용 중인 계정이 변경되었습니다. 현재 계정을 확인하고 다시 시도해 주세요.");
    accountMismatches.add(error);
    throw error;
  }
  return actor;
}

function publishChange() {
  window.dispatchEvent(new Event(CHANGE));
  // 다른 탭에는 본문·계정 정보 없이 변경만 알린다. 포커스 복귀 시에도 재조회한다.
  try {
    window.localStorage.setItem(REVISION, new Date().toISOString() + "-" + crypto.getRandomValues(new Uint32Array(1))[0]);
  } catch {
    // DB 커밋이 성공한 경우 부가 갱신 신호 실패로 저장 실패를 표시하지 않는다.
  }
}

/**
 * 이 창의 화면을 저장된 최신 내용으로 다시 읽게 한다. 저장이 거절된 뒤처럼 다른 창의 변경 알림을
 * 놓쳤을 수 있을 때 쓴다. 저장한 것이 없으므로 다른 창에는 알리지 않는다.
 * 확인용 재조회이므로 읽지 못해도 화면을 바꾸지 않는다(subscribeWorkspace의 onRefresh).
 */
export function refreshWorkspace(): void {
  window.dispatchEvent(new Event(REFRESH));
}
/**
 * listener는 저장된 내용이 바뀌었을 때(이 창·다른 창의 저장, 창 복귀), onRefresh는 화면이 확인용 재조회를
 * 요청했을 때, onAccountChange는 명령이 계정 불일치로 거절되었을 때(isAccountMismatch) 불린다.
 * 뒤의 둘을 주지 않으면 listener와 같게 다룬다.
 */
export function subscribeWorkspace(
  listener: () => void, onRefresh: () => void = listener, onAccountChange: () => void = listener,
): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SESSION || event.key === REVISION) listener();
  };
  window.addEventListener(CHANGE, listener);
  window.addEventListener(REFRESH, onRefresh);
  window.addEventListener(ACCOUNT, onAccountChange);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener(CHANGE, listener);
    window.removeEventListener(REFRESH, onRefresh);
    window.removeEventListener(ACCOUNT, onAccountChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", listener);
  };
}

export async function loadWorkspace(): Promise<WorkspaceSnapshot> {
  return withWorkspace("readonly", data => {
    const actor = activeEmployee(data);
    const { roles, ranks, positions, departments } = data.configuration;
    // 개인 화면 설정은 다른 직원에게 넘기지 않고 현재 계정의 preferences로만 싣는다.
    const employees: Employee[] = data.employees.map(({ rankId, positionId, timeFormat: _personal, ...employee }) => ({
      ...employee, rankId, positionId,
      rank: ranks.find(rank => rank.id === rankId)!.name,
      position: positions.find(position => position.id === positionId)?.name ?? "",
    })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
    const grantScopes = availableScopes(actor, roles);
    const capabilities = Object.keys(grantScopes) as PermissionKey[];
    const canViewTitles = !!actor && (capabilities.includes("employees.manage") || capabilities.includes("roles.assign") || capabilities.includes("titles.manage"));
    return {
      grantScopes, capabilities,
      ranks: canViewTitles ? ranks : [],
      positions: canViewTitles ? positions : [],
      roleGrants: capabilities.includes("permissions.manage") ? Object.fromEntries(roles.map(role => [role.id, role.grants])) : {},
      activity: activityForAccount(data.activity, actor, employees, departments),
      shortcuts: publicShortcuts(data.configuration, actor),
      employees,
      current: employees.find(person => person.id === actor?.id) ?? null,
      preferences: { timeFormat: actor?.timeFormat ?? "12h" },
      departments,
      roles: roles.map(({ id, name }) => ({ id, name })),
    };
  });
}

let sessionChange = 0;

export async function signIn(id: string): Promise<WorkspaceSnapshot> {
  const change = ++sessionChange;
  const nextSession = await withWorkspace("readonly", data => {
    if (!data.employees.some(person => person.id === id && person.active)) {
      throw new Error("선택한 계정으로 로그인할 수 없습니다. 활성 계정을 선택해 주세요.");
    }
    return { employeeId: id, generation: data.configuration.generation };
  });
  // 조회 트랜잭션이 실패하거나 그 사이 로그아웃한 경우 이전 요청이 계정을 바꾸지 않는다.
  if (change === sessionChange) {
    setSession(nextSession);
    publishChange();
  }
  return loadWorkspace();
}

export async function signOut(): Promise<WorkspaceSnapshot> {
  ++sessionChange;
  setSession(null);
  publishChange();
  return loadWorkspace();
}

export async function updateProfile(
  actorId: string,
  profile: Pick<Employee, "extension" | "avatar"> & { timeFormat?: TimeFormat },
): Promise<WorkspaceSnapshot> {
  await withWorkspace("readwrite", (data, tx) => {
    const actor = requireActor(data, actorId);
    const extension = typeof profile?.extension === "string" ? profile.extension.trim() : "";
    if (!/^\d{3,4}$/.test(extension)) throw new Error("가상 사내 내선은 숫자 3~4자리로 입력해 주세요.");
    if (!AVATARS.some(avatar => avatar === profile.avatar)) throw new Error("목록에서 프로필 색상을 선택해 주세요.");
    const timeFormat = profile.timeFormat ?? actor.timeFormat;
    if (timeFormat !== undefined && !TIME_FORMATS.includes(timeFormat)) throw new Error("시각 표시 방식을 목록에서 선택해 주세요.");
    tx.objectStore("employees").put({ ...actor, extension, avatar: profile.avatar, ...(timeFormat ? { timeFormat } : {}) });
  });
  publishChange();
  return loadWorkspace();
}

export async function getRecoveryAccount(error: unknown): Promise<string | null> {
  if (!(error instanceof StoredActivityError)) return null;
  try {
    return await withStoredWorkspace("readonly", data => {
      const actor = activeEmployee(data);
      const scopes = availableScopes(actor, data.configuration.roles);
      return actor && scopes["workspace.reset"] === null ? actor.id : null;
    }, false);
  } catch {
    return null;
  }
}

export async function resetDemo(actorId: string): Promise<WorkspaceSnapshot> {
  // 손상된 활동을 교체할 때도 유효한 조직 데이터에서 현재 세션과 초기화 권한을 검증한다.
  const formerGeneration = await withStoredWorkspace("readwrite", (data, tx) => {
    const actor = requireActor(data, actorId);
    assertPermission(availableScopes(actor, data.configuration.roles), "workspace.reset", null);
    const seed = createDemoData();
    const employees = tx.objectStore("employees");
    employees.clear();
    for (const person of seed.employees) employees.add(person);
    tx.objectStore("configuration").put(seed.configuration);
    tx.objectStore(BLOBS).clear();
    putInitialActivity(tx, seed.configuration.seededAt, seed.employees);
    return data.configuration.generation;
  }, false);
  try {
    if (session()?.generation === formerGeneration) setSession(null);
  } catch {
    // 이전 세대의 포인터는 이미 무효다. 다른 탭의 캐시를 계속 갱신한다.
  }
  publishChange();
  return loadWorkspace();
}


async function changeWorkspace(
  actorId: string,
  command: (data: WorkspaceData, actor: StoredEmployee, tx: IDBTransaction) => void,
): Promise<WorkspaceSnapshot> {
  await withWorkspace("readwrite", (data, tx) => command(data, requireActor(data, actorId), tx));
  publishChange();
  return loadWorkspace();
}

// 부서 채널의 구성원은 직원의 현재 소속으로 정해지므로, 소속이 바뀐 저장과 같은 트랜잭션에서 안내를 남긴다.
function noteDepartmentMove(data: WorkspaceData, tx: IDBTransaction, employeeId: string, from: string | null, to: string | null) {
  if (recordDepartmentMove(data.activity, employeeId, from, to)) {
    tx.objectStore("activity").put({ id: "workspace", value: data.activity });
  }
}

export function createEmployee(actorId: string, input: EmployeeInput): Promise<WorkspaceSnapshot> {
  return changeWorkspace(actorId, (data, actor, tx) => {
    const created = changedEmployee(data, actor, null, input);
    tx.objectStore("employees").add(created);
    noteDepartmentMove(data, tx, created.id, null, created.departmentId);
  });
}

export function updateEmployee(
  actorId: string, employeeId: string, input: EmployeeInput, expected?: EmployeeInput,
): Promise<WorkspaceSnapshot> {
  return changeWorkspace(actorId, (data, actor, tx) => {
    const previous = data.employees.find(person => person.id === employeeId);
    const next = changedEmployee(data, actor, employeeId, input, expected);
    tx.objectStore("employees").put(next);
    // 비활성 직원도 부서 채널의 참여자 목록에 남으므로 계정 상태가 아니라 소속이 바뀔 때만 안내를 남긴다.
    if (previous) noteDepartmentMove(data, tx, next.id, previous.departmentId, next.departmentId);
  });
}

export function saveCatalogEntry(
  actorId: string, kind: CatalogKind, id: string | null, name: string, expectedName?: string,
): Promise<WorkspaceSnapshot> {
  return changeWorkspace(actorId, (data, actor, tx) => {
    tx.objectStore("configuration").put(changedCatalog(data, actor, kind, id, name, expectedName));
  });
}

export function saveRoleGrants(
  actorId: string, roleId: string, grants: RoleGrant[], expected?: RoleGrant[],
): Promise<WorkspaceSnapshot> {
  return changeWorkspace(actorId, (data, actor, tx) => {
    tx.objectStore("configuration").put(changedGrants(data, actor, roleId, grants, expected));
  });
}

function activityContext(data: WorkspaceData, actorId: string): MessengerContext {
  return {
    actor: requireActor(data, actorId), activity: data.activity,
    employees: data.employees, departments: data.configuration.departments,
  };
}

async function changeActivity<T>(
  actorId: string, apply: (context: MessengerContext, blobStore: IDBObjectStore, configuration: Configuration) => T,
): Promise<T> {
  const result = await withWorkspace("readwrite", (data, tx) => {
    const value = apply(activityContext(data, actorId), tx.objectStore(BLOBS), data.configuration);
    // 이미 읽은 메시지를 표시할 때 구독과 읽음 저장이 서로를 반복 호출하지 않게 한다.
    if (value !== false) tx.objectStore("activity").put({ id: "workspace", value: data.activity });
    return value;
  });
  if (result !== false) publishChange();
  return result;
}

export function ensureDirectConversation(actorId: string, peerId: string): Promise<string> {
  return changeActivity(actorId, context => directConversation(context, peerId));
}

export function createGroupConversation(actorId: string, input: CreateGroupInput): Promise<string> {
  return changeActivity(actorId, context => groupConversation(context, input));
}

export async function inviteGroupMembers(actorId: string, conversationId: string, memberIds: readonly string[]): Promise<void> {
  await changeActivity(actorId, context => inviteMembers(context, conversationId, memberIds));
}

export function leaveGroupConversation(actorId: string, conversationId: string): Promise<void> {
  return changeActivity(actorId, (context, blobs) => leaveGroup(context, conversationId, blobs));
}

export function sendMessage(actorId: string, input: SendMessageInput): Promise<string> {
  return changeActivity(actorId, (context, blobs) => appendMessage(context, input, blobs));
}

export async function markMessagesRead(actorId: string, conversationId: string, ids: readonly string[]): Promise<void> {
  await changeActivity(actorId, context => readMessages(context, conversationId, ids));
}

export function editMessage(actorId: string, messageId: string, input: EditMessageInput): Promise<void> {
  return changeActivity(actorId, context => reviseMessage(context, messageId, input));
}

export function deleteMessage(actorId: string, messageId: string, expectedEditedAt?: string | null): Promise<void> {
  return changeActivity(actorId, (context, blobs) => removeMessage(context, messageId, blobs, expectedEditedAt));
}

export function toggleMessageReaction(actorId: string, messageId: string, emoji: string, selected?: boolean): Promise<void> {
  return changeActivity(actorId, context => reactToMessage(context, messageId, emoji, selected));
}

export function resolveTaskSource(actorId: string, messageId: string) {
  return withWorkspace("readonly", data => taskSource(activityContext(data, actorId), messageId));
}

export async function readAttachment(actorId: string, messageId: string, attachmentId: string): Promise<Blob> {
  const request = await withWorkspace("readonly", (data, tx) => {
    const attachment = attachmentMetadata(activityContext(data, actorId), messageId, attachmentId);
    return tx.objectStore(BLOBS).get(attachment.id) as IDBRequest<{ id: string; blob: Blob } | undefined>;
  });
  if (!(request.result?.blob instanceof Blob)) throw new Error("첨부파일이 이 브라우저에 남아 있지 않습니다.");
  return request.result.blob;
}

export function createTask(actorId: string, input: CreateTaskInput): Promise<string> {
  return changeActivity(actorId, context => addTask(context, input));
}

export function updateTaskStatus(actorId: string, taskId: string, input: TaskStatusInput): Promise<void> {
  return changeActivity(actorId, context => changeTaskStatus(context, taskId, input));
}

export function updateTaskChecklist(actorId: string, taskId: string, change: ChecklistChange): Promise<void> {
  return changeActivity(actorId, context => changeTaskChecklist(context, taskId, change));
}

export function createWorkLog(actorId: string, input: CreateWorkLogInput): Promise<string> {
  return changeActivity(actorId, context => addWorkLog(context, input));
}

export function updateWorkLog(actorId: string, logId: string, input: EditWorkLogInput): Promise<void> {
  return changeActivity(actorId, context => changeWorkLog(context, logId, input));
}

export function createNotice(actorId: string, input: CreateNoticeInput): Promise<string> {
  return changeActivity(actorId, (context, _blobs, configuration) =>
    addNotice(context.activity, context.actor, configuration, input));
}

export function updateNotice(actorId: string, id: string, input: UpdateNoticeInput): Promise<void> {
  return changeActivity(actorId, (context, _blobs, configuration) =>
    changeNotice(context.activity, context.actor, configuration, id, input));
}

export function saveShortcut(actorId: string, kind: ShortcutKind, url: string, expectedUpdatedAt: string | null) {
  return changeWorkspace(actorId, (data, actor, tx) => {
    tx.objectStore("configuration").put(changedShortcut(data.configuration, actor, kind, url, expectedUpdatedAt));
  });
}

export async function openNotification(actorId: string, id: string): Promise<NotificationTarget> {
  const { target, changed } = await withWorkspace("readwrite", (data, tx) => {
    const actor = requireActor(data, actorId);
    const view = activityForAccount(data.activity, actor, data.employees, data.configuration.departments);
    const item = view.notifications.find(n => n.id === id);
    if (!item) throw new Error("현재 계정으로 이 알림을 열 수 없습니다.");
    const rows = item.kind === "message" ? data.activity.messageNotifications : data.activity.taskNotifications;
    const row = rows?.find(n => n.recipientId === actorId && n.id === id);
    if (!row) throw new Error("현재 계정으로 이 알림을 열 수 없습니다.");
    const changed = row.checkedAt === null;
    if (changed) {
      row.checkedAt = new Date().toISOString();
      tx.objectStore("activity").put({ id: "workspace", value: data.activity });
    }
    return { target: item.target, changed };
  });
  if (changed) publishChange();
  return target;
}
