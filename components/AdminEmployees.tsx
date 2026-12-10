"use client";

import { useState } from "react";
import { ChevronDown, PencilLine, Plus, Search, UsersRound } from "lucide-react";
import { createEmployee, updateEmployee, type Employee, type EmployeeInput, type PermissionKey, type WorkspaceSnapshot } from "../lib/workspace";
import { AdminEditor } from "./AdminEditor";

type Scope = string | null | undefined;

function withinScope(scope: Scope, departmentId: string | null) {
  return scope === null || scope === departmentId;
}

function getScope(workspace: WorkspaceSnapshot, key: PermissionKey): Scope {
  return workspace.capabilities.includes(key) ? workspace.grantScopes[key] : undefined;
}

function EmployeeForm({ person, workspace, onSaved, onClose }: {
  person?: Employee;
  workspace: WorkspaceSnapshot;
  onSaved: (message: string) => void;
  onClose: () => void;
}) {
  const employeeScope = getScope(workspace, "employees.manage");
  const roleScope = getScope(workspace, "roles.assign");
  const canEdit = person ? withinScope(employeeScope, person.departmentId) : employeeScope !== undefined;
  const [initial] = useState<EmployeeInput>(() => ({
    name: person?.name ?? "",
    departmentId: person ? person.departmentId : employeeScope ?? workspace.departments[0]?.id ?? null,
    rankId: person?.rankId ?? workspace.ranks[0]?.id ?? "",
    positionId: person?.positionId ?? null,
    extension: person?.extension ?? "",
    roleId: person?.roleId ?? "employee",
    active: person?.active ?? true,
  }));
  const [draft, setDraft] = useState(initial);
  const canAssign = (!person || withinScope(roleScope, person.departmentId)) && withinScope(roleScope, draft.departmentId);
  function field<K extends keyof EmployeeInput>(key: K, value: EmployeeInput[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
  }
  const deptOptions = canEdit
    ? workspace.departments.filter(dept => withinScope(employeeScope, dept.id))
    : workspace.departments.filter(dept => dept.id === person?.departmentId);
  return (
    <AdminEditor title={person ? "직원 계정 수정" : "직원 추가"} onClose={onClose} onSave={async () => {
      const actor = workspace.current;
      if (!actor) throw new Error("현재 계정을 확인해 주세요.");
      const input: EmployeeInput = { ...draft, roleId: canAssign ? draft.roleId : person?.roleId ?? "employee" };
      if (person) await updateEmployee(actor.id, person.id, input, initial);
      else await createEmployee(actor.id, input);
      onSaved(person ? "직원 정보를 수정했습니다." : "직원 계정을 추가했습니다.");
    }}>
      <div className="adm-fields">
        <label>이름<input required disabled={!canEdit} value={draft.name} autoComplete="off" onChange={event => field("name", event.target.value)} /></label>
        <label>사내 내선<input required disabled={!canEdit} inputMode="numeric" pattern="[0-9]{3,4}" title="숫자 3~4자리" placeholder="숫자 3~4자리" value={draft.extension} onChange={event => field("extension", event.target.value)} /></label>
        <label>부서<select disabled={!canEdit} value={draft.departmentId ?? ""} onChange={event => field("departmentId", event.target.value || null)}>
          {(employeeScope === null || draft.departmentId === null) && <option value="">소속 미지정</option>}
          {deptOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>직급<select required disabled={!canEdit} value={draft.rankId} onChange={event => field("rankId", event.target.value)}>
          {workspace.ranks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>직책<select disabled={!canEdit} value={draft.positionId ?? ""} onChange={event => field("positionId", event.target.value || null)}>
          <option value="">미지정</option>{workspace.positions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>역할<select disabled={!canAssign} value={canAssign ? draft.roleId : person?.roleId ?? "employee"} onChange={event => field("roleId", event.target.value)}>
          {workspace.roles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>계정 상태<select disabled={!canEdit} value={draft.active ? "active" : "inactive"} onChange={event => field("active", event.target.value === "active")}>
          <option value="active">활성</option><option value="inactive">비활성</option>
        </select></label>
      </div>
      {!draft.active && <p className="adm-hint">비활성 계정은 로그인과 새 업무 배정 대상에서 제외됩니다. 기존 기록은 유지됩니다.</p>}
    </AdminEditor>
  );
}

export function AdminEmployees({ workspace, onSaved }: { workspace: WorkspaceSnapshot; onSaved: (message: string) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [editor, setEditor] = useState<string | null>(null);
  const employeeScope = getScope(workspace, "employees.manage");
  const roleScope = getScope(workspace, "roles.assign");
  const visibleToActor = (id: string | null) => withinScope(employeeScope, id) || withinScope(roleScope, id);
  const people = workspace.employees.filter(person => visibleToActor(person.departmentId));
  const selected = people.find(person => person.id === editor);
  const departments = workspace.departments.filter(item => visibleToActor(item.id));
  const visible = people.filter(person => person.name.includes(query.trim()) && (!filter || filter === (person.departmentId ?? "unassigned")));
  return <section className="adm-section">
    <div className="adm-toolbar">
      <h2 className="adm-count">직원 계정 {people.length}명</h2>
      <div className="adm-filters">
        <label className="adm-search"><Search size={20} aria-hidden="true" /><input aria-label="직원 이름 검색" placeholder="직원 이름 검색" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label className="adm-select"><select aria-label="부서 필터" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">전체 부서</option>{departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          {visibleToActor(null) && <option value="unassigned">소속 미지정</option>}
        </select><ChevronDown size={18} aria-hidden="true" /></label>
      </div>
      {employeeScope !== undefined && <button type="button" className="adm-primary" onClick={() => setEditor("new")}><Plus size={16} aria-hidden="true" />직원 추가</button>}
    </div>
    <table className="adm-people"><caption className="adm-sr-only">직원 계정 목록</caption>
      <thead><tr><th scope="col">직원</th><th scope="col" className="adm-dept-col">부서</th><th scope="col" className="adm-title-col">직급·직책</th><th scope="col" className="adm-role-col">역할</th><th scope="col">상태</th><th scope="col"><span className="adm-sr-only">수정</span></th></tr></thead>
      <tbody>{visible.map(person => {
        const department = workspace.departments.find(item => item.id === person.departmentId)?.name ?? "소속 미지정";
        const role = workspace.roles.find(item => item.id === person.roleId)?.name;
        return <tr key={person.id}>
          <td><div className="adm-person-cell"><span className="ws-avatar" data-color={person.avatar} aria-hidden="true">{person.name.slice(0,1)}</span>
            <div><strong>{person.name}</strong><small>{department}</small></div></div></td>
          <td className="adm-dept-col">{department}</td><td className="adm-title-col">{[person.rank, person.position].filter(Boolean).join(" · ")}</td>
          <td className="adm-role-col"><span className="adm-role" data-role={person.roleId}>{role}</span></td><td><span className="adm-status" data-active={person.active}>{person.active ? "활성" : "비활성"}</span></td>
          <td><button type="button" className="adm-icon" aria-label={person.name + " 계정 수정"} onClick={() => setEditor(person.id)}><PencilLine size={18} aria-hidden="true" /></button></td>
        </tr>;
      })}</tbody>
    </table>
    {visible.length === 0 && <div className="adm-empty"><span className="adm-empty-icon" aria-hidden="true"><UsersRound size={20} /></span><p>조건에 맞는 직원이 없습니다.</p>
      {(query || filter) && <button type="button" onClick={() => { setQuery(""); setFilter(""); }}>검색 조건 지우기</button>}
    </div>}
    {(selected || (editor === "new" && employeeScope !== undefined)) &&
      <EmployeeForm key={editor} person={selected} workspace={workspace} onSaved={onSaved} onClose={() => setEditor(null)} />}
  </section>;
}
