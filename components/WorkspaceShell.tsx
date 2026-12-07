"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeftRight, Bell, CalendarDays, ChevronDown,
  ChevronRight, ChevronsUpDown, CircleEllipsis, ClipboardList, ContactRound,
  House, ListTree, LogOut, Megaphone, MessagesSquare,
  ShieldCheck, UserRound,
  type LucideIcon,
} from "lucide-react";
import { hasAdminAccess, type WorkspaceSnapshot } from "../lib/workspace";
import { Brand } from "./Brand";
import { AdminWorkspace } from "./AdminWorkspace";
import { Dashboard } from "./Dashboard";
import { MessengerWorkspace } from "./MessengerWorkspace";
import { TaskRequestForm } from "./TaskRequestForm";
import { TasksWorkspace } from "./TasksWorkspace";
import { WorkLogWorkspace } from "./WorkLogWorkspace";
import { OrganizationWorkspace } from "./OrganizationWorkspace";
import { Unavailable } from "./ActivityWorkspace";
import { CalendarWorkspace } from "./CalendarWorkspace";
import { NoticesWorkspace } from "./NoticesWorkspace";
import { NotificationCenter } from "./NotificationCenter";
import { Shortcuts } from "./ExternalShortcuts";
import "./workspace-shell.css";

type PageId = "home" | "messenger" | "tasks" | "calendar" | "organization" | "directory" | "notices" | "admin" | "notifications" | "more";

interface Module {
  title: string;
  icon: LucideIcon;
}

const pages: Record<PageId, Module> = {
  home: { title: "홈", icon: House },
  messenger: { title: "메신저", icon: MessagesSquare },
  tasks: { title: "업무", icon: ClipboardList },
  calendar: { title: "캘린더", icon: CalendarDays },
  organization: { title: "조직", icon: ListTree },
  directory: { title: "직원 목록", icon: ContactRound },
  notices: { title: "전사 공지사항", icon: Megaphone },
  admin: { title: "관리자", icon: ShieldCheck },
  notifications: { title: "알림 센터", icon: Bell },
  more: { title: "더보기", icon: CircleEllipsis },
};
const navPages: PageId[] = ["home", "messenger", "tasks", "calendar", "organization"];
const mobilePages: PageId[] = ["home", "messenger", "tasks", "calendar", "more"];
function subscribeHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

function readHash() {
  return window.location.hash.replace(/^#\/?/, "") || "home";
}

function isPage(value: string): value is PageId {
  return Object.hasOwn(pages, value);
}

function readRouteSegment(value: string | undefined) {
  if (value === undefined) return undefined;
  try { return decodeURIComponent(value); }
  catch { return null; }
}

type Person = NonNullable<WorkspaceSnapshot["current"]>;

function Avatar({ person, large = false }: { person: Person; large?: boolean }) {
  return (
    <span className={large ? "ws-avatar ws-avatar-large" : "ws-avatar"} data-color={person.avatar} aria-hidden="true">
      {person.name.slice(0, 1)}
    </span>
  );
}

interface AccountActions {
  onSwitch: () => void;
  onProfile: () => void;
  onLogout: () => void;
}

function AccountMenu({ person, department, side = false, onProfile, onSwitch, onLogout }: AccountActions & {
  person: Person; department: string; side?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  function invoke(action: () => void) {
    setOpen(false);
    toggle.current?.focus();
    action();
  }
  return (
    <div className={side ? "ws-account ws-account-side" : "ws-account ws-account-top"} ref={container}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button type="button" ref={toggle} className="ws-account-toggle" aria-expanded={open} aria-label={side ? undefined : person.name + " 계정 메뉴"} onClick={() => setOpen(!open)}>
        <Avatar person={person} />
        {side && <span className="ws-account-name"><strong>{person.name}</strong><small>{department}</small><span className="sr-only">계정 메뉴</span></span>}
        {side ? <ChevronsUpDown size={15} /> : <ChevronDown className="ws-account-caret" size={14} />}
      </button>
      {open && <div className="ws-account-menu">
        <button type="button" onClick={() => invoke(onProfile)}><UserRound />내 프로필</button>
        <button type="button" onClick={() => invoke(onSwitch)}><ArrowLeftRight />계정 전환</button>
        <button type="button" onClick={() => invoke(onLogout)}><LogOut />로그아웃</button>
      </div>}
    </div>
  );
}

function ModuleLink({ page, title }: { page: PageId; title?: string }) {
  const { title: name, icon: Icon } = pages[page];
  return (
    <a href={"#" + page} className="ws-module-row">
      <span className="ws-module-icon" data-page={page}><Icon size={20} strokeWidth={1.7} /></span>
      <span className="ws-row-label"><strong>{title ?? name}</strong></span>
      <ChevronRight className="ws-row-arrow" size={16} aria-hidden="true" />
    </a>
  );
}

function More({ admin, shortcuts, onProfile, onSwitch, onLogout }: AccountActions & { admin: boolean } & Pick<WorkspaceSnapshot, "shortcuts">) {
  return <section className="ws-more">
    <h1 className="ws-page-title">더보기</h1>
    <div className="ws-module-list">
      <ModuleLink page="organization" title="조직도" /><ModuleLink page="directory" /><ModuleLink page="notices" />
      {admin && <ModuleLink page="admin" />}
    </div>
    <div className="ws-more-actions">
      <button onClick={onProfile}><UserRound />내 프로필</button>
      <button onClick={onSwitch}><ArrowLeftRight />계정 전환</button>
      <button onClick={onLogout}><LogOut />로그아웃</button>
    </div>
    <Shortcuts shortcuts={shortcuts} />
  </section>;
}

interface ShellProps extends AccountActions {
  workspace: WorkspaceSnapshot;
  onReset: () => void;
}

export function WorkspaceShell({ workspace, onSwitch, onProfile, onLogout, onReset }: ShellProps) {
  const rawPage = useSyncExternalStore(subscribeHash, readHash, () => "home");
  const person = workspace.current;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [rawPage]);
  const admin = hasAdminAccess(workspace.capabilities);
  const [path, query = ""] = rawPage.split("?");
  const [moduleName, segment, extra] = path.split("/");
  const itemId = readRouteSegment(segment);
  const params = new URLSearchParams(query);
  const page = isPage(moduleName) && itemId !== null && extra === undefined && (moduleName !== "admin" || admin) ? moduleName : null;
  const section = page === "directory" || page === "notices" ? "organization" : page;
  const tab = section === "organization" || section === "admin" ? "more" : section;
  const title = page ? pages[page].title : "접근 안내";
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = title + " · Work OS";
    const main = content.current;
    if (main && !main.contains(document.activeElement)) main.focus({preventScroll:true});
  }, [title, person?.id]);
  if (!person?.active) return null;
  const department = workspace.departments.find((item) => item.id === person.departmentId)?.name ?? "소속 미지정";
  const actions = { onProfile, onSwitch, onLogout };
  const unchecked = workspace.activity.uncheckedNotificationCount;
  return (
    <div className="ws-shell" key={person.id}>
      <a className="ws-skip" href="#ws-content" onClick={(event) => { event.preventDefault(); document.getElementById("ws-content")?.focus(); }}>본문으로 건너뛰기</a>
      <aside className="ws-sidebar">
        <a className="ws-brand-link" href="#home" aria-label="Work OS 홈"><Brand /></a>
        <nav className="ws-side-nav" aria-label="메인 메뉴">
          <p className="ws-side-label">워크스페이스</p>
          {(admin ? [...navPages, "admin" as const] : navPages).map((id) => {
            const { icon: Icon, title: label } = pages[id];
            return <a key={id} href={"#" + id} aria-current={section === id ? "page" : undefined}><Icon size={18} />{label}</a>;
          })}
        </nav>
        <div className="ws-sidebar-foot"><Shortcuts shortcuts={workspace.shortcuts} /><AccountMenu person={person} department={department} side {...actions} /></div>
      </aside>
      <div className="ws-main">
        <header className="ws-header">
          <div className="ws-breadcrumb"><span>워크스페이스</span><ChevronRight size={14} /><strong>{title}</strong></div>
          <div className="ws-header-actions">
            <a className="ws-bell" href="#notifications" aria-current={page === "notifications" ? "page" : undefined}>
              <Bell size={19} aria-hidden="true" /><span className="sr-only">{`알림 센터, 미확인 ${unchecked}개`}</span>
              {unchecked > 0 && <span className="ws-bell-count" aria-hidden="true">{unchecked > 99 ? "99+" : unchecked}</span>}
            </a>
            <span className="ws-header-divider" aria-hidden="true" />
            <AccountMenu person={person} department={department} {...actions} />
          </div>
        </header>
        <main id="ws-content" ref={content} aria-label={title} className={page === "messenger" ? "ws-content ws-content-messenger" : "ws-content"} tabIndex={-1}>
          {page === "home" ? <Dashboard workspace={workspace} onProfile={onProfile} />
            : page === "more" ? <More admin={admin} shortcuts={workspace.shortcuts} {...actions} />
            : page === "admin" ? <AdminWorkspace workspace={workspace} onReset={onReset} />
            : page === "directory" || page === "organization"
              ? <OrganizationWorkspace workspace={workspace} page={page} employeeId={itemId ?? undefined}
                  departmentId={params.get("department") ?? undefined} />
            : page === "messenger" ? <MessengerWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "tasks" && itemId === "new"
              ? <TaskRequestForm key={rawPage} workspace={workspace} params={params} />
            : page === "tasks" && itemId === "journal" ? <WorkLogWorkspace workspace={workspace} params={params} />
            : page === "tasks" ? <TasksWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "calendar" ? <CalendarWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "notices" ? <NoticesWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "notifications" ? <NotificationCenter workspace={workspace} itemId={itemId ?? undefined} />
            : <Unavailable />}
        </main>
      </div>
      <nav className="ws-mobile-nav" aria-label="모바일 하단 메뉴">
        {mobilePages.map((id) => {
          const { icon: Icon, title: label } = pages[id];
          return <a href={"#" + id} key={id} aria-current={tab === id ? "page" : undefined}><Icon size={21} />{label}</a>;
        })}
      </nav>
    </div>
  );
}
