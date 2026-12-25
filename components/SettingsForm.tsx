"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { typicalReplyWait } from "@/lib/client/latency";
import { BookOpen, ChevronRight, Download, RefreshCw, ShieldCheck, Trash2, Upload } from "lucide-react";
import { learner } from "@/lib/client/learner";
import { usePrefs, type Prefs } from "@/lib/client/prefs";
import { voiceById } from "@/content/voices";
import { SttCompare } from "./SttCompare";
import { Segmented } from "./Segmented";
import { Avatar } from "./Avatar";
import { SyncSettings } from "./SyncSettings";
import { ReminderSettings } from "./ReminderSettings";
import { MemorySettings } from "./MemorySettings";
import { syncConfigured } from "@/lib/client/sync";
import { applyUpdate, BUILD_ID, useUpdate, type UpdateCheck } from "@/lib/client/update";

const CORRECTION_HELP: Record<Prefs["correctionMode"], string> = {
  off: "No corrections while you talk. Fixes appear only in the report. Good for building confidence.",
  gentle:
    "Your tutor repeats your sentence the right way inside the reply, without stopping you. What top apps do by default.",
  precise: "Your tutor points out each important mistake right away and asks you to say it again.",
};

const THEME_HELP: Record<Prefs["theme"], string> = {
  dark: "Easy on the eyes in the evening and in a dim office.",
  light: "Easier to read in bright daylight.",
  system: "Follows your phone's light or dark setting.",
};

export function SettingsForm({ budgetUsd }: { budgetUsd: number }) {
  const [prefs, setPrefs] = usePrefs();
  const voice = voiceById(prefs.tutorVoiceId);

  return (
    <div className="space-y-5">
      <Link href="/guide" className="tile flex items-center gap-3 p-4 transition-colors hover:border-accent/60">
        <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
          <BookOpen className="size-5" aria-hidden />
        </span>
        <span className="flex-1">
          <span className="block font-extrabold">How Speakwise works</span>
          <span className="block text-sm text-dim">The method, a weekly plan, and Hebrew-speaker traps</span>
        </span>
        <ChevronRight className="size-5 text-faint" aria-hidden />
      </Link>

      <AppSection theme={prefs.theme} onTheme={(theme) => setPrefs({ theme })} />

      <Section title="Tutor">
        <Link
          href="/settings/voice"
          className="flex items-center gap-3 rounded-xl p-1 transition-colors hover:bg-elev-2"
        >
          {voice && <Avatar name={voice.displayName} size={40} />}
          <span className="flex-1">
            <span className="block font-extrabold">
              {prefs.voiceMode === "mix"
                ? "Voices: a different one each time"
                : `Voice: ${voice?.displayName ?? "Not chosen"}`}
            </span>
            <span className="block text-sm text-dim">
              {prefs.voiceMode === "mix"
                ? `Drawn from the ${prefs.voiceMix.length} you like`
                : voice
                  ? `${voice.accent} · ${voice.vibe}`
                  : "Pick a voice"}
            </span>
          </span>
          <ChevronRight className="size-5 text-faint" aria-hidden />
        </Link>
        <Field label="Speaking speed" hint="You can also slow down any single sentence during a conversation.">
          <Segmented
            label="Speaking speed"
            value={prefs.speechRate}
            onChange={(v) => setPrefs({ speechRate: v })}
            options={[
              { value: 0.9, label: "Slower" },
              { value: 1, label: "Natural" },
              { value: 1.1, label: "Faster" },
            ]}
          />
        </Field>
      </Section>

      <Section title="Conversation">
        <Field
          label="Understanding your speech"
          hint={
            prefs.accurateSpeech
              ? "Your answers are recorded and written down by an AI speech model: much better with an accent. About 2 cents for a 10-minute conversation, counted in your monthly spend."
              : "The phone's own recognizer: free and shows words as you talk, but it often misses or swaps words with an accent."
          }
        >
          <Segmented
            label="Understanding your speech"
            value={prefs.accurateSpeech ? "accurate" : "phone"}
            onChange={(v) => setPrefs({ accurateSpeech: v === "accurate" })}
            options={[
              { value: "accurate", label: "Accurate (AI)" },
              { value: "phone", label: "Phone's own" },
            ]}
          />
        </Field>
        {prefs.accurateSpeech && <SttCompare />}
        <Field
          label="After you finish talking"
          hint={
            prefs.checkBeforeSend
              ? "You see what was heard and send it yourself."
              : "Your answer goes straight to your tutor. If something was heard wrong, tap Edit under it."
          }
        >
          <Segmented
            label="After you finish talking"
            value={prefs.checkBeforeSend ? "check" : "send"}
            onChange={(v) => setPrefs({ checkBeforeSend: v === "check" })}
            options={[
              { value: "send", label: "Send right away" },
              { value: "check", label: "Let me check" },
            ]}
          />
        </Field>
        <Field label="Corrections during the conversation" hint={CORRECTION_HELP[prefs.correctionMode]}>
          <Segmented
            label="Correction style"
            value={prefs.correctionMode}
            onChange={(v) => setPrefs({ correctionMode: v })}
            options={[
              { value: "off", label: "Off" },
              { value: "gentle", label: "Gentle" },
              { value: "precise", label: "Precise" },
            ]}
          />
        </Field>
        <Field
          label="Hebrew help"
          hint={
            prefs.hebrewHelp
              ? "Explanations show a Hebrew translation right away."
              : "Everything stays in English. Tap Translate when you need it. “I'm stuck” always works."
          }
        >
          <Segmented
            label="Hebrew help"
            value={prefs.hebrewHelp ? "on" : "off"}
            onChange={(v) => setPrefs({ hebrewHelp: v === "on" })}
            options={[
              { value: "off", label: "Off (challenge)" },
              { value: "on", label: "On" },
            ]}
          />
        </Field>
        <Field label="Conversation length" hint="When time is up you choose: see your summary or keep talking.">
          <Segmented
            label="Conversation length"
            value={prefs.sessionMinutes}
            onChange={(v) => setPrefs({ sessionMinutes: v })}
            options={[
              { value: 5, label: "5 min" },
              { value: 10, label: "10 min" },
              { value: 15, label: "15 min" },
            ]}
          />
        </Field>
      </Section>

      <Section title="Daily goal">
        <Field label="Minutes of speaking per day" hint="Hitting it keeps your streak.">
          <Segmented
            label="Daily goal"
            value={prefs.dailyGoalMinutes}
            onChange={(v) => setPrefs({ dailyGoalMinutes: v })}
            options={[
              { value: 5, label: "5" },
              { value: 10, label: "10" },
              { value: 12, label: "12" },
              { value: 15, label: "15" },
              { value: 20, label: "20" },
            ]}
          />
        </Field>
      </Section>

      <Section title="Daily reminder">
        <ReminderSettings />
      </Section>

      <Section title="Services">
        <Link href="/setup" className="flex items-center gap-3 rounded-xl p-1 transition-colors hover:bg-elev-2">
          <span className="grid size-10 place-items-center rounded-xl bg-elev-2 text-accent">
            <ShieldCheck className="size-5" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block font-extrabold">Setup &amp; services</span>
            <span className="block text-sm text-dim">Speech, AI model and storage status</span>
          </span>
          <ChevronRight className="size-5 text-faint" aria-hidden />
        </Link>
        <p className="text-sm text-dim">
          Monthly spending cap: <span className="font-extrabold text-text">${budgetUsd}</span>. You get a warning on
          Home at 80%. At the cap, new conversations pause and the phone&apos;s own voice and recognition take over.
          Change it with MONTHLY_BUDGET_USD in Vercel.
        </p>
      </Section>

      <ReplyWait />

      <Section title="What your tutor remembers" id="memory">
        <MemorySettings />
      </Section>

      <Section title="Sync across devices">
        <SyncSettings />
      </Section>

      <DataControls />
    </div>
  );
}

/**
 * Export is the backup and Restore brings it back (merged, so nothing newer is lost). Delete
 * is final unless there is a backup, and with sync on it also clears the other devices.
 */
function DataControls() {
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function restoreFrom(file: File | undefined) {
    if (!file) return;
    setDone(null);
    setFailed(null);
    const result = learner.restore(await file.text());
    if ("error" in result) {
      setFailed(
        result.error === "not_json"
          ? "That file isn't a Speakwise backup. Pick the .json file you exported."
          : "That file isn't a Speakwise backup, or it's from a newer version.",
      );
    } else {
      setDone(`Backup restored: ${result.summary}. Anything newer on this device was kept.`);
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  function exportData() {
    const blob = new Blob([learner.exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `speakwise-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDone("Backup downloaded.");
  }

  function deleteAll() {
    learner.reset();
    setConfirming(false);
    setDone(
      syncConfigured
        ? "All conversations, reports and progress were deleted. Signed-in devices clear on their next sync."
        : "All conversations, reports and progress were deleted from this device.",
    );
  }

  return (
    <Section title="Your data">
      <p className="text-sm text-dim">
        Conversations, reports and progress are stored on this device
        {syncConfigured ? ", and in your Supabase project when sync is on" : " only"}. Recordings are never stored:
        speech is turned into text and the audio is discarded.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={exportData}
          className="btn-3d btn-ghost flex items-center justify-center gap-2 py-2.5 text-sm"
        >
          <Download className="size-4" aria-hidden /> Export backup
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="btn-3d btn-ghost flex items-center justify-center gap-2 py-2.5 text-sm"
        >
          <Upload className="size-4" aria-hidden /> Restore backup
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="Backup file"
          className="hidden"
          onChange={(e) => void restoreFrom(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="btn-3d btn-ghost col-span-2 flex items-center justify-center gap-2 py-2.5 text-sm text-bad"
        >
          <Trash2 className="size-4" aria-hidden /> Delete all
        </button>
      </div>
      {confirming && (
        <div role="alertdialog" aria-labelledby="del-title" className="space-y-3 rounded-xl border border-bad/50 p-3">
          <p id="del-title" className="font-extrabold">
            Delete everything? Only a backup file can bring it back.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={deleteAll} className="btn-3d flex-1 bg-bad py-2 text-sm text-bg">
              Yes, delete
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="btn-3d btn-ghost flex-1 py-2 text-sm">
              Cancel
            </button>
          </div>
        </div>
      )}
      {done && (
        <p role="status" className="text-sm font-bold text-good">
          {done}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm font-bold text-bad">
          {failed}
        </p>
      )}
    </Section>
  );
}

function AppSection({ theme, onTheme }: { theme: Prefs["theme"]; onTheme: (t: Prefs["theme"]) => void }) {
  const { check } = useUpdate();
  const [result, setResult] = useState<UpdateCheck | "checking" | null>(null);
  async function onCheck() {
    setResult("checking");
    const r = await check();
    setResult(r);
    if (r === "new") await applyUpdate();
  }
  return (
    <Section title="App">
      <Field label="Screen" hint={THEME_HELP[theme]}>
        <Segmented
          label="Screen theme"
          value={theme}
          onChange={onTheme}
          options={[
            { value: "dark", label: "Dark" },
            { value: "light", label: "Light" },
            { value: "system", label: "Auto" },
          ]}
        />
      </Field>
      <div className="flex items-center gap-3">
        <p className="flex-1 text-sm text-dim">
          Version <span className="font-mono">{BUILD_ID.slice(0, 7)}</span>
          {result === "latest" && <span className="ml-2 font-bold text-good">Up to date</span>}
          {result === "error" && <span className="ml-2 font-bold text-bad">Couldn&apos;t check. Try again.</span>}
          {result === "new" && <span className="ml-2 font-bold text-accent">Updating…</span>}
        </p>
        <button
          type="button"
          onClick={() => void onCheck()}
          disabled={result === "checking"}
          className="btn-3d btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-60"
        >
          <RefreshCw className="size-4" aria-hidden />
          {result === "checking" ? "Checking…" : "Check for updates"}
        </button>
      </div>
    </Section>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-label={title} className="tile scroll-mt-4 space-y-4 p-4">
      <h2 className="text-xs font-extrabold text-faint">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="font-extrabold">{label}</p>
      {children}
      <p className="text-sm text-dim">{hint}</p>
    </div>
  );
}

/** How quickly the tutor answers on this device, measured from sending to the first sound. */
function ReplyWait() {
  const [wait, setWait] = useState<ReturnType<typeof typicalReplyWait>>(null);
  useEffect(() => setWait(typicalReplyWait()), []);
  if (!wait) return null;
  return (
    <p className="px-1 text-sm text-dim">
      Your tutor usually starts talking {(wait.ms / 1000).toFixed(1)} seconds after you finish (last {wait.replies}{" "}
      replies).
    </p>
  );
}
