"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, MessageSquareText, Send } from "lucide-react";
import { createTask, type Employee, type WorkspaceSnapshot } from "../lib/workspace";
import { newRecordId } from "../lib/admin-policy";
import { TASK_PRIORITIES, type TaskPriority } from "../lib/task-types";
import { Unavailable } from "./ActivityWorkspace";
import "./task-request.css";

type Source = { conversationId: string; messageId: string };

export function TaskRequestForm({ workspace, params }: { workspace: WorkspaceSnapshot; params: URLSearchParams }) {
  const conversationId = params.get("conversation");
  const messageId = params.get("message");
  const employeeId = params.get("employee");
  const initialEmployee = workspace.employees.find(employee => employee.id === employeeId);
  let source: Source | undefined;
  if (conversationId !== null || messageId !== null) {
    const message = workspace.activity.messages.find(row =>
      row.id === messageId && row.conversationId === conversationId && !row.deletedAt);
    if (!message) return <Unavailable back="#messenger" label="대화 목록으로" />;
    source = { conversationId: message.conversationId, messageId: message.id };
  }
  if (employeeId !== null && (!initialEmployee?.active || !initialEmployee.departmentId)) {
    return <Unavailable back="#directory" label="직원 목록으로" />;
  }
  const back = params.get("back");
  let returnUrl = back?.startsWith("#tasks?") ? back : "#tasks";
  if (initialEmployee) returnUrl = "#directory/" + encodeURIComponent(initialEmployee.id);
  if (source) returnUrl = "#messenger/" + encodeURIComponent(source.conversationId) + "?message=" + encodeURIComponent(source.messageId);
  return <RequestEditor workspace={workspace} initialEmployee={initialEmployee} source={source} returnUrl={returnUrl} />;
}

function RequestEditor({ workspace, initialEmployee, source, returnUrl }: {
  workspace: WorkspaceSnapshot;
  initialEmployee?: Employee;
  source?: Source;
  returnUrl: string;
}) {
  const actor = workspace.current!;
  const [departmentId, setDepartmentId] = useState(initialEmployee?.departmentId ?? "");
  const [assigneeId, setAssigneeId] = useState(initialEmployee?.id ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("보통");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdId, setCreatedId] = useState("");
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const requestId = useRef("");
  const submittedFrom = useRef("");
  const candidates = workspace.employees.filter(person => person.active && person.departmentId === departmentId);
  const selected = candidates.find(person => person.id === assigneeId);
  const saved = createdId && workspace.activity.tasks.some(task => task.id === createdId);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (saved && window.location.hash === submittedFrom.current) {
      window.location.replace("#tasks/" + encodeURIComponent(createdId) + "?filter=requested");
    }
  }, [saved, createdId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    if (!title.trim() || !departmentId || !selected || !dueDate) {
      setError("업무 제목, 담당 부서와 담당자, 마감일을 확인해 주세요.");
      return;
    }
    setError("");
    locked.current = true;
    submittedFrom.current = window.location.hash;
    setBusy(true);
    try {
      requestId.current ||= newRecordId("task-request");
      const id = await createTask(actor.id, {
        requestId: requestId.current, title: title.trim(), body: body.trim(), assignedDepartmentId: departmentId,
        assigneeId: selected.id, dueDate, priority, source,
      });
      setCreatedId(id);
    } catch (cause) {
      locked.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "업무를 저장하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  const originLabel = source ? "대화로 돌아가기" : initialEmployee ? "직원 프로필로" : "업무 목록으로";
  return <section className="request-page">
    <a className="request-back" href={returnUrl}><ArrowLeft size={15} />{originLabel}</a>
    <header className="request-heading"><h1 ref={heading} tabIndex={-1}>업무 요청 작성</h1>
      <span>요청자 <strong>{actor.name}</strong></span>
    </header>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend className="request-sr">요청할 업무</legend>
        {source && <div className="request-source">
          <MessageSquareText size={18} aria-hidden="true" />
          <div><a href={returnUrl}>원본 메시지 열기<ArrowUpRight size={14} /></a>
            <p>담당자에게 공유할 내용은 아래에 직접 작성해 주세요.</p></div>
        </div>}
        <label className="request-field">업무 제목<input required value={title} onChange={e => setTitle(e.target.value)} placeholder="요청할 업무를 입력하세요" /></label>
        <label className="request-field">공유할 내용<textarea value={body} onChange={e => setBody(e.target.value)} rows={4} placeholder="필요한 작업과 확인할 사항을 적어주세요" /></label>
        <div className="request-fields">
          <label className="request-field">담당 부서<select required value={departmentId} onChange={e => {
            setDepartmentId(e.target.value); setAssigneeId("");
          }}><option value="">부서 선택</option>{workspace.departments.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}</select></label>
          <label className="request-field">담당자<select required value={selected?.id ?? ""} disabled={!departmentId || !candidates.length} onChange={e => setAssigneeId(e.target.value)}>
            <option value="">{!departmentId ? "부서를 먼저 선택하세요" : !candidates.length ? "배정 가능한 직원 없음" : "직원 선택"}</option>
            {candidates.map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
          <label className="request-field">마감일<input type="date" required value={dueDate} onChange={e => setDueDate(e.target.value)} /></label>
          <label className="request-field">우선순위<select value={priority} onChange={e => setPriority(e.target.value as TaskPriority)}>
            {TASK_PRIORITIES.map(value => <option key={value}>{value}</option>)}</select></label>
        </div>
      </fieldset>
      {error && <p role="alert" className="request-error">{error}</p>}
      <div className="request-actions">
        <a href={returnUrl} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault(); }}>
          {source ? "취소하고 대화로 돌아가기" : "취소"}
        </a>
        <button type="submit" disabled={busy}><Send size={16} />{busy ? "저장 중…" : "업무 요청 보내기"}</button>
      </div>
    </form>
  </section>;
}
