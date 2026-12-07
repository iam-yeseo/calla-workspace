"use client";

import { ArrowLeft, MessageSquareText } from "lucide-react";
import type { WorkspaceSnapshot } from "../lib/workspace";
import { Unavailable } from "./ActivityWorkspace";

interface Props {
  workspace: WorkspaceSnapshot;
  conversationId: string | null;
  messageId: string | null;
}

export function TaskRequestHandoff({ workspace, conversationId, messageId }: Props) {
  const source = workspace.activity.messages.find(message =>
    message.id === messageId && message.conversationId === conversationId && !message.deletedAt);
  if (!source) return <Unavailable back="#messenger" label="대화 목록으로" />;

  const returnUrl = `#messenger/${encodeURIComponent(source.conversationId)}?message=${encodeURIComponent(source.id)}`;
  return <section className="act act-handoff" key={source.id}>
    <h1>업무 요청 작성</h1>
    <div className="act-detail">
      <a className="act-source" href={returnUrl}><MessageSquareText size={16} />원본 메시지 열기</a>
      <label>업무 제목<input type="text" placeholder="담당자에게 요청할 업무" /></label>
      <label>공유할 내용<textarea rows={4} placeholder="담당자에게 전달할 내용을 직접 입력하세요." /></label>
      <p className="act-handoff-note">현재 데모는 작성 화면까지 제공합니다. 담당자 지정과 요청 저장은 Phase 4에서 연결됩니다.</p>
      <a className="act-back" href={returnUrl}><ArrowLeft size={16} />취소하고 대화로 돌아가기</a>
    </div>
  </section>;
}
