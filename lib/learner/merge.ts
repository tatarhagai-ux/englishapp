/**
 * Merge two copies of the learner model (this device and the synced one). Pure and
 * symmetric, so it doesn't matter which side is "local": both devices end up with the
 * same state after one round trip, and nothing either side learned is lost.
 *
 *   sessions by id, phrases by text, mistakes by key, monthly counters by max.
 *
 * Counters (spend, Azure usage, listening XP) take the larger value rather than the sum,
 * because after the first sync both copies already include the shared history. That can
 * under-count when both devices are used before syncing, which is the safe side for XP and
 * close enough for a budget warning.
 */
import type { Card } from "ts-fsrs";
import {
  addExample,
  type ErrorRecord,
  type LearnerState,
  type ListeningState,
  MEMORY_MAX,
  type PhraseRecord,
  type SessionRecord,
} from "./model";

export function mergeStates(a: LearnerState, b: LearnerState): LearnerState {
  const restoredAt = later(a.restoredAt, b.restoredAt);
  const lastReset = later(a.resetAt, b.resetAt);
  // Restoring a backup after "Delete all" brings the old history back on every device.
  const resetAt = lastReset && (!restoredAt || lastReset > restoredAt) ? lastReset : undefined;
  const after = (iso: string | undefined) => !resetAt || (iso ?? "") >= resetAt;

  const removedPhrases = mergeRecords(a.removed?.phrases, b.removed?.phrases, (x, y) => (x >= y ? x : y));
  const removedFacts = mergeRecords(a.removed?.facts, b.removed?.facts, (x, y) => (x >= y ? x : y));
  const removedSessions = [...new Set([...(a.removed?.sessions ?? []), ...(b.removed?.sessions ?? [])])];

  const sessions = mergeBy(
    [...a.sessions, ...b.sessions],
    (s) => s.id,
    (x, y) => {
      const best = betterSession(x, y);
      // Ticking off homework on either device sticks.
      return x.homeworkDone || y.homeworkDone ? { ...best, homeworkDone: true } : best;
    },
  )
    .filter((s) => after(s.startedAt) && !removedSessions.includes(s.id))
    .sort((x, y) => x.startedAt.localeCompare(y.startedAt) || x.id.localeCompare(y.id));

  const phrases = mergeBy([...a.phrases, ...b.phrases], (p) => p.text.toLowerCase(), mergePhrase)
    .filter((p) => {
      const gone = removedPhrases[p.text.toLowerCase()];
      return after(p.addedAt) && !(gone && gone >= p.addedAt);
    })
    .sort((x, y) => x.addedAt.localeCompare(y.addedAt) || x.text.localeCompare(y.text));

  const errors: Record<string, ErrorRecord> = {};
  for (const e of mergeBy([...Object.values(a.errors), ...Object.values(b.errors)], (e) => e.key, mergeError)) {
    if (after(e.lastSeen)) errors[e.key] = e;
  }

  const out: LearnerState = {
    v: 1,
    errors,
    phrases,
    sessions,
    spend: mergeRecords(a.spend, b.spend, Math.max),
  };
  const settings = mergeOptional(a.settings, b.settings, (x, y) => (x.at >= y.at ? x : y));
  if (settings) out.settings = settings;
  const speechUsage = mergeOptional(a.speechUsage, b.speechUsage, (x, y) =>
    mergeRecords(x, y, (u, v) => ({
      ttsChars: Math.max(u.ttsChars, v.ttsChars),
      sttSeconds: Math.max(u.sttSeconds, v.sttSeconds),
    })),
  );
  if (speechUsage) out.speechUsage = speechUsage;
  const listening = mergeOptional(a.listening, b.listening, mergeListening);
  if (listening) out.listening = listening;
  const pronunciation = mergeOptional(a.pronunciation, b.pronunciation, (x, y) =>
    mergeRecords(x, y, (u, v) => ({
      best: Math.max(u.best, v.best),
      attempts: Math.max(u.attempts, v.attempts),
      lastAt: later(u.lastAt, v.lastAt)!,
    })),
  );
  if (pronunciation) out.pronunciation = pronunciation;
  const stories = mergeOptional(a.stories, b.stories, (x, y) =>
    mergeRecords(x, y, (u, v) => ({ best: Math.max(u.best, v.best), at: later(u.at, v.at)! })),
  );
  if (stories) out.stories = stories;
  const readings = mergeOptional(a.readings, b.readings, (x, y) =>
    mergeRecords(x, y, (u, v) => ({ best: Math.max(u.best, v.best), at: later(u.at, v.at)! })),
  );
  if (readings) out.readings = readings;
  const sayDrills = mergeOptional(a.sayDrills, b.sayDrills, (x, y) =>
    mergeRecords(x, y, (u, v) => ({ best: Math.max(u.best, v.best), at: later(u.at, v.at)! })),
  );
  if (sayDrills) out.sayDrills = sayDrills;
  const sayMisses = mergeOptional(a.sayMisses, b.sayMisses, (x, y) =>
    mergeRecords(x, y, (u, v) => (u.at >= v.at ? u : v)),
  );
  if (sayMisses) out.sayMisses = sayMisses;
  const perfectDays = [...new Set([...(a.perfectDays ?? []), ...(b.perfectDays ?? [])])]
    .filter((d) => after(`${d}T23:59:59`))
    .sort();
  if (perfectDays.length) out.perfectDays = perfectDays;
  const feelings = mergeOptional(a.feelings, b.feelings, (x, y) => mergeRecords(x, y, (u) => u));
  if (feelings) out.feelings = feelings;
  const memory = mergeBy(
    [...(a.memory ?? []), ...(b.memory ?? [])],
    (m) => m.text.toLowerCase(),
    (x, y) => (x.day >= y.day ? x : y),
  )
    .filter((m) => {
      const gone = removedFacts[m.text.toLowerCase()];
      return after(`${m.day}T23:59:59`) && !(gone && gone.slice(0, 10) >= m.day);
    })
    .sort((x, y) => x.day.localeCompare(y.day) || x.text.localeCompare(y.text))
    .slice(-MEMORY_MAX);
  if (memory.length) out.memory = memory;
  if (resetAt) out.resetAt = resetAt;
  if (restoredAt) out.restoredAt = restoredAt;
  if (Object.keys(removedPhrases).length || removedSessions.length || Object.keys(removedFacts).length) {
    out.removed = {};
    if (Object.keys(removedPhrases).length) out.removed.phrases = removedPhrases;
    if (Object.keys(removedFacts).length) out.removed.facts = removedFacts;
    if (removedSessions.length) out.removed.sessions = removedSessions;
  }
  return out;
}

/** The copy that got further: has a report, ended, more turns, more fixes said aloud. */
function betterSession(x: SessionRecord, y: SessionRecord): SessionRecord {
  const rank = (s: SessionRecord) => [
    s.report ? 1 : 0,
    s.endedAt ? 1 : 0,
    s.turns.length,
    s.fixedAloud.length,
    s.reviewsDone ?? 0,
    s.xp,
  ];
  const rx = rank(x);
  const ry = rank(y);
  for (let i = 0; i < rx.length; i++) if (rx[i] !== ry[i]) return rx[i] > ry[i] ? x : y;
  return x;
}

function mergePhrase(x: PhraseRecord, y: PhraseRecord): PhraseRecord {
  const base = moreReviewed(x.card, y.card) === x.card ? x : y;
  const other = base === x ? y : x;
  return {
    ...base,
    // The later date wins so a phrase re-added after a delete isn't dropped by the old delete.
    addedAt: later(base.addedAt, other.addedAt)!,
    meaningEn: base.meaningEn || other.meaningEn,
    meaningHe: base.meaningHe || other.meaningHe,
    example: base.example ?? other.example,
    tag: base.tag ?? other.tag,
    usedCount: Math.max(x.usedCount ?? 0, y.usedCount ?? 0) || undefined,
    deck: base.deck ?? other.deck,
    studiedAt: earlier(base.studiedAt, other.studiedAt),
  };
}

function mergeError(x: ErrorRecord, y: ErrorRecord): ErrorRecord {
  // Every analysis that touches a mistake adds to occurrences or correctUses, so the copy
  // with the higher total has seen more conversations and knows the current status. The
  // review card can move on its own (a warm-up without a conversation), so it's picked apart.
  const progress = (e: ErrorRecord) => e.occurrences + e.correctUses;
  const base =
    progress(x) !== progress(y)
      ? progress(x) > progress(y)
        ? x
        : y
      : (x.lastSeen ?? "") >= (y.lastSeen ?? "")
        ? x
        : y;
  const other = base === x ? y : x;
  const card = !base.card ? other.card : !other.card ? base.card : moreReviewed(base.card, other.card);
  const merged: ErrorRecord = { ...base, whyHe: base.whyHe || other.whyHe };
  const examples = (other.examples ?? []).reduce((list, ex) => addExample(list, ex, base.better), base.examples ?? []);
  if (examples.length) merged.examples = examples;
  if (card) merged.card = card;
  else delete merged.card;
  return merged;
}

function mergeListening(x: ListeningState, y: ListeningState): ListeningState {
  const base = x.rounds.length >= y.rounds.length ? x : y;
  return {
    ...base,
    xp: Math.max(x.xp, y.xp),
    heard: [...new Set([...x.heard, ...y.heard])],
  };
}

function moreReviewed(x: Card, y: Card): Card {
  if (x.reps !== y.reps) return x.reps > y.reps ? x : y;
  const lx = x.last_review ? new Date(x.last_review).getTime() : 0;
  const ly = y.last_review ? new Date(y.last_review).getTime() : 0;
  return lx >= ly ? x : y;
}

function mergeBy<T>(items: T[], key: (t: T) => string, pick: (x: T, y: T) => T): T[] {
  const map = new Map<string, T>();
  for (const it of items) {
    const k = key(it);
    const prev = map.get(k);
    map.set(k, prev === undefined ? it : pick(prev, it));
  }
  return [...map.values()];
}

function mergeRecords<V>(
  x: Record<string, V> | undefined,
  y: Record<string, V> | undefined,
  pick: (u: V, v: V) => V,
): Record<string, V> {
  const out: Record<string, V> = { ...x };
  for (const [k, v] of Object.entries(y ?? {})) out[k] = k in out ? pick(out[k], v) : v;
  return out;
}

function mergeOptional<T>(x: T | undefined, y: T | undefined, both: (x: T, y: T) => T): T | undefined {
  if (x === undefined) return y;
  if (y === undefined) return x;
  return both(x, y);
}

function earlier(x: string | undefined, y: string | undefined): string | undefined {
  if (!x) return y;
  if (!y) return x;
  return x <= y ? x : y;
}

function later(x: string | undefined, y: string | undefined): string | undefined {
  if (!x) return y;
  if (!y) return x;
  return x >= y ? x : y;
}
