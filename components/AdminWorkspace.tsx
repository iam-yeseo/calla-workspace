"use client";

import { useState } from "react";
import { Building2, ExternalLink, ListTree, PencilLine, Plus, RotateCcw, ShieldCheck, UsersRound, type LucideIcon } from "lucide-react";
import { saveCatalogEntry, type CatalogEntry, type PermissionKey, type WorkspaceSnapshot } from "../lib/workspace";
import { AdminEditor } from "./AdminEditor";
import { AdminEmployees } from "./AdminEmployees";
import { ShortcutSettings } from "./ExternalShortcuts";
import { AdminPermissions } from "./AdminPermissions";
import "./admin-workspace.css";

type Catalog = "departments" | "ranks" | "positions";
type AdminTab = "employees" | "departments" | "titles" | "permissions" | "shortcuts";

const sections: { id: AdminTab; name: string; icon: LucideIcon; requires: PermissionKey[] }[] = [
  { id: "employees", name: "직원 계정", icon: UsersRound, requires: ["employees.manage", "roles.assign"] },
  { id: "departments", name: "부서", icon: Building2, requires: ["departments.manage"] },
  { id: "titles", name: "직급·직책", icon: ListTree, requires: ["titles.manage"] },
  { id: "permissions", name: "접근 권한", icon: ShieldCheck, requires: ["permissions.manage"] },
  { id: "shortcuts", name: "외부 프로그램", icon: ExternalLink, requires: ["shortcuts.manage"] },
];
const catalogName: Record<Catalog, string> = { departments: "부서", ranks: "직급", positions: "직책" };

function CatalogEditor({ kind, entry, workspace, onClose, onSaved }: {
  kind: Catalog; entry?: CatalogEntry; workspace: WorkspaceSnapshot; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [expectedName] = useState(entry?.name);
  const [name, setName] = useState(expectedName ?? "");
  return <AdminEditor title={catalogName[kind] + (entry ? " 이름 수정" : " 추가")} onClose={onClose} onSave={async () => {
    if (!workspace.current) throw new Error("현재 계정을 확인해 주세요.");
    if (!name.trim()) throw new Error("이름을 입력해 주세요.");
    await saveCatalogEntry(workspace.current.id, kind, entry?.id ?? null, name.trim(), expectedName);
    onSaved(entry ? "이름을 수정했습니다." : catalogName[kind] + " 항목을 추가했습니다.");
  }}>
    <div className="adm-fields adm-single-field"><label>이름<input required autoComplete="off" value={name} onChange={event => setName(event.target.value)} /></label></div>
  </AdminEditor>;
}

function CatalogPanel({ kind, workspace, onSaved }: { kind: Catalog; workspace: WorkspaceSnapshot; onSaved: (message: string) => void }) {
  const [editor, setEditor] = useState<string | null>(null);
  const scope = kind === "departments" ? workspace.grantScopes["departments.manage"] : null;
  const records = workspace[kind].filter(item => scope === null || scope === item.id);
  const editing = records.find(item => item.id === editor);
  const label = catalogName[kind];
  return <section className="adm-section">
    <div className="adm-section-heading"><h2>{label} <span>{records.length}개</span></h2>
      {scope === null && <button className="adm-secondary" onClick={() => setEditor("new")}><Plus size={16} />{label} 추가</button>}
    </div>
    <ul className="adm-catalog">{records.map(item => <li key={item.id}>
      <span>{item.name}</span><button type="button" className="adm-icon" aria-label={item.name + " 이름 수정"} onClick={() => setEditor(item.id)}><PencilLine size={16} /></button>
    </li>)}</ul>
    {!records.length && <p className="adm-empty">등록된 항목이 없습니다.</p>}
    {(editing || (editor === "new" && scope === null)) &&
      <CatalogEditor key={editor} kind={kind} entry={editing} workspace={workspace} onSaved={onSaved} onClose={() => setEditor(null)} />}
  </section>;
}

export function AdminWorkspace({ workspace, onReset }: { workspace: WorkspaceSnapshot; onReset: () => void }) {
  const [selection, setSelection] = useState<AdminTab>("employees");
  const [feedback, setFeedback] = useState("");
  const tabs = sections.filter(tab => tab.requires.some(key => workspace.capabilities.includes(key)));
  const selected = tabs.find(tab => tab.id === selection)?.id ?? tabs[0]?.id;
  const canReset = workspace.capabilities.includes("workspace.reset");
  if (!workspace.current?.active || (!tabs.length && !canReset)) {
    return <p role="alert">현재 계정으로 관리자 화면을 열 수 없습니다.</p>;
  }
  return <div className="adm-workspace">
    <div className="adm-heading"><h1>관리자</h1>
      {canReset && <button type="button" className="adm-secondary" onClick={onReset}><RotateCcw size={15} />데모 초기화</button>}
    </div>
    {tabs.length > 0 && <div className="adm-tabs" role="group" aria-label="관리 메뉴">{tabs.map(({ id, name, icon: Icon }) =>
      <button type="button" key={id} aria-pressed={selected === id} onClick={() => { setSelection(id); setFeedback(""); }}>
        <Icon size={16} aria-hidden="true" />{name}
      </button>
    )}</div>}
    <div className="adm-feedback" role="status">{feedback}</div>
    {selected === "employees" && <AdminEmployees workspace={workspace} onSaved={setFeedback} />}
    {selected === "departments" && <CatalogPanel kind="departments" workspace={workspace} onSaved={setFeedback} />}
    {selected === "titles" && <div className="adm-catalog-grid">
      <CatalogPanel kind="ranks" workspace={workspace} onSaved={setFeedback} /><CatalogPanel kind="positions" workspace={workspace} onSaved={setFeedback} />
    </div>}
    {selected === "shortcuts" && <ShortcutSettings workspace={workspace} />}
    {selected === "permissions" && <AdminPermissions workspace={workspace} onSaved={setFeedback} />}
    {!selected && canReset && <p className="adm-hint">데모 초기화로 이 브라우저의 시연 데이터를 처음 상태로 되돌릴 수 있습니다.</p>}
  </div>;
}
