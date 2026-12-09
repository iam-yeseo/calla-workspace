import type { ActivityData } from "./activity";
import { isCalendarDate } from "./calendar";
import { TASK_PRIORITIES, TASK_STATUSES, checklistProgress } from "./task-types";

type Row = Record<string, unknown>;

export class StoredActivityError extends Error {
  constructor() {
    super("저장된 활동 데이터의 형식을 확인할 수 없습니다. 기존 데이터는 유지됩니다. 다시 시도하거나 다른 브라우저 프로필에서 데모를 열어 주세요.");
  }
}
const string = (value: unknown): value is string => typeof value === "string";
const id = (value: unknown): value is string => string(value) && value.length > 0;
const ids = (value: unknown): value is string[] => Array.isArray(value) && value.every(id);
const instant = (value: unknown): value is string => string(value) && Number.isFinite(Date.parse(value));
const date = (value: unknown) => string(value) && isCalendarDate(value);
const object = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);
const optional = (value: unknown, valid: (v: unknown) => boolean) => value == null || valid(value);

function records(value: unknown, valid: (row: Row) => boolean): boolean {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  return value.every(row => {
    if (!object(row) || !id(row.id) || seen.has(row.id)) return false;
    seen.add(row.id);
    return valid(row);
  });
}

function conversation(row: Row) {
  if (!string(row.title)) return false;
  if (row.kind === "department") return id(row.departmentId);
  if (row.kind !== "group" && row.kind !== "dm") return false;
  if (!ids(row.memberIds) || new Set(row.memberIds).size !== row.memberIds.length) return false;
  if (row.kind === "dm") return row.memberIds.length === 2 && row.joinedAt == null;
  // 참여자가 나가면 한 명만 남을 수 있다. 마지막 한 명이 나가면 대화방 기록을 지운다.
  const members = row.memberIds;
  return members.length >= 1 && optional(row.joinedAt, value => object(value)
    && Object.entries(value).every(([member, since]) => members.includes(member) && instant(since)));
}

function systemNotice(value: unknown) {
  return object(value) && (value.kind === "invite" || value.kind === "join" || value.kind === "leave")
    && optional(value.targetIds, ids);
}

function message(row: Row) {
  return id(row.conversationId) && id(row.authorId) && string(row.body) && instant(row.createdAt) && ids(row.readBy)
    && optional(row.editedAt, instant) && optional(row.deletedAt, instant) && optional(row.mentionIds, ids)
    && optional(row.threadRootId, id) && optional(row.replyToId, id) && optional(row.system, systemNotice)
    && optional(row.attachments, value => records(value, file => string(file.name) && string(file.type)
      && typeof file.size === "number" && Number.isSafeInteger(file.size) && file.size >= 0))
    && optional(row.reactions, value => Array.isArray(value) && value.every(reaction =>
      object(reaction) && id(reaction.employeeId) && string(reaction.emoji)));
}

function task(row: Row) {
  return string(row.title) && string(row.body) && id(row.requesterId) && id(row.assigneeId)
    && id(row.assignedDepartmentId) && instant(row.createdAt) && instant(row.updatedAt) && date(row.dueDate)
    && TASK_STATUSES.some(status => status === row.status) && TASK_PRIORITIES.some(priority => priority === row.priority)
    && typeof row.progress === "number" && Number.isInteger(row.progress) && row.progress >= 0 && row.progress <= 100
    && optional(row.checklist, items => records(items, item => string(item.text) && typeof item.done === "boolean")
      && row.progress === checklistProgress(items as { done: boolean }[]))
    && optional(row.sourceMessageId, id);
}

function event(row: Row) {
  const visible = row.scope === "company" || (row.scope === "department" && id(row.departmentId))
    || (row.scope === "personal" && id(row.ownerId));
  return visible && string(row.title) && optional(row.location, string) && optional(row.description, string)
    && instant(row.startAt) && instant(row.endAt) && Date.parse(row.startAt) < Date.parse(row.endAt);
}

function notification(row: Row) {
  return id(row.recipientId) && instant(row.createdAt) && (row.checkedAt === null || instant(row.checkedAt));
}

/**
 * 체크리스트를 모르는 이전 버전 탭이 같은 저장소에 수동 진행률을 덮어쓴 기록을 버전 전환 때 한 번 맞춘다.
 * 체크 항목이 있으면 항목이 기준이므로 비율을 다시 계산하고, 항목 없이 수동 값만 남은 업무는
 * 그 값을 지우지 않고 ‘이전 진행률’로 남긴다.
 */
export function reconcileTaskProgress(value: unknown): void {
  if (!object(value) || !Array.isArray(value.tasks)) return;
  for (const row of value.tasks) {
    if (!object(row) || !Array.isArray(row.checklist)) continue;
    if (!row.checklist.every(item => object(item) && typeof item.done === "boolean")) continue;
    const items = row.checklist as { done: boolean }[];
    if (items.length) row.progress = checklistProgress(items);
    else if (typeof row.progress === "number" && row.progress > 0) delete row.checklist;
  }
}

export function storedActivity(value: unknown): ActivityData {
  const valid = object(value)
    && records(value.conversations, conversation) && records(value.messages, message) && records(value.tasks, task)
    && records(value.events, event)
    && records(value.notices, row => string(row.title) && string(row.body) && id(row.authorId)
      && typeof row.pinned === "boolean" && instant(row.createdAt) && optional(row.updatedAt, instant))
    && optional(value.workLogs, items => records(items, row => id(row.authorId) && date(row.workDate)
      && string(row.todayWork) && string(row.issues) && string(row.nextPlan) && instant(row.createdAt) && instant(row.updatedAt)))
    && optional(value.messageNotifications, items => records(items, row => notification(row) && id(row.messageId) && id(row.conversationId)))
    && optional(value.taskNotifications, items => records(items, row => notification(row) && id(row.taskId)));
  if (!valid) throw new StoredActivityError();
  return value as unknown as ActivityData;
}
