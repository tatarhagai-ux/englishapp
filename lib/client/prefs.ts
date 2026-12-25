"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { SttModelId } from "@/content/stt-models";
import { DEFAULT_TUTOR_VOICE_ID, defaultMix } from "@/content/voices";

/**
 * Per-device preferences. They live in localStorage until the Supabase profile exists,
 * then sync there. Reads are wrapped because storage can throw in private mode.
 */
export interface Prefs {
  /** The tutor's voice right now; in "mix" mode each new conversation draws another. */
  tutorVoiceId: string;
  voiceMode: "mix" | "one";
  /** The voices he likes: the draw only picks from these. */
  voiceMix: string[];
  /** True once Hagai has actively picked a tutor voice. */
  tutorChosen: boolean;
  speechRate: number;
  dailyGoalMinutes: number;
  /** How much the tutor corrects during the conversation (the report always has fixes). */
  correctionMode: "off" | "gentle" | "precise";
  /** Show Hebrew translations next to explanations by default. Off keeps it challenging. */
  hebrewHelp: boolean;
  sessionMinutes: number;
  /**
   * "tap": tap to start, talk as long as you like, tap to stop, check the text, then send.
   * "handsfree": the turn goes out by itself after a short silence.
   */
  micMode: "tap" | "handsfree";
  /** "system" follows the phone's light or dark setting. */
  theme: "dark" | "light" | "system";
  /** The Home card about natural voices on Android was opened or dismissed. */
  voiceTipSeen: boolean;
  /**
   * Write down what he says with a speech model on the server (much better with an accent)
   * instead of the phone's own recognizer. About 2 cents a conversation.
   */
  accurateSpeech: boolean;
  /** The speech model he picked after comparing; null = the app's default. */
  sttModel: SttModelId | null;
  /** Tap mode: show what was heard and wait for Send. Off = it goes out on stop, with an Edit button. */
  checkBeforeSend: boolean;
  /** Which round of default changes this device already got (see load). */
  revision: number;
}

const KEY = "sw_prefs_v1";
const DEFAULTS: Prefs = {
  tutorVoiceId: DEFAULT_TUTOR_VOICE_ID,
  voiceMode: "mix",
  voiceMix: defaultMix(DEFAULT_TUTOR_VOICE_ID),
  tutorChosen: false,
  speechRate: 1,
  dailyGoalMinutes: 12,
  correctionMode: "gentle",
  hebrewHelp: false,
  sessionMinutes: 10,
  micMode: "tap",
  theme: "dark",
  voiceTipSeen: false,
  accurateSpeech: true,
  sttModel: null,
  checkBeforeSend: false,
  revision: 3,
};

const listeners = new Set<() => void>();
/** Told about changes he makes here (not ones that arrive from sync). */
const changeListeners = new Set<(patch: Partial<Prefs>) => void>();
export function onPrefsChange(cb: (patch: Partial<Prefs>) => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}
let snapshot: Prefs | null = null;

function load(): Prefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<Prefs>;
    // Older versions saved every setting, defaults included, so a changed default has to be
    // applied once by hand. After that the choice in Settings is his.
    if ((saved.revision ?? 1) < 2) saved.accurateSpeech = true;
    if ((saved.revision ?? 1) < 3) saved.voiceMix = defaultMix(saved.tutorVoiceId ?? DEFAULT_TUTOR_VOICE_ID);
    return { ...DEFAULTS, ...saved, revision: 3 };
  } catch {
    return DEFAULTS;
  }
}

function getSnapshot(): Prefs {
  snapshot ??= load();
  return snapshot;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      snapshot = load();
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** The current preferences, for code outside React (the speech layer). */
export function readPrefs(): Prefs {
  return typeof window === "undefined" ? DEFAULTS : getSnapshot();
}

export function writePrefs(patch: Partial<Prefs>) {
  snapshot = { ...getSnapshot(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(snapshot));
  } catch {
    // Storage unavailable: keep the in-memory value for this visit.
  }
  listeners.forEach((l) => l());
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, () => DEFAULTS);
  const update = useCallback((patch: Partial<Prefs>) => {
    writePrefs(patch);
    changeListeners.forEach((l) => l(patch));
  }, []);
  return [prefs, update];
}
