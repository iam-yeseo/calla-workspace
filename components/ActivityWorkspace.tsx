"use client";

import type { ReactNode } from "react";
import {
  ArrowLeft, ArrowUpRight, CalendarDays, ChevronRight, CircleDot,
  ClipboardList, MapPin, MessageSquare, Pin, ShieldCheck,
} from "lucide-react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import "./activity-workspace.css";

type Page = "tasks" | "calendar" | "notices";
type ActivityProps = { workspace: WorkspaceSnapshot; page: Page; itemId?: string; params: URLSearchParams };
const titles: Record<Page, string> = { tasks: "업무", calendar: "캘린더", notices: "전사 공지사항" };
const day = new Intl.DateTimeFormat("ko-KR", {timeZone:"Asia/Seoul", month:"long", day:"numeric", weekday:"short"});
const time = new Intl.DateTimeFormat("ko-KR", {timeZone:"Asia/Seoul", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
const scopeLabels = { personal:"개인", department:"부서", company:"전사" };

function employeeName(workspace: WorkspaceSnapshot, id: string) {
  return workspace.employees.find(person => person.id === id)?.name ?? "직원";
}

export function Unavailable({back = "#home", label = "홈으로 이동"}: {back?:string; label?:string}) {
  return <section className="ws-denied">
    <ShieldCheck size={32} /><h1>이 화면을 열 수 없습니다</h1>
    <p>현재 계정으로 이용할 수 있는 목록에서 다시 선택해 주세요.</p>
    <a className="ws-back-home" href={back}>{label}<ChevronRight size={16}/></a>
  </section>;
}

function Back({page}: {page: Page}) {
  return <a className="act-back" href={"#"+page}><ArrowLeft size={15}/>{titles[page]} 목록</a>;
}

function Empty({children}: {children: ReactNode}) {
  return <p className="act-empty">{children}</p>;
}

function TaskPage({workspace, itemId, params}: Omit<ActivityProps,"page">) {
  const {tasks} = workspace.activity;
  const actorId = workspace.current!.id;
  if (itemId) {
    const task = tasks.find(item => item.id === itemId);
    if (!task) return <Unavailable back="#tasks" label="업무 목록으로" />;
    const department = workspace.departments.find(dept => dept.id === task.assignedDepartmentId);
    return <section className="act">
      <Back page="tasks" /><h1>{task.title}</h1>
      <div className="act-detail">
        <div className="act-status-line"><strong className="act-pill">{task.status}</strong>{task.overdue && <span className="act-late">지연</span>}</div>
        <dl className="act-facts">
          <div><dt>담당자</dt><dd>{employeeName(workspace,task.assigneeId)}</dd></div>
          <div><dt>요청자</dt><dd>{employeeName(workspace,task.requesterId)}</dd></div>
          <div><dt>배정 부서</dt><dd>{department?.name ?? "미지정"}</dd></div>
          <div><dt>마감일</dt><dd>{task.dueDate}</dd></div>
          <div><dt>우선순위</dt><dd>{task.priority}</dd></div>
          <div><dt>진행률</dt><dd>{task.progress}%</dd></div>
          <div><dt>업무 ID</dt><dd>{task.id}</dd></div>
          <div><dt>생성일</dt><dd>{day.format(new Date(task.createdAt))}</dd></div>
        </dl>
        <h2>업무 내용</h2><p className="act-body">{task.body}</p>
        {task.source && <a className="act-source" href={`#messenger/${task.source.conversationId}?message=${task.source.messageId}`}><MessageSquare size={16}/>원본 메시지 열기<ArrowUpRight size={14}/></a>}
      </div>
    </section>;
  }
  const employeeId = params.get("employee");
  const person = employeeId ? workspace.employees.find(employee => employee.id === employeeId) : null;
  if (employeeId && !person) return <Unavailable back="#tasks" label="업무 목록으로" />;
  const filter = params.get("filter") ?? "assigned";
  const rows = tasks.filter(task => {
    if (person) return [task.requesterId, task.assigneeId].includes(person.id);
    if (filter === "requested") return task.requesterId === actorId;
    if (filter === "progress") return task.assigneeId === actorId && task.status === "진행 중";
    if (filter === "all") return true;
    return task.assigneeId === actorId;
  });
  return <section className="act"><h1>업무</h1>
    {person ? <p className="act-context">{person.name}님과 관련된 업무</p> :
      <nav aria-label="업무 목록 선택" className="act-tabs">
        {Object.entries({assigned:"내게 배정된 업무", requested:"내가 요청한 업무", progress:"진행 중", all:"전체"}).map(([value,label])=>
          <a key={value} href={"#tasks?filter="+value} aria-current={filter===value?"page":undefined}>{label}</a>)}
      </nav>}
    <div className="act-list">
      {rows.map(task=><a key={task.id} href={"#tasks/"+task.id} className="act-row">
        <span className="act-icon"><ClipboardList size={19}/></span>
        <span className="act-row-main"><strong>{task.title}</strong><small>{employeeName(workspace,task.assigneeId)} · {task.dueDate} 마감</small></span>
        <span className="act-pill">{task.status}</span><ChevronRight size={15}/></a>)}
      {!rows.length && <Empty>표시할 업무가 없습니다.</Empty>}
    </div></section>;
}

function EventPage({workspace,itemId}: Omit<ActivityProps,"page"|"params">) {
  const {events} = workspace.activity;
  if (itemId) {
    const event = events.find(row=>row.id===itemId);
    if(!event) return <Unavailable back="#calendar" label="캘린더 목록으로"/>;
    return <section className="act"><Back page="calendar"/><h1>{event.title}</h1><div className="act-detail">
      <span className="act-pill">{scopeLabels[event.scope]} 일정</span>
      <p className="act-info"><CalendarDays size={17}/>{day.format(new Date(event.startAt))} {time.format(new Date(event.startAt))} – {day.format(new Date(event.endAt))} {time.format(new Date(event.endAt))}</p>
      {event.location && <p className="act-info"><MapPin size={17}/>{event.location}</p>}
      <p className="act-body">{event.description}</p></div></section>;
  }
  return <section className="act"><h1>캘린더</h1><div className="act-group"><h2>일정 목록</h2>
    <div className="act-list">{events.map(event=><a className="act-row" href={"#calendar/"+event.id} key={event.id}>
      <span className="act-icon"><CalendarDays size={19}/></span><span className="act-row-main"><strong>{event.title}</strong><small>{day.format(new Date(event.startAt))} · {time.format(new Date(event.startAt))}</small></span>
      <span className="act-pill">{scopeLabels[event.scope]}</span><ChevronRight size={15}/></a>)}
      {!events.length && <Empty>등록된 일정이 없습니다.</Empty>}</div></div></section>;
}

function NoticePage({workspace,itemId}: Omit<ActivityProps,"page"|"params">) {
  const {notices} = workspace.activity;
  if (itemId) {
    const note = notices.find(row=>row.id===itemId);
    if(!note) return <Unavailable back="#notices" label="공지 목록으로"/>;
    return <section className="act"><Back page="notices"/><h1>{note.title}</h1>
      <p className="act-context">{employeeName(workspace,note.authorId)} · {day.format(new Date(note.createdAt))}</p>
      <article className="act-detail">{note.pinned && <p className="act-info"><Pin size={15}/>중요 공지</p>}
        <p className="act-body">{note.body}</p></article></section>;
  }
  return <section className="act"><h1>전사 공지사항</h1><div className="act-list">
    {notices.map(note=><a className="act-row" key={note.id} href={"#notices/"+note.id}>
      <span className="act-icon">{note.pinned?<Pin size={17}/>:<CircleDot size={17}/>}</span><span className="act-row-main"><strong>{note.title}</strong><small>{employeeName(workspace,note.authorId)} · {day.format(new Date(note.createdAt))}</small></span>
      {note.pinned && <span className="act-pill">중요</span>}<ChevronRight size={15}/></a>)}
    {!notices.length && <Empty>등록된 공지가 없습니다.</Empty>}</div></section>;
}

export function ActivityWorkspace({page,...props}: ActivityProps) {
  switch(page) {
    case "tasks": return <TaskPage {...props}/>;
    case "calendar": return <EventPage {...props}/>;
    case "notices": return <NoticePage {...props}/>;
  }
}
