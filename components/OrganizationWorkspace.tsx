"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Building2, ChevronDown, ChevronRight, ClipboardList,
  ContactRound, MessageSquareText, Plus, Search, UsersRound, X,
} from "lucide-react";
import type { CatalogEntry, Employee, WorkspaceSnapshot } from "../lib/workspace";
import { MobileBar } from "./MobileBar";
import "./organization-workspace.css";

interface OrganizationProps {
  workspace: WorkspaceSnapshot;
  page: "organization" | "directory";
  departmentId?: string | null;
  employeeId?: string | null;
}

const NO_DEPARTMENT = "_unassigned";

function directoryLink(department?: string | null) {
  return department ? "#directory?department=" + encodeURIComponent(department) : "#directory";
}

function Avatar({ person }: { person: Employee }) {
  return <span className="org-avatar" data-color={person.avatar} aria-hidden="true">
    {person.name.trim().slice(0, 1)}
  </span>;
}

function AccountStatus({ active }: { active: boolean }) {
  return <span className="org-status" data-active={active}><i aria-hidden="true" />{active ? "활성" : "비활성"}</span>;
}

function PersonLink({ person, onOpen }: { person: Employee; onOpen: () => void }) {
  return <a className="org-person-link" href={"#directory/" + encodeURIComponent(person.id)}
    aria-describedby={"org-person-meta-" + person.id} onClick={onOpen}>
    <Avatar person={person} />
    <span className="org-person-text"><strong>{person.name}<span className="sr-only"> 프로필 보기</span></strong>
      <small id={"org-person-meta-" + person.id} aria-hidden="true">{[person.position || person.rank, person.active ? "" : "비활성"].filter(Boolean).join(" · ")}</small>
    </span>
  </a>;
}

// Figma 조직 B: 전사 카드 한 장과 부서 카드(모바일은 부서마다 한 장). 부서 줄을 누르면 그 부서의 직원 목록이 열린다.
function OrgChart({ employees, departments, onOpen }: {
  employees: Employee[];
  departments: CatalogEntry[];
  onOpen: () => void;
}) {
  const unassigned = employees.filter(person => !person.departmentId);
  return <div className="org-chart">
    <div className="org-card org-company">
      <span className="org-tile" aria-hidden="true"><Building2 size={20} strokeWidth={1.8}/></span>
      <div className="org-company-text"><h2>전사 조직</h2><p>{departments.length}개 부서 <span aria-hidden="true">·</span> 직원 {employees.length}명</p></div>
      {unassigned.length > 0 && <div className="org-unassigned" role="group" aria-label="부서 미지정 직원">
        <a href={directoryLink(NO_DEPARTMENT)} className="org-unassigned-label">부서 미지정<span className="sr-only"> 직원 목록</span></a>
        <div className="org-members">{unassigned.map(person => <PersonLink key={person.id} person={person} onOpen={onOpen}/>)}</div>
      </div>}
    </div>
    <ul className="org-branches" aria-label="부서 조직도">{departments.map(department => {
      const members = employees.filter(person => person.departmentId === department.id)
        .sort((a, b) => Number(b.roleId === "lead") - Number(a.roleId === "lead") || a.name.localeCompare(b.name, "ko"));
      return <li className="org-branch" key={department.id}>
        <a className="org-department" href={directoryLink(department.id)} aria-describedby={"org-dept-count-" + department.id}>
          <span className="org-tile" aria-hidden="true"><UsersRound size={20} strokeWidth={1.8}/></span>
          <span className="org-department-text"><strong>{department.name}<span className="sr-only"> 직원 목록</span></strong><small aria-hidden="true" id={"org-dept-count-" + department.id}>직원 {members.length}명</small></span>
          <ChevronRight aria-hidden="true" size={18}/>
        </a>
        <div className="org-members">{members.map(person => <PersonLink key={person.id} person={person} onOpen={onOpen}/>)}
          {!members.length && <p className="org-empty-dept">소속 직원이 없습니다.</p>}
        </div>
      </li>;
    })}</ul>
    {!departments.length && <p className="org-card org-empty-dept">등록된 부서가 없습니다.</p>}
  </div>;
}

function EmployeeProfile({ person, department, currentId, hasHistory, returnHref }: {
  person: Employee; department: string; currentId: string | undefined; hasHistory: boolean; returnHref: string;
}) {
  const canOpenDm = person.id !== currentId && (person.active || hasHistory);
  const canReceiveTask = person.active && Boolean(person.departmentId);
  const fromChart = returnHref === "#organization";
  const backLabel = fromChart ? "조직도로 돌아가기" : "직원 목록으로 돌아가기";
  return <article className="org-workspace org-profile">
    <MobileBar back={returnHref} backLabel={backLabel} title="직원 프로필" section={fromChart ? "조직도" : "직원 목록"} />
    <a className="org-back" href={returnHref}><ArrowLeft size={16} aria-hidden="true"/>{backLabel}</a>
    <div className="org-card org-profile-card">
      <div className="org-profile-head"><Avatar person={person}/><div>
        <p className="org-profile-department">{department}</p>
        <h1>{person.name}</h1><p>{[person.rank, person.position].filter(Boolean).join(" · ") || "직급·직책 미지정"}</p>
      </div></div>
      <h2>직원 정보</h2>
      <dl className="org-facts">
        <div><dt>소속 부서</dt><dd>{department}</dd></div>
        <div><dt>직급</dt><dd>{person.rank || "미지정"}</dd></div>
        <div><dt>직책</dt><dd>{person.position || "미지정"}</dd></div>
        <div><dt>사내 연락처</dt><dd>{person.extension ? "내선 " + person.extension : "미등록"}</dd></div>
        <div><dt>계정 상태</dt><dd><AccountStatus active={person.active}/></dd></div>
      </dl>
      <div className="org-profile-actions">
        {canOpenDm ? <a href={"#messenger?employee=" + encodeURIComponent(person.id)}><MessageSquareText size={18} aria-hidden="true"/>1:1 대화 보기</a>
          : <button type="button" disabled><MessageSquareText size={18} aria-hidden="true"/>1:1 대화 보기</button>}
        {canReceiveTask ? <a href={"#tasks/new?employee=" + encodeURIComponent(person.id)}><Plus size={18} aria-hidden="true"/>업무 요청하기</a>
          : <button type="button" disabled><Plus size={18} aria-hidden="true"/>업무 요청하기</button>}
        <a href={"#tasks?employee=" + encodeURIComponent(person.id)}><ClipboardList size={18} aria-hidden="true"/>관련 업무 보기</a>
      </div>
      {!canReceiveTask && <p className="org-action-note">{person.active ? "부서가 지정되면 이 직원에게 업무를 요청할 수 있습니다." : "비활성 직원에게는 새 업무를 요청할 수 없습니다."}</p>}
      {!canOpenDm && <p className="org-action-note">본인과의 1:1 대화는 열 수 없습니다.</p>}
    </div>
  </article>;
}

export function OrganizationWorkspace({ workspace, page, departmentId, employeeId }: OrganizationProps) {
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [returnHref, setReturnHref] = useState("#directory");
  const { employees, departments } = workspace;
  const departmentNames = new Map(departments.map(department => [department.id, department.name]));
  const departmentName = (person: Employee) => departmentNames.get(person.departmentId ?? "") ?? "부서 미지정";
  const currentList = directoryLink(departmentId);
  const isDirectory = page === "directory";

  if (employeeId && isDirectory) {
    const person = employees.find(entry => entry.id === employeeId);
    if (!person) return <section className="org-workspace org-profile">
      <MobileBar back="#directory" backLabel="직원 목록으로 돌아가기" title="직원 프로필" section="직원 목록" />
      <div className="org-card org-empty"><span className="org-empty-icon" aria-hidden="true"><ContactRound size={20}/></span>
        <h1>직원을 찾을 수 없습니다</h1><a href="#directory">직원 목록으로 이동 <ArrowRight size={16} aria-hidden="true"/></a></div>
    </section>;
    return <EmployeeProfile person={person} department={departmentName(person)} currentId={workspace.current?.id}
      hasHistory={workspace.activity.conversations.some(channel => channel.kind === "dm" && channel.peerId === person.id)} returnHref={returnHref}/>;
  }

  const searchTerm = query.trim().toLocaleLowerCase("ko");
  const matches = isDirectory ? employees.filter(person => {
    const departmentMatches = !departmentId || departmentId === (person.departmentId ?? NO_DEPARTMENT);
    const statusMatches = activeFilter === "all" || (activeFilter === "active") === person.active;
    return departmentMatches && statusMatches &&
      (!searchTerm || [person.name, departmentName(person)].some(value => value.toLocaleLowerCase("ko").includes(searchTerm)));
  }) : [];
  const hasUnassigned = employees.some(person => !person.departmentId);
  const unknownDepartment = Boolean(departmentId && departmentId !== NO_DEPARTMENT && !departmentNames.has(departmentId));
  return <section className="org-workspace" data-view={isDirectory ? "directory" : "chart"}>
    {/* 화면 이름은 공통 헤더가 보여준다. 조직도·직원 목록 사이 이동은 왼쪽 메뉴(모바일은 더보기)가 맡는다. */}
    <h1 className="sr-only">{isDirectory ? "직원 목록" : "조직도"}</h1>
    {!isDirectory ? <OrgChart employees={employees} departments={departments} onOpen={() => setReturnHref("#organization")}/>
      : <div className="org-card org-directory-card">
      <div className="org-filters">
        <div className="org-search"><Search size={20} aria-hidden="true"/><input ref={searchInput} type="search" aria-label="직원 검색" placeholder="직원 이름 또는 부서 검색"
          value={query} onChange={event => setQuery(event.target.value)}/>
          {query && <button type="button" onClick={() => { setQuery(""); searchInput.current?.focus(); }} aria-label="검색어 지우기"><X size={16}/></button>}
        </div>
        <label className="org-select"><select aria-label="부서 필터" value={departmentId || ""} onChange={event => { window.location.hash = directoryLink(event.target.value); }}>
          <option value="">전체 부서</option>{departments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}
          {(hasUnassigned || departmentId === NO_DEPARTMENT) && <option value={NO_DEPARTMENT}>부서 미지정</option>}
          {unknownDepartment && <option value={departmentId || ""}>등록되지 않은 부서</option>}
        </select><ChevronDown size={18} aria-hidden="true"/></label>
        <label className="org-select"><select aria-label="계정 상태 필터" value={activeFilter} onChange={event=>setActiveFilter(event.target.value)}>
          <option value="all">전체 상태</option><option value="active">활성</option><option value="inactive">비활성</option>
        </select><ChevronDown size={18} aria-hidden="true"/></label>
        <p className="org-result-count" aria-live="polite">직원 {matches.length}명</p>
      </div>
      {matches.length ? <table className="org-directory"><thead><tr>
        <th scope="col">이름</th><th scope="col">부서</th><th scope="col">직급 · 직책</th><th scope="col">사내 내선</th><th scope="col">계정 상태</th>
      </tr></thead><tbody>{matches.map(person => <tr key={person.id}>
        <th scope="row"><a href={"#directory/" + encodeURIComponent(person.id)} aria-describedby={"org-row-meta-" + person.id} onClick={()=>setReturnHref(currentList)}>
          <Avatar person={person}/><span className="org-person-text"><strong>{person.name}<span className="sr-only"> 프로필 보기</span></strong><small aria-hidden="true" id={"org-row-meta-" + person.id}>{departmentName(person)} · {person.rank || "직급 미지정"}</small></span>
        </a></th>
        <td>{departmentName(person)}</td><td>{[person.rank, person.position].filter(Boolean).join(" · ") || "미지정"}</td>
        <td>{person.extension || "미등록"}</td><td><AccountStatus active={person.active}/></td>
      </tr>)}</tbody></table> : <div className="org-empty" role="status">
        <span className="org-empty-icon" aria-hidden="true"><UsersRound size={20}/></span><h2>조건에 맞는 직원이 없습니다</h2>
        <button type="button" onClick={() => { setQuery(""); setActiveFilter("all"); window.location.hash = "#directory"; searchInput.current?.focus(); }}>검색·필터 초기화</button>
      </div>}
    </div>}
  </section>;
}
