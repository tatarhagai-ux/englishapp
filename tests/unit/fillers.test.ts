import { describe, expect, it } from "vitest";
import { dropFillers } from "@/lib/text/fillers";

describe("hesitations in a drill", () => {
  it("are not counted as words", () => {
    expect(dropFillers("Um, I must go.")).toBe("I must go.");
    expect(dropFillers("I must, uh, go. Hmm")).toBe("I must, go.");
    expect(dropFillers("Umm... uh.")).toBe("");
  });
  it("real words that look alike stay", () => {
    expect(dropFillers("Her umbrella is under the hummus.")).toBe("Her umbrella is under the hummus.");
  });
});
