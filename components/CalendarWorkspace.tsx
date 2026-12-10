"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, List, X } from "lucide-react";
import { seoulDate, type VisibleEvent } from "../lib/activity";
import { calendarDayEvents, calendarMonthDays, isCalendarDate, offsetCalendarDay, shiftCalendarMonth } from "../lib/calendar";
import type { WorkspaceSnapshot } from "../lib/workspace";
import type { Clock } from "../lib/time-format";
import { Unavailable } from "./ActivityWorkspace";
import { useClock } from "./ClockContext";
import "./calendar-workspace.css";

type Scope = VisibleEvent["scope"];
const scopeLabels = { personal:"개인 일정", department:"부서 일정", company:"전사 일정" } satisfies Record<Scope,string>;
const scopes:Scope[] = ["personal","department","company"];
const weekdays = ["일","월","화","수","목","금","토"];
const fullDay = new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"long",day:"numeric",weekday:"long"});
const agendaDay = new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",month:"long",day:"numeric",weekday:"long"});
const monthLabel = new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",year:"numeric",month:"long"});

interface View {
  day: string;
  types: Scope[];
}

function readView(params:URLSearchParams, fallbackDay:string): View {
  const date = params.get("date");
  const types = params.get("types");
  return {day:isCalendarDate(date) ? date : fallbackDay, types:types===null ? scopes : scopes.filter(scope=>types.split(",").includes(scope))};
}

function calendarHref(view:View, eventId?:string) {
  const params = new URLSearchParams({date:view.day});
  if (view.types.length!==scopes.length) params.set("types",view.types.join(",") || "none");
  return "#calendar" + (eventId ? "/" + encodeURIComponent(eventId) : "") + "?" + params;
}

function dateObject(day:string) {
  return new Date(day+"T12:00:00+09:00");
}

function dayTime(event:VisibleEvent, day:string, clock:Clock) {
  const start = new Date(event.startAt), end = new Date(event.endAt);
  const startDay = seoulDate(start), endDay = seoulDate(end);
  if (startDay < day && endDay > day) return "하루 동안";
  if (startDay < day) return clock.time(end)+"까지";
  if (endDay > day) return clock.time(start)+"부터";
  return clock.range(start,end);
}

function EventDetail({event, day, back, fromHome}: {event:VisibleEvent;day:string;back:string;fromHome:boolean}) {
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  const clock = useClock();
  const start = new Date(event.startAt), end = new Date(event.endAt);
  const backLabel = fromHome ? "홈으로 돌아가기" : "캘린더로 돌아가기";
  useEffect(()=>{
    const frame = requestAnimationFrame(()=>{
      title.current?.focus({preventScroll:true});
      // 본문이 좁아 패널이 달력 아래에 놓인 경우, 열린 상세가 화면 밖에 남지 않게 패널 머리글까지 내린다.
      const section = panel.current, board = section?.previousElementSibling;
      if (section && board instanceof HTMLElement && board.offsetHeight > 0
        && section.offsetTop >= board.offsetTop + board.offsetHeight) section.scrollIntoView({block:"start"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[event.id]);
  return <section className="cl-panel cl-detail" aria-label="일정 상세" ref={panel}>
    <header className="cl-panel-head">
      <a className="cl-panel-back" href={back} aria-label={backLabel} title={backLabel}><ArrowLeft size={22} aria-hidden="true"/></a>
      <div><strong>일정 상세</strong><small>{agendaDay.format(dateObject(day))}</small></div>
      <a className="cl-panel-close" href={back} aria-label={backLabel} title={backLabel}><X size={20} aria-hidden="true"/></a>
    </header>
    <div className="cl-detail-body">
      <div className="cl-detail-scope" data-scope={event.scope}><span aria-hidden="true"/>{scopeLabels[event.scope]}</div>
      <h2 tabIndex={-1} ref={title}>{event.title}</h2>
      <dl className="cl-facts">
        <div><dt>일시</dt><dd>
          <time dateTime={event.startAt}>{fullDay.format(start)} {clock.time(start)}</time>
          <span> – </span><time dateTime={event.endAt}>{seoulDate(start)!==seoulDate(end) && fullDay.format(end)+" "}{clock.time(end)}</time>
        </dd></div>
        <div><dt>장소</dt><dd>{event.location || "미정"}</dd></div>
      </dl>
      <h3>일정 내용</h3><p className="cl-description">{event.description || "등록된 내용이 없습니다."}</p>
    </div>
  </section>;
}

export function CalendarWorkspace({workspace,itemId,params}: {workspace:WorkspaceSnapshot;itemId?:string;params:URLSearchParams}) {
  const { events } = workspace.activity;
  const clock = useClock();
  const current = workspace.current;
  const today = seoulDate(new Date());
  const event = itemId ? events.find(row=>row.id===itemId) : undefined;
  const fallback = event ? seoulDate(new Date(event.startAt)) : today;
  const [pendingHash,setPendingHash] = useState("");
  const immediate = pendingHash && typeof window !== "undefined" && window.location.hash === pendingHash;
  const view = readView(immediate ? new URLSearchParams(pendingHash.split("?")[1]) : params,fallback);
  const grid = useRef<HTMLTableElement>(null);
  const agenda = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef<"day"|"agenda"|null>(null);
  const previousScroll = useRef<number|null>(null);
  const lastLink = useRef<{source:string;eventId:string;scroll:number}|null>(null);
  const lastDetail = useRef<string|undefined>(itemId);
  const returnRef = useRef<HTMLDivElement>(null);
  const keyboardHint = useId();
  const query = params.toString();
  // 날짜를 옮긴 직후, 주소 변경이 화면에 반영되기 전에 원래 주소로 되돌아오면 다시 그릴 계기가 없다.
  // 주소가 먼저 그려 둔 날짜와 달라지면 그 날짜를 버리고 주소대로 다시 그린다.
  useEffect(()=>{
    if (!pendingHash) return;
    const settle=()=>{ if (window.location.hash!==pendingHash) setPendingHash(""); };
    window.addEventListener("hashchange",settle);
    return ()=>window.removeEventListener("hashchange",settle);
  },[pendingHash]);
  useEffect(()=>{
    if (itemId) { lastDetail.current=itemId; return; }
    const previous = lastDetail.current;
    lastDetail.current=undefined;
    const choice = pendingFocus.current;
    pendingFocus.current=null;
    const scrollTop=previousScroll.current;
    previousScroll.current=null;
    if (!previous && !choice && scrollTop===null) return;
    const frame = requestAnimationFrame(()=>{
      if (previous && lastLink.current?.eventId === previous) {
        const link = Array.from(returnRef.current?.querySelectorAll<HTMLAnchorElement>("a[data-cl-origin]") ?? [])
          .find(el=>el.dataset.clOrigin===lastLink.current?.source && el.clientWidth>0);
        if (link) {
          link.focus({preventScroll:true});
          window.scrollTo(0,lastLink.current.scroll);
          return;
        }
      }
      if (choice==="agenda") { agenda.current?.focus(); return; }
      if (scrollTop!==null) window.scrollTo(0,scrollTop);
      if (!choice && !previous) return;
      const selected = grid.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      selected?.focus({preventScroll:true});
      if (selected && choice==="day") selected.scrollIntoView({block:"nearest"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[itemId,query]);

  const month=view.day.slice(0,7);
  // 달이 바뀌면 달력이 넘어가는 방향으로 짧게 들어온다. 키보드로 날짜를 옮길 때는 움직이지 않는다.
  const shownMonth = useRef(month);
  const byKeyboard = useRef(false);
  useLayoutEffect(() => {
    const before = shownMonth.current;
    const keyboard = byKeyboard.current;
    shownMonth.current = month;
    byKeyboard.current = false;
    const body = grid.current;
    if (before === month || keyboard || !body || typeof body.animate !== "function") return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    body.animate([{ opacity: 0, transform: still ? "none" : `translateX(${month > before ? 12 : -12}px)` }, { opacity: 1, transform: "none" }],
      { duration: still ? 150 : 220, easing: "cubic-bezier(.23,1,.32,1)" });
  }, [month]);
  if (!current) return null;
  if (itemId && !event) return <Unavailable back="#calendar" label="캘린더로 돌아가기"/>;
  const fromHome=Boolean(event) && params.get("from")==="home";

  const selectedDate=dateObject(view.day);
  const visible=events.filter(row=>view.types.includes(row.scope));
  const days=calendarMonthDays(view.day);
  const dates=new Map(days.map(day=>[day, calendarDayEvents(visible, day)]));
  const daily=dates.get(view.day) ?? [];
  const monthHasEvents=days.some(day=>day.startsWith(month) && dates.get(day)!.length>0);

  function latestView() {
    const hash=window.location.hash;
    // 날짜 없이 일정 링크로 들어온 경우에도 화면에 보이는 날짜(그 일정의 날짜)를 기준으로 옮긴다.
    return readView(new URLSearchParams(hash.split("?")[1] ?? ""),fallback);
  }
  function selectDay(day:string, focus:"day"|"agenda"|null = null) {
    if (!isCalendarDate(day)) return;
    const href=calendarHref({...latestView(),day});
    if (window.location.hash===href) {
      if (focus==="agenda") agenda.current?.focus();
      return;
    }
    pendingFocus.current=focus;
    previousScroll.current=window.scrollY;
    window.location.hash=href;
    setPendingHash(href);
  }
  function toggle(scope:Scope) {
    const latest=latestView();
    const types=scopes.filter(value=>value===scope ? !latest.types.includes(value) : latest.types.includes(value));
    const href=calendarHref({...latest,types});
    previousScroll.current=window.scrollY;
    window.location.hash=href;
    setPendingHash(href);
  }
  function dayKeys(key:KeyboardEvent<HTMLButtonElement>,day:string) {
    let next:string;
    const weekday=new Date(day+"T00:00:00Z").getUTCDay();
    switch(key.key) {
      case "ArrowLeft": next=offsetCalendarDay(day,-1);break;
      case "ArrowRight": next=offsetCalendarDay(day,1);break;
      case "ArrowUp": next=offsetCalendarDay(day,-7);break;
      case "ArrowDown": next=offsetCalendarDay(day,7);break;
      case "Home": next=offsetCalendarDay(day,-weekday);break;
      case "End": next=offsetCalendarDay(day,6-weekday);break;
      case "PageUp": next=shiftCalendarMonth(day,-1);break;
      case "PageDown": next=shiftCalendarMonth(day,1);break;
      default:return;
    }
    key.preventDefault();byKeyboard.current=true;selectDay(next,"day");
  }
  function remember(source:string,id:string) {
    lastLink.current={source,eventId:id,scroll:window.scrollY};
  }

  return <div className="cl-page"><div className="cl-workspace" ref={returnRef} data-open={Boolean(event)}>
    <h1 className="sr-only">캘린더</h1>
    <div className="cl-board">
    <div className="cl-tools">
      <div className="cl-month-tools">
        <h2 aria-live="polite">{monthLabel.format(selectedDate)}</h2>
        <button type="button" className="cl-icon" aria-label="이전 달" onClick={()=>selectDay(shiftCalendarMonth(latestView().day,-1))}><ChevronLeft size={18}/></button>
        <button type="button" className="cl-icon" aria-label="다음 달" onClick={()=>selectDay(shiftCalendarMonth(latestView().day,1))}><ChevronRight size={18}/></button>
        <button type="button" className="cl-today" onClick={()=>selectDay(today)}>오늘</button>
      </div>
      <div className="cl-filters" role="group" aria-label="일정 유형">
        {scopes.map(scope=><label key={scope} data-scope={scope} data-on={view.types.includes(scope)}>
          <input type="checkbox" checked={view.types.includes(scope)} onChange={()=>toggle(scope)} />
          <span className="cl-check" aria-hidden="true">{view.types.includes(scope) && <Check size={11} strokeWidth={3}/>}</span>
          {scopeLabels[scope]}
        </label>)}
      </div>
    </div>
    <div className="cl-layout">
      <div className="cl-month">
        <p id={keyboardHint} className="cl-sr">방향키로 날짜를 이동하고 Page Up과 Page Down으로 월을 바꿀 수 있습니다.</p>
        <div className="cl-grid-frame">
          <table ref={grid} className="cl-grid" aria-label={monthLabel.format(selectedDate)+" 월간 캘린더"} aria-describedby={keyboardHint}>
            <thead><tr>{weekdays.map((weekday,i)=><th key={weekday} scope="col" data-weekday={i}>{weekday}</th>)}</tr></thead>
            <tbody>{Array.from({length:days.length/7},(_,week)=><tr key={days[week*7]}>
              {days.slice(week*7,week*7+7).map((day,dow)=>{
                if (!isCalendarDate(day)) return <td aria-hidden="true" key={day}/>;
                const items=dates.get(day)!;
                const selected=day===view.day;
                return <td key={day} data-outside={!day.startsWith(month)} data-selected={selected} data-today={day===today} data-weekday={dow}>
                  <button className="cl-day" type="button"
                    aria-pressed={selected} aria-current={day===today ? "date" : undefined} tabIndex={selected?0:-1}
                    onKeyDown={e=>dayKeys(e,day)} onClick={()=>selectDay(day)}>
                    <span className="sr-only">{fullDay.format(dateObject(day))+", 일정 "+items.length+"개"}</span>
                    <span className="cl-number" aria-hidden="true">{Number(day.slice(-2))}</span>
                    {day===today && <span className="cl-today-word" aria-hidden="true">오늘</span>}
                    <span className="cl-day-dots" aria-hidden="true">{scopes.filter(scope=>items.some(item=>item.scope===scope)).map(scope=><i key={scope} data-scope={scope}/>)}{items.length>0 && <small>{items.length}개</small>}</span>
                  </button>
                  <div className="cl-events">
                    {items.slice(0,2).map(item=>{
                      const source=day+"-"+item.id;
                      return <a key={item.id} data-scope={item.scope} data-cl-origin={source} href={calendarHref({...view,day},item.id)}
                        tabIndex={selected?0:-1} title={item.title} aria-label={item.title+" · "+scopeLabels[item.scope]}
                        onClick={()=>remember(source,item.id)}>{item.title}</a>;
                    })}
                    {items.length>2 && <button className="cl-more" type="button" tabIndex={selected?0:-1}
                      aria-label={`+${items.length-2}개 더 보기, ${day} 일정 전체`} onClick={()=>selectDay(day,"agenda")}>+{items.length-2}개 더 보기</button>}
                  </div>
                </td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
        {!monthHasEvents && <p role="status" className="cl-month-empty">{view.types.length ? "이 달에 표시할 일정이 없습니다." : "표시할 일정 유형을 선택하세요."}</p>}
      </div>
    </div>
    </div>
    {event ? <EventDetail event={event} day={view.day} back={fromHome ? "#home" : calendarHref(view)} fromHome={fromHome}/>
    : <section className="cl-panel cl-agenda" aria-label="선택한 날짜 일정">
      <header className="cl-panel-head">
        <div><h2 ref={agenda} tabIndex={-1}>{agendaDay.format(selectedDate)}</h2>
          <small>선택한 날짜{view.day===today && " · 오늘"} · <span>일정 {daily.length}개</span></small></div>
      </header>
      {daily.length ? <ul className="cl-agenda-list">{daily.map(item=><li key={item.id}>
        <a data-cl-origin={"agenda-"+item.id} data-scope={item.scope} href={calendarHref(view,item.id)}
          onClick={()=>remember("agenda-"+item.id,item.id)}>
          <small className="cl-agenda-time">{dayTime(item,view.day,clock)}</small>
          <strong>{item.title}</strong>
          <span className="cl-agenda-meta"><i aria-hidden="true"/>{scopeLabels[item.scope]}{item.location && " · "+item.location}</span>
        </a>
      </li>)}</ul> : <div className="cl-agenda-empty"><List size={20} aria-hidden="true"/><p>{view.types.length ? "선택한 날짜에 일정이 없습니다." : "선택한 일정 유형이 없습니다."}</p></div>}
    </section>}
  </div></div>;
}
