export const TASK_STATUSES = ["대기", "진행 중", "검토", "완료"] as const;
export const TASK_PRIORITIES = ["낮음", "보통", "높음", "긴급"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const CHECKLIST_MAX_ITEMS = 20;
export const CHECKLIST_TEXT_MAX = 80;

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

/** 체크리스트 완료 비율. 항목이 없으면 0%, 모두 체크하면 100%다. */
export function checklistProgress(items: readonly Pick<ChecklistItem, "done">[]): number {
  if (!items.length) return 0;
  return Math.round(items.filter(item => item.done).length / items.length * 100);
}

export interface CreateTaskInput {
  requestId: string;
  title: string;
  body: string;
  assignedDepartmentId: string;
  assigneeId: string;
  dueDate: string;
  priority: TaskPriority;
  /** 요청자가 미리 적어 두는 수행 항목. 비워 두어도 요청할 수 있다. */
  checklist?: string[];
  source?: { messageId: string; conversationId: string } | null;
}

export interface TaskStatusInput {
  status: TaskStatus;
  expectedUpdatedAt: string;
  /** 체크하지 않은 항목을 두고 ‘완료’로 바꿀 때, 담당자가 확인한 남은 항목 수. */
  confirmedRemaining?: number;
}

export type ChecklistChange =
  | { type: "add"; itemId: string; text: string }
  | { type: "toggle"; itemId: string; done: boolean }
  /** expectedText는 수정을 시작할 때 보던 문구다. 그 사이 다른 창에서 바뀌었으면 저장하지 않는다. */
  | { type: "edit"; itemId: string; text: string; expectedText: string }
  /** expectedText는 삭제를 누를 때 보던 문구다. 다른 창에서 문구가 바뀌었으면 최신 문구를 확인한 뒤 삭제한다. */
  | { type: "remove"; itemId: string; expectedText: string };

export interface WorkLogFields {
  workDate: string;
  todayWork: string;
  issues: string;
  nextPlan: string;
}

export interface WorkLog extends WorkLogFields {
  id: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkLogInput extends WorkLogFields {
  requestId: string;
}

export interface EditWorkLogInput extends WorkLogFields {
  expectedUpdatedAt: string;
}
