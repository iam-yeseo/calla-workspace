"use client";

import { useRef, useState, type FormEvent } from "react";
import { Building2, ExternalLink, MessagesSquare } from "lucide-react";
import { saveShortcut, type ShortcutKind, type ShortcutSetting, type WorkspaceSnapshot } from "../lib/workspace";

const programs = [
  { kind: "erp", label: "ERP", icon: Building2 },
  { kind: "channelTalk", label: "채널톡", icon: MessagesSquare },
] as const;

// variant="list"는 모바일 더보기의 ‘외부 프로그램’ 카드다. 프로그램 아이콘과 ‘ERP 바로가기’ 이름, 새 창 표시를 한 줄에 둔다.
export function Shortcuts({ shortcuts, compact = false, variant = "nav" }: Pick<WorkspaceSnapshot, "shortcuts"> & {
  compact?: boolean; variant?: "nav" | "list";
}) {
  const [selected, setSelected] = useState<ShortcutKind | null>(null);
  if (variant === "list") return <div className="ws-more-shortcuts">
    <h2 className="ws-more-label">외부 프로그램</h2>
    <div className="ws-more-card ws-more-actions">
      {programs.map(({kind, label, icon: Icon}) => {
        const content = <><Icon aria-hidden="true" /><span className="ws-more-action-label">{label} 바로가기</span>
          <ExternalLink className="ws-more-external" aria-hidden="true" /></>;
        const url = shortcuts[kind].url;
        return url
          ? <a key={kind} href={url} target="_blank" rel="noopener noreferrer" title={label + " 새 탭에서 열기"}>{content}</a>
          : <button type="button" key={kind} onClick={() => setSelected(kind)}>{content}</button>;
      })}
    </div>
    <div role="status" className="ws-shortcut-status">{selected && !shortcuts[selected].url &&
      programs.find(item => item.kind === selected)?.label + " 주소가 설정되지 않았습니다."}</div>
  </div>;
  return <div className="ws-shortcuts">
    <p className="ws-side-label">바로가기</p>
    {programs.map(({kind, label}) => {
      const content = <><ExternalLink size={20} strokeWidth={1.8} aria-hidden="true" />
        <span className="ws-nav-label">{label}<span className="sr-only"> 바로가기</span></span></>;
      const url = shortcuts[kind].url;
      return url
        ? <a key={kind} href={url} target="_blank" rel="noopener noreferrer" title={label + " 새 탭에서 열기"}>{content}</a>
        : <button type="button" key={kind} title={compact ? label + " 바로가기" : undefined} onClick={() => setSelected(kind)}>{content}</button>;
    })}
    <div role="status" className="ws-shortcut-status">{selected && !shortcuts[selected].url &&
      programs.find(item => item.kind === selected)?.label + " 주소가 설정되지 않았습니다."}</div>
  </div>;
}

function ShortcutForm({actorId, kind, label, setting}: {
  actorId: string; kind: ShortcutKind; label: string; setting: ShortcutSetting;
}) {
  const [draft, setDraft] = useState<{value: string; base: string | null} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const saving = useRef(false);
  const stale = !!draft && draft.base !== setting.updatedAt;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || stale || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const snapshot = await saveShortcut(actorId, kind, draft.value.trim(), draft.base);
      setDraft(null);
      setSaved(snapshot.shortcuts[kind].url ? label + " 주소를 저장했습니다." : label + " 주소를 해제했습니다.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "주소를 저장하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return <form className="ext-form" aria-label={label + " 바로가기 설정"} onSubmit={submit} noValidate>
    <label htmlFor={"ext-" + kind}>{label} 주소</label>
    <div className="ext-field">
      <input id={"ext-" + kind} type="url" placeholder="https://" autoCapitalize="none" autoComplete="off" spellCheck={false}
        value={draft?.value ?? setting.url} disabled={busy} aria-invalid={!!error} onChange={event => {
          setDraft({value:event.target.value, base:draft ? draft.base : setting.updatedAt});
          setError(""); setSaved("");
        }} />
      <button type="submit" className="adm-primary" disabled={!draft || draft.value.trim() === setting.url || busy || stale}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </div>
    {error && <p className="adm-error" role="alert">{error}</p>}
    {stale && !busy && <div className="ext-conflict"><p role="status">다른 창에서 주소를 변경했습니다.</p>
      <button className="adm-secondary" type="button" onClick={() => {setDraft(null); setError("");}}>최신 주소 불러오기</button></div>}
    {saved && <p className="ext-saved" role="status">{saved}</p>}
  </form>;
}

export function ShortcutSettings({workspace}: {workspace: WorkspaceSnapshot}) {
  if (!workspace.current || !workspace.capabilities.includes("shortcuts.manage")) return null;
  return <section className="adm-section ext-settings">
    <h2>외부 프로그램 바로가기</h2>
    <p className="ext-hint">직원들이 사용할 HTTPS 주소를 입력하세요. 주소를 비우고 저장하면 바로가기가 해제됩니다.</p>
    {programs.map(({kind, label}) => <ShortcutForm key={kind} actorId={workspace.current!.id}
      kind={kind} label={label} setting={workspace.shortcuts[kind]} />)}
  </section>;
}
