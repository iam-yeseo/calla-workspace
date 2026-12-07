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
  loadWorkspace, resetDemo, signIn, signOut, subscribeWorkspace, updateProfile,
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
  const [panel, setPanel] = useState<Panel | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetting, setResetting] = useState(false);
  const userId = useRef<string | null | undefined>(undefined);
  const revision = useRef(0);

  const accept = useCallback((next: WorkspaceSnapshot) => {
    const nextId = next.current?.id ?? null;
    if (userId.current !== undefined && userId.current !== nextId) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setPanel(null);
      setResetError("");
      setFeedback(null);
    }
    userId.current = nextId;
    setWorkspace(next);
    setLoadError("");
  }, []);

  const reload = useCallback(async () => {
    const version = ++revision.current;
    try {
      const next = await loadWorkspace();
      if (version === revision.current) accept(next);
    } catch (error) {
      if (version === revision.current) {
        setLoadError(errorMessage(error));
        setPanel(null);
        setWorkspace(null);
      }
    }
  }, [accept]);

  useEffect(() => {
    void reload();
    const unsubscribe = subscribeWorkspace(() => { void reload(); });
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
  }, [reload]);

  async function apply(pending: Promise<WorkspaceSnapshot>) {
    await pending;
    // 편집·전환이 겹치면 마지막으로 선택된 계정의 접근 범위를 다시 조회한다.
    await reload();
  }

  async function selectAccount(id: string) {
    await apply(signIn(id));
    setPanel(null);
  }

  if (!workspace) return (
    <main className="load-state">
      <Brand />
      <p role={loadError ? "alert" : "status"}>{loadError || "워크스페이스를 불러오는 중입니다…"}</p>
      {loadError && <button className="primary-button" onClick={()=>{setLoadError("");void reload();}}>다시 시도</button>}
    </main>
  );

  const employee = workspace.current;
  if (!employee) return <AccountPicker workspace={workspace} onSelect={selectAccount} />;

  async function confirmReset() {
    if (resetting || !employee) return;
    setResetting(true);
    setResetError("");
    try { await apply(resetDemo(employee.id)); }
    catch (err) { setResetError(errorMessage(err)); }
    finally { setResetting(false); }
  }

  return (
    <>
      <WorkspaceShell key={employee.id} workspace={workspace}
        onProfile={()=>setPanel("profile")} onSwitch={()=>setPanel("switch")}
        onLogout={()=>{void apply(signOut()).catch(error=>setFeedback({message:errorMessage(error),error:true}));}}
        onReset={()=>{setResetError("");setPanel("reset");}} />
      {panel === "switch" && <Dialog title="계정 전환" onClose={()=>setPanel(null)}>
        <AccountPicker workspace={workspace} mode="switch" onSelect={selectAccount} onCancel={()=>setPanel(null)} />
      </Dialog>}
      {panel === "profile" && <Dialog title="내 프로필" onClose={()=>setPanel(null)}>
        <ProfileSettings employee={employee} workspace={workspace} onCancel={()=>setPanel(null)}
          onSave={async(extension,avatar)=>{
            await apply(updateProfile(employee.id,{extension,avatar}));
            setPanel(null);
            setFeedback({message:"프로필을 저장했습니다."});
          }} />
      </Dialog>}
      {panel === "reset" && <Dialog title="데모 초기화" onClose={()=>{if(!resetting)setPanel(null);}}>
        <div className="reset-body">
          <p>이 브라우저에서 보낸 메시지·첨부, 업무·업무일지와 변경한 직원·권한·프로필을 지우고 모든 데모 데이터를 처음 상태로 복원합니다. 초기화 후 계정 선택 화면으로 이동합니다.</p>
          {resetError && <p className="form-error" role="alert">{resetError}</p>}
          <div className="dialog-buttons"><button className="quiet-button" disabled={resetting} onClick={()=>setPanel(null)}>취소</button><button className="danger-button" disabled={resetting} onClick={()=>void confirmReset()}>{resetting ? "초기화 중…" : "초기화하기"}</button></div>
        </div>
      </Dialog>}
      {feedback && !panel && <div className={feedback.error?"global-notice error":"global-notice"}><span role={feedback.error?"alert":"status"}>{feedback.message}</span><button className="icon-control" aria-label="알림 닫기" onClick={()=>setFeedback(null)}><X size={16}/></button></div>}
    </>
  );
}
