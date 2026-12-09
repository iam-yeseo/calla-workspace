import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockBrowser } from './mock-browser';
import type { ActivityData } from '../lib/activity';
import {
  createEmployee, createGroupConversation, inviteGroupMembers, leaveGroupConversation,
  loadWorkspace, markMessagesRead, readAttachment, resolveTaskSource, sendMessage, signIn, toggleMessageReaction,
  updateEmployee, type WorkspaceSnapshot,
} from '../lib/workspace';

const sales = 'emp-sales';
const tech = 'emp-tech';
const salesLead = 'emp-sales-lead';
const rental = 'emp-rental-member';
const admin = 'emp-admin';

function sendText(actor: string, conversationId: string, body: string, threadRootId?: string) {
  return sendMessage(actor, { conversationId, body, threadRootId, requestId: crypto.randomUUID() });
}

function inRoom(snapshot: WorkspaceSnapshot, conversationId: string) {
  return snapshot.activity.messages.filter(item => item.conversationId === conversationId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function notices(snapshot: WorkspaceSnapshot, conversationId: string) {
  return inRoom(snapshot, conversationId).filter(item => item.system)
    .map(item => ({ kind: item.system!.kind, by: item.authorId, targets: item.system!.targetIds }));
}

async function newGroup() {
  await signIn(sales);
  return createGroupConversation(sales, { title: '야외 행사 준비', memberIds: [tech], requestId: crypto.randomUUID() });
}

async function stored<T>(database: IDBFactory, read: (db: IDBDatabase) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = database.open('work-os-demo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = read(db);
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    };
  });
}

async function changeActivity(database: IDBFactory, change: (data: ActivityData) => void) {
  const record = await stored(database, db => db.transaction('activity').objectStore('activity').get('workspace'));
  change(record.value);
  await stored(database, db => db.transaction('activity', 'readwrite').objectStore('activity').put(record));
}

test('그룹을 만들면 초대 안내가 남고, 나중에 초대된 직원은 이전 대화까지 읽고 쓴다', async () => {
  mockBrowser();
  const group = await newGroup();
  const before = await sendText(sales, group, '초대 전 회선 구성');
  const oldThread = await sendText(sales, group, '초대 전에 시작한 스레드');
  await assert.rejects(inviteGroupMembers(sales, group, []), /한 명 이상/);
  await assert.rejects(inviteGroupMembers(sales, group, ['emp-missing']), /활성 직원/);
  await inviteGroupMembers(sales, group, [rental, tech]);
  // 이미 참여 중인 직원만 고르면 안내를 다시 남기지 않는다.
  await inviteGroupMembers(sales, group, [tech, rental]);
  const owner = await loadWorkspace();
  assert.deepEqual(notices(owner, group), [
    { kind: 'invite', by: sales, targets: [tech] },
    { kind: 'invite', by: sales, targets: [rental] },
  ]);
  assert.deepEqual(owner.activity.conversations.find(item => item.id === group)?.memberIds.toSorted(), [rental, sales, tech].toSorted());
  const lateReply = await sendText(sales, group, '초대 뒤에 이어 쓴 답글', oldThread);
  const after = await sendText(sales, group, '초대 뒤 반입 시간');

  // 초대된 직원은 초대 전의 메시지와 스레드까지 시간 순서대로 본다.
  const invited = await signIn(rental);
  const visible = inRoom(invited, group);
  assert.deepEqual(visible.map(item => item.system ? item.system.kind : item.body),
    ['invite', '초대 전 회선 구성', '초대 전에 시작한 스레드', 'invite', '초대 뒤에 이어 쓴 답글', '초대 뒤 반입 시간']);
  assert.equal(visible.find(item => item.id === lateReply)?.threadRootId, oldThread);
  // 안내는 읽지 않은 메시지로 세지 않는다. 이전 메시지는 열어 보기 전까지 읽지 않은 메시지다.
  const guides = visible.filter(item => item.system);
  assert.ok(guides.every(item => !item.unread));
  assert.deepEqual(visible.filter(item => item.unread).map(item => item.id), [before, oldThread, lateReply, after]);
  await toggleMessageReaction(rental, before, '👍', true);
  assert.deepEqual(await resolveTaskSource(rental, before), { messageId: before, conversationId: group });
  await sendMessage(rental, { conversationId: group, body: '초대 전 원문에 답장', replyToId: before, requestId: crypto.randomUUID() });
  await sendText(rental, group, '초대 전 스레드에 답글', oldThread);
  // 안내는 반응·업무 원문·읽음 처리·답장의 대상이 아니다.
  await assert.rejects(toggleMessageReaction(rental, guides[1].id, '👍', true), /현재 계정/);
  await assert.rejects(resolveTaskSource(rental, guides[1].id), /현재 계정/);
  await assert.rejects(markMessagesRead(rental, group, [guides[1].id]));
  await assert.rejects(sendMessage(rental, { conversationId: group, body: '안내에 답장', replyToId: guides[1].id, requestId: crypto.randomUUID() }));
  await markMessagesRead(rental, group, [before, oldThread, lateReply, after]);
  assert.equal((await loadWorkspace()).activity.counts.unread, invited.activity.counts.unread - 4);

  // 참여자가 아닌 직원과 DM·부서 채널에서는 초대하거나 나갈 수 없다.
  await signIn(admin);
  await assert.rejects(inviteGroupMembers(admin, group, [salesLead]), /현재 계정/);
  await assert.rejects(resolveTaskSource(admin, before), /현재 계정/);
  await signIn(sales);
  await assert.rejects(inviteGroupMembers(sales, 'dm-sales-tech', [rental]), /그룹 채팅/);
  await assert.rejects(leaveGroupConversation(sales, 'channel-sales'), /그룹 채팅/);
});

test('나간 직원은 대화방과 첨부를 더 열지 못하고, 다시 초대되면 이전 대화까지 다시 본다', async () => {
  mockBrowser();
  const group = await newGroup();
  const file = new Blob(['가상 반입 목록'], { type: 'text/plain' });
  const withFile = await sendMessage(sales, { conversationId: group, body: '반입 목록', attachments: [{ name: '반입.txt', blob: file }], requestId: crypto.randomUUID() });
  const attachment = (await loadWorkspace()).activity.messages.find(item => item.id === withFile)!.attachments[0];
  await signIn(tech);
  assert.equal(await (await readAttachment(tech, withFile, attachment.id)).text(), '가상 반입 목록');
  await leaveGroupConversation(tech, group);
  const left = await loadWorkspace();
  assert.ok(!left.activity.conversations.some(item => item.id === group));
  assert.ok(!left.activity.messages.some(item => item.conversationId === group));
  await assert.rejects(sendText(tech, group, '나간 뒤 전송'), /현재 계정/);
  await assert.rejects(readAttachment(tech, withFile, attachment.id));
  await assert.rejects(leaveGroupConversation(tech, group), /현재 계정/);

  const remaining = await signIn(sales);
  assert.deepEqual(notices(remaining, group).at(-1), { kind: 'leave', by: tech, targets: [] });
  assert.deepEqual(remaining.activity.conversations.find(item => item.id === group)?.memberIds, [sales]);
  await sendText(sales, group, '혼자 남긴 기록');
  await inviteGroupMembers(sales, group, [tech]);
  const back = await signIn(tech);
  assert.deepEqual(inRoom(back, group).map(item => item.system?.kind ?? item.body), ['invite', '반입 목록', 'leave', '혼자 남긴 기록', 'invite']);
  assert.equal(await (await readAttachment(tech, withFile, attachment.id)).text(), '가상 반입 목록');
});

test('마지막 참여자가 나가면 대화방과 메시지·첨부 파일을 지운다', async () => {
  const { database } = mockBrowser();
  const group = await newGroup();
  const file = new Blob(['가상 장비 표'], { type: 'text/plain' });
  const id = await sendMessage(sales, { conversationId: group, body: '', attachments: [{ name: '장비.txt', blob: file }], requestId: crypto.randomUUID() });
  const attachment = (await loadWorkspace()).activity.messages.find(item => item.id === id)!.attachments[0];
  const keys = () => stored(database, db => db.transaction('attachmentBlobs').objectStore('attachmentBlobs').getAllKeys());
  assert.ok((await keys()).includes(attachment.id));
  await signIn(tech);
  await leaveGroupConversation(tech, group);
  await signIn(sales);
  await leaveGroupConversation(sales, group);
  assert.ok(!(await keys()).includes(attachment.id));
  const record = await stored(database, db => db.transaction('activity').objectStore('activity').get('workspace'));
  const data: ActivityData = record.value;
  assert.ok(!data.conversations.some(item => item.id === group));
  assert.ok(!data.messages.some(item => item.conversationId === group));
  assert.ok(!(await loadWorkspace()).activity.conversations.some(item => item.id === group));
});

test('부서 이동과 신규 직원은 부서 채널에 들어옴·나감 안내로 남는다', async () => {
  mockBrowser();
  const unreadBefore = (await signIn(salesLead)).activity.counts.unread;
  const start = await signIn(admin);
  const person = start.employees.find(item => item.id === sales)!;
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental' });
  // 소속이 그대로인 저장(내선·계정 상태 변경)은 안내를 남기지 않는다.
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental', extension: '777' });
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental', extension: '777', active: false });
  await updateEmployee(admin, sales, { ...person, departmentId: 'rental', extension: '777', active: true });
  const created = await createEmployee(admin, { ...person, name: '신입 직원', departmentId: 'rental', extension: '778' });
  const fresh = created.employees.find(item => item.name === '신입 직원')!;

  const rentalView = await signIn(rental);
  assert.deepEqual(notices(rentalView, 'channel-rental'), [
    { kind: 'join', by: sales, targets: [] },
    { kind: 'join', by: fresh.id, targets: [] },
  ]);
  assert.ok(inRoom(rentalView, 'channel-rental').every(item => !item.system || !item.unread));
  const salesView = await signIn(salesLead);
  assert.deepEqual(notices(salesView, 'channel-sales'), [{ kind: 'leave', by: sales, targets: [] }]);
  // 안내는 읽지 않은 메시지 수를 늘리지 않는다.
  assert.equal(salesView.activity.counts.unread, unreadBefore);
});

test('저장된 안내와 그룹 참여자의 형식이 어긋나면 불러오지 않는다', async () => {
  const { database } = mockBrowser();
  const group = await newGroup();
  const notice = (data: ActivityData) => data.messages.find(item => item.conversationId === group && item.system)!;
  const room = (data: ActivityData) => data.conversations.find(item => item.id === group) as unknown as { memberIds: string[] };
  const invalid: [corrupt: (data: ActivityData) => void, repair: (data: ActivityData) => void][] = [
    // 모르는 안내 종류
    [data => { Object.assign(notice(data).system!, { kind: 'promote' }); }, data => { notice(data).system!.kind = 'invite'; }],
    // 직원 ID 목록이 아닌 초대 대상
    [data => { Object.assign(notice(data).system!, { targetIds: '김도현' }); }, data => { notice(data).system!.targetIds = [tech]; }],
    // 참여자가 없는 그룹
    [data => { room(data).memberIds = []; }, data => { room(data).memberIds = [sales, tech]; }],
  ];
  for (const [corrupt, repair] of invalid) {
    await changeActivity(database, corrupt);
    await assert.rejects(loadWorkspace(), /저장된 활동 데이터의 형식/);
    await changeActivity(database, repair);
    assert.equal((await loadWorkspace()).current?.id, sales);
  }
});
