"use client";

import Link from "next/link";
import { ArrowRight, Flame, MessageCircle, Repeat2, Sparkles, Target, Wrench } from "lucide-react";
import { useHydrated, useLearner } from "@/lib/client/learner";
import { usePrefs } from "@/lib/client/prefs";
import { hasPlacement, minutesOnDay, statsFrom, warmupItems } from "@/lib/learner/model";
import { PLACEMENT_ID } from "@/content/scenarios";
import { dayKey } from "@/lib/game/streak";
import { BudgetNote } from "./BudgetNote";
import { Greeting } from "./HomeClient";
import { UnfinishedCard } from "./UnfinishedCard";
import { ReportWaitingCard } from "./ReportWaitingCard";
import { QUICK_REVIEW_MAX } from "./QuickReview";
import { PlanToday } from "./PlanToday";
import { CoachCard } from "./CoachCard";
import { KeepGoing } from "./KeepGoing";
import { count } from "@/lib/text/plural";

const SESSION_STEPS = [
  { icon: Sparkles, title: "Warm-up", detail: "Say phrases from past sessions out loud" },
  { icon: MessageCircle, title: "Conversation", detail: "8 to 10 min · with your tutor or a character" },
  { icon: Target, title: "Report", detail: "3 key fixes, say them again, new phrases" },
];

export function HomeDashboard({ ready }: { ready: boolean }) {
  const hydrated = useHydrated();
  const state = useLearner();
  const [prefs] = usePrefs();
  const today = dayKey(new Date());
  const stats = statsFrom(state, today);
  const minutesToday = minutesOnDay(state, today);
  const goal = prefs.dailyGoalMinutes;
  const goalMet = minutesToday >= goal;
  const lastReport = [...state.sessions].reverse().find((s) => s.report && !s.demo);
  // A brand-new learner gets one clear first step, the level check, instead of two competing ones.
  const firstTime = hydrated && ready && stats.sessions === 0 && !hasPlacement(state);
  const dueReviews = hydrated ? warmupItems(state, new Date(), QUICK_REVIEW_MAX).length : 0;

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <Greeting />
            <p className="text-sm font-bold text-dim">
              {minutesToday} of {goal} minutes today
            </p>
          </div>
        </div>
        <span
          className="flex items-center gap-1 rounded-xl bg-streak/15 px-2.5 py-1.5 font-black text-streak"
          aria-label={`${stats.currentStreak} day streak`}
        >
          <Flame className="size-4 fill-current" aria-hidden />
          {stats.currentStreak}
        </span>
      </header>

      {hydrated && <BudgetNote />}

      {!ready && (
        <Link
          href="/setup"
          className="tile flex items-center gap-3 border-warn/50 p-4 transition-colors hover:border-warn"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warn/15 text-warn">
            <Wrench className="size-5" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block font-extrabold">Finish setup to start talking</span>
            <span className="block text-sm text-dim">Connect the AI tutor (OpenRouter). About 10 minutes.</span>
          </span>
          <ArrowRight className="size-5 text-dim" aria-hidden />
        </Link>
      )}

      {!ready && (
        <Link
          href="/session/free-your-week?demo=1"
          className="btn-3d btn-accent flex w-full items-center justify-center gap-2 py-3.5"
        >
          Try a demo conversation <ArrowRight className="size-5" aria-hidden />
        </Link>
      )}

      {hydrated && <UnfinishedCard />}
      {hydrated && <ReportWaitingCard />}

      {firstTime ? (
        <>
          <section aria-labelledby="mission-title" className="hero p-5">
            <p className="text-xs font-extrabold">Start here</p>
            <h2 id="mission-title" className="mt-1 text-4xl font-black leading-none tracking-tight">
              Find your speaking level
            </h2>
            <p className="mt-1.5 font-bold">
              A relaxed 4-minute chat, 5 questions. No corrections during it. Your 12-week plan starts right after.
            </p>
          </section>
          <Link
            href={`/session/${PLACEMENT_ID}`}
            className="btn-3d btn-go flex w-full items-center justify-center gap-2 py-4 text-lg"
          >
            Start <ArrowRight className="size-5" aria-hidden />
          </Link>
        </>
      ) : (
        <>
          <PlanToday ready={ready} minutesToday={minutesToday} goal={goal} />
          {/* Today's minutes are in: more to do, without hunting through Practice. */}
          {hydrated && ready && goalMet && <KeepGoing next={null} avoid={lastReport ? [lastReport.scenarioId] : []} />}
          <CoachCard />
          {dueReviews > 0 && (
            <Link href="/review" className="tile flex items-center gap-3 p-4 hover:border-accent/60">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-pop text-on-pop">
                <Repeat2 className="size-5" aria-hidden />
              </span>
              <span className="flex-1">
                <span className="block font-extrabold">Quick review</span>
                <span className="block text-sm text-dim">{dueReviews} due · 2 minutes, no conversation</span>
              </span>
              <ArrowRight className="size-5 text-faint" aria-hidden />
            </Link>
          )}
        </>
      )}

      {hydrated && lastReport?.report && (
        <div className="tile divide-y divide-line overflow-hidden">
          <Link href={`/report/${lastReport.id}`} className="flex items-center gap-3 p-4 hover:bg-elev-2">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-2 text-bg">
              <Target className="size-5" aria-hidden />
            </span>
            <span className="flex-1">
              <span className="block font-extrabold">Last report</span>
              <span className="block text-sm text-dim">
                {count(lastReport.report.corrections.length, "fix", "fixes")} ·{" "}
                {lastReport.report.task.completed ? "mission complete" : "mission open"}
              </span>
            </span>
            <ArrowRight className="size-5 text-faint" aria-hidden />
          </Link>
          <Link
            href="/reports"
            className="flex items-center gap-3 px-4 py-3 text-sm font-extrabold text-accent hover:bg-elev-2"
          >
            <span className="flex-1">All your lessons and summaries</span>
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      )}

      {stats.sessions === 0 && (
        <section className="tile p-4" aria-labelledby="steps-title">
          <h2 id="steps-title" className="text-sm font-extrabold text-faint">
            How a session works
          </h2>
          <ol className="mt-3 space-y-3">
            {SESSION_STEPS.map(({ icon: Icon, title, detail }, i) => (
              <li key={title} className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="font-extrabold">
                    {i + 1}. {title}
                  </p>
                  <p className="text-sm text-dim">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
