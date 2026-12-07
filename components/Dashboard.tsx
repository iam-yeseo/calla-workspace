"use client";

import {
  CalendarDays, ChevronRight, Circle, CircleCheck, CircleDot, ClipboardList,
  Clock3, LoaderCircle, MessageSquareText, Pencil, Pin,
} from "lucide-react";
import type { ReactNode } from "react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import type { TaskStatus } from "../lib/activity";
import "./dashboard.css";

const koreanDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long",
});
const shortDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" });
const clockTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const scopeName = { personal: "개인", department: "부서", company: "전사" };
const statusIcons = { "대기": Circle, "진행 중": CircleDot, "검토": LoaderCircle, "완료": CircleCheck };

function Status({ value }: { value: TaskStatus }) {
  const Icon = statusIcons[value];
  return <span className="db-status" data-status={value}><Icon size={12} aria-hidden="true" />{value}</span>;
}

function HomeSection({ title, href, children, className }: {
  title: string; href: string; children: ReactNode; className: string;
}) {
  return (
    <section className={`db-section ${className}`} aria-label={title}>
      <div className="db-section-heading">
        <h2>{title}</h2>
        <a href={href} aria-label={`${title} 전체 보기`}>전체 보기<ChevronRight size={14} aria-hidden="true" /></a>
      </div>
      {children}
    </section>
  );
}

export function Dashboard({ workspace, onProfile }: { workspace: WorkspaceSnapshot; onProfile: () => void }) {
  const { current, departments, employees, activity } = workspace;
  if (!current) return null;
  const department = departments.find(item => item.id === current.departmentId)?.name;
  const recentMessages = activity.messages.filter(message => !message.deletedAt).slice(0, 3);
  const today = new Date();
  const metrics = [
    { name: "내게 배정된 업무", value: activity.counts.assigned, unit: "건", href: "#tasks", icon: ClipboardList, color: "indigo" },
    { name: "진행 중인 업무", value: activity.counts.inProgress, unit: "건", href: "#tasks?filter=progress", icon: Clock3, color: "teal" },
    { name: "읽지 않은 메시지", value: activity.counts.unread, unit: "개", href: "#messenger?filter=unread", icon: MessageSquareText, color: "violet" },
  ];

  return (
    <div className="db-home">
      <div className="db-hero">
        <div className="db-welcome">
          <div className="db-date"><CalendarDays size={15} aria-hidden="true" /><span>{koreanDate.format(today)}</span></div>
          <h1>안녕하세요, {current.name}님.</h1>
          <div className="db-identity">
            <span>{department ?? "소속 미지정"}{current.rank && ` · ${current.rank}`}</span>
            <span className="db-extension">내선 <span>{current.extension || "미등록"}</span></span>
            <button type="button" onClick={onProfile} aria-label="프로필 설정" title="프로필 설정">
              <Pencil size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="db-hero-photo" aria-hidden="true" />
      </div>

      <nav className="db-metrics" aria-label="업무 및 메시지 요약">
        {metrics.map(({ name, value, unit, href, icon: Icon, color }) => (
          <a key={name} href={href} aria-label={`${name} ${value}${unit}`}>
            <span className="db-metric-icon" data-color={color}><Icon size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span className="db-metric-value">
              <span className="db-metric-label">{name}</span>
              <strong>{value}<small>{unit}</small></strong>
            </span>
            <ChevronRight className="db-metric-arrow" size={15} aria-hidden="true" />
          </a>
        ))}
      </nav>

      <div className="db-sections">
        <HomeSection title="최근 업무" href="#tasks?filter=all" className="db-tasks">
          {activity.tasks.length ? (
            <div className="db-task-list">
              <div className="db-task-columns db-task-head" aria-hidden="true"><span>업무명</span><span>상태</span><span>마감일</span></div>
              {activity.tasks.slice(0, 4).map(task => (
                <a className="db-task-columns db-task-row" key={task.id} href={`#tasks/${encodeURIComponent(task.id)}`}>
                  <span className="db-task-title">{task.title}</span>
                  <Status value={task.status} />
                  <span className={`db-deadline${task.overdue ? " db-late" : ""}`}>
                    {task.overdue && <span>지연</span>}
                    <time dateTime={task.dueDate} aria-label={`마감일 ${task.dueDate}`}>
                      {shortDate.format(new Date(task.dueDate + "T00:00:00+09:00"))}
                    </time>
                  </span>
                </a>
              ))}
            </div>
          ) : <p className="db-empty">최근 업무가 없습니다.</p>}
        </HomeSection>

        <HomeSection title="오늘의 일정" href="#calendar" className="db-schedule">
          {activity.todayEvents.length ? (
            <ul className="db-event-list">
              {activity.todayEvents.map(event => (
                <li key={event.id}>
                  <a className="db-event-row" href={`#calendar/${encodeURIComponent(event.id)}?from=home`} data-scope={event.scope}>
                    <span className="db-event-time">
                      <time dateTime={event.startAt}>{clockTime.format(new Date(event.startAt))}</time>
                      <time dateTime={event.endAt} aria-label={`종료 ${clockTime.format(new Date(event.endAt))}`}>{clockTime.format(new Date(event.endAt))}</time>
                    </span>
                    <span className="db-event-info">
                      <strong>{event.title}</strong>
                      <small>{[scopeName[event.scope] + " 일정", event.location].filter(Boolean).join(" · ")}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : <p className="db-empty">오늘 예정된 일정이 없습니다.</p>}
        </HomeSection>

        <HomeSection title="최근 메시지" href="#messenger" className="db-messages">
          {recentMessages.length ? (
            <ul className="db-message-list">
              {recentMessages.map(message => {
                const conversation = activity.conversations.find(item => item.id === message.conversationId);
                const author = employees.find(person => person.id === message.authorId);
                const name = author?.name ?? "직원";
                const sent = new Date(message.createdAt);
                return (
                  <li key={message.id}>
                    <a className="db-message-row" href={`#messenger/${encodeURIComponent(message.conversationId)}?message=${encodeURIComponent(message.id)}`}>
                      <span className="db-avatar" data-color={author?.avatar} aria-hidden="true">{name.slice(0, 1)}</span>
                      <span className="db-message-summary">
                        <span className="db-message-from">
                          <strong>{name}</strong>
                          <small>{conversation?.kind === "dm" && conversation.title === name ? "개인 메시지" : conversation?.title}</small>
                        </span>
                        <span className="db-message-snippet">{message.body || message.attachments[0]?.name || "첨부파일"}</span>
                      </span>
                      <span className="db-message-aside">
                        <time dateTime={message.createdAt} title={koreanDate.format(sent)}>{koreanDate.format(sent) === koreanDate.format(today) ? clockTime.format(sent) : shortDate.format(sent)}</time>
                        {message.unread && <span className="db-unread">읽지 않음</span>}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : <p className="db-empty">최근 메시지가 없습니다.</p>}
        </HomeSection>

        <HomeSection title="전사 공지사항" href="#notices" className="db-notices">
          {activity.notices.length ? (
            <ul className="db-notice-list">
              {activity.notices.slice(0, 3).map(notice => (
                <li key={notice.id}>
                  <a className="db-notice-row" href={`#notices/${encodeURIComponent(notice.id)}`}>
                    <span className="db-notice-title">
                      {notice.pinned && <span className="db-pin" title="중요 공지 고정"><Pin size={12} aria-hidden="true" />중요</span>}
                      <strong>{notice.title}</strong>
                    </span>
                    <time dateTime={notice.createdAt}>{shortDate.format(new Date(notice.createdAt))}</time>
                  </a>
                </li>
              ))}
            </ul>
          ) : <p className="db-empty">등록된 전사 공지가 없습니다.</p>}
        </HomeSection>
      </div>
    </div>
  );
}
