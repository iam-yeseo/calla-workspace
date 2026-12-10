"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, FileText, Megaphone, PencilLine, Pin, Plus } from "lucide-react";
import type { Notice } from "../lib/activity";
import { canEditNotice, canPublishNotice } from "../lib/permissions";
import { createNotice, updateNotice, type WorkspaceSnapshot } from "../lib/workspace";
import type { Clock } from "../lib/time-format";
import { Unavailable } from "./ActivityWorkspace";
import { useClock } from "./ClockContext";
import { MobileBar } from "./MobileBar";
import "./notices-workspace.css";

const listUrl = "#notices";
const monthDay = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
const yearMonthDay = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric" });
const seoulYear = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" });
const longDay = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" });

// 목록에는 ‘12월 7일’만 쓰고, 올해가 아닌 공지에만 연도를 붙인다.
function listDate(value: string) {
  const date = new Date(value);
  return seoulYear.format(date) === seoulYear.format(new Date()) ? monthDay.format(date) : yearMonthDay.format(date);
}

// ‘12월 7일 (월) 오전 8:25’. 시각은 직원이 고른 표시 방식을 따른다.
function postedAt(value: string, clock: Clock) {
  return `${longDay.format(new Date(value))} ${clock.time(value)}`;
}

function noticeUrl(id: string, edit = false) {
  return listUrl + "/" + encodeURIComponent(id) + (edit ? "?edit=1" : "");
}

function Pinned() {
  return <span className="nt-pinned"><Pin size={14} aria-hidden="true" />중요 공지</span>;
}

export function NoticeComposeLink({ className }: { className: string }) {
  return <a className={className} href="#notices/new"><Plus size={18} aria-hidden="true" />공지 작성</a>;
}

function NoticeList({ workspace, canPublish }: { workspace: WorkspaceSnapshot; canPublish: boolean }) {
  const { notices } = workspace.activity;
  // Figma 공지 B: 제목은 공통 헤더가 맡고, 본문은 건수 띠가 있는 카드 한 장이다.
  return <section className="nt-workspace nt-board">
    <h1 className="sr-only">전사 공지사항</h1>
    <div className="nt-list-label"><span>공지 {notices.length}건</span>
      {/* PC는 상단 헤더의 ‘공지 작성’을 쓴다. 모바일 헤더에는 종만 두므로 목록 카드 머리에 둔다. */}
      {canPublish && <NoticeComposeLink className="nt-button nt-mobile-compose" />}</div>
    {notices.length ? <ul className="nt-list" aria-label="공지 목록">
        {notices.map(note => {
          const actor = workspace.employees.find(item => item.id === note.authorId);
          return <li key={note.id}>
            <a className="nt-row" href={noticeUrl(note.id)}>
              <span className="nt-list-icon" data-pinned={note.pinned} aria-hidden="true">
                {note.pinned ? <Pin size={20} /> : <FileText size={20} />}
              </span>
              <span className="nt-summary">
                <strong>{note.pinned && <span className="sr-only">중요 공지, </span>}{note.title}</strong>
                <span className="nt-excerpt">{note.body}</span>
              </span>
              <span className="nt-list-meta">
                <span className="sr-only">작성자 </span><span>{actor?.name ?? "직원"}</span>
                <span className="nt-meta-dot" aria-hidden="true">·</span>
                <span className="sr-only">, 게시일 </span><time dateTime={note.createdAt}>{listDate(note.createdAt)}</time>
              </span>
              <ChevronRight className="nt-chevron" size={18} aria-hidden="true" />
            </a>
          </li>;
        })}
      </ul>
      : <div className="nt-empty"><span className="nt-empty-icon" aria-hidden="true"><Megaphone size={20} /></span><p>등록된 전사 공지가 없습니다.</p></div>}
  </section>;
}

function NoticeDetail({ workspace, notice, canEdit }: { workspace: WorkspaceSnapshot; notice: Notice; canEdit: boolean }) {
  const author = workspace.employees.find(employee => employee.id === notice.authorId);
  const heading = useRef<HTMLHeadingElement>(null);
  const clock = useClock();
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [notice.id]);
  return <section className="nt-workspace nt-reading">
    <MobileBar back={listUrl} backLabel="공지 목록으로" title="공지 상세" section="전사 공지사항" />
    <a className="nt-back" href={listUrl}><ArrowLeft size={16} aria-hidden="true" />공지 목록으로</a>
    <article aria-label="공지 상세" className="nt-detail nt-card">
      {notice.pinned && <Pinned />}
      <div className="nt-detail-heading">
        <h1 ref={heading} tabIndex={-1}>{notice.title}</h1>
        {canEdit && <a className="nt-button nt-tint" href={noticeUrl(notice.id, true)}><PencilLine size={16} aria-hidden="true" />공지 수정</a>}
      </div>
      <div className="nt-byline">
        <span className="nt-author"><span className="ws-avatar" aria-hidden="true" data-color={author?.avatar}>{author?.name.slice(0,1) ?? "직"}</span>
          <span className="sr-only">작성자 </span>{author?.name ?? "직원"}</span>
        <span className="nt-published"><span className="sr-only">게시일 </span><time dateTime={notice.createdAt}>{postedAt(notice.createdAt, clock)}</time></span>
        {notice.updatedAt !== notice.createdAt && <span className="nt-modified">수정됨 <time dateTime={notice.updatedAt}>{postedAt(notice.updatedAt, clock)}</time></span>}
      </div>
      <p className="nt-body">{notice.body}</p>
    </article>
  </section>;
}

function NoticeEditor({ workspace, notice }: { workspace: WorkspaceSnapshot; notice?: Notice }) {
  const [title, setTitle] = useState(notice?.title ?? "");
  const [body, setBody] = useState(notice?.body ?? "");
  const [pinned, setPinned] = useState(notice?.pinned ?? false);
  const [initialVersion] = useState(notice?.updatedAt);
  const [committedId, setCommittedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const requestId = useRef<string | null>(null);
  const origin = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const name = notice ? "공지 수정" : "공지 작성";
  const cancelUrl = notice ? noticeUrl(notice.id) : listUrl;
  const stale = Boolean(notice && initialVersion !== notice.updatedAt);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    if (!committedId || window.location.hash !== origin.current) return;
    const saved = workspace.activity.notices.find(item => item.id === committedId);
    if (saved && (saved.updatedAt !== initialVersion || (saved.title === title.trim() && saved.body === body.trim() && saved.pinned === pinned))) {
      window.location.replace(noticeUrl(saved.id));
    }
  }, [committedId, workspace.activity.notices, initialVersion, title, body, pinned]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current || !workspace.current) return;
    if (!title.trim() || !body.trim()) {
      setError(!title.trim() ? "공지 제목을 입력해 주세요." : "공지 본문을 입력해 주세요.");
      (!title.trim() ? titleField.current : bodyField.current)?.focus();
      return;
    }
    locked.current = true;
    setBusy(true); setError("");
    origin.current = window.location.hash;
    const fields = { title: title.trim(), body: body.trim(), pinned };
    try {
      if (notice) {
        if (!initialVersion) throw new Error("공지의 최신 저장본을 다시 열어 주세요.");
        await updateNotice(workspace.current.id, notice.id, { ...fields, expectedUpdatedAt: initialVersion });
        setCommittedId(notice.id);
      } else {
        requestId.current ??= Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
        const id = await createNotice(workspace.current.id, { ...fields, requestId: requestId.current });
        setCommittedId(id);
      }
    } catch (cause) {
      locked.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "공지를 저장하지 못했습니다. 다시 시도해 주세요.");
    }
  }

  return <section className="nt-workspace nt-writing">
    <MobileBar back={cancelUrl} backLabel={notice ? "공지 상세로" : "공지 목록으로"} title={name} section="전사 공지사항" />
    <a className="nt-back" href={cancelUrl}><ArrowLeft size={16} aria-hidden="true" />{notice ? "공지 상세로" : "공지 목록으로"}</a>
    <form className="nt-form nt-card" aria-label={name} onSubmit={submit}>
      <h1 className="nt-form-title mobile-title-dup" ref={heading} tabIndex={-1}>{name}</h1>
      <fieldset disabled={busy}>
        <div className="nt-field"><label htmlFor="nt-title-field">제목</label>
          <input id="nt-title-field" ref={titleField} type="text" required value={title} onChange={event => { setTitle(event.target.value); setError(""); }} />
        </div>
        <div className="nt-field"><label htmlFor="nt-body-field">본문</label>
          <textarea id="nt-body-field" ref={bodyField} rows={6} required value={body} onChange={event => { setBody(event.target.value); setError(""); }} />
        </div>
        <label className="nt-pin-control"><input type="checkbox" aria-label="중요 공지로 고정" aria-describedby="nt-pin-help" checked={pinned} onChange={event => { setPinned(event.target.checked); setError(""); }} />
          <span><strong>중요 공지로 고정</strong><small id="nt-pin-help">공지 목록과 홈에서 상단에 표시됩니다.</small></span>
        </label>
      </fieldset>
      {stale && !busy && !error && <p className="nt-error" role="status">다른 곳에서 이 공지를 수정했습니다. 최신 저장본을 확인해 주세요.</p>}
      {error && <p className="nt-error" role="alert">{error}</p>}
      {stale && !busy && <a className="nt-review" href={cancelUrl}>최신 저장본 보기</a>}
      <div className="nt-form-footer"><p><Megaphone size={16} aria-hidden="true" />전 직원에게 공개됩니다.</p><div>
        <a className="nt-button nt-outline" href={cancelUrl} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault(); }}>취소</a>
        <button type="submit" className="nt-button nt-primary" disabled={busy}>{busy ? "저장 중…" : notice ? "수정 저장" : "게시"}</button>
      </div></div>
    </form>
  </section>;
}

export function NoticesWorkspace({ workspace, itemId, params }: { workspace: WorkspaceSnapshot; itemId?: string; params: URLSearchParams }) {
  const current = workspace.current;
  const hasGrant = workspace.capabilities.includes("notice.publish");
  const canPublish = canPublishNotice(current, hasGrant);
  const editing = params.get("edit") === "1";
  const errorView = <Unavailable back={listUrl} label="공지 목록으로" />;
  if (!current?.active || (params.has("edit") && (!editing || !itemId || itemId === "new"))) return errorView;
  if (itemId === "new") return canPublish ? <NoticeEditor key={current.id + ":new"} workspace={workspace} /> : errorView;
  if (!itemId) return <NoticeList workspace={workspace} canPublish={canPublish} />;
  const notice = workspace.activity.notices.find(item => item.id === itemId);
  if (!notice) return errorView;
  const canEdit = canEditNotice(current, notice.authorId, hasGrant);
  if (editing) return canEdit ? <NoticeEditor key={current.id + ":" + notice.id} workspace={workspace} notice={notice} /> : errorView;
  return <NoticeDetail workspace={workspace} notice={notice} canEdit={canEdit} />;
}
