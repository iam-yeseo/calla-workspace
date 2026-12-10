import { ArrowLeft } from "lucide-react";

// 모바일 상세·작성 화면은 공통 헤더와 하단 탭 대신 이 줄에서 뒤로 간다(PC에서는 숨김).
// 제목은 본문의 제목이나 영역 이름과 겹치므로 화면 판독기에는 뒤로 가기 링크만 읽힌다.
export function MobileBar({ back, backLabel, title, section }: { back: string; backLabel: string; title: string; section: string }) {
  return <div className="ws-mobile-bar">
    <a href={back} aria-label={backLabel}><ArrowLeft size={22} aria-hidden="true" /></a>
    <p aria-hidden="true"><strong>{title}</strong><span>{section}</span></p>
  </div>;
}
