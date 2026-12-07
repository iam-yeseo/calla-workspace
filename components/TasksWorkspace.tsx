"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, BookOpenText, CheckCheck, CheckCircle2,
  ChevronsUp, Circle, CircleDot, CircleEllipsis, ClipboardList, FilterX, MessageSquare,
  Minus, Plus, RotateCcw, TriangleAlert, X,
} from "lucide-react";
import { seoulDate, type TaskPriority, type TaskStatus, type VisibleTask } from "../lib/activity";
import { TASK_PRIORITIES as priorities, TASK_STATUSES as statuses } from "../lib/task-types";
import { loadWorkspace, updateTaskProgress, type WorkspaceSnapshot } from "../lib/workspace";
import { Unavailable } from "./ActivityWorkspace";
import "./tasks-workspace.css";

const scopes = { assigned: "내게 배정된 업무", requested: "내가 요청한 업무", all: "관련 업무 전체" };
type Scope = keyof typeof scopes;
type Due = "" | "today" | "week" | "late" | "on";
type Filters = { scope: Scope; employee: string; status: string; priority: string; due: Due; date: string };

const shortDay = new Intl.DateTimeFormat("ko-KR", { timeZone:"Asia/Seoul", month:"numeric", day:"numeric" });
const fullDay = new Intl.DateTimeFormat("ko-KR", { timeZone:"Asia/Seoul", year:"numeric", month:"long", day:"numeric" });

function readFilters(params: URLSearchParams, fallbackScope: Scope): Filters {
  const filter = params.get("filter");
  const employee = params.get("employee") ?? "";
  const status = params.get("status") as TaskStatus | null;
  const priority = params.get("priority") as TaskPriority | null;
  const due = params.get("due") as Due;
  const scope = filter === "progress" || filter === "assigned" ? "assigned" :
    filter === "requested" || filter === "all" ? filter : employee ? "all" : fallbackScope;
  return {
    scope, employee,
    status: status && statuses.includes(status) ? status : filter === "progress" ? "진행 중" : "",
    priority: priority && priorities.includes(priority) ? priority : "",
    due: ["today","week","late","on"].includes(due) ? due : "",
    date: params.get("date") ?? "",
  };
}

function listHref(filters: Filters, id?: string) {
  const query = new URLSearchParams();
  if (filters.scope !== "assigned" || filters.employee) query.set("filter", filters.scope);
  if (filters.employee) query.set("employee", filters.employee);
  if (filters.status) query.set("status", filters.status);
  if (filters.priority) query.set("priority", filters.priority);
  if (filters.due) query.set("due", filters.due);
  if (filters.due === "on" && filters.date) query.set("date", filters.date);
  const base = "#tasks" + (id ? "/" + encodeURIComponent(id) : "");
  return query.size ? base + "?" + query : base;
}

function taskStatus(status: TaskStatus) {
  const Icon = { "대기":Circle, "진행 중":CircleDot, "검토":CircleEllipsis, "완료":CheckCircle2 }[status];
  return <span className="tk-status" data-status={status}><Icon size={13} aria-hidden="true"/>{status}</span>;
}

function taskPriority(priority: TaskPriority) {
  const Icon = { "낮음":ArrowDown, "보통":Minus, "높음":ArrowUp, "긴급":ChevronsUp }[priority];
  return <span className="tk-priority" data-priority={priority}><Icon size={13} aria-hidden="true"/>{priority}</span>;
}

function ProgressBar({value}: {value:number}) {
  return <span className="tk-meter"><span className="tk-meter-track" aria-hidden="true"><i style={{width:value+"%"}}/></span><span>{value}%</span></span>;
}

type ProgressSnapshot = Pick<VisibleTask,"status"|"progress"|"updatedAt">;
type ProgressDraft = { status:TaskStatus; progress:string; base:string };

function ProgressEditor({task, actorId}: {task:VisibleTask; actorId:string}) {
  const [draft, setDraft] = useState<ProgressDraft | null>(null);
  const [recovered, setRecovered] = useState<ProgressSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [lostAccess, setLostAccess] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const latest = recovered && recovered.updatedAt > task.updatedAt ? recovered : task;
  const fields = draft ?? {status:latest.status,progress:String(latest.progress),base:latest.updatedAt};
  const fixed = fields.status === "대기" || fields.status === "완료";
  const conflict = Boolean(draft && draft.base !== latest.updatedAt);
  const modified = fields.status !== latest.status || fields.progress !== String(latest.progress);

  function change(status:TaskStatus, progress:string) {
    setDraft({...fields, status, progress:status==="완료" ? "100" : status==="대기" ? "0" : progress});
    setError(""); setSaved("");
  }
  async function save(event:FormEvent) {
    event.preventDefault();
    if (inFlight.current || !draft || conflict || lostAccess) return;
    const progress = Number(fields.progress);
    if (!fields.progress.trim() || !Number.isInteger(progress) || progress<0 || progress>100) {
      setError("진행률은 0~100 사이의 정수로 입력하세요.");
      return;
    }
    inFlight.current = true; setBusy(true); setError(""); setSaved("");
    try {
      await updateTaskProgress(actorId,task.id,{status:fields.status,progress,expectedUpdatedAt:draft.base});
      if (mounted.current) { setDraft(null); setRecovered(null); setSaved("진행 상태를 저장했습니다."); }
    } catch (cause) {
      if (!mounted.current) return;
      setError(cause instanceof Error ? cause.message : "진행 상태를 저장하지 못했습니다. 다시 시도해 주세요.");
      try {
        const fresh = await loadWorkspace();
        if (!mounted.current) return;
        const current = fresh.current?.id === actorId && fresh.activity.tasks.find(row => row.id === task.id);
        if (current && current.assigneeId === actorId) setRecovered({status:current.status,progress:current.progress,updatedAt:current.updatedAt});
        else setLostAccess(true);
      } catch { /* 다음 저장 시 현재 계정과 버전을 다시 확인한다. */ }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  if (lostAccess) return <p role="alert" className="tk-error">현재 계정으로 이 업무를 수정할 수 없습니다.</p>;
  return <form className="tk-progress-form" aria-label="업무 진행 상태 변경" onSubmit={save} noValidate>
    <h3>진행 상태 변경</h3>
    <div className="tk-progress-fields">
      <label>업무 상태<select value={fields.status} disabled={busy} onChange={event=>change(event.target.value as TaskStatus,fields.progress)}>
        {statuses.map(status=><option key={status}>{status}</option>)}
      </select></label>
      <label>진행률 (%)<input type="number" inputMode="numeric" value={fields.progress} step={1} min={0} max={100}
        disabled={fixed || busy} onChange={event=>change(fields.status,event.target.value)}/></label>
    </div>
    {fixed && <p className="tk-form-hint">{fields.status === "완료" ? "완료 시 진행률은 100%로 저장됩니다." : "대기 상태의 진행률은 0%입니다."}</p>}
    {error && <p role="alert" className="tk-error">{error}</p>}
    {conflict && !busy && <div className="tk-conflict" role="status">
      <p>다른 변경 사항이 있습니다. 현재 저장값은 {latest.status} · {latest.progress}%입니다.</p>
      <button type="button" onClick={()=>{setDraft({...fields,base:latest.updatedAt});setError("");}}>최신값 확인하고 계속 편집</button>
    </div>}
    {saved && !draft && <p role="status" className="tk-success"><CheckCheck size={15}/>{saved}</p>}
    <button className="tk-save" type="submit" disabled={busy || conflict || !modified}>{busy ? "저장 중…" : "진행 상태 저장"}</button>
  </form>;
}

function Detail({workspace, task, back, onBack}: {workspace:WorkspaceSnapshot; task:VisibleTask; back:string; onBack:()=>void}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => title.current?.focus({preventScroll:true}));
    return () => cancelAnimationFrame(frame);
  }, [task.id]);
  const people = workspace.employees;
  const assignee = people.find(person=>person.id===task.assigneeId);
  const requester = people.find(person=>person.id===task.requesterId);
  const department = workspace.departments.find(item=>item.id===task.assignedDepartmentId);
  return <section className="tk-detail" aria-label="업무 상세">
    <div className="tk-detail-head">
      <span><ClipboardList size={16} aria-hidden="true"/>업무 상세</span>
      <a href={back} onClick={onBack} aria-label="업무 목록으로" title="업무 목록으로"><X className="tk-close-icon" size={18}/><ArrowLeft className="tk-mobile-back" size={18}/></a>
    </div>
    <div className="tk-detail-body">
      <div className="tk-detail-badges">{taskStatus(task.status)}{task.overdue && <span className="tk-overdue"><TriangleAlert size={12}/>지연</span>}</div>
      <h1 ref={title} tabIndex={-1}>{task.title}</h1>
      <dl className="tk-facts">
        <div><dt>담당자</dt><dd>{assignee?.name ?? "직원"}</dd></div>
        <div><dt>담당 부서</dt><dd>{department?.name ?? "미지정"}</dd></div>
        <div><dt>요청자</dt><dd>{requester?.name ?? "직원"}</dd></div>
        <div><dt>마감일</dt><dd><time dateTime={task.dueDate}>{task.dueDate}</time></dd></div>
        <div><dt>우선순위</dt><dd>{taskPriority(task.priority)}</dd></div>
        <div><dt>진행률</dt><dd><ProgressBar value={task.progress}/></dd></div>
        <div><dt>생성일</dt><dd><time dateTime={task.createdAt}>{fullDay.format(new Date(task.createdAt))}</time></dd></div>
        <div><dt>업무 ID</dt><dd className="tk-task-id">{task.id}</dd></div>
      </dl>
      <h3>업무 내용</h3><p className="tk-task-body">{task.body || "등록된 상세 내용이 없습니다."}</p>
      {task.source && <a className="tk-source" href={"#messenger/"+encodeURIComponent(task.source.conversationId)+"?message="+encodeURIComponent(task.source.messageId)}>
        <MessageSquare size={16} aria-hidden="true"/>원본 메시지 열기<ArrowUpRight size={15} aria-hidden="true"/>
      </a>}
      {workspace.current?.id === task.assigneeId && <ProgressEditor key={task.id} task={task} actorId={workspace.current.id}/>}
    </div>
  </section>;
}

export function TasksWorkspace({workspace,itemId,params}: {workspace:WorkspaceSnapshot;itemId?:string;params:URLSearchParams}) {
  const returnPoint = useRef<{actorId:string; href:string; origin:string; taskId:string; top:number | null} | null>(null);
  const list = useRef<HTMLElement>(null);
  const actorId = workspace.current?.id;
  useEffect(() => {
    const point = returnPoint.current;
    if (itemId || !point || point.actorId !== actorId) return;
    returnPoint.current = null;
    if (window.location.hash !== point.href && window.location.hash !== point.origin) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(list.current?.querySelectorAll<HTMLAnchorElement>("[data-task-id]") ?? [])
        .find(link => link.dataset.taskId === point.taskId);
      (row ?? list.current)?.focus({preventScroll:true});
      if (point.top !== null) window.scrollTo(0, point.top);
      if (row) {
        const bounds = row.getBoundingClientRect();
        const viewportBottom = window.innerHeight - (document.querySelector(".ws-mobile-nav")?.getBoundingClientRect().height ?? 0);
        if (bounds.top < 0 || bounds.bottom > viewportBottom) row.scrollIntoView({block:"center"});
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [itemId,actorId]);
  const actor = workspace.current;
  if (!actor) return null;
  const tasks = workspace.activity.tasks;
  const selected = itemId ? tasks.find(task=>task.id===itemId) : undefined;
  const employeeId = params.get("employee") ?? "";
  const employee = workspace.employees.find(person=>person.id===employeeId);
  if ((itemId && !selected) || (employeeId && !employee)) return <Unavailable back="#tasks" label="업무 목록으로"/>;
  const fallbackScope = selected && selected.assigneeId !== actor.id ? "requested" : "assigned";
  const filters = readFilters(params, fallbackScope);
  const {scope} = filters;
  const clearFilters:Filters = {...filters,status:"",priority:"",due:"",date:""};
  const filtered = Boolean(filters.status || filters.priority || filters.due);
  const baseRows = employee ? tasks.filter(task=>task.requesterId===employee.id || task.assigneeId===employee.id) : tasks;
  const inScope = {
    assigned:baseRows.filter(task=>task.assigneeId===actor.id),
    requested:baseRows.filter(task=>task.requesterId===actor.id),
    all:baseRows,
  };
  const today = seoulDate(new Date());
  const lastDay = new Date(Date.parse(today+"T00:00:00Z")+6*86_400_000).toISOString().slice(0,10);
  const rows = inScope[scope].filter(task=>{
    if ((filters.status && filters.status!==task.status) || (filters.priority && filters.priority!==task.priority)) return false;
    switch (filters.due) {
      case "today":return task.dueDate===today;
      case "week":return task.dueDate>=today && task.dueDate<=lastDay;
      case "late":return task.overdue;
      case "on":return task.dueDate===filters.date;
      default:return true;
    }
  });
  const back = listHref(filters);
  function setFilter(patch:Partial<Filters>) {
    // 탭을 바꾼 직후에도 다음 입력이 최신 주소의 필터를 이어받는다.
    const [, query = ""] = window.location.hash.split("?");
    const latest = readFilters(new URLSearchParams(query), fallbackScope);
    window.location.hash = listHref({...latest,...patch});
  }
  const Heading = selected ? "h2" : "h1";

  return <div className="tk-workspace" data-open={Boolean(selected)}>
    <header className="tk-page-header">
      <Heading className="tk-title">업무</Heading>
      <div className="tk-page-actions">
        <a className="tk-journal" href="#tasks/journal"><BookOpenText size={16} aria-hidden="true"/>업무일지</a>
        <a className="tk-new" href={"#tasks/new?"+new URLSearchParams({back})}><Plus size={17} aria-hidden="true"/>업무 요청</a>
      </div>
    </header>
    <div className="tk-columns">
      <section className="tk-list-side" ref={list} tabIndex={-1} aria-label="업무 목록">
        <nav className="tk-scopes" aria-label="업무 목록 선택">
          {(Object.keys(scopes) as Scope[]).map(value=><a key={value} href={listHref({...filters,scope:value})}
            aria-current={scope===value?"page":undefined} aria-label={scopes[value]}>
            {scopes[value]}<span aria-hidden="true">{inScope[value].length}</span>
          </a>)}
        </nav>
        {employee && <div className="tk-person-filter"><span>{employee.name} 관련 업무</span>
          <a href={listHref({...filters,employee:""})} aria-label="직원 필터 해제"><X size={14}/></a></div>}
        <div className="tk-filters">
          <select aria-label="상태 필터" value={filters.status} onChange={event=>setFilter({status:event.target.value})}>
            <option value="">전체 상태</option>{statuses.map(status=><option key={status}>{status}</option>)}
          </select>
          <select aria-label="우선순위 필터" value={filters.priority} onChange={event=>setFilter({priority:event.target.value})}>
            <option value="">전체 우선순위</option>{priorities.map(priority=><option key={priority}>{priority}</option>)}
          </select>
          <select aria-label="마감일 필터" value={filters.due} onChange={event=>setFilter({due:event.target.value as Due,date:""})}>
            <option value="">전체 마감일</option><option value="today">오늘 마감</option><option value="week">7일 이내</option>
            <option value="late">지연</option><option value="on">날짜 지정</option>
          </select>
          {filters.due==="on" && <input aria-label="마감 날짜" type="date" value={filters.date} onChange={event=>setFilter({date:event.target.value})}/>}
          {filtered && <a className="tk-clear" href={listHref(clearFilters)} aria-label="필터 초기화" title="필터 초기화"><RotateCcw size={14}/>초기화</a>}
        </div>
        <p className="tk-result-count" role="status">업무 {rows.length}건</p>
        {rows.length ? <div className="tk-table">
          <div className="tk-table-head" aria-hidden="true"><span>업무명</span><span>담당자</span><span>상태</span><span>우선순위</span><span>마감일</span><span>진행률</span></div>
          {rows.map(task=>{
            const owner=workspace.employees.find(person=>person.id===task.assigneeId);
            const department=workspace.departments.find(item=>item.id===task.assignedDepartmentId);
            return <a className="tk-row" href={listHref(filters,task.id)} key={task.id} data-task-id={task.id}
              aria-current={task.id===selected?.id?"page":undefined} onClick={event=>{
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                  returnPoint.current = {actorId:actor.id,href:back,origin:window.location.hash,taskId:task.id,top:window.scrollY};
                }
              }}>
              <span className="tk-row-title"><strong>{task.title}</strong><small>{department?.name ?? "소속 미지정"}</small></span>
              <span className="tk-owner"><i data-color={owner?.avatar} aria-hidden="true">{owner?.name.slice(0,1) ?? "·"}</i>{owner?.name ?? "직원"}</span>
              <span className="tk-row-status">{taskStatus(task.status)}</span>
              <span className="tk-row-priority">{taskPriority(task.priority)}</span>
              <span className="tk-row-due">{task.overdue && <span className="tk-overdue">지연</span>}
                <time dateTime={task.dueDate} title={task.dueDate}>{shortDay.format(new Date(task.dueDate+"T00:00:00+09:00"))}</time></span>
              <span className="tk-row-progress"><ProgressBar value={task.progress}/></span>
            </a>;
          })}
        </div> : <div className="tk-empty"><FilterX size={25} aria-hidden="true"/>
          <p>{filtered ? "조건에 맞는 업무가 없습니다." : "표시할 업무가 없습니다."}</p>
          {filtered && <a href={listHref(clearFilters)}>필터 해제</a>}
        </div>}
      </section>
      {selected && <Detail key={selected.id} workspace={workspace} task={selected} back={back} onBack={()=>{
        if (returnPoint.current?.taskId !== selected.id) {
          returnPoint.current = {actorId:actor.id,href:back,origin:back,taskId:selected.id,top:null};
        }
      }}/>}
    </div>
  </div>;
}
