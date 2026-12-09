"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ClipboardCheck, FileText, ImageOff, Link2, ListTree, MessageSquare, MoreHorizontal, PencilLine, Reply, SmilePlus, Trash2 } from "lucide-react";
import type { VisibleMessage } from "../lib/activity";
import { isPreviewableImage, REACTION_EMOJIS, type AttachmentMeta } from "../lib/messenger-types";
import type { CatalogEntry, Employee, WorkspaceSnapshot } from "../lib/workspace";
import { Dialog } from "./Dialog";
import { attachmentDescription } from "./attachment-format";
import { employeeDetail } from "./messenger-employee-label";
import { authorDetail, type NameDetail } from "./messenger-display";
import "./message-controls.css";

interface RowProps {
  workspace: WorkspaceSnapshot;
  message: VisibleMessage;
  replyCount?: number;
  linkedTasks?: { id: string; title: string }[];
  replyTo?: VisibleMessage;
  highlighted?: boolean;
  inThread?: boolean;
  /** 바로 앞 말풍선과 같은 사람이 이어 보낸 메시지. 아바타와 이름을 다시 그리지 않는다. */
  grouped?: boolean;
  /** 같은 분에 이어 보낸 묶음에서는 마지막 말풍선에만 시간을 보여 준다. */
  showTime?: boolean;
  /** 1:1 대화에서는 읽은 사람 수 대신 읽음 여부만 보여 준다. */
  direct?: boolean;
  nameDetail?: NameDetail;
  onReply: () => void;
  onThread: () => void;
  onTask: () => void;
  onEdit: () => void;
  onDelete: () => Promise<unknown>;
  onReact: (emoji: string) => Promise<unknown>;
  onAttachment: (id: string) => Promise<Blob>;
  onOpenTask: (id: string) => void;
}

const time = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
const emojiLabels: Record<string, string> = {
  "👍": "좋아요", "❤️": "하트", "✅": "확인", "🎉": "축하", "👀": "살펴볼게요", "🙏": "감사해요",
};

function messageText(message: VisibleMessage, employees: Employee[], departments: CatalogEntry[]) {
  const recipients = employees.filter(person => message.mentionIds.includes(person.id));
  if (!recipients.length) return message.body;
  const runs: ReactNode[] = [];
  let last = 0;
  for (const match of message.body.matchAll(/@([\p{L}\p{M}\p{N}_-]+)/gu)) {
    const mentioned = recipients.filter(person => person.name === match[1]);
    if (!mentioned.length) continue;
    runs.push(message.body.slice(last, match.index));
    const detail = mentioned.map(person => person.name + " · " + employeeDetail(person, employees, departments)).join(", ");
    runs.push(<span className="mr-mention" key={match.index} title={detail}>{match[0]}</span>);
    last = match.index + match[0].length;
  }
  runs.push(message.body.slice(last));
  return runs;
}

function Attachment({ item, actorId, messageId, load }: {
  item: AttachmentMeta; actorId: string; messageId: string; load: (id: string) => Promise<Blob>;
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const read = useRef(load);
  useEffect(() => { read.current = load; }, [load]);
  const preview = isPreviewableImage(item.type);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    setUrl(""); setFailed(false);
    if (!preview) return;
    void read.current(item.id).then(blob => {
      if (!active) return;
      if (!isPreviewableImage(blob.type)) { setFailed(true); return; }
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [actorId, messageId, item.id, preview, attempt]);

  return <div className={preview ? "mr-attachment mr-attachment-image" : "mr-attachment"}>
    {preview && (failed
      ? <div className="mr-image-state"><ImageOff size={18} /><span>이미지를 표시할 수 없습니다.</span>
        <button type="button" onClick={() => setAttempt(attempt + 1)}>다시 시도</button></div>
      : url ? <img src={url} alt={item.name + " 미리보기"} onError={() => setFailed(true)} />
        : <div className="mr-image-state" role="status">이미지 불러오는 중…</div>)}
    <div className="mr-file-info"><FileText size={16} /><div><span>{item.name}</span><small>{attachmentDescription(item.name, item.type, item.size)}</small></div></div>
  </div>;
}

// 좁은 화면에서는 ‘메시지 메뉴’ 버튼을 숨기고 말풍선을 한 번 눌러 같은 메뉴를 연다.
const tapsBubble = () => window.matchMedia("(max-width: 767px)").matches;

export function MessageRow({ workspace, message, replyCount = 0, linkedTasks = [], replyTo, highlighted = false, inThread = false,
  grouped = false, showTime = true, direct = false, nameDetail,
  onReply, onThread, onEdit, onTask, onDelete, onReact, onAttachment, onOpenTask }: RowProps) {
  const [menu, setMenu] = useState<"actions" | "emoji" | null>(null);
  const [fromBubble, setFromBubble] = useState(false);
  const [placement, setPlacement] = useState({ left: 0, top: 0, maxHeight: 280, "--menu-origin": "top right" } as CSSProperties & { "--menu-origin": string });
  const [deleting, setDeleting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const openAtPress = useRef(false);
  const menuId = useId();
  const current = workspace.current;
  const author = workspace.employees.find(person => person.id === message.authorId);
  const own = current?.id === message.authorId;
  const deleted = Boolean(message.deletedAt);
  const readerIds = new Set(message.readBy.filter(id => id !== message.authorId));
  const reactionCounts = new Map<string, number>();
  for (const reaction of message.reactions) reactionCounts.set(reaction.emoji, (reactionCounts.get(reaction.emoji) ?? 0) + 1);
  const selected = (emoji: string) => message.reactions.some(item => item.emoji === emoji && item.employeeId === current?.id);
  const detail = nameDetail ? authorDetail(author, workspace.departments, nameDetail) : "";

  function openMenu(next: "actions" | "emoji", viaBubble = fromBubble) {
    setError(""); setFromBubble(viaBubble); setMenu(next);
  }
  function closeMenu() {
    setMenu(null); button.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!menu) return;
    const viewport = window.visualViewport;
    const place = () => {
      // 말풍선을 눌러 열었으면 말풍선 아래에, 버튼으로 열었으면 버튼 아래에 펼친다.
      const trigger = (fromBubble ? bubble.current : button.current)?.getBoundingClientRect();
      const element = popup.current;
      if (!trigger || !element) return;
      const start = (viewport?.offsetTop ?? 0) + 6;
      const end = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 6;
      const maxHeight = Math.max(1, end - start);
      const height = Math.min(element.scrollHeight + 2, maxHeight);
      const gap = fromBubble ? 4 : 2;
      const preferred = trigger.bottom + height + gap <= end ? trigger.bottom + gap : trigger.top - height - gap;
      const top = Math.max(start, Math.min(end - height, preferred));
      const leftEdge = (viewport?.offsetLeft ?? 0) + 4;
      const rightEdge = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - 4;
      // 동료 말풍선은 왼쪽 모서리에, 내 말풍선과 버튼은 오른쪽 모서리에 맞춘다.
      const alignStart = fromBubble && !own;
      const left = alignStart ? Math.max(leftEdge, Math.min(trigger.left, rightEdge - element.offsetWidth))
        : Math.max(leftEdge, Math.min(trigger.right, rightEdge) - element.offsetWidth);
      // 위로 펼쳐지면 아래 모서리에서, 아래로 펼쳐지면 위 모서리에서 자란다.
      const origin = (top < trigger.top ? "bottom" : "top") + (alignStart ? " left" : " right");
      setPlacement(previous => previous.left === left && previous.top === top && previous.maxHeight === maxHeight
        && previous["--menu-origin"] === origin ? previous : { left, top, maxHeight, "--menu-origin": origin });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [menu, fromBubble, own]);
  useEffect(() => {
    if (!menu) return;
    const container = anchor.current;
    container?.querySelector<HTMLButtonElement>(".mr-options button:not(:disabled)")?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      // 말풍선을 다시 누르면 말풍선 쪽에서 닫는다. 여기서 먼저 닫으면 같은 누름이 메뉴를 다시 연다.
      if (event.target instanceof Node && !container?.contains(event.target) && !bubble.current?.contains(event.target)) setMenu(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu]);
  function act(callback: () => void) { closeMenu(); callback(); }
  async function react(emoji: string) {
    if (busy.current) return;
    if (menu) closeMenu();
    busy.current = true; setPending(true); setError("");
    try { await onReact(emoji); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "반응을 저장하지 못했습니다."); }
    finally { setPending(false); busy.current = false; }
  }
  async function remove() {
    if (busy.current) return;
    busy.current = true; setPending(true); setError("");
    try { await onDelete(); setDeleting(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "메시지를 삭제하지 못했습니다."); }
    finally { busy.current = false; setPending(false); }
  }

  if (!current) return null;
  const readers = workspace.employees.filter(person => readerIds.has(person.id)).map(person => person.name).join(", ");
  const under = !deleted && (reactionCounts.size > 0 || linkedTasks.length > 0) || (replyCount > 0 && !inThread);
  return <article className="mr-row" aria-label={deleted ? "삭제된 메시지" : (author?.name ?? "직원") + " 메시지"} data-message-id={message.id}
    data-own={own || undefined} data-grouped={grouped || undefined} data-deleted={deleted || undefined} data-menu={menu ? "open" : undefined}
    data-highlighted={highlighted || undefined} onContextMenu={event => {
      if (deleted || (event.target instanceof HTMLElement && event.target.closest("button,input,textarea,dialog"))) return;
      event.preventDefault(); openMenu("actions", tapsBubble());
    }}>
    {!own && <span className="ws-avatar mr-avatar" data-color={author?.avatar} data-empty={grouped || deleted || undefined} aria-hidden="true">
      {grouped || deleted ? "" : author?.name.slice(0, 1) ?? "직"}</span>}
    <div className="mr-main">
      {!own && !grouped && !deleted && <div className="mr-byline"><strong>{author?.name ?? "직원"}</strong>
        {detail && <span className="mr-author-detail">{detail}</span>}</div>}
      <div className="mr-line">
        <div className="mr-bubble" ref={bubble} onPointerDown={() => { openAtPress.current = menu !== null; }} onClick={event => {
          if (deleted || !tapsBubble()) return;
          if (event.target instanceof Element && event.target.closest("button,a,input,textarea")) return;
          if (window.getSelection()?.toString()) return;
          if (openAtPress.current) setMenu(null); else openMenu("actions", true);
        }}>
          {deleted ? <p className="mr-deleted">삭제된 메시지</p> : <>
            {replyTo && <div className="mr-quote"><Reply size={13} /><span>{replyTo.deletedAt ? "삭제된 메시지" : replyTo.body || "첨부 메시지"}</span></div>}
            {message.attachments.length > 0 && <div className="mr-attachments">{message.attachments.map(item =>
              <Attachment key={item.id} item={item} actorId={current.id} messageId={message.id} load={onAttachment} />)}</div>}
            {message.body && <p className="mr-body">{messageText(message, workspace.employees, workspace.departments)}</p>}
          </>}
        </div>
        <div className="mr-meta">
          {own && !deleted && <span className="mr-read" title={readers}>
            {direct ? (readerIds.size ? "읽음" : "안 읽음") : "읽음 " + readerIds.size + "명"}</span>}
          <span className="mr-when">{!deleted && message.editedAt && <small>수정됨</small>}
            <time className={showTime ? undefined : "mr-sr-only"} dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time></span>
        </div>
        {!deleted && <div className="mr-actions" ref={anchor} onKeyDown={event => {
          if (menu && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); }
          if (menu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            const items = Array.from(anchor.current?.querySelectorAll<HTMLButtonElement>(".mr-options button:not(:disabled)") ?? []);
            if (!items.length) return;
            const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
            event.preventDefault();
            items[(activeIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
          }
        }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null); }}>
          <button type="button" className="mr-more" aria-label="메시지 메뉴" title="메시지 메뉴" aria-expanded={Boolean(menu)} aria-controls={menu ? menuId : undefined} ref={button}
            onClick={() => menu ? setMenu(null) : openMenu("actions", false)}><MoreHorizontal size={18} /></button>
          {menu && <div ref={popup} className={"mr-options" + (menu === "emoji" ? " mr-emoji-options" : "")} style={placement} id={menuId}
            role="group" aria-label={menu === "emoji" ? "이모지 선택" : "메시지 동작"}>
            {menu === "actions" ? <>
              <button type="button" onClick={() => act(onReply)}><Reply />답장</button>
              {!inThread && <button type="button" onClick={() => act(onThread)}><ListTree />스레드 열기</button>}
              <button type="button" onClick={() => openMenu("emoji")}><SmilePlus />이모지 반응</button>
              <button type="button" onClick={() => act(onTask)}><ClipboardCheck />업무 생성</button>
              {own && <><button type="button" onClick={() => act(onEdit)}><PencilLine />수정</button>
                <button type="button" className="mr-danger" onClick={() => { closeMenu(); setDeleting(true); setError(""); }}><Trash2 />삭제</button></>}
            </> : REACTION_EMOJIS.map(emoji => <button type="button" key={emoji} disabled={pending} aria-label={"반응 " + emoji + " · " + (emojiLabels[emoji] ?? emoji)}
              aria-pressed={selected(emoji)} title={emojiLabels[emoji]} onClick={() => void react(emoji)}>{emoji}</button>)}
          </div>}
        </div>}
      </div>
      {under && <div className="mr-under">
        {!deleted && reactionCounts.size > 0 && <div className="mr-reactions">{[...reactionCounts].map(([emoji, count]) =>
          <button type="button" key={emoji} aria-pressed={selected(emoji)} disabled={pending} onClick={() => void react(emoji)}>
            <span>{emoji + " " + count + "명"}</span><span className="mr-sr-only"> · {emojiLabels[emoji] ?? emoji} 반응</span>
          </button>)}</div>}
        {replyCount > 0 && !inThread && <button className="mr-thread-link" type="button" onClick={onThread}><MessageSquare size={13} />답글 {replyCount}개</button>}
        {!deleted && linkedTasks.length > 0 && <div className="mr-tasks">{linkedTasks.map(task =>
          <button type="button" key={task.id} onClick={() => onOpenTask(task.id)}><Link2 size={13} /><span>업무 · {task.title}</span></button>)}</div>}
      </div>}
      {!deleting && error && <p role="alert" className="mc-error">{error}</p>}
    </div>
    {deleting && own && !deleted && <Dialog title="메시지 삭제" onClose={() => { if (!pending) { setDeleting(false); setError(""); } }}>
      <div className="mr-delete-dialog">
        <p>메시지와 첨부파일을 삭제할까요? 삭제한 내용은 복구할 수 없습니다.</p>
        {error && <p role="alert" className="mc-error">{error}</p>}
        <div><button type="button" disabled={pending} onClick={() => { setDeleting(false); setError(""); }}>취소</button>
          <button type="button" className="mr-confirm-delete" disabled={pending} onClick={() => void remove()}>{pending ? "삭제 중…" : "삭제"}</button></div>
      </div>
    </Dialog>}
  </article>;
}
