"use client";

import { motion, useReducedMotion } from "motion/react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

const LABEL: Record<OrbState, string> = {
  idle: "Your turn",
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
};

const BARS = [0.35, 0.7, 1, 0.6, 0.3];

/** A small live wave: in his color while he talks, in the other side's color while they do. */
export function Orb({ state, size = 72, showLabel = true }: { state: OrbState; size?: number; showLabel?: boolean }) {
  const reduce = useReducedMotion();
  const moving = !reduce && state !== "idle";
  const color = state === "listening" ? "var(--accent)" : state === "idle" ? "var(--text-faint)" : "var(--accent-2)";
  return (
    <div className="flex flex-col items-center gap-2" role="status" aria-label={LABEL[state]}>
      <div aria-hidden className="flex items-center justify-center gap-[9%]" style={{ width: size, height: size }}>
        {BARS.map((h, i) => (
          <motion.span
            key={i}
            className="h-full flex-1 rounded-full"
            style={{ background: color }}
            initial={false}
            animate={
              moving
                ? { scaleY: state === "thinking" ? [0.18, 0.4, 0.18] : [h * 0.4, h, h * 0.55, h * 0.9, h * 0.4] }
                : { scaleY: state === "idle" ? 0.18 : h }
            }
            transition={
              moving
                ? { duration: state === "thinking" ? 1.2 : 0.9, repeat: Infinity, ease: "easeInOut", delay: i * 0.1 }
                : { duration: 0.2 }
            }
          />
        ))}
      </div>
      {showLabel && <span className="text-xs font-extrabold text-dim">{LABEL[state]}</span>}
    </div>
  );
}
