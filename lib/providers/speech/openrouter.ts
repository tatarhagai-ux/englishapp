import "server-only";
import { env, NotConfiguredError } from "@/lib/env";
import { ProviderError } from "../errors";

/**
 * The tutor's voice through OpenRouter's speech endpoint, on the same key as the chat.
 * Kokoro is the default: natural enough for conversation and about a dollar per million
 * characters, so a month of daily practice costs cents. TTS_MODEL can swap it for another
 * model that accepts the same voice names, or together with TTS_VOICE for one that doesn't.
 */
const ENDPOINT = "https://openrouter.ai/api/v1/audio/speech";
export const DEFAULT_TTS_MODEL = "hexgrad/kokoro-82m";
const TIMEOUT_MS = 12_000;

/** Estimates (USD per million characters): the endpoint returns audio, not a price. */
const USD_PER_MILLION_CHARS: Record<string, number> = { [DEFAULT_TTS_MODEL]: 0.99 };
const FALLBACK_USD_PER_MILLION = 15;

export function ttsConfigured(): boolean {
  return Boolean(env.OPENROUTER_API_KEY);
}

export function estimateTtsUsd(model: string, chars: number): number {
  return (chars * (USD_PER_MILLION_CHARS[model] ?? FALLBACK_USD_PER_MILLION)) / 1_000_000;
}

export async function synthesizeOnOpenRouter(input: {
  text: string;
  /** A Kokoro voice name (content/voices.ts). */
  voice: string;
  rate?: number;
  signal?: AbortSignal;
}): Promise<{ audio: ArrayBuffer; contentType: string; costUsd: number }> {
  if (!env.OPENROUTER_API_KEY) throw new NotConfiguredError("OpenRouter");
  const model = env.TTS_MODEL ?? DEFAULT_TTS_MODEL;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    signal: input.signal ? AbortSignal.any([input.signal, timeout]) : timeout,
    headers: {
      Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "X-Title": "Speakwise",
    },
    body: JSON.stringify({
      model,
      input: input.text,
      voice: env.TTS_VOICE ?? input.voice,
      response_format: "mp3",
      speed: input.rate ?? 1,
    }),
  }).catch((err: unknown) => {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    throw new ProviderError("openrouter", timedOut ? 504 : 502, timedOut ? "speech timed out" : "network error");
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new ProviderError("openrouter", res.status, detail || res.statusText);
  }
  const contentType = res.headers.get("content-type") ?? "audio/mpeg";
  const audio = await res.arrayBuffer();
  // An error can come back as a 200 with JSON; that must not be played as sound.
  if (!audio.byteLength || contentType.includes("json")) {
    throw new ProviderError("openrouter", 502, "no audio in the reply");
  }
  return { audio, contentType, costUsd: estimateTtsUsd(model, input.text.length) };
}
