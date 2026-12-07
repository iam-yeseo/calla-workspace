"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  ArrowRight, CalendarDays, ChevronDown, HardDrive, LoaderCircle,
  Search, UsersRound, X,
} from "lucide-react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import { studioCoverUrl } from "../lib/public-assets";
import { Brand } from "./Brand";
import "./account-picker.css";

interface AccountPickerProps {
  workspace: WorkspaceSnapshot;
  onSelect: (id: string) => Promise<void>;
  mode?: "login" | "switch";
  onCancel?: () => void;
}

const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long",
});
const compactDateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short",
});

export function AccountPicker({ workspace, onSelect, mode = "login" }: AccountPickerProps) {
  const { employees, departments, roles, current } = workspace;
  const switching = mode === "switch";
  const [department, setDepartment] = useState("");
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState(() => switching ? current?.id : "emp-sales");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const radioGroup = useId();

  const normalizedQuery = query.trim().toLocaleLowerCase("ko-KR");
  const visible = employees.filter(employee =>
    employee.active && (!department || employee.departmentId === department)
    && employee.name.toLocaleLowerCase("ko-KR").includes(normalizedQuery)
  );
  // 첫 화면에서 시연에 사용하는 직원·담당자·관리자·경영진을 바로 고를 수 있다.
  const demoOrder = ["emp-sales", "emp-tech", "emp-admin", "emp-director"];
  const order = (id: string) => {
    const index = demoOrder.indexOf(id);
    return index < 0 ? demoOrder.length : index;
  };
  visible.sort((left, right) => order(left.id) - order(right.id));
  const selected = visible.find(employee => employee.id === choice) ?? visible[0];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || locked.current || (switching && selected.id === current?.id)) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await onSelect(selected.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "계정을 열지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const form = (
    <form className={`ak-form${switching ? " ak-form--switch" : ""}`} aria-labelledby={titleId} onSubmit={submit}>
      <div className={switching ? "ak-visually-hidden" : "ak-form-heading"}>
        <h2 id={titleId}>{switching ? "전환할 직원 선택" : "데모 계정 선택"}</h2>
        {!switching && (
          <span className="ak-people-count" aria-live="polite">
            <UsersRound size={16} strokeWidth={1.7} aria-hidden="true" /> {visible.length}명
          </span>
        )}
      </div>
      <div className="ak-filters">
        <div className="ak-search">
          <Search size={17} aria-hidden="true" />
          <input ref={searchRef} type="text" value={query} aria-label="직원 이름 검색"
            placeholder="직원 이름 검색" autoComplete="off" onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
            }} />
          {query && (
            <button type="button" className="ak-clear" aria-label="검색어 지우기" onClick={() => {
              setQuery("");
              searchRef.current?.focus();
            }}>
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="ak-department">
          <select aria-label="부서 필터" value={department} onChange={event => setDepartment(event.target.value)}>
            <option value="">전체 부서</option>
            {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </div>
      </div>
      <div className="ak-candidates" role="radiogroup" aria-label="직원 계정">
        {visible.map(employee => {
          const active = employee.id === selected?.id;
          const dept = departments.find(item => item.id === employee.departmentId)?.name;
          const role = roles.find(item => item.id === employee.roleId)?.name;
          return (
            <label className={`ak-candidate${active ? " ak-candidate--selected" : ""}`} key={employee.id}>
              <input type="radio" className="ak-radio-input" name={radioGroup}
                checked={active} value={employee.id} onChange={() => { setChoice(employee.id); setError(""); }} />
              <span aria-hidden="true" className={`ak-avatar ak-avatar--${employee.avatar}`}>
                {employee.name.slice(0, 1)}
              </span>
              <span className="ak-person">
                <span className="ak-name">
                  {employee.name}
                  {switching && employee.id === current?.id && <span className="ak-current">현재 계정</span>}
                </span>
                <span className="ak-person-meta">{[dept ?? "소속 미지정", role].filter(Boolean).join(" · ")}</span>
              </span>
              <span aria-hidden="true" className="ak-radio-mark" />
            </label>
          );
        })}
        {!visible.length && (
          <div className="ak-empty" role="status">
            <p>{employees.some(employee => employee.active) ? "조건에 맞는 직원이 없습니다." : "선택할 수 있는 계정이 없습니다."}</p>
            {(query || department) && <button type="button" onClick={() => {
              setQuery("");
              setDepartment("");
              searchRef.current?.focus();
            }}>검색 조건 지우기</button>}
          </div>
        )}
      </div>
      {error && <p className="ak-error" role="alert">{error}</p>}
      <button type="submit" className="ak-submit" disabled={busy || !selected || (switching && selected.id === current?.id)}>
        {busy ? "계정 여는 중" : switching ? "선택한 계정으로 전환" : "선택한 계정으로 로그인"}
        {busy ? <LoaderCircle size={18} className="ak-spinner" aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
      </button>
    </form>
  );

  if (switching) return form;
  const today = new Date();
  return (
    <div className="ak-login">
      <header className="ak-header">
        <div className="ak-header-inner">
          <div className="ak-brand"><Brand /><span className="ak-demo-label">데모 환경</span></div>
          <span className="ak-date">
            <CalendarDays size={16} aria-hidden="true" />
            <span className="ak-date-full">{dateFormat.format(today)}</span>
            <span className="ak-date-compact">{compactDateFormat.format(today)}</span>
          </span>
        </div>
      </header>
      <main className="ak-main">
        <section className="ak-intro" aria-labelledby="login-welcome">
          <h1 id="login-welcome" tabIndex={-1}>반가워요,<br /><span lang="en">Work OS</span>입니다.</h1>
          <p>직원 계정을 선택하고 우리 회사의 워크스페이스에 입장하세요.</p>
          <div className="ak-hero-art">
            <Image src={studioCoverUrl} alt="푸른 오디오 믹서의 페이더와 조절 다이얼"
              fill sizes="(max-width: 800px) 92vw, 550px" unoptimized priority />
          </div>
        </section>
        {form}
      </main>
      <footer className="ak-footer">
        <div><HardDrive size={15} aria-hidden="true" /><span>데모 데이터는 이 브라우저에만 저장됩니다.</span></div>
      </footer>
    </div>
  );
}
