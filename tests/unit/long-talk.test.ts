import { describe, expect, it } from "vitest";
import { chatRequest, TURN_MAX_CHARS, type Turn } from "@/lib/conversation/types";
import { trimForReport } from "@/lib/conversation/trim";
import { assistRequest } from "@/lib/prompts/assist";

const talk = (turns: number, chars = 40): Turn[] =>
  Array.from({ length: turns }, (_, i) => ({ role: i % 2 ? "learner" : "tutor", text: `${i} `.padEnd(chars, "a") }));

describe("a conversation with no time limit", () => {
  it("is accepted after hundreds of turns, and a very long answer is cut, not refused", () => {
    expect(chatRequest.safeParse({ scenarioId: "x", history: talk(400) }).success).toBe(true);
    const long = chatRequest.parse({ scenarioId: "x", history: [{ role: "learner", text: "a".repeat(20_000) }] });
    expect(long.history[0].text).toHaveLength(TURN_MAX_CHARS);
  });

  it("still gets hints, from the latest turns", () => {
    const req = assistRequest.parse({ mode: "hint", history: talk(100), task: "t" });
    expect(req.mode === "hint" && req.history.length).toBe(40);
    expect(req.mode === "hint" && req.history.at(-1)!.text.startsWith("99")).toBe(true);
    expect(assistRequest.safeParse({ mode: "better", text: "a".repeat(5000) }).success).toBe(true);
  });

  it("reports on the newest part when it is huge, starting with a question", () => {
    expect(trimForReport(talk(100))).toHaveLength(100);
    const kept = trimForReport(talk(100, 1000), 10_500);
    expect(kept[0].role).toBe("tutor");
    expect(kept.at(-1)!.text.startsWith("99")).toBe(true);
    expect(kept.length).toBe(10);
    // One answer longer than everything allowed is still reported on.
    expect(trimForReport([{ role: "learner", text: "a".repeat(100) }], 10)).toHaveLength(1);
  });
});
