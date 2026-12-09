"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LogOut, UserPlus } from "lucide-react";
import type { VisibleConversation } from "../lib/activity";
import { inviteGroupMembers, leaveGroupConversation, type WorkspaceSnapshot } from "../lib/workspace";
import { Dialog } from "./Dialog";
import { authorDetail, type NameDetail } from "./messenger-display";
import { employeeDetail } from "./messenger-employee-label";

const titles = { main: "대화 설정", invite: "직원 초대", leave: "대화방 나가기" };

function failure(error: unknown) {
  return error instanceof Error ? error.message : "요청을 처리하지 못했습니다. 다시 시도해 주세요.";
}

/** 이름 표시 옵션과 참여자 목록. 그룹 채팅에서는 직원 초대와 나가기를 함께 둔다. */
export function ConversationSettings({ workspace, conversation, nameDetail, onNameDetail, onClose, onLeft }: {
  workspace: WorkspaceSnapshot;
  conversation: VisibleConversation;
  nameDetail: NameDetail;
  onNameDetail: (value: NameDetail) => void;
  onClose: () => void;
  onLeft: () => void;
}) {
  const [view, setView] = useState<keyof typeof titles>("main");
  const [query, setQuery] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const alive = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const shown = useRef(view);
  const current = workspace.current!;
  const group = conversation.kind === "group";
  const members = workspace.employees.filter(person => conversation.memberIds.includes(person.id));
  const candidates = workspace.employees.filter(person => person.active && !conversation.memberIds.includes(person.id));
  const matches = candidates.filter(person => person.name.includes(query.trim()));
  const everyRank = { rank: true, department: true };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // 화면을 바꾸면 누른 버튼이 사라지므로 새 화면의 첫 입력이나 제목 영역으로 초점을 옮긴다.
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    (body.current?.querySelector<HTMLElement>("[data-initial-focus]") ?? body.current)?.focus({ preventScroll: true });
  }, [view]);

  function open(next: keyof typeof titles) { setError(""); setQuery(""); setIds([]); setView(next); }
  async function run(command: () => Promise<void>, done: () => void) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try {
      await command();
      done();
    } catch (cause) {
      if (alive.current) setError(failure(cause));
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function invite(event: FormEvent) {
    event.preventDefault();
    if (!ids.length) return;
    void run(() => inviteGroupMembers(current.id, conversation.id, ids), () => { if (alive.current) open("main"); });
  }

  return <Dialog title={titles[view]} onClose={() => { if (!busy) onClose(); }}>
    <div className="ms-settings" ref={body} tabIndex={-1}>
      {view === "main" && <>
        <fieldset className="ms-settings-group">
          <legend>이름 표시</legend>
          <label><input type="checkbox" checked={nameDetail.rank} data-initial-focus
            onChange={event => onNameDetail({ ...nameDetail, rank: event.target.checked })} />이름 옆에 직급 표시</label>
          <label><input type="checkbox" checked={nameDetail.department}
            onChange={event => onNameDetail({ ...nameDetail, department: event.target.checked })} />이름 옆에 소속 부서 표시</label>
          <p className="ms-settings-note">내 화면의 모든 대화에 적용됩니다. 예: {current.name}
            {authorDetail(current, workspace.departments, nameDetail) && " " + authorDetail(current, workspace.departments, nameDetail)}</p>
        </fieldset>
        <section className="ms-settings-group" aria-label="참여자">
          <h3>참여자 {members.length}명</h3>
          <ul className="ms-member-list">{members.map(person => <li key={person.id}>
            <span className="ms-channel-icon ms-person-icon" data-color={person.avatar} aria-hidden="true">{person.name.slice(0, 1)}</span>
            <span><strong>{person.name}{person.id === current.id && " (나)"}</strong>
              <small>{authorDetail(person, workspace.departments, everyRank) || "소속 미지정"}{!person.active && " · 비활성"}</small></span>
          </li>)}</ul>
        </section>
        {group && <div className="ms-settings-actions">
          <button type="button" onClick={() => open("invite")}><UserPlus size={16} />직원 초대</button>
          <button type="button" className="ms-leave" onClick={() => open("leave")}><LogOut size={16} />대화방 나가기</button>
        </div>}
      </>}
      {view === "invite" && <form onSubmit={invite}>
        <label className="ms-field">직원 검색<input type="search" value={query} data-initial-focus
          onChange={event => setQuery(event.target.value)} placeholder="이름으로 찾기" /></label>
        <p className="ms-selection-count">초대할 직원 {ids.length}명 · 초대된 직원은 초대된 뒤의 메시지부터 볼 수 있습니다.</p>
        <div className="ms-people" role="group" aria-label="초대할 직원">
          {matches.map(person => <label key={person.id}>
            <span className="ms-channel-icon ms-person-icon" data-color={person.avatar} aria-hidden="true">{person.name.slice(0, 1)}</span>
            <span><strong>{person.name}</strong><small>{employeeDetail(person, candidates, workspace.departments)}</small></span>
            <input type="checkbox" value={person.id} checked={ids.includes(person.id)} onChange={() => {
              setIds(previous => previous.includes(person.id) ? previous.filter(id => id !== person.id) : [...previous, person.id]);
              setError("");
            }} />
          </label>)}
          {!matches.length && <p className="ms-empty-text">{candidates.length ? "이름이 일치하는 직원이 없습니다." : "초대할 수 있는 직원이 없습니다."}</p>}
        </div>
        {error && <p role="alert" className="ms-error">{error}</p>}
        <div className="dialog-buttons"><button className="quiet-button" type="button" disabled={busy} onClick={() => open("main")}><ArrowLeft size={15} />뒤로</button>
          <button className="primary-button" type="submit" disabled={busy || !ids.length}>{busy ? "초대하는 중…" : "초대"}</button></div>
      </form>}
      {view === "leave" && <>
        <p className="ms-leave-text">‘{conversation.title}’ 대화방에서 나갈까요?</p>
        <p className="ms-settings-note">{members.length > 1
          ? "나간 뒤에는 이 대화방의 메시지를 볼 수 없습니다. 다시 초대받으면 그때부터의 메시지만 보입니다."
          : "마지막 참여자입니다. 나가면 이 대화방의 메시지와 첨부파일이 삭제됩니다."}</p>
        {error && <p role="alert" className="ms-error">{error}</p>}
        <div className="dialog-buttons"><button className="quiet-button" type="button" disabled={busy} data-initial-focus onClick={() => open("main")}>취소</button>
          <button className="primary-button ms-leave-confirm" type="button" disabled={busy}
            onClick={() => void run(() => leaveGroupConversation(current.id, conversation.id), onLeft)}>{busy ? "나가는 중…" : "나가기"}</button></div>
      </>}
    </div>
  </Dialog>;
}
