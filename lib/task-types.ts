export const TASK_STATUSES = ["대기", "진행 중", "검토", "완료"] as const;
export const TASK_PRIORITIES = ["낮음", "보통", "높음", "긴급"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface CreateTaskInput {
  requestId: string;
  title: string;
  body: string;
  assignedDepartmentId: string;
  assigneeId: string;
  dueDate: string;
  priority: TaskPriority;
  source?: { messageId: string; conversationId: string } | null;
}

export interface TaskProgressInput {
  status: TaskStatus;
  progress: number;
  expectedUpdatedAt: string;
}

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
