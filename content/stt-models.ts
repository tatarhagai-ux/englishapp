/**
 * Speech models he can compare on his own voice (Settings) and choose from. The full Whisper
 * is the default: more careful than the Turbo version, and still a fraction of a cent for a
 * whole conversation. Prices are estimates; the real cost comes back with each request.
 */
export const STT_MODELS = [
  { id: "openai/whisper-large-v3", label: "Whisper Large" },
  { id: "openai/whisper-large-v3-turbo", label: "Whisper Turbo" },
  { id: "openai/whisper-1", label: "Whisper 1" },
  { id: "deepgram/nova-3", label: "Deepgram Nova 3" },
] as const;

export type SttModelId = (typeof STT_MODELS)[number]["id"];
export const STT_MODEL_IDS = STT_MODELS.map((m) => m.id) as [SttModelId, ...SttModelId[]];
export const DEFAULT_STT_MODEL: SttModelId = "openai/whisper-large-v3";
/** Used when the chosen one is refused (renamed, or not served right now). */
export const FALLBACK_STT_MODEL: SttModelId = "openai/whisper-1";

/**
 * Sentences with mistakes on purpose. A model that quietly fixes them would hide his real
 * mistakes from the tutor and the report, so "word for word" is what counts here.
 */
export const STT_TEST_SENTENCES = [
  "Yesterday I go to the office and I buy new phone for my mother.",
  "I study for this exam since two weeks and it have many hard question.",
  "My friend he work in hi-tech, and he say me the interview was very hardly.",
];
