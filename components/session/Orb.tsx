"use client";

import { motion, useReducedMotion } from "motion/react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

const LABEL: Record<OrbState, string> = {
  idle: "Your turn",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
};

/** A small animated presence: breathes while listening, pulses while the other side talks. */
export function Orb({ state, size = 72, showLabel = true }: { state: OrbState; size?: number; showLabel?: boolean }) {
  const reduce = useReducedMotion();
  const animate =
    reduce || state === "idle"
      ? { scale: 1 }
      : state === "speaking"
        ? { scale: [1, 1.12, 0.96, 1.08, 1] }
        : state === "listening"
          ? { scale: [1, 1.05, 1] }
          : { scale: [1, 0.85, 1] };
  return (
    <div className="flex flex-col items-center gap-2" role="status" aria-label={LABEL[state]}>
      <motion.div
        aria-hidden
        className="rounded-full"
        style={{
          width: size,
          height: size,
          background: state === "listening" ? "var(--go)" : state === "idle" ? "var(--line)" : "var(--accent)",
          boxShadow: state === "idle" ? "none" : "0 0 0 4px var(--accent-soft)",
        }}
        animate={animate}
        transition={{
          duration: state === "thinking" ? 2 : 1.4,
          repeat: state === "idle" ? 0 : Infinity,
          ease: "easeInOut",
        }}
      />
      {showLabel && <span className="text-xs font-extrabold text-dim">{LABEL[state]}</span>}
    </div>
  );
}
