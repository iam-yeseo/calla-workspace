"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  ArrowLeft, Hash,
  MessagesSquare, Search, Settings2, SquarePen, UsersRound, X,
} from "lucide-react";
import type { VisibleConversation, VisibleMessage } from "../lib/activity";
import {
  createGroupConversation, deleteMessage, editMessage, ensureDirectConversation,
  markMessagesRead, readAttachment, resolveTaskSource, sendMessage, toggleMessageReaction,
  type WorkspaceSnapshot,
} from "../lib/workspace";
import { Dialog } from "./Dialog";
import { MessageComposer, type ComposerValue, type ComposerContext } from "./MessageComposer";
import { MessageRow } from "./MessageRow";
import { employeeDetail } from "./messenger-employee-label";
import { ConversationSettings } from "./ConversationSettings";
import { readNameDetail, saveNameDetail, systemText, type NameDetail } from "./messenger-display";
import type { Clock } from "../lib/time-format";
import { Unavailable } from "./ActivityWorkspace";
import { useClock } from "./ClockContext";
import "./messenger-workspace.css";

const kindLabels = { dm: "개인 메시지", group: "그룹 채팅", department: "부서별 채널" };
const dayFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" });
// 같은 분에 보낸 메시지인지 비교할 때만 쓴다. 화면에 보이는 시각은 직원의 표시 방식(useClock)을 따른다.
const minuteKey = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dateKey = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });

function timestamp(value: string, clock: Clock) {
  const date = new Date(value);
  return dateKey.format(date) === dateKey.format(new Date()) ? clock.time(date) : dayFormat.format(date);
}

// 대화에서 돌아갈 목록 주소. 업무 작성처럼 메신저 밖을 다녀와도 남도록 이 탭에 직원별로 적어 둔다.
const listKey = (employeeId: string) => "work-os.messenger-list." + employeeId;
function rememberedList(employeeId: string | undefined) {
  try {
    const saved = employeeId ? window.sessionStorage.getItem(listKey(employeeId)) : null;
    return saved && /^#messenger(\?|$)/.test(saved) ? saved : "#messenger";
  } catch { return "#messenger"; }
}

// 대화 종류 필터도 목록 주소에 담아, 대화나 업무 작성을 다녀와도 고른 종류가 남게 한다.
const listKinds = ["dm", "group", "department"];
function listQueryOf(href: string) { return new URLSearchParams(href.split("?")[1] ?? ""); }
function listKind(href: string) {
  const kind = listQueryOf(href).get("kind");
  return kind && listKinds.includes(kind) ? kind : "all";
}
function listAddress(options: { unread?: boolean; kind: string; base?: string }) {
  const query = options.base ? listQueryOf(options.base) : new URLSearchParams();
  if (options.unread !== undefined) { if (options.unread) query.set("filter", "unread"); else query.delete("filter"); }
  if (options.kind === "all") query.delete("kind"); else query.set("kind", options.kind);
  const text = query.toString();
  return "#messenger" + (text ? "?" + text : "");
}

function conversationHref(id: string, options: Record<string, string> = {}) {
  const query = new URLSearchParams(options).toString();
  return "#messenger/" + encodeURIComponent(id) + (query ? "?" + query : "");
}

function failure(error: unknown) {
  return error instanceof Error ? error.message : "요청을 처리하지 못했습니다. 다시 시도해 주세요.";
}

function ConversationIcon({ conversation, workspace }: { conversation: VisibleConversation; workspace: WorkspaceSnapshot }) {
  if (conversation.kind === "dm") {
    const peer = workspace.employees.find(employee => employee.id === conversation.peerId);
    return <span aria-hidden="true" className="ms-channel-icon ms-person-icon" data-color={peer?.avatar}>{conversation.title.slice(0, 1)}</span>;
  }
  const Icon = conversation.kind === "department" ? Hash : UsersRound;
  return <span aria-hidden="true" className="ms-channel-icon" data-kind={conversation.kind}><Icon size={18} strokeWidth={1.7} /></span>;
}

function StartConversation({ workspace, onClose, initialPeer }: {
  workspace: WorkspaceSnapshot; onClose: () => void; initialPeer?: string;
}) {
  const [group, setGroup] = useState(false);
  const [query, setQuery] = useState("");
  const [title, setTitle] = useState("");
  const [ids, setIds] = useState<string[]>(initialPeer ? [initialPeer] : []);
  const [busy, setBusy] = useState(false);
  const [createdId, setCreatedId] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  const alive = useRef(false);
  const requestId = useRef("");
  const current = workspace.current!;
  const staff = workspace.employees.filter(employee => employee.active && employee.id !== current.id);
  const matches = staff.filter(employee => employee.name.includes(query.trim()));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!createdId || !workspace.activity.conversations.some(item => item.id === createdId)) return;
    onClose();
    window.location.hash = conversationHref(createdId);
  }, [createdId,workspace.activity.conversations,onClose]);
  function select(id: string) {
    setIds(previous => group ? previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id] : [id]);
    setError("");
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!ids.length || pending.current) return;
    setBusy(true);
    pending.current = true;
    setError("");
    try {
      if (group && !requestId.current) requestId.current = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      const id = group ? await createGroupConversation(current.id, { title, memberIds: ids, requestId: requestId.current })
        : await ensureDirectConversation(current.id, ids[0]);
      if (alive.current) setCreatedId(id);
    } catch (cause) {
      pending.current = false;
      if (alive.current) { setError(failure(cause)); setBusy(false); }
    }
  }
  return <Dialog title="새 대화" onClose={onClose}>
    <form className="ms-create" onSubmit={create}>
      <div className="ms-create-modes" role="group" aria-label="대화 종류">
        {[false, true].map(isGroup => <button type="button" key={String(isGroup)} aria-pressed={isGroup === group} onClick={() => {
          if (group === isGroup) return;
          setGroup(isGroup); setError(""); if (!isGroup) setIds(previous => previous.slice(0, 1));
        }}>{isGroup ? "그룹 채팅" : "개인 메시지"}</button>)}
      </div>
      {group && <label className="ms-field">그룹 이름<input value={title} maxLength={60} required onChange={event => setTitle(event.target.value)} placeholder="그룹 이름 입력" /></label>}
      <label className="ms-field">직원 검색<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="이름으로 찾기" /></label>
      {group && <p className="ms-selection-count">초대할 직원 {ids.length}명</p>}
      <div className="ms-people" role="group" aria-label="대화 참여자">
        {matches.map(employee => <label key={employee.id}>
          <span className="ms-channel-icon ms-person-icon" data-color={employee.avatar} aria-hidden="true">{employee.name.slice(0, 1)}</span>
          <span><strong>{employee.name}</strong><small>{employeeDetail(employee, staff, workspace.departments)}</small></span>
          <input name="ms-person" type={group ? "checkbox" : "radio"} value={employee.id} checked={ids.includes(employee.id)} onChange={() => select(employee.id)} />
        </label>)}
        {!matches.length && <p className="ms-empty-text">선택할 수 있는 직원이 없습니다.</p>}
      </div>
      {error && <p role="alert" className="ms-error">{error}</p>}
      <div className="dialog-buttons"><button className="quiet-button" type="button" onClick={onClose}>취소</button>
        <button className="primary-button" type="submit" disabled={busy || !ids.length || (group && !title.trim())}>{busy ? "여는 중…" : "대화 시작"}</button></div>
    </form>
  </Dialog>;
}

function SearchPane({workspace, query, setQuery, position}: {
  workspace: WorkspaceSnapshot; query: string; setQuery: (query: string) => void; position: RefObject<number>;
}) {
  const resultsPane = useRef<HTMLDivElement>(null);
  const clock = useClock();
  useLayoutEffect(() => { if (resultsPane.current) resultsPane.current.scrollTop = position.current; }, [position,query]);
  const needle = query.trim().toLocaleLowerCase("ko-KR");
  const results = needle ? workspace.activity.messages.filter(message => !message.deletedAt && message.body.toLocaleLowerCase("ko-KR").includes(needle)) : [];
  return <section className="ms-search-pane" aria-label="메시지 검색">
    <div className="ms-pane-header"><a className="ms-tool ms-back" href="#messenger" aria-label="대화 목록으로"><ArrowLeft size={19}/></a><h2>메시지 검색</h2></div>
    <div className="ms-search-content">
      <label className="ms-search-input"><Search size={17} aria-hidden="true"/><input aria-label="메시지 검색어" type="search" value={query}
        autoFocus placeholder="참여 중인 대화에서 검색" onChange={event => { position.current = 0; setQuery(event.target.value); }} /></label>
      <p className="ms-search-count" role="status">{needle ? `검색 결과 ${results.length}개` : "찾으려는 메시지의 내용을 입력하세요."}</p>
      <div className="ms-results" ref={resultsPane} onScroll={event => { position.current = event.currentTarget.scrollTop; }}>
        {results.map(message => {
          const channel = workspace.activity.conversations.find(conversation => conversation.id === message.conversationId);
          const author = workspace.employees.find(employee => employee.id === message.authorId);
          const start = message.body.toLocaleLowerCase("ko-KR").indexOf(needle);
          const before = message.body.slice(Math.max(0,start - 40), start);
          const after = message.body.slice(start + needle.length, start + needle.length + 80);
          return <a key={message.id} href={conversationHref(message.conversationId,{message:message.id,from:"search"})}>
            <div><strong>{channel?.title}</strong><small>{author?.name} · {timestamp(message.createdAt, clock)}{message.threadRootId ? " · 스레드" : ""}</small></div>
            <span>{start > 40 ? "…" : ""}{before}<mark>{message.body.slice(start,start + needle.length)}</mark>{after}{start+needle.length+after.length < message.body.length ? "…" : ""}</span>
          </a>;
        })}
      </div>
      {needle && !results.length && <p className="ms-empty-text">일치하는 메시지가 없습니다.</p>}
    </div>
  </section>;
}

interface FeedProps {
  workspace: WorkspaceSnapshot;
  conversation: VisibleConversation;
  all: VisibleMessage[];
  rows: VisibleMessage[];
  focusId?: string;
  root?: VisibleMessage;
  reply?: VisibleMessage;
  closeHref?: string;
  listHref?: string;
  fromSearch: boolean;
  nameDetail: NameDetail;
  onSettings?: () => void;
  rememberThreadOpener: () => void;
}

// 같은 사람이 5분 안에 이어 보낸 메시지는 한 묶음으로 보고 아바타와 이름을 첫 말풍선에만 둔다.
const RUN_GAP = 5 * 60_000;
function sameRun(a: VisibleMessage | undefined, b: VisibleMessage | undefined) {
  return Boolean(a && b && !a.system && !b.system && !a.deletedAt && !b.deletedAt && a.authorId === b.authorId
    && dateKey.format(new Date(a.createdAt)) === dateKey.format(new Date(b.createdAt))
    && Math.abs(Date.parse(b.createdAt) - Date.parse(a.createdAt)) < RUN_GAP);
}

function ChatPane({workspace,conversation,all,rows,focusId,root,reply,closeHref,listHref="#messenger",fromSearch,nameDetail,onSettings,rememberThreadOpener}: FeedProps) {
  const [editing, setEditing] = useState<VisibleMessage | null>(null);
  const [error,setError] = useState("");
  const [retryRead, setRetryRead] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const previousFocus = useRef<string | undefined>(undefined);
  const previousLast = useRef<string | undefined>(undefined);
  const wasVisible = useRef(false);
  const followLatest = useRef(true);
  // 대화를 연 뒤에 도착하거나 보낸 메시지만 등장 모션을 준다. 처음부터 있던 메시지는 그대로 둔다.
  const [initialIds] = useState(() => new Set(rows.map(message => message.id)));
  const current = workspace.current!;
  const thread = Boolean(root);
  const selected = focusId ? rows.find(message => message.id === focusId) : undefined;
  const last = rows.at(-1);
  const unreadKey = JSON.stringify(rows.filter(message => message.unread && !message.deletedAt).map(message => message.id));
  const activeParticipants = workspace.employees.filter(employee => conversation.activeMemberIds.includes(employee.id));
  const threadOptions = fromSearch ? {from:"search"} : undefined;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    const scroller = scroll.current;
    if (!scroller) return;
    const syncScroll = () => {
      if (!scroller.clientHeight) { wasVisible.current = false; return; }
      const target = selected && Array.from(scroller.querySelectorAll<HTMLElement>("[data-message-id]"))
        .find(node => node.dataset.messageId === selected.id);
      if (target && (previousFocus.current !== selected?.id || !wasVisible.current)) {
        scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16;
      } else if (previousLast.current !== last?.id && (followLatest.current || last?.authorId === current.id)) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      wasVisible.current = true;
      previousFocus.current = selected?.id;
      previousLast.current = last?.id;
    };
    syncScroll();
    const observer = new ResizeObserver(syncScroll);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selected?.id, last?.id, last?.authorId, current.id]);

  useEffect(() => {
    const panel = scroll.current;
    const unread: string[] = JSON.parse(unreadKey);
    if (!panel || !unread.length) return;
    const candidates = Array.from(panel.querySelectorAll<HTMLElement>("[data-message-id]")).filter(node => unread.includes(node.dataset.messageId!));
    let disposed = false;
    const sent = new Set<string>();
    function flush() {
      if (disposed || document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return;
      const bounds = panel!.getBoundingClientRect();
      if (!bounds.height || !bounds.width) return;
      const ids = candidates.filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.height > 0 && rect.width > 0
          && rect.bottom > Math.max(bounds.top, 0) && rect.top < Math.min(bounds.bottom, innerHeight)
          && rect.right > Math.max(bounds.left, 0) && rect.left < Math.min(bounds.right, innerWidth);
      }).map(node => node.dataset.messageId!).filter(id => !sent.has(id));
      if (!ids.length) return;
      ids.forEach(id => sent.add(id));
      markMessagesRead(current.id, conversation.id, ids).catch(cause => {
        if (!disposed) setError(failure(cause));
      });
    }
    const observer = new IntersectionObserver(flush, { root: panel, threshold: 0 });
    candidates.forEach(node => observer.observe(node));
    const dialogs = new MutationObserver(records => {
      if (records.some(record => record.target instanceof HTMLDialogElement ||
        Array.from(record.removedNodes).some(node => node instanceof HTMLDialogElement))) flush();
    });
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"], childList: true });
    document.addEventListener("visibilitychange", flush);
    panel.addEventListener("pointerdown", flush, true);
    flush();
    return () => {
      disposed = true;
      observer.disconnect();
      dialogs.disconnect();
      document.removeEventListener("visibilitychange", flush);
      panel.removeEventListener("pointerdown", flush, true);
    };
  }, [conversation.id,current.id,unreadKey,retryRead]);

  function openThread(message: VisibleMessage, replying: boolean) {
    if (!thread) rememberThreadOpener();
    const options: Record<string,string> = { ...threadOptions, thread:message.threadRootId ?? message.id };
    if (replying) options.reply = message.id;
    window.location.hash = conversationHref(conversation.id,options);
  }
  const editTarget = editing && all.some(message => message.id === editing.id && !message.deletedAt) ? editing : null;
  const context: ComposerContext | null = editTarget ? {kind:"edit",message:editTarget} : reply ? {kind:"reply",message:reply} : null;
  const previousContext = useRef<string | undefined>(undefined);
  const contextMessage = context?.message.id;
  useLayoutEffect(() => {
    if (previousContext.current && !contextMessage) {
      scroll.current?.parentElement?.querySelector("textarea")?.focus({preventScroll:true});
    }
    previousContext.current = contextMessage;
  }, [contextMessage]);
  const baseThread = root ? conversationHref(conversation.id,{...threadOptions,thread:root.id}) : null;
  function cancelContext() {
    if (editTarget) setEditing(null);
    else if (reply && baseThread) window.location.hash = baseThread;
  }
  async function submit(value: ComposerValue) {
    const origin = window.location.hash;
    if (editTarget) {
      await editMessage(current.id,editTarget.id,{body:value.body,mentionIds:value.mentionIds,expectedBody:editTarget.body,expectedEditedAt:editTarget.editedAt});
      if (mounted.current && window.location.hash === origin) setEditing(null);
      return;
    }
    const parent = reply ?? root;
    await sendMessage(current.id,{conversationId:conversation.id,body:value.body,mentionIds:value.mentionIds,requestId:value.requestId,
      attachments:value.files.map(file => ({name:file.name,blob:file})),replyToId:parent?.id,threadRootId:root?.id});
    if (mounted.current && window.location.hash === origin && reply && baseThread) window.location.hash = baseThread;
  }
  async function taskSource(message: VisibleMessage) {
    const origin = window.location.hash;
    try {
      await resolveTaskSource(current.id,message.id);
      if (mounted.current && window.location.hash === origin) window.location.hash = "#tasks/new?" + new URLSearchParams({conversation:conversation.id,message:message.id});
    } catch (cause) { if (mounted.current && window.location.hash === origin) setError(failure(cause)); }
  }

  return <section className={thread ? "ms-thread" : "ms-conversation"} aria-label={thread ? "스레드" : "대화"}>
    <div className="ms-pane-top">
      <div className="ms-pane-header">
        <a className={thread ? "ms-tool ms-mobile-back" : "ms-tool ms-mobile-back ms-list-back"} href={thread ? closeHref : listHref} aria-label={thread ? "대화로 돌아가기" : "대화 목록으로"}><ArrowLeft size={19}/></a>
        {thread ? <><h2 tabIndex={-1}>스레드</h2><span className="ms-header-secondary">{conversation.title}</span>
          <a className="ms-tool ms-thread-close" href={closeHref} aria-label="스레드 닫기"><X size={18}/></a></> :
          <><ConversationIcon conversation={conversation} workspace={workspace}/><div className="ms-room-title"><h2 tabIndex={-1} title={conversation.title}>{conversation.title}</h2>
            <small>{kindLabels[conversation.kind]} · 참여자 {conversation.memberIds.length}명</small></div>
            <a className="ms-tool ms-header-search" href="#messenger?search=1" aria-label="대화에서 메시지 검색"><Search size={18}/></a>
            <button className="ms-tool ms-header-settings" type="button" aria-label="대화 설정" title="대화 설정" onClick={onSettings}><Settings2 size={18}/></button></>}
      </div>
      {fromSearch && <a className="ms-result-back" href="#messenger?search=1"><ArrowLeft size={13}/>검색 결과로</a>}
    </div>
    <div className="ms-feed" ref={scroll} aria-label={thread ? "스레드 메시지" : "대화 메시지"}
      onScroll={event => { const el=event.currentTarget; followLatest.current=el.scrollHeight-el.clientHeight-el.scrollTop < 48; }}>
      {!rows.length && <p className="ms-empty-text">아직 메시지가 없습니다. 첫 메시지를 보내세요.</p>}
      {rows.map((message,index) => {
        const day = dayFormat.format(new Date(message.createdAt));
        const previous = rows[index-1];
        const firstDay = !previous || dayFormat.format(new Date(previous.createdAt)) !== day;
        // 스레드에서는 원문과 첫 답글 사이에 구분선이 있으므로 둘을 한 묶음으로 잇지 않는다.
        const next = thread && index === 0 ? undefined : rows[index+1];
        const grouped = !(thread && index === 1) && sameRun(previous,message);
        const showTime = !(sameRun(message,next) && minuteKey.format(new Date(message.createdAt)) === minuteKey.format(new Date(next!.createdAt)));
        return <div className="ms-feed-entry" key={message.id} data-new={initialIds.has(message.id) ? undefined : "true"}>
          {!thread && firstDay && <div className="ms-date-divider"><span>{day}</span></div>}
          {thread && index === 1 && <div className="ms-thread-divider">답글 {rows.length-1}개</div>}
          {message.system ? <p className="ms-system"><span>{systemText(message,workspace.employees)}</span></p> :
          <MessageRow workspace={workspace} message={message} replyTo={all.find(item => item.id === message.replyToId)}
            grouped={grouped} showTime={showTime} direct={conversation.kind === "dm"} nameDetail={nameDetail}
            replyCount={all.filter(item => item.threadRootId === message.id && !item.deletedAt).length}
            highlighted={selected?.id === message.id} inThread={thread}
            linkedTasks={workspace.activity.tasks.filter(task => task.source?.messageId === message.id)}
            onReply={() => openThread(message,true)} onThread={() => openThread(message,false)} onEdit={() => setEditing(message)}
            onTask={() => { void taskSource(message); }} onOpenTask={id => { window.location.hash="#tasks/"+encodeURIComponent(id); }}
            onDelete={() => deleteMessage(current.id,message.id,message.editedAt)}
            onReact={emoji => toggleMessageReaction(current.id,message.id,emoji,!message.reactions.some(reaction=>reaction.emoji===emoji && reaction.employeeId===current.id))}
            onAttachment={id => readAttachment(current.id,message.id,id)} />}
        </div>;
      })}
    </div>
    {error && <div className="ms-feedback" role="alert">{error}<button type="button" onClick={()=>{setError("");setRetryRead(count=>count+1);}}>확인</button></div>}
    {conversation.kind === "dm" && activeParticipants.length < 2 ? <p className="ms-compose-note">비활성 직원에게 새 메시지를 보낼 수 없습니다.</p> :
      root?.deletedAt && !reply && !editing ? <p className="ms-compose-note">답글의 답장 메뉴에서 대화를 이어갈 수 있습니다.</p> :
      <MessageComposer key={context ? context.kind + context.message.id : "new"} context={context} participants={activeParticipants}
        departments={workspace.departments} thread={thread} onCancelContext={cancelContext} onSubmit={submit}/>}
  </section>;
}

export function MessengerWorkspace({workspace,itemId,params}: {workspace:WorkspaceSnapshot; itemId?:string; params:URLSearchParams}) {
  const surface = useRef<HTMLDivElement>(null);
  const threadOpener = useRef<HTMLElement | null>(null);
  const previousPane = useRef<{conversation?:string;thread?:string}>({});
  const [creating,setCreating] = useState(false);
  const [search,setSearch] = useState("");
  const [settingsFor,setSettingsFor] = useState<string | null>(null);
  const searchPosition = useRef(0);
  // 대화에서 목록으로 돌아갈 때 보고 있던 ‘안 읽음’·대화 종류·직원 필터를 그대로 연다.
  const ownerId = workspace.current?.id;
  const [listHref,setListHref] = useState(() => rememberedList(ownerId));
  // 이름 옆에 직급·부서를 붙일지는 직원마다 이 브라우저에 기억한다.
  const [names,setNames] = useState(() => ({owner:ownerId,value:readNameDetail(ownerId)}));
  if (names.owner !== ownerId) setNames({owner:ownerId,value:readNameDetail(ownerId)});
  const nameDetail = names.value;
  function chooseNameDetail(value: NameDetail) {
    setNames({owner:ownerId,value});
    if (ownerId) saveNameDetail(ownerId,value);
  }
  const listQuery = params.toString();
  const openList = !itemId && !params.has("search") ? "#messenger" + (listQuery ? "?" + listQuery : "") : null;
  if (openList && openList !== listHref) setListHref(openList);
  useEffect(() => {
    if (!openList || !ownerId) return;
    try { window.sessionStorage.setItem(listKey(ownerId), openList); } catch { /* 저장하지 못하면 이번 화면에서만 기억한다. */ }
  }, [openList, ownerId]);
  // PC에서는 대화를 연 채로도 목록이 보이므로, 그때는 기억해 둔 목록 주소의 대화 종류를 쓴다.
  const kind = listKind(openList ?? listHref);
  function chooseKind(value: string) {
    // 필터 링크를 누른 직후처럼 주소는 바뀌었지만 아직 다시 그리기 전일 수 있으므로 지금 주소를 기준으로 한다.
    const now = window.location.hash;
    const onList = /^#messenger(\?|$)/.test(now) && !listQueryOf(now).has("search");
    const next = listAddress({ kind: value, base: onList ? now : listHref });
    if (onList) { window.location.replace(next); return; }
    setListHref(next);
    try { if (ownerId) window.sessionStorage.setItem(listKey(ownerId), next); } catch { /* 저장하지 못하면 이번 화면에서만 기억한다. */ }
  }
  const current = workspace.current;
  const {messages,conversations} = workspace.activity;
  const searchMode = !itemId && params.has("search");
  const personId = params.get("employee");
  const employee = workspace.employees.find(person => person.id === personId);
  const unreadOnly = params.get("filter") === "unread";
  const selected = conversations.find(item => item.id === itemId);
  const all = messages.filter(message => message.conversationId === selected?.id);
  const targetId = params.get("message");
  const target = all.find(message => message.id === targetId);
  const threadId = params.get("thread") ?? target?.threadRootId;
  const root = all.find(message => message.id === threadId && !message.threadRootId);
  const replyId = params.get("reply");
  const reply = all.find(message => message.id === replyId && !message.deletedAt && (message.threadRootId ?? message.id) === root?.id);
  const fromSearch = params.get("from") === "search";
  const screen = searchMode ? "search" : root ? "thread" : selected ? "chat" : "list";
  const available = Boolean(current && (!itemId || selected) && (!personId || employee) &&
    (!targetId || (target && !target.deletedAt)) && (!threadId || root) && (!replyId || reply) &&
    (!root || !target || (target.threadRootId ?? target.id) === root.id));
  useLayoutEffect(() => {
    const element = surface.current;
    if (!element) return;
    const viewport = window.visualViewport;
    const measure = () => {
      // 일부 모바일 키보드는 레이아웃 높이를 유지한 채 보이는 영역만 줄인다.
      const height = viewport && viewport.scale === 1 ? viewport.height : window.innerHeight;
      element.style.setProperty("--ms-visible-height", height + "px");
      element.dataset.compact = String(window.innerWidth < 768 && height <= 500);
    };
    measure();
    viewport?.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    return () => {
      viewport?.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
    };
  }, [available]);

  useLayoutEffect(() => {
    const element = surface.current;
    const previous = previousPane.current;
    previousPane.current = {conversation:selected?.id,thread:root?.id};
    if (!element) return;
    let destination: HTMLElement | null = null;
    if (screen === "thread") {
      destination = element.querySelector(".ms-thread h2");
    } else if (screen === "chat") {
      if (previous.thread && previous.conversation === selected?.id) {
        const opener = threadOpener.current;
        destination = opener?.isConnected && opener.getClientRects().length ? opener :
          Array.from(element.querySelectorAll<HTMLElement>(".ms-conversation [data-message-id]"))
            .find(row => row.dataset.messageId === previous.thread)?.querySelector(".mr-more") ?? null;
      }
      threadOpener.current = null;
      destination ??= element.querySelector(".ms-conversation h2");
    } else if (screen === "list" && previous.conversation) {
      const href = conversationHref(previous.conversation);
      destination = Array.from(element.querySelectorAll<HTMLAnchorElement>(".ms-channel-link"))
        .find(link => link.hash === href) ?? element.querySelector(".ms-side-header h1");
    }
    destination?.focus({preventScroll:true});
  }, [screen,selected?.id,root?.id]);

  function rememberThreadOpener() {
    const active = document.activeElement;
    threadOpener.current = active instanceof HTMLElement && active.matches(".mr-more, .mr-thread-link") ? active : null;
  }
  if (!current) return null;
  if (!available) {
    return <div className="ms-unavailable"><Unavailable back="#messenger" label="대화 목록으로"/></div>;
  }
  const liveMessages = messages.filter(message => !message.deletedAt);
  const listRows = conversations.map(channel => {
    const inChannel = liveMessages.filter(message => message.conversationId === channel.id);
    return {channel, latest:inChannel[0], unread:inChannel.filter(message => message.unread).length};
  }).filter(({channel,unread}) => (!employee || (channel.kind === "dm" && channel.peerId === employee.id))
    && (!unreadOnly || unread > 0) && (kind === "all" || channel.kind === kind || Boolean(employee)))
    .sort((a,b) => (b.latest?.createdAt ?? "").localeCompare(a.latest?.createdAt ?? "") || a.channel.title.localeCompare(b.channel.title,"ko"));
  const mainRows = all.filter(message=>!message.threadRootId).reverse();
  const threadRows = root ? [root,...all.filter(message=>message.threadRootId === root.id).reverse()] : [];
  const focusInRoom = target?.threadRootId ?? target?.id ?? root?.id;
  const closeHref = selected && root ? conversationHref(selected.id,root.deletedAt ? {} : {message:root.id,...(fromSearch ? {from:"search"} : {})}) : undefined;

  return <div className="ms-workspace" ref={surface} data-screen={screen}>
    <aside className="ms-sidebar" aria-label="대화 목록">
      <div className="ms-side-header">
        <h1 tabIndex={-1}>메신저</h1>
        <button className="ms-tool ms-new" type="button" title="새 대화" aria-label="새 대화" onClick={()=>setCreating(true)}><SquarePen size={19}/></button>
      </div>
      <div className="ms-list-tools">
        <a className="ms-search-link" href="#messenger?search=1" aria-label="메시지 검색"><Search size={16}/>메시지 검색</a>
        {!employee && <div className="ms-list-filters">
          <a href={listAddress({unread:false,kind})} aria-current={!unreadOnly ? "page" : undefined}>전체</a>
          <a href={listAddress({unread:true,kind})} aria-current={unreadOnly ? "page" : undefined}>안 읽음</a>
          <select aria-label="대화 종류 필터" value={kind} onChange={event=>chooseKind(event.target.value)}>
            <option value="all">모든 종류</option><option value="dm">개인 메시지</option><option value="group">그룹 채팅</option><option value="department">부서 채널</option>
          </select>
        </div>}
        {employee && <div className="ms-person-filter"><span>{employee.name}님과의 1:1 대화</span><a href="#messenger" aria-label="직원 필터 해제"><X size={15}/></a></div>}
      </div>
      <div className="ms-channel-list">
        {(["dm","group","department"] as const).map(channelKind=>{
          const category = listRows.filter(row=>row.channel.kind===channelKind);
          return category.length ? <section className="ms-category" key={channelKind}>
            <h2>{kindLabels[channelKind]} <span>{category.length}</span></h2>
            {category.map(({channel,latest,unread})=>{
              const author = workspace.employees.find(person => person.id === latest?.authorId)?.name;
              const preview = !latest ? "아직 메시지가 없습니다." : latest.system ? systemText(latest,workspace.employees)
                : (author ? author+" · " : "") + (latest.body || "첨부파일");
              return <a className="ms-channel-link" key={channel.id} href={conversationHref(channel.id)} aria-current={channel.id===selected?.id ? "page" : undefined}>
                <ConversationIcon conversation={channel} workspace={workspace}/>
                <span className="ms-channel-line">
                  <strong>{channel.title}</strong>
                  <small>{preview}</small>
                </span>
                {unread>0 && <span className="ms-unread-count" key={unread} aria-label={`읽지 않은 메시지 ${unread}개`}>{unread}</span>}
              </a>;
            })}
          </section> : null;
        })}
        {!listRows.length && <div className="ms-list-empty">
          <p>{unreadOnly ? "읽지 않은 대화가 없습니다." : "표시할 대화가 없습니다."}</p>
          {employee?.active && employee.id!==current.id && !conversations.some(channel=>channel.kind==="dm" && channel.peerId===employee.id)
            && <button type="button" onClick={()=>setCreating(true)}>개인 대화 시작</button>}
        </div>}
      </div>
    </aside>
    {searchMode ? <SearchPane workspace={workspace} query={search} setQuery={setSearch} position={searchPosition}/> :
      selected ? <>
        <ChatPane key={selected.id} workspace={workspace} conversation={selected} all={all} rows={mainRows}
          focusId={focusInRoom} fromSearch={fromSearch && !root} listHref={listHref} nameDetail={nameDetail}
          onSettings={()=>setSettingsFor(selected.id)} rememberThreadOpener={rememberThreadOpener}/>
        {root && <ChatPane key={selected.id+":"+root.id} workspace={workspace} conversation={selected} all={all} rows={threadRows}
          root={root} reply={reply} focusId={target?.id} closeHref={closeHref} fromSearch={fromSearch} nameDetail={nameDetail}
          rememberThreadOpener={rememberThreadOpener}/>}
      </> : <section className="ms-welcome">
        <span className="ms-welcome-icon"><MessagesSquare size={32} strokeWidth={1.6} aria-hidden="true"/></span>
        <h2>대화를 선택하세요</h2><p>목록에서 대화를 열거나 직원과 새 대화를 시작하세요.</p>
        <button type="button" className="ms-start-button" onClick={()=>setCreating(true)}><SquarePen size={16}/>새 대화 시작</button>
      </section>}
    {creating && <StartConversation workspace={workspace} initialPeer={employee?.id} onClose={()=>setCreating(false)}/>}
    {selected && settingsFor === selected.id && <ConversationSettings workspace={workspace} conversation={selected}
      nameDetail={nameDetail} onNameDetail={chooseNameDetail} onClose={()=>setSettingsFor(null)}
      onLeft={()=>{ setSettingsFor(null); window.location.replace(listHref); }}/>}
  </div>;
}
