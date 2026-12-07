import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityForAccount, type ActivityData } from '../lib/activity';
import {
  createTask, createWorkLog, deleteMessage, ensureDirectConversation, loadWorkspace, readAttachment,
  resetDemo, resolveTaskSource, sendMessage, signIn, signOut, updateEmployee, updateTaskProgress,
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
  await assert.rejects(updateTaskProgress(colleague, id, { status: '완료', progress: 100, expectedUpdatedAt: requested.updatedAt }));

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

test('업무 상태는 담당자만 변경하며 서울 날짜 경계·정수 진행률·동시 편집을 검증한다', async () => {
  const { database } = mockBrowser();
  const requester = await signIn(sales);
  const id = await createTask(sales, request({ dueDate: '2027-02-28' }));
  const created = findTask(await loadWorkspace(), id);
  assert.equal(created.status, '대기');
  assert.equal(created.progress, 0);
  await assert.rejects(updateTaskProgress(sales, id, { status: '진행 중', progress: 10, expectedUpdatedAt: created.updatedAt }));
  await signIn(tech);
  for (const progress of [-1, 101, 4.2, NaN]) {
    await assert.rejects(updateTaskProgress(tech, id, { status: '검토', progress, expectedUpdatedAt: created.updatedAt }));
  }
  await assert.rejects(updateTaskProgress(tech, id, { status: '지연' as never, progress: 5, expectedUpdatedAt: created.updatedAt }));
  assert.equal(findTask(await loadWorkspace(), id).updatedAt, created.updatedAt);
  const concurrent = await Promise.allSettled([
    updateTaskProgress(tech, id, { status: '진행 중', progress: 38, expectedUpdatedAt: created.updatedAt }),
    updateTaskProgress(tech, id, { status: '검토', progress: 74, expectedUpdatedAt: created.updatedAt }),
  ]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  let row = findTask(await loadWorkspace(), id);
  assert.ok(row.progress === 38 || row.progress === 74);
  const raw = await savedActivity(database);
  function overdue(before: ActivityData, instant: string) {
    const result = activityForAccount(before, requester.current, requester.employees, requester.departments, new Date(instant));
    return result.tasks.find(item => item.id === id)?.overdue;
  }
  assert.equal(overdue(raw, '2027-02-28T14:59:59.999Z'), false);
  assert.equal(overdue(raw, '2027-02-28T15:00:00Z'), true);
  for (const [status, progress] of [['진행 중', 0], ['검토', 100]] as const) {
    await updateTaskProgress(tech, id, { status, progress, expectedUpdatedAt: row.updatedAt });
    row = findTask(await loadWorkspace(), id);
    assert.equal(row.status, status);
    assert.equal(row.progress, progress);
  }
  await updateTaskProgress(tech, id, { status: '대기', progress: 89, expectedUpdatedAt: row.updatedAt });
  row = findTask(await loadWorkspace(), id);
  assert.equal(row.progress, 0);
  await updateTaskProgress(tech, id, { status: '완료', progress: 12, expectedUpdatedAt: row.updatedAt });
  assert.equal(overdue(await savedActivity(database), '2027-03-01T15:00:00Z'), false);
  const result = findTask(await signIn(sales), id);
  assert.equal(result.status, '완료');
  assert.equal(result.progress, 100);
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
  await updateTaskProgress(tech, id, { status: '검토', progress: 60, expectedUpdatedAt: assigned.updatedAt });
  await signIn(admin);
  await updateEmployee(admin, tech, { ...find(tech), departmentId: 'management', active: false });
  await signIn(sales);
  await assert.rejects(createTask(sales, request({ assignedDepartmentId: 'management' })));
  const stillAssigned = findTask(await loadWorkspace(), id);
  assert.equal(stillAssigned.assigneeId, tech);
  assert.equal(stillAssigned.progress, 60);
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
  assert.equal(oldTask.progress, 90);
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
  await updateTaskProgress(tech, oldTask.id, { status: '완료', progress: 100, expectedUpdatedAt: findTask(assigned, oldTask.id).updatedAt });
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
