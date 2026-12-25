"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, ClipboardList, Loader2, Languages, NotebookPen, Plus, Sparkles } from "lucide-react";
import clsx from "clsx";
import { learner, useLearner } from "@/lib/client/learner";
import { summarizeSession, ApiError, API_ERROR_TEXT } from "@/lib/client/api";
import { usageCostUsd } from "@/lib/cost/pricing";
import { challengeById } from "@/content/challenges";
import { totalScore, type Analysis } from "@/lib/prompts/analyzer";
import type { StepLink } from "@/lib/learner/steps";

const PARTS = [
  { key: "fluency", label: "Flow" },
  { key: "accuracy", label: "Accuracy" },
  { key: "range", label: "Range" },
  { key: "task", label: "Task" },
] as const;

/**
 * The teacher's wrap-up at the top of the report: a score, how it felt, what to do now,
 * and one piece of homework the tutor asks about next time.
 */
export function LessonSummary({
  report,
  steps,
  sessionId,
  homeworkDone,
  previousScore,
  hebrewHelp,
  demo,
  challengeId,
  summaryWorking = false,
}: {
  report: Analysis;
  steps: StepLink[];
  sessionId: string;
  homeworkDone: boolean;
  previousScore: number | null;
  hebrewHelp: boolean;
  demo: boolean;
  challengeId?: string;
  /** The wrap-up is being written right now (it runs next to the fixes). */
  summaryWorking?: boolean;
}) {
  const score = report.score;
  const total = score ? totalScore(score) : null;
  const delta = total !== null && previousScore !== null ? total - previousScore : null;
  const challenge = challengeById(challengeId);
  const upgrades = report.upgrades ?? [];
  if (!score && !report.felt_en && !report.focus && !steps.length && !report.homework && !upgrades.length) {
    if (demo) return null;
    return summaryWorking ? <SummaryWorking /> : <MissingSummary sessionId={sessionId} />;
  }

  const focus = report.focus;
  return (
    <section aria-labelledby="summary-title" className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="summary-title" className="text-lg font-black">
          Lesson summary
        </h2>
        {total !== null && (
          <p className="text-sm text-dim">
            <span className="text-lg font-black text-text" aria-label={`Score ${total} out of 100`}>
              {total}
            </span>
            /100
            {delta !== null && delta !== 0 && (
              <span className={clsx("ml-2 font-extrabold", delta > 0 ? "text-good" : "text-dim")}>
                {delta > 0 ? `+${delta}` : delta} since last time
              </span>
            )}
          </p>
        )}
      </div>

      {focus && (
        <div className="tile space-y-3 border-accent/50 p-4">
          <p className="text-sm font-bold text-accent">The one thing to work on</p>
          <p className="text-lg font-extrabold leading-snug">{focus.point_en}</p>
          {focus.said && focus.better && (
            <div className="space-y-1 text-sm">
              <p className="text-dim">You said: “{focus.said}”</p>
              <p className="font-extrabold text-good">Better: “{focus.better}”</p>
            </div>
          )}
          {focus.try_en && <p className="text-sm">{focus.try_en}</p>}
          <Hebrew text={[focus.point_he, focus.try_he].filter(Boolean).join(" ")} open={hebrewHelp} />
        </div>
      )}

      {report.felt_en && (
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-dim">From your tutor</h3>
          <p>{report.felt_en}</p>
          <Hebrew text={report.felt_he} open={hebrewHelp} />
        </div>
      )}

      {challenge && report.challenge && (
        <p className="text-sm">
          <span className="font-extrabold">
            {challenge.title}: {report.challenge.met ? "challenge met." : "not yet."}{" "}
          </span>
          <span className="text-dim">{report.challenge.note_en}</span>
        </p>
      )}

      {upgrades.length > 0 && <Upgrades items={upgrades} hebrewHelp={hebrewHelp} demo={demo} />}

      {steps.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-bold text-dim">Practice it now</h3>
          <ul className="space-y-2">
            {steps.slice(0, 2).map((s) => (
              <li key={s.href}>
                <Link href={s.href} className="tile flex items-center gap-3 p-3 hover:border-accent">
                  <span className="min-w-0 flex-1">
                    <span className="block font-extrabold">{s.label}</span>
                    {s.why && <span className="block text-sm text-dim">{s.why}</span>}
                    {hebrewHelp && s.whyHe && (
                      <span dir="rtl" lang="he" className="block text-sm text-dim">
                        {s.whyHe}
                      </span>
                    )}
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-accent" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.homework && (
        <div className="tile p-4">
          <p className="flex items-center gap-1.5 text-xs font-extrabold text-faint">
            <NotebookPen className="size-4" aria-hidden /> Homework for next time
          </p>
          <p className="mt-1 font-bold">{report.homework.task_en}</p>
          {hebrewHelp && report.homework.task_he && (
            <p dir="rtl" lang="he" className="mt-1 text-sm text-dim">
              {report.homework.task_he}
            </p>
          )}
          <p className="mt-2 text-xs text-dim">
            Your tutor will ask you to show it at the start of the next conversation.
          </p>
          {!demo &&
            (homeworkDone ? (
              <p className="mt-2 flex items-center gap-1 text-sm font-extrabold text-good">
                <Check className="size-4" aria-hidden /> Done
              </p>
            ) : (
              <button
                type="button"
                onClick={() => learner.completeHomework(sessionId)}
                className="btn-3d btn-ghost mt-2 px-4 py-2 text-sm"
              >
                Mark as done
              </button>
            ))}
        </div>
      )}
    </section>
  );
}

/** Hebrew stays one tap away unless Hebrew help is on. */
function Hebrew({ text, open }: { text?: string; open: boolean }) {
  const [shown, setShown] = useState(open);
  if (!text) return null;
  if (shown)
    return (
      <p dir="rtl" lang="he" className="text-sm text-dim">
        {text}
      </p>
    );
  return (
    <button
      type="button"
      onClick={() => setShown(true)}
      className="tap inline-flex items-center gap-1 text-sm font-extrabold text-accent"
    >
      <Languages className="size-4" aria-hidden /> Translate
    </button>
  );
}

/** The four parts of the score, for the details at the end of the report. */
export function ScoreParts({ score }: { score: NonNullable<Analysis["score"]> }) {
  return (
    <div className="space-y-2">
      {PARTS.map((p) => (
        <div key={p.key} className="flex items-center gap-2 text-sm">
          <span className="w-20 shrink-0 text-dim">{p.label}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-elev-2" aria-hidden>
            <span className="block h-full rounded-full bg-accent" style={{ width: `${score[p.key]}%` }} />
          </span>
          <span className="w-7 text-right tabular-nums">{score[p.key]}</span>
        </div>
      ))}
      {score.note_en && <p className="text-sm text-dim">{score.note_en}</p>}
    </div>
  );
}

/** Plain words he leaned on, with a stronger one each; one tap adds them to his review. */
function Upgrades({ items, hebrewHelp, demo }: { items: Analysis["upgrades"]; hebrewHelp: boolean; demo: boolean }) {
  const state = useLearner();
  const [added, setAdded] = useState(false);
  const known = new Set(state.phrases.map((p) => p.text.toLowerCase()));
  const allIn = items.every((u) => known.has(u.better.toLowerCase()));
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs font-extrabold text-faint">
        <Sparkles className="size-4 text-xp" aria-hidden /> Stronger words
      </p>
      <ul className="space-y-2">
        {items.map((u) => (
          <li key={u.better} className="rounded-2xl bg-elev-2 p-3 text-sm">
            <p>
              <span className="text-dim line-through">{u.plain}</span>{" "}
              <ArrowRight className="inline size-3.5 text-accent" aria-label="instead, say" />{" "}
              <span className="font-extrabold text-good">{u.better}</span>
              {hebrewHelp && u.meaning_he && (
                <span dir="rtl" lang="he" className="text-dim">
                  {" "}
                  ({u.meaning_he})
                </span>
              )}
            </p>
            {u.example && <p className="mt-1 text-dim">“{u.example}”</p>}
          </li>
        ))}
      </ul>
      {!demo &&
        (added || allIn ? (
          <p className="flex items-center gap-1 text-sm font-extrabold text-good">
            <Check className="size-4" aria-hidden /> In your review. They&apos;ll come back in your warm-up.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => {
              learner.addPhrases(
                items.map((u) => ({
                  text: u.better,
                  meaningEn: `Instead of “${u.plain}”`,
                  meaningHe: u.meaning_he,
                  example: u.example,
                })),
                "Stronger words",
              );
              setAdded(true);
            }}
            className="btn-3d btn-ghost flex items-center gap-1 px-4 py-2 text-sm"
          >
            <Plus className="size-4" aria-hidden /> Add to my review
          </button>
        ))}
    </div>
  );
}

/** The fixes arrived but the wrap-up didn't (a slow or cut-off reply): make it now. */
function MissingSummary({ sessionId }: { sessionId: string }) {
  const state = useLearner();
  const session = state.sessions.find((s) => s.id === sessionId);
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");
  const [error, setError] = useState("");
  if (!session) return null;
  async function make() {
    if (!session) return;
    setStatus("working");
    try {
      const res = await summarizeSession(session.scenarioId, session.turns, session.challenge);
      learner.addSpend(session.id, usageCostUsd(res.model, res.usage));
      learner.saveSummary(session.id, res.coach);
      setStatus("idle");
    } catch (err) {
      setError(API_ERROR_TEXT[err instanceof ApiError ? err.kind : "provider"]);
      setStatus("error");
    }
  }
  return (
    <section aria-labelledby="summary-title" className="tile space-y-3 border-warn/50 p-5">
      <h2 id="summary-title" className="flex items-center gap-2 font-black">
        <ClipboardList className="size-5 text-accent" aria-hidden /> Lesson summary
      </h2>
      <p className="text-sm text-dim">
        Your fixes are below, but the summary (what to work on, how it felt, homework) didn&apos;t come through.
      </p>
      {status === "error" && (
        <p role="alert" className="text-sm font-bold text-bad">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void make()}
        disabled={status === "working"}
        className="btn-3d btn-go flex w-full items-center justify-center gap-2 py-3 text-sm"
      >
        {status === "working" ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden /> Writing your summary…
          </>
        ) : (
          "Make the summary"
        )}
      </button>
    </section>
  );
}

/** The wrap-up is on its way: the fixes below are already here. */
function SummaryWorking() {
  return (
    <section aria-labelledby="summary-title" className="tile flex items-center gap-3 p-5" aria-live="polite">
      <Loader2 className="size-5 shrink-0 animate-spin text-accent" aria-hidden />
      <div>
        <h2 id="summary-title" className="font-black">
          Writing your summary…
        </h2>
        <p className="text-sm text-dim">Your fixes are below. The score and next steps appear here in a moment.</p>
      </div>
    </section>
  );
}
