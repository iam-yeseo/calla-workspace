"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowLeft, ArrowUpRight, BookOpenText, Check, CheckCheck, ChevronRight, Circle, CircleCheck,
  FilterX, MessageSquare, Pencil, Plus, RotateCcw, Trash2, TriangleAlert, X,
} from "lucide-react";
import { seoulDate, sortTasksByDue, type TaskPriority, type TaskStatus, type VisibleTask } from "../lib/activity";
import { newRecordId } from "../lib/admin-policy";
import {
  CHECKLIST_MAX_ITEMS, CHECKLIST_TEXT_MAX, TASK_PRIORITIES as priorities, TASK_STATUSES as statuses,
  checklistProgress, type ChecklistChange, type ChecklistItem,
} from "../lib/task-types";
import { isStorageFailure, loadWorkspace, refreshWorkspace, updateTaskChecklist, updateTaskStatus, type WorkspaceSnapshot } from "../lib/workspace";
import { Unavailable } from "./ActivityWorkspace";
import { TaskPriorityLabel, TaskProgress, TaskStatusLabel, dueLabel, overdueDays } from "./TaskLabels";
import "./tasks-workspace.css";

const scopes = { assigned: "내게 배정된 업무", requested: "내가 요청한 업무", all: "관련 업무 전체" };
/** 좁은 화면의 탭 이름. 읽어 주는 긴 이름에 그대로 들어 있는 말만 쓴다. */
const shortScopes = { assigned: "배정된 업무", requested: "요청한 업무", all: "전체" } satisfies Record<keyof typeof scopes, string>;
type Scope = keyof typeof scopes;
type Due = "" | "today" | "week" | "late" | "on";
/** status의 "open"은 완료를 뺀 미완료 업무 전체다. 홈의 '내 미완료 업무'가 이 필터로 연다. */
type Filters = { scope: Scope; employee: string; status: string; priority: string; due: Due; date: string };

const fullDay = new Intl.DateTimeFormat("ko-KR", { timeZone:"Asia/Seoul", month:"long", day:"numeric", weekday:"short" });

function readFilters(params: URLSearchParams, fallbackScope: Scope): Filters {
  const filter = params.get("filter");
  const employee = params.get("employee") ?? "";
  const status = params.get("status");
  const priority = params.get("priority") as TaskPriority | null;
  const due = params.get("due") as Due;
  const scope = filter === "progress" || filter === "assigned" ? "assigned" :
    filter === "requested" || filter === "all" ? filter : employee ? "all" : fallbackScope;
  return {
    scope, employee,
    status: status === "open" || statuses.includes(status as TaskStatus) ? status! : filter === "progress" ? "진행 중" : "",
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

function longDay(date: string) {
  const parts = fullDay.formatToParts(new Date(date + "T00:00:00+09:00"));
  const part = (type: string) => parts.find(row => row.type === type)?.value ?? "";
  return `${parseInt(part("month"), 10)}월 ${parseInt(part("day"), 10)}일 (${part("weekday")})`;
}

/** 목록과 상세가 같은 문장으로 진행률을 읽게 한다. */
function progressSummary(task: Pick<VisibleTask, "checklist" | "progress" | "legacyProgress">) {
  if (task.legacyProgress !== null) return `이전 진행률 ${task.legacyProgress}%`;
  const total = task.checklist.length;
  if (!total) return "체크 항목 없음 · 0%";
  return `${total}개 중 ${task.checklist.filter(item => item.done).length}개 완료 · ${task.progress}%`;
}

function applyChange(items: readonly ChecklistItem[], change: ChecklistChange): ChecklistItem[] {
  if (change.type === "add") return items.some(item => item.id === change.itemId) ? [...items] : [...items, { id: change.itemId, text: change.text, done: false }];
  if (change.type === "remove") return items.filter(item => item.id !== change.itemId);
  return items.map(item => item.id !== change.itemId ? item
    : change.type === "toggle" ? { ...item, done: change.done } : { ...item, text: change.text });
}

function ReadOnlyChecklist({ items }: { items: readonly ChecklistItem[] }) {
  return <>
    {items.length ? <ul className="tk-checklist tk-checklist-read">
      {items.map(item => <li key={item.id} data-done={item.done}>
        {item.done ? <CircleCheck size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
        <span className="sr-only">{item.done ? "완료: " : "미완료: "}</span><span className="tk-check-text">{item.text}</span>
      </li>)}
    </ul> : <p className="tk-check-empty">등록된 체크 항목이 없습니다.</p>}
    <p className="tk-note">체크리스트는 담당자가 관리합니다. 요청자는 진행 상황만 볼 수 있습니다.</p>
  </>;
}

/**
 * 담당자용 체크리스트. 체크·추가·수정·삭제는 한 건씩 바로 저장한다. 저장에 실패하면 입력한 글과 선택을
 * 화면에 남기고, 같은 변경을 다시 보낼 수 있게 한다(항목 ID가 같아 재시도해도 한 건만 남는다).
 */
function ChecklistEditor({ task, actorId, onChange }: {
  task: VisibleTask; actorId: string; onChange: (items: ChecklistItem[] | null) => void;
}) {
  const [pending, setPending] = useState<{ change: ChecklistChange; base: string; saving: boolean } | null>(null);
  const [failed, setFailed] = useState<ChecklistChange | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  // base는 수정을 시작할 때 보던 문구다. 다른 창에서 같은 항목이 바뀌면 덮어쓰기 전에 알린다.
  const [editing, setEditing] = useState<{ id: string; text: string; base: string } | null>(null);
  const [announce, setAnnounce] = useState("");
  // 이 창에서 직원이 확인한 항목별 문구. 다른 창에서 문구가 바뀐 항목은 삭제하기 전에 최신 문구를 한 번 보여 준다.
  const [known, setKnown] = useState<Record<string, string>>(() => Object.fromEntries(task.checklist.map(item => [item.id, item.text])));
  // 삭제 확인을 연 항목과 그때 보여 준 문구. seen은 그때 이 창이 조회해 둔 문구로, 조회 결과가 달라지면 안내를 최신 문구로 바꾼다.
  const [removing, setRemoving] = useState<{ id: string; text: string; seen: string; again: boolean } | null>(null);
  const fresh = task.checklist.filter(item => !(item.id in known));
  if (fresh.length) setKnown({ ...known, ...Object.fromEntries(fresh.map(item => [item.id, item.text])) });
  const acknowledge = (item: Pick<ChecklistItem, "id" | "text">) => setKnown(now => ({ ...now, [item.id]: item.text }));
  const busy = useRef(false);
  const mounted = useRef(true);
  const addInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // 저장한 변경이 조회 결과에 반영될 때까지 화면에 먼저 적용해 체크가 되돌아가 보이지 않게 한다.
  const overlay = pending && pending.base === task.updatedAt ? pending.change : null;
  const items = overlay ? applyChange(task.checklist, overlay) : task.checklist;
  const itemsKey = JSON.stringify(items);
  useEffect(() => { onChange(overlay ? JSON.parse(itemsKey) as ChecklistItem[] : null); }, [overlay, itemsKey, onChange]);
  // 확인을 띄운 사이 문구가 또 바뀌면 새 문구를 보여 주고 다시 확인받는다. 다른 창에서 지워졌다면 확인을 닫는다.
  const removingItem = removing ? items.find(item => item.id === removing.id) : undefined;
  if (removing && !removingItem) setRemoving(null);
  else if (removing && removingItem && removingItem.text !== removing.seen) {
    setRemoving({ id: removing.id, text: removingItem.text, seen: removingItem.text, again: removing.again || removingItem.text !== removing.text });
  }
  const removeGuard = usePressGuard(removing ? removing.id + "\n" + removing.text : "");

  async function run(change: ChecklistChange): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    const base = task.updatedAt;
    setPending({ change, base, saving: true }); setFailed(null); setError(""); setAnnounce("");
    try {
      await updateTaskChecklist(actorId, task.id, change);
      if (mounted.current && change.type === "edit") acknowledge({ id: change.itemId, text: change.text });
      if (mounted.current) setPending({ change, base, saving: false });
      if (mounted.current) setAnnounce({ add: "체크 항목을 추가했습니다.", toggle: "체크 상태를 저장했습니다.", edit: "체크 항목을 수정했습니다.", remove: "체크 항목을 삭제했습니다." }[change.type]);
      return true;
    } catch (cause) {
      if (mounted.current) {
        setPending(null); setFailed(change);
        setError(cause instanceof Error ? cause.message : "체크리스트를 저장하지 못했습니다. 다시 시도해 주세요.");
        // 저장된 내용을 보고 거절한 경우에는 다른 창의 변경 알림을 놓쳤을 수 있으므로 최신 내용을 다시 읽는다.
        // 저장소 자체가 실패한 경우에는 다시 읽지 않는다. 입력과 안내를 그대로 두고 ‘다시 시도’로 복구한다.
        if (!isStorageFailure(cause)) refreshWorkspace();
      }
      return false;
    } finally {
      busy.current = false;
    }
  }
  const draftId = useRef("");
  async function add() {
    const text = draft.trim();
    if (!text) { setError("추가할 항목의 내용을 입력해 주세요."); setFailed(null); addInput.current?.focus(); return; }
    // 같은 입력을 다시 보낼 때는 같은 ID를 써서 한 건만 만들어지게 한다. 글을 고치면 새 항목으로 본다.
    const itemId = draftId.current ||= newRecordId("check");
    if (await run({ type: "add", itemId, text }) && mounted.current) {
      // 저장하는 사이 이어서 적은 글은 지우지 않는다.
      if (draftId.current === itemId) { draftId.current = ""; setDraft(""); }
      addInput.current?.focus();
    }
  }
  // 충돌은 내가 저장 중인 변경이 아니라 저장된 문구와 비교한다.
  const savedItem = editing ? task.checklist.find(item => item.id === editing.id) : undefined;
  const editConflict = Boolean(editing && savedItem && savedItem.text !== editing.base && savedItem.text !== editing.text.trim());
  async function saveEdit() {
    if (!editing || editConflict) return;
    const text = editing.text.trim();
    if (!text) { setError("체크 항목의 내용을 입력해 주세요."); setFailed(null); return; }
    const sent = editing;
    if (await run({ type: "edit", itemId: sent.id, text, expectedText: sent.base }) && mounted.current) {
      setEditing(now => now === sent ? null : now);
    }
  }
  /** 다른 창에서 문구가 바뀐 항목은 바로 지우지 않고 최신 문구를 보여 준 뒤 확인받는다. */
  function askRemove(id: string, text: string, seen: string) {
    setRemoving({ id, text, seen, again: false }); setError(""); setFailed(null);
  }
  function requestRemove(item: ChecklistItem) {
    if (item.id in known && known[item.id] !== item.text) { askRemove(item.id, item.text, item.text); return; }
    void run({ type: "remove", itemId: item.id, expectedText: item.text });
  }
  /** 삭제는 확인에 보여 준 그 문구로만 보낸다. 그 사이 또 바뀌었다면 저장 단계에서 거절된다. */
  function closeRemove(remove: boolean) {
    if (!removing) return;
    const { id, text } = removing;
    setRemoving(null); acknowledge({ id, text });
    if (remove) void run({ type: "remove", itemId: id, expectedText: text });
    else requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(id)}"]`)?.focus());
  }
  /**
   * 거절된 삭제를 다시 시도할 때는 화면에 남아 있는 문구가 아니라 저장된 최신 문구를 읽는다.
   * 변경 알림을 놓친 창에서도 바뀐 문구를 보여 주고 삭제 여부를 확인받는다.
   */
  async function retryRemove(itemId: string) {
    const shown = items.find(row => row.id === itemId);
    let latest: Pick<ChecklistItem, "id" | "text"> | undefined = shown;
    try {
      const fresh = await loadWorkspace();
      const saved = fresh.current?.id === actorId ? fresh.activity.tasks.find(row => row.id === task.id) : undefined;
      latest = saved?.checklist.find(row => row.id === itemId);
      refreshWorkspace();
    } catch { /* 읽지 못하면 화면의 문구로 보낸다. 저장 단계에서 한 번 더 확인한다. */ }
    if (!mounted.current) return;
    // 그 사이 다른 창에서 지워졌다면 더 할 일이 없다.
    if (!latest) { setFailed(null); setError(""); return; }
    if (itemId in known && known[itemId] !== latest.text) askRemove(itemId, latest.text, shown?.text ?? latest.text);
    else void run({ type: "remove", itemId, expectedText: latest.text });
  }
  /** 다시 시도는 실패한 뒤 고친 글을 버리지 않도록 지금 입력란에 있는 내용으로 보낸다. */
  function retry() {
    if (!failed) return;
    if (failed.type === "add") void add();
    else if (failed.type === "edit" && editing?.id === failed.itemId) void saveEdit();
    else if (failed.type === "remove") void retryRemove(failed.itemId);
    else void run(failed);
  }
  const waiting = Boolean(pending?.saving);
  const full = items.length >= CHECKLIST_MAX_ITEMS;
  return <div className="tk-check-editor">
    {items.length ? <ul className="tk-checklist" ref={list}>
      {items.map(item => editing?.id === item.id
        ? <li key={item.id} className="tk-check-editing"><form className="tk-check-edit" onSubmit={event => { event.preventDefault(); void saveEdit(); }} aria-label="체크 항목 수정">
            <input autoFocus aria-label="체크 항목 내용" value={editing.text} maxLength={CHECKLIST_TEXT_MAX} disabled={waiting}
              onChange={event => setEditing({ ...editing, text: event.target.value })}
              onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setEditing(null); setError(""); setFailed(null); } }} />
            <button type="submit" className="tk-check-save" disabled={waiting || editConflict}>저장</button>
            <button type="button" className="tk-check-cancel" onClick={() => { setEditing(null); setError(""); setFailed(null); }}>취소</button>
          </form>
          {editConflict && <div className="tk-conflict" role="status">
            <p>다른 창에서 이 항목이 ‘{savedItem?.text}’(으)로 수정되었습니다.</p>
            <button type="button" onClick={() => { setEditing({ ...editing, base: savedItem?.text ?? editing.base }); if (savedItem) acknowledge(savedItem); setError(""); setFailed(null); }}>최신 내용 확인하고 계속 수정</button>
          </div>}</li>
        : <li key={item.id} data-done={item.done} className={removing?.id === item.id ? "tk-check-confirming" : undefined}>
            <label className="tk-check">
              <input type="checkbox" checked={item.done} disabled={waiting}
                onChange={event => { void run({ type: "toggle", itemId: item.id, done: event.target.checked }); }} />
              <span className="tk-check-box" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              <span className="tk-check-text">{item.text}</span>
            </label>
            <button type="button" className="tk-check-icon" aria-label={`‘${item.text}’ 수정`} title="수정" disabled={waiting}
              onClick={() => { setEditing({ id: item.id, text: item.text, base: item.text }); acknowledge(item); setRemoving(null); setError(""); setFailed(null); }}><Pencil size={18} aria-hidden="true" /></button>
            <button type="button" className="tk-check-icon" aria-label={`‘${item.text}’ 삭제`} title="삭제" disabled={waiting}
              data-remove={item.id} onClick={() => requestRemove(item)}><Trash2 size={18} aria-hidden="true" /></button>
            {removing?.id === item.id && <div className="tk-conflict" role="status">
              <p>{removing.again ? "확인하는 동안 다른 창에서 이 항목이 다시" : "다른 창에서 이 항목이"} ‘{removing.text}’(으)로 수정되었습니다. 이 항목을 삭제할까요?</p>
              <div className="tk-conflict-actions">
                <button type="button" autoFocus disabled={waiting} onPointerDown={removeGuard.onPointerDown} onKeyDown={removeGuard.onKeyDown} onBlur={removeGuard.onBlur}
                  onClick={() => { if (removeGuard.accept()) closeRemove(true); }}>최신 내용 확인하고 삭제</button>
                <button type="button" onClick={() => closeRemove(false)}>삭제 취소</button>
              </div>
            </div>}
          </li>)}
    </ul> : <p className="tk-check-empty">등록된 체크 항목이 없습니다.</p>}
    {editing && !savedItem && <div className="tk-conflict" role="status">
      <p>수정하던 항목이 다른 창에서 삭제되었습니다. 입력하던 내용: ‘{editing.text}’</p>
      <button type="button" onClick={() => { setEditing(null); setError(""); setFailed(null); }}>확인</button>
    </div>}
    <form className="tk-check-add" onSubmit={event => { event.preventDefault(); void add(); }} aria-label="체크 항목 추가" noValidate>
      <input ref={addInput} aria-label="추가할 체크 항목" placeholder="추가할 항목을 입력하세요" value={draft} maxLength={CHECKLIST_TEXT_MAX}
        disabled={full} onChange={event => { setDraft(event.target.value); draftId.current = ""; if (error && !failed) setError(""); }} />
      <button type="submit" disabled={full || waiting}><Plus size={18} aria-hidden="true" />추가</button>
    </form>
    {full && <p className="tk-note">체크 항목은 {CHECKLIST_MAX_ITEMS}개까지 등록할 수 있습니다.</p>}
    {error && <div className="tk-error tk-check-error" role="alert"><p>{error}</p>
      {failed && <button type="button" onClick={retry}>다시 시도</button>}</div>}
    <p className="sr-only" role="status">{announce}</p>
  </div>;
}

/**
 * 확인 버튼을 누르기 시작한 뒤 안내 내용이 바뀌면 그 누름은 이전 내용을 보고 한 것이므로 받지 않는다.
 * Space를 누른 채 다른 창의 변경이 반영된 경우가 여기에 걸린다. 길게 누른 Enter가 확인까지 이어지지도 않게 한다.
 */
function usePressGuard(shown: string) {
  const pressed = useRef<string | null>(null);
  return {
    onPointerDown: () => { pressed.current = shown; },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== " " && event.key !== "Enter") return;
      if (event.repeat) { if (event.key === "Enter") event.preventDefault(); return; }
      pressed.current = shown;
    },
    onBlur: () => { pressed.current = null; },
    /** 누르기 시작할 때 보던 내용이 지금 보이는 내용과 같을 때만 true다. 누름 없이 실행된 경우(보조 기술)는 지금 내용을 본 것으로 본다. */
    accept: () => { const from = pressed.current; pressed.current = null; return from === null || from === shown; },
  };
}

type StatusSnapshot = Pick<VisibleTask,"status"|"updatedAt"|"checklist"|"progress">;

/** 업무 상태는 체크리스트 진행률과 따로 담당자가 바꾼다. */
function StatusEditor({task, actorId}: {task:VisibleTask; actorId:string}) {
  const [draft, setDraft] = useState<{ status:TaskStatus; base:TaskStatus } | null>(null);
  const [recovered, setRecovered] = useState<StatusSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [lostAccess, setLostAccess] = useState(false);
  // 완료 확인을 열 때 보여 준 남은 개수·진행률. 확인하는 동안 값이 바뀌었는지 알린다.
  const [confirming, setConfirming] = useState<string | null>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLSelectElement>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const latest = recovered && recovered.updatedAt > task.updatedAt ? recovered : task;
  const status = draft?.status ?? latest.status;
  // 체크만 바뀐 경우는 충돌로 보지 않는다. 다른 곳에서 상태가 바뀌었을 때만 다시 확인받는다.
  const conflict = Boolean(draft && draft.base !== latest.status);
  const modified = status !== latest.status;
  // 체크하지 않은 항목을 두고 완료할 때는 남은 개수를 보여 주고 한 번 확인받는다. 항목이 없는 업무는 바로 완료한다.
  // 저장이 거절된 뒤 다시 읽은 값이 있으면 체크리스트와 진행률도 그 값으로 센다.
  const total = latest.checklist.length;
  const remaining = latest.checklist.filter(item => !item.done).length;
  const progress = latest.progress;
  const counted = `${total}/${remaining}/${progress}`;
  const needsConfirm = status === "완료" && latest.status !== "완료" && remaining > 0;
  const asking = confirming !== null && needsConfirm && !conflict;
  const confirmGuard = usePressGuard(counted);

  async function save(event:FormEvent | null, confirmed = false) {
    event?.preventDefault();
    if (inFlight.current || !draft || conflict || lostAccess) return;
    if (needsConfirm && !confirmed) { setConfirming(counted); setError(""); setSaved(""); return; }
    inFlight.current = true; setBusy(true); setError(""); setSaved(""); setConfirming(null);
    try {
      await updateTaskStatus(actorId,task.id,{status,expectedUpdatedAt:latest.updatedAt,...(needsConfirm ? {confirmedRemaining:remaining} : {})});
      if (mounted.current) {
        setDraft(null); setRecovered(null); setSaved("업무 상태를 저장했습니다.");
        // 확인 버튼은 저장과 함께 사라지므로 초점을 상태 선택으로 옮긴다.
        if (confirmed) requestAnimationFrame(() => field.current?.focus());
      }
    } catch (cause) {
      if (!mounted.current) return;
      setError(cause instanceof Error ? cause.message : "업무 상태를 저장하지 못했습니다. 다시 시도해 주세요.");
      try {
        const fresh = await loadWorkspace();
        if (!mounted.current) return;
        const current = fresh.current?.id === actorId && fresh.activity.tasks.find(row => row.id === task.id);
        // 상태뿐 아니라 체크리스트와 진행률도 다시 읽은 값으로 맞춘다. 변경 알림을 놓친 창이 이전 개수로 다시 확인받지 않게 한다.
        if (current && current.assigneeId === actorId) setRecovered({status:current.status,updatedAt:current.updatedAt,checklist:current.checklist,progress:current.progress});
        else setLostAccess(true);
        refreshWorkspace();
      } catch { /* 다음 저장 시 현재 계정과 버전을 다시 확인한다. */ }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  if (lostAccess) return <p role="alert" className="tk-error">현재 계정으로 이 업무를 수정할 수 없습니다.</p>;
  return <form className="tk-status-form" aria-label="업무 상태 변경" onSubmit={save} noValidate>
    <h3>업무 상태 변경</h3>
    <p className="tk-note">업무 상태는 체크리스트 진행률과 따로 관리합니다.</p>
    <div className="tk-status-fields">
      <label>업무 상태<select ref={field} value={status} disabled={busy} onChange={event=>{
        setDraft({status:event.target.value as TaskStatus,base:draft?.base ?? latest.status}); setError(""); setSaved(""); setConfirming(null);
      }}>
        {statuses.map(value=><option key={value}>{value}</option>)}
      </select></label>
      <button ref={submit} className="tk-save" type="submit" disabled={busy || conflict || !modified || asking}>{busy ? "저장 중…" : "상태 저장"}</button>
    </div>
    {asking && <div className="tk-conflict" role="group" aria-label="완료 확인">
      <p id="tk-complete-confirm" role="status">{confirming !== counted && "확인하는 동안 체크 항목이 바뀌었습니다. 남은 개수와 진행률을 다시 확인해 주세요. "}체크하지 않은 항목이 {total}개 중 {remaining}개 남아 있습니다. 남은 항목을 그대로 두고 업무를 완료할까요? 완료해도 진행률은 {progress}%로 남습니다.</p>
      <div className="tk-conflict-actions">
        <button type="button" autoFocus aria-describedby="tk-complete-confirm" onPointerDown={confirmGuard.onPointerDown} onKeyDown={confirmGuard.onKeyDown} onBlur={confirmGuard.onBlur}
          onClick={()=>{ if (confirmGuard.accept()) void save(null,true); }}>남은 항목 두고 완료</button>
        <button type="button" onClick={()=>{setConfirming(null); requestAnimationFrame(()=>submit.current?.focus());}}>취소</button>
      </div>
    </div>}
    {error && <p role="alert" className="tk-error">{error}</p>}
    {conflict && !busy && <div className="tk-conflict" role="status">
      <p>다른 변경 사항이 있습니다. 현재 저장된 상태는 {latest.status}입니다.</p>
      <button type="button" onClick={()=>{setDraft({status,base:latest.status});setError("");}}>최신값 확인하고 계속 편집</button>
    </div>}
    {saved && !draft && <p role="status" className="tk-success"><CheckCheck size={16}/>{saved}</p>}
  </form>;
}

function Person({ name, avatar }: { name?: string; avatar?: string }) {
  return <span className="tk-person"><i data-color={avatar} aria-hidden="true">{name?.slice(0,1) ?? "·"}</i>{name ?? "직원"}</span>;
}

function Detail({workspace, task, back, onBack}: {workspace:WorkspaceSnapshot; task:VisibleTask; back:string; onBack:()=>void}) {
  const title = useRef<HTMLHeadingElement>(null);
  const [live, setLive] = useState<ChecklistItem[] | null>(null);
  // 패널 틀은 업무를 바꿔도 남으므로, 새 업무는 패널 맨 위에서 시작한다.
  useLayoutEffect(() => {
    const panel = title.current?.closest(".tk-detail");
    if (panel) panel.scrollTop = 0;
  }, [task.id]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => title.current?.focus({preventScroll:true}));
    return () => cancelAnimationFrame(frame);
  }, [task.id]);
  const people = workspace.employees;
  const assignee = people.find(person=>person.id===task.assigneeId);
  const requester = people.find(person=>person.id===task.requesterId);
  const department = workspace.departments.find(item=>item.id===task.assignedDepartmentId);
  const mine = workspace.current?.id === task.assigneeId;
  // 저장 중인 체크도 진행률에 바로 반영해 막대와 문장이 체크리스트와 어긋나지 않게 한다.
  const shown = live ? { checklist: live, progress: checklistProgress(live), legacyProgress: null } : task;
  const legacy = shown.legacyProgress !== null;
  const complete = !legacy && shown.checklist.length > 0 && shown.progress === 100;
  return <>
    <div className="tk-detail-head">
      <a href={back} onClick={onBack} aria-label="업무 목록으로" title="업무 목록으로"><X className="tk-close-icon" size={20}/><ArrowLeft className="tk-mobile-back" size={22}/></a>
      <p><strong>업무 상세</strong><span className="tk-detail-sub">{mine ? `${requester?.name ?? "요청자"} 요청` : `${assignee?.name ?? "담당자"} 담당`}</span></p>
    </div>
    <div className="tk-detail-body">
      <div className="tk-detail-badges"><TaskStatusLabel value={task.status}/>
        {task.overdue && <span className="task-late"><TriangleAlert size={14} aria-hidden="true"/>지연</span>}
        <TaskPriorityLabel value={task.priority}/></div>
      <h1 ref={title} tabIndex={-1}>{task.title}</h1>
      <p className="tk-task-body">{task.body || "등록된 상세 내용이 없습니다."}</p>
      {task.source && <a className="tk-source" href={"#messenger/"+encodeURIComponent(task.source.conversationId)+"?message="+encodeURIComponent(task.source.messageId)}>
        <MessageSquare size={18} aria-hidden="true"/>원본 메시지 열기<ArrowUpRight size={16} aria-hidden="true"/>
      </a>}
      <dl className="tk-facts">
        <div><dt>담당자</dt><dd><Person name={assignee?.name} avatar={assignee?.avatar}/></dd></div>
        <div><dt>요청자</dt><dd><Person name={requester?.name} avatar={requester?.avatar}/></dd></div>
        <div><dt>담당 부서</dt><dd>{department?.name ?? "미지정"}</dd></div>
        <div><dt>마감일</dt><dd><time dateTime={task.dueDate} title={task.dueDate}>{longDay(task.dueDate)}</time></dd></div>
        <div><dt>우선순위</dt><dd>{task.priority}</dd></div>
        <div><dt>생성일</dt><dd><time dateTime={task.createdAt}>{longDay(seoulDate(new Date(task.createdAt)))}</time></dd></div>
        <div className="tk-fact-wide"><dt>업무 ID</dt><dd className="tk-task-id">{task.id}</dd></div>
      </dl>
      <section className="tk-progress" aria-label="진행률">
        <h3>진행률</h3>
        <p className="tk-progress-summary">{progressSummary(shown)}</p>
        <TaskProgress value={shown.progress} legacy={legacy} wide />
        {legacy && <p className="tk-note">{mine
          ? "체크리스트를 쓰기 전에 직접 입력한 값입니다. 체크 항목을 추가하면 그때부터 체크리스트 기준으로 계산합니다."
          : "체크리스트를 쓰기 전에 담당자가 직접 입력한 값입니다."}</p>}
        {complete && mine && task.status !== "완료" && <p className="tk-note">모든 항목을 완료했습니다. 업무 상태는 아래에서 직접 바꿉니다.</p>}
      </section>
      <section className="tk-checklist-section" aria-label="체크리스트">
        <h3>체크리스트</h3>
        {mine ? <ChecklistEditor key={task.id} task={task} actorId={task.assigneeId} onChange={setLive} />
          : <ReadOnlyChecklist items={task.checklist} />}
      </section>
      {mine && <StatusEditor key={task.id} task={task} actorId={task.assigneeId}/>}
    </div>
  </>;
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
        const nav = document.querySelector(".ws-mobile-nav")?.getBoundingClientRect();
        const viewportBottom = window.innerHeight - (nav?.height ?? 0);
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
  // 기본 순서: 기한 지남 → 오늘 마감 → 이후 마감 → 완료 (서울 날짜 기준)
  const rows = sortTasksByDue(inScope[scope].filter(task=>{
    if (filters.status === "open" ? task.status === "완료" : filters.status && filters.status!==task.status) return false;
    if (filters.priority && filters.priority!==task.priority) return false;
    switch (filters.due) {
      case "today":return task.dueDate===today;
      case "week":return task.dueDate>=today && task.dueDate<=lastDay;
      case "late":return task.overdue;
      case "on":return task.dueDate===filters.date;
      default:return true;
    }
  }), today);
  const back = listHref(filters);
  function setFilter(patch:Partial<Filters>) {
    // 탭을 바꾼 직후에도 다음 입력이 최신 주소의 필터를 이어받는다.
    const [, query = ""] = window.location.hash.split("?");
    const latest = readFilters(new URLSearchParams(query), fallbackScope);
    window.location.hash = listHref({...latest,...patch});
  }
  const Heading = selected ? "h2" : "h1";
  // '내게 배정된 업무'에서는 요청자를, 그 밖의 목록에서는 담당자를 보여 준다.
  const showRequester = scope === "assigned";

  return <div className="tk-workspace" data-open={Boolean(selected)}>
    <Heading className="sr-only">업무</Heading>
    <div className="tk-columns">
      <section className="tk-list-side" ref={list} tabIndex={-1} aria-label="업무 목록">
        <div className="tk-list-top">
          <nav className="tk-scopes" aria-label="업무 목록 선택">
            {(Object.keys(scopes) as Scope[]).map(value=><a key={value} href={listHref({...filters,scope:value})}
              aria-current={scope===value?"page":undefined} aria-label={`${scopes[value]} ${inScope[value].length}건`}>
              <span className="tk-scope-long">{scopes[value]}</span><span className="tk-scope-short">{shortScopes[value]}</span>{" "}
              <span className="tk-scope-count" data-count={inScope[value].length} aria-hidden="true" />
            </a>)}
          </nav>
          <div className="tk-page-actions">
            <a className="tk-journal" href="#tasks/journal"><BookOpenText size={18} aria-hidden="true"/>업무일지</a>
            <a className="tk-new" href={"#tasks/new?"+new URLSearchParams({back})}><Plus size={18} aria-hidden="true"/>업무 요청</a>
          </div>
        </div>
        {employee && <div className="tk-person-filter"><span>{employee.name} 관련 업무</span>
          <a href={listHref({...filters,employee:""})} aria-label="직원 필터 해제"><X size={16}/></a></div>}
        <div className="tk-filters">
          <select aria-label="상태 필터" value={filters.status} onChange={event=>setFilter({status:event.target.value})}>
            <option value="">전체 상태</option><option value="open">미완료</option>{statuses.map(status=><option key={status}>{status}</option>)}
          </select>
          <select aria-label="우선순위 필터" value={filters.priority} onChange={event=>setFilter({priority:event.target.value})}>
            <option value="">전체 우선순위</option>{priorities.map(priority=><option key={priority}>{priority}</option>)}
          </select>
          <select aria-label="마감일 필터" value={filters.due} onChange={event=>setFilter({due:event.target.value as Due,date:""})}>
            <option value="">전체 마감일</option><option value="today">오늘 마감</option><option value="week">7일 이내</option>
            <option value="late">지연</option><option value="on">날짜 지정</option>
          </select>
          {filters.due==="on" && <input aria-label="마감 날짜" type="date" value={filters.date} onChange={event=>setFilter({date:event.target.value})}/>}
          {filtered && <a className="tk-clear" href={listHref(clearFilters)} aria-label="필터 초기화" title="필터 초기화"><RotateCcw size={16}/>초기화</a>}
          <p className="tk-result-count" role="status">업무 {rows.length}건</p>
        </div>
        {rows.length ? <div className="tk-table">
          <div className="tk-table-head" aria-hidden="true"><span>상태</span><span>업무</span><span>중요도</span>
            <span>{showRequester ? "요청자" : "담당자"}</span><span>진행률</span><span>마감</span><span/></div>
          {rows.map(task=>{
            const other=workspace.employees.find(person=>person.id===(showRequester ? task.requesterId : task.assigneeId));
            const late = overdueDays(task, today);
            return <a className="tk-row" href={listHref(filters,task.id)} key={task.id} data-task-id={task.id}
              aria-current={task.id===selected?.id?"page":undefined} onClick={event=>{
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                  returnPoint.current = {actorId:actor.id,href:back,origin:window.location.hash,taskId:task.id,top:window.scrollY};
                }
              }}>
              <span className="tk-row-status"><TaskStatusLabel value={task.status} plain/></span>
              <span className="tk-row-title"><strong>{task.title}</strong>
                {late > 0 && <span className="task-late"><TriangleAlert size={14} aria-hidden="true"/>지연</span>}</span>
              <span className="tk-row-priority"><TaskPriorityLabel value={task.priority}/></span>
              <span className="tk-owner"><i data-color={other?.avatar} aria-hidden="true">{other?.name.slice(0,1) ?? "·"}</i>
                <span>{other?.name ?? "직원"} <span className="tk-role">{showRequester ? "요청" : "담당"}</span></span></span>
              <span className="tk-row-progress" title={progressSummary(task)}>
                <TaskProgress value={task.progress} legacy={task.legacyProgress !== null}/></span>
              <span className={late > 0 ? "tk-row-due tk-late" : "tk-row-due"}>
                <time dateTime={task.dueDate} title={task.dueDate}>{dueLabel(task.dueDate, today)}</time></span>
              <ChevronRight className="tk-row-arrow" size={18} aria-hidden="true"/>
            </a>;
          })}
        </div> : <div className="tk-empty"><FilterX size={28} aria-hidden="true"/>
          <p>{filtered ? "조건에 맞는 업무가 없습니다." : "표시할 업무가 없습니다."}</p>
          {filtered && <a href={listHref(clearFilters)}>필터 해제</a>}
        </div>}
      </section>
      {/* 패널 틀은 열려 있는 동안 유지하고, 내용만 업무마다 새로 그린다. 다른 업무를 골라도 패널이 다시 들어오지 않는다. */}
      {selected && <section className="tk-detail" aria-label="업무 상세">
        <Detail key={selected.id} workspace={workspace} task={selected} back={back} onBack={()=>{
          if (returnPoint.current?.taskId !== selected.id) {
            returnPoint.current = {actorId:actor.id,href:back,origin:back,taskId:selected.id,top:null};
          }
        }}/>
      </section>}
    </div>
  </div>;
}
