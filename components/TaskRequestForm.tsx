"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, MessageSquareText, Plus, Send, X } from "lucide-react";
import { createTask, type Employee, type WorkspaceSnapshot } from "../lib/workspace";
import { newRecordId } from "../lib/admin-policy";
import { CHECKLIST_MAX_ITEMS, CHECKLIST_TEXT_MAX, TASK_PRIORITIES, type TaskPriority } from "../lib/task-types";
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
      row.id === messageId && row.conversationId === conversationId && !row.deletedAt && !row.system);
    if (!message) return <Unavailable back="#messenger" label="대화 목록으로" />;
    source = { conversationId: message.conversationId, messageId: message.id };
  }
  if (employeeId !== null && (!initialEmployee?.active || !initialEmployee.departmentId)) {
    return <Unavailable back="#directory" label="직원 목록으로" />;
  }
  const back = params.get("back");
  // 홈(탭 포함)과 업무 목록·상세(필터 포함)에서 온 경우에만 그 주소로 돌아간다.
  let returnUrl = back && /^#(home|tasks)(?![\w-])/.test(back) && !/^#tasks\/(new|journal)(?![\w-])/.test(back) ? back : "#tasks";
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
  const [checklist, setChecklist] = useState<{ id: string; text: string }[]>([]);
  const [checkDraft, setCheckDraft] = useState("");
  const [checkHint, setCheckHint] = useState("");
  const checkInput = useRef<HTMLInputElement>(null);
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

  function addCheckItem() {
    const text = checkDraft.trim();
    if (!text) { checkInput.current?.focus(); return; }
    if (checklist.length >= CHECKLIST_MAX_ITEMS) { setCheckHint(`체크 항목은 ${CHECKLIST_MAX_ITEMS}개까지 등록할 수 있습니다.`); return; }
    setChecklist([...checklist, { id: newRecordId("draft"), text }]);
    setCheckDraft(""); setCheckHint(`‘${text}’ 항목을 추가했습니다.`);
    checkInput.current?.focus();
  }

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
        // 입력란에 적고 추가하지 않은 글도 항목으로 함께 보낸다.
        checklist: [...checklist.map(item => item.text), checkDraft].filter(text => text.trim()),
      });
      setCreatedId(id);
    } catch (cause) {
      locked.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "업무를 저장하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  const originLabel = source ? "대화로 돌아가기" : initialEmployee ? "직원 프로필로" : returnUrl.startsWith("#home") ? "홈으로" : /^#tasks\/[^?]/.test(returnUrl) ? "업무 상세로" : "업무 목록으로";
  return <section className="request-page">
    <a className="request-back" href={returnUrl}><ArrowLeft size={15} />{originLabel}</a>
    <div className="request-card">
    <header className="request-heading"><h1 ref={heading} tabIndex={-1}>업무 요청 작성</h1>
      <span>요청자 <i className="request-avatar" data-color={actor.avatar} aria-hidden="true">{actor.name.slice(0, 1)}</i><strong>{actor.name}</strong></span>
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
        <div className="request-checklist" role="group" aria-labelledby="request-checklist-label">
          <p className="request-label" id="request-checklist-label">체크리스트 (선택)</p>
          <p className="request-help" id="request-checklist-help">담당자가 수행할 항목을 미리 적어 둘 수 있습니다. 비워 두어도 요청할 수 있고, 요청한 뒤에는 담당자가 항목을 관리합니다.</p>
          {checklist.length > 0 && <ul>
            {checklist.map(item => <li key={item.id}><span>{item.text}</span>
              <button type="button" aria-label={`‘${item.text}’ 항목 빼기`} title="항목 빼기" onClick={() => {
                setChecklist(checklist.filter(row => row.id !== item.id)); setCheckHint(`‘${item.text}’ 항목을 뺐습니다.`);
                checkInput.current?.focus();
              }}><X size={18} aria-hidden="true" /></button></li>)}
          </ul>}
          <div className="request-check-add">
            <input ref={checkInput} aria-label="추가할 체크 항목" aria-describedby="request-checklist-help" placeholder="예: 수량 확인"
              value={checkDraft} maxLength={CHECKLIST_TEXT_MAX} onChange={e => { setCheckDraft(e.target.value); setCheckHint(""); }}
              onKeyDown={e => {
                // 한글 조합 중 Enter는 글자 확정에 쓴다. 조합이 끝난 Enter는 요청을 보내지 않고 항목만 추가한다.
                if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addCheckItem(); }
              }} />
            <button type="button" onClick={addCheckItem}><Plus size={18} aria-hidden="true" />항목 추가</button>
          </div>
          <p className="request-help" role="status">{checkHint}</p>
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
    </div>
  </section>;
}
