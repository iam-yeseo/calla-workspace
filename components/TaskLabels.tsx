import {
  ArrowDown, ArrowUp, ChevronsUp, Circle, CircleCheck, CircleDashed, Eye, Minus,
} from "lucide-react";
import type { TaskPriority, TaskStatus, VisibleTask } from "../lib/activity";
import "./task-labels.css";

const statusIcons = { "대기": Circle, "진행 중": CircleDashed, "검토": Eye, "완료": CircleCheck };
const priorityIcons = { "낮음": ArrowDown, "보통": Minus, "높음": ArrowUp, "긴급": ChevronsUp };
const weekday = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", weekday: "short" });

/** 상태는 색만으로 구분하지 않도록 아이콘과 글자를 함께 쓴다. */
export function TaskStatusLabel({ value, plain = false }: { value: TaskStatus; plain?: boolean }) {
  const Icon = statusIcons[value];
  return <span className={plain ? "task-status task-status-plain" : "task-status"} data-status={value}>
    <Icon size={16} strokeWidth={2} aria-hidden="true" />{value}
  </span>;
}

export function TaskPriorityLabel({ value }: { value: TaskPriority }) {
  const Icon = priorityIcons[value];
  return <span className="task-priority" data-priority={value}><Icon size={16} strokeWidth={2} aria-hidden="true" />{value}</span>;
}

function dayNumber(date: string) {
  return Date.parse(date + "T00:00:00Z") / 86_400_000;
}

/** 마감이 지난 미완료 업무가 서울 날짜로 며칠 늦었는지. */
export function overdueDays(task: Pick<VisibleTask, "overdue" | "dueDate">, today: string) {
  return task.overdue ? Math.max(1, dayNumber(today) - dayNumber(task.dueDate)) : 0;
}

/** 어제·오늘·내일은 말로, 그 밖에는 "12.10 (목)"처럼 쓴다. */
export function dueLabel(dueDate: string, today: string) {
  const diff = dayNumber(dueDate) - dayNumber(today);
  if (diff === 0) return "오늘 마감";
  if (diff === -1) return "어제 마감";
  if (diff === 1) return "내일 마감";
  const [, month, day] = dueDate.split("-");
  return `${Number(month)}.${day} (${weekday.format(new Date(dueDate + "T00:00:00+09:00"))})`;
}

/**
 * 진행률 막대와 수치. 체크리스트로 계산한 값은 기본 색으로, 체크리스트 도입 전에 직접 입력한 값은
 * 회색 막대와 '이전' 표시로 구분한다.
 */
export function TaskProgress({ value, legacy = false, wide = false }: { value: number; legacy?: boolean; wide?: boolean }) {
  return <span className={wide ? "task-progress task-progress-wide" : "task-progress"} data-legacy={legacy || undefined}>
    <span className="task-progress-track" aria-hidden="true"><i style={{ transform: `translateX(${value - 100}%)` }} /></span>
    <span className="task-progress-value">{legacy && <span className="task-progress-legacy">이전 </span>}{value}%</span>
  </span>;
}
