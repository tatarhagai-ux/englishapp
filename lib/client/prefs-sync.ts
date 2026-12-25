"use client";

import { learner, onLearnerChange } from "./learner";
import { onPrefsChange, readPrefs, writePrefs, type Prefs } from "./prefs";

/**
 * His settings travel with the learner state, so a voice he picked on the phone is there on
 * the computer too. The screen theme stays per device.
 */
export const SYNCED_PREFS = [
  "voiceMode",
  "voiceMix",
  "tutorVoiceId",
  "tutorChosen",
  "speechRate",
  "dailyGoalMinutes",
  "correctionMode",
  "hebrewHelp",
  "sessionMinutes",
  "micMode",
  "accurateSpeech",
  "sttModel",
  "checkBeforeSend",
] as const satisfies readonly (keyof Prefs)[];

const APPLIED_KEY = "sw_prefs_synced_v1";

export function startPrefsSync(): () => void {
  const applied = () => {
    try {
      return window.localStorage.getItem(APPLIED_KEY) ?? "";
    } catch {
      return "";
    }
  };
  const mark = (at: string) => {
    try {
      window.localStorage.setItem(APPLIED_KEY, at);
    } catch {
      // Applied again next time, with the same result.
    }
  };
  const offPrefs = onPrefsChange((patch) => {
    const keys = Object.keys(patch) as (keyof Prefs)[];
    // The voice drawn for each conversation isn't a setting he changed.
    if (keys.length === 1 && keys[0] === "tutorVoiceId") return;
    if (!keys.some((k) => (SYNCED_PREFS as readonly string[]).includes(k))) return;
    const prefs = readPrefs();
    learner.saveSettings(Object.fromEntries(SYNCED_PREFS.map((k) => [k, prefs[k]])));
    mark(learner.get().settings!.at);
  });
  const apply = () => {
    const settings = learner.get().settings;
    if (!settings || settings.at <= applied()) return;
    mark(settings.at);
    const known = SYNCED_PREFS.filter((k) => k in settings.values).map((k) => [k, settings.values[k]]);
    writePrefs(Object.fromEntries(known) as Partial<Prefs>);
  };
  apply();
  const offLearner = onLearnerChange(apply);
  return () => {
    offPrefs();
    offLearner();
  };
}
