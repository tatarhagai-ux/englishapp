import { describe, expect, it } from "vitest";
import { defaultMix, drawVoice, voiceById } from "@/content/voices";

describe("drawing the tutor's voice", () => {
  it("starts from every voice of the gender he uses now", () => {
    const mix = defaultMix("sonia");
    expect(mix.length).toBeGreaterThan(3);
    expect(mix.every((id) => voiceById(id)?.gender === "female")).toBe(true);
    expect(defaultMix("ryan").every((id) => voiceById(id)?.gender === "male")).toBe(true);
  });

  it("only draws from the mix, and never the last one again", () => {
    const mix = ["ava", "emma", "sonia"];
    for (let r = 0; r < 1; r += 0.05) {
      const id = drawVoice(mix, "emma", () => r);
      expect(["ava", "sonia"]).toContain(id);
    }
  });

  it("copes with a mix of one, and with an empty or unknown one", () => {
    expect(drawVoice(["ryan"], "ryan")).toBe("ryan");
    expect(drawVoice([], "ava")).toBe("ava");
    expect(drawVoice(["nobody"], "ava")).toBe("ava");
  });
});
