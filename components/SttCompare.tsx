"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, Square } from "lucide-react";
import clsx from "clsx";
import { DEFAULT_STT_MODEL, STT_MODELS, STT_TEST_SENTENCES, type SttModelId } from "@/content/stt-models";
import { recordUtterance, SttError, transcribeRecording } from "@/lib/client/server-stt";
import { learner } from "@/lib/client/learner";
import { usePrefs } from "@/lib/client/prefs";
import { dropFillers } from "@/lib/text/fillers";
import { wordForWord } from "@/lib/text/word-for-word";

type Result = { text: string } | "loading" | "failed";

/**
 * One recording, written down by every speech model side by side. The sentence has mistakes
 * in it on purpose: the best model for learning is the one that leaves them in.
 */
export function SttCompare() {
  const [prefs, setPrefs] = usePrefs();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<"idle" | "opening" | "recording">("idle");
  const [error, setError] = useState("");
  const [results, setResults] = useState<Partial<Record<SttModelId, Result>>>({});
  const stop = useRef<AbortController | null>(null);
  const sentence = STT_TEST_SENTENCES[index % STT_TEST_SENTENCES.length];
  const chosen = prefs.sttModel ?? DEFAULT_STT_MODEL;
  const working = Object.values(results).includes("loading");
  useEffect(() => () => stop.current?.abort(), []);

  async function record() {
    if (status !== "idle") return stop.current?.abort();
    setError("");
    setResults({});
    setStatus("opening");
    const ctrl = new AbortController();
    stop.current = ctrl;
    try {
      const rec = await recordUtterance({
        signal: ctrl.signal,
        silenceMs: 2500,
        maxMs: 30_000,
        onListening: () => setStatus("recording"),
      });
      setStatus("idle");
      setResults(Object.fromEntries(STT_MODELS.map((m) => [m.id, "loading"])));
      await Promise.all(
        STT_MODELS.map(async (m) => {
          const result = await transcribeRecording(rec, "en", m.id).then(
            (r): Result => {
              if (r.costUsd) learner.addSpend(null, r.costUsd);
              return { text: dropFillers(r.text) };
            },
            (): Result => "failed",
          );
          setResults((all) => ({ ...all, [m.id]: result }));
        }),
      );
    } catch (err) {
      setStatus("idle");
      setError(
        err instanceof SttError && err.kind === "mic_denied"
          ? "The microphone is blocked. Allow it in the browser settings."
          : "Nothing was heard. Try again, a little louder.",
      );
    }
  }

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="tap text-sm font-extrabold text-accent">
        Not writing exactly what you say? Compare on your voice
      </button>
    );

  return (
    <section aria-labelledby="stt-title" className="space-y-3 rounded-xl border border-line p-4">
      <div>
        <h3 id="stt-title" className="font-black">
          Which one hears you best?
        </h3>
        <p className="text-sm text-dim">
          Read this out loud exactly as written. The mistakes are on purpose: a good one keeps them, so your tutor can
          catch your real ones.
        </p>
      </div>
      <p className="text-lg font-extrabold leading-snug">“{sentence}”</p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void record()}
          disabled={status === "opening" || working}
          className={clsx(
            "btn-3d flex flex-1 items-center justify-center gap-2 py-3 disabled:opacity-60",
            status === "recording" ? "btn-pop" : "btn-go",
          )}
        >
          {status === "recording" ? <Square className="size-4 fill-current" aria-hidden /> : <Mic className="size-5" />}
          {status === "recording" ? "Done" : status === "opening" ? "Opening the mic…" : "Record"}
        </button>
        <button
          type="button"
          onClick={() => {
            setIndex((i) => i + 1);
            setResults({});
          }}
          disabled={status !== "idle" || working}
          className="tap text-sm font-extrabold text-accent disabled:opacity-60"
        >
          Another sentence
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-bold text-bad">
          {error}
        </p>
      )}
      {Object.keys(results).length > 0 && (
        <ul className="space-y-2" aria-label="What each one wrote">
          {STT_MODELS.map((m) => {
            const r = results[m.id];
            const check = r && typeof r === "object" ? wordForWord(sentence, r.text) : null;
            const selected = chosen === m.id;
            return (
              <li key={m.id} className={clsx("tile space-y-2 p-3", selected && "border-accent")}>
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-extrabold">{m.label}</span>
                  {check && (
                    <span className={clsx("text-sm font-extrabold", check.changed === 0 ? "text-good" : "text-warn")}>
                      {check.changed === 0
                        ? "Word for word"
                        : `${check.changed} ${check.changed === 1 ? "word" : "words"} different`}
                    </span>
                  )}
                </p>
                {r === "loading" && <Loader2 className="size-5 animate-spin text-dim" aria-label="Writing it down" />}
                {r === "failed" && <p className="text-sm text-dim">Not available right now.</p>}
                {check && (
                  <p>
                    {check.words.map((w, i) => (
                      <span key={i} className={clsx(!w.same && "rounded bg-warn/20 px-0.5 font-extrabold text-warn")}>
                        {w.text}{" "}
                      </span>
                    ))}
                  </p>
                )}
                {check && (
                  <button
                    type="button"
                    onClick={() => setPrefs({ sttModel: m.id })}
                    aria-pressed={selected}
                    className="btn-3d btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm"
                  >
                    {selected && <Check className="size-4 text-accent" aria-hidden />}
                    {selected ? "In use" : "Use this one"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
