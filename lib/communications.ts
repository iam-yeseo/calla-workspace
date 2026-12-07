import type { ActivityData, VisibleConversation, VisibleMessage, VisibleTask } from "./activity";
import type { Configuration, StoredEmployee } from "./workspace-data";
import { availableScopes, assertPermission, newRecordId } from "./admin-policy";
import { canEditNotice, canPublishNotice } from "./permissions";
import { validRequestId } from "./messenger-commands";

export type NotificationTarget =
  | { kind: "task"; taskId: string }
  | { kind: "message"; conversationId: string; messageId: string };

export interface VisibleNotification {
  id: string;
  kind: NotificationTarget["kind"];
  title: string;
  body: string;
  actorId: string;
  createdAt: string;
  checkedAt: string | null;
  target: NotificationTarget;
}

export type ShortcutKind = "erp" | "channelTalk";
export interface ShortcutSetting {
  url: string;
  updatedAt: string | null;
}
export type ShortcutSettings = Record<ShortcutKind, ShortcutSetting>;
export interface NoticeFields { title: string; body: string; pinned: boolean }
export interface CreateNoticeInput extends NoticeFields { requestId: string }
export interface UpdateNoticeInput extends NoticeFields { expectedUpdatedAt: string }

export function notificationList(data: ActivityData, actorId: string, tasks: VisibleTask[],
  messages: VisibleMessage[], conversations: VisibleConversation[]): VisibleNotification[] {
  const visible: VisibleNotification[] = [];
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const messageById = new Map(messages.filter(item => !item.deletedAt).map(item => [item.id, item]));
  const channelById = new Map(conversations.map(channel => [channel.id, channel]));
  for (const item of data.taskNotifications ?? []) {
    if (item.recipientId !== actorId) continue;
    const task = taskById.get(item.taskId);
    if (!task) continue;
    visible.push({ id: item.id, kind: "task", title: task.title, body: task.body.slice(0, 160),
      actorId: task.requesterId, createdAt: item.createdAt, checkedAt: item.checkedAt,
      target: { kind: "task", taskId: task.id } });
  }
  for (const item of data.messageNotifications ?? []) {
    if (item.recipientId !== actorId) continue;
    const message = messageById.get(item.messageId), channel = channelById.get(item.conversationId);
    if (!message || !channel || message.conversationId !== channel.id) continue;
    visible.push({ id: item.id, kind: "message", title: channel.title,
      body: message.body.slice(0, 160) || "첨부파일을 보냈습니다.", actorId: message.authorId,
      createdAt: item.createdAt, checkedAt: item.checkedAt,
      target: { kind: "message", conversationId: channel.id, messageId: message.id } });
  }
  return visible.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

function noticeFields(input: NoticeFields): NoticeFields {
  if (typeof input.title !== "string" || !input.title.trim()) throw new Error("공지 제목을 입력해 주세요.");
  if (typeof input.body !== "string" || !input.body.trim()) throw new Error("공지 본문을 입력해 주세요.");
  if (typeof input.pinned !== "boolean") throw new Error("중요 공지 여부를 확인해 주세요.");
  return { title: input.title.trim(), body: input.body.trim(), pinned: input.pinned };
}

export function addNotice(data: ActivityData, actor: StoredEmployee, configuration: Configuration, input: CreateNoticeInput) {
  const publish = availableScopes(actor, configuration.roles)["notice.publish"] !== undefined;
  if (!canPublishNotice(actor, publish)) throw new Error("공지 게시 권한이 필요합니다.");
  validRequestId(input.requestId);
  const previous = data.notices.find(item => item.authorId === actor.id && item.requestId === input.requestId);
  if (previous) return previous.id;
  const fields = noticeFields(input);
  const id = newRecordId("notice"), createdAt = new Date().toISOString();
  data.notices.push({ ...fields, id, authorId: actor.id, createdAt, updatedAt: createdAt, requestId: input.requestId });
  return id;
}

export function changeNotice(data: ActivityData, actor: StoredEmployee, configuration: Configuration,
  id: string, input: UpdateNoticeInput) {
  const item = data.notices.find(notice => notice.id === id);
  const publish = availableScopes(actor, configuration.roles)["notice.publish"] !== undefined;
  if (!item || !canEditNotice(actor, item.authorId, publish)) throw new Error("게시 권한을 가진 작성자만 공지를 수정할 수 있습니다.");
  const current = item.updatedAt ?? item.createdAt;
  if (input.expectedUpdatedAt !== current) throw new Error("다른 창에서 공지가 수정되었습니다. 최신 공지를 확인해 주세요.");
  Object.assign(item, noticeFields(input), { updatedAt: nextTime(current) });
}

function nextTime(previous: string | null) {
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
}

export function emptyShortcuts(): ShortcutSettings {
  return { erp: { url: "", updatedAt: null }, channelTalk: { url: "", updatedAt: null } };
}

function validShortcut(value: string): string {
  const invalid = () => new Error("계정 정보가 없는 전체 HTTPS 주소를 입력해 주세요.");
  if (typeof value !== "string") throw invalid();
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/[\u0000-\u001f\u007f\\]/.test(value) || /\s/.test(trimmed) || !/^https:\/\/[^/]/i.test(trimmed)) throw invalid();
  let parsed: URL;
  try { parsed = new URL(trimmed); } catch { throw invalid(); }
  const authority = trimmed.slice("https://".length).split(/[/?#]/)[0];
  if (!parsed.hostname || !authority || authority.includes("@") || parsed.username || parsed.password) throw invalid();
  return parsed.href;
}

export function publicShortcuts(configuration: Configuration, actor: StoredEmployee | null): ShortcutSettings {
  const result = emptyShortcuts();
  if (!actor?.active) return result;
  for (const key of ["erp", "channelTalk"] as const) {
    const setting = configuration.shortcuts?.[key];
    if (setting) {
      try { result[key] = { url: validShortcut(setting.url), updatedAt: setting.updatedAt }; }
      catch { result[key].updatedAt = setting.updatedAt; }
    }
  }
  return result;
}

export function changedShortcut(configuration: Configuration, actor: StoredEmployee,
  kind: ShortcutKind, url: string, expectedUpdatedAt: string | null): Configuration {
  assertPermission(availableScopes(actor, configuration.roles), "shortcuts.manage", null);
  if (kind !== "erp" && kind !== "channelTalk") throw new Error("바로가기 종류를 확인해 주세요.");
  const settings = configuration.shortcuts ?? emptyShortcuts();
  const previous = settings[kind] ?? { url: "", updatedAt: null };
  if (previous.updatedAt !== expectedUpdatedAt) throw new Error("다른 창에서 설정이 변경되었습니다. 최신 주소를 확인해 주세요.");
  return { ...configuration, shortcuts: { ...settings, [kind]: { url: validShortcut(url), updatedAt: nextTime(previous.updatedAt) } } };
}
