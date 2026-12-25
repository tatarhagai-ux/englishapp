import "server-only";
import { env, NotConfiguredError } from "@/lib/env";
import { ProviderError } from "@/lib/providers/errors";
import { DEFAULT_STT_MODEL, FALLBACK_STT_MODELS } from "@/content/stt-models";

/**
 * Speech-to-text through OpenRouter's transcription endpoint, on the same key as the chat.
 * The learner's own mistakes have to survive ("I bought new phone"), or the report can't
 * catch them. Which model and why: content/stt-models.ts. STT_MODEL changes the default.
 */
const ENDPOINT = "https://openrouter.ai/api/v1/audio/transcriptions";
const TIMEOUT_MS = 20_000;

export type AudioFormat = "webm" | "ogg" | "m4a" | "wav" | "mp3" | "aac" | "flac";

export function sttConfigured(): boolean {
  return Boolean(env.OPENROUTER_API_KEY);
}

/**
 * Whisper is known to "hear" these on near-silence or noise (it learned them from video
 * subtitles). Said on their own they're almost certainly not the learner. Short real
 * replies ("Thank you.") are left alone: the recorder only sends audio with speech in it.
 */
const PHANTOMS = [
  /^thank(s| you)( so much)? for watching[.!]?$/i,
  /^(please )?(like and )?subscribe[.!]?$/i,
  /^\.+$/,
  /^subtitles? by .*$/i,
];

export function dropPhantom(text: string): string {
  const t = text.trim();
  return PHANTOMS.some((p) => p.test(t)) ? "" : t;
}

/** Scribe notes sounds in brackets, "(laughter)"; they aren't words he said. */
export function dropSoundTags(text: string): string {
  return text
    .replace(/[([](?:[a-z]+(?: [a-z]+){0,3})[)\]]/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

interface TranscribeInput {
  audioBase64: string;
  format: AudioFormat;
  /** English answers, or Hebrew when he's stuck and says it in Hebrew. */
  language?: "en" | "he";
  /** His choice in Settings. */
  model?: string;
  /** Comparing models: report a failure instead of quietly using another model. */
  exact?: boolean;
  signal?: AbortSignal;
}

export async function transcribe(input: TranscribeInput): Promise<{ text: string; costUsd: number }> {
  const first = input.model ?? env.STT_MODEL ?? DEFAULT_STT_MODEL;
  const models = input.exact ? [first] : [first, ...FALLBACK_STT_MODELS.filter((m) => m !== first)];
  for (const [i, model] of models.entries()) {
    try {
      return await transcribeWith(model, input);
    } catch (err) {
      const refused = err instanceof ProviderError && [400, 404, 422, 502, 503].includes(err.status);
      if (!refused || i === models.length - 1 || input.signal?.aborted) throw err;
      // Named in the log, so a default that never works doesn't go unnoticed.
      console.warn(`speech model ${model} refused (${err.status}), trying ${models[i + 1]}`);
    }
  }
  throw new ProviderError("openrouter", 502, "no speech model answered");
}

async function transcribeWith(model: string, input: TranscribeInput): Promise<{ text: string; costUsd: number }> {
  if (!env.OPENROUTER_API_KEY) throw new NotConfiguredError("OpenRouter");
  const signal = input.signal
    ? AbortSignal.any([input.signal, AbortSignal.timeout(TIMEOUT_MS)])
    : AbortSignal.timeout(TIMEOUT_MS);
  const appUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const res = await fetch(ENDPOINT, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "X-Title": "Speakwise",
      ...(appUrl ? { "HTTP-Referer": `https://${appUrl}` } : {}),
    },
    body: JSON.stringify({
      model,
      input_audio: { data: input.audioBase64, format: input.format },
      language: input.language ?? "en",
      temperature: 0,
    }),
  }).catch((err: unknown) => {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new ProviderError("openrouter", timedOut ? 504 : 502, timedOut ? "transcription timed out" : "network error");
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new ProviderError("openrouter", res.status, detail || res.statusText);
  }
  const json = (await res.json()) as { text?: string; usage?: { cost?: number } };
  return { text: dropPhantom(dropSoundTags(json.text ?? "")), costUsd: Number(json.usage?.cost ?? 0) || 0 };
}
