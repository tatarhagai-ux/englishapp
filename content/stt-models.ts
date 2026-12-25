/**
 * Speech models. For learning, the one that matters writes down what he really said: it
 * copes with an accent and doesn't fix his grammar on the way. ElevenLabs Scribe v2 is the
 * default: verbatim by default, and the lowest error rate on second-language English in the
 * RW-Voice-EQ benchmark (arXiv 2607.14846). Whisper is known to tidy learners' mistakes.
 * About $0.0037 a minute of his own speech. He can compare them on his voice in Settings.
 */
export const STT_MODELS = [
  { id: "elevenlabs/scribe-v2", label: "ElevenLabs Scribe" },
  { id: "openai/whisper-large-v3", label: "Whisper Large" },
  { id: "deepgram/nova-3", label: "Deepgram Nova 3" },
  { id: "openai/whisper-1", label: "Whisper 1" },
] as const;

export type SttModelId = (typeof STT_MODELS)[number]["id"];
export const STT_MODEL_IDS = STT_MODELS.map((m) => m.id) as [SttModelId, ...SttModelId[]];
export const DEFAULT_STT_MODEL: SttModelId = "elevenlabs/scribe-v2";
/** Tried in order when the chosen one is refused (renamed, or not served right now). */
export const FALLBACK_STT_MODELS: readonly SttModelId[] = ["openai/whisper-large-v3", "openai/whisper-1"];

/**
 * Sentences with mistakes on purpose. A model that quietly fixes them would hide his real
 * mistakes from the tutor and the report, so "word for word" is what counts here.
 */
export const STT_TEST_SENTENCES = [
  "Yesterday I go to the office and I buy new phone for my mother.",
  "I study for this exam since two weeks and it have many hard question.",
  "My friend he work in hi-tech, and he say me the interview was very hardly.",
];
