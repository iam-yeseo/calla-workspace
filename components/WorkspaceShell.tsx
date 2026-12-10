"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeftRight, Bell, Building2, CalendarDays, ChevronRight, ClipboardList, Ellipsis, EllipsisVertical,
  House, LogOut, Megaphone, MessagesSquare, PanelLeftClose, PanelLeftOpen, Plus,
  ShieldCheck, UserRound, UsersRound,
  type LucideIcon,
} from "lucide-react";
import { hasAdminAccess, type WorkspaceSnapshot } from "../lib/workspace";
import { canPublishNotice } from "../lib/permissions";
import { createClock } from "../lib/time-format";
import { ClockContext } from "./ClockContext";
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
import { NoticeComposeLink, NoticesWorkspace } from "./NoticesWorkspace";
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
  organization: { title: "조직", icon: Building2 },
  directory: { title: "직원 목록", icon: UsersRound },
  notices: { title: "전사 공지사항", icon: Megaphone },
  admin: { title: "관리자", icon: ShieldCheck },
  notifications: { title: "알림 센터", icon: Bell },
  more: { title: "더보기", icon: Ellipsis },
};
const menuPages: PageId[] = ["home", "messenger", "tasks", "calendar"];
const companyPages: PageId[] = ["organization", "directory", "notices"];
const mobilePages: PageId[] = ["home", "messenger", "tasks", "calendar", "more"];
// 사이드바를 접을지는 직원마다 따로 기억한다. 같은 PC를 교대로 써도 앞사람의 선택이 넘어가지 않는다.
const sidebarKey = (employeeId: string) => "work-os.sidebar." + employeeId;

function readSidebarChoice(employeeId: string | undefined): boolean | null {
  if (!employeeId) return null;
  try {
    const stored = window.localStorage.getItem(sidebarKey(employeeId));
    return stored === "collapsed" ? true : stored === "expanded" ? false : null;
  } catch { return null; }
}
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
    <span className={large ? "ws-avatar ws-avatar-large" : "ws-avatar"} data-color={person.avatar} data-initial={person.name.slice(0, 1)} aria-hidden="true" />
  );
}

interface AccountActions {
  onSwitch: () => void;
  onProfile: () => void;
  onLogout: () => void;
}

function AccountMenu({ person, department, onProfile, onSwitch, onLogout }: AccountActions & {
  person: Person; department: string;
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
    <div className="ws-account ws-account-side" ref={container}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button type="button" ref={toggle} className="ws-account-toggle" aria-expanded={open}
        aria-label={person.name + " 계정 메뉴"} title={person.name + " 계정 메뉴"} onClick={() => setOpen(!open)}>
        <Avatar person={person} />
        <span className="ws-account-name"><strong>{person.name}</strong></span>
        <EllipsisVertical className="ws-account-more" size={18} aria-hidden="true" />
      </button>
      {/* 부서·직급은 버튼 이름에 섞이지 않게 버튼 밖에 두고 같은 카드 안에 겹쳐 보인다. */}
      <small className="ws-account-sub">{[department, person.rank].filter(Boolean).join(" · ")}</small>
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

// Figma 더보기 B: 내 계정 카드 → 회사 메뉴 → 계정 동작 → 외부 프로그램. 모바일 상단에 계정 버튼이 없으므로
// 누가 로그인했는지와 계정 전환·로그아웃을 여기서 바로 찾는다.
function More({ person, department, admin, shortcuts, onProfile, onSwitch, onLogout }: AccountActions & {
  person: Person; department: string; admin: boolean;
} & Pick<WorkspaceSnapshot, "shortcuts">) {
  return <section className="ws-more">
    <h1 className="ws-page-title mobile-title-dup">더보기</h1>
    <div className="ws-more-card ws-more-profile">
      <Avatar person={person} large />
      <div><strong>{person.name}</strong><small>{[department, person.rank].filter(Boolean).join(" · ")}</small></div>
    </div>
    <nav className="ws-more-card ws-module-list" aria-label="회사 메뉴">
      <ModuleLink page="organization" title="조직도" /><ModuleLink page="directory" /><ModuleLink page="notices" />
      {admin && <ModuleLink page="admin" />}
    </nav>
    <div className="ws-more-card ws-more-actions">
      <button type="button" onClick={onProfile}><UserRound />내 프로필</button>
      <button type="button" onClick={onSwitch}><UsersRound />계정 전환</button>
      <button type="button" onClick={onLogout}><LogOut />로그아웃</button>
    </div>
    <Shortcuts shortcuts={shortcuts} variant="list" />
  </section>;
}

interface ShellProps extends AccountActions {
  workspace: WorkspaceSnapshot;
  onReset: () => void;
}

function Count({ value, id, label }: { value: number; id: string; label: string }) {
  if (value <= 0) return null;
  return <>
    {/* 숫자가 바뀌면 새로 그려 배지가 한 번 튀어 오른다. */}
    <span className="ws-count" key={value} aria-hidden="true">{value > 99 ? "99+" : value}</span>
    {/* 링크 이름은 메뉴 이름만 남기고 건수는 설명으로 읽는다. */}
    <span id={id} hidden>{label}</span>
  </>;
}

export function WorkspaceShell({ workspace, onSwitch, onProfile, onLogout, onReset }: ShellProps) {
  const rawPage = useSyncExternalStore(subscribeHash, readHash, () => "home");
  const person = workspace.current;
  const [sidebar, setSidebar] = useState(() => ({ owner: person?.id, choice: readSidebarChoice(person?.id) }));
  // 계정이 바뀌면 그 직원이 골라 둔 상태를 다시 읽는다.
  if (sidebar.owner !== person?.id) setSidebar({ owner: person?.id, choice: readSidebarChoice(person?.id) });
  const sidebarChoice = sidebar.owner === person?.id ? sidebar.choice : null;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [rawPage]);
  const admin = hasAdminAccess(workspace.capabilities);
  const [path, query = ""] = rawPage.split("?");
  const [moduleName, segment, extra] = path.split("/");
  const itemId = readRouteSegment(segment);
  const params = new URLSearchParams(query);
  const page = isPage(moduleName) && itemId !== null && extra === undefined && (moduleName !== "admin" || admin) ? moduleName : null;
  const tab = page === "organization" || page === "directory" || page === "notices" || page === "admin" ? "more" : page;
  const title = page ? pages[page].title : "접근 안내";
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = title + " · Work OS";
    const main = content.current;
    if (main && !main.contains(document.activeElement)) main.focus({preventScroll:true});
  }, [title, person?.id]);
  // 모바일에서 대화·스레드·상세·작성 화면은 하단 탭 대신 화면 안의 뒤로 가기를 쓴다.
  // 업무일지는 목록까지는 하단 탭을 두고, 일지 상세·작성·수정에서만 숨긴다.
  const journal = page === "tasks" && itemId === "journal";
  const detail = journal ? params.has("log") || params.has("new") || params.has("edit")
    : Boolean(itemId) && (page === "messenger" || page === "tasks" || page === "calendar" || page === "notices" || page === "directory")
      || (page === "notices" && params.has("compose"));
  const viewName = (page ?? "denied") + (page === "tasks" && (itemId === "new" || itemId === "journal") ? "/" + itemId : "");
  // 화면이 바뀌면 본문이 짧게 들어온다. 모바일에서 목록↔상세를 오갈 때는 들어가는 방향(오른쪽)과
  // 돌아오는 방향(왼쪽)을 구분한다. PC의 업무·캘린더·메신저 상세는 옆 패널이 따로 들어오므로 본문은 그대로 둔다.
  const lastView = useRef<{ name: string; detail: boolean; owner?: string } | null>(null);
  useLayoutEffect(() => {
    const main = content.current;
    const before = lastView.current;
    lastView.current = { name: viewName, detail, owner: person?.id };
    if (!main || typeof main.animate !== "function") return;
    const moved = !before || before.owner !== person?.id || before.name !== viewName;
    const depthChanged = Boolean(before) && before!.detail !== detail;
    const compact = window.matchMedia("(max-width: 767px)").matches;
    const panelPage = page === "tasks" && viewName === "tasks" || page === "calendar" || page === "messenger";
    if (!moved && !(depthChanged && (compact || !panelPage))) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = still ? "none" : !moved && compact ? `translateX(${detail ? 16 : -16}px)` : "translateY(8px)";
    main.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }],
      { duration: still ? 150 : 240, easing: "cubic-bezier(.23,1,.32,1)" });
  }, [viewName, detail, person?.id, page]);
  const timeFormat = workspace.preferences.timeFormat;
  const clock = useMemo(() => createClock(timeFormat), [timeFormat]);
  if (!person?.active) return null;
  const department = workspace.departments.find((item) => item.id === person.departmentId)?.name ?? "소속 미지정";
  const actions = { onProfile, onSwitch, onLogout };
  const unchecked = workspace.activity.uncheckedNotificationCount;
  const unread = workspace.activity.counts.unread;
  // 메신저·업무 상세·캘린더는 본문 폭이 필요해 기본으로 접는다. 직원이 직접 고른 상태가 있으면 그 선택을 따른다.
  const collapsedByRoute = page === "messenger" || page === "calendar" || (page === "tasks" && Boolean(itemId) && itemId !== "new" && itemId !== "journal");
  const collapsed = sidebarChoice ?? collapsedByRoute;
  function toggleSidebar() {
    const next = !collapsed;
    setSidebar({ owner: person?.id, choice: next });
    try { if (person) window.localStorage.setItem(sidebarKey(person.id), next ? "collapsed" : "expanded"); } catch { /* 저장하지 못해도 이번 화면에서는 적용한다. */ }
  }
  // 취소하면 보던 탭·필터·상세로 돌아가도록 지금 주소를 그대로 넘긴다.
  const requestHref = "#tasks/new?" + new URLSearchParams({ back: "#" + rawPage });
  // 공지 목록에서 게시 권한이 있으면 상단 헤더에 ‘공지 작성’을 둔다(Figma 공지 B).
  const showNoticeCompose = page === "notices" && !itemId && !params.has("edit")
    && canPublishNotice(workspace.current, workspace.capabilities.includes("notice.publish"));
  const showRequest = page === "home" || (page === "tasks" && itemId !== "new" && itemId !== "journal");
  function navLink(id: PageId) {
    const { icon: Icon, title: label } = pages[id];
    const count = id === "messenger" ? unread : 0;
    return <a key={id} href={"#" + id} aria-current={page === id ? "page" : undefined} title={collapsed ? label : undefined}
      aria-describedby={count > 0 ? "ws-unread-side" : undefined}>
      <Icon size={20} strokeWidth={1.8} aria-hidden="true" /><span className="ws-nav-label">{label}</span>
      {id === "messenger" && <Count value={count} id="ws-unread-side" label={`읽지 않은 메시지 ${count}개`} />}
    </a>;
  }
  return (
    <ClockContext.Provider value={clock}>
    <div className="ws-shell" key={person.id} data-sidebar={collapsed ? "collapsed" : "expanded"} data-depth={detail ? "detail" : "root"}>
      <a className="ws-skip" href="#ws-content" onClick={(event) => { event.preventDefault(); document.getElementById("ws-content")?.focus(); }}>본문으로 건너뛰기</a>
      <aside className="ws-sidebar">
        <div className="ws-side-top">
          <a className="ws-brand-link" href="#home" aria-label="Work OS 홈"><Brand compact={collapsed} /></a>
          <button type="button" className="ws-side-toggle" onClick={toggleSidebar} aria-expanded={!collapsed}
            aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"} title={collapsed ? "사이드바 펼치기" : "사이드바 접기"}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
        </div>
        <nav className="ws-side-nav" aria-label="메인 메뉴">
          <p className="ws-side-label">메뉴</p>
          {menuPages.map(navLink)}
          <p className="ws-side-label">회사</p>
          {(admin ? [...companyPages, "admin" as const] : companyPages).map(navLink)}
        </nav>
        <Shortcuts shortcuts={workspace.shortcuts} compact={collapsed} />
        <div className="ws-sidebar-foot"><AccountMenu person={person} department={department} {...actions} /></div>
      </aside>
      <div className="ws-main">
        <header className="ws-header">
          <div className="ws-header-title">
            <a className="ws-header-brand" href="#home" aria-label="Work OS 홈"><Brand compact /></a>
            <strong>{title}</strong>
          </div>
          <div className="ws-header-actions">
            <a className="ws-bell" href="#notifications" aria-current={page === "notifications" ? "page" : undefined}>
              <Bell size={22} strokeWidth={1.8} aria-hidden="true" /><span className="sr-only">{`알림 센터, 미확인 ${unchecked}개`}</span>
              {unchecked > 0 && <span className="ws-bell-count" key={unchecked} aria-hidden="true">{unchecked > 99 ? "99+" : unchecked}</span>}
            </a>
            {showRequest && <a className="ws-top-action" href={requestHref}><Plus size={18} aria-hidden="true" />업무 요청</a>}
            {showNoticeCompose && <NoticeComposeLink className="ws-top-action" />}
            {/* 모바일 상단에는 종만 둔다. 내 프로필·계정 전환·로그아웃은 더보기에서 연다. */}
          </div>
        </header>
        <main id="ws-content" ref={content} aria-label={title} data-page={page ?? "denied"}
          className={page === "messenger" ? "ws-content ws-content-messenger" : "ws-content"} tabIndex={-1}>
          {page === "home" ? <Dashboard workspace={workspace} params={params} />
            : page === "more" ? <More person={person} department={department} admin={admin} shortcuts={workspace.shortcuts} {...actions} />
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
          const count = id === "messenger" ? unread : 0;
          return <a href={"#" + id} key={id} aria-current={tab === id ? "page" : undefined}
            aria-describedby={count > 0 ? "ws-unread-tab" : undefined}>
            <span className="ws-tab-icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true" />
              {id === "messenger" && <Count value={count} id="ws-unread-tab" label={`읽지 않은 메시지 ${count}개`} />}</span>
            <span className="ws-tab-label">{label}</span></a>;
        })}
      </nav>
    </div>
    </ClockContext.Provider>
  );
}
