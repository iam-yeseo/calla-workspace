import { canOpenTaskSource, canReadConversation, canReadMessage, canReadTask, canReadWorkLog } from "./permissions";
import type { ConversationAccess, MessageAccess, PolicyActor } from "./permissions";
import { buildActivitySeed } from "./activity-seed";
import type { AttachmentMeta } from "./messenger-types";
import { checklistProgress, type ChecklistItem, type TaskPriority, type TaskStatus, type WorkLog } from "./task-types";
import { notificationList, type VisibleNotification } from "./communications";
export type { TaskPriority, TaskStatus } from "./task-types";

interface TaskRecord {
  id: string;
  title: string;
  body: string;
  requesterId: string;
  assigneeId: string;
  assignedDepartmentId: string;
  createdAt: string;
  updatedAt: string;
  dueDate: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** 체크리스트가 있으면 완료 비율, 없으면 체크리스트 도입 전에 직접 입력한 값이다. */
  progress: number;
  /** 없으면 체크리스트 도입 전에 진행률만 저장한 업무다. */
  checklist?: ChecklistItem[];
  sourceMessageId?: string;
  requestId?: string;
}

type ConversationRecord = ConversationAccess & { title: string; requestId?: string };

/** 초대·입장·나가기 안내. 작성자(authorId)가 초대한 사람 또는 들어오거나 나간 사람이다. */
export interface SystemNotice {
  kind: "invite" | "join" | "leave";
  /** 초대받은 직원. invite에만 쓴다. */
  targetIds?: string[];
}

interface MessageRecord extends MessageAccess {
  authorId: string;
  body: string;
  createdAt: string;
  readBy: string[];
  threadRootId?: string;
  replyToId?: string;
  editedAt?: string | null;
  mentionIds?: string[];
  reactions?: { employeeId: string; emoji: string }[];
  attachments?: AttachmentMeta[];
  requestId?: string;
  /** 있으면 사람이 쓴 메시지가 아니라 대화방 안내다. 본문·읽음·반응·답글이 없다. */
  system?: SystemNotice;
}

export interface VisibleEvent {
  id: string;
  title: string;
  description: string;
  location: string;
  startAt: string;
  endAt: string;
  scope: "personal" | "department" | "company";
}

type EventRecord = Omit<VisibleEvent, "scope" | "description" | "location"> & { description?: string; location?: string } & (
  | { scope: "personal"; ownerId: string }
  | { scope: "department"; departmentId: string }
  | { scope: "company" }
);

export interface Notice {
  id: string;
  authorId: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
}

export interface ActivityData {
  tasks: TaskRecord[];
  workLogs?: (WorkLog & { requestId?: string })[];
  taskNotifications?: {
    id: string; recipientId: string; taskId: string; createdAt: string; checkedAt: string | null;
  }[];
  conversations: ConversationRecord[];
  messages: MessageRecord[];
  events: EventRecord[];
  notices: (Omit<Notice, "updatedAt"> & { updatedAt?: string; requestId?: string })[];
  messageNotifications?: {
    id: string; recipientId: string; conversationId: string; messageId: string;
    createdAt: string; checkedAt: string | null;
  }[];
}

export interface VisibleTask extends Omit<TaskRecord, "sourceMessageId" | "requestId" | "checklist"> {
  checklist: ChecklistItem[];
  /** 체크리스트 없이 직접 입력해 둔 예전 진행률. 체크리스트로 계산한 값이면 null이다. */
  legacyProgress: number | null;
  overdue: boolean;
  source: { messageId: string; conversationId: string } | null;
}

export interface VisibleConversation {
  id: string;
  kind: ConversationAccess["kind"];
  title: string;
  peerId?: string;
  memberIds: string[];
  activeMemberIds: string[];
}

export interface VisibleMessage {
  id: string;
  conversationId: string;
  authorId: string;
  body: string;
  createdAt: string;
  unread: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  threadRootId: string | null;
  replyToId: string | null;
  readBy: string[];
  mentionIds: string[];
  attachments: AttachmentMeta[];
  reactions: { employeeId: string; emoji: string }[];
  system: { kind: SystemNotice["kind"]; targetIds: string[] } | null;
}

export interface ActivitySnapshot {
  tasks: VisibleTask[];
  workLogs: WorkLog[];
  conversations: VisibleConversation[];
  messages: VisibleMessage[];
  events: VisibleEvent[];
  todayEvents: VisibleEvent[];
  notices: Notice[];
  notifications: VisibleNotification[];
  uncheckedNotificationCount: number;
  counts: { assigned: number; open: number; dueToday: number; overdue: number; inProgress: number; unread: number };
}

const kstDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

export function seoulDate(date: Date): string {
  return kstDateFormatter.format(date);
}

/** 기한 지남 → 오늘 마감 → 이후 마감 → 완료 순서. 서울 날짜의 '오늘'을 기준으로 한다. */
export function sortTasksByDue<T extends Pick<VisibleTask, "status" | "dueDate" | "updatedAt">>(tasks: readonly T[], today: string): T[] {
  const group = (task: T) => task.status === "완료" ? 3 : task.dueDate < today ? 0 : task.dueDate === today ? 1 : 2;
  return [...tasks].sort((a, b) => group(a) - group(b)
    || (group(a) === 3 ? b.dueDate.localeCompare(a.dueDate) : a.dueDate.localeCompare(b.dueDate))
    || b.updatedAt.localeCompare(a.updatedAt));
}

export function createActivityData(seededAt: string): ActivityData {
  const instant = new Date(seededAt);
  return buildActivitySeed(instant, seoulDate(instant));
}

interface DirectoryEntry {
  id: string;
  name: string;
}

function projectMessages(data: ActivityData, channels: Map<string, ConversationRecord>, actor: PolicyActor) {
  const actorId = actor.id;
  const stored = new Map(data.messages.map(message => [message.id, message]));
  const accessible = data.messages.filter(message => {
    const channel = channels.get(message.conversationId);
    const root = message.threadRootId ? stored.get(message.threadRootId) : undefined;
    return channel !== undefined
      && canReadMessage(actor, channel, message, root?.conversationId === message.conversationId ? root : null);
  });
  const byId = new Map(accessible.map(message => [message.id, message]));
  const retained = new Set<string>();
  function reference(message: MessageRecord, id?: string): string | null {
    return id && byId.get(id)?.conversationId === message.conversationId ? id : null;
  }
  for (const message of accessible) {
    if (message.deletedAt) continue;
    const thread = reference(message, message.threadRootId);
    const quote = reference(message, message.replyToId);
    if (thread) retained.add(thread);
    if (quote) retained.add(quote);
  }
  const messages = accessible.filter(message => !message.deletedAt || retained.has(message.id))
    .map((message): VisibleMessage => {
      const deleted = Boolean(message.deletedAt);
      return {
        id: message.id, conversationId: message.conversationId, authorId: deleted ? "" : message.authorId,
        createdAt: message.createdAt, editedAt: deleted ? null : message.editedAt ?? null,
        deletedAt: message.deletedAt ?? null, body: deleted ? "" : message.body,
        unread: !deleted && !message.system && message.authorId !== actorId && !message.readBy.includes(actorId),
        threadRootId: reference(message, message.threadRootId),
        replyToId: deleted ? null : reference(message, message.replyToId),
        mentionIds: deleted ? [] : message.mentionIds ?? [],
        readBy: deleted ? [] : message.readBy, reactions: deleted ? [] : message.reactions ?? [],
        attachments: deleted ? [] : message.attachments ?? [],
        system: message.system ? { kind: message.system.kind, targetIds: message.system.targetIds ?? [] } : null,
      };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { messages, byId };
}

export function activityForAccount(
  data: ActivityData,
  actor: PolicyActor | null,
  employees: readonly (DirectoryEntry & PolicyActor)[],
  departments: readonly DirectoryEntry[],
  now = new Date(),
): ActivitySnapshot {
  if (!actor?.active) {
    return {
      tasks: [], workLogs: [], conversations: [], messages: [], events: [], todayEvents: [], notices: [],
      notifications: [], uncheckedNotificationCount: 0,
      counts: { assigned: 0, open: 0, dueToday: 0, overdue: 0, inProgress: 0, unread: 0 },
    };
  }

  const today = seoulDate(now);
  const todayStart = new Date(`${today}T00:00:00+09:00`);
  const tomorrowStart = new Date(todayStart.getTime() + 86_400_000).toISOString();
  const allowedChannels = data.conversations.filter(channel => canReadConversation(actor, channel));
  const currentDepartment = departments.find(department => department.id === actor.departmentId);
  if (currentDepartment && !allowedChannels.some(channel => channel.kind === "department")) {
    allowedChannels.push({
      id: `channel-${currentDepartment.id}`, kind: "department",
      departmentId: currentDepartment.id, title: currentDepartment.name,
    });
  }
  const channelsById = new Map(allowedChannels.map(channel => [channel.id, channel]));
  const conversations = allowedChannels.map((channel): VisibleConversation => {
    const members = channel.kind === "department"
      ? employees.filter(employee => employee.departmentId === channel.departmentId)
      : employees.filter(employee => channel.memberIds.includes(employee.id));
    const memberIds = members.map(member => member.id);
    const activeMemberIds = members.filter(member => member.active).map(member => member.id);
    if (channel.kind === "dm") {
      const peerId = channel.memberIds.find(member => member !== actor.id);
      const peer = employees.find(employee => employee.id === peerId);
      return { id: channel.id, kind: channel.kind, title: peer?.name ?? "개인 대화", peerId, memberIds, activeMemberIds };
    }
    const title = channel.kind === "department" ? currentDepartment?.name ?? channel.title : channel.title;
    return { id: channel.id, kind: channel.kind, title, memberIds, activeMemberIds };
  });

  const { messages, byId: messageById } = projectMessages(data, channelsById, actor);

  const tasks = data.tasks.filter(task => canReadTask(actor, task)).map((task): VisibleTask => {
    const { sourceMessageId, requestId: _requestId, checklist, ...details } = task;
    const message = sourceMessageId ? messageById.get(sourceMessageId) : undefined;
    const channel = message && channelsById.get(message.conversationId);
    const source = message && canOpenTaskSource(actor, task, message, channel ?? null)
      ? { messageId: message.id, conversationId: message.conversationId }
      : null;
    const legacy = checklist === undefined && task.progress > 0;
    return {
      ...details, source, overdue: task.status !== "완료" && task.dueDate < today,
      checklist: (checklist ?? []).map(item => ({ ...item })),
      progress: checklist ? checklistProgress(checklist) : task.progress,
      legacyProgress: legacy ? task.progress : null,
    };
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const events = data.events.filter(event => {
    if (event.scope === "personal") return event.ownerId === actor.id;
    if (event.scope === "department") return event.departmentId === actor.departmentId;
    return event.scope === "company";
  }).map(({ id, title, description, location, startAt, endAt, scope }): VisibleEvent => ({
    id, title, description: description ?? "", location: location ?? "", startAt, endAt, scope,
  })).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const todayEvents = events.filter(event => event.startAt < tomorrowStart && event.endAt > todayStart.toISOString());
  const notices = data.notices.map(({ requestId: _requestId, ...notice }): Notice => ({
    ...notice, updatedAt: notice.updatedAt ?? notice.createdAt,
  })).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  const notifications = notificationList(data, actor.id, tasks, messages, conversations);
  const assigned = tasks.filter(task => task.assigneeId === actor.id);
  const open = assigned.filter(task => task.status !== "완료");
  const workLogs = (data.workLogs ?? [])
    .filter(log => canReadWorkLog(actor, log.authorId))
    .map(({ requestId: _requestId, ...log }) => log)
    .sort((a, b) => b.workDate.localeCompare(a.workDate) || b.updatedAt.localeCompare(a.updatedAt));
  return {
    conversations, tasks, workLogs, messages, events, todayEvents, notices, notifications,
    uncheckedNotificationCount: notifications.filter(item => item.checkedAt === null).length,
    counts: {
      assigned: assigned.length,
      open: open.length,
      dueToday: open.filter(task => task.dueDate === today).length,
      overdue: open.filter(task => task.overdue).length,
      inProgress: assigned.filter(task => task.status === "진행 중").length,
      unread: messages.filter(message => message.unread).length,
    },
  };
}
