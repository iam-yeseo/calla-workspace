import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createNotice, createTask, deleteMessage, ensureDirectConversation, loadWorkspace, markMessagesRead,
  openNotification, readAttachment, resetDemo, saveRoleGrants, saveShortcut, sendMessage, signIn,
  signOut, updateEmployee, updateNotice, type WorkspaceSnapshot,
} from '../lib/workspace';
import type { ActivityData, VisibleEvent } from '../lib/activity';
import { calendarDayEvents, calendarMonthDays, shiftCalendarMonth } from '../lib/calendar';
import { mockBrowser } from './mock-browser';
import phase1 from './fixtures/phase1-workspace.json';

const sales = 'emp-sales';
const salesLead = 'emp-sales-lead';
const tech = 'emp-tech';
const techLead = 'emp-tech-lead';
const admin = 'emp-admin';

function notification(view: WorkspaceSnapshot, kind: 'task' | 'message', id: string) {
  const row = view.activity.notifications.find(item => {
    const target = item.target;
    if (kind === 'task') return target.kind === 'task' && target.taskId === id;
    return target.kind === 'message' && target.messageId === id;
  });
  assert.ok(row, '현재 수신 계정의 알림');
  return row;
}

function notice(view: WorkspaceSnapshot, id: string) {
  const row = view.activity.notices.find(item => item.id === id);
  assert.ok(row, '저장된 전사 공지');
  return row;
}

function assertProjection(view: WorkspaceSnapshot) {
  const { notifications, uncheckedNotificationCount } = view.activity;
  assert.equal(uncheckedNotificationCount, notifications.filter(row => row.checkedAt === null).length);
  assert.deepEqual(notifications.map(row => row.createdAt), notifications.map(row => row.createdAt).sort().reverse());
}

async function readRecord<T>(database: IDBFactory, store: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = database.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(store, 'readonly');
      const get = tx.objectStore(store).get(key);
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function rejectionMessage(action: Promise<unknown>): Promise<string> {
  let reason = '';
  await assert.rejects(action, (error: Error) => { reason = error.message; return true; });
  assert.ok(reason);
  return reason;
}

test('알림 확인과 메시지 읽음은 독립적이며 수신자만 스레드와 업무로 이동할 수 있다', async () => {
  mockBrowser();
  const starting = await signIn(tech);
  assertProjection(starting);
  await signIn(sales);
  const dm = await ensureDirectConversation(sales, tech);
  const root = await sendMessage(sales, { conversationId: dm, requestId: crypto.randomUUID(), body: '스레드 점검' });
  const send = { conversationId: dm, requestId: crypto.randomUUID(), body: '스레드 안의 회신', replyToId: root, threadRootId: root };
  const reply = await sendMessage(sales, send);
  assert.equal(await sendMessage(sales, send), reply);
  const taskInput = { requestId: crypto.randomUUID(), title: '재고표 검토', body: '시연 장비 목록을 확인해 주세요.',
    assignedDepartmentId: 'tech', assigneeId: tech, dueDate: '2027-06-10', priority: '보통' as const };
  const task = await createTask(sales, taskInput);
  assert.equal(await createTask(sales, taskInput), task);

  const delivered = await signIn(tech);
  const replyAlert = notification(delivered, 'message', reply);
  const taskAlert = notification(delivered, 'task', task);
  assert.equal(replyAlert.checkedAt, null);
  assert.equal(taskAlert.checkedAt, null);
  assert.equal(delivered.activity.uncheckedNotificationCount, starting.activity.uncheckedNotificationCount + 3);
  assert.equal(delivered.activity.counts.unread, starting.activity.counts.unread + 2);
  const destination = await openNotification(tech, replyAlert.id);
  assert.deepEqual(destination, { kind: 'message', messageId: reply, conversationId: dm });
  const opened = await loadWorkspace();
  assert.equal(opened.activity.counts.unread, delivered.activity.counts.unread);
  assert.ok(opened.activity.messages.find(row => row.id === reply)?.unread);
  assert.equal(opened.activity.uncheckedNotificationCount, delivered.activity.uncheckedNotificationCount - 1);
  const checked = notification(opened, 'message', reply).checkedAt;
  assert.ok(checked);
  await Promise.all([openNotification(tech, replyAlert.id), openNotification(tech, replyAlert.id)]);
  assert.equal(notification(await loadWorkspace(), 'message', reply).checkedAt, checked);
  await markMessagesRead(tech, dm, [root, reply]);
  const read = await loadWorkspace();
  assert.equal(read.activity.counts.unread, starting.activity.counts.unread);
  assert.equal(notification(read, 'message', root).checkedAt, null);
  assert.deepEqual(await openNotification(tech, taskAlert.id), { kind: 'task', taskId: task });
  assertProjection(await loadWorkspace());

  const sent = await signIn(sales);
  assert.ok(!sent.activity.notifications.some(row => row.id === taskAlert.id || row.id === replyAlert.id));
  const missing = await rejectionMessage(openNotification(sales, 'missing-alert'));
  assert.equal(await rejectionMessage(openNotification(sales, replyAlert.id)), missing);
  const afterLogout = await signOut();
  assert.deepEqual(afterLogout.activity.notifications, []);
  assert.equal(afterLogout.activity.uncheckedNotificationCount, 0);
});

test('부서 이동과 원문 삭제 뒤 알림 내용·대상 ID·이동 경로가 사라지며 예전 링크도 거절된다', async () => {
  const { database } = mockBrowser();
  const oldChannel = 'channel-sales';
  const secret = '이전 부서만 읽을 수 있는 고유 문구 깨비934';
  await signIn(salesLead);
  const messageId = await sendMessage(salesLead, { requestId: crypto.randomUUID(), conversationId: oldChannel, body: secret });
  const waiting = await signIn(sales);
  const original = notification(waiting, 'message', messageId);
  const salesEvents = waiting.activity.events.filter(event => event.scope === 'department');
  assert.ok(salesEvents.length);
  const directory = await signIn(admin);
  const person = directory.employees.find(row => row.id === sales)!;
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental' });
  const moved = await signIn(sales);
  assert.ok(!moved.activity.notifications.some(row => row.id === original.id));
  assert.ok(!moved.activity.events.some(event => salesEvents.some(old => old.id === event.id)));
  assert.ok(moved.activity.events.some(event => event.scope === 'department'));
  assert.deepEqual(moved.activity.events.filter(event => event.scope === 'personal'), waiting.activity.events.filter(event => event.scope === 'personal'));
  for (const privateValue of [secret, messageId, oldChannel]) {
    assert.ok(!JSON.stringify(moved.activity.notifications).includes(privateValue));
  }
  assertProjection(moved);
  const missing = await rejectionMessage(openNotification(sales, 'missing-alert'));
  assert.equal(await rejectionMessage(openNotification(sales, original.id)), missing);
  const raw = await readRecord<{ value: ActivityData }>(database, 'activity', 'workspace');
  assert.equal(raw?.value.messageNotifications?.find(row => row.id === original.id)?.checkedAt, null);

  const dm = await ensureDirectConversation(sales, tech);
  const toDelete = await sendMessage(sales, { requestId: crypto.randomUUID(), conversationId: dm, body: '삭제예정 원문 돌815' });
  const messageAlert = notification(await signIn(tech), 'message', toDelete);
  await signIn(sales);
  await deleteMessage(sales, toDelete);
  const afterDelete = await signIn(tech);
  assert.ok(!afterDelete.activity.notifications.some(row => row.id === messageAlert.id));
  assert.ok(!JSON.stringify(afterDelete.activity.notifications).includes(toDelete));
  assert.ok(!JSON.stringify(afterDelete.activity.notifications).includes('삭제예정 원문 돌815'));
  assert.equal(await rejectionMessage(openNotification(tech, messageAlert.id)), missing);
  assertProjection(afterDelete);
});

test('알림 확인 저장에 실패해도 미확인 상태를 보존하고 재시도하면 한 번만 확인한다', async t => {
  mockBrowser();
  await signIn(sales);
  const dm = await ensureDirectConversation(sales, tech);
  const id = await sendMessage(sales, { requestId: crypto.randomUUID(), conversationId: dm, body: '확인 재시도용' });
  const before = await signIn(tech);
  const alert = notification(before, 'message', id);
  const put = IDBObjectStore.prototype.put;
  let injected = false;
  t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
    if (this.name === 'activity') {
      injected = true;
      throw new DOMException('Simulated full storage', 'QuotaExceededError');
    }
    return put.apply(this, args);
  });
  try { await assert.rejects(openNotification(tech, alert.id)); } finally { t.mock.restoreAll(); }
  assert.equal(injected, true);
  const failed = await loadWorkspace();
  assert.equal(notification(failed, 'message', id).checkedAt, null);
  assert.equal(failed.activity.uncheckedNotificationCount, before.activity.uncheckedNotificationCount);
  await openNotification(tech, alert.id);
  assert.equal((await loadWorkspace()).activity.uncheckedNotificationCount, before.activity.uncheckedNotificationCount - 1);
});

test('공지 작성·수정·중요 고정은 게시 권한과 본인 소유를 검사하며 중복·충돌을 처리한다', async () => {
  mockBrowser();
  const input = { requestId: crypto.randomUUID(), title: '장비 반입 시간', body: '내일 오전 반입 시간을 확인해 주세요.', pinned: false };
  await signIn(sales);
  await assert.rejects(createNotice(sales, input));
  await signIn(salesLead);
  await assert.rejects(createNotice(salesLead, { ...input, title: ' ' }));
  await assert.rejects(createNotice(salesLead, { ...input, body: ' ' }));
  const [id, retry] = await Promise.all([createNotice(salesLead, input), createNotice(salesLead, input)]);
  assert.equal(id, retry);
  let view = await loadWorkspace();
  const first = notice(view, id);
  assert.equal(first.authorId, salesLead);
  assert.equal(first.body, input.body);
  assert.ok(!('requestId' in first));
  assert.equal(view.activity.notices.filter(item => item.id === id).length, 1);
  const edit = { title: '중요 반입 공지', body: '일층 출입구를 이용해 주세요.', pinned: true, expectedUpdatedAt: first.updatedAt };
  for (const other of [techLead, admin, sales]) {
    view = await signIn(other);
    assert.equal(notice(view, id).title, input.title);
    await assert.rejects(updateNotice(other, id, edit));
  }
  await signIn(salesLead);
  const outcomes = await Promise.allSettled([updateNotice(salesLead, id, edit), updateNotice(salesLead, id, edit)]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), ['fulfilled', 'rejected']);
  view = await loadWorkspace();
  const revised = notice(view, id);
  assert.equal(revised.body, edit.body);
  assert.equal(revised.pinned, true);
  const firstOrdinary = view.activity.notices.findIndex(item => !item.pinned);
  assert.ok(firstOrdinary === -1 || view.activity.notices.findIndex(item => item.id === id) < firstOrdinary);
  await assert.rejects(updateNotice(salesLead, id, { ...edit, pinned: false }));
  const directory = await signIn(admin);
  await saveRoleGrants(admin, 'lead', [{ permission: 'notice.publish', departmentId: 'sales' }]);
  await updateEmployee(admin, salesLead, { ...directory.employees.find(row => row.id === salesLead)!, departmentId: 'rental' });
  const moved = await signIn(salesLead);
  assert.ok(!moved.capabilities.includes('notice.publish'));
  assert.equal(notice(moved, id).authorId, salesLead);
  await assert.rejects(updateNotice(salesLead, id, { ...edit, expectedUpdatedAt: revised.updatedAt, pinned: false }));
});

test('비공개 원문에서 만든 업무의 수신 알림은 공유된 업무만 가리킨다', async () => {
  mockBrowser();
  await signIn(salesLead);
  const chat = await ensureDirectConversation(salesLead, sales);
  const secret = '견적 내부 의견 노출 금지 구름891';
  const privateMessage = await sendMessage(salesLead, {
    conversationId: chat, requestId: crypto.randomUUID(), body: secret,
    attachments: [{ name: '숨긴-원가표.txt', blob: new Blob([secret]) }],
  });
  await signIn(sales);
  const id = await createTask(sales, {
    title: '장비 구성 확인', body: '담당자와 공유할 요약입니다.', requestId: crypto.randomUUID(),
    assignedDepartmentId: 'tech', assigneeId: tech, priority: '높음', dueDate: '2028-01-31',
    source: { conversationId: chat, messageId: privateMessage },
  });
  const receiver = await signIn(tech);
  const alert = notification(receiver, 'task', id);
  assert.deepEqual(alert.target, { kind: 'task', taskId: id });
  const serialized = JSON.stringify(alert);
  for (const privateValue of [chat, privateMessage, secret, salesLead, '숨긴-원가표.txt']) {
    assert.ok(!serialized.includes(privateValue));
  }
  assert.equal(receiver.activity.tasks.find(task => task.id === id)?.source, null);
  assert.deepEqual(await openNotification(tech, alert.id), { kind: 'task', taskId: id });
});

test('외부 주소는 승인된 HTTPS 값만 저장하며 권한·동시 변경·저장 실패·초기화를 처리한다', async t => {
  mockBrowser();
  const initial = await signIn(admin);
  assert.ok(initial.capabilities.includes('shortcuts.manage'));
  assert.deepEqual(initial.shortcuts.erp, { url: '', updatedAt: null });
  assert.deepEqual(initial.shortcuts.channelTalk, { url: '', updatedAt: null });
  const erp = 'https://erp.example.invalid/demo';
  const chat = 'https://chat.example.invalid/demo';
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () => { throw new Error('외부 연결을 시도했습니다.'); });
  const normal = await signIn(sales);
  assert.ok(!normal.capabilities.includes('shortcuts.manage'));
  await assert.rejects(saveShortcut(sales, 'erp', erp, null));
  await signIn(admin);
  for (const url of [
    'http://erp.example.invalid/', '//erp.example.invalid', '/internal', 'data:,demo',
    'https://demo:demo@erp.example.invalid', 'https://er\np.example.invalid/', 'https:\\erp.example.invalid',
  ]) {
    await assert.rejects(saveShortcut(admin, 'erp', url, null));
  }
  assert.equal((await loadWorkspace()).shortcuts.erp.url, '');
  const first = await saveShortcut(admin, 'erp', erp, null);
  const revision = first.shortcuts.erp.updatedAt;
  assert.ok(revision);
  await assert.rejects(saveShortcut(admin, 'erp', erp + '/outdated', null));
  await saveShortcut(admin, 'channelTalk', chat, null);
  const signedOut = await signOut();
  assert.equal(signedOut.shortcuts.erp.url, '');
  assert.equal(signedOut.shortcuts.channelTalk.url, '');
  const employeeView = await signIn(sales);
  assert.equal(employeeView.shortcuts.erp.url, erp);
  assert.equal(employeeView.shortcuts.channelTalk.url, chat);

  await signIn(admin);
  await saveRoleGrants(admin, 'executive', [{ permission: 'shortcuts.manage', departmentId: null }]);
  const executive = 'emp-director';
  const delegated = await signIn(executive);
  assert.ok(delegated.capabilities.includes('shortcuts.manage'));
  assert.ok(!delegated.capabilities.includes('workspace.reset'));
  const put = IDBObjectStore.prototype.put;
  const failure = t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
    if (this.name === 'configuration') throw new DOMException('Simulated full storage', 'QuotaExceededError');
    return put.apply(this, args);
  });
  try { await assert.rejects(saveShortcut(executive, 'erp', erp + '/replacement', revision)); }
  finally { failure.mock.restore(); }
  assert.deepEqual((await loadWorkspace()).shortcuts.erp, first.shortcuts.erp);
  const cleared = await saveShortcut(executive, 'erp', '', revision);
  assert.equal(cleared.shortcuts.erp.url, '');
  assert.equal(cleared.shortcuts.channelTalk.url, chat);
  await signIn(admin);
  await resetDemo(admin);
  const restored = await signIn(admin);
  assert.deepEqual(restored.shortcuts, initial.shortcuts);
  assert.equal(fetchSpy.mock.callCount(), 0);
});

// v4는 공지 수정 시각과 바로가기 설정을 저장하지 않았다.
// 이관 검증은 v5 시드와 독립적으로 구 버전의 객체 저장소를 구성한다.
async function installV4(database: IDBFactory, fullAdministrator = true) {
  const legacy = structuredClone(phase1);
  const generation = 'custom-v4-generation';
  const createdAt = '2026-10-04T15:00:00.000Z';
  const checkedAt = '2026-10-06T15:00:00.000Z';
  const allManagement = ['employees.manage', 'departments.manage', 'titles.manage', 'roles.assign', 'permissions.manage', 'workspace.reset'];
  const configuration = {
    ...legacy.configuration, schemaVersion: 2, seedVersion: 2, generation,
    roles: legacy.configuration.roles.map(({ id, name, permissions }) => ({
      id, name, grants: (id === 'admin' ? (fullAdministrator ? allManagement : ['workspace.reset']) : permissions)
        .map(permission => ({ permission, departmentId: null })),
    })),
  };
  legacy.employees.find(person => person.id === sales)!.extension = '7971';
  const blob = new Blob(['v4 파일 내용'], { type: 'text/plain' });
  const conversationId = 'v4-dm';
  const messageId = 'msg-dm-spec-reply';
  const existingTask = { id: 'v4-custom-task', title: '이관 전 업무', body: '별도 보관 요약', requesterId: salesLead, assigneeId: sales,
    assignedDepartmentId: 'sales', createdAt, updatedAt: createdAt, dueDate: '2027-04-17', priority: '긴급', status: '검토', progress: 95 };
  const activity = {
    conversations: [{ id: conversationId, kind: 'dm', title: '', memberIds: [tech, sales] }],
    messages: [{ id: messageId, conversationId, authorId: tech, body: 'v4 첨부 원문', createdAt, readBy: [tech], attachments: [
      { id: 'v4-file', name: '테스트.txt', type: blob.type, size: blob.size },
    ] }],
    tasks: [
      existingTask, { ...existingTask, id: 'old-private-task', requesterId: admin, assigneeId: tech, title: '다른 업무 이관 비공개 칠팔구' },
      { ...existingTask, id: 'custom-without-event', title: '생성 기록 없는 기존 업무' },
      { ...existingTask, id: 'task-sales-quote', title: '과거 시드 업무를 보존' },
    ],
    workLogs: [{ id: 'v4-log', workDate: '2026-10-04', authorId: sales, todayWork: '이관 전 일지', issues: '', nextPlan: '', createdAt, updatedAt: createdAt }],
    events: [], notices: [{ id: 'v4-notice', title: '기존 공지', body: '기존 내용', authorId: salesLead, pinned: true, createdAt }],
    messageNotifications: [{ id: 'existing-message-alert', recipientId: sales, messageId, conversationId, createdAt, checkedAt }],
    taskNotifications: [
      { id: 'existing-task-alert', recipientId: sales, taskId: existingTask.id, createdAt, checkedAt: null },
      { id: 'old-inaccessible-alert', recipientId: sales, taskId: 'old-private-task', createdAt, checkedAt: null },
    ],
  };
  await new Promise<void>((resolve, reject) => {
    const open = database.open('work-os-demo', 4);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('configuration', { keyPath: 'id' }).add(configuration);
      const employees = db.createObjectStore('employees', { keyPath: 'id' });
      legacy.employees.forEach(person => employees.add(person));
      db.createObjectStore('activity', { keyPath: 'id' }).add({ id: 'workspace', value: activity });
      db.createObjectStore('attachmentBlobs', { keyPath: 'id' }).add({ id: 'v4-file', blob });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => { open.result.close(); resolve(); };
  });
  return { createdAt, checkedAt, generation, messageId, conversationId, taskId: existingTask.id };
}

test('v4→v5 이관은 기존 알림의 확인 여부·권한·세션·파일·업무일지를 유지하고 임의의 과거 알림을 만들지 않는다', async () => {
  const { database, storage } = mockBrowser();
  const old = await installV4(database);
  const pointer = JSON.stringify({ employeeId: sales, generation: old.generation });
  storage.setItem('work-os.session', pointer);
  const migrated = await loadWorkspace();
  assert.equal(migrated.current?.id, sales);
  assert.equal(migrated.current?.extension, '7971');
  assert.equal(storage.getItem('work-os.session'), pointer);
  const backfilled = notification(migrated, 'task', 'task-sales-quote');
  assert.deepEqual(new Set(migrated.activity.notifications.map(row => row.id)), new Set(['existing-message-alert', 'existing-task-alert', backfilled.id]));
  assert.equal(migrated.activity.notifications.length, 3);
  assert.equal(backfilled.checkedAt, null);
  assert.equal(notification(migrated, 'message', old.messageId).checkedAt, old.checkedAt);
  assert.equal(notification(migrated, 'task', old.taskId).checkedAt, null);
  assert.ok(migrated.activity.messages.find(row => row.id === old.messageId)?.unread);
  assert.equal(migrated.activity.uncheckedNotificationCount, 2);
  assert.equal(await (await readAttachment(sales, old.messageId, 'v4-file')).text(), 'v4 파일 내용');
  assert.ok(migrated.activity.workLogs.some(row => row.id === 'v4-log'));
  assert.equal(migrated.activity.tasks.find(row => row.id === old.taskId)?.progress, 95);
  assert.equal(notice(migrated, 'v4-notice').updatedAt, old.createdAt);
  const message = await rejectionMessage(openNotification(sales, 'nonexistent'));
  assert.equal(await rejectionMessage(openNotification(sales, 'old-inaccessible-alert')), message);
  assert.ok(!JSON.stringify(migrated.activity.notifications).includes('old-private-task'));
  assert.ok(!JSON.stringify(migrated.activity.notifications).includes('다른 업무 이관 비공개 칠팔구'));
  assert.deepEqual((await loadWorkspace()).activity.notifications, migrated.activity.notifications);
  assert.equal(migrated.shortcuts.erp.url, '');
  assert.ok((await signIn(admin)).capabilities.includes('shortcuts.manage'));
  const author = await signIn(salesLead);
  const own = notice(author, 'v4-notice');
  await updateNotice(salesLead, own.id, { title: '이관 후 수정', body: own.body, pinned: false, expectedUpdatedAt: own.updatedAt });

  const restricted = mockBrowser();
  await installV4(restricted.database, false);
  const partial = await signIn(admin);
  assert.ok(!partial.capabilities.includes('shortcuts.manage'));
  await assert.rejects(saveShortcut(admin, 'erp', 'https://erp.example.invalid/demo', null));
});

test('처음 여는 시연 계정에 두 종류의 알림이 있으며 다시 열어도 시드·건수가 중복되지 않는다', async () => {
  mockBrowser();
  const first = await signIn(sales);
  assert.deepEqual(new Set(first.activity.notifications.map(row => row.kind)), new Set(['task', 'message']));
  assert.ok(first.activity.uncheckedNotificationCount > 0);
  assertProjection(first);
  assert.deepEqual((await loadWorkspace()).activity.notifications, first.activity.notifications);
  const unread = first.activity.notifications.find(row => row.checkedAt === null)!;
  await openNotification(sales, unread.id);
  const persisted = await signIn(sales);
  assert.equal(persisted.activity.uncheckedNotificationCount, first.activity.uncheckedNotificationCount - 1);
});


test('월간 캘린더는 서울 자정 종료를 제외하고 월말을 넘는 일정과 윤년 월 이동을 계산한다', () => {
  const event: VisibleEvent = {
    id: 'month-end', title: '월말 점검', scope: 'company', description: '', location: '',
    startAt: '2028-02-29T11:00:00.000Z', endAt: '2028-02-29T17:00:00.000Z',
  };
  const midnight = { ...event, id: 'ends-at-midnight', endAt: '2028-02-29T15:00:00.000Z' };
  const ids = (day: string) => calendarDayEvents([event, midnight], day).map(row => row.id);
  assert.deepEqual(new Set(ids('2028-02-29')), new Set(['month-end', 'ends-at-midnight']));
  assert.deepEqual(ids('2028-03-01'), ['month-end']);
  assert.deepEqual(ids('2028-03-02'), []);
  assert.equal(shiftCalendarMonth('2028-01-31', 1), '2028-02-29');
  assert.equal(shiftCalendarMonth('2027-01-31', 1), '2027-02-28');
  assert.equal(shiftCalendarMonth('2028-01-12', -1), '2027-12-12');
  assert.equal(calendarMonthDays('2028-02-10').filter(day => day.startsWith('2028-02')).length, 29);
});
