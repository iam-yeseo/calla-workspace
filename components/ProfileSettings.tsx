"use client";

import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { AVATARS, TIME_FORMATS, type Employee, type TimeFormat, type WorkspaceSnapshot } from "../lib/workspace";
import { TIME_FORMAT_LABELS } from "../lib/time-format";

const paletteNames: Record<string,string> = {
  indigo: "남색", teal: "청록", violet: "보라", amber: "호박색", rose: "장미색", blue: "파랑",
};

export function ProfileSettings({ employee, workspace, onSave, onCancel }: {
  employee: Employee;
  workspace: WorkspaceSnapshot;
  onSave: (extension: string, avatar: string, timeFormat: TimeFormat) => Promise<void>;
  onCancel: () => void;
}) {
  const [extension,setExtension] = useState(employee.extension);
  const [avatar,setAvatar] = useState(employee.avatar);
  const [timeFormat,setTimeFormat] = useState<TimeFormat>(workspace.preferences.timeFormat);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try { await onSave(extension,avatar,timeFormat); }
    catch (err) { setError(err instanceof Error ? err.message : "프로필을 저장하지 못했습니다. 다시 시도해 주세요."); }
    finally { setPending(false); }
  }
  const department = workspace.departments.find(item => item.id===employee.departmentId)?.name;
  return (
    <form className="profile-form" onSubmit={submit}>
      <div className="profile-summary">
        <span className="profile-avatar" data-color={avatar} aria-hidden="true">{employee.name.trim().slice(0, 1)}</span>
        <div><strong>{employee.name}</strong><p>{[department, employee.rank, employee.position].filter(Boolean).join(" · ")}</p></div>
      </div>
      <fieldset className="profile-colors"><legend>프로필 색상</legend>
        <div>{AVATARS.map(color => (
          <label key={color} className="profile-swatch" data-color={color} title={paletteNames[color]}>
            <input type="radio" name="avatar" aria-label={paletteNames[color]} checked={color===avatar} onChange={()=>setAvatar(color)} />
            <span>{color === avatar && <Check size={16} strokeWidth={3}/>}</span>
          </label>
        ))}</div>
      </fieldset>
      <label className="profile-field" htmlFor="employee-extension">사내 내선번호</label>
      <input className="profile-input" id="employee-extension" value={extension} onChange={e=>setExtension(e.target.value)} inputMode="numeric" pattern="[0-9]{3,4}" minLength={3} maxLength={4} required title="숫자 3~4자리" aria-describedby="extension-help" />
      <small id="extension-help">숫자 3~4자리의 가상 내선번호를 입력해 주세요.</small>
      {/* 메시지·일정·알림·공지의 시각을 이 직원에게만 이 방식으로 보여 준다. */}
      <fieldset className="profile-time" aria-describedby="time-format-help"><legend>시각 표시</legend>
        <div>{TIME_FORMATS.map(format => (
          <label key={format} className="profile-time-option">
            <input type="radio" name="time-format" value={format} checked={timeFormat===format} onChange={()=>setTimeFormat(format)} />
            <span><strong>{TIME_FORMAT_LABELS[format].name}</strong><small>{TIME_FORMAT_LABELS[format].example}</small></span>
          </label>
        ))}</div>
        <small id="time-format-help">메시지·일정·알림·공지의 시각에 적용됩니다. 내 계정에만 적용됩니다.</small>
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-buttons"><button type="button" className="quiet-button" onClick={onCancel}>취소</button><button type="submit" className="primary-button" disabled={pending}>{pending ? "저장 중…" : "변경 사항 저장"}</button></div>
    </form>
  );
}
