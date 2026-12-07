"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Dialog } from "./Dialog";

export function AdminEditor({ title, children, onClose, onSave }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await onSave();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "저장하지 못했습니다. 다시 시도해 주세요.");
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={() => { if (!busy) onClose(); }}>
      <form className="adm-form" onSubmit={submit}>
        <fieldset disabled={busy}>{children}</fieldset>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <div className="adm-form-actions">
          <button type="button" className="adm-secondary" disabled={busy} onClick={onClose}>취소</button>
          <button type="submit" className="adm-primary" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
        </div>
      </form>
    </Dialog>
  );
}
