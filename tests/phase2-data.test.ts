import assert from 'node:assert/strict';
import { test } from 'node:test';
import phase1 from './fixtures/phase1-workspace.json';
import { mockBrowser } from './mock-browser';
import {
  createEmployee, loadWorkspace, resetDemo, saveCatalogEntry, saveRoleGrants,
  signIn, signOut, updateEmployee, type WorkspaceSnapshot,
} from '../lib/workspace';

const admin = 'emp-admin';
const sales = 'emp-sales';
const salesLead = 'emp-sales-lead';

function employee(snapshot: WorkspaceSnapshot, id: string) {
  const person = snapshot.employees.find(row => row.id === id);
  assert.ok(person, `직원 ID ${id}`);
  return person;
}

async function preparePhase1(database: IDBFactory) {
  const old = structuredClone(phase1);
  const user = old.employees.find(row => row.id === sales)!;
  user.extension = '7384';
  user.avatar = 'rose';
  await new Promise<void>((resolve, reject) => {
    const open = database.open('work-os-demo', 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('configuration', { keyPath: 'id' }).put(old.configuration);
      const employees = db.createObjectStore('employees', { keyPath: 'id' });
      for (const person of old.employees) employees.add(person);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { open.result.close(); resolve(); };
  });
}

test('Phase 1 저장소와 활성 세션을 이관하고 기존 프로필 및 부서 ID를 유지한다', async () => {
  const { database, storage } = mockBrowser();
  await preparePhase1(database);
  const pointer = JSON.stringify({ employeeId: sales, generation: phase1.configuration.generation });
  storage.setItem('work-os.session', pointer);
  const migrated = await loadWorkspace();
  assert.equal(migrated.current?.id, sales);
  assert.equal(migrated.current?.extension, '7384');
  assert.equal(migrated.current?.avatar, 'rose');
  assert.equal(migrated.current?.departmentId, 'sales');
  assert.equal(migrated.employees.length, phase1.employees.length);
  assert.ok(migrated.activity.tasks.some(row => row.id === 'task-sales-quote'));
  assert.deepEqual((await loadWorkspace()).activity.tasks, migrated.activity.tasks);
  assert.equal(storage.getItem('work-os.session'), pointer);
  const administrator = await signIn(admin);
  assert.ok(administrator.capabilities.includes('employees.manage'));
  assert.ok(administrator.capabilities.includes('permissions.manage'));
  assert.ok(administrator.capabilities.includes('workspace.reset'));
});

test('부서 이동 후 집계·이력·원본을 다시 판정하고 배정 업무 ID를 유지한다', async () => {
  mockBrowser();
  const before = await signIn(sales);
  const visibleMessages = (view: WorkspaceSnapshot) => view.activity.messages.map(row => row.id);
  const previous = visibleMessages(before);
  assert.deepEqual(before.activity.counts, { assigned: 5, open: 4, dueToday: 1, overdue: 1, inProgress: 2, unread: 4 });
  assert.ok(previous.includes('msg-sales-history'));
  assert.ok(!previous.includes('msg-rental-history'));
  assert.ok(!previous.includes('msg-private-origin'));
  const adminView = await signIn(admin);
  assert.ok(!visibleMessages(adminView).includes('msg-dm-spec'));
  await updateEmployee(admin, sales, { ...employee(adminView, sales), departmentId: 'rental', rankId: 'manager' });
  const after = await signIn(sales);
  assert.equal(after.current?.rank, '과장');
  assert.equal(after.current?.departmentId, 'rental');
  assert.ok(!visibleMessages(after).includes('msg-sales-history'));
  assert.ok(visibleMessages(after).includes('msg-rental-history'));
  assert.ok(visibleMessages(after).includes('msg-dm-spec'));
  assert.ok(!visibleMessages(after).includes('msg-private-origin'));
  assert.ok(!after.capabilities.includes('employees.manage'));
  const assigned = after.activity.tasks.find(row => row.id === 'task-sales-quote');
  assert.ok(assigned);
  assert.equal(assigned.assigneeId, sales);
  assert.equal(assigned.assignedDepartmentId, 'sales');
  assert.equal(assigned.source, null);
  assert.deepEqual(after.activity.counts, { assigned: 5, open: 4, dueToday: 1, overdue: 1, inProgress: 2, unread: 5 });
  assert.equal(after.activity.messages.filter(row => row.unread).length, after.activity.counts.unread);
  for (const snapshot of [before, after]) {
    assert.deepEqual(new Set(snapshot.activity.todayEvents.map(event => event.scope)), new Set(['personal', 'department', 'company']));
  }
  assert.notDeepEqual(before.activity.todayEvents.filter(event => event.scope === 'department'),
    after.activity.todayEvents.filter(event => event.scope === 'department'));
  assert.ok(!('sourceMessageId' in assigned));
  assert.equal(after.activity.tasks.find(row => row.id === 'task-tech-check')?.source?.messageId, 'msg-dm-spec');
  const reloaded = await loadWorkspace();
  assert.deepEqual(reloaded.activity, after.activity);
  assert.equal(reloaded.current?.id, sales);
  const loggedOut = await signOut();
  assert.equal(loggedOut.activity.messages.length, 0);
  assert.equal(loggedOut.activity.tasks.length, 0);
});

test('부서·직급·직책의 생성과 이름 변경, 직원 생성·비활성화·재활성화가 ID로 이어진다', async () => {
  mockBrowser();
  await signIn(admin);
  const deptName = '시연 현장팀';
  const deptView = await saveCatalogEntry(admin, 'departments', null, deptName);
  const departmentId = deptView.departments.find(row => row.name === deptName)!.id;
  const rankView = await saveCatalogEntry(admin, 'ranks', null, '시연 직급');
  const rankId = rankView.ranks.find(row => row.name === '시연 직급')!.id;
  const positionView = await saveCatalogEntry(admin, 'positions', null, '시연 직책');
  const positionId = positionView.positions.find(row => row.name === '시연 직책')!.id;
  const input = { name: '테스트 직원', departmentId, rankId, positionId, extension: '6031', active: true, roleId: 'employee' };
  await assert.rejects(createEmployee(admin, { ...input, departmentId: 'missing' }));
  const created = await createEmployee(admin, input);
  const id = created.employees.find(row => row.name === input.name)!.id;
  assert.equal(created.employees.length, 16);
  await assert.rejects(saveCatalogEntry(admin, 'departments', null, deptName));
  await saveCatalogEntry(admin, 'departments', departmentId, '시연 장비팀');
  await saveCatalogEntry(admin, 'ranks', rankId, '장비 직급');
  const updated = await saveCatalogEntry(admin, 'positions', positionId, '장비 직책');
  const unchanged = employee(updated, id);
  assert.equal(unchanged.departmentId, departmentId);
  assert.equal(unchanged.rank, '장비 직급');
  assert.equal(unchanged.position, '장비 직책');
  const deactivated = await updateEmployee(admin, id, { ...unchanged, active: false });
  assert.equal(employee(deactivated, id).active, false);
  await assert.rejects(signIn(id));
  assert.equal((await loadWorkspace()).current?.id, admin);
  await updateEmployee(admin, id, { ...unchanged, active: true });
  const reactivated = await signIn(id);
  assert.equal(reactivated.current?.id, id);
  assert.deepEqual(reactivated.activity.tasks, []);
  await assert.rejects(saveCatalogEntry(admin, 'ranks', null, '부정한 직급'));
});

test('부서 한정 직원 관리자는 다른 부서나 역할을 통해 권한을 확대할 수 없다', async () => {
  mockBrowser();
  const root = await signIn(admin);
  const oldSales = employee(root, sales);
  const oldRental = employee(root, 'emp-rental-member');
  await saveRoleGrants(admin, 'lead', [
    { permission: 'employees.manage', departmentId: 'sales' },
    { permission: 'roles.assign', departmentId: 'sales' },
    { permission: 'departments.manage', departmentId: 'sales' },
  ]);
  const actor = await signIn(salesLead);
  assert.ok(actor.capabilities.includes('employees.manage'));
  await updateEmployee(salesLead, sales, { ...oldSales, extension: '6851' });
  await assert.rejects(updateEmployee(salesLead, oldRental.id, { ...oldRental, extension: '6851' }));
  await assert.rejects(updateEmployee(salesLead, sales, { ...oldSales, departmentId: 'rental' }));
  await assert.rejects(updateEmployee(salesLead, sales, { ...oldSales, roleId: 'admin' }));
  await assert.rejects(saveCatalogEntry(salesLead, 'departments', 'rental', '시연 렌탈팀'));
  await assert.rejects(saveRoleGrants(salesLead, 'employee', [{ permission: 'permissions.manage', departmentId: null }]));
  await assert.rejects(resetDemo(salesLead));
  const rentalLead = await signIn('emp-rental-lead');
  assert.ok(!rentalLead.capabilities.includes('employees.manage'));
  await assert.rejects(updateEmployee('emp-rental-lead', oldRental.id, { ...oldRental, extension: '6851' }));
  assert.notEqual(employee(await loadWorkspace(), oldRental.id).extension, '6851');
  assert.equal(employee(await loadWorkspace(), sales).roleId, 'employee');
});

test('마지막 전사 권한 관리자의 계정·역할을 보호하고 대체 관리자 지정 후 변경한다', async () => {
  mockBrowser();
  const view = await signIn(admin);
  const self = employee(view, admin);
  await assert.rejects(updateEmployee(admin, admin, { ...self, active: false }));
  await assert.rejects(updateEmployee(admin, admin, { ...self, roleId: 'employee' }));
  await assert.rejects(saveRoleGrants(admin, 'admin', []));
  const restored = await loadWorkspace();
  assert.equal(restored.current?.active, true);
  assert.ok(restored.capabilities.includes('permissions.manage'));
  await updateEmployee(admin, 'emp-tech', { ...employee(restored, 'emp-tech'), roleId: 'admin' });
  const alternate = await signIn('emp-tech');
  assert.ok(alternate.capabilities.includes('permissions.manage'));
  await updateEmployee('emp-tech', admin, { ...self, active: false });
  await assert.rejects(signIn(admin));
});

test('역할 배정만 허용된 직원은 역할만 변경하며 인사 정보와 상위 권한은 변경할 수 없다', async () => {
  mockBrowser();
  await signIn(admin);
  await saveRoleGrants(admin, 'lead', [{ permission: 'roles.assign', departmentId: null }]);
  const operator = await signIn(salesLead);
  const original = employee(operator, sales);
  assert.deepEqual(operator.capabilities, ['roles.assign']);
  await assert.rejects(updateEmployee(salesLead, sales, { ...original, roleId: 'executive', extension: '5533' }));
  assert.equal(employee(await loadWorkspace(), sales).roleId, 'employee');
  const changed = await updateEmployee(salesLead, sales, { ...original, roleId: 'executive' });
  const updated = employee(changed, sales);
  assert.equal(updated.roleId, 'executive');
  assert.equal(updated.extension, original.extension);
  await assert.rejects(updateEmployee(salesLead, sales, { ...updated, departmentId: 'rental' }));
  await assert.rejects(updateEmployee(salesLead, sales, { ...updated, roleId: 'admin' }));
  assert.equal(employee(await loadWorkspace(), sales).departmentId, original.departmentId);
});

test('먼저 저장된 인사이동·명칭·권한은 이전 상태로 열린 관리 폼에서 덮어쓸 수 없다', async () => {
  mockBrowser();
  const initial = await signIn(admin);
  const original = employee(initial, sales);
  await updateEmployee(admin, sales, { ...original, departmentId: 'rental' }, original);
  await assert.rejects(updateEmployee(admin, sales, { ...original, extension: '6701' }, original));
  const fresh = employee(await loadWorkspace(), sales);
  assert.equal(fresh.departmentId, 'rental');
  assert.equal(fresh.extension, original.extension);
  await updateEmployee(admin, sales, { ...fresh, extension: '6701' }, fresh);
  await saveCatalogEntry(admin, 'departments', 'rental', '렌탈지원팀', '렌탈팀');
  await assert.rejects(saveCatalogEntry(admin, 'departments', 'rental', '대여팀', '렌탈팀'));
  const beforeGrants = initial.roleGrants.lead;
  await saveRoleGrants(admin, 'lead', [{ permission: 'employees.manage', departmentId: 'sales' }], beforeGrants);
  await assert.rejects(saveRoleGrants(admin, 'lead', [], beforeGrants));
  const latest = await loadWorkspace();
  assert.equal(latest.departments.find(row => row.id === 'rental')?.name, '렌탈지원팀');
  assert.deepEqual(latest.roleGrants.lead, [{ permission: 'employees.manage', departmentId: 'sales' }]);
});
