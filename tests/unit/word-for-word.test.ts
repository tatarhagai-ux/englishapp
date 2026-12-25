import { describe, expect, it } from "vitest";
import { wordForWord } from "@/lib/text/word-for-word";

const SAID = "Yesterday I go to the office and I buy new phone for my mother.";

describe("how faithfully a transcript kept his words", () => {
  it("ignores punctuation and case", () => {
    expect(wordForWord(SAID, "yesterday, I go to the office. And I buy new phone for my mother").changed).toBe(0);
    expect(wordForWord("He's in hi-tech", "he’s in hi tech").changed).toBe(0);
  });

  it("marks every grammar fix the model slipped in", () => {
    const r = wordForWord(SAID, "Yesterday I went to the office and I bought a new phone for my mother.");
    expect(r.changed).toBe(3);
    expect(r.words.filter((w) => !w.same).map((w) => w.text)).toEqual(["went", "bought", "a"]);
  });

  it("counts dropped words, and an empty transcript", () => {
    expect(wordForWord("I am here now", "I here now").changed).toBe(1);
    expect(wordForWord("I am here", "")).toEqual({ words: [], changed: 3 });
  });
});
