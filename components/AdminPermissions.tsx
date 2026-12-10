"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { GLOBAL_ONLY, PERMISSIONS, saveRoleGrants, type PermissionKey, type RoleGrant, type WorkspaceSnapshot } from "../lib/workspace";

type PermissionDraft = Partial<Record<PermissionKey, (string | null)[]>>;

function toDraft(grants: RoleGrant[]): PermissionDraft {
  const draft: PermissionDraft = {};
  for (const grant of grants) (draft[grant.permission] ??= []).push(grant.departmentId);
  return draft;
}

function RoleForm({ workspace, roleId, onSaved }: { workspace: WorkspaceSnapshot; roleId: string; onSaved: (message: string) => void }) {
  const stored = workspace.roleGrants[roleId] ?? [];
  const [draft, setDraft] = useState<PermissionDraft>(() => toDraft(stored));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [baseline, setBaseline] = useState(stored);
  const stale = JSON.stringify(baseline) !== JSON.stringify(stored);

  function setScope(key: PermissionKey, scope: (string | null)[] | undefined) {
    setDraft(previous => ({ ...previous, [key]: scope }));
    setError("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!workspace.current || busy || stale) return;
    const grants: RoleGrant[] = [];
    for (const { id, name } of PERMISSIONS) {
      const scope = draft[id];
      if (scope === undefined) continue;
      if (scope.length === 0) {
        setError(name + " 권한을 적용할 부서를 선택해 주세요.");
        return;
      }
      for (const departmentId of scope) grants.push({ permission: id, departmentId });
    }
    setBusy(true);
    setError("");
    try {
      const saved = await saveRoleGrants(workspace.current.id, roleId, grants, baseline);
      const committed = saved.roleGrants[roleId] ?? [];
      setBaseline(committed);
      setDraft(toDraft(committed));
      onSaved("역할의 접근 권한을 저장했습니다.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "권한을 저장하지 못했습니다. 다시 시도해 주세요.");
    } finally { setBusy(false); }
  }

  return <form onSubmit={save} className="adm-role-form">
    <fieldset disabled={busy}>
      <legend className="adm-sr-only">역할별 기능 및 적용 범위</legend>
      {PERMISSIONS.map(({ id, name }) => {
        const scope = draft[id];
        const enabled = scope !== undefined;
        const limited = enabled && !scope.includes(null);
        return <div className="adm-grant" key={id}>
          <label className="adm-grant-name"><input type="checkbox" checked={enabled} aria-label={name + " 허용"} onChange={event => setScope(id, event.target.checked ? [null] : undefined)} /><strong>{name}</strong></label>
          {enabled && (!GLOBAL_ONLY.has(id)
            ? <div className="adm-scope-control">
              <span className="adm-select"><select aria-label={name + " 적용 범위"} value={limited ? "departments" : "all"} onChange={event => {
                setScope(id, event.target.value === "all" ? [null] : []);
              }}><option value="all">전체 부서</option><option value="departments">부서 선택</option></select><ChevronDown size={18} aria-hidden="true" /></span>
              {limited && <div className="adm-dept-choices">
                {workspace.departments.map(dept => <label key={dept.id}>
                  <input type="checkbox" checked={scope.includes(dept.id)} aria-label={name + " · " + dept.name}
                    onChange={event => setScope(id, event.target.checked ? [...scope, dept.id] : scope.filter(value => value !== dept.id))} />
                  {dept.name}
                </label>)}
              </div>}
            </div>
            : <span className="adm-global-scope">전사</span>)}
        </div>;
      })}
    </fieldset>
    {error && <p role="alert" className="adm-error">{error}</p>}
    {stale && <p role="status" className="adm-hint">권한 설정이 변경되었습니다. 최신 설정을 확인해 주세요.
      <button type="button" className="adm-text-action" onClick={() => { setDraft(toDraft(stored)); setBaseline(stored); setError(""); }}>최신 설정 불러오기</button>
    </p>}
    <div className="adm-form-actions"><button className="adm-primary" type="submit" disabled={stale || busy}>{busy ? "저장 중…" : "권한 저장"}</button></div>
  </form>;
}

export function AdminPermissions({ workspace, onSaved }: { workspace: WorkspaceSnapshot; onSaved: (message: string) => void }) {
  const [roleId, setRoleId] = useState(workspace.roles[0]?.id ?? "");
  return <section className="adm-section">
    <div className="adm-section-heading"><h2>접근 권한</h2></div>
    <label className="adm-role-picker">설정할 역할<span className="adm-select"><select value={roleId} onChange={event => setRoleId(event.target.value)}>
      {workspace.roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
    </select><ChevronDown size={18} aria-hidden="true" /></span></label>
    <p className="adm-role-help">부서를 선택하면 해당 부서에 소속된 직원에게만 역할 권한이 적용됩니다. 개인 대화와 업무의 열람 범위는 참여·배정 관계를 따릅니다.</p>
    {roleId && <RoleForm key={roleId} workspace={workspace} roleId={roleId} onSaved={onSaved} />}
  </section>;
}
