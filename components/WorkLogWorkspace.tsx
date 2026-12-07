"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, BookOpenText, CalendarDays, ChevronRight, FilePenLine, FileText, LockKeyhole, Plus } from "lucide-react";
import { seoulDate } from "../lib/activity";
import { newRecordId } from "../lib/admin-policy";
import type { WorkLog, WorkLogFields } from "../lib/task-types";
import { createWorkLog, updateWorkLog, type Employee, type WorkspaceSnapshot } from "../lib/workspace";
import { Unavailable } from "./ActivityWorkspace";
import "./work-log.css";

const journalUrl = "#tasks/journal";
const fullDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short",
});

const listDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", weekday: "short",
});

const textFields = [
  { key: "todayWork", label: "오늘 진행한 업무", required: true },
  { key: "issues", label: "특이사항", required: false },
  { key: "nextPlan", label: "다음 업무 계획", required: false },
] as const;

function logUrl(id: string, edit = false) {
  return journalUrl + "?log=" + encodeURIComponent(id) + (edit ? "&edit=1" : "");
}

function dayString(date: string, compact = false) {
  return (compact ? listDate : fullDate).format(new Date(date + "T00:00:00+09:00"));
}

function Author({ person }: { person: Employee }) {
  return <span className="wl-author">
    <span className="ws-avatar" aria-hidden="true" data-color={person.avatar}>{person.name.slice(0, 1)}</span>
    <strong>{person.name}</strong>
  </span>;
}

function LogDetail({ log, person, opened }: { log: WorkLog; person: Employee; opened: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (opened) heading.current?.focus({ preventScroll: true });
  }, [log.id, opened]);
  return <article className="wl-detail" aria-label="업무일지 상세">
    <div className="wl-detail-top">
      <div className="wl-date-title"><CalendarDays size={18} aria-hidden="true" />
        <h2 ref={heading} tabIndex={-1}><time dateTime={log.workDate}>{dayString(log.workDate)}</time></h2>
      </div>
      <a className="wl-button wl-secondary" href={logUrl(log.id, true)}><FilePenLine size={15} />일지 수정</a>
    </div>
    <div className="wl-byline"><span>작성자</span><Author person={person} /></div>
    <div className="wl-entries">{textFields.map(({ key, label }) => <section key={key}>
      <h3>{label}</h3>
      <p className={log[key] ? undefined : "wl-unspecified"}>{log[key] || "작성한 내용이 없습니다."}</p>
    </section>)}</div>
  </article>;
}

function LogEditor({ workspace, person, log }: { workspace: WorkspaceSnapshot; person: Employee; log?: WorkLog }) {
  const [draft, setDraft] = useState<WorkLogFields>(() => ({
    workDate: log?.workDate ?? seoulDate(new Date()),
    todayWork: log?.todayWork ?? "",
    issues: log?.issues ?? "",
    nextPlan: log?.nextPlan ?? "",
  }));
  const [originalVersion] = useState(log?.updatedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [committed, setCommitted] = useState<string | null>(null);
  const lock = useRef(false);
  const createId = useRef<string | null>(null);
  const startedAt = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const cancelUrl = log ? logUrl(log.id) : journalUrl;
  const title = log ? "업무일지 수정" : "업무일지 작성";
  const stale = Boolean(log && originalVersion !== log.updatedAt);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  // 새 레코드와 같은 구독 스냅샷을 받았을 때 상세로 이동해야 접근 불가 화면이 스치지 않는다.
  useEffect(() => {
    if (committed && workspace.activity.workLogs.some(item => item.id === committed && item.authorId === person.id)
      && window.location.hash === startedAt.current) {
      window.location.replace(logUrl(committed));
    }
  }, [committed, workspace.activity.workLogs, person.id]);

  function change(key: keyof WorkLogFields, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    if (!draft.todayWork.trim()) { setError("오늘 진행한 업무를 입력해 주세요."); return; }
    lock.current = true;
    setBusy(true);
    setError("");
    startedAt.current = window.location.hash;
    try {
      if (log && originalVersion !== undefined) {
        await updateWorkLog(person.id, log.id, { ...draft, expectedUpdatedAt: originalVersion });
        setCommitted(log.id);
      } else {
        createId.current ??= newRecordId("work-log-request");
        const id = await createWorkLog(person.id, { ...draft, requestId: createId.current });
        setCommitted(id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "일지를 저장하지 못했습니다. 다시 시도해 주세요.");
      setBusy(false);
      lock.current = false;
    }
  }

  return <section className="wl-workspace wl-edit-view">
    <a className="wl-back" href={cancelUrl}><ArrowLeft size={15} />{log ? "일지 상세로" : "일지 목록으로"}</a>
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    <form className="wl-editor" aria-label={title} onSubmit={submit}>
      <fieldset disabled={busy}>
        <div className="wl-editor-meta">
          <div><span className="wl-field-title">작성자</span><Author person={person} /></div>
          <label>작성일<input type="date" required value={draft.workDate}
            onChange={event => change("workDate", event.target.value)} /></label>
        </div>
        {textFields.map(({ key, label, required }) => <label key={key} className="wl-text-field">
          <span>{label}{!required && <small aria-hidden="true">선택</small>}</span>
          <textarea aria-label={label} rows={required ? 4 : 3} required={required} value={draft[key]}
            onChange={event => change(key, event.target.value)} />
        </label>)}
      </fieldset>
      {stale && !error && !busy && <p className="wl-warning" role="status">다른 곳에서 이 일지를 수정했습니다. 최신 저장본을 확인해 주세요.</p>}
      {error && <p className="wl-error" role="alert">{error}</p>}
      {stale && !busy && <a className="wl-review" href={cancelUrl}>최신 저장본 보기</a>}
      <div className="wl-form-row">
        <p className="wl-private"><LockKeyhole size={13} />작성자만 볼 수 있습니다.</p>
        <div>
          <a className="wl-button wl-secondary" href={cancelUrl} aria-disabled={busy}
            onClick={event => { if (busy) event.preventDefault(); }}>취소</a>
          <button type="submit" disabled={busy} className="wl-button wl-primary">{busy ? "저장 중…" : "저장"}</button>
        </div>
      </div>
    </form>
  </section>;
}

export function WorkLogWorkspace({ workspace, params }: { workspace: WorkspaceSnapshot; params: URLSearchParams }) {
  const person = workspace.current;
  if (!person?.active) return <Unavailable back="#tasks" label="업무 목록으로" />;
  const logs = workspace.activity.workLogs.filter(item => item.authorId === person.id);
  const id = params.get("log");
  const target = id ? logs.find(item => item.id === id) : undefined;
  const creating = params.get("new") === "1";
  const editing = params.get("edit") === "1";
  if ((params.has("log") && !target) || (params.has("edit") && (!editing || !target)) ||
    (params.has("new") && (!creating || params.has("log") || params.has("edit")))) {
    return <Unavailable back={journalUrl} label="일지 목록으로" />;
  }
  if (creating || editing) {
    return <LogEditor key={person.id + ":" + (target?.id ?? "new")} workspace={workspace} person={person} log={target} />;
  }
  const displayed = target ?? logs[0];
  return <section className="wl-workspace" data-detail={Boolean(target)}>
    <a className="wl-back" href={target ? journalUrl : "#tasks"}><ArrowLeft size={15} />{target ? "일지 목록으로" : "업무 목록으로"}</a>
    <div className="wl-heading">
      <h1>업무일지</h1>
      <a className="wl-button wl-primary" href={journalUrl + "?new=1"}><Plus size={16} />일지 작성</a>
    </div>
    {logs.length > 0 ?
      <div className="wl-layout">
        <section className="wl-history" aria-label="이전 일지">
          <div className="wl-history-heading"><h2>작성한 일지</h2><span>{logs.length}건</span></div>
          <ul>{logs.map(item => <li key={item.id}>
            <a href={logUrl(item.id)} aria-current={item.id === target?.id ? "page" : undefined} data-selected={item.id === displayed?.id}>
              <FileText size={16} /><span>
                <strong><time dateTime={item.workDate}>{dayString(item.workDate, true)}</time></strong>
                <small>{item.todayWork}</small>
              </span><ChevronRight className="wl-chevron" size={15} />
            </a>
          </li>)}</ul>
        </section>
        {displayed && <LogDetail log={displayed} person={person} opened={Boolean(target)} />}
      </div> :
      <div className="wl-empty"><BookOpenText size={30} strokeWidth={1.5} /><h2>작성한 업무일지가 없습니다</h2><p>일지 작성에서 첫 기록을 남겨 보세요.</p></div>}
  </section>;
}
