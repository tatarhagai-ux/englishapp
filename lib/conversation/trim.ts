import type { Turn } from "./types";

/** About an hour of talking: what the report model reads quickly and still pays attention to. */
export const REPORT_MAX_CHARS = 40_000;

/**
 * A very long conversation keeps its newest part for the report, starting on a tutor line
 * so the first answer still has its question.
 */
export function trimForReport(history: Turn[], maxChars = REPORT_MAX_CHARS): Turn[] {
  let chars = 0;
  let from = history.length;
  while (from > 0 && chars + history[from - 1].text.length <= maxChars) chars += history[--from].text.length;
  if (from === 0) return history;
  const kept = history.slice(Math.min(from, history.length - 1));
  const start = kept.findIndex((t) => t.role === "tutor");
  const out = start > 0 ? kept.slice(start) : kept;
  return out.some((t) => t.role === "learner") ? out : kept;
}
