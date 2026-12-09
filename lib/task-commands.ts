import { newRecordId } from "./admin-policy";
import { taskSource, validRequestId, type MessengerContext } from "./messenger-commands";
import { canEditWorkLog, canUpdateTaskProgress } from "./permissions";
import {
  CHECKLIST_MAX_ITEMS, CHECKLIST_TEXT_MAX, TASK_PRIORITIES, TASK_STATUSES, checklistProgress,
  type ChecklistChange, type ChecklistItem, type CreateTaskInput, type CreateWorkLogInput,
  type EditWorkLogInput, type TaskStatusInput, type WorkLogFields,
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

function checklistText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new Error("체크 항목의 내용을 입력해 주세요.");
  if (text.length > CHECKLIST_TEXT_MAX) throw new Error(`체크 항목은 ${CHECKLIST_TEXT_MAX}자 이내로 입력해 주세요.`);
  return text;
}

function initialChecklist(value: unknown): ChecklistItem[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("체크리스트 항목을 확인해 주세요.");
  // 요청 화면의 빈 줄은 항목으로 만들지 않는다.
  const texts = value.filter(text => typeof text !== "string" || text.trim()).map(checklistText);
  if (texts.length > CHECKLIST_MAX_ITEMS) throw new Error(`체크 항목은 ${CHECKLIST_MAX_ITEMS}개까지 등록할 수 있습니다.`);
  return texts.map(text => ({ id: newRecordId("check"), text, done: false }));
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
  const checklist = initialChecklist(input.checklist);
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
    status: "대기", progress: 0, checklist, sourceMessageId,
  });
  if (assignee.id !== actor.id) {
    activity.taskNotifications ??= [];
    activity.taskNotifications.push({
      id: newRecordId("notification"), recipientId: assignee.id, taskId: id, createdAt, checkedAt: null,
    });
  }
  return id;
}

const assigneeOnly = "현재 계정이 담당한 업무만 수정할 수 있습니다.";

/**
 * 업무 상태는 체크리스트 진행률과 따로 담당자가 바꾼다. 상태를 바꿔도 진행률은 그대로다.
 * 체크하지 않은 항목이 있는 업무를 ‘완료’로 바꿀 때는 담당자가 남은 항목 수를 확인한 경우에만 저장한다.
 * 남은 항목이 없고 확인한 개수도 보내지 않은 업무는 바로 완료한다.
 */
export function changeTaskStatus(context: MessengerContext, taskId: string, input: TaskStatusInput): void {
  const task = context.activity.tasks.find(candidate => candidate.id === taskId);
  if (!task || !canUpdateTaskProgress(context.actor, task)) throw new Error(assigneeOnly);
  if (!TASK_STATUSES.includes(input.status)) throw new Error("업무 상태를 선택해 주세요.");
  const updatedAt = nextRevision(task.updatedAt, input.expectedUpdatedAt);
  const remaining = (task.checklist ?? []).filter(item => !item.done).length;
  // 확인한 개수를 함께 보냈다면 그 사이 모두 체크되어 0개가 된 경우까지 실제 값과 맞아야 한다.
  // 확인한 화면(예: 1개 남음 · 0%)과 다른 내용(완료 · 100%)이 저장되지 않게 한다.
  const confirmed = input.confirmedRemaining;
  if (input.status === "완료" && task.status !== "완료" && (remaining > 0 || confirmed !== undefined) && confirmed !== remaining) {
    throw new Error(remaining > 0
      ? `체크하지 않은 항목이 ${remaining}개 남아 있습니다. 남은 항목을 확인한 후 완료해 주세요.`
      : "확인하신 뒤 체크 항목이 바뀌어 지금은 남은 항목이 없습니다. 최신 내용을 확인한 후 다시 저장해 주세요.");
  }
  task.updatedAt = updatedAt;
  task.status = input.status;
}

/**
 * 담당자가 체크 항목을 추가·체크·수정·삭제한다. 각 변경은 항목 단위로 다시 실행해도 결과가 같아
 * 저장 실패 후 재시도해도 항목이 중복되지 않는다. 체크리스트가 없던 예전 업무는 첫 항목을 추가할 때부터
 * 체크리스트 기준으로 진행률을 계산한다.
 */
export function changeTaskChecklist(context: MessengerContext, taskId: string, change: ChecklistChange): void {
  const task = context.activity.tasks.find(candidate => candidate.id === taskId);
  if (!task || !canUpdateTaskProgress(context.actor, task)) throw new Error(assigneeOnly);
  if (typeof change?.itemId !== "string" || !change.itemId || change.itemId.length > 128) {
    throw new Error("체크 항목을 다시 확인해 주세요.");
  }
  const items = task.checklist ?? [];
  const index = items.findIndex(item => item.id === change.itemId);
  let next: ChecklistItem[];
  if (change.type === "add") {
    if (index >= 0) return;
    const text = checklistText(change.text);
    if (items.length >= CHECKLIST_MAX_ITEMS) throw new Error(`체크 항목은 ${CHECKLIST_MAX_ITEMS}개까지 등록할 수 있습니다.`);
    next = [...items, { id: change.itemId, text, done: false }];
  } else if (change.type === "remove") {
    if (index < 0) return;
    if (typeof change.expectedText !== "string" || items[index].text !== change.expectedText) {
      throw new Error("다른 창에서 이 항목이 수정되었습니다. 최신 내용을 확인한 후 다시 삭제해 주세요.");
    }
    next = items.filter(item => item.id !== change.itemId);
  } else {
    if (index < 0) throw new Error("체크 항목을 찾을 수 없습니다. 최신 내용을 확인해 주세요.");
    const current = items[index];
    if (change.type === "toggle") {
      if (typeof change.done !== "boolean") throw new Error("체크 항목을 다시 확인해 주세요.");
      if (current.done === change.done) return;
      next = items.map(item => item.id === current.id ? { ...item, done: change.done } : item);
    } else if (change.type === "edit") {
      const text = checklistText(change.text);
      if (current.text === text) return;
      if (typeof change.expectedText !== "string" || current.text !== change.expectedText) {
        throw new Error("다른 창에서 이 항목이 수정되었습니다. 최신 내용을 확인한 후 다시 저장해 주세요.");
      }
      next = items.map(item => item.id === current.id ? { ...item, text } : item);
    } else {
      throw new Error("체크 항목을 다시 확인해 주세요.");
    }
  }
  task.checklist = next;
  task.progress = checklistProgress(next);
  task.updatedAt = new Date(Math.max(Date.now(), Date.parse(task.updatedAt) + 1)).toISOString();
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
