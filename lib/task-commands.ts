import { newRecordId } from "./admin-policy";
import { taskSource, validRequestId, type MessengerContext } from "./messenger-commands";
import { canEditWorkLog, canUpdateTaskProgress } from "./permissions";
import {
  TASK_PRIORITIES, TASK_STATUSES, type CreateTaskInput, type CreateWorkLogInput,
  type EditWorkLogInput, type TaskProgressInput, type WorkLogFields,
} from "./task-types";

function validateDate(value: string, label: string) {
  const parsed = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000-")
    ? new Date(value + "T00:00:00Z") : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(label + "에 유효한 날짜를 입력해 주세요.");
  }
}

function nextRevision(current: string, expected: string): string {
  if (current !== expected) throw new Error("다른 창에서 수정되었습니다. 최신 내용을 확인한 후 다시 저장해 주세요.");
  return new Date(Math.max(Date.now(), Date.parse(current) + 1)).toISOString();
}

export function addTask(context: MessengerContext, input: CreateTaskInput): string {
  validRequestId(input.requestId);
  const { activity, actor, employees, departments } = context;
  const previous = activity.tasks.find(task => task.requesterId === actor.id && task.requestId === input.requestId);
  if (previous) return previous.id;

  if (typeof input.title !== "string" || !input.title.trim()) throw new Error("업무 제목을 입력해 주세요.");
  if (typeof input.body !== "string") throw new Error("업무 상세 내용을 확인해 주세요.");
  if (!TASK_PRIORITIES.includes(input.priority)) throw new Error("업무 우선순위를 선택해 주세요.");
  validateDate(input.dueDate, "마감일");
  const department = departments.find(item => item.id === input.assignedDepartmentId);
  const assignee = employees.find(person => person.id === input.assigneeId && person.active);
  if (!department || !assignee || assignee.departmentId !== department.id) {
    throw new Error("선택한 부서에 현재 소속된 활성 직원을 담당자로 지정해 주세요.");
  }
  let sourceMessageId: string | undefined;
  if (input.source != null) {
    const source = taskSource(context, input.source.messageId);
    if (source.conversationId !== input.source.conversationId) throw new Error("원본 메시지를 다시 확인해 주세요.");
    sourceMessageId = source.messageId;
  }

  const id = newRecordId("task");
  const createdAt = new Date().toISOString();
  activity.tasks.push({
    id, requestId: input.requestId, title: input.title.trim(), body: input.body.trim(),
    requesterId: actor.id, assigneeId: assignee.id, assignedDepartmentId: department.id,
    createdAt, updatedAt: createdAt, dueDate: input.dueDate, priority: input.priority,
    status: "대기", progress: 0, sourceMessageId,
  });
  if (assignee.id !== actor.id) {
    activity.taskNotifications ??= [];
    activity.taskNotifications.push({
      id: newRecordId("notification"), recipientId: assignee.id, taskId: id, createdAt, checkedAt: null,
    });
  }
  return id;
}

export function changeTaskProgress(context: MessengerContext, taskId: string, input: TaskProgressInput): void {
  const task = context.activity.tasks.find(candidate => candidate.id === taskId);
  if (!task || !canUpdateTaskProgress(context.actor, task)) throw new Error("현재 계정이 담당한 업무만 수정할 수 있습니다.");
  if (!TASK_STATUSES.includes(input.status)) throw new Error("업무 상태를 선택해 주세요.");
  if (!Number.isInteger(input.progress) || input.progress < 0 || input.progress > 100) {
    throw new Error("진행률을 0부터 100까지의 정수로 입력해 주세요.");
  }
  task.updatedAt = nextRevision(task.updatedAt, input.expectedUpdatedAt);
  task.status = input.status;
  task.progress = input.status === "대기" ? 0 : input.status === "완료" ? 100 : input.progress;
}

function workLogFields(input: WorkLogFields): WorkLogFields {
  validateDate(input.workDate, "작성일");
  if (typeof input.todayWork !== "string" || !input.todayWork.trim()) throw new Error("오늘 진행한 업무를 입력해 주세요.");
  if (typeof input.issues !== "string" || typeof input.nextPlan !== "string") throw new Error("업무일지 내용을 확인해 주세요.");
  return {
    workDate: input.workDate, todayWork: input.todayWork.trim(), issues: input.issues.trim(), nextPlan: input.nextPlan.trim(),
  };
}

export function addWorkLog(context: MessengerContext, input: CreateWorkLogInput): string {
  validRequestId(input.requestId);
  const logs = context.activity.workLogs ??= [];
  const previous = logs.find(log => log.authorId === context.actor.id && log.requestId === input.requestId);
  if (previous) return previous.id;
  const fields = workLogFields(input);
  const id = newRecordId("log");
  const createdAt = new Date().toISOString();
  logs.push({ ...fields, id, authorId: context.actor.id, requestId: input.requestId, createdAt, updatedAt: createdAt });
  return id;
}

export function changeWorkLog(context: MessengerContext, logId: string, input: EditWorkLogInput): void {
  const log = context.activity.workLogs?.find(entry => entry.id === logId);
  if (!log || !canEditWorkLog(context.actor, log.authorId)) throw new Error("본인이 작성한 업무일지만 수정할 수 있습니다.");
  const fields = workLogFields(input);
  const updatedAt = nextRevision(log.updatedAt, input.expectedUpdatedAt);
  Object.assign(log, fields, { updatedAt });
}
