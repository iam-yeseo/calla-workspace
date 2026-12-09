"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bell, Check, ChevronRight, ClipboardList, MessageSquare } from "lucide-react";
import { openNotification, type WorkspaceSnapshot } from "../lib/workspace";
import { Unavailable } from "./ActivityWorkspace";
import "./notification-center.css";

const day = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "short",
});
const time = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function OpenNotification({ actorId, id }: { actorId: string; id: string }) {
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const origin = window.location.hash;
    async function open() {
      try {
        const target = await openNotification(actorId, id);
        if (!current || window.location.hash !== origin) return;
        const href = target.kind === "task"
          ? "#tasks/" + encodeURIComponent(target.taskId)
          : "#messenger/" + encodeURIComponent(target.conversationId) + "?" + new URLSearchParams({message: target.messageId});
        window.location.replace(href);
      } catch (cause) {
        if (current) setError(cause instanceof Error ? cause.message : "알림을 열지 못했습니다. 다시 시도해 주세요.");
      }
    }
    void open();
    return () => { current = false; };
  }, [actorId, id, attempt]);
  return <section className="nc-page">
    <a className="nc-back" href="#notifications"><ArrowLeft size={16} />알림 목록으로</a>
    <h1>알림 센터</h1>
    {error ? <div className="nc-empty"><p role="alert">{error}</p>
      <button type="button" onClick={() => { setError(""); setAttempt(value => value + 1); }}>다시 시도</button>
    </div> : <p role="status">알림을 여는 중입니다…</p>}
  </section>;
}

export function NotificationCenter({ workspace, itemId }: { workspace: WorkspaceSnapshot; itemId?: string }) {
  const { notifications, uncheckedNotificationCount } = workspace.activity;
  const list = useRef<HTMLElement>(null);
  const actorId = workspace.current?.id;
  useEffect(() => {
    const point = window.history.state?.workOsNotification;
    if (itemId || !actorId || point?.actorId !== actorId) return;
    const frame = requestAnimationFrame(() => {
      const row = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("[data-notification-id]") ?? [])
        .find(button => button.dataset.notificationId === point.id);
      if (row) {
        window.scrollTo(0, point.scroll);
        row.focus({preventScroll:true});
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [itemId, actorId]);
  if (!workspace.current) return null;
  if (itemId) {
    if (!notifications.some(item => item.id === itemId)) return <Unavailable back="#notifications" label="알림 목록으로" />;
    return <OpenNotification key={itemId} actorId={workspace.current.id} id={itemId} />;
  }
  const days = new Map<string, typeof notifications>();
  for (const item of notifications) {
    const date = day.format(new Date(item.createdAt));
    const entries = days.get(date);
    if (entries) entries.push(item);
    else days.set(date, [item]);
  }
  return <section className="nc-page" ref={list}>
    <header><h1 className="mobile-title-dup">알림 센터</h1><p>미확인 <strong>{uncheckedNotificationCount}</strong>개</p></header>
    {Array.from(days, ([date, entries]) => <section className="nc-group" key={date}>
      <h2>{date}</h2>
      <ul>{entries.map(item => {
        const isTask = item.kind === "task";
        const Icon = isTask ? ClipboardList : MessageSquare;
        const owner = workspace.employees.find(person => person.id === item.actorId);
        return <li key={item.id}>
          <button className="nc-row" type="button" data-notification-id={item.id} data-unchecked={!item.checkedAt}
            onClick={() => {
              window.history.replaceState({...history.state, workOsNotification:{actorId, id:item.id, scroll:window.scrollY}}, "");
              window.location.hash = "#notifications/" + encodeURIComponent(item.id);
            }}>
            <span className="nc-icon" data-task={isTask}><Icon size={19} aria-hidden="true" /></span>
            <span className="nc-copy">
              <span className="nc-meta">{isTask ? "업무 요청" : "메시지"}{owner && owner.name !== item.title && <> · {owner.name}</>}</span>
              <strong>{item.title}</strong>
              {item.body && <span className="nc-preview">{item.body}</span>}
            </span>
            <span className="nc-side"><time dateTime={item.createdAt}>{time.format(new Date(item.createdAt))}</time>
              <span className="nc-state">{item.checkedAt ? <><Check size={12} />확인함</> : "미확인"}</span></span>
            <ChevronRight size={16} className="nc-arrow" aria-hidden="true" />
          </button>
        </li>;
      })}</ul>
    </section>)}
    {!days.size && <div className="nc-empty"><Bell size={28} aria-hidden="true" /><h2>받은 알림이 없습니다</h2>
      <p>새 메시지와 나에게 배정된 업무가 여기에 표시됩니다.</p></div>}
  </section>;
}
