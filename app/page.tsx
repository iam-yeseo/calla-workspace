"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { seoulDate } from "../lib/activity";
import { AccountPicker } from "../components/AccountPicker";
import { Brand } from "../components/Brand";
import { Dialog } from "../components/Dialog";
import { ProfileSettings } from "../components/ProfileSettings";
import { WorkspaceShell } from "../components/WorkspaceShell";
import {
  getRecoveryAccount, loadWorkspace, resetDemo, signIn, signOut, subscribeWorkspace, updateProfile,
  type WorkspaceSnapshot,
} from "../lib/workspace";

type Panel = "switch" | "profile" | "reset";
type Feedback = { message: string; error?: boolean };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "브라우저 저장소를 열 수 없습니다. 잠시 후 다시 시도해 주세요.";
}

export default function Home() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [loadError, setLoadError] = useState("");
  const [recoveryAccount, setRecoveryAccount] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetting, setResetting] = useState(false);
  const userId = useRef<string | null | undefined>(undefined);
  const revision = useRef(0);
  const focusLogin = useRef(false);
  // 워크스페이스가 화면에 열려 있는지. 닫힌 동안에는 확인용 재조회가 화면을 되살리지 않는다.
  const shown = useRef(false);

  const accept = useCallback((next: WorkspaceSnapshot) => {
    const nextId = next.current?.id ?? null;
    if (userId.current !== undefined && userId.current !== nextId) {
      focusLogin.current = nextId === null;
      // Next가 감싼 history.replaceState는 라우터 주소를 뒤늦게 한 번 더 맞춘다. 그 사이 직원이 메뉴를
      // 눌러 옮긴 해시가 지워지지 않도록 브라우저 원본 메서드로 해시만 비운다.
      const { workOsNotification: _restore, ...state } = (window.history.state ?? {}) as Record<string, unknown>;
      History.prototype.replaceState.call(window.history, state, "", window.location.pathname + window.location.search);
      setPanel(null);
      setResetError("");
      setFeedback(null);
    }
    userId.current = nextId;
    shown.current = true;
    setWorkspace(next);
    setRecoveryAccount(null);
    setLoadError("");
  }, []);

  const activeId = workspace?.current?.id;
  useEffect(() => {
    if (activeId) return;
    document.title = workspace ? "데모 계정 선택 · Work OS" : "Work OS · 사내 워크스페이스";
    if (workspace && focusLogin.current) {
      document.getElementById("login-welcome")?.focus();
      focusLogin.current = false;
    }
  }, [workspace, activeId]);

  const reload = useCallback(async () => {
    const version = ++revision.current;
    setRecoveryAccount(null);
    try {
      const next = await loadWorkspace();
      if (version === revision.current) accept(next);
    } catch (error) {
      if (version === revision.current) {
        shown.current = false;
        setLoadError(errorMessage(error));
        setPanel(null);
        setWorkspace(null);
        const id = await getRecoveryAccount(error);
        if (version === revision.current) setRecoveryAccount(id);
      }
    }
  }, [accept]);

  // 화면이 요청한 확인용 재조회. 저장이 거절된 뒤 최신 내용을 보여 주려는 것이므로, 읽지 못하면 보던 화면을
  // 그대로 둔다. 오류 화면으로 바꾸면 편집기가 내려가 저장에 실패한 입력까지 사라진다. 편집기에는 이미 실패
  // 안내가 있고, 다음 저장이나 변경 알림에서 다시 읽는다.
  const refresh = useCallback(async () => {
    // 닫힌 화면에는 지킬 입력이 없다. 로딩·오류 화면은 진행 중인 재조회나 ‘다시 시도’가 연다.
    if (!shown.current) return;
    const version = revision.current;
    let next: WorkspaceSnapshot;
    try { next = await loadWorkspace(); } catch { return; }
    // 그 사이 시작된 재조회가 있으면 그쪽이 더 새 내용을 읽는다. 없으면 먼저 시작된 재조회의 결과가 덮지 못하게 한다.
    if (version !== revision.current) return;
    ++revision.current;
    accept(next);
  }, [accept]);

  // 저장 단계가 계정 불일치를 확인했다. 이 창이 그리던 화면은 더 이상 현재 계정의 것이 아니므로, 새 계정을
  // 읽기 전에 먼저 닫는다. 이전 직원의 업무 본문·편집기·입력하던 내용이 함께 내려간다. 읽는 동안에는 로딩
  // 화면이, 읽지 못하면 오류·재시도 화면이 보이고, 읽으면 현재 계정의 권한으로 열린다.
  const leave = useCallback(() => {
    shown.current = false;
    setPanel(null);
    setResetError("");
    setFeedback(null);
    setLoadError("");
    setWorkspace(null);
    void reload();
  }, [reload]);

  useEffect(() => {
    void reload();
    const unsubscribe = subscribeWorkspace(() => { void reload(); }, () => { void refresh(); }, leave);
    let renderedDay = seoulDate(new Date());
    const refreshDate = () => {
      const today = seoulDate(new Date());
      if (today !== renderedDay) {
        renderedDay = today;
        void reload();
      }
    };
    const timer = window.setInterval(refreshDate, 30_000);
    document.addEventListener("visibilitychange", refreshDate);
    return () => {
      ++revision.current;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshDate);
      unsubscribe();
    };
  }, [reload, refresh, leave]);

  async function apply(pending: Promise<WorkspaceSnapshot>) {
    await pending;
    // 편집·전환이 겹치면 마지막으로 선택된 계정의 접근 범위를 다시 조회한다.
    await reload();
  }

  async function selectAccount(id: string) {
    await apply(signIn(id));
    setPanel(null);
  }

  async function confirmReset() {
    const actorId = workspace?.current?.id ?? recoveryAccount;
    if (resetting || !actorId) return;
    focusLogin.current = true;
    setResetting(true);
    setResetError("");
    try {
      await apply(resetDemo(actorId));
      setPanel(null);
    }
    catch (err) { focusLogin.current = false; setResetError(errorMessage(err)); }
    finally { setResetting(false); }
  }

  function openReset() {
    setResetError("");
    setPanel("reset");
  }

  const resetDialog = panel === "reset" && (
    <Dialog title="데모 초기화" onClose={() => { if (!resetting) setPanel(null); }}>
      <div className="reset-body">
        <p>이 브라우저에서 보낸 메시지·첨부, 업무·업무일지, 공지·알림과 변경한 직원·권한·프로필·바로가기 설정을 지우고 모든 데모 데이터를 처음 상태로 복원합니다. 초기화 후 계정 선택 화면으로 이동합니다.</p>
        {resetError && <p className="form-error" role="alert">{resetError}</p>}
        <div className="dialog-buttons">
          <button className="quiet-button" disabled={resetting} onClick={() => setPanel(null)}>취소</button>
          <button className="danger-button" disabled={resetting} onClick={() => void confirmReset()}>
            {resetting ? "초기화 중…" : "초기화하기"}
          </button>
        </div>
      </div>
    </Dialog>
  );

  if (!workspace) return <>
    <main className="load-state">
      <Brand />
      <p role={loadError ? "alert" : "status"}>{loadError || "워크스페이스를 불러오는 중입니다…"}</p>
      {loadError && <button className="primary-button" onClick={()=>{setLoadError("");void reload();}}>다시 시도</button>}
      {loadError && recoveryAccount && <button className="quiet-button" onClick={openReset}>데모 초기화</button>}
    </main>
    {resetDialog}
  </>;

  const employee = workspace.current;
  if (!employee) return <AccountPicker workspace={workspace} onSelect={selectAccount} />;

  return (
    <>
      <WorkspaceShell key={employee.id} workspace={workspace}
        onProfile={()=>setPanel("profile")} onSwitch={()=>setPanel("switch")}
        onLogout={()=>{void apply(signOut()).catch(error=>setFeedback({message:errorMessage(error),error:true}));}}
        onReset={openReset} />
      {panel === "switch" && <Dialog title="계정 전환" onClose={()=>setPanel(null)}>
        <AccountPicker workspace={workspace} mode="switch" onSelect={selectAccount} onCancel={()=>setPanel(null)} />
      </Dialog>}
      {panel === "profile" && <Dialog title="내 프로필" onClose={()=>setPanel(null)}>
        <ProfileSettings employee={employee} workspace={workspace} onCancel={()=>setPanel(null)}
          onSave={async(extension,avatar,timeFormat)=>{
            await apply(updateProfile(employee.id,{extension,avatar,timeFormat}));
            setPanel(null);
            setFeedback({message:"프로필을 저장했습니다."});
          }} />
      </Dialog>}
      {resetDialog}
      {feedback && !panel && <div className={feedback.error?"global-notice error":"global-notice"}><span role={feedback.error?"alert":"status"}>{feedback.message}</span><button className="icon-control" aria-label="알림 닫기" onClick={()=>setFeedback(null)}><X size={16}/></button></div>}
    </>
  );
}
