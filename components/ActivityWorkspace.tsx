import { ChevronRight, ShieldCheck } from "lucide-react";

export function Unavailable({back = "#home", label = "홈으로 이동"}: {back?:string; label?:string}) {
  return <section className="ws-denied">
    <ShieldCheck size={32} /><h1>이 화면을 열 수 없습니다</h1>
    <p>현재 계정으로 이용할 수 있는 목록에서 다시 선택해 주세요.</p>
    <a className="ws-back-home" href={back}>{label}<ChevronRight size={16}/></a>
  </section>;
}
