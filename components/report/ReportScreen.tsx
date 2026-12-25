"use client";

import { useEffect, useRef, useState } from "react";
import { VoiceWave } from "../VoiceWave";
import type { Turn } from "@/lib/conversation/types";
import Link from "next/link";
import {
  Brain,
  Check,
  Circle,
  Clock,
  Gauge,
  Languages,
  LifeBuoy,
  Loader2,
  MessageCircle,
  Sparkles,
  Star,
  Volume2,
} from "lucide-react";
import { scenarioById } from "@/content/scenarios";
import { useHydrated, useLearner, learner } from "@/lib/client/learner";
import { usePrefs } from "@/lib/client/prefs";
import { analyzeSession, summarizeSession, ApiError, API_ERROR_TEXT } from "@/lib/client/api";
import { usageCostUsd } from "@/lib/cost/pricing";
import { criterionMet, wordCount } from "@/lib/text/compare";
import { planDayByKey, planWeek } from "@/content/plan";
import { planPosition } from "@/lib/learner/plan";
import { memoryForTutor, MEMORY_MAX, phraseUsedIn, recommendScenario } from "@/lib/learner/model";
import { stepLinks } from "@/lib/learner/steps";
import { totalScore } from "@/lib/prompts/analyzer";
import { LessonSummary, ScoreParts } from "./LessonSummary";
import { CorrectionCard } from "./CorrectionCard";
import { InterviewCard } from "./InterviewCard";
import { demoAnalysis } from "@/lib/client/demo";
import { KeepGoing } from "@/components/KeepGoing";
import { useClipPlayer } from "@/lib/client/tts";

export function ReportScreen({ sessionId }: { sessionId: string }) {
  const hydrated = useHydrated();
  const state = useLearner();
  const [prefs] = usePrefs();
  const session = state.sessions.find((s) => s.id === sessionId);
  const scenario = session ? scenarioById(session.scenarioId) : undefined;
  const [status, setStatus] = useState<"idle" | "analyzing" | "error">("idle");
  const [errorText, setErrorText] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [errorCode, setErrorCode] = useState("");
  /** The teacher's wrap-up runs on its own: working, done, or failed (then a button offers it again). */
  const [summary, setSummary] = useState<"idle" | "working" | "done" | "failed">("idle");
  const started = useRef(false);

  async function analyze() {
    if (!session) return;
    if (session.demo && scenario) {
      learner.saveDemoReport(session.id, demoAnalysis(scenario, session.turns));
      return;
    }
    setStatus("analyzing");
    setRetrying(false);
    setErrorCode("");
    setSummary("working");

    // The teacher's wrap-up is its own request, started at the same time as the fixes:
    // each has its own time limit, and a slow or failed wrap-up never holds the report back.
    const wrapUp = summarizeSession(session.scenarioId, session.turns, session.challenge).then(
      (res) => ({ res }),
      (err: unknown) => ({ err }),
    );

    // The fixes, with one quiet retry for a slow moment or an odd reply. The retry only
    // covers the request itself: once the answer is here it is never asked for (or paid for) again.
    let result: Awaited<ReturnType<typeof analyzeSession>> | null = null;
    for (let attempt = 0; attempt < 2 && !result; attempt++) {
      try {
        result = await analyzeSession(
          session.scenarioId,
          session.turns,
          memoryForTutor(learner.get(), MEMORY_MAX, 6000),
          session.challenge,
        );
      } catch (err) {
        const kind = err instanceof ApiError ? err.kind : "provider";
        // Not worth a retry: no key, no credit, offline, or a request the server refuses.
        const final =
          attempt === 1 ||
          ["not_configured", "unauthorized", "provider_credit", "offline", "bad_request"].includes(kind);
        if (final) {
          setErrorText(API_ERROR_TEXT[kind]);
          setErrorCode(err instanceof ApiError && err.status ? `${err.status}` : "");
          setStatus("error");
          return;
        }
        setRetrying(true);
      }
    }
    if (!result) return;

    learner.addSpend(session.id, usageCostUsd(result.model, result.usage));
    try {
      learner.saveReport(session.id, result.analysis, prefs.dailyGoalMinutes);
    } catch (err) {
      // The answer arrived but updating the learner model from it failed on this device.
      // Show the report anyway, and say what happened instead of blaming the AI service.
      console.error("saving the report failed", err);
      try {
        learner.attachReport(session.id, result.analysis);
      } catch (inner) {
        console.error("attaching the report failed", inner);
        setErrorText("The report came back, but this phone couldn't save it.");
        setErrorCode(err instanceof Error ? err.message.slice(0, 80) : "local");
        setStatus("error");
        return;
      }
    }
    setStatus("idle");

    const done = await wrapUp;
    if ("res" in done) {
      learner.addSpend(session.id, usageCostUsd(done.res.model, done.res.usage));
      learner.saveSummary(session.id, done.res.coach);
      setSummary("done");
    } else {
      console.error("the summary request failed", done.err);
      setSummary("failed");
    }
  }

  useEffect(() => {
    if (!hydrated || !session || session.report || started.current) return;
    started.current = true;
    void analyze();
    // Run once per mount when the report is missing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, session?.id, session?.report]);

  if (!hydrated)
    return (
      <Shell>
        <p className="text-dim">Loading…</p>
      </Shell>
    );
  if (!session || !scenario) {
    return (
      <Shell>
        <p className="font-bold">This report isn&apos;t on this device.</p>
        <Link href="/" className="btn-3d btn-go mt-4 inline-block px-5 py-3">
          Home
        </Link>
      </Shell>
    );
  }

  const report = session.report;
  const learnerTurns = session.turns.filter((t) => t.role === "learner");
  const englishTurns = learnerTurns.filter((t) => t.input !== "stuck");
  const words = englishTurns.reduce((n, t) => n + wordCount(t.text), 0);
  const voiceSeconds = session.speakingSeconds;
  const wpm = session.mode === "voice" && voiceSeconds > 20 ? Math.round(words / (voiceSeconds / 60)) : null;
  // Chosen after this report is saved, so it already reflects today's mistakes. A plan day
  // leads to the next plan day instead.
  const planNext = session.planDay ? planPosition(state, session.day).next : null;
  const next = planNext ? scenarioById(planNext.scenarioId)! : recommendScenario(state);
  const nextHref = planNext ? `/session/${planNext.scenarioId}?plan=${planNext.key}` : `/session/${next.id}`;
  // This week's words he used in this conversation.
  const week = session.planDay ? planWeek(planDayByKey(session.planDay)?.week ?? 0) : undefined;
  const said = englishTurns.map((t) => t.text).join(" ");
  const wordsUsed = week ? week.words.filter((w) => phraseUsedIn(said, w.text)) : [];
  const isMet = (c: string) => criterionMet(report?.task.met ?? [], c);
  // The score from the conversation before this one, for "+5 since last time".
  const prevScored = state.sessions
    .filter((s) => !s.demo && s.id !== session.id && s.startedAt < session.startedAt && s.report?.score)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const previousScore = prevScored?.report?.score ? totalScore(prevScored.report.score) : null;

  return (
    <Shell>
      <header className="space-y-1">
        <p className="text-xs font-extrabold text-faint">Your summary</p>
        <h1 className="text-2xl font-black leading-tight">{scenario.title}</h1>
      </header>

      {learnerTurns.length >= 4 && <ConversationWave turns={session.turns} />}

      {session.demo && (
        <p role="note" className="rounded-xl border border-xp/50 bg-xp/10 p-3 text-sm font-bold">
          Sample report from the demo. Once the AI key is connected, every fix and score here comes from what you
          actually said. Demo conversations don&apos;t count toward your progress.
        </p>
      )}

      {status === "analyzing" && (
        <section className="tile flex items-center gap-3 p-5" aria-live="polite">
          <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
          <div>
            <p className="font-extrabold">Reviewing your conversation…</p>
            <p className="text-sm text-dim">
              {retrying
                ? "Taking longer than usual. Trying once more…"
                : "Your fixes, a score and what to do next. Usually 10 to 20 seconds."}
            </p>
          </div>
        </section>
      )}
      {status === "error" && (
        <section role="alert" className="tile space-y-3 border-bad/40 p-5">
          <p className="font-bold text-bad">{errorText}</p>
          {errorCode && <p className="text-xs font-bold text-faint">Code: {errorCode}</p>}
          <button type="button" onClick={() => void analyze()} className="btn-3d btn-ghost px-4 py-2 text-sm">
            Try again
          </button>
        </section>
      )}

      {report && (
        <>
          <LessonSummary
            report={report}
            steps={stepLinks(report.next_steps, state)}
            sessionId={session.id}
            homeworkDone={!!session.homeworkDone}
            previousScore={previousScore}
            hebrewHelp={prefs.hebrewHelp}
            demo={!!session.demo}
            challengeId={session.challenge}
            summaryWorking={summary === "working"}
          />

          {report.praise_en && (
            <p className="flex gap-2">
              <Check className="mt-1 size-4 shrink-0 text-good" strokeWidth={3} aria-hidden />
              <span>{report.praise_en}</span>
            </p>
          )}

          {report.best_sentence && <BestSentence text={report.best_sentence} voiceId={prefs.tutorVoiceId} />}

          <section aria-labelledby="fixes-title" className="space-y-3">
            <h2 id="fixes-title" className="font-black">
              {report.corrections.length ? "Sentences to fix" : "No important mistakes this time"}
            </h2>
            {report.corrections.length > 0 && (
              <p className="-mt-1.5 text-sm text-dim">
                Say each one out loud once. Producing it yourself is what makes it stick.
              </p>
            )}
            {report.corrections.map((c) => (
              <CorrectionCard
                key={c.original}
                correction={c}
                sessionId={session.id}
                fixed={session.fixedAloud.includes(c.error_key)}
                hebrewHelp={prefs.hebrewHelp}
                voiceId={prefs.tutorVoiceId}
                dailyGoalMinutes={prefs.dailyGoalMinutes}
              />
            ))}
          </section>

          {report.interview && (
            <InterviewCard interview={report.interview} voiceId={prefs.tutorVoiceId} hebrewHelp={prefs.hebrewHelp} />
          )}
        </>
      )}

      {report && (
        <details className="tile group p-4">
          <summary className="cursor-pointer font-extrabold">Score, mission, saved phrases and more</summary>
          <div className="mt-4 space-y-6">
            {report.score && <ScoreParts score={report.score} />}

            <div>
              <p className="font-extrabold">
                {report.task.completed ? "Mission complete" : "Mission not finished yet"}
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {scenario.successCriteria.map((c) => (
                  <li key={c} className="flex gap-2">
                    {isMet(c) ? (
                      <Check className="mt-0.5 size-4 shrink-0 text-good" strokeWidth={3} aria-label="Met" />
                    ) : (
                      <Circle className="mt-0.5 size-4 shrink-0 text-faint" aria-label="Not yet" />
                    )}
                    {c}
                  </li>
                ))}
              </ul>
              {report.task.feedback_en && <p className="mt-2 text-sm text-dim">{report.task.feedback_en}</p>}
            </div>

            {report.other_errors.some((e) => e.original && e.better) && (
              <div>
                <p className="font-extrabold">Smaller slips</p>
                <ul className="mt-2 space-y-2 text-sm">
                  {report.other_errors
                    .filter((e) => e.original && e.better)
                    .map((e, i) => (
                      <li key={i}>
                        <span className="block text-dim">{e.original}</span>
                        <span className="block text-good">{e.better}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {report.phrases.length > 0 && (
              <section aria-labelledby="phrases-title" className="space-y-2.5">
                <h2 id="phrases-title" className="flex items-center gap-2 font-black">
                  <Sparkles className="size-5 text-xp" aria-hidden /> Saved to your phrase bank
                </h2>
                <ul className="space-y-2">
                  {report.phrases.map((p) => (
                    <PhraseRow
                      key={p.text}
                      text={p.text}
                      meaning={p.meaning_en}
                      hebrew={p.meaning_he}
                      showHe={prefs.hebrewHelp}
                    />
                  ))}
                </ul>
                <p className="text-xs font-bold text-faint">
                  They&apos;ll come back in your warm-up when it&apos;s time to review them.
                </p>
              </section>
            )}
            {report.level && report.level.confidence !== "low" && (
              <section className="tile flex items-center gap-4 p-4" aria-label="Speaking level in this conversation">
                <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent text-xl font-black text-on-accent">
                  {report.level.cefr}
                </span>
                <div>
                  <p className="font-extrabold">Speaking level in this conversation</p>
                  {report.level.note_en && <p className="text-sm text-dim">{report.level.note_en}</p>}
                </div>
              </section>
            )}

            {week && (
              <section aria-labelledby="words-title" className="tile space-y-2 p-4">
                <h2 id="words-title" className="font-black">
                  Words of the week
                </h2>
                {wordsUsed.length ? (
                  <p className="text-sm text-dim">
                    You used{" "}
                    {wordsUsed.map((w, i) => (
                      <span key={w.text}>
                        {i ? ", " : ""}
                        <span className="font-extrabold text-good">{w.text}</span>
                      </span>
                    ))}
                    . Two good uses make a word yours.
                  </p>
                ) : (
                  <p className="text-sm text-dim">
                    None this time. Next conversation, try one of:{" "}
                    {week.words
                      .slice(0, 3)
                      .map((w) => w.text)
                      .join(", ")}
                    .
                  </p>
                )}
              </section>
            )}

            {!session.demo && (report.memory?.length ?? 0) > 0 && (
              <p className="flex gap-2 rounded-xl bg-elev-2 p-3 text-sm">
                <Brain className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                <span>
                  <span className="font-extrabold">Your tutor will remember: </span>
                  {report.memory?.join(" ")}{" "}
                  <Link href="/settings#memory" className="font-bold text-accent">
                    Manage
                  </Link>
                </span>
              </p>
            )}

            <dl className="tile grid grid-cols-4 divide-x divide-line py-3 text-center" aria-label="Session stats">
              <Stat
                icon={Clock}
                label={session.mode === "voice" ? "min speaking" : "min"}
                value={(voiceSeconds / 60).toFixed(1)}
              />
              <Stat icon={Gauge} label="wpm" value={wpm ?? "—"} />
              <Stat icon={MessageCircle} label="your turns" value={learnerTurns.length} />
              <Stat icon={LifeBuoy} label="“I'm stuck”" value={session.stuckCount} />
            </dl>
          </div>
        </details>
      )}
      <details className="tile p-4">
        <summary className="cursor-pointer font-extrabold">Full transcript</summary>
        <ol className="mt-3 space-y-2 text-sm">
          {session.turns.map((t, i) => (
            <li
              key={i}
              dir="auto"
              lang={t.input === "stuck" ? "he" : "en"}
              className={t.role === "tutor" ? "text-dim" : ""}
            >
              <span className="font-extrabold">{t.role === "tutor" ? "Them" : "You"}: </span>
              {t.text}
            </li>
          ))}
        </ol>
      </details>

      {report && !session.demo && (
        <KeepGoing
          short
          avoid={[scenario.id]}
          next={
            planNext || next.id !== scenario.id
              ? {
                  href: nextHref,
                  label: planNext ? `Up next · Week ${planNext.week}, day ${planNext.day}` : "Up next",
                  title: next.title,
                  summary: next.summary,
                }
              : null
          }
        />
      )}

      <div className="space-y-2 pb-6">
        <Link href="/" className="btn-3d btn-go flex items-center justify-center py-3.5">
          Done
        </Link>
        <div className="flex justify-center gap-6 text-sm font-extrabold text-accent">
          <Link href={`/session/${scenario.id}`} className="tap py-2">
            Talk about this again
          </Link>
          <Link href="/reports" className="tap py-2">
            All your lessons
          </Link>
        </div>
      </div>
    </Shell>
  );
}

/** The conversation as a sound wave: each bar is a turn, taller when more was said. */
function ConversationWave({ turns }: { turns: Turn[] }) {
  const words = turns.map((t) => t.text.split(/\s+/).filter(Boolean).length);
  const longest = Math.max(...words, 1);
  const total = words.reduce((a, b) => a + b, 0) || 1;
  const mine = Math.round((words.reduce((a, w, i) => a + (turns[i].role === "learner" ? w : 0), 0) / total) * 100);
  const last = turns.length - 48;
  return (
    <div className="space-y-2">
      <VoiceWave
        height={56}
        label={`Your share of the talking: ${mine}%`}
        bars={turns
          .map((t, i) => ({ level: Math.sqrt(words[i] / longest), who: t.role === "learner" ? "me" : "them" }) as const)
          .slice(Math.max(0, last))}
      />
      <p className="flex justify-between text-sm font-extrabold">
        <span className="text-accent">You {mine}%</span>
        <span className="text-accent-2">Them {100 - mine}%</span>
      </p>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-4 py-6">{children}</main>;
}

function Stat({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string | number }) {
  return (
    <div className="px-1">
      <dt className="flex items-center justify-center gap-1 text-xs font-bold text-dim">
        <Icon className="size-3.5 text-accent" aria-hidden /> {label}
      </dt>
      <dd className="text-lg font-black">{value}</dd>
    </div>
  );
}

function PhraseRow({
  text,
  meaning,
  hebrew,
  showHe,
}: {
  text: string;
  meaning: string;
  hebrew: string;
  showHe: boolean;
}) {
  const [open, setOpen] = useState(showHe);
  return (
    <li className="tile p-3">
      <p className="font-extrabold">{text}</p>
      {meaning && <p className="text-sm text-dim">{meaning}</p>}
      {hebrew &&
        (open ? (
          <p dir="rtl" lang="he" className="mt-1 text-sm">
            {hebrew}
          </p>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-1 inline-flex items-center gap-1 text-sm font-extrabold text-accent tap"
          >
            <Languages className="size-4" aria-hidden /> Translate
          </button>
        ))}
    </li>
  );
}

/** His best line of the conversation, played back in a native voice: what "good" sounds like in his own words. */
function BestSentence({ text, voiceId }: { text: string; voiceId: string }) {
  const player = useClipPlayer();
  const playing = player.state?.key === "best";
  return (
    <section aria-labelledby="best-title" className="tile flex items-center gap-3 border-go/50 p-4">
      <Star className="size-6 shrink-0 fill-current text-xp" aria-hidden />
      <div className="min-w-0 flex-1">
        <h2 id="best-title" className="text-xs font-extrabold text-faint">
          Your best sentence
        </h2>
        <p className="font-bold">“{text}”</p>
      </div>
      <button
        type="button"
        onClick={() => (playing ? player.stop() : void player.play("best", text, voiceId, 0.95))}
        aria-label={playing ? "Stop" : "Hear it in a native voice"}
        className="grid size-10 shrink-0 place-items-center rounded-full bg-elev-2 hover:bg-accent hover:text-on-accent"
      >
        <Volume2 className="size-4" aria-hidden />
      </button>
    </section>
  );
}
