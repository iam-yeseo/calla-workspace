import assert from 'node:assert/strict';
import { test } from 'node:test';
import phase1 from './fixtures/phase1-workspace.json';
import { mockBrowser } from './mock-browser';
import {
  createGroupConversation, deleteMessage, editMessage, ensureDirectConversation, loadWorkspace,
  markMessagesRead, readAttachment, resetDemo, resolveTaskSource, sendMessage, signIn, signOut,
  toggleMessageReaction, updateEmployee, type WorkspaceSnapshot,
} from '../lib/workspace';

const sales = 'emp-sales';
const tech = 'emp-tech';
const salesLead = 'emp-sales-lead';
const rental = 'emp-rental-member';
const admin = 'emp-admin';

function row(snapshot: WorkspaceSnapshot, messageId: string) {
  const message = snapshot.activity.messages.find(item => item.id === messageId);
  assert.ok(message, '현재 계정의 메시지 ' + messageId);
  return message;
}

function sendText(actor: string, conversationId: string, body: string) {
  return sendMessage(actor, { conversationId, body, requestId: crypto.randomUUID() });
}

// v2에 실제로 존재하던 세 저장소와 필드 모양만 사용한다. 새 시드 생성 함수와 독립적인 이관 검증이다.
async function installPhase2Database(database: IDBFactory) {
  const { configuration: old, employees } = structuredClone(phase1);
  employees.find(person => person.id === sales)!.extension = '9876';
  old.departments.find(department => department.id === 'sales')!.name = '기존 영업 부서';
  const v2Admin = ['employees.manage', 'departments.manage', 'titles.manage', 'permissions.manage', 'roles.assign', 'workspace.reset'];
  const configuration = {
    ...old, schemaVersion: 2, seedVersion: 2, generation: 'v2-demo-in-use',
    roles: old.roles.map(({ id, name, permissions }) => ({
      id, name, grants: id === 'lead'
        ? [{ permission: 'employees.manage', departmentId: 'sales' }]
        : (id === 'admin' ? v2Admin : permissions).map(permission => ({ permission, departmentId: null })),
    })),
  };
  const createdAt = '2026-10-04T23:59:00.000Z';
  const activity = {
    conversations: [{ id: 'old-private', kind: 'dm', title: '기존 대화', memberIds: [sales, tech] }],
    messages: [
      { id: 'old-root', conversationId: 'old-private', authorId: tech, body: '이전 저장 자료', createdAt, readBy: [sales] },
      { id: 'old-reply', conversationId: 'old-private', authorId: tech, body: '기존 스레드 답글', createdAt, readBy: [], threadRootId: 'old-root' },
    ],
    tasks: [{ id: 'old-task', title: '기존 업무', body: '직접 작성한 업무 설명', requesterId: sales, assigneeId: tech,
      assignedDepartmentId: 'tech', createdAt, updatedAt: createdAt, dueDate: '2026-12-20', priority: '보통',
      status: '진행 중', progress: 25, sourceMessageId: 'old-root' }],
    events: [], notices: [],
  };
  await new Promise<void>((resolve, reject) => {
    const request = database.open('work-os-demo', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('configuration', { keyPath: 'id' }).add(configuration);
      const people = db.createObjectStore('employees', { keyPath: 'id' });
      for (const person of employees) people.add(person);
      db.createObjectStore('activity', { keyPath: 'id' }).add({ id: 'workspace', value: activity });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  });
  return configuration.generation;
}

async function attachmentKeys(database: IDBFactory): Promise<IDBValidKey[]> {
  return new Promise((resolve, reject) => {
    const open = database.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('attachmentBlobs', 'readonly');
      const keys = tx.objectStore('attachmentBlobs').getAllKeys();
      tx.oncomplete = () => { db.close(); resolve(keys.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

test('v2 세션·수정된 직원·기존 DM·읽음·스레드·업무 원문을 보존하고 같은 대화에서 계속 전송한다', async () => {
  const { database, storage } = mockBrowser();
  const generation = await installPhase2Database(database);
  const previousSession = JSON.stringify({ employeeId: sales, generation });
  storage.setItem('work-os.session', previousSession);
  const migrated = await loadWorkspace();
  assert.equal(migrated.current?.id, sales);
  assert.equal(migrated.current?.extension, '9876');
  assert.equal(migrated.departments.find(department => department.id === 'sales')?.name, '기존 영업 부서');
  assert.equal(storage.getItem('work-os.session'), previousSession);
  assert.equal(row(migrated, 'old-root').body, '이전 저장 자료');
  assert.deepEqual(row(migrated, 'old-root').attachments, []);
  assert.deepEqual(row(migrated, 'old-root').reactions, []);
  assert.equal(row(migrated, 'old-root').unread, false);
  assert.equal(row(migrated, 'old-reply').threadRootId, 'old-root');
  assert.equal(migrated.activity.counts.unread, 1);
  assert.equal(migrated.activity.tasks.find(item => item.id === 'old-task')?.source?.messageId, 'old-root');
  assert.equal(await ensureDirectConversation(sales, tech), 'old-private');
  const freshId = await sendText(sales, 'old-private', '이관 후 전송');
  const restored = await loadWorkspace();
  assert.equal(row(restored, freshId).conversationId, 'old-private');
  assert.equal(row(restored, 'old-root').body, '이전 저장 자료');
  assert.equal(restored.activity.tasks.find(item => item.id === 'old-task')?.progress, 25);
  assert.deepEqual((await signIn(admin)).roleGrants.lead, [{ permission: 'employees.manage', departmentId: 'sales' }]);
});

test('양쪽에서 같은 DM을 재사용하고 그룹 최초 초대 멤버만 읽거나 작성한다', async () => {
  mockBrowser();
  await signIn(sales);
  const [dm, again] = await Promise.all([ensureDirectConversation(sales, rental), ensureDirectConversation(sales, rental)]);
  assert.equal(dm, again);
  await signIn(rental);
  assert.equal(await ensureDirectConversation(rental, sales), dm);
  await assert.rejects(ensureDirectConversation(rental, rental));
  await signIn(sales);
  const input = { title: '이동형 중계 장비', memberIds: [tech, salesLead], requestId: crypto.randomUUID() };
  const group = await createGroupConversation(sales, input);
  assert.equal(await createGroupConversation(sales, input), group);
  const id = await sendText(sales, group, '초대 그룹에만 공개되는 회선 구성');
  const techView = await signIn(tech);
  assert.equal(row(techView, id).body, '초대 그룹에만 공개되는 회선 구성');
  await sendText(tech, group, '구성을 확인했습니다.');
  for (const outsider of [rental, admin]) {
    const denied = await signIn(outsider);
    assert.ok(!denied.activity.conversations.some(item => item.id === group));
    assert.ok(!denied.activity.messages.some(item => item.id === id || item.body.includes('공개되는 회선')));
    await assert.rejects(sendText(outsider, group, '비참여 작성'));
    await assert.rejects(resolveTaskSource(outsider, id));
    await assert.rejects(toggleMessageReaction(outsider, id, '👍', true));
  }
  await assert.rejects(sendText(tech, group, '다른 활성 계정의 이전 입력'));
});

test('표시된 메시지의 읽음과 반응을 계정별로 보존하고 중복 전송·읽음·반응을 방지한다', async () => {
  mockBrowser();
  await signIn(sales);
  const dm = await ensureDirectConversation(sales, tech);
  const input = { conversationId: dm, body: '읽음 및 재시도 확인', requestId: crypto.randomUUID() };
  const [id, retriedId] = await Promise.all([sendMessage(sales, input), sendMessage(sales, input)]);
  assert.equal(retriedId, id);
  await assert.rejects(sendMessage(sales, { ...input, conversationId: 'channel-sales' }));
  const nextId = await sendText(sales, dm, '아직 표시하지 않은 다음 메시지');
  const beforeRead = await signIn(tech);
  assert.equal(beforeRead.activity.messages.filter(item => item.id === id).length, 1);
  assert.equal(row(beforeRead, id).unread, true);
  await assert.rejects(markMessagesRead(tech, dm, [id, 'msg-rental-history']));
  assert.equal(row(await loadWorkspace(), id).unread, true);
  await markMessagesRead(tech, dm, [id]);
  await markMessagesRead(tech, dm, [id]);
  await toggleMessageReaction(tech, id, '👍', true);
  await toggleMessageReaction(tech, id, '👍', true);
  const afterRead = await loadWorkspace();
  assert.equal(afterRead.activity.counts.unread, beforeRead.activity.counts.unread - 1);
  assert.equal(row(afterRead, id).unread, false);
  assert.equal(row(afterRead, nextId).unread, true);
  assert.equal(row(afterRead, id).readBy.filter(reader => reader === tech).length, 1);
  assert.equal(row(afterRead, id).reactions.filter(item => item.employeeId === tech && item.emoji === '👍').length, 1);
  await signIn(sales);
  await toggleMessageReaction(sales, id, '👍', true);
  await signIn(tech);
  await toggleMessageReaction(tech, id, '👍', false);
  const reactions = row(await signIn(sales), id).reactions;
  assert.deepEqual(reactions.map(item => item.employeeId), [sales]);
  assert.ok(row(await loadWorkspace(), id).readBy.includes(tech));
});

test('답장·스레드·멘션은 현재 참여자·같은 대화의 원문으로 제한하고 삭제 뒤 답글을 보존한다', async () => {
  mockBrowser();
  const self = await signIn(sales);
  const dm = await ensureDirectConversation(sales, tech);
  const techName = self.employees.find(person => person.id === tech)!.name;
  const root = await sendMessage(sales, { conversationId: dm, body: '@' + techName + ' 변경 전 원문', mentionIds: [tech], requestId: crypto.randomUUID() });
  assert.deepEqual(row(await loadWorkspace(), root).mentionIds, [tech]);
  await assert.rejects(sendMessage(sales, { conversationId: dm, body: '@이정민 외부', mentionIds: [admin], requestId: crypto.randomUUID() }));
  await assert.rejects(sendMessage(sales, { conversationId: dm, body: '본문에 이름 없음', mentionIds: [tech], requestId: crypto.randomUUID() }));
  await assert.rejects(sendMessage(sales, { conversationId: 'channel-sales', body: '타 대화 답글', replyToId: root, threadRootId: root, requestId: crypto.randomUUID() }));
  const techSession = await signIn(tech);
  const reply = await sendMessage(tech, { conversationId: dm, body: '스레드 답변', replyToId: root, threadRootId: root, requestId: crypto.randomUUID() });
  assert.equal(row(await loadWorkspace(), reply).replyToId, root);
  const followup = await sendMessage(tech, { conversationId: dm, body: '답글에 다시 답장', replyToId: reply, threadRootId: root, requestId: crypto.randomUUID() });
  assert.equal(row(await loadWorkspace(), followup).replyToId, reply);
  assert.equal(row(await loadWorkspace(), followup).threadRootId, root);
  await assert.rejects(sendMessage(tech, { conversationId: dm, body: '다른 루트로 연결', replyToId: reply, threadRootId: reply, requestId: crypto.randomUUID() }));
  await assert.rejects(editMessage(tech, root, { body: '타인 수정' }));
  await assert.rejects(deleteMessage(tech, root));
  await signIn(sales);
  const original = row(techSession, root);
  await editMessage(sales, root, { body: '수정된 공개 범위 내 문구', mentionIds: [], expectedBody: original.body, expectedEditedAt: original.editedAt });
  await assert.rejects(editMessage(sales, root, { body: '오래된 창 저장', expectedBody: original.body, expectedEditedAt: original.editedAt }));
  const edited = row(await loadWorkspace(), root);
  assert.equal(edited.body, '수정된 공개 범위 내 문구');
  assert.deepEqual(edited.mentionIds, []);
  await deleteMessage(sales, root, edited.editedAt);
  const remaining = await signIn(tech);
  const tombstone = row(remaining, root);
  assert.ok(tombstone.deletedAt);
  assert.ok(!tombstone.body.includes('공개 범위'));
  assert.deepEqual(tombstone.attachments, []);
  assert.equal(row(remaining, reply).threadRootId, root);
  await assert.rejects(resolveTaskSource(tech, root));
});

test('첨부만 전송하고 원문 참여자만 파일을 읽는다. 개수·크기와 삭제·초기화 후 접근을 검사한다', async () => {
  const { database } = mockBrowser();
  await signIn(sales);
  const dm = await ensureDirectConversation(sales, tech);
  const file = new Blob(['가상 커넥터 표'], { type: 'text/plain' });
  const id = await sendMessage(sales, { conversationId: dm, body: '', attachments: [{ name: '커넥터.txt', blob: file }], requestId: crypto.randomUUID() });
  const attachment = row(await loadWorkspace(), id).attachments[0];
  assert.equal(attachment.name, '커넥터.txt');
  assert.equal(attachment.size, file.size);
  assert.equal(await (await readAttachment(sales, id, attachment.id)).text(), '가상 커넥터 표');
  await signIn(tech);
  assert.deepEqual(await resolveTaskSource(tech, id), { messageId: id, conversationId: dm });
  assert.equal(await (await readAttachment(tech, id, attachment.id)).text(), '가상 커넥터 표');
  await assert.rejects(readAttachment(tech, 'msg-dm-spec', attachment.id));
  await signIn(admin);
  await assert.rejects(readAttachment(admin, id, attachment.id));
  await assert.rejects(resolveTaskSource(admin, id));
  await signIn(sales);
  const count = (await loadWorkspace()).activity.messages.length;
  await assert.rejects(sendMessage(sales, { conversationId: dm, body: '', requestId: crypto.randomUUID() }));
  await assert.rejects(sendMessage(sales, { conversationId: dm, body: '잘못된 첨부', attachments: Array.from({ length: 4 }, () => ({ name: '표.txt', blob: file })), requestId: crypto.randomUUID() }));
  const tooLarge = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'application/octet-stream' });
  await assert.rejects(sendMessage(sales, { conversationId: dm, body: '', attachments: [{ name: '큰 파일.bin', blob: tooLarge }], requestId: crypto.randomUUID() }));
  assert.equal((await loadWorkspace()).activity.messages.length, count);
  const keysBefore = await attachmentKeys(database);
  await deleteMessage(sales, id);
  const keysAfter = await attachmentKeys(database);
  assert.equal(keysBefore.length, keysAfter.length + 1);
  assert.ok(!keysAfter.includes(attachment.id));

  await assert.rejects(readAttachment(sales, id, attachment.id));
  const techView = await signIn(tech);
  assert.ok(!techView.activity.messages.some(item => item.attachments.some(att => att.id === attachment.id)));
  const beforeReset = await sendMessage(tech, { conversationId: dm, body: '', attachments: [{ name: '복원 전.txt', blob: file }], requestId: crypto.randomUUID() });
  const resetAttachment = row(await loadWorkspace(), beforeReset).attachments[0];
  assert.ok((await attachmentKeys(database)).includes(resetAttachment.id));
  await signIn(admin);
  await resetDemo(admin);
  await signIn(sales);
  assert.ok(!(await attachmentKeys(database)).includes(resetAttachment.id));
  await assert.rejects(readAttachment(sales, beforeReset, resetAttachment.id));
});

test('부서 이동 즉시 예전 채널의 쓰기·원문 인계를 거절하고 새 부서 과거 기록을 열람한다', async () => {
  mockBrowser();
  const previous = await signIn(sales);
  const id = await sendText(sales, 'channel-sales', '이동 전 부서 원문');
  assert.equal((await resolveTaskSource(sales, id)).messageId, id);
  const person = previous.current!;
  await signIn(admin);
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental' });
  const moved = await signIn(sales);
  assert.ok(!moved.activity.messages.some(item => item.id === id));
  assert.equal(row(moved, 'msg-rental-history').conversationId, 'channel-rental');
  assert.ok(!moved.activity.messages.some(item => item.body.includes('이동 전 부서 원문')));
  await assert.rejects(resolveTaskSource(sales, id));
  await assert.rejects(editMessage(sales, id, { body: '과거 부서 수정' }));
  await assert.rejects(sendText(sales, 'channel-sales', '과거 부서 전송'));
  await sendText(sales, 'channel-rental', '전입 후 새 부서 전송');
  await signOut();
  await assert.rejects(sendText(sales, 'channel-rental', '로그아웃 후 전송'));
});

test('파일 저장 실패 시 메시지와 Blob을 모두 되돌리고 같은 요청 ID로 재시도한다', async t => {
  const { database } = mockBrowser();
  await signIn(sales);
  const conversationId = await ensureDirectConversation(sales, tech);
  const blob = new Blob(['첫 번째 파일'], { type: 'text/plain' });
  const input = {
    requestId: crypto.randomUUID(), conversationId, body: '저장 실패 재시도 검사',
    attachments: [{ name: '하나.txt', blob }, { name: '둘.txt', blob }],
  };
  const initial = await loadWorkspace();
  const initialKeys = await attachmentKeys(database);
  let attempts = 0;
  for (const method of ['add', 'put'] as const) {
    const original = IDBObjectStore.prototype[method];
    t.mock.method(IDBObjectStore.prototype, method, function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
      if (this.name === 'attachmentBlobs' && ++attempts === 2) throw new DOMException('가상 용량 제한', 'QuotaExceededError');
      return original.apply(this, args);
    });
  }
  try {
    await assert.rejects(sendMessage(sales, input));
  } finally {
    t.mock.restoreAll();
  }
  assert.equal(attempts, 2);
  assert.deepEqual((await loadWorkspace()).activity.messages, initial.activity.messages);
  assert.deepEqual(await attachmentKeys(database), initialKeys);
  const saved = await sendMessage(sales, input);
  assert.equal(await sendMessage(sales, input), saved);
  const reloaded = await loadWorkspace();
  assert.equal(reloaded.activity.messages.length, initial.activity.messages.length + 1);
  assert.equal(row(reloaded, saved).attachments.length, 2);
});

test('비활성 직원을 새 DM·그룹에 추가할 수 없고 기존 DM은 남은 활성 참여자가 조회한다', async () => {
  mockBrowser();
  const before = await signIn(admin);
  const inactiveId = 'emp-management-member';
  const existing = await ensureDirectConversation(admin, inactiveId);
  const history = await sendText(admin, existing, '비활성화 전 이력');
  const person = before.employees.find(employee => employee.id === inactiveId)!;
  await updateEmployee(admin, inactiveId, { ...person, active: false });
  assert.equal(row(await loadWorkspace(), history).conversationId, existing);
  await assert.rejects(sendText(admin, existing, '비활성 직원에게 전송'));
  await signIn(sales);
  await assert.rejects(ensureDirectConversation(sales, inactiveId));
  await assert.rejects(createGroupConversation(sales, { title: '활성 직원만', memberIds: [tech, inactiveId], requestId: crypto.randomUUID() }));
  await assert.rejects(signIn(inactiveId));
});
