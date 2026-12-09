import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityForAccount, seoulDate, sortTasksByDue, type ActivityData } from '../lib/activity';
import {
  createTask, createWorkLog, deleteMessage, ensureDirectConversation, loadWorkspace, readAttachment,
  resetDemo, resolveTaskSource, sendMessage, signIn, signOut, updateEmployee, updateTaskChecklist, updateTaskStatus,
  updateWorkLog, type WorkspaceSnapshot,
} from '../lib/workspace';
import phase1 from './fixtures/phase1-workspace.json';
import { mockBrowser } from './mock-browser';

const sales = 'emp-sales';
const colleague = 'emp-sales-lead';
const tech = 'emp-tech';
const admin = 'emp-admin';

function request(overrides: Partial<Parameters<typeof createTask>[1]> = {}) {
  return {
    requestId: crypto.randomUUID(), title: '디지털 믹서 입력 점검', body: '공유용 점검 요청',
    assigneeId: tech, assignedDepartmentId: 'tech', dueDate: '2028-02-29',
    priority: '높음' as const, ...overrides,
  };
}

function logInput() {
  return {
    requestId: crypto.randomUUID(), workDate: '2026-11-20',
    todayWork: '시험 장비 입력 점검', issues: '모니터 케이블 교체', nextPlan: '수신기 연결 확인',
  };
}

function findTask(view: WorkspaceSnapshot, id: string) {
  const row = view.activity.tasks.find(item => item.id === id);
  assert.ok(row, '현재 계정이 열 수 있는 업무');
  return row;
}

function findLog(view: WorkspaceSnapshot, id: string) {
  const row = view.activity.workLogs.find(item => item.id === id);
  assert.ok(row, '현재 계정의 업무일지');
  return row;
}

async function savedActivity(factory: IDBFactory): Promise<ActivityData> {
  return new Promise((resolve, reject) => {
    const open = factory.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('activity', 'readonly');
      const get = tx.objectStore('activity').get('workspace');
      tx.oncomplete = () => { db.close(); resolve(get.result.value); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

test('비공개 DM 참여자와 업무 담당자의 권한을 각각 검사하고 제삼자에게 원문·첨부 정보를 노출하지 않는다', async () => {
  const { database } = mockBrowser();
  await signIn(sales);
  const chat = await ensureDirectConversation(sales, colleague);
  const secret = '영업 내부 조율 가격은 공개 금지';
  const filename = '내부-가격표.txt';
  const message = await sendMessage(sales, {
    requestId: crypto.randomUUID(), conversationId: chat, body: secret,
    attachments: [{ name: filename, blob: new Blob([secret], { type: 'text/plain' }) }],
  });
  const source = { messageId: message, conversationId: chat };
  const input = { ...request({ source }), requesterId: admin, status: '완료', progress: 100 };
  const id = await createTask(sales, input);
  const requested = findTask(await loadWorkspace(), id);
  assert.deepEqual(requested.source, source);
  assert.equal(requested.title, input.title);
  assert.equal(requested.body, input.body);
  assert.equal(requested.requesterId, sales);
  assert.equal(requested.status, '대기');
  assert.equal(requested.progress, 0);
  assert.ok(!('requestId' in requested));

  const participant = await signIn(colleague);
  assert.ok(participant.activity.messages.some(row => row.id === message));
  assert.ok(!participant.activity.tasks.some(row => row.id === id));
  await assert.rejects(updateTaskStatus(colleague, id, { status: '완료', expectedUpdatedAt: requested.updatedAt }));
  await assert.rejects(updateTaskChecklist(colleague, id, { type: 'add', itemId: crypto.randomUUID(), text: '참여자가 넣은 항목' }));

  const recipient = await signIn(tech);
  assert.equal(findTask(recipient, id).source, null);
  assert.ok(!recipient.activity.messages.some(row => row.id === message));
  for (const value of [secret, filename, message, chat]) {
    assert.ok(!JSON.stringify(recipient.activity).includes(value), '비참여 스냅숏에서 원문 정보를 제외한다');
  }
  await assert.rejects(resolveTaskSource(tech, message));
  await assert.rejects(createTask(tech, request({ source })));
  const actual = await savedActivity(database);
  const notifications = actual.taskNotifications?.filter(row => row.taskId === id) ?? [];
  assert.deepEqual(notifications.map(row => [row.recipientId, row.checkedAt]), [[tech, null]]);
  assert.ok(!JSON.stringify(notifications).includes(message));
  assert.ok(!JSON.stringify(notifications).includes(secret));
  const directory = await signIn(admin);
  assert.ok(!directory.activity.tasks.some(row => row.id === id));
  assert.ok(!directory.activity.messages.some(row => row.id === message));

  // 관리자 역할을 추가해도 담당자에게 비공개 DM 참여 자격이 생기지 않는다.
  const person = directory.employees.find(row => row.id === tech)!;
  await updateEmployee(admin, tech, { ...person, roleId: 'admin' });
  assert.equal(findTask(await signIn(tech), id).source, null);
  await signIn(sales);
  await deleteMessage(sales, message);
  assert.equal(findTask(await loadWorkspace(), id).source, null);
  assert.equal(findTask(await signIn(tech), id).body, input.body);
});

test('업무 상태는 담당자만 변경하며 서울 날짜 경계·동시 편집을 검증하고 진행률을 건드리지 않는다', async () => {
  const { database } = mockBrowser();
  const requester = await signIn(sales);
  const id = await createTask(sales, request({ dueDate: '2027-02-28', checklist: ['입력 확인', '출력 확인'] }));
  const created = findTask(await loadWorkspace(), id);
  assert.equal(created.status, '대기');
  assert.equal(created.progress, 0);
  await assert.rejects(updateTaskStatus(sales, id, { status: '진행 중', expectedUpdatedAt: created.updatedAt }));
  await signIn(tech);
  await assert.rejects(updateTaskStatus(tech, id, { status: '지연' as never, expectedUpdatedAt: created.updatedAt }));
  assert.equal(findTask(await loadWorkspace(), id).updatedAt, created.updatedAt);
  const concurrent = await Promise.allSettled([
    updateTaskStatus(tech, id, { status: '진행 중', expectedUpdatedAt: created.updatedAt }),
    updateTaskStatus(tech, id, { status: '검토', expectedUpdatedAt: created.updatedAt }),
  ]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  let row = findTask(await loadWorkspace(), id);
  assert.ok(row.status === '진행 중' || row.status === '검토');
  const raw = await savedActivity(database);
  function overdue(before: ActivityData, instant: string) {
    const result = activityForAccount(before, requester.current, requester.employees, requester.departments, new Date(instant));
    return result.tasks.find(item => item.id === id)?.overdue;
  }
  assert.equal(overdue(raw, '2027-02-28T14:59:59.999Z'), false);
  assert.equal(overdue(raw, '2027-02-28T15:00:00Z'), true);

  // 체크 항목을 모두 끝내도 상태는 그대로이고, 상태를 바꿔도 진행률은 그대로다.
  for (const item of row.checklist) await updateTaskChecklist(tech, id, { type: 'toggle', itemId: item.id, done: true });
  row = findTask(await loadWorkspace(), id);
  assert.equal(row.progress, 100);
  assert.notEqual(row.status, '완료');
  await updateTaskStatus(tech, id, { status: '대기', expectedUpdatedAt: row.updatedAt });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual([row.status, row.progress], ['대기', 100]);
  await updateTaskStatus(tech, id, { status: '완료', expectedUpdatedAt: row.updatedAt });
  assert.equal(overdue(await savedActivity(database), '2027-03-01T15:00:00Z'), false);
  row = findTask(await loadWorkspace(), id);
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: row.checklist[0].id, done: false });
  const result = findTask(await signIn(sales), id);
  assert.deepEqual([result.status, result.progress], ['완료', 50]);
});

test('체크리스트 진행률은 담당자의 체크로만 계산하고 요청자는 읽기만 한다', async () => {
  const { database } = mockBrowser();
  await signIn(sales);
  const requestId = crypto.randomUUID();
  const input = request({ requestId, title: '현장 무선 마이크 4대 점검', checklist: ['수량 확인', ' 주파수 설정 ', '', '현장 테스트'] });
  const id = await createTask(sales, input);
  assert.equal(await createTask(sales, input), id, '같은 요청을 다시 보내도 한 건만 만든다');
  let row = findTask(await loadWorkspace(), id);
  assert.deepEqual(row.checklist.map(item => [item.text, item.done]), [['수량 확인', false], ['주파수 설정', false], ['현장 테스트', false]]);
  assert.deepEqual([row.progress, row.legacyProgress], [0, null]);
  const [count, frequency, site] = row.checklist.map(item => item.id);
  for (const change of [
    { type: 'toggle', itemId: count, done: true }, { type: 'add', itemId: crypto.randomUUID(), text: '요청자가 추가' },
    { type: 'edit', itemId: count, text: '요청자가 수정', expectedText: '수량 확인' }, { type: 'remove', itemId: count, expectedText: '수량 확인' },
  ] as const) await assert.rejects(updateTaskChecklist(sales, id, change));
  assert.equal(findTask(await loadWorkspace(), id).updatedAt, row.updatedAt);

  await signIn(tech);
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: count, done: true });
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: frequency, done: true });
  assert.equal(findTask(await signIn(sales), id).progress, 67);
  await signIn(tech);
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: frequency, done: false });
  row = findTask(await loadWorkspace(), id);
  assert.equal(row.progress, 33);
  assert.equal(row.status, '대기');

  // 같은 항목 추가를 다시 보내도 한 번만 들어간다.
  const added = crypto.randomUUID();
  await updateTaskChecklist(tech, id, { type: 'add', itemId: added, text: '  예비 배터리 확인 ' });
  await updateTaskChecklist(tech, id, { type: 'add', itemId: added, text: '예비 배터리 확인' });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual(row.checklist.map(item => item.text), ['수량 확인', '주파수 설정', '현장 테스트', '예비 배터리 확인']);
  assert.equal(row.progress, 25);
  // 두 창에서 같은 항목을 고치면 먼저 저장한 문구를 나중 창의 오래된 초안이 덮어쓰지 못한다.
  await updateTaskChecklist(tech, id, { type: 'edit', itemId: site, text: '현장 수신 테스트', expectedText: '현장 테스트' });
  await assert.rejects(
    updateTaskChecklist(tech, id, { type: 'edit', itemId: site, text: '현장 송신 테스트', expectedText: '현장 테스트' }),
    /다른 창에서 이 항목이 수정되었습니다/);
  // 같은 저장을 다시 보내는 재시도는 충돌이 아니다.
  await updateTaskChecklist(tech, id, { type: 'edit', itemId: site, text: '현장 수신 테스트', expectedText: '현장 테스트' });
  await updateTaskChecklist(tech, id, { type: 'remove', itemId: added, expectedText: '예비 배터리 확인' });
  await updateTaskChecklist(tech, id, { type: 'remove', itemId: added, expectedText: '예비 배터리 확인' });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual(row.checklist.map(item => item.text), ['수량 확인', '주파수 설정', '현장 수신 테스트']);
  assert.equal(row.progress, 33);
  await assert.rejects(updateTaskChecklist(tech, id, { type: 'toggle', itemId: added, done: true }));
  for (const text of ['   ', '가'.repeat(81)]) {
    await assert.rejects(updateTaskChecklist(tech, id, { type: 'add', itemId: crypto.randomUUID(), text }));
  }
  for (const itemId of [frequency, site]) await updateTaskChecklist(tech, id, { type: 'toggle', itemId, done: true });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual([row.progress, row.status], [100, '대기']);
  for (const item of row.checklist) await updateTaskChecklist(tech, id, { type: 'remove', itemId: item.id, expectedText: item.text });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual([row.checklist.length, row.progress, row.legacyProgress], [0, 0, null]);
  const stored = (await savedActivity(database)).tasks.find(task => task.id === id)!;
  assert.deepEqual([stored.checklist, stored.progress], [[], 0]);
  await assert.rejects(createTask(sales, request({ checklist: Array.from({ length: 21 }, (_, index) => '항목 ' + index) })));
});

test('체크 항목이 남은 업무는 남은 개수를 확인해야 완료하고, 다른 창에서 문구가 바뀐 항목은 최신 문구를 확인해야 삭제한다', async () => {
  mockBrowser();
  await signIn(sales);
  const id = await createTask(sales, request({ title: '무선 마이크 출고 준비', checklist: ['수량 확인', '주파수 설정', '현장 테스트'] }));
  const bare = await createTask(sales, request({ title: '체크 항목 없는 요청' }));
  await signIn(tech);
  let row = findTask(await loadWorkspace(), id);
  const [count, frequency, site] = row.checklist.map(item => item.id);
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: count, done: true });
  row = findTask(await loadWorkspace(), id);

  // 남은 개수를 확인하지 않았거나 다른 개수를 확인한 완료는 저장하지 않는다.
  const complete = (confirmedRemaining?: number) =>
    updateTaskStatus(tech, id, { status: '완료', expectedUpdatedAt: row.updatedAt, confirmedRemaining });
  await assert.rejects(complete(), /체크하지 않은 항목이 2개 남아 있습니다/);
  await assert.rejects(complete(1), /체크하지 않은 항목이 2개 남아 있습니다/);
  assert.deepEqual([findTask(await loadWorkspace(), id).status, findTask(await loadWorkspace(), id).updatedAt], ['대기', row.updatedAt]);
  // 다른 상태로 바꿀 때는 확인이 필요 없다.
  await updateTaskStatus(tech, id, { status: '진행 중', expectedUpdatedAt: row.updatedAt });
  row = findTask(await loadWorkspace(), id);
  await complete(2);
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual([row.status, row.progress], ['완료', 33], '완료해도 진행률은 체크한 비율 그대로다');
  // 이미 완료한 업무를 다시 저장하거나 되돌릴 때는 묻지 않는다.
  await updateTaskStatus(tech, id, { status: '검토', expectedUpdatedAt: row.updatedAt });
  row = findTask(await loadWorkspace(), id);
  for (const itemId of [frequency, site]) await updateTaskChecklist(tech, id, { type: 'toggle', itemId, done: true });
  row = findTask(await loadWorkspace(), id);
  // 남은 개수를 확인해 보냈는데 그 사이 모두 체크되었다면, 확인한 내용과 달라졌으므로 저장하지 않는다.
  await assert.rejects(complete(1), /지금은 남은 항목이 없습니다/);
  assert.deepEqual([findTask(await loadWorkspace(), id).status, findTask(await loadWorkspace(), id).updatedAt], ['검토', row.updatedAt]);
  await complete();
  // 항목이 없는 업무는 바로 완료한다.
  const plain = findTask(await loadWorkspace(), bare);
  await updateTaskStatus(tech, bare, { status: '완료', expectedUpdatedAt: plain.updatedAt });
  assert.equal(findTask(await loadWorkspace(), bare).status, '완료');

  // 삭제를 누를 때 보던 문구가 저장된 문구와 다르면 지우지 않는다.
  await updateTaskChecklist(tech, id, { type: 'edit', itemId: site, text: '현장 수신 테스트', expectedText: '현장 테스트' });
  await assert.rejects(
    updateTaskChecklist(tech, id, { type: 'remove', itemId: site, expectedText: '현장 테스트' }),
    /다른 창에서 이 항목이 수정되었습니다/);
  assert.equal(findTask(await loadWorkspace(), id).checklist.length, 3);
  await updateTaskChecklist(tech, id, { type: 'remove', itemId: site, expectedText: '현장 수신 테스트' });
  // 이미 지워진 항목의 삭제를 다시 보내는 것은 충돌이 아니다. 체크·해제는 마지막 저장이 적용된다.
  await updateTaskChecklist(tech, id, { type: 'remove', itemId: site, expectedText: '현장 테스트' });
  await updateTaskChecklist(tech, id, { type: 'toggle', itemId: count, done: false });
  row = findTask(await loadWorkspace(), id);
  assert.deepEqual([row.checklist.map(item => item.text), row.progress, row.status], [['수량 확인', '주파수 설정'], 50, '완료']);
});

test('체크리스트 이전에 저장한 진행률은 이전 값으로 구분해 보여주고 첫 항목부터 새 기준으로 계산한다', async () => {
  const { database } = mockBrowser();
  const view = await signIn(sales);
  const legacy = findTask(view, 'task-sales-quote');
  assert.deepEqual([legacy.progress, legacy.legacyProgress, legacy.checklist.length], [65, 65, 0]);
  await updateTaskStatus(sales, legacy.id, { status: '검토', expectedUpdatedAt: legacy.updatedAt });
  let row = findTask(await loadWorkspace(), legacy.id);
  assert.deepEqual([row.status, row.progress, row.legacyProgress], ['검토', 65, 65]);
  assert.ok(!('checklist' in (await savedActivity(database)).tasks.find(task => task.id === legacy.id)!));
  const itemId = crypto.randomUUID();
  await updateTaskChecklist(sales, legacy.id, { type: 'add', itemId, text: '견적 항목 정리' });
  row = findTask(await loadWorkspace(), legacy.id);
  assert.deepEqual([row.progress, row.legacyProgress], [0, null]);
  await updateTaskChecklist(sales, legacy.id, { type: 'toggle', itemId, done: true });
  assert.equal(findTask(await loadWorkspace(), legacy.id).progress, 100);
});

/** 지금 저장소를 체크리스트 도입 직후 버전(v5)으로 되돌려, 이전 버전 탭이 함께 쓰던 상태를 만든다. */
async function reopenAsV5(factory: IDBFactory, change: (data: ActivityData, configuration: { roles: { id: string; grants: { permission: string }[] }[] }) => void) {
  const names = ['configuration', 'employees', 'activity', 'attachmentBlobs'];
  const rows = await new Promise<unknown[][]>((resolve, reject) => {
    const open = factory.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(names, 'readonly');
      const reads = names.map(name => tx.objectStore(name).getAll());
      tx.oncomplete = () => { db.close(); resolve(reads.map(read => read.result)); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
  change((rows[2][0] as { value: ActivityData }).value, rows[0][0] as Parameters<typeof change>[1]);
  await new Promise<void>((resolve, reject) => {
    const remove = factory.deleteDatabase('work-os-demo');
    remove.onerror = () => reject(remove.error);
    remove.onsuccess = () => resolve();
  });
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('work-os-demo', 5);
    open.onupgradeneeded = () => names.forEach((name, index) => {
      const store = open.result.createObjectStore(name, { keyPath: 'id' });
      rows[index].forEach(row => store.add(row));
    });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { open.result.close(); resolve(); };
  });
}

test('v5→v6 전환은 이전 버전 탭이 덮어쓴 수동 진행률을 바로잡고 이후 이전 버전의 쓰기를 막는다', async () => {
  const { database } = mockBrowser();
  await signIn(sales);
  const checked = await createTask(sales, request({ title: '체크 항목이 있는 업무', assigneeId: sales, assignedDepartmentId: 'sales', checklist: ['가', '나', '다'] }));
  const empty = await createTask(sales, request({ title: '체크 항목이 없는 업무', assigneeId: sales, assignedDepartmentId: 'sales' }));
  const first = findTask(await loadWorkspace(), checked).checklist[0].id;
  await updateTaskChecklist(sales, checked, { type: 'toggle', itemId: first, done: true });
  const before = await savedActivity(database);

  // 이전 버전 탭은 체크리스트를 모른 채 같은 업무에 수동 진행률을 저장한다.
  // 관리자는 v5에서 시스템 관리자 역할의 ‘외부 바로가기 관리’ 권한만 직접 회수해 두었다.
  await reopenAsV5(database, (data, configuration) => {
    data.tasks.find(task => task.id === checked)!.progress = 50;
    Object.assign(data.tasks.find(task => task.id === empty)!, { progress: 40, status: '진행 중' });
    const role = configuration.roles.find(item => item.id === 'admin')!;
    assert.ok(role.grants.some(grant => grant.permission === 'shortcuts.manage'));
    role.grants = role.grants.filter(grant => grant.permission !== 'shortcuts.manage');
  });
  const view = await loadWorkspace();
  assert.equal(view.current?.id, sales, '전환 뒤에도 로그인한 계정을 유지한다');
  let row = findTask(view, checked);
  assert.deepEqual([row.progress, row.legacyProgress, row.checklist.length], [33, null, 3], '체크 항목이 있으면 항목 기준으로 다시 계산한다');
  row = findTask(view, empty);
  assert.deepEqual([row.progress, row.legacyProgress, row.status], [40, 40, '진행 중'], '항목 없이 남은 수동 값은 이전 진행률로 보존한다');
  row = findTask(view, 'task-sales-quote');
  assert.deepEqual([row.progress, row.legacyProgress], [65, 65], '기존 수동 기록은 그대로다');
  const after = await savedActivity(database);
  assert.ok(!('checklist' in after.tasks.find(task => task.id === empty)!));
  assert.equal(after.tasks.length, before.tasks.length);
  assert.deepEqual(after.messages, before.messages);
  // v5→v6은 업무 진행률만 맞춘다. 일정·알림을 다시 보강하지 않고 역할 설정도 건드리지 않는다.
  assert.deepEqual(after.events, before.events);
  assert.deepEqual([after.taskNotifications, after.messageNotifications], [before.taskNotifications, before.messageNotifications]);

  // 전환한 뒤에는 이전 버전(v5)으로 저장소를 열 수 없어 같은 불일치가 다시 생기지 않는다.
  const stale = await new Promise<DOMException | null>(resolve => {
    const open = database.open('work-os-demo', 5);
    open.onerror = () => resolve(open.error);
    open.onsuccess = () => { open.result.close(); resolve(null); };
  });
  assert.equal(stale?.name, 'VersionError');
  await updateTaskChecklist(sales, checked, { type: 'toggle', itemId: first, done: false });
  assert.equal(findTask(await loadWorkspace(), checked).progress, 0);
  const manager = await signIn(admin);
  assert.ok(!manager.capabilities.includes('shortcuts.manage'), '회수한 권한은 전환 뒤에도 회수된 상태다');
  for (const kept of ['employees.manage', 'permissions.manage', 'workspace.reset'] as const) assert.ok(manager.capabilities.includes(kept));
  assert.equal((await loadWorkspace()).capabilities.includes('shortcuts.manage'), false, '다시 열어도 되살아나지 않는다');
});

test('요청 검증은 저장 시점의 마감일·소속·활성 상태와 대화 접근권을 반영하고 기존 배정은 보존한다', async () => {
  const { database } = mockBrowser();
  await signIn(sales);
  const message = await sendMessage(sales, { requestId: crypto.randomUUID(), conversationId: 'channel-sales', body: '부서 전용 업무 원문' });
  const source = { conversationId: 'channel-sales', messageId: message };
  const id = await createTask(sales, request({ source }));
  const before = await savedActivity(database);
  for (const invalid of [
    request({ title: '   ' }), request({ dueDate: '2027-02-29' }), request({ dueDate: '2027-2-1' }),
    request({ assigneeId: 'unknown' }), request({ assignedDepartmentId: 'rental' }),
    request({ priority: '중간' as never }), request({ source: { ...source, conversationId: 'channel-rental' } }),
  ]) await assert.rejects(createTask(sales, invalid));
  assert.equal((await savedActivity(database)).tasks.length, before.tasks.length);
  const directory = await signIn(admin);
  const find = (who: string) => directory.employees.find(person => person.id === who)!;
  await updateEmployee(admin, sales, { ...find(sales), departmentId: 'rental' });
  await updateEmployee(admin, tech, { ...find(tech), departmentId: 'management' });
  const moved = await signIn(sales);
  assert.equal(findTask(moved, id).source, null);
  await assert.rejects(createTask(sales, request()));
  await assert.rejects(createTask(sales, request({ assignedDepartmentId: 'management', source })));
  const assigned = findTask(await signIn(tech), id);
  assert.equal(assigned.assignedDepartmentId, 'tech');
  await updateTaskStatus(tech, id, { status: '검토', expectedUpdatedAt: assigned.updatedAt });
  await signIn(admin);
  await updateEmployee(admin, tech, { ...find(tech), departmentId: 'management', active: false });
  await signIn(sales);
  await assert.rejects(createTask(sales, request({ assignedDepartmentId: 'management' })));
  const stillAssigned = findTask(await loadWorkspace(), id);
  assert.equal(stillAssigned.assigneeId, tech);
  assert.equal(stillAssigned.status, '검토');
  await assert.rejects(signIn(tech));
  await signOut();
  await assert.rejects(createTask(sales, request()));
});

test('업무와 알림은 한 번에 저장하며 실패 후 재시도와 이중 제출에도 한 건만 남는다', async t => {
  const { database } = mockBrowser();
  await signIn(sales);
  const input = request();
  const before = await savedActivity(database);
  const put = IDBObjectStore.prototype.put;
  let failed = false;
  t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
    if (this.name === 'activity') {
      failed = true;
      throw new DOMException('Simulated full storage', 'QuotaExceededError');
    }
    return put.apply(this, args);
  });
  try { await assert.rejects(createTask(sales, input)); } finally { t.mock.restoreAll(); }
  assert.equal(failed, true);
  const afterFailure = await savedActivity(database);
  assert.deepEqual(afterFailure.tasks, before.tasks);
  assert.deepEqual(afterFailure.taskNotifications, before.taskNotifications);
  const [a, b] = await Promise.all([createTask(sales, input), createTask(sales, input)]);
  assert.equal(a, b);
  const afterRetry = await savedActivity(database);
  assert.equal(afterRetry.tasks.length, before.tasks.length + 1);
  assert.equal(afterRetry.taskNotifications?.filter(item => item.taskId === a && item.recipientId === tech).length, 1);
  const own = await createTask(sales, request({ assigneeId: sales, assignedDepartmentId: 'sales' }));
  assert.equal((await savedActivity(database)).taskNotifications?.filter(item => item.taskId === own).length, 0);
  await signIn(tech);
  const otherRequester = await createTask(tech, { ...input, assigneeId: sales, assignedDepartmentId: 'sales' });
  assert.notEqual(otherRequester, a);
  assert.equal(findTask(await loadWorkspace(), otherRequester).requesterId, tech);
});

test('업무일지는 작성자별로 저장·조회하고 중복 제출·오래된 편집·다른 계정의 수정은 막는다', async () => {
  mockBrowser();
  await signIn(sales);
  const input = { ...logInput(), authorId: admin };
  const [id, again] = await Promise.all([createWorkLog(sales, input), createWorkLog(sales, input)]);
  assert.equal(id, again);
  assert.equal((await loadWorkspace()).activity.workLogs.filter(row => row.id === id).length, 1);
  const written = findLog(await loadWorkspace(), id);
  assert.equal(written.authorId, sales);
  assert.equal(written.issues, input.issues);
  assert.equal(written.nextPlan, input.nextPlan);
  assert.ok(!('requestId' in written));
  await assert.rejects(createWorkLog(sales, { ...input, requestId: crypto.randomUUID(), workDate: '2026-11-31' }));
  await updateWorkLog(sales, id, { ...input, todayWork: '점검 내용 추가', expectedUpdatedAt: written.updatedAt });
  await assert.rejects(updateWorkLog(sales, id, { ...input, todayWork: '오래된 문구', expectedUpdatedAt: written.updatedAt }));
  const updated = findLog(await loadWorkspace(), id);
  for (const outsider of [tech, admin]) {
    const other = await signIn(outsider);
    assert.ok(other.activity.workLogs.every(row => row.authorId === outsider));
    assert.ok(!other.activity.workLogs.some(row => row.id === id));
    await assert.rejects(updateWorkLog(outsider, id, { ...input, expectedUpdatedAt: updated.updatedAt }));
    await assert.rejects(updateWorkLog(sales, id, { ...input, expectedUpdatedAt: updated.updatedAt }));
  }
  assert.equal(findLog(await signIn(sales), id).todayWork, '점검 내용 추가');
});

async function installV3(factory: IDBFactory) {
  // v3 당시의 실제 저장 형식으로 DB를 만든다. 새 시드나 최신 어댑터를 거치지 않는다.
  const legacy = structuredClone(phase1);
  const seededAt = legacy.configuration.seededAt;
  const generation = 'phase-3-after-profile-edit';
  const blob = new Blob(['기존 첨부 보존'], { type: 'text/plain' });
  const configuration = {
    ...legacy.configuration, schemaVersion: 2, seedVersion: 2, generation,
    roles: legacy.configuration.roles.map(({ id, name, permissions }) => ({
      id, name, grants: (id === 'admin'
        ? ['employees.manage', 'departments.manage', 'titles.manage', 'roles.assign', 'permissions.manage', 'workspace.reset']
        : permissions).map(permission => ({ permission, departmentId: null })),
    })),
  };
  legacy.employees.find(person => person.id === sales)!.extension = '6551';
  const activity = {
    conversations: [{ id: 'saved-dm', kind: 'dm', title: '', memberIds: [sales, tech] }],
    messages: [{
      id: 'saved-message', conversationId: 'saved-dm', authorId: sales, body: '이전 버전의 개인 대화',
      createdAt: seededAt, editedAt: seededAt, requestId: 'legacy-send', readBy: [sales, tech], mentionIds: [],
      reactions: [{ employeeId: tech, emoji: '👍' }], attachments: [{ id: 'saved-file', name: '이전-설정.txt', type: blob.type, size: blob.size }],
    }],
    tasks: [{
      id: 'saved-task', title: '기존 요청', body: '확인 완료한 이전 작업', requesterId: sales, assigneeId: tech,
      assignedDepartmentId: 'tech', createdAt: seededAt, updatedAt: seededAt, dueDate: '2027-04-17',
      priority: '긴급', status: '검토', progress: 90, sourceMessageId: 'saved-message',
    }],
    events: [], notices: [], messageNotifications: [{
      id: 'saved-notice', recipientId: tech, conversationId: 'saved-dm', messageId: 'saved-message', createdAt: seededAt, checkedAt: seededAt,
    }],
  };
  await new Promise<void>((resolve, reject) => {
    const open = factory.open('work-os-demo', 3);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('configuration', { keyPath: 'id' }).add(configuration);
      const people = db.createObjectStore('employees', { keyPath: 'id' });
      legacy.employees.forEach(person => people.add(person));
      db.createObjectStore('activity', { keyPath: 'id' }).add({ id: 'workspace', value: activity });
      db.createObjectStore('attachmentBlobs', { keyPath: 'id' }).add({ id: 'saved-file', blob });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { open.result.close(); resolve(); };
  });
  return { activity, generation };
}

test('v3→v4 이관은 기존 세션·업무·첨부·메시지 알림을 보존하고 명시적 초기화는 변경분을 지운다', async () => {
  const { database, storage } = mockBrowser();
  const { activity, generation } = await installV3(database);
  const pointer = JSON.stringify({ employeeId: sales, generation });
  storage.setItem('work-os.session', pointer);
  storage.setItem('outside.work-os', '보존');
  const upgraded = await loadWorkspace();
  assert.equal(storage.getItem('work-os.session'), pointer);
  assert.equal(upgraded.current?.extension, '6551');
  const oldTask = findTask(upgraded, 'saved-task');
  assert.equal(oldTask.status, '검토');
  assert.deepEqual([oldTask.progress, oldTask.legacyProgress, oldTask.checklist.length], [90, 90, 0]);
  assert.equal(oldTask.priority, '긴급');
  assert.deepEqual(oldTask.source, { messageId: 'saved-message', conversationId: 'saved-dm' });
  assert.deepEqual((await savedActivity(database)).messageNotifications, activity.messageNotifications);
  const previousMessage = upgraded.activity.messages.find(row => row.id === 'saved-message')!;
  assert.deepEqual(previousMessage.reactions, activity.messages[0].reactions);
  assert.deepEqual(previousMessage.readBy, [sales, tech]);
  assert.equal(await (await readAttachment(sales, 'saved-message', 'saved-file')).text(), '기존 첨부 보존');
  assert.ok(upgraded.activity.workLogs.length > 0);
  assert.deepEqual((await loadWorkspace()).activity.workLogs, upgraded.activity.workLogs);

  const assigned = await signIn(tech);
  await updateTaskStatus(tech, oldTask.id, { status: '완료', expectedUpdatedAt: findTask(assigned, oldTask.id).updatedAt });
  assert.deepEqual([findTask(await loadWorkspace(), oldTask.id).status, findTask(await loadWorkspace(), oldTask.id).legacyProgress], ['완료', 90]);
  await signIn(sales);
  const created = await createTask(sales, request());
  const journal = await createWorkLog(sales, logInput());
  await assert.rejects(resetDemo(sales));
  assert.equal(findLog(await loadWorkspace(), journal).authorId, sales);
  await signIn(admin);
  assert.equal((await resetDemo(admin)).current, null);
  assert.equal(storage.getItem('outside.work-os'), '보존');
  const reset = await signIn(sales);
  assert.ok(!reset.activity.workLogs.some(row => row.id === journal));
  const persisted = await savedActivity(database);
  assert.ok(!persisted.tasks.some(row => row.id === created || row.id === oldTask.id));
  assert.ok(!persisted.taskNotifications?.some(row => row.taskId === created));
  assert.ok(!persisted.messageNotifications?.some(row => row.id === 'saved-notice'));
  await assert.rejects(readAttachment(sales, 'saved-message', 'saved-file'));
});

test('홈의 내 업무는 미완료만 세고 기한 지남 → 오늘 마감 → 이후 마감 → 완료 순으로 둔다', async () => {
  mockBrowser();
  const view = await signIn(sales);
  const today = seoulDate(new Date());
  const mine = view.activity.tasks.filter(task => task.assigneeId === sales);
  const open = mine.filter(task => task.status !== '완료');
  assert.deepEqual([mine.length, open.length, view.activity.counts.open], [5, 4, 4]);
  const group = (task: typeof mine[number]) => task.status === '완료' ? 3 : task.dueDate < today ? 0 : task.dueDate === today ? 1 : 2;
  const groups = sortTasksByDue(mine, today).map(group);
  assert.deepEqual(groups, [0, 1, 2, 2, 3]);
  const later = sortTasksByDue(mine, today).filter(task => group(task) === 2).map(task => task.dueDate);
  assert.deepEqual(later, [...later].sort());
  // 날짜 기준은 서울이다. UTC로는 아직 전날이어도 서울 자정이 지나면 기한이 지난 업무가 된다.
  const rows = [{ status: '진행 중' as const, dueDate: '2027-03-01', updatedAt: '2027-02-01T00:00:00Z' },
    { status: '진행 중' as const, dueDate: '2027-02-28', updatedAt: '2027-02-01T00:00:00Z' }];
  assert.deepEqual(sortTasksByDue(rows, seoulDate(new Date('2027-02-28T15:00:00Z'))).map(row => row.dueDate), ['2027-02-28', '2027-03-01']);
});
