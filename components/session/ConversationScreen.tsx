"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Captions,
  CaptionsOff,
  Ellipsis,
  Keyboard,
  Lightbulb,
  LifeBuoy,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Send,
  Square,
  Snail,
  Sparkles,
  MessageCircleQuestion,
} from "lucide-react";
import clsx from "clsx";
import { characterName, MINUTE_TALK_ID, scenarioById, SURPRISE_ID } from "@/content/scenarios";
import { TALK_TOPICS, topicById, topicOpener } from "@/content/topics";
import { drawVoice, voiceById, DEFAULT_TUTOR_VOICE_ID } from "@/content/voices";
import type { Turn, TurnInput } from "@/lib/conversation/types";
import { readPrefs, usePrefs } from "@/lib/client/prefs";
import { learner, useHydrated, useLearner } from "@/lib/client/learner";
import { ApiError, API_ERROR_TEXT, assist, fetchOpener, streamChat } from "@/lib/client/api";
import { nextChallenge, pickChallenge } from "@/lib/learner/challenge";
import { nextFormat, nextTopic, pickFormat, pickTopic, themeFor } from "@/lib/learner/format";
import { moveFor, openingStyleFor } from "@/lib/conversation/moves";
import { CHAT_LIMITS, clampChat } from "@/lib/conversation/types";
import type { ConversationFormat } from "@/content/formats";
import type { Challenge } from "@/content/challenges";
import { TtsRequestError } from "@/lib/client/tts";
import { ensureMicrophone, Listener, primeAudio, SpeechQueue, SpeechSetupError } from "@/lib/client/speech";
import { SentenceChunker } from "@/lib/text/sentences";
import { wordCount } from "@/lib/text/compare";
import { usageCostUsd } from "@/lib/cost/pricing";
import { monthKey } from "@/lib/cost/budget";
import {
  memoryForTutor,
  openHomework,
  recentOpenings,
  recentSummaries,
  phrasesToPractice,
  canResume,
  targetKeysForNext,
  warmupItems,
  type WarmupItem,
} from "@/lib/learner/model";
import { planDayByKey, planWeek } from "@/content/plan";
import { weekWordsToPractice, wordsToLearn } from "@/lib/learner/plan";
import type { StretchWord } from "@/content/plan";
import { adaptation, paceFor } from "@/lib/learner/adapt";
import { dayKey } from "@/lib/game/streak";
import { useWakeLock } from "@/lib/client/wake-lock";
import { Intro } from "./Intro";
import { Warmup } from "./Warmup";
import { LearnWords } from "./LearnWords";
import { Transcript } from "./Transcript";
import { MissionBar } from "./MissionBar";
import { DEMO_TURNS, demoReply } from "@/lib/client/demo";
import { HelperPanel, type HelperState } from "./HelperPanel";
import { Orb, type OrbState } from "./Orb";
import { Sheet } from "../Sheet";
import { recordReplyWait } from "@/lib/client/latency";

const SPEECH_ERROR_TEXT: Record<SpeechSetupError["kind"], string> = {
  not_configured: "Speech isn't connected yet. Finish setup, or use quiet mode.",
  unauthorized: "Your session expired. Reload and unlock again.",
  network: "Lost the connection to the speech service. Tap the mic to try again.",
  mic_denied: "The microphone is blocked. Allow it in the browser settings, or use quiet mode.",
  unsupported: "This browser can't recognize speech. Use Chrome, Edge or Safari, or quiet mode.",
  no_speech: "I didn't hear anything. Tap the mic and try again.",
  unknown: "The microphone couldn't start. Tap to try again, or use quiet mode.",
};

/** Hands-free: the turn goes out after this much quiet, so a pause to think doesn't send it. */
const HANDS_FREE_SILENCE_MS = 2500;

/** Typed (quiet mode) turns have no audio duration; estimate from a relaxed 130 words a minute. */
const typedSeconds = (text: string) => Math.round((wordCount(text) / 130) * 60);

interface Props {
  scenarioId: string;
  budgetUsd: number;
}

export function ConversationScreen({ scenarioId, budgetUsd }: Props) {
  const scenario = scenarioById(scenarioId)!;
  const router = useRouter();
  // Demo mode: a scripted tutor so the flow can be tried before an AI key is connected.
  const params = useSearchParams();
  const demo = params.get("demo") === "1";
  // Started from the 12-week plan: the day must belong to this scenario.
  const planParam = params.get("plan");
  // The one-minute talk reads out its topic card as the first line.
  const topic =
    scenarioId === MINUTE_TALK_ID
      ? (topicById(params.get("topic") ?? "") ?? TALK_TOPICS[Math.floor(Date.now() / 86_400_000) % TALK_TOPICS.length])
      : undefined;
  const opener = topic ? topicOpener(topic) : scenario.opener;
  const planDay = planParam && planDayByKey(planParam)?.scenarioId === scenarioId ? planParam : undefined;
  const planWeekInfo = planDay ? planWeek(planDayByKey(planDay)!.week) : undefined;
  const hydrated = useHydrated();
  const state = useLearner();
  const [prefs, setPrefs] = usePrefs();

  const isTutor = scenario.voiceId === null;
  const voice = voiceById(scenario.voiceId ?? prefs.tutorVoiceId) ?? voiceById(DEFAULT_TUTOR_VOICE_ID)!;
  const voiceIdRef = useRef(voice.id);
  voiceIdRef.current = voice.id;
  const swapVoice = useCallback(() => {
    const now = readPrefs();
    setPrefs({ tutorVoiceId: drawVoice(now.voiceMix, now.tutorVoiceId) });
  }, [setPrefs]);
  // Mix mode: every tutor conversation opens with another voice he likes. Drawn once, before
  // the conversation starts, so it stays the same person to the end.
  const drawn = useRef(false);
  useEffect(() => {
    if (drawn.current || !isTutor || readPrefs().voiceMode !== "mix") return;
    drawn.current = true;
    swapVoice();
  }, [isTutor, swapVoice]);
  // Roleplay characters go by their own name ("Tom"), not the voice's.
  const speakerName = characterName(scenario) ?? voice.displayName;
  const tutorName = voiceById(prefs.tutorVoiceId)?.displayName ?? "Ava";
  // Free talk follows the length setting; roleplays and the level check have their own.
  const limitSeconds = (isTutor && !scenario.hidden ? prefs.sessionMinutes : scenario.minutes) * 60;
  const spentThisMonth = state.spend[monthKey()] ?? 0;

  const [phase, setPhase] = useState<"intro" | "learn" | "warmup" | "live" | "finishing">("intro");
  const [learnWords, setLearnWords] = useState<StretchWord[]>([]);
  const [warmup, setWarmup] = useState<WarmupItem[]>([]);
  const [mode, setMode] = useState<"voice" | "quiet">("voice");
  const [starting, setStarting] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [orb, setOrb] = useState<OrbState>("idle");
  const [partial, setPartial] = useState("");
  const [pendingTutor, setPendingTutor] = useState("");
  const handsFree = prefs.micMode === "handsfree";
  /** Tap mode: what was heard, shown to check (and fix) before it's sent. */
  const [review, setReview] = useState<{ text: string; seconds: number; stuck: boolean } | null>(null);
  const [stuckNext, setStuckNext] = useState(false);
  /** The browser closed the microphone after a long silence; what was said is kept until you tap. */
  const [micPaused, setMicPaused] = useState(false);
  const [hideText, setHideText] = useState(false);
  const [helper, setHelper] = useState<HelperState | null>(null);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [draft, setDraft] = useState("");
  /** The Finish sheet (summary, keep talking, or pause for later) and the help sheet. */
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  /** A recorded answer is being written down, so there's nothing to tap for a moment. */
  /** Hands-free must not send anything while a sheet covers the conversation. */
  const sheetRef = useRef(false);
  sheetRef.current = confirmEnd || helpOpen;
  const [checking, setChecking] = useState(false);
  /** The level check and the one-minute talk close by themselves; then he chooses what's next. */
  const [wrapped, setWrapped] = useState(false);
  /** Waiting for the fresh first line: nothing is shown until it's settled which line it is. */
  const [openingLine, setOpeningLine] = useState(false);
  /** Paused: no mic, no voice, the clock stopped. Continue picks up right here. */
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  useWakeLock(phase !== "intro");

  const turnsRef = useRef<Turn[]>([]);
  const sessionRef = useRef<string | null>(null);
  const modeRef = useRef(mode);
  const handsFreeRef = useRef(handsFree);
  const endedRef = useRef(false);
  const wrapSentRef = useRef(false);
  /**
   * The planned length is only a suggestion. When it's reached he is asked once whether to
   * finish or keep talking; the conversation never ends on its own. Infinity = keep talking.
   */
  const [extraSeconds, setExtraSeconds] = useState(0);
  const extraRef = useRef(0);
  extraRef.current = extraSeconds;
  const elapsedRef = useRef(0);
  const pttBuffer = useRef<{ text: string; seconds: number }>({ text: "", seconds: 0 });
  /** Words heard but not yet finalized, so a quick tap-to-send doesn't drop the end of the sentence. */
  const interimRef = useRef("");
  const listenerRef = useRef<Listener | null>(null);
  /** The current listen is a Hebrew "I'm stuck" turn. */
  const stuckListenRef = useRef(false);
  const silenceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<SpeechQueue | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** True while a tutor reply is still streaming, so the audio queue going idle isn't "done". */
  const pendingRef = useRef(false);
  /** He cut the tutor off: the rest of the reply still arrives as text, but isn't read out. */
  const mutedRef = useRef(false);
  /** The reply being written right now, so a new answer lands after it and not in its middle. */
  const replyRef = useRef<Promise<void> | null>(null);
  /** Stopping the voice on purpose (Edit): don't open the microphone because it went quiet. */
  const holdRef = useRef(false);
  /** Counts attempts to listen, so of two quick taps only the last one opens the microphone. */
  const listenSeq = useRef(0);
  const sentAtRef = useRef(0);
  const lastSecondsRef = useRef(0);
  const freshOpenerRef = useRef<Promise<string | null> | null>(null);
  // How hard to pitch it today, from his recent conversations; fixed for this conversation.
  const tutorLevel = useMemo(
    () => (hydrated ? adaptation(learner.get(), dayKey(new Date())).level : "steady"),
    [hydrated],
  );
  // Today's challenge: none in the demo, the level check or the one-minute talk.
  const roleplay = !isTutor;
  const [challenge, setChallenge] = useState<Challenge | undefined>(undefined);
  const challengeSet = useRef(false);
  useEffect(() => {
    if (!hydrated || challengeSet.current || demo || topic || scenario.hidden) return;
    challengeSet.current = true;
    setChallenge(pickChallenge(learner.get(), { level: tutorLevel, roleplay, scenarioId, day: dayKey(new Date()) }));
  }, [hydrated, demo, topic, scenario.hidden, tutorLevel, roleplay, scenarioId]);
  const swapChallenge = () => setChallenge((c) => nextChallenge(learner.get(), c?.id, { level: tutorLevel, roleplay }));
  // Today's format (conversations with his own tutor) and, for the surprise conversation, the topic.
  const [convFormat, setConvFormat] = useState<ConversationFormat | undefined>(undefined);
  const [surprise, setSurprise] = useState<{ id: string; title: string } | undefined>(undefined);
  const formatSet = useRef(false);
  useEffect(() => {
    if (!hydrated || formatSet.current || demo || topic || scenario.hidden || roleplay) return;
    formatSet.current = true;
    const day = dayKey(new Date());
    setConvFormat(pickFormat(learner.get(), { level: tutorLevel, scenarioId, day }));
    if (scenarioId === SURPRISE_ID) setSurprise(pickTopic(learner.get(), day));
  }, [hydrated, demo, topic, scenario.hidden, roleplay, tutorLevel, scenarioId]);
  const swapFormat = () => setConvFormat((f) => nextFormat(learner.get(), f?.id, tutorLevel));
  const swapTopic = () => setSurprise((t) => nextTopic(learner.get(), t?.id));
  const rateRef = useRef(prefs.speechRate);
  rateRef.current = prefs.speechRate * paceFor(tutorLevel);
  modeRef.current = mode;
  handsFreeRef.current = handsFree;

  // An unfinished or paused conversation for this scenario from the last day can be resumed.
  const resumable = useMemo(() => {
    if (!hydrated) return null;
    const now = new Date();
    // The newest one, like the Home card picks.
    return [...state.sessions].reverse().find((s) => s.scenarioId === scenarioId && canResume(s, now)) ?? null;
  }, [hydrated, state.sessions, scenarioId]);

  const setTurnsBoth = useCallback((next: Turn[]) => {
    turnsRef.current = next;
    setTurns(next);
  }, []);

  const addCost = useCallback((usd: number) => learner.addSpend(sessionRef.current, usd), []);

  // Speech ---------------------------------------------------------------------------------

  const clearSilence = useCallback(() => {
    if (silenceRef.current) clearTimeout(silenceRef.current);
    silenceRef.current = null;
  }, []);

  const stopListening = useCallback(async () => {
    clearSilence();
    listenSeq.current++;
    setMicPaused(false);
    setChecking(false);
    const l = listenerRef.current;
    listenerRef.current = null;
    setPartial("");
    if (l) await l.stop();
  }, [clearSilence]);

  const finish = useCallback(async () => {
    endedRef.current = true;
    abortRef.current?.abort();
    queueRef.current?.stop();
    await stopListening();
    const id = sessionRef.current;
    if (!id) return router.push("/");
    if (!turnsRef.current.some((t) => t.role === "learner")) {
      learner.discardSession(id);
      return router.push("/");
    }
    learner.finishSession(id);
    learner.resumeSession(id);
    setPhase("finishing");
    // Replace, so Back from the summary goes Home and not into an ended conversation.
    router.replace(`/report/${id}`);
  }, [router, stopListening]);

  const requestTutorRef = useRef<() => Promise<void>>(async () => {});

  const submitLearner = useCallback(
    async (text: string, seconds: number, input: TurnInput) => {
      const clean = text.trim();
      if (!clean || endedRef.current) return;
      await stopListening();
      // He interrupted a reply that is still being written: let its text land first.
      if (replyRef.current) await replyRef.current;
      if (endedRef.current) return;
      sentAtRef.current = Date.now();
      lastSecondsRef.current = Math.round(seconds);
      setReview(null);
      setStuckNext(false);
      setHelper(null);
      const turn: Turn = { role: "learner", text: clean, input };
      setTurnsBoth([...turnsRef.current, turn]);
      if (sessionRef.current) {
        learner.appendTurn(sessionRef.current, turn, Math.round(seconds));
        if (input !== "text") learner.addSpeechUsage(sessionRef.current, { sttSeconds: seconds });
      }
      // Paused in the meantime: the answer is kept, and Continue asks for the reply.
      if (!pausedRef.current) await requestTutorRef.current();
    },
    [setTurnsBoth, stopListening],
  );

  /** Everything heard so far in this turn, including words not yet finalized. */
  const takeHeard = useCallback(() => {
    const pending = interimRef.current;
    const text = `${pttBuffer.current.text} ${pending}`.trim();
    const seconds = pttBuffer.current.seconds + typedSeconds(pending);
    pttBuffer.current = { text: "", seconds: 0 };
    interimRef.current = "";
    return { text, seconds };
  }, []);

  /** His answer is recorded but wasn't written down: keep it and let him try again. */
  const offerAgain = useCallback(
    (again: () => Promise<{ text: string; seconds: number }>, stuck: boolean) => {
      const retry = async () => {
        setError(null);
        setChecking(true);
        try {
          const heard = await again();
          setChecking(false);
          if (!heard.text) setError({ message: SPEECH_ERROR_TEXT.no_speech });
          else if (readPrefs().checkBeforeSend && !handsFreeRef.current) setReview({ ...heard, stuck });
          else await submitLearner(heard.text, heard.seconds, stuck ? "stuck" : "voice");
        } catch {
          setChecking(false);
          offerAgain(again, stuck);
        }
      };
      setError({
        message: "Your answer is recorded, but writing it down didn't work.",
        retry: () => void retry(),
      });
    },
    [submitLearner],
  );

  const startListening = useCallback(
    async (language: "en-US" | "he-IL" = "en-US", keep?: { text: string; seconds: number }) => {
      if (endedRef.current || pausedRef.current || modeRef.current !== "voice") return;
      await stopListening();
      const seq = ++listenSeq.current;
      // Anything that stops or restarts the microphone in the meantime wins.
      await Promise.resolve();
      if (seq !== listenSeq.current) return;
      setError(null);
      setReview(null);
      pttBuffer.current = keep ?? { text: "", seconds: 0 };
      interimRef.current = "";
      const listener = new Listener(language, language === "he-IL" ? 1500 : 1200, handsFreeRef.current);
      listenerRef.current = listener;
      setOrb("listening");
      setPartial(pttBuffer.current.text);
      const stuck = language === "he-IL";
      stuckListenRef.current = stuck;
      // Hands-free sends after a real silence; every word heard pushes the deadline back.
      const armSilence = () => {
        if (!handsFreeRef.current) return;
        clearSilence();
        silenceRef.current = setTimeout(() => {
          if (listenerRef.current !== listener) return;
          const heard = takeHeard();
          if (heard.text) void submitLearner(heard.text, heard.seconds, stuck ? "stuck" : "voice");
        }, HANDS_FREE_SILENCE_MS);
      };
      try {
        await listener.start({
          onPartial: (t) => {
            if (listenerRef.current !== listener) return;
            interimRef.current = t;
            setPartial(`${pttBuffer.current.text} ${t}`.trim());
            armSilence();
          },
          onFinal: (t, secs) => {
            // A second segment can arrive before the first submit has stopped this listener.
            if (listenerRef.current !== listener) return;
            interimRef.current = "";
            if (listener.transcribesAfter && handsFreeRef.current) {
              // A recorded answer already ended on a pause: it's the whole turn, send it now.
              pttBuffer.current = {
                text: `${pttBuffer.current.text} ${t}`.trim(),
                seconds: pttBuffer.current.seconds + secs,
              };
              const heard = takeHeard();
              void submitLearner(heard.text, heard.seconds, stuck ? "stuck" : "voice");
              return;
            }
            // Both modes collect the whole turn; it goes out on a tap or after a real silence.
            pttBuffer.current = {
              text: `${pttBuffer.current.text} ${t}`.trim(),
              seconds: pttBuffer.current.seconds + secs,
            };
            setPartial(pttBuffer.current.text);
            armSilence();
          },
          onError: (err, again) => {
            setOrb("idle");
            if (again) offerAgain(again, stuck);
            else setError({ message: SPEECH_ERROR_TEXT[err.kind] });
          },
          onChecking: (busy) => {
            if (listenerRef.current !== listener) return;
            setChecking(busy);
            // Recorded answers have no words while he talks; show that they're on the way.
            setPartial(busy ? `${pttBuffer.current.text} …`.trim() : pttBuffer.current.text);
          },
          onCost: addCost,
          onIdle: () => {
            if (listenerRef.current !== listener) return;
            if ((pttBuffer.current.text || interimRef.current) && !handsFreeRef.current) {
              // Tap mode: the mic closed after a long silence, so show what was heard to check.
              const heard = takeHeard();
              void stopListening().then(() => {
                setOrb("idle");
                setReview({ ...heard, stuck });
              });
            } else if (pttBuffer.current.text || interimRef.current) {
              // Keep what was said; the next tap sends it.
              setMicPaused(true);
            } else {
              void stopListening().then(() => setOrb("idle"));
            }
          },
        });
      } catch (err) {
        listenerRef.current = null;
        setOrb("idle");
        const kind = err instanceof SpeechSetupError ? err.kind : "unknown";
        setError({ message: SPEECH_ERROR_TEXT[kind] });
      }
    },
    [stopListening, submitLearner, clearSilence, takeHeard, addCost, offerAgain],
  );

  const afterTutorSpoke = useCallback(() => {
    // A sheet is open (Finish, Help): the microphone waits until he closes it.
    if (sheetRef.current && !endedRef.current) return setOrb("idle");
    if (endedRef.current || pausedRef.current || holdRef.current) return;
    // He's already answering (he cut the tutor off): leave the microphone alone.
    if (listenerRef.current) return;
    if (wrapSentRef.current && !pendingRef.current) {
      setOrb("idle");
      setWrapped(true);
      return;
    }
    // The demo has wrapped up: no more listening, the sample report button takes over.
    const demoOver = demo && turnsRef.current.filter((t) => t.role === "learner").length >= DEMO_TURNS;
    if (modeRef.current === "voice" && handsFreeRef.current && !demoOver) void startListening();
    else setOrb("idle");
  }, [demo, startListening]);

  const ensureQueue = useCallback(() => {
    queueRef.current ??= new SpeechQueue({
      getVoiceId: () => voiceIdRef.current,
      getRate: () => rateRef.current,
      onStart: () => setOrb("speaking"),
      onSound: () => {
        if (sentAtRef.current) recordReplyWait(Date.now() - sentAtRef.current);
        sentAtRef.current = 0;
      },
      onIdle: () => {
        if (!pendingRef.current) afterTutorSpoke();
      },
      onChars: (chars) => learner.addSpeechUsage(sessionRef.current, { ttsChars: chars }),
      onError: (err) =>
        setError({
          message:
            err instanceof TtsRequestError && err.kind === "not_configured"
              ? "The voice isn't connected yet. You can still read and reply."
              : "Couldn't play the voice. You can still read and reply.",
        }),
    });
    return queueRef.current;
  }, [afterTutorSpoke]);

  // Tutor ----------------------------------------------------------------------------------

  /** What the tutor needs to know, for a reply or for a fresh opening line. */
  const chatBody = useCallback(
    (history: Turn[], extra: { wrapUp?: boolean; opening?: boolean } = {}) => {
      const s = learner.get();
      return {
        scenarioId,
        history,
        correctionMode: prefs.correctionMode,
        targetKeys: planWeekInfo
          ? [...new Set([...planWeekInfo.targets, ...targetKeysForNext(s)])].slice(0, 3)
          : targetKeysForNext(s),
        // Plan days push the week's words first, then whatever is due in the phrase bank.
        practicePhrases: planWeekInfo
          ? [...new Set([...weekWordsToPractice(s, planWeekInfo), ...phrasesToPractice(s)])].slice(0, 4)
          : phrasesToPractice(s),
        memory: memoryForTutor(s),
        recent: recentSummaries(s),
        homework: openHomework(s)?.task ? clampChat(openHomework(s)!.task, CHAT_LIMITS.homework) : undefined,
        // The first line: a different way to start each time, and not like the last few.
        style: extra.opening && sessionRef.current ? openingStyleFor(sessionRef.current).id : undefined,
        avoidOpenings: extra.opening ? recentOpenings(s, sessionRef.current) : [],
        challenge: s.sessions.find((x) => x.id === sessionRef.current)?.challenge,
        format: s.sessions.find((x) => x.id === sessionRef.current)?.format,
        // Each reply in his own tutor's conversations gets a different kind of move.
        move:
          isTutor && !topic && !scenario.hidden && !extra.opening && sessionRef.current
            ? moveFor(history.filter((t) => t.role === "tutor").length, sessionRef.current)
            : undefined,
        topic: s.sessions.find((x) => x.id === sessionRef.current)?.topic,
        tutorName,
        wrapUp: extra.wrapUp ?? false,
        opening: extra.opening,
        level: tutorLevel,
      };
    },
    [scenarioId, prefs.correctionMode, planWeekInfo, tutorName, tutorLevel, isTutor, topic, scenario.hidden],
  );

  const requestTutor = useCallback(async () => {
    if (endedRef.current) return;
    const queue = ensureQueue();
    // Ordinary conversations go on until he taps Finish. Only the short set pieces (the level
    // check, the one-minute talk) have a closing line, and even then nothing leaves the screen.
    const wrapUp = !!scenario.hidden && !demo && elapsedRef.current >= limitSeconds + extraRef.current;
    if (wrapUp) wrapSentRef.current = true;
    mutedRef.current = false;
    let settled = () => {};
    const inFlight = new Promise<void>((resolve) => (settled = resolve));
    replyRef.current = inFlight;
    setOrb("thinking");
    setError(null);
    pendingRef.current = true;
    const chunker = new SentenceChunker();
    let shown = "";
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 900));
        if (ctrl.signal.aborted) return;
        const text = demoReply(scenario, turnsRef.current);
        for (const sentence of chunker.push(text)) queue.speak(sentence);
        for (const rest of chunker.flush()) queue.speak(rest);
        setTurnsBoth([...turnsRef.current, { role: "tutor", text }]);
        if (sessionRef.current) learner.appendTurn(sessionRef.current, { role: "tutor", text });
        pendingRef.current = false;
        if (!queue.busy) afterTutorSpoke();
        return;
      }
      const res = await streamChat(
        chatBody(turnsRef.current, { wrapUp }),
        (delta) => {
          shown += delta;
          setPendingTutor(shown);
          for (const sentence of chunker.push(delta)) if (!mutedRef.current) queue.speak(sentence);
        },
        ctrl.signal,
      );
      for (const rest of chunker.flush()) if (!mutedRef.current) queue.speak(rest);
      const turn: Turn = { role: "tutor", text: res.text };
      setPendingTutor("");
      setTurnsBoth([...turnsRef.current, turn]);
      if (sessionRef.current) learner.appendTurn(sessionRef.current, turn);
      addCost(usageCostUsd(res.model, res.usage));
      pendingRef.current = false;
      // If the audio already finished (or failed), move on now; otherwise onIdle will.
      if (!queue.busy) afterTutorSpoke();
    } catch (err) {
      // A newer request took over (Edit): this one has nothing left to clean up.
      if (abortRef.current !== ctrl) return;
      pendingRef.current = false;
      setPendingTutor("");
      queue.stop();
      if (err instanceof DOMException && err.name === "AbortError") return;
      wrapSentRef.current = false;
      setOrb("idle");
      const kind = err instanceof ApiError ? err.kind : "provider";
      setError({ message: API_ERROR_TEXT[kind], retry: () => void requestTutorRef.current() });
    } finally {
      settled();
      if (replyRef.current === inFlight) replyRef.current = null;
    }
  }, [ensureQueue, chatBody, limitSeconds, scenario, demo, setTurnsBoth, addCost, afterTutorSpoke]);

  requestTutorRef.current = requestTutor;

  // Lifecycle ------------------------------------------------------------------------------

  useEffect(() => {
    if (phase !== "live" || paused) return;
    const t = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
    return () => clearInterval(t);
  }, [phase, paused]);

  // Pause and continue -----------------------------------------------------------------------

  const pause = useCallback(async () => {
    if (pausedRef.current || endedRef.current) return;
    pausedRef.current = true;
    setPaused(true);
    setConfirmEnd(false);
    // A reply still on its way is dropped; on Continue the tutor answers his last turn again.
    abortRef.current?.abort();
    pendingRef.current = false;
    setPendingTutor("");
    queueRef.current?.stop();
    await stopListening();
    setOrb("idle");
    if (sessionRef.current) learner.pauseSession(sessionRef.current, elapsedRef.current);
  }, [stopListening]);

  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    setPaused(false);
    if (sessionRef.current) learner.resumeSession(sessionRef.current);
    primeAudio();
    if (turnsRef.current.at(-1)?.role === "learner") void requestTutorRef.current();
    else afterTutorSpoke();
  }, [afterTutorSpoke]);

  /** Something came up: save it, stop the clock, and leave. Home offers to pick it up. */
  const leaveForLater = useCallback(async () => {
    await pause();
    router.push("/");
  }, [pause, router]);

  /** Fix what was heard: take the last answer back (and the reply to it) and open it for editing. */
  const editLast = useCallback(async () => {
    const at = turnsRef.current.map((t) => t.role).lastIndexOf("learner");
    if (at < 0 || endedRef.current) return;
    const turn = turnsRef.current[at];
    holdRef.current = true;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    replyRef.current = null;
    setPendingTutor("");
    queueRef.current?.stop();
    await stopListening();
    holdRef.current = false;
    setTurnsBoth(turnsRef.current.slice(0, at));
    if (sessionRef.current) learner.takeBackFrom(sessionRef.current, at, lastSecondsRef.current);
    setError(null);
    setOrb("idle");
    setReview({ text: turn.text, seconds: lastSecondsRef.current, stuck: turn.input === "stuck" });
  }, [setTurnsBoth, stopListening]);

  // A call or switching apps pauses it, so nothing talks to an empty room and the clock waits.
  useEffect(() => {
    if (phase !== "live" || demo) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void pause();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [phase, demo, pause]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      queueRef.current?.stop();
      void listenerRef.current?.stop();
    },
    [],
  );

  const blockedReason =
    hydrated && spentThisMonth >= budgetUsd
      ? `This month's spending cap ($${budgetUsd}) is reached. Raise MONTHLY_BUDGET_USD in Vercel to keep going.`
      : null;

  async function begin(resume: boolean) {
    primeAudio();
    setStarting(true);
    let chosen = mode;
    if (chosen === "voice") {
      try {
        await ensureMicrophone();
      } catch {
        chosen = "quiet";
        setMode("quiet");
        setError({ message: SPEECH_ERROR_TEXT.mic_denied + " Switched to quiet mode." });
      }
    }
    modeRef.current = chosen;
    let id: string;
    if (resume && resumable) {
      id = resumable.id;
      setTurnsBoth(resumable.turns);
      elapsedRef.current = Math.min(resumable.pausedElapsed ?? resumable.speakingSeconds * 2, limitSeconds - 60);
      learner.resumeSession(resumable.id);
      // The same person he was talking with, not a newly drawn one.
      if (isTutor && resumable.tutorVoiceId) setPrefs({ tutorVoiceId: resumable.tutorVoiceId });
    } else {
      // The fresh first line follows today's format. Until it arrives (or if it fails), the
      // surprise conversation has a scripted line in its format; the others keep their own.
      const firstLine = convFormat && surprise ? convFormat.starter(themeFor(scenario.title, surprise.id)) : opener;
      id = learner.startSession(scenarioId, chosen, firstLine, demo, planDay, {
        challenge: challenge?.id,
        format: convFormat?.id,
        topic: surprise?.id,
        tutorVoiceId: isTutor ? prefs.tutorVoiceId : undefined,
      });
      setTurnsBoth([{ role: "tutor", text: firstLine }]);
    }
    sessionRef.current = id;
    // A fresh first line, written while he learns words or warms up. The scripted one is
    // the fallback if it is slow or fails.
    freshOpenerRef.current =
      resume || demo || topic ? null : fetchOpener(chatBody([], { opening: true }), addCost).catch(() => null);
    sessionRef.current = id;
    setSessionId(id);
    setStarting(false);
    const items = resume || demo ? [] : warmupItems(learner.get());
    setWarmup(items);
    // Plan days: meet a few of the week's new words first, then the warm-up, then talk.
    const learn = planWeekInfo && !resume && !demo ? wordsToLearn(learner.get(), planWeekInfo) : [];
    if (learn.length) {
      setLearnWords(learn);
      setPhase("learn");
      return;
    }
    afterLearn(items);
  }

  function afterLearn(items: WarmupItem[]) {
    if (items.length) {
      setWarmup(items);
      setPhase("warmup");
      return;
    }
    void startConversation();
  }

  async function startConversation() {
    primeAudio();
    setPhase("live");
    const fresh = freshOpenerRef.current;
    freshOpenerRef.current = null;
    if (fresh && turnsRef.current.length === 1) {
      setOrb("thinking");
      setOpeningLine(true);
      const text = await Promise.race([fresh, new Promise<null>((r) => setTimeout(() => r(null), 2500))]);
      setOpeningLine(false);
      if (endedRef.current || pausedRef.current) return;
      if (text && turnsRef.current.length === 1 && sessionRef.current) {
        setTurnsBoth([{ role: "tutor", text }]);
        learner.replaceOpener(sessionRef.current, text);
      }
    }
    const last = turnsRef.current.at(-1);
    if (last?.role === "tutor") ensureQueue().speak(last.text);
    else void requestTutorRef.current();
  }

  // Helpers --------------------------------------------------------------------------------

  const lastTutor = [...turns].reverse().find((t) => t.role === "tutor")?.text ?? "";
  const lastLearner = [...turns].reverse().find((t) => t.role === "learner" && t.input !== "stuck")?.text ?? "";
  const demoDone =
    demo && turns.at(-1)?.role === "tutor" && turns.filter((t) => t.role === "learner").length >= DEMO_TURNS;
  // Help is there while the tutor talks too; it only waits while a reply is being thought up.
  const busy = orb === "thinking" || checking;
  /** Stop the voice for something he asked for, without the microphone opening by itself. */
  const hush = () => {
    holdRef.current = true;
    interrupt();
    holdRef.current = false;
  };

  async function replay(rate: number) {
    if (!lastTutor || busy) return;
    hush();
    await stopListening();
    learner.noteHelp(sessionRef.current, "replay");
    // The rate goes with the sentence: the device voice reads it only after an await.
    ensureQueue().speak(lastTutor, rate);
  }

  async function runAssist(kind: "hint" | "better" | "simplify") {
    setHelper({
      kind: "loading",
      title: kind === "hint" ? "Finding ideas…" : kind === "better" ? "Rephrasing…" : "Simplifying…",
    });
    learner.noteHelp(sessionRef.current, kind);
    try {
      if (kind === "hint") {
        const r = await assist({ mode: "hint", history: turnsRef.current, task: scenario.task });
        addCost(usageCostUsd(r.model, r.usage));
        setHelper({ kind: "hint", ideas: r.ideas });
      } else if (kind === "better") {
        const r = await assist({ mode: "better", text: lastLearner });
        addCost(usageCostUsd(r.model, r.usage));
        setHelper({ kind: "better", original: lastLearner, better: r.better, why: r.why_en, whyHe: r.why_he });
      } else {
        const r = await assist({ mode: "simplify", text: lastTutor });
        addCost(usageCostUsd(r.model, r.usage));
        setHelper({ kind: "simplify", simple: r.simple, hebrew: r.hebrew });
      }
    } catch (err) {
      const k = err instanceof ApiError ? err.kind : "provider";
      setHelper({ kind: "error", message: API_ERROR_TEXT[k] });
    }
  }

  async function onStuck() {
    if (busy) return;
    if (mode === "voice") {
      hush();
      setStuckNext(true);
      await startListening("he-IL");
    } else {
      setStuckNext((v) => !v);
    }
  }

  /** Barge-in: talking or typing while the other side speaks cuts the audio short. */
  function interrupt() {
    if (orb !== "speaking") return;
    if (pendingRef.current) mutedRef.current = true;
    queueRef.current?.stop();
  }

  async function onMic() {
    if (orb === "thinking" || checking || endedRef.current) return;
    if (orb === "speaking") {
      hush();
      await startListening();
      return;
    }
    if (orb === "listening") {
      const stuck = stuckListenRef.current;
      // A recorded answer is written down when it ends: wait for its words first.
      const listener = listenerRef.current;
      await listener?.flush();
      // Hands-free already sent those words as they came in; the turn has moved on.
      if (handsFree && listener?.transcribesAfter) return;
      const heard = takeHeard();
      if (handsFree && heard.text) {
        // Hands-free: a tap sends right away instead of waiting for the silence.
        await submitLearner(heard.text, heard.seconds, stuck ? "stuck" : "voice");
        return;
      }
      await stopListening();
      setOrb("idle");
      if (!heard.text) {
        setStuckNext(false);
        setError((e) => e ?? { message: SPEECH_ERROR_TEXT.no_speech });
        return;
      }
      // Tap mode: it goes straight out (Edit takes it back), or waits for a check if he chose that.
      if (prefs.checkBeforeSend) setReview({ ...heard, stuck });
      else await submitLearner(heard.text, heard.seconds, stuck ? "stuck" : "voice");
      return;
    }
    await startListening();
  }

  function sendTyped(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || orb === "thinking") return;
    interrupt();
    setDraft("");
    void submitLearner(text, stuckNext ? 0 : typedSeconds(text), stuckNext ? "stuck" : "text");
  }

  async function switchMode() {
    const next = mode === "voice" ? "quiet" : "voice";
    if (next === "voice") {
      try {
        await ensureMicrophone();
      } catch {
        setError({ message: SPEECH_ERROR_TEXT.mic_denied });
        return;
      }
    } else {
      await stopListening();
      if (!busy) setOrb("idle");
    }
    setReview(null);
    setMode(next);
    modeRef.current = next;
    if (next === "voice" && !busy && handsFree) void startListening();
  }

  // Render ---------------------------------------------------------------------------------

  if (phase === "intro") {
    return (
      <Intro
        scenario={scenario}
        voice={voice}
        isTutor={isTutor}
        onSwapVoice={isTutor && prefs.voiceMode === "mix" && prefs.voiceMix.length > 1 ? swapVoice : undefined}
        mode={mode}
        onMode={setMode}
        onStart={() => void begin(false)}
        onResume={resumable ? () => void begin(true) : undefined}
        blockedReason={blockedReason}
        starting={starting}
        warmupCount={hydrated ? warmupItems(state).length : 0}
        topic={topic}
        challenge={challenge}
        onSwapChallenge={swapChallenge}
        format={convFormat}
        onSwapFormat={swapFormat}
        surpriseTopic={surprise}
        onSwapTopic={swapTopic}
        hebrewHelp={prefs.hebrewHelp}
      />
    );
  }

  if (phase === "learn" && planWeekInfo) {
    return (
      <LearnWords
        words={learnWords}
        week={planWeekInfo.week}
        mode={mode}
        onDone={() => afterLearn(warmup.filter((i) => !learnWords.some((w) => w.text === i.id)))}
      />
    );
  }

  if (phase === "warmup" && sessionId) {
    return (
      <Warmup
        items={warmup}
        mode={mode}
        sessionId={sessionId}
        hebrewHelp={prefs.hebrewHelp}
        onDone={() => void startConversation()}
      />
    );
  }

  const minutes = Math.floor(elapsed / 60);
  const seconds = String(elapsed % 60).padStart(2, "0");
  const effectiveLimit = limitSeconds + extraSeconds;
  const openEnded = !Number.isFinite(effectiveLimit);
  const progress = openEnded ? 1 : Math.min(1, elapsed / effectiveLimit);
  const timeUp = !openEnded && elapsed >= effectiveLimit;
  const hasSpoken = turns.some((t) => t.role === "learner");
  const plannedMinutes = Math.round(limitSeconds / 60);
  /** No more questions about time: the conversation runs until he taps Finish. */
  function keepTalking() {
    setExtraSeconds(Infinity);
    setConfirmEnd(false);
    if (!wrapped) return;
    setWrapped(false);
    wrapSentRef.current = false;
    if (mode === "voice" && handsFree) void startListening();
  }
  const lastIsVoice = [...turns].reverse().find((t) => t.role === "learner")?.input !== "text";
  const canEdit = hasSpoken && mode === "voice" && lastIsVoice && !review && !demo && !wrapped && orb !== "listening";
  function openSheet(show: (open: boolean) => void) {
    sheetRef.current = true;
    show(true);
    if (mode === "voice" && handsFree && orb === "listening") void stopListening().then(() => setOrb("idle"));
  }
  function closeSheet() {
    sheetRef.current = false;
    setConfirmEnd(false);
    setHelpOpen(false);
    if (mode === "voice" && handsFree && orb === "idle" && !wrapped && !demoDone) void startListening();
  }
  const fromHelp = (action: () => void) => () => {
    closeSheet();
    action();
  };

  return (
    <div className="mx-auto flex h-dvh max-w-xl flex-col">
      <header className="flex items-center gap-3 border-b border-line px-4 pb-3 pt-4">
        <Orb state={orb} size={32} showLabel={false} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-extrabold">
            {speakerName}
            {demo && <span className="ml-2 rounded-md bg-xp/20 px-1.5 py-0.5 text-xs font-black text-xp">Demo</span>}
          </p>
          <p className="text-xs text-dim">
            <span className="tabular-nums" aria-label="Elapsed time">
              {minutes}:{seconds}
            </span>
            {!openEnded && ` of ${plannedMinutes} min`}
          </p>
        </div>
        {!demo && (
          <button
            type="button"
            onClick={() => void pause()}
            className="btn-3d btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm"
          >
            <Pause className="size-4" aria-hidden /> Pause
          </button>
        )}
        <button
          type="button"
          onClick={() => (hasSpoken ? openSheet(setConfirmEnd) : void finish())}
          className="btn-3d btn-ghost px-3 py-2 text-sm"
        >
          Finish
        </button>
      </header>
      <div className="h-0.5 bg-elev-2" aria-hidden>
        <div className="h-full bg-accent transition-[width] duration-1000" style={{ width: `${progress * 100}%` }} />
      </div>

      {confirmEnd && (
        <Sheet
          title="Finish this conversation?"
          detail={`You've talked for ${minutes}:${seconds}. Your summary covers everything so far.`}
          onClose={closeSheet}
        >
          <button type="button" onClick={() => void finish()} className="btn-3d btn-go w-full py-3.5">
            Finish and see summary
          </button>
          <button type="button" onClick={closeSheet} className="btn-3d btn-ghost w-full py-3.5">
            Keep talking
          </button>
          {!demo && (
            <button
              type="button"
              onClick={() => void leaveForLater()}
              className="w-full py-3 text-sm font-extrabold text-accent"
            >
              Pause and come back later
            </button>
          )}
        </Sheet>
      )}

      {helpOpen && (
        <Sheet title="Help" onClose={closeSheet}>
          <HelpRow
            icon={Snail}
            label="Say it slower"
            detail="Hear the last line again at an easier pace"
            onClick={fromHelp(() => void replay(0.75))}
            disabled={!lastTutor}
          />
          <HelpRow
            icon={MessageCircleQuestion}
            label="What did they say?"
            detail="The last line in simpler words, with Hebrew one tap away"
            onClick={fromHelp(() => void runAssist("simplify"))}
            disabled={!lastTutor}
          />
          <HelpRow
            icon={Lightbulb}
            label="Give me a hint"
            detail="A few ways to start your answer"
            onClick={fromHelp(() => void runAssist("hint"))}
          />
          <HelpRow
            icon={Sparkles}
            label="Say it better"
            detail="Your last sentence, the way a native speaker says it"
            onClick={fromHelp(() => void runAssist("better"))}
            disabled={!lastLearner}
          />
          <HelpRow
            icon={hideText ? CaptionsOff : Captions}
            label={hideText ? "Show their text" : "Hide their text"}
            detail="Hide it to practice listening"
            onClick={fromHelp(() => setHideText((v) => !v))}
          />
        </Sheet>
      )}

      {paused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="paused-title"
          className="fixed inset-0 z-50 grid place-items-center bg-bg px-6"
        >
          <div className="w-full max-w-sm space-y-4 text-center">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-accent/15 text-accent">
              <Pause className="size-8" aria-hidden />
            </span>
            <h2 id="paused-title" className="text-2xl font-black">
              Paused
            </h2>
            <p className="text-sm text-dim">
              Saved at {minutes}:{seconds}. If you leave, it waits for you on Home until tomorrow.
            </p>
            <button
              type="button"
              onClick={resume}
              className="btn-3d btn-go flex w-full items-center justify-center gap-2 py-3.5 text-lg"
            >
              <Play className="size-5" aria-hidden /> Continue
            </button>
            <Link href="/" className="btn-3d btn-ghost block w-full py-3 text-sm">
              Continue later
            </Link>
            {hasSpoken && (
              <button
                type="button"
                onClick={() => void finish()}
                className="w-full py-2 text-sm font-extrabold text-accent"
              >
                Finish and see summary
              </button>
            )}
          </div>
        </div>
      )}

      {!scenario.hidden && <MissionBar task={scenario.task} phrases={scenario.phrases} />}

      <main className="flex-1 overflow-y-auto px-4 py-3">
        <Transcript
          turns={openingLine ? [] : turns}
          onEditLast={canEdit ? () => void editLast() : undefined}
          speakerName={speakerName}
          pendingTutor={pendingTutor}
          partial={partial}
          hideTutorText={hideText}
          thinking={orb === "thinking"}
        />
      </main>

      {error && (
        <div
          role="alert"
          className="mx-4 mb-2 flex items-center gap-3 rounded-xl bg-bad/10 p-3 text-sm font-bold text-bad"
        >
          <span className="flex-1">{error.message}</span>
          {error.retry && (
            <button type="button" onClick={error.retry} className="btn-3d btn-ghost px-3 py-1.5 text-xs">
              Retry
            </button>
          )}
          {error.message.includes("setup") && (
            <Link href="/setup" className="font-extrabold text-accent">
              Setup
            </Link>
          )}
          {!demo && error.message === API_ERROR_TEXT.not_configured && (
            <Link href={`/session/${scenarioId}?demo=1`} className="font-extrabold text-accent">
              Try the demo
            </Link>
          )}
        </div>
      )}

      {helper && <HelperPanel state={helper} hebrewHelp={prefs.hebrewHelp} onClose={() => setHelper(null)} />}

      {!wrapped && !demoDone && (
        <div className="flex gap-2 px-4 pb-3" role="toolbar" aria-label="Conversation help">
          <Chip
            icon={LifeBuoy}
            label={stuckNext ? "Say it in Hebrew…" : "I'm stuck"}
            onClick={() => void onStuck()}
            active={stuckNext}
            disabled={busy}
          />
          <Chip
            icon={Repeat}
            label="Repeat"
            onClick={() => void replay(rateRef.current)}
            disabled={busy || !lastTutor}
          />
          <Chip icon={Ellipsis} label="More help" onClick={() => openSheet(setHelpOpen)} disabled={busy} />
        </div>
      )}

      {timeUp && !wrapped && !demo && (
        <div
          role="group"
          aria-label="Planned time is up"
          className="mx-4 mb-3 space-y-3 rounded-xl border border-accent/50 bg-accent-soft p-3"
        >
          <p className="text-sm">
            <span className="font-extrabold">That&apos;s your {plannedMinutes} minutes.</span> Finish here, or stay as
            long as you like.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void finish()} className="btn-3d btn-go py-2.5 text-sm">
              See my summary
            </button>
            <button type="button" onClick={keepTalking} className="btn-3d btn-ghost py-2.5 text-sm">
              Keep talking
            </button>
          </div>
        </div>
      )}

      <footer className="border-t border-line px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {demoDone ? (
          // The scripted tutor has wrapped up: lead to the sample report instead of more of the same.
          <button type="button" onClick={() => void finish()} className="btn-3d btn-go w-full py-4 text-lg">
            See the sample report
          </button>
        ) : wrapped ? (
          <div className="space-y-2">
            <button type="button" onClick={() => void finish()} className="btn-3d btn-go w-full py-3.5">
              See my summary
            </button>
            <button type="button" onClick={keepTalking} className="btn-3d btn-ghost w-full py-3">
              Keep talking
            </button>
          </div>
        ) : mode === "voice" && review ? (
          <div className="space-y-2" role="group" aria-label="Check before sending">
            <label htmlFor="heard" className="text-xs font-extrabold text-dim">
              {review.stuck ? "Heard (Hebrew). Fix anything, then send." : "Heard. Fix anything, then send."}
            </label>
            <textarea
              id="heard"
              value={review.text}
              onChange={(e) => setReview({ ...review, text: e.target.value })}
              dir={review.stuck ? "rtl" : "auto"}
              lang={review.stuck ? "he" : "en"}
              rows={2}
              className="max-h-32 w-full resize-none rounded-xl border border-line bg-elev-2 px-3 py-2.5 font-bold outline-none focus:border-accent"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void startListening(review.stuck ? "he-IL" : "en-US")}
                className="btn-3d btn-ghost flex flex-1 items-center justify-center gap-1.5 px-3 py-3 text-sm"
              >
                <RotateCcw className="size-4" aria-hidden />
                Redo
              </button>
              <button
                type="button"
                onClick={() =>
                  void startListening(review.stuck ? "he-IL" : "en-US", { text: review.text, seconds: review.seconds })
                }
                className="btn-3d btn-ghost flex flex-1 items-center justify-center gap-1.5 px-3 py-3 text-sm"
              >
                <Mic className="size-4" aria-hidden />
                Keep talking
              </button>
              <button
                type="button"
                onClick={() => void submitLearner(review.text, review.seconds, review.stuck ? "stuck" : "voice")}
                disabled={!review.text.trim()}
                className="btn-3d btn-go flex flex-1 items-center justify-center gap-1.5 px-3 py-3 text-sm disabled:opacity-50"
              >
                <Send className="size-4" aria-hidden />
                Send
              </button>
            </div>
          </div>
        ) : mode === "voice" ? (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void switchMode()}
              className="flex flex-col items-center gap-1 text-[11px] font-extrabold text-dim"
            >
              <span className="grid size-11 place-items-center rounded-xl border border-line bg-elev">
                <Keyboard className="size-5" aria-hidden />
              </span>
              Type
            </button>
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={() => void onMic()}
                disabled={orb === "thinking" || checking}
                aria-label={orb === "listening" ? (handsFree ? "Send now" : "Done talking") : "Start talking"}
                className={clsx(
                  "btn-3d grid size-20 place-items-center rounded-full disabled:opacity-60",
                  orb === "listening" ? "btn-pop" : "btn-go",
                )}
              >
                {orb === "listening" && !handsFree ? (
                  <Square className="size-7" fill="currentColor" />
                ) : orb === "listening" ? (
                  <Send className="size-8" />
                ) : (
                  <Mic className="size-8" />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPrefs({ micMode: handsFree ? "tap" : "handsfree" })}
              aria-pressed={handsFree}
              className="flex flex-col items-center gap-1 text-[11px] font-extrabold text-dim"
            >
              <span
                className={clsx(
                  "grid size-11 place-items-center rounded-xl border",
                  handsFree ? "border-accent bg-accent-soft text-accent" : "border-line bg-elev",
                )}
              >
                <Mic className="size-5" aria-hidden />
              </span>
              {handsFree ? "Hands-free" : "Tap to talk"}
            </button>
          </div>
        ) : (
          <form onSubmit={sendTyped} className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => void switchMode()}
              aria-label="Switch to speaking"
              className="grid size-12 shrink-0 place-items-center rounded-xl border border-line bg-elev text-dim"
            >
              <Mic className="size-5" />
            </button>
            <label htmlFor="typed" className="sr-only">
              {stuckNext ? "Write it in Hebrew" : "Your reply"}
            </label>
            <textarea
              id="typed"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) sendTyped(e);
              }}
              dir={stuckNext ? "rtl" : "auto"}
              lang={stuckNext ? "he" : "en"}
              rows={1}
              placeholder={stuckNext ? "כתוב בעברית מה רצית להגיד" : "Type your reply…"}
              className="max-h-32 min-h-12 flex-1 resize-none rounded-xl border border-line bg-elev-2 px-3 py-3 outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={orb === "thinking" || !draft.trim()}
              aria-label="Send"
              className="btn-3d btn-go grid size-12 shrink-0 place-items-center disabled:opacity-50"
            >
              <Send className="size-5" />
            </button>
          </form>
        )}
        <p className="mt-3 text-center text-sm text-dim" aria-live="polite">
          {wrapped || demoDone
            ? ""
            : checking
              ? "Writing down what you said…"
              : orb === "listening"
                ? micPaused
                  ? "The microphone paused. Tap to send what you said."
                  : stuckNext
                    ? handsFree
                      ? "Say it in Hebrew. It sends after a short silence."
                      : "Say it in Hebrew, then tap stop."
                    : handsFree
                      ? "Listening. It sends after a short silence, or tap to send now."
                      : "Listening. Take your time, then tap when you're done."
                : orb === "thinking"
                  ? `${speakerName} is thinking…`
                  : orb === "speaking"
                    ? `${speakerName} is talking. Tap the mic to jump in.`
                    : mode === "voice"
                      ? review
                        ? "Nothing is sent until you tap Send."
                        : "Tap the mic to talk."
                      : "Quiet mode: type, and listen to the reply."}
        </p>
      </footer>
    </div>
  );
}

function Chip({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon?: typeof Mic;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        "btn-3d flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50",
        active ? "btn-accent" : "btn-ghost",
      )}
    >
      {Icon && <Icon className="size-4" aria-hidden />}
      {label}
    </button>
  );
}

function HelpRow({
  icon: Icon,
  label,
  detail,
  onClick,
  disabled,
}: {
  icon: typeof Mic;
  label: string;
  detail: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left hover:bg-elev-2 disabled:opacity-50"
    >
      <Icon className="size-5 shrink-0 text-accent" aria-hidden />
      <span>
        <span className="block font-extrabold">{label}</span>
        <span className="block text-sm text-dim">{detail}</span>
      </span>
    </button>
  );
}
