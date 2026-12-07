export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_MESSAGE_LENGTH = 10_000;
export const REACTION_EMOJIS = ["👍", "❤️", "✅", "🎉", "👀", "🙏"] as const;

export interface AttachmentMeta {
  id: string;
  name: string;
  type: string;
  size: number;
}

export interface MessageFile {
  name: string;
  blob: Blob;
}

export interface SendMessageInput {
  conversationId: string;
  body: string;
  requestId: string;
  mentionIds?: string[];
  replyToId?: string | null;
  threadRootId?: string | null;
  attachments?: MessageFile[];
}

export interface EditMessageInput {
  body: string;
  mentionIds?: string[];
  expectedBody?: string;
  expectedEditedAt?: string | null;
}

export interface CreateGroupInput {
  title: string;
  memberIds: string[];
  requestId: string;
}

export function isPreviewableImage(type: string): boolean {
  return ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(type.toLowerCase());
}

export function validateAttachments(files: readonly MessageFile[]): void {
  if (!Array.isArray(files) || files.length > MAX_ATTACHMENTS) {
    throw new Error("메시지 한 개에는 파일을 최대 3개까지 첨부할 수 있습니다.");
  }
  for (const file of files) {
    if (!file || typeof file.name !== "string" || !file.name.trim() || !(file.blob instanceof Blob)) {
      throw new Error("첨부할 파일을 다시 선택해 주세요.");
    }
    if (file.blob.size > MAX_ATTACHMENT_BYTES) throw new Error("파일 한 개의 크기는 최대 5 MiB입니다.");
  }
}
