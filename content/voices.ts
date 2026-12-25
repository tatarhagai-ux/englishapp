/**
 * Azure neural voices offered in the app. Tutor candidates are the warm, clear voices Hagai
 * picks from on first run; the rest give roleplay characters a range of accents, which is
 * also listening practice (most apps ship a single tutor voice, a common complaint).
 */

export type Accent = "American" | "British" | "Australian" | "Indian";
export type Gender = "female" | "male";

export interface Voice {
  id: string;
  /** Azure voice name. */
  azureName: string;
  /** The closest Kokoro voice (American and British only, so other accents are approximate). */
  kokoro: string;
  locale: string;
  displayName: string;
  gender: Gender;
  accent: Accent;
  vibe: string;
  tutorCandidate: boolean;
}

export const VOICES: readonly Voice[] = [
  {
    id: "ava",
    azureName: "en-US-AvaMultilingualNeural",
    kokoro: "af_heart",
    locale: "en-US",
    displayName: "Ava",
    gender: "female",
    accent: "American",
    vibe: "Warm and expressive",
    tutorCandidate: true,
  },
  {
    id: "andrew",
    azureName: "en-US-AndrewMultilingualNeural",
    kokoro: "am_michael",
    locale: "en-US",
    displayName: "Andrew",
    gender: "male",
    accent: "American",
    vibe: "Calm and confident",
    tutorCandidate: true,
  },
  {
    id: "emma",
    azureName: "en-US-EmmaMultilingualNeural",
    kokoro: "af_bella",
    locale: "en-US",
    displayName: "Emma",
    gender: "female",
    accent: "American",
    vibe: "Bright and friendly",
    tutorCandidate: true,
  },
  {
    id: "brian",
    azureName: "en-US-BrianMultilingualNeural",
    kokoro: "am_puck",
    locale: "en-US",
    displayName: "Brian",
    gender: "male",
    accent: "American",
    vibe: "Easygoing and casual",
    tutorCandidate: true,
  },
  {
    id: "jenny",
    azureName: "en-US-JennyNeural",
    kokoro: "af_sarah",
    locale: "en-US",
    displayName: "Jenny",
    gender: "female",
    accent: "American",
    vibe: "Clear and steady",
    tutorCandidate: true,
  },
  {
    id: "guy",
    azureName: "en-US-GuyNeural",
    kokoro: "am_fenrir",
    locale: "en-US",
    displayName: "Guy",
    gender: "male",
    accent: "American",
    vibe: "Upbeat and direct",
    tutorCandidate: true,
  },
  {
    id: "sonia",
    azureName: "en-GB-SoniaNeural",
    kokoro: "bf_emma",
    locale: "en-GB",
    displayName: "Sonia",
    gender: "female",
    accent: "British",
    vibe: "Polished and articulate",
    tutorCandidate: true,
  },
  {
    id: "ryan",
    azureName: "en-GB-RyanNeural",
    kokoro: "bm_george",
    locale: "en-GB",
    displayName: "Ryan",
    gender: "male",
    accent: "British",
    vibe: "Relaxed and witty",
    tutorCandidate: true,
  },
  {
    id: "aria",
    azureName: "en-US-AriaNeural",
    kokoro: "af_nova",
    locale: "en-US",
    displayName: "Aria",
    gender: "female",
    accent: "American",
    vibe: "Confident and lively",
    tutorCandidate: true,
  },
  {
    id: "michelle",
    azureName: "en-US-MichelleNeural",
    kokoro: "af_aoede",
    locale: "en-US",
    displayName: "Michelle",
    gender: "female",
    accent: "American",
    vibe: "Soft and relaxed",
    tutorCandidate: true,
  },
  {
    id: "libby",
    azureName: "en-GB-LibbyNeural",
    kokoro: "bf_alice",
    locale: "en-GB",
    displayName: "Libby",
    gender: "female",
    accent: "British",
    vibe: "Light and cheerful",
    tutorCandidate: true,
  },
  {
    id: "eric",
    azureName: "en-US-EricNeural",
    kokoro: "am_eric",
    locale: "en-US",
    displayName: "Eric",
    gender: "male",
    accent: "American",
    vibe: "Low and steady",
    tutorCandidate: true,
  },
  {
    id: "thomas",
    azureName: "en-GB-ThomasNeural",
    kokoro: "bm_daniel",
    locale: "en-GB",
    displayName: "Thomas",
    gender: "male",
    accent: "British",
    vibe: "Crisp and friendly",
    tutorCandidate: true,
  },
  {
    id: "natasha",
    azureName: "en-AU-NatashaNeural",
    kokoro: "bf_isabella",
    locale: "en-AU",
    displayName: "Natasha",
    gender: "female",
    accent: "Australian",
    vibe: "Sunny and quick",
    tutorCandidate: false,
  },
  {
    id: "william",
    azureName: "en-AU-WilliamNeural",
    kokoro: "bm_lewis",
    locale: "en-AU",
    displayName: "William",
    gender: "male",
    accent: "Australian",
    vibe: "Laid-back",
    tutorCandidate: false,
  },
  {
    id: "neerja",
    azureName: "en-IN-NeerjaNeural",
    kokoro: "af_kore",
    locale: "en-IN",
    displayName: "Neerja",
    gender: "female",
    accent: "Indian",
    vibe: "Professional",
    tutorCandidate: false,
  },
  {
    id: "prabhat",
    azureName: "en-IN-PrabhatNeural",
    kokoro: "am_onyx",
    locale: "en-IN",
    displayName: "Prabhat",
    gender: "male",
    accent: "Indian",
    vibe: "Measured and kind",
    tutorCandidate: false,
  },
];

export const DEFAULT_TUTOR_VOICE_ID = "ava";

export function voiceById(id: string): Voice | undefined {
  return VOICES.find((v) => v.id === id);
}

/** A short line that shows off how a voice handles natural, slightly fast speech. */
export function sampleLine(voice: Voice): string {
  return `Hey, I'm ${voice.displayName}. I'd love to help you get more comfortable speaking English. So, how's your day going so far?`;
}

export const TUTOR_VOICES: readonly Voice[] = VOICES.filter((v) => v.tutorCandidate);

/** The mix to start from: every tutor voice of the same gender as the one he uses now. */
export function defaultMix(voiceId: string): string[] {
  const gender = voiceById(voiceId)?.gender ?? "female";
  return TUTOR_VOICES.filter((v) => v.gender === gender).map((v) => v.id);
}

/** A voice for the next conversation, from his mix and different from the last one. */
export function drawVoice(mix: readonly string[], last: string, random: () => number = Math.random): string {
  const pool = TUTOR_VOICES.filter((v) => mix.includes(v.id)).map((v) => v.id);
  const others = pool.filter((id) => id !== last);
  const from = others.length ? others : pool;
  return from[Math.floor(random() * from.length)] ?? last;
}
