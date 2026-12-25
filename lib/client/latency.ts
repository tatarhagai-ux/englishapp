"use client";

/** How long he waits from sending an answer until the tutor's voice starts: the last 20 replies. */
const KEY = "sw_reply_wait_v1";
const KEEP = 20;

function read(): number[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export function recordReplyWait(ms: number) {
  if (!(ms > 0) || ms > 60_000) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...read(), Math.round(ms)].slice(-KEEP)));
  } catch {
    // Only a measurement; losing it is fine.
  }
}

/** The middle value, so one slow moment doesn't skew it. Null until there are a few replies. */
export function typicalReplyWait(): { ms: number; replies: number } | null {
  const list = read().sort((a, b) => a - b);
  return list.length < 3 ? null : { ms: list[Math.floor(list.length / 2)], replies: list.length };
}
