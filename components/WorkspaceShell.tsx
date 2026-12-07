"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeftRight, ArrowRight, Bell, Building2, CalendarDays, ChevronDown,
  ChevronRight, ChevronsUpDown, CircleEllipsis, ClipboardList, ContactRound,
  ExternalLink, House, ListTree, LogOut, Megaphone, MessagesSquare,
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
import { ActivityWorkspace, Unavailable } from "./ActivityWorkspace";
import "./workspace-shell.css";

type PageId = "home" | "messenger" | "tasks" | "calendar" | "organization" | "directory" | "notices" | "admin" | "notifications" | "more";

interface Module {
  title: string;
  icon: LucideIcon;
  details: string;
  phase?: number;
}

const pages: Record<PageId, Module> = {
  home: { title: "홈", icon: House, details: "" },
  messenger: { title: "메신저", icon: MessagesSquare, details: "개인 메시지, 그룹 채팅, 부서 채널", phase: 3 },
  tasks: { title: "업무", icon: ClipboardList, details: "배정된 업무, 요청한 업무, 업무일지", phase: 4 },
  calendar: { title: "캘린더", icon: CalendarDays, details: "개인·부서·전사 일정", phase: 5 },
  organization: { title: "조직", icon: ListTree, details: "조직도와 직원 프로필", phase: 2 },
  directory: { title: "직원 목록", icon: ContactRound, details: "직원 검색과 부서별 목록", phase: 2 },
  notices: { title: "전사 공지사항", icon: Megaphone, details: "중요 공지와 전사 소식", phase: 5 },
  admin: { title: "관리자", icon: ShieldCheck, details: "직원 계정, 부서, 직급·직책, 접근 권한", phase: 2 },
  notifications: { title: "알림 센터", icon: Bell, details: "새 업무 요청과 메시지 수신 알림", phase: 5 },
  more: { title: "더보기", icon: CircleEllipsis, details: "" },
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
type Shortcut = "ERP" | "채널톡";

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
      <button type="button" ref={toggle} className="ws-account-toggle" aria-expanded={open} aria-label={person.name + " 계정 메뉴"} onClick={() => setOpen(!open)}>
        <Avatar person={person} />
        {side && <span className="ws-account-name"><strong>{person.name}</strong><small>{department}</small></span>}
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

function Shortcuts() {
  const [selected, setSelected] = useState<Shortcut | null>(null);
  return (
    <div className="ws-shortcuts">
      <p className="ws-side-label">외부 프로그램</p>
      {(["ERP", "채널톡"] as const).map((name) => (
        <button type="button" key={name} onClick={() => setSelected(name)}>
          {name === "ERP" ? <Building2 size={17} /> : <MessagesSquare size={17} />}
          <span>{name} 바로가기</span><ExternalLink size={13} className="ws-shortcut-arrow" />
        </button>
      ))}
      <div role="status" className="ws-shortcut-status">{selected && selected + " 주소가 설정되지 않았습니다."}</div>
    </div>
  );
}

function NotificationPlaceholder() {
  return (
    <section>
      <h1 className="ws-page-title">알림 센터</h1>
      <div className="ws-pending">
        <span className="ws-pending-icon"><Bell size={28} strokeWidth={1.5} /></span>
        <h2>5단계에서 제공 예정입니다</h2>
        <p>{pages.notifications.details}</p>
      </div>
      <a className="ws-back-home" href="#home">홈으로 이동<ArrowRight size={15} /></a>
    </section>
  );
}

function More({ admin, onProfile, onSwitch, onLogout }: AccountActions & { admin: boolean }) {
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
    <Shortcuts />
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
  if (!person?.active) return null;
  const admin = hasAdminAccess(workspace.capabilities);
  const [path, query = ""] = rawPage.split("?");
  const [moduleName, segment, extra] = path.split("/");
  const itemId = readRouteSegment(segment);
  const params = new URLSearchParams(query);
  const page = isPage(moduleName) && itemId !== null && extra === undefined && (moduleName !== "admin" || admin) ? moduleName : null;
  const section = page === "directory" || page === "notices" ? "organization" : page;
  const tab = section && mobilePages.includes(section) ? section : "more";
  const title = page ? pages[page].title : "접근 안내";
  const department = workspace.departments.find((item) => item.id === person.departmentId)?.name ?? "소속 미지정";
  const actions = { onProfile, onSwitch, onLogout };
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
        <div className="ws-sidebar-foot"><Shortcuts /><AccountMenu person={person} department={department} side {...actions} /></div>
      </aside>
      <div className="ws-main">
        <header className="ws-header">
          <div className="ws-breadcrumb"><span>워크스페이스</span><ChevronRight size={14} /><strong>{title}</strong></div>
          <div className="ws-header-actions">
            <a className="ws-bell" href="#notifications" aria-label="알림 센터" aria-current={page === "notifications" ? "page" : undefined}><Bell size={19} /></a>
            <span className="ws-header-divider" aria-hidden="true" />
            <AccountMenu person={person} department={department} {...actions} />
          </div>
        </header>
        <main id="ws-content" className={page === "messenger" ? "ws-content ws-content-messenger" : "ws-content"} tabIndex={-1}>
          {page === "home" ? <Dashboard workspace={workspace} onProfile={onProfile} />
            : page === "more" ? <More admin={admin} {...actions} />
            : page === "admin" ? <AdminWorkspace workspace={workspace} onReset={onReset} />
            : page === "directory" || page === "organization"
              ? <OrganizationWorkspace workspace={workspace} page={page} employeeId={itemId ?? undefined}
                  departmentId={params.get("department") ?? undefined} />
            : page === "messenger" ? <MessengerWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "tasks" && itemId === "new"
              ? <TaskRequestForm key={rawPage} workspace={workspace} params={params} />
            : page === "tasks" && itemId === "journal" ? <WorkLogWorkspace workspace={workspace} params={params} />
            : page === "tasks" ? <TasksWorkspace workspace={workspace} itemId={itemId ?? undefined} params={params} />
            : page === "calendar" || page === "notices"
              ? <ActivityWorkspace workspace={workspace} page={page} itemId={itemId ?? undefined} />
            : page === "notifications" ? <NotificationPlaceholder />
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
