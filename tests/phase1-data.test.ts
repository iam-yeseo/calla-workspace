import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockBrowser } from './mock-browser';
import {
  canEditNotice,
  canEditWorkLog,
  canOpenTaskSource,
  canReadConversation,
  canReadWorkLog,
  canPublishNotice,
  canReadTask,
  canUpdateTaskProgress,
} from '../lib/permissions';
import {
  isAccountMismatch, isStorageFailure, loadWorkspace, resetDemo, signIn, signOut, subscribeWorkspace,
  updateProfile, updateTaskChecklist,
} from '../lib/workspace';

const requester = { id: 'requester', active: true, departmentId: 'sales' };
const assignee = { id: 'assignee', active: true, departmentId: 'tech' };
const peer = { id: 'peer', active: true, departmentId: 'sales' };
const task = { requesterId: requester.id, assigneeId: assignee.id, sourceMessageId: 'message' };
const dm = { id: 'dm', kind: 'dm' as const, memberIds: [requester.id, peer.id] };
const message = { id: 'message', conversationId: dm.id, deletedAt: null };

test('Q01 · 업무 열람은 요청자·담당자, 진행률 변경은 활성 담당자에 한정된다', () => {
  for (const [actor, read, write] of [
    [requester, true, false], [assignee, true, true], [peer, false, false],
    [{ ...assignee, active: false }, false, false], [null, false, false],
  ] as const) {
    assert.equal(canReadTask(actor, task), read);
    assert.equal(canUpdateTaskProgress(actor, task), write);
  }
});

test('Q02 · 업무와 의도한 원문 양쪽에 접근할 수 있을 때만 원문을 연다', () => {
  assert.equal(canOpenTaskSource(requester, task, message, dm), true);
  assert.equal(canOpenTaskSource(assignee, task, message, dm), false);
  assert.equal(canOpenTaskSource(peer, task, message, dm), false);
  assert.equal(canOpenTaskSource(requester, task, { ...message, id: 'other' }, dm), false);
  assert.equal(canOpenTaskSource(requester, task, { ...message, conversationId: 'other' }, dm), false);
  assert.equal(canOpenTaskSource(requester, task, { ...message, deletedAt: '2026-12-07T00:00:00Z' }, dm), false);
});

test('Q03–Q04 · 일지 작성자, 공지 작성자와 게시 권한을 각각 검사한다', () => {
  assert.equal(canReadWorkLog(requester, requester.id), true);
  assert.equal(canReadWorkLog(peer, requester.id), false);
  assert.equal(canPublishNotice(requester, true), true);
  assert.equal(canPublishNotice(requester, false), false);
  assert.equal(canPublishNotice({ ...requester, active: false }, true), false);
  assert.equal(canEditWorkLog(requester, requester.id), true);
  assert.equal(canEditWorkLog(peer, requester.id), false);
  assert.equal(canEditWorkLog({ ...requester, active: false }, requester.id), false);
  assert.equal(canEditNotice(requester, requester.id, true), true);
  assert.equal(canEditNotice(requester, requester.id, false), false);
  assert.equal(canEditNotice(peer, requester.id, true), false);
  assert.equal(canEditNotice({ ...requester, active: false }, requester.id, true), false);
});

test('Q05 · 부서 이동 직후 채널 이력은 현 소속, 기존 업무와 사적 대화는 직원 ID로 판정한다', () => {
  const oldChannel = { id: 'sales-history', kind: 'department' as const, departmentId: 'sales' };
  const newChannel = { id: 'tech-history', kind: 'department' as const, departmentId: 'tech' };
  const moved = { ...requester, departmentId: 'tech' };
  assert.equal(canReadConversation(requester, oldChannel), true);
  assert.equal(canReadConversation(requester, newChannel), false);
  assert.equal(canReadConversation(moved, oldChannel), false);
  assert.equal(canReadConversation(moved, newChannel), true);
  const existingAssignment = { ...task, assigneeId: moved.id, requesterId: peer.id, departmentId: 'sales' };
  const archivedMessage = { ...message, conversationId: newChannel.id, createdAt: '2020-01-01T00:00:00Z' };
  assert.equal(canReadTask(moved, existingAssignment), true);
  assert.equal(canUpdateTaskProgress(moved, existingAssignment), true);
  assert.equal(canOpenTaskSource(moved, existingAssignment, archivedMessage, newChannel), true);
  assert.equal(canOpenTaskSource(requester, existingAssignment, archivedMessage, newChannel), false);
  assert.equal(canReadConversation(moved, dm), true);
  assert.equal(canReadConversation(assignee, { ...dm, kind: 'group' }), false);
  assert.equal(canReadConversation(null, newChannel), false);
});

test('로컬 데모의 계정별 저장·권한 재검사·재접속·초기화', async () => {
  const { storage } = mockBrowser();
  const fresh = await loadWorkspace();
  assert.equal(fresh.current, null);
  assert.equal(fresh.employees.filter(employee => employee.active).length, 15);
  assert.equal(fresh.departments.length, 5);
  const original = fresh.employees.find(employee => employee.id === 'emp-sales');
  assert.ok(original);
  await assert.rejects(signIn('missing-employee'));
  const signedIn = await signIn(original.id);
  assert.equal(signedIn.current?.id, original.id);
  const newExtension = original.extension === '9471' ? '9472' : '9471';
  await assert.rejects(updateProfile(original.id, { extension: 'invalid', avatar: 'teal' }));
  await updateProfile(original.id, { extension: newExtension, avatar: 'teal' });
  assert.equal((await loadWorkspace()).current?.extension, newExtension);
  // 시각 표시는 기본이 오전/오후이고, 고른 방식은 그 직원에게만 적용된다.
  assert.equal((await loadWorkspace()).preferences.timeFormat, '12h');
  await assert.rejects(updateProfile(original.id, { extension: newExtension, avatar: 'teal', timeFormat: 'sundial' as never }));
  await updateProfile(original.id, { extension: newExtension, avatar: 'teal', timeFormat: '24h' });
  const twentyFour = await loadWorkspace();
  assert.equal(twentyFour.preferences.timeFormat, '24h');
  assert.equal('timeFormat' in twentyFour.employees.find(employee => employee.id === original.id)!, false, '다른 직원 목록에 개인 설정이 실리지 않음');
  await updateProfile(original.id, { extension: newExtension, avatar: 'teal' });
  assert.equal((await loadWorkspace()).preferences.timeFormat, '24h', '시각을 고르지 않은 저장은 기존 선택을 유지');

  const tech = await signIn('emp-tech');
  assert.equal(tech.current?.id, 'emp-tech');
  assert.notEqual(tech.current?.extension, newExtension);
  assert.equal(tech.preferences.timeFormat, '12h', '다른 직원의 시각 표시 선택이 넘어가지 않음');
  await assert.rejects(updateProfile(original.id, { extension: '111', avatar: 'blue' }));
  await assert.rejects(resetDemo('emp-tech'));
  await signOut();
  assert.equal((await loadWorkspace()).current, null);

  storage.failWrites = true;
  try {
    await assert.rejects(signIn(original.id));
  } finally {
    storage.failWrites = false;
  }
  assert.equal((await loadWorkspace()).current, null);
  const resumed = await signIn(original.id);
  assert.equal(resumed.current?.extension, newExtension);
  const oldSession = storage.getItem('work-os.session');
  assert.ok(oldSession);
  const admin = await signIn('emp-admin');
  assert.ok(admin.current);
  assert.equal(canReadConversation(admin.current, dm), false);
  storage.setItem('unrelated.demo', 'preserve');
  const reset = await resetDemo(admin.current.id);
  assert.equal(reset.current, null);
  assert.equal(storage.getItem('unrelated.demo'), 'preserve');
  assert.equal(reset.employees.find(employee => employee.id === original.id)?.extension, original.extension);
  storage.setItem('work-os.session', 'invalid json');
  assert.equal((await loadWorkspace()).current, null);
  storage.setItem('work-os.session', oldSession);
  assert.equal((await loadWorkspace()).current, null);
});


test('활성 계정이 비활성화되면 기존 세션의 재접속·수정과 새 로그인이 거부된다', async () => {
  const { database } = mockBrowser();
  const active = await signIn('emp-tech');
  assert.ok(active.current);
  const employeeId = active.current.id;
  // Phase 2 관리 화면이 저장할 비활성 직원 레코드를 준비한다.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = database.open('work-os-demo');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('employees', 'readwrite');
      const employees = transaction.objectStore('employees');
      const get = employees.get(employeeId);
      get.onsuccess = () => employees.put({ ...get.result, active: false });
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
  assert.equal((await loadWorkspace()).current, null);
  await assert.rejects(updateProfile(employeeId, { extension: '707', avatar: 'blue' }));
  await assert.rejects(signIn(employeeId));
  assert.equal((await signIn('emp-sales')).current?.id, 'emp-sales');
});

test('다른 계정으로 바뀐 뒤의 명령은 계정 불일치로 구분되어 거절되고 구독자에게 알린다', async () => {
  mockBrowser();
  const seen = { changed: 0, refresh: 0, account: 0 };
  const unsubscribe = subscribeWorkspace(() => { seen.changed += 1; }, () => { seen.refresh += 1; }, () => { seen.account += 1; });
  const rejection = async (pending: Promise<unknown>) => {
    try { await pending; } catch (error) { return error; }
    assert.fail('명령이 거절되어야 한다');
  };
  try {
    await signIn('emp-tech');
    const task = 'task-tech-check';
    const before = JSON.stringify((await loadWorkspace()).activity.tasks.find(row => row.id === task)?.checklist);
    assert.ok(before);
    const add = (actorId: string) => updateTaskChecklist(actorId, task, { type: 'add', itemId: 'item-after-switch', text: '분배기 출력 재확인' });

    // 같은 담당자의 내용 거절(없는 항목 수정)은 계정 불일치가 아니다. 화면을 닫으라고 알리지 않는다.
    const conflict = await rejection(updateTaskChecklist('emp-tech', task, { type: 'edit', itemId: 'missing-item', text: '수정', expectedText: '이전' }));
    assert.equal(isAccountMismatch(conflict), false);
    assert.equal(isStorageFailure(conflict), false);
    assert.equal(seen.account, 0);

    // 이 업무를 볼 수 없는 직원으로 계정이 바뀐 뒤 이전 직원의 이름으로 보낸 저장은 계정 불일치로 거절된다.
    await signIn('emp-rental-member');
    seen.changed = 0;
    const stale = await rejection(add('emp-tech'));
    assert.equal(isAccountMismatch(stale), true);
    assert.equal(isStorageFailure(stale), false);
    assert.deepEqual(seen, { changed: 0, refresh: 0, account: 1 });
    // 현재 계정이 권한 없이 보낸 명령은 권한 거절이지 계정 불일치가 아니다.
    const denied = await rejection(add('emp-rental-member'));
    assert.equal(isAccountMismatch(denied), false);
    assert.equal(seen.account, 1);
    // 로그아웃한 뒤의 명령도 계정 불일치다.
    await signOut();
    assert.equal(isAccountMismatch(await rejection(add('emp-tech'))), true);
    assert.equal(seen.account, 2);

    // 어느 경우에도 저장된 것은 없다.
    await signIn('emp-tech');
    assert.equal(JSON.stringify((await loadWorkspace()).activity.tasks.find(row => row.id === task)?.checklist), before);
  } finally {
    unsubscribe();
  }
});
