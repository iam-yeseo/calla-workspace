import type { ActivityData, SystemNotice } from "./activity";
import { newRecordId } from "./admin-policy";
import {
  MAX_MESSAGE_LENGTH, REACTION_EMOJIS, validateAttachments,
  type AttachmentMeta, type CreateGroupInput, type EditMessageInput, type SendMessageInput,
} from "./messenger-types";
import { canReadConversation, canReadMessage } from "./permissions";
import type { CatalogEntry, StoredEmployee } from "./workspace-data";

export interface MessengerContext {
  activity: ActivityData;
  actor: StoredEmployee;
  employees: readonly StoredEmployee[];
  departments: readonly CatalogEntry[];
}

type Conversation = ActivityData["conversations"][number];
type Message = ActivityData["messages"][number];

function activeActor(ctx: MessengerContext): StoredEmployee {
  const actor = ctx.employees.find(person => person.id === ctx.actor.id && person.active);
  if (!ctx.actor.active || !actor) throw new Error("현재 계정으로 대화를 이용할 수 없습니다.");
  return actor;
}

function uniqueIds(value: readonly string[]): string[] {
  if (!Array.isArray(value) || value.some(id => typeof id !== "string" || !id)) {
    throw new Error("선택한 항목을 다시 확인해 주세요.");
  }
  return [...new Set(value)];
}

export function validRequestId(id: string) {
  if (typeof id !== "string" || !id.trim() || id.length > 128) throw new Error("요청 정보를 확인하고 다시 시도해 주세요.");
}

function accessibleConversation(ctx: MessengerContext, id: string): Conversation {
  const actor = activeActor(ctx);
  const existing = ctx.activity.conversations.find(item => item.id === id);
  if (existing && canReadConversation(actor, existing)) return existing;
  // 관리자가 추가한 새 부서의 빈 채널은 최초 메시지와 함께 저장한다.
  const dept = ctx.departments.find(item => item.id === actor.departmentId);
  if (!existing && dept && id === "channel-" + dept.id &&
      !ctx.activity.conversations.some(channel => channel.kind === "department" && channel.departmentId === dept.id)) {
    return { id, kind: "department", departmentId: dept.id, title: dept.name };
  }
  throw new Error("현재 계정으로 열 수 없습니다.");
}

function activeMembers(ctx: MessengerContext, channel: Conversation): StoredEmployee[] {
  return ctx.employees.filter(person => canReadConversation(person, channel));
}

function accessibleMessage(ctx: MessengerContext, id: string): { message: Message; channel: Conversation } {
  const message = ctx.activity.messages.find(item => item.id === id);
  if (!message) throw new Error("현재 계정으로 열 수 없습니다.");
  const channel = accessibleConversation(ctx, message.conversationId);
  // 초대되기 전의 메시지는 주소를 알아도 열 수 없다. 안내 메시지는 수정·삭제·반응·업무 원문의 대상이 아니다.
  if (!readable(ctx, channel, message) || message.system) throw new Error("현재 계정으로 열 수 없습니다.");
  return { message, channel };
}

function readable(ctx: MessengerContext, channel: Conversation, message: Message): boolean {
  const root = message.threadRootId
    ? ctx.activity.messages.find(item => item.id === message.threadRootId && item.conversationId === message.conversationId)
    : null;
  return canReadMessage(ctx.actor, channel, message, root);
}

/** 같은 대화의 마지막 기록보다 늦은 시각. 안내가 직전 메시지와 같은 밀리초에 겹쳐 순서가 바뀌지 않게 한다. */
function nextInstant(ctx: MessengerContext, conversationId: string): string {
  let latest = 0;
  for (const message of ctx.activity.messages) {
    if (message.conversationId === conversationId) latest = Math.max(latest, Date.parse(message.createdAt));
  }
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}

function addSystemNotice(activity: ActivityData, conversationId: string, authorId: string, system: SystemNotice, createdAt: string) {
  activity.messages.push({ id: newRecordId("message"), conversationId, authorId, body: "", createdAt, readBy: [], system });
}

function writableMessage(ctx: MessengerContext, id: string) {
  const result = accessibleMessage(ctx, id);
  if (result.message.deletedAt) throw new Error("삭제된 메시지입니다.");
  return result;
}

function validateBody(body: string, attachmentCount: number) {
  if (typeof body !== "string" || (!body.trim() && !attachmentCount)) {
    throw new Error("메시지를 입력하거나 파일을 첨부해 주세요.");
  }
  if (body.length > MAX_MESSAGE_LENGTH) throw new Error("메시지는 10,000자 이내로 입력해 주세요.");
}

function validateMentions(ctx: MessengerContext, channel: Conversation, body: string, ids: readonly string[]) {
  const members = activeMembers(ctx, channel);
  const unique = uniqueIds(ids);
  for (const id of unique) {
    const person = members.find(member => member.id === id);
    if (!person || !body.includes("@" + person.name)) throw new Error("대화에 참여 중인 직원의 멘션을 다시 확인해 주세요.");
  }
  return unique;
}

export function directConversation(ctx: MessengerContext, peerId: string): string {
  const actor = activeActor(ctx);
  const peer = ctx.employees.find(person => person.id === peerId && person.active);
  if (!peer || peer.id === actor.id) throw new Error("대화할 다른 활성 직원을 선택해 주세요.");
  const existing = ctx.activity.conversations.find(channel => channel.kind === "dm" &&
    channel.memberIds.length === 2 && channel.memberIds.includes(actor.id) && channel.memberIds.includes(peerId));
  if (existing) return existing.id;
  const id = newRecordId("dm");
  ctx.activity.conversations.push({ id, kind: "dm", title: "", memberIds: [actor.id, peerId] });
  return id;
}

export function groupConversation(ctx: MessengerContext, input: CreateGroupInput): string {
  const actor = activeActor(ctx);
  validRequestId(input.requestId);
  const id = "group:" + encodeURIComponent(actor.id) + ":" + encodeURIComponent(input.requestId);
  const previous = ctx.activity.conversations.find(channel => channel.id === id);
  if (previous) {
    if (canReadConversation(actor, previous)) return id;
    throw new Error("현재 계정으로 열 수 없습니다.");
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 60) throw new Error("그룹 이름은 1~60자로 입력해 주세요.");
  const members = uniqueIds([actor.id, ...uniqueIds(input.memberIds)]);
  if (members.length < 2 || members.some(member => !ctx.employees.some(person => person.id === member && person.active))) {
    throw new Error("초대할 활성 직원을 한 명 이상 선택해 주세요.");
  }
  ctx.activity.conversations.push({ id, kind: "group", title, memberIds: members, requestId: input.requestId });
  addSystemNotice(ctx.activity, id, actor.id, { kind: "invite", targetIds: members.filter(member => member !== actor.id) },
    new Date().toISOString());
  return id;
}

function groupOf(ctx: MessengerContext, conversationId: string) {
  const channel = accessibleConversation(ctx, conversationId);
  if (channel.kind !== "group") throw new Error("그룹 채팅에서만 직원을 초대하거나 나갈 수 있습니다.");
  return channel;
}

/** 그룹 참여자가 활성 직원을 더 초대한다. 이미 참여 중인 직원만 고른 요청은 바꾸지 않고 false를 돌려준다. */
export function inviteMembers(ctx: MessengerContext, conversationId: string, memberIds: readonly string[]): void | false {
  const actor = activeActor(ctx);
  const channel = groupOf(ctx, conversationId);
  const requested = uniqueIds(memberIds);
  if (!requested.length) throw new Error("초대할 직원을 한 명 이상 선택해 주세요.");
  if (requested.some(id => !ctx.employees.some(person => person.id === id && person.active))) {
    throw new Error("초대할 활성 직원을 다시 선택해 주세요.");
  }
  const invited = requested.filter(id => !channel.memberIds.includes(id));
  if (!invited.length) return false;
  const since = nextInstant(ctx, channel.id);
  channel.memberIds = [...channel.memberIds, ...invited];
  channel.joinedAt = { ...channel.joinedAt, ...Object.fromEntries(invited.map(id => [id, since])) };
  addSystemNotice(ctx.activity, channel.id, actor.id, { kind: "invite", targetIds: invited }, since);
}

/** 그룹에서 나간다. 나간 직원은 대화방을 더 볼 수 없고, 마지막 참여자가 나가면 대화방과 메시지·첨부를 지운다. */
export function leaveGroup(ctx: MessengerContext, conversationId: string, blobStore: IDBObjectStore): void {
  const actor = activeActor(ctx);
  const channel = groupOf(ctx, conversationId);
  const remaining = channel.memberIds.filter(id => id !== actor.id);
  if (!remaining.length) {
    for (const message of ctx.activity.messages) {
      if (message.conversationId === channel.id) for (const file of message.attachments ?? []) blobStore.delete(file.id);
    }
    ctx.activity.messages = ctx.activity.messages.filter(message => message.conversationId !== channel.id);
    ctx.activity.conversations = ctx.activity.conversations.filter(item => item.id !== channel.id);
    ctx.activity.messageNotifications = ctx.activity.messageNotifications?.filter(item => item.conversationId !== channel.id);
    return;
  }
  const at = nextInstant(ctx, channel.id);
  channel.memberIds = remaining;
  if (channel.joinedAt) {
    const { [actor.id]: _left, ...rest } = channel.joinedAt;
    channel.joinedAt = rest;
  }
  addSystemNotice(ctx.activity, channel.id, actor.id, { kind: "leave" }, at);
}

/** 인사이동으로 부서 채널의 구성원이 바뀌면 이전 채널에는 나감, 새 채널에는 들어옴 안내를 남긴다. */
export function recordDepartmentMove(activity: ActivityData, employeeId: string, from: string | null, to: string | null): boolean {
  if (from === to) return false;
  let changed = false;
  const now = Date.now();
  for (const [departmentId, kind] of [[from, "leave"], [to, "join"]] as const) {
    const channel = departmentId && activity.conversations.find(item => item.kind === "department" && item.departmentId === departmentId);
    // 아직 메시지가 없는 새 부서 채널은 첫 메시지를 보낼 때 만들어지므로 안내를 남기지 않는다.
    if (!channel) continue;
    let latest = 0;
    for (const message of activity.messages) {
      if (message.conversationId === channel.id) latest = Math.max(latest, Date.parse(message.createdAt));
    }
    addSystemNotice(activity, channel.id, employeeId, { kind }, new Date(Math.max(now, latest + 1)).toISOString());
    changed = true;
  }
  return changed;
}

function replyReferences(ctx: MessengerContext, input: SendMessageInput): Pick<Message, "replyToId" | "threadRootId"> {
  if (!input.replyToId && !input.threadRootId) return {};
  const parentId = input.replyToId || input.threadRootId;
  const parent = ctx.activity.messages.find(item => item.id === parentId && item.conversationId === input.conversationId);
  const channel = ctx.activity.conversations.find(item => item.id === input.conversationId);
  if (!parent || parent.deletedAt || parent.system || !channel || !readable(ctx, channel, parent)) {
    throw new Error("답장할 메시지를 이 대화에서 다시 선택해 주세요.");
  }
  const rootId = parent.threadRootId || parent.id;
  const root = ctx.activity.messages.find(item => item.id === rootId && item.conversationId === input.conversationId);
  if (!root || root.threadRootId || !canReadMessage(ctx.actor, channel, root) || input.threadRootId && input.threadRootId !== rootId) {
    throw new Error("현재 대화의 스레드를 다시 선택해 주세요.");
  }
  return { replyToId: parent.id, threadRootId: root.id };
}

export function appendMessage(ctx: MessengerContext, input: SendMessageInput, blobStore: IDBObjectStore): string {
  const channel = accessibleConversation(ctx, input.conversationId);
  validRequestId(input.requestId);
  const duplicate = ctx.activity.messages.find(message => message.authorId === ctx.actor.id && message.requestId === input.requestId);
  if (duplicate) {
    if (duplicate.conversationId !== channel.id) throw new Error("새 메시지로 다시 작성해 주세요.");
    return duplicate.id;
  }
  const files = input.attachments ?? [];
  validateAttachments(files);
  validateBody(input.body, files.length);
  const mentionIds = validateMentions(ctx, channel, input.body, input.mentionIds ?? []);
  const refs = replyReferences(ctx, input);
  const recipients = activeMembers(ctx, channel).filter(person => person.id !== ctx.actor.id);
  if (channel.kind === "dm" && !recipients.length) throw new Error("비활성 직원에게 새 메시지를 보낼 수 없습니다.");
  const attachments = files.map(({ name, blob }): AttachmentMeta => {
    const id = newRecordId("attachment");
    blobStore.add({ id, blob });
    return { id, name: name.trim(), type: blob.type || "application/octet-stream", size: blob.size };
  });
  const id = newRecordId("message");
  const createdAt = new Date().toISOString();
  if (!ctx.activity.conversations.some(existing => existing.id === channel.id)) ctx.activity.conversations.push(channel);
  ctx.activity.messages.push({
    id, conversationId: channel.id, authorId: ctx.actor.id, body: input.body,
    createdAt, readBy: [ctx.actor.id], ...refs, mentionIds, attachments, reactions: [], requestId: input.requestId,
  });
  ctx.activity.messageNotifications ??= [];
  for (const recipient of recipients) {
    ctx.activity.messageNotifications.push({
      id: newRecordId("notification"), messageId: id, conversationId: channel.id,
      recipientId: recipient.id, createdAt, checkedAt: null,
    });
  }
  return id;
}

export function readMessages(ctx: MessengerContext, conversationId: string, messageIds: readonly string[]): boolean {
  const channel = accessibleConversation(ctx, conversationId);
  const ids = uniqueIds(messageIds);
  const rows = new Map(ctx.activity.messages.filter(item => item.conversationId === channel.id && !item.system
    && readable(ctx, channel, item)).map(item => [item.id, item]));
  const displayed = ids.map(id => {
    const message = rows.get(id);
    if (!message) throw new Error("현재 대화에서 표시된 메시지만 확인할 수 있습니다.");
    return message;
  });
  let changed = false;
  for (const message of displayed) {
    if (!message.deletedAt && !message.readBy.includes(ctx.actor.id)) {
      message.readBy.push(ctx.actor.id);
      changed = true;
    }
  }
  return changed;
}

function checkRevision(message: Message, expected?: string | null) {
  if (expected !== undefined && (message.editedAt ?? null) !== expected) {
    throw new Error("다른 창에서 메시지가 수정되었습니다. 최신 내용을 확인해 주세요.");
  }
}

export function reviseMessage(ctx: MessengerContext, messageId: string, input: EditMessageInput): void {
  const { message, channel } = writableMessage(ctx, messageId);
  if (message.authorId !== ctx.actor.id) throw new Error("자신이 작성한 메시지만 수정할 수 있습니다.");
  checkRevision(message, input.expectedEditedAt);
  if (input.expectedBody !== undefined && input.expectedBody !== message.body) {
    throw new Error("다른 창에서 메시지가 수정되었습니다. 최신 내용을 확인해 주세요.");
  }
  validateBody(input.body, message.attachments?.length ?? 0);
  const ids = validateMentions(ctx, channel, input.body, input.mentionIds ?? []);
  const lastRevision = Date.parse(message.editedAt ?? message.createdAt);
  message.editedAt = new Date(Math.max(Date.now(), lastRevision + 1)).toISOString();
  message.body = input.body;
  message.mentionIds = ids;
}

export function removeMessage(ctx: MessengerContext, messageId: string, blobStore: IDBObjectStore, expectedEditedAt?: string | null): void {
  const { message } = accessibleMessage(ctx, messageId);
  if (message.authorId !== ctx.actor.id) throw new Error("자신이 작성한 메시지만 삭제할 수 있습니다.");
  if (message.deletedAt) return;
  checkRevision(message, expectedEditedAt);
  for (const attachment of message.attachments ?? []) blobStore.delete(attachment.id);
  message.deletedAt = new Date().toISOString();
  message.body = "";
  message.mentionIds = [];
  message.attachments = [];
  message.reactions = [];
}

export function reactToMessage(ctx: MessengerContext, messageId: string, emoji: string, selected?: boolean): void {
  const { message } = writableMessage(ctx, messageId);
  if (!REACTION_EMOJIS.some(value => value === emoji)) throw new Error("목록에서 이모지를 선택해 주세요.");
  const reactions = message.reactions ?? [];
  const already = reactions.some(item => item.emoji === emoji && item.employeeId === ctx.actor.id);
  if ((selected ?? !already) === already) return;
  message.reactions = already ? reactions.filter(item => item.emoji !== emoji || item.employeeId !== ctx.actor.id) :
    [...reactions, { emoji, employeeId: ctx.actor.id }];
}

export function attachmentMetadata(ctx: MessengerContext, messageId: string, attachmentId: string): AttachmentMeta {
  const { message } = writableMessage(ctx, messageId);
  const attachment = message.attachments?.find(item => item.id === attachmentId);
  if (!attachment) throw new Error("이 대화의 첨부파일을 열 수 없습니다.");
  return attachment;
}

export function taskSource(ctx: MessengerContext, messageId: string) {
  const { message } = writableMessage(ctx, messageId);
  return { messageId: message.id, conversationId: message.conversationId };
}
