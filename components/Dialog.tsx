"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";

function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
    "button, a[href], input, select, textarea, [tabindex]",
  )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length &&
    getComputedStyle(el).visibility !== "hidden");
  const stops = controls.filter(el => {
    if (!(el instanceof HTMLInputElement) || el.type !== "radio" || !el.name) return true;
    const group = controls.filter((other): other is HTMLInputElement => other instanceof HTMLInputElement &&
      other.type === "radio" && other.name === el.name && other.form === el.form);
    return el === (group.find(radio => radio.checked) ?? group[0]);
  });
  const first = stops[0], last = stops.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

export function Dialog({title, onClose, children}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = ref.current!;
    const previousFocus = document.activeElement as HTMLElement | null;
    element.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  return (
    <dialog ref={ref} className="work-dialog" aria-labelledby={titleId} onKeyDown={keepTabInside}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header className="work-dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-control" aria-label="닫기" onClick={onClose}><X size={20} /></button>
      </header>
      {children}
    </dialog>
  );
}
