"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { AtSign, CornerDownRight, FileText, Paperclip, PencilLine, Send, X } from "lucide-react";
import type { VisibleMessage } from "../lib/activity";
import type { CatalogEntry, Employee } from "../lib/workspace";
import { isPreviewableImage, MAX_MESSAGE_LENGTH, validateAttachments } from "../lib/messenger-types";
import { attachmentDescription } from "./attachment-format";
import { employeeDetail } from "./messenger-employee-label";
import "./message-controls.css";

export interface ComposerValue { body: string; mentionIds: string[]; files: File[]; requestId: string }
export interface ComposerContext { kind: "reply" | "edit"; message: VisibleMessage }

interface ComposerProps {
  participants: Employee[];
  departments: CatalogEntry[];
  context?: ComposerContext | null;
  thread?: boolean;
  disabled?: boolean;
  onCancelContext?: () => void;
  onSubmit: (value: ComposerValue) => Promise<unknown>;
}

interface MentionRange { id: string; name: string; start: number; end: number }

function originalMentions(message: VisibleMessage | undefined, participants: Employee[]): MentionRange[] {
  if (!message) return [];
  const ranges: MentionRange[] = [];
  for (const id of message.mentionIds) {
    const person = participants.find(employee => employee.id === id);
    if (!person) continue;
    const token = "@" + person.name;
    let start = message.body.indexOf(token);
    while (start !== -1) {
      ranges.push({ id, name: person.name, start, end: start + token.length });
      start = message.body.indexOf(token, start + token.length);
    }
  }
  return ranges;
}

// 멘션 바깥을 편집하면 위치를 옮기고, 이름 안쪽을 편집하면 명시적인 직원 연결을 푼다.
function updateRanges(ranges: MentionRange[], previous: string, next: string) {
  if (previous === next) return ranges;
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start++;
  let oldEnd = previous.length;
  let newEnd = next.length;
  while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) { oldEnd--; newEnd--; }
  const offset = newEnd - oldEnd;
  return ranges.flatMap(range => {
    if (range.end <= start) return [range];
    if (range.start >= oldEnd) return [{ ...range, start: range.start + offset, end: range.end + offset }];
    return [];
  });
}

function SelectedFile({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!isPreviewableImage(file.type)) { setUrl(""); return; }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <div className="mc-file">
    {url ? <img alt="" src={url} /> : <FileText className="mc-file-icon" size={18} />}
    <span><strong title={file.name}>{file.name}</strong><small>{attachmentDescription(file.name, file.type, file.size)}</small></span>
    <button type="button" disabled={disabled} aria-label={file.name + " 첨부 제거"} onClick={onRemove}><X size={15} /></button>
  </div>;
}

function newRequest() { return Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"); }

export function MessageComposer({ participants, departments, context, thread = false, disabled = false, onCancelContext, onSubmit }: ComposerProps) {
  const editing = context?.kind === "edit" ? context.message : undefined;
  const [body, setBody] = useState(editing?.body ?? "");
  const [mentions, setMentions] = useState(() => originalMentions(editing, participants));
  const [caret, setCaret] = useState(editing?.body.length ?? 0);
  const [dismissed, setDismissed] = useState(false);
  const [currentOption, setCurrentOption] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const composing = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestId = useRef<string | null>(null);
  const pendingSelection = useRef<number | null>(null);
  const listId = useId();
  const areaId = useId();
  const prefix = body.slice(0, caret);
  const mentionMatch = !dismissed && !disabled && !busy ? /(?:^|[\s([{])@([^@\s()[\]{},.!?]*)$/u.exec(prefix) : null;
  const candidates = mentionMatch ? participants.filter(person => person.active && person.name.includes(mentionMatch[1])) : [];
  const option = Math.min(currentOption, Math.max(0, candidates.length - 1));
  const label = editing ? "메시지 수정" : thread ? "스레드 답글 작성" : "메시지 작성";
  const sendLabel = editing ? "수정 저장" : thread ? "답글 전송" : "메시지 전송";
  const hasExistingFiles = Boolean(editing?.attachments.length);
  const canSend = !disabled && !busy && (body.trim().length > 0 || files.length > 0 || hasExistingFiles);
  const focusContext = Boolean(context);
  useEffect(() => {
    if (focusContext) input.current?.focus();
  }, [focusContext]);
  useLayoutEffect(() => {
    const target = pendingSelection.current;
    if (target === null) return;
    pendingSelection.current = null;
    input.current?.setSelectionRange(target, target);
  }, [body, caret, mentions]);

  function replaceBody(next: string, cursor: number) {
    setMentions(previous => updateRanges(previous, body, next));
    setBody(next); setCaret(cursor); setDismissed(false); setCurrentOption(0); setError("");
    requestId.current = null;
  }

  function choose(person: Employee) {
    if (!mentionMatch) return;
    const start = caret - mentionMatch[1].length - 1;
    const token = "@" + person.name;
    const next = body.slice(0, start) + token + " " + body.slice(caret);
    const end = start + token.length;
    if (next.length > MAX_MESSAGE_LENGTH) { setError("메시지 글자 수를 초과했습니다."); return; }
    pendingSelection.current = end + 1;
    replaceBody(next, end + 1);
    setMentions(previous => [...previous, { id: person.id, name: person.name, start, end }]);
    setDismissed(true);
    input.current?.focus();
  }

  function insertMention() {
    const area = input.current;
    if (!area) return;
    const start = area.selectionStart, end = area.selectionEnd;
    const before = body.slice(0, start);
    const token = before && !/\s$/u.test(before) ? " @" : "@";
    const next = before + token + body.slice(end);
    if (next.length > MAX_MESSAGE_LENGTH) return;
    const cursor = start + token.length;
    pendingSelection.current = cursor;
    replaceBody(next, cursor);
    area.focus();
  }

  async function send() {
    if (!canSend || lock.current || composing.current) return;
    lock.current = true;
    setBusy(true); setError(""); setDismissed(true);
    try {
      const ids = new Set(mentions.filter(range =>
        body.slice(range.start, range.end) === "@" + range.name &&
        !/^[\p{L}\p{N}_]/u.test(body.slice(range.end)) &&
        participants.some(person => person.active && person.id === range.id),
      ).map(range => range.id));
      requestId.current ??= newRequest();
      await onSubmit({ body, mentionIds: [...ids], files, requestId: requestId.current });
      setBody(""); setMentions([]); setFiles([]); setCaret(0); requestId.current = null;
      requestAnimationFrame(() => input.current?.focus());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "저장하지 못했습니다. 다시 시도해 주세요.");
    } finally { lock.current = false; setBusy(false); }
  }

  function keyboard(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || composing.current) return;
    if (mentionMatch && event.key === "Escape") { event.preventDefault(); setDismissed(true); return; }
    if (candidates.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setCurrentOption((option + (event.key === "ArrowDown" ? 1 : -1) + candidates.length) % candidates.length);
      return;
    }
    if (candidates.length && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault(); choose(candidates[option]); return;
    }
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
  }

  function attach(event: ChangeEvent<HTMLInputElement>) {
    const additions = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!additions.length) return;
    try {
      const next = [...files, ...additions];
      validateAttachments(next.map(file => ({ name: file.name, blob: file })));
      setFiles(next); setError(""); requestId.current = null;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "첨부파일을 확인해 주세요."); }
  }

  useEffect(() => {
    if (!candidates.length) return;
    const item = document.getElementById(listId + "-" + option);
    const list = item?.parentElement;
    if (!item || !list) return;
    const bounds = list.getBoundingClientRect(), row = item.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [listId, option, candidates.length]);

  return <form className="mc-composer" aria-label={label + " 도구"} onSubmit={event => { event.preventDefault(); void send(); }}>
    <div className="mc-input-box">
      {context && <div className="mc-context">
        {editing ? <PencilLine size={15} /> : <CornerDownRight size={17} />}
        <div><strong>{editing ? "메시지 수정 중" : "답장할 메시지"}</strong><span>{context.message.body || (context.message.deletedAt ? "삭제된 메시지" : "첨부 메시지")}</span></div>
        <button type="button" disabled={busy} onClick={onCancelContext} aria-label={editing ? "수정 취소" : "답장 취소"}><X size={17} /></button>
      </div>}
      {files.length > 0 && <div className="mc-files">{files.map((file, index) =>
        <SelectedFile key={index + ":" + file.name + ":" + file.lastModified} file={file} disabled={busy || disabled} onRemove={() => {
          setFiles(current => current.filter((_, i) => index !== i)); requestId.current = null; setError("");
        }} />)}</div>}
      <div className="mc-textarea-wrap">
        <textarea id={areaId} ref={input} value={body} rows={2} aria-label={label} placeholder={editing ? "메시지 내용 수정" : thread ? "스레드에 답글 쓰기…" : "메시지를 입력하세요…"}
          maxLength={MAX_MESSAGE_LENGTH} disabled={disabled || busy} aria-autocomplete="list" aria-controls={mentionMatch ? listId : undefined}
          aria-activedescendant={candidates.length ? listId + "-" + option : undefined}
          onChange={event => replaceBody(event.target.value, event.target.selectionStart)} onSelect={event => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={keyboard} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
          onBlur={() => setDismissed(true)} />
        {mentionMatch && <div className="mc-mention-menu">
          <div className="mc-mention-list" role="listbox" id={listId} aria-label="멘션할 직원">
            {candidates.map((person, index) => <button type="button" role="option" aria-selected={index === option} id={listId + "-" + index} key={person.id}
              tabIndex={-1} onPointerDown={event => event.preventDefault()} onClick={() => choose(person)}>
              <span className="ws-avatar" data-color={person.avatar} aria-hidden="true">{person.name.slice(0, 1)}</span>
              <strong>{person.name}</strong><small>{employeeDetail(person, participants, departments)}</small>
            </button>)}
          </div>
          {candidates.length === 0 && <p role="status">일치하는 대화 참여자가 없습니다.</p>}
        </div>}
      </div>
      <div className="mc-toolbar">
        <div className="mc-tools">
          {!editing && <><input ref={fileInput} aria-label="첨부파일 선택" type="file" multiple hidden disabled={busy || disabled} onChange={attach} />
            <button type="button" title="파일 첨부" aria-label="파일 첨부" disabled={busy || disabled} onClick={() => fileInput.current?.click()}><Paperclip size={18} /></button></>}
          <button type="button" title="직원 멘션" aria-label="직원 멘션" disabled={busy || disabled} onClick={insertMention}><AtSign size={18} /></button>
        </div>
        <div className="mc-send-group">
          <span className="mc-key-hint">Shift + Enter로 줄바꿈</span>
          <button type="submit" className="mc-send" aria-label={sendLabel} title={sendLabel} disabled={!canSend}><Send size={16} />{editing && "저장"}</button>
        </div>
      </div>
    </div>
    {error && <p className="mc-error" role="alert">{error}</p>}
  </form>;
}
