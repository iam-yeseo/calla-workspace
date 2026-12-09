export interface PolicyActor {
  id: string;
  active: boolean;
  departmentId: string | null;
}

export type ConversationAccess =
  | { id: string; kind: "dm" | "group"; memberIds: readonly string[]; joinedAt?: Readonly<Record<string, string>> }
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

/**
 * 그룹에 나중에 초대된 직원은 초대된 시각부터의 메시지만 본다. 처음부터 있던 참여자와 DM·부서 채널은 제한이 없다.
 * 스레드 답글은 원문(root)도 볼 수 있어야 보인다. 초대 전에 시작된 스레드의 답글이 원문 없이 드러나지 않게 한다.
 */
export function canReadMessage(
  actor: Actor, conversation: ConversationAccess, message: { createdAt: string }, root?: { createdAt: string } | null,
): boolean {
  if (!canReadConversation(actor, conversation)) return false;
  const since = conversation.kind === "group" ? conversation.joinedAt?.[actor!.id] : undefined;
  if (since === undefined) return true;
  const from = Date.parse(since);
  return Date.parse(message.createdAt) >= from && (!root || Date.parse(root.createdAt) >= from);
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
