"use client";

import { useEffect, useId, useRef } from "react";

/** A panel from the bottom of the screen: a title and a few clear choices. Esc or a tap outside closes it. */
export function Sheet({
  title,
  detail,
  onClose,
  children,
}: {
  title: string;
  detail?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab" || !panel.current) return;
      // Keep the keyboard inside while it's open.
      const stops = panel.current.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]");
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border-t border-line bg-elev px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 outline-none"
      >
        <h2 id={id} className="text-lg font-black">
          {title}
        </h2>
        {detail && <p className="mt-1 text-sm text-dim">{detail}</p>}
        <div className="mt-4 space-y-2">{children}</div>
      </div>
    </div>
  );
}
