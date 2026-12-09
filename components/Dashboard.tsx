"use client";

import {
  ChevronRight, ClipboardList, Clock3, FileText, Hash, MessagesSquare, Pin, TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import { seoulDate, sortTasksByDue, type VisibleTask } from "../lib/activity";
import { TaskPriorityLabel, TaskStatusLabel, dueLabel, overdueDays } from "./TaskLabels";
import "./dashboard.css";

const koreanDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long",
});
const shortDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", weekday: "short" });
const clockTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hour12: true });
const seoulHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", hourCycle: "h23" });
const scopeName = { personal: "개인", department: "부서", company: "전사" };
const HOME_ROWS = 5;

function compactDate(value: Date) {
  const parts = Object.fromEntries(shortDate.formatToParts(value).map(part => [part.type, part.value]));
  return `${parts.month}.${parts.day} (${parts.weekday})`;
}

function timeRange(startAt: string, endAt: string) {
  const start = clockTime.format(new Date(startAt));
  const end = clockTime.format(new Date(endAt));
  // 같은 오전·오후면 한 번만 쓴다: "오전 9:30 – 10:00"
  const [startHalf, startClock] = start.split(" ");
  const [endHalf, endClock] = end.split(" ");
  return startHalf === endHalf && endClock ? `${startHalf} ${startClock} – ${endClock}` : `${start} – ${end}`;
}

function Card({ title, count, href, more, children, className }: {
  title: string; count?: number; href: string; more: string; children: ReactNode; className: string;
}) {
  return (
    <section className={`db-card ${className}`} aria-label={title}>
      <div className="db-card-head">
        <h2>{title}{count ? <span className="db-count" aria-label={`읽지 않은 메시지 ${count}개`}>{count}</span> : null}</h2>
        <a href={href} aria-label={`${title} ${more}`}>{more}<ChevronRight size={16} aria-hidden="true" /></a>
      </div>
      {children}
    </section>
  );
}

export function Dashboard({ workspace, params }: { workspace: WorkspaceSnapshot; params: URLSearchParams }) {
  const { current, employees, activity } = workspace;
  if (!current) return null;
  const now = new Date();
  const today = seoulDate(now);
  const { counts } = activity;
  const requestedTab = params.get("tab") === "requested";
  const open = (task: VisibleTask) => task.status !== "완료";
  const mine = sortTasksByDue(activity.tasks.filter(task => task.assigneeId === current.id && open(task)), today);
  const requested = sortTasksByDue(activity.tasks.filter(task => task.requesterId === current.id && open(task)), today);
  const rows = requestedTab ? requested : mine;
  const hour = Number(seoulHour.format(now));
  const greeting = hour >= 5 && hour < 12 ? "좋은 아침입니다" : "안녕하세요";
  const summary = counts.overdue || counts.dueToday
    ? [counts.overdue ? `기한이 지난 업무 ${counts.overdue}건` : "", counts.dueToday ? `오늘 마감인 업무 ${counts.dueToday}건` : ""]
      .filter(Boolean).join(", ") + "이 있습니다."
    : counts.open ? `처리할 업무 ${counts.open}건이 있습니다.` : "오늘 처리할 업무가 없습니다.";
  const stats = [
    { name: "내 미완료 업무", short: "미완료 업무", value: counts.open, unit: "건", href: "#tasks?status=open", icon: ClipboardList, tone: "primary" },
    { name: "오늘 마감", short: "오늘 마감", value: counts.dueToday, unit: "건", href: "#tasks?status=open&due=today", icon: Clock3, tone: "warning" },
    { name: "기한 지남", short: "기한 지남", value: counts.overdue, unit: "건", href: "#tasks?due=late", icon: TriangleAlert, tone: counts.overdue ? "danger" : "gray" },
    { name: "읽지 않은 메시지", short: "읽지 않은 메시지", value: counts.unread, unit: "개", href: "#messenger?filter=unread", icon: MessagesSquare, tone: "violet" },
  ];
  // 대화방마다 가장 최근 메시지 한 건과 읽지 않은 수를 보여 준다. 합계는 메신저 배지와 같다.
  const threads = activity.conversations.map(conversation => {
    // 초대·입장·나가기 안내는 사람이 보낸 메시지가 아니므로 최근 메시지에서 뺀다.
    const messages = activity.messages.filter(message => message.conversationId === conversation.id && !message.deletedAt && !message.system);
    return { conversation, latest: messages[0], unread: messages.filter(message => message.unread).length };
  }).filter(item => item.latest).sort((a, b) => b.latest.createdAt.localeCompare(a.latest.createdAt)).slice(0, 3);
  const person = (id: string) => employees.find(item => item.id === id);

  return (
    <div className="db-home">
      <header className="db-greeting">
        <h1>{greeting}, {current.name} 님</h1>
        <p><time dateTime={today}>{koreanDate.format(now)}</time><span aria-hidden="true"> · </span><span>{summary}</span></p>
      </header>

      <nav className="db-stats" aria-label="업무 및 메시지 요약">
        {stats.map(({ name, short, value, unit, href, icon: Icon, tone }) => (
          <a key={name} href={href} aria-label={`${name} ${value}${unit}`} data-tone={tone}>
            <span className="db-stat-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.8} /></span>
            <span className="db-stat-text" aria-hidden="true">
              {/* 읽는 순서는 이름 → 숫자, 보이는 순서는 CSS로 숫자를 위에 둔다. */}
              <span className="db-stat-name">{name}</span><span className="db-stat-short">{short}</span>
              <strong data-value={value} />
            </span>
          </a>
        ))}
      </nav>

      <div className="db-grid">
        <Card title="내 업무" href={requestedTab ? "#tasks?filter=requested&status=open" : "#tasks?status=open"} more="전체 보기" className="db-tasks">
          <nav className="db-tabs" aria-label="내 업무 구분">
            <a href="#home" aria-current={requestedTab ? undefined : "page"} aria-label={`내 담당 ${mine.length}건`}>내 담당<span data-count={mine.length} aria-hidden="true" /></a>
            <a href="#home?tab=requested" aria-current={requestedTab ? "page" : undefined} aria-label={`내가 요청 ${requested.length}건`}>내가 요청<span data-count={requested.length} aria-hidden="true" /></a>
          </nav>
          {rows.length ? (
            <div className="db-task-list">
              <div className="db-task-cols db-task-head" aria-hidden="true">
                <span>상태</span><span>업무</span><span>중요도</span><span>{requestedTab ? "담당자" : "요청자"}</span><span>마감</span><span />
              </div>
              {rows.slice(0, HOME_ROWS).map(task => {
                const other = person(requestedTab ? task.assigneeId : task.requesterId);
                const late = overdueDays(task, today);
                return (
                  <a className="db-task-cols db-task-row" key={task.id}
                    href={`#tasks/${encodeURIComponent(task.id)}${requestedTab ? "?filter=requested&status=open" : "?status=open"}`}>
                    <span className="db-task-status"><TaskStatusLabel value={task.status} plain /></span>
                    <span className="db-task-title"><strong>{task.title}</strong>
                      {late > 0 && <span className="task-late"><TriangleAlert size={14} aria-hidden="true" />지연 {late}일</span>}</span>
                    <span className="db-task-priority"><TaskPriorityLabel value={task.priority} /></span>
                    <span className="db-task-person">
                      <i className="db-avatar" data-color={other?.avatar} aria-hidden="true">{other?.name.slice(0, 1) ?? "·"}</i>
                      <span>{other?.name ?? "직원"} <span className="db-role">{requestedTab ? "담당" : "요청"}</span></span>
                    </span>
                    <span className={late > 0 ? "db-task-due db-late" : "db-task-due"}>
                      <time dateTime={task.dueDate} aria-label={`마감일 ${task.dueDate}`}>{dueLabel(task.dueDate, today)}</time>
                    </span>
                    <ChevronRight className="db-task-arrow" size={18} aria-hidden="true" />
                  </a>
                );
              })}
              {rows.length > HOME_ROWS && <p className="db-more-note">외 {rows.length - HOME_ROWS}건은 전체 보기에서 확인할 수 있습니다.</p>}
            </div>
          ) : <p className="db-empty">{requestedTab ? "요청한 업무 중 진행 중인 건이 없습니다." : "내 담당 업무를 모두 마쳤습니다."}</p>}
        </Card>

        <Card title="오늘 일정" href="#calendar" more="캘린더" className="db-schedule">
          {activity.todayEvents.length ? (
            <ul className="db-event-list">
              {activity.todayEvents.map(event => (
                <li key={event.id}>
                  <a className="db-event" href={`#calendar/${encodeURIComponent(event.id)}?from=home`} data-scope={event.scope}>
                    <span className="db-event-time"><time dateTime={event.startAt}>{timeRange(event.startAt, event.endAt)}</time></span>
                    <strong>{event.title}</strong>
                    <small>{[scopeName[event.scope] + " 일정", event.location].filter(Boolean).join(" · ")}</small>
                  </a>
                </li>
              ))}
            </ul>
          ) : <p className="db-empty">오늘 예정된 일정이 없습니다.</p>}
        </Card>

        <Card title="최근 메시지" count={counts.unread} href="#messenger" more="메신저 열기" className="db-messages">
          {threads.length ? (
            <ul className="db-message-list">
              {threads.map(({ conversation, latest, unread }) => {
                const author = person(latest.authorId);
                const direct = conversation.kind === "dm";
                const sent = new Date(latest.createdAt);
                const body = latest.body || latest.attachments[0]?.name || "첨부파일";
                return (
                  <li key={conversation.id}>
                    <a className="db-message" href={`#messenger/${encodeURIComponent(conversation.id)}?message=${encodeURIComponent(latest.id)}`}>
                      {direct
                        ? <span className="db-avatar db-avatar-large" data-color={person(conversation.peerId ?? "")?.avatar} aria-hidden="true">{conversation.title.slice(0, 1)}</span>
                        : <span className="db-channel" aria-hidden="true"><Hash size={18} /></span>}
                      <span className="db-message-text">
                        <strong>{conversation.title}</strong>
                        <span className="db-message-snippet">{latest.authorId === current?.id ? `나: ${body}` : direct || !author ? body : `${author.name}: ${body}`}</span>
                      </span>
                      <span className="db-message-aside">
                        <time dateTime={latest.createdAt} title={koreanDate.format(sent)}>
                          {seoulDate(sent) === today ? clockTime.format(sent) : compactDate(sent)}
                        </time>
                        {unread > 0 && <span className="db-unread"><span aria-hidden="true">{unread > 99 ? "99+" : unread}</span><span className="sr-only">읽지 않음 {unread}개</span></span>}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : <p className="db-empty">최근 메시지가 없습니다.</p>}
        </Card>

        <Card title="전사 공지" href="#notices" more="전체 보기" className="db-notices">
          {activity.notices.length ? (
            <ul className="db-notice-list">
              {activity.notices.slice(0, 3).map(notice => {
                const Icon = notice.pinned ? Pin : FileText;
                return (
                  <li key={notice.id}>
                    <a className="db-notice" href={`#notices/${encodeURIComponent(notice.id)}`}>
                      <span className="db-notice-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.8} /></span>
                      <span className="db-notice-text">
                        <span className="db-notice-title">
                          {notice.pinned && <span className="db-pin" title="중요 공지 고정">중요</span>}
                          <strong>{notice.title}</strong>
                        </span>
                        <span className="db-notice-body">{notice.body}</span>
                        <small>{person(notice.authorId)?.name ?? "직원"} · <time dateTime={notice.createdAt}>{compactDate(new Date(notice.createdAt))}</time></small>
                      </span>
                      <ChevronRight className="db-task-arrow" size={18} aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : <p className="db-empty">등록된 전사 공지가 없습니다.</p>}
        </Card>
      </div>
    </div>
  );
}
