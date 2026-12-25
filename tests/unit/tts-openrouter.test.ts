import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const fetchMock = vi.fn();
const wav = (type = "audio/mpeg") => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": type } });

async function load() {
  vi.resetModules();
  return import("@/lib/providers/speech/openrouter");
}

describe("the tutor's voice on OpenRouter", () => {
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "sk-or-test-1234567890");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("asks for the voice and speed, and estimates the cost from the length", async () => {
    fetchMock.mockResolvedValue(wav());
    const { synthesizeOnOpenRouter, DEFAULT_TTS_MODEL } = await load();
    const out = await synthesizeOnOpenRouter({ text: "x".repeat(1000), voice: "af_heart", rate: 0.9 });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      model: DEFAULT_TTS_MODEL,
      voice: "af_heart",
      speed: 0.9,
    });
    expect(out.audio.byteLength).toBe(3);
    expect(out.costUsd).toBeCloseTo(0.00099, 6);
  });

  it("treats a refusal, or JSON instead of sound, as a failure so the phone's voice takes over", async () => {
    const { synthesizeOnOpenRouter } = await load();
    fetchMock.mockResolvedValue(new Response("no such model", { status: 404 }));
    await expect(synthesizeOnOpenRouter({ text: "Hi", voice: "af_heart" })).rejects.toMatchObject({ status: 404 });
    fetchMock.mockResolvedValue(wav("application/json"));
    await expect(synthesizeOnOpenRouter({ text: "Hi", voice: "af_heart" })).rejects.toMatchObject({ status: 502 });
  });
});
