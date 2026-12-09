export interface PolicyActor {
  id: string;
  active: boolean;
  departmentId: string | null;
}

export type ConversationAccess =
  | { id: string; kind: "dm" | "group"; memberIds: readonly string[] }
  | { id: string; kind: "department"; departmentId: string };

export interface TaskAccess {
  requesterId: string;
  assigneeId: string;
  sourceMessageId?: string | null;
}

export interface MessageAccess {
  id: string;
  conversationId: string;
  deletedAt?: string | null;
}

type Actor = PolicyActor | null;

export function canReadConversation(actor: Actor, conversation: ConversationAccess): boolean {
  if (!actor?.active) return false;
  if (conversation.kind === "department") {
    // 전입일은 조건에 포함하지 않는다. 현재 부서의 전체 기록을 조회한다.
    return actor.departmentId !== null && actor.departmentId === conversation.departmentId;
  }
  return conversation.memberIds.includes(actor.id);
}

export function canReadTask(actor: Actor, task: TaskAccess): boolean {
  return Boolean(actor?.active && (actor.id === task.requesterId || actor.id === task.assigneeId));
}

export function canUpdateTaskProgress(actor: Actor, task: TaskAccess): boolean {
  return Boolean(actor?.active && actor.id === task.assigneeId);
}

export function canReadWorkLog(actor: Actor, authorId: string): boolean {
  return Boolean(actor?.active && actor.id === authorId);
}

export const canEditWorkLog = canReadWorkLog;

export function canPublishNotice(actor: Actor, hasPublishPermission: boolean): boolean {
  return Boolean(actor?.active && hasPublishPermission);
}

export function canEditNotice(actor: Actor, authorId: string, hasPublishPermission: boolean): boolean {
  return canPublishNotice(actor, hasPublishPermission) && actor?.id === authorId;
}

export function canOpenTaskSource(
  actor: Actor,
  task: TaskAccess,
  message: MessageAccess | null,
  conversation: ConversationAccess | null,
): boolean {
  return Boolean(
    message && !message.deletedAt && conversation &&
    task.sourceMessageId === message.id && message.conversationId === conversation.id &&
    canReadTask(actor, task) && canReadConversation(actor, conversation),
  );
}
