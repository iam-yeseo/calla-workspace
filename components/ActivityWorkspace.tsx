"use client";

import type { ReactNode } from "react";
import {
  ArrowLeft, CalendarDays, ChevronRight, CircleDot, MapPin, Pin, ShieldCheck,
} from "lucide-react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import "./activity-workspace.css";

type Page = "calendar" | "notices";
type ActivityProps = { workspace: WorkspaceSnapshot; page: Page; itemId?: string };
const titles: Record<Page, string> = { calendar: "캘린더", notices: "전사 공지사항" };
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

function EventPage({workspace,itemId}: Omit<ActivityProps,"page">) {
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

function NoticePage({workspace,itemId}: Omit<ActivityProps,"page">) {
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
    case "calendar": return <EventPage {...props}/>;
    case "notices": return <NoticePage {...props}/>;
  }
}
