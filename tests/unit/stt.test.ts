import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const fetchMock = vi.fn();
const said = (text: string) => new Response(JSON.stringify({ text, usage: { cost: 0.0001 } }));
const models = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).model);
const audio = { audioBase64: "AAAA", format: "webm" as const };

async function load() {
  vi.resetModules();
  return import("@/lib/providers/stt");
}

describe("choosing the speech model", () => {
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "sk-or-test-1234567890");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses the full Whisper by default, and his own choice when he made one", async () => {
    const { transcribe } = await load();
    fetchMock.mockImplementation(async () => said("I buy new phone"));
    expect((await transcribe(audio)).text).toBe("I buy new phone");
    await transcribe({ ...audio, model: "deepgram/nova-3" });
    expect(models()).toEqual(["openai/whisper-large-v3", "deepgram/nova-3"]);
  });

  it("falls back when a model is refused, but not while comparing", async () => {
    const { transcribe } = await load();
    fetchMock.mockResolvedValueOnce(new Response("no such model", { status: 404 })).mockResolvedValueOnce(said("ok"));
    await transcribe(audio);
    expect(models()).toEqual(["openai/whisper-large-v3", "openai/whisper-1"]);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("no such model", { status: 404 }));
    await expect(transcribe({ ...audio, model: "deepgram/nova-3", exact: true })).rejects.toMatchObject({
      status: 404,
    });
    expect(models()).toEqual(["deepgram/nova-3"]);
  });
});
