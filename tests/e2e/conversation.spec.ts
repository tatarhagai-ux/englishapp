import { expect, test, type Page, type Route } from "@playwright/test";

/** Finish asks first, so a stray tap doesn't end the talk. */
async function endEarly(page: Page) {
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: "Finish and see summary" }).click();
}

/** 0.1 s of silent 8 kHz mono WAV, so the audio queue really plays and finishes. */
function silentWav(): Buffer {
  const samples = 800;
  const b = Buffer.alloc(44 + samples);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples, 40);
  b.fill(128, 44);
  return b;
}

const ANALYSIS = {
  corrections: [
    {
      original: "I study for AZ-900 two weeks",
      better: "I've been studying for AZ-900 for two weeks",
      why_en: "Use the present perfect for something that started in the past and is still going.",
      why_he: "משתמשים ב-present perfect לדבר שהתחיל בעבר ועדיין נמשך.",
      error_key: "present_perfect_duration",
      category: "grammar",
      severity: 3,
    },
  ],
  // A mistake key the app doesn't track: a real report once crashed on exactly this (4.11).
  other_errors: [{ error_key: "made_up_key_xyz", original: "I have meeting", better: "I have a meeting" }],
  correct_uses: ["study_for"],
  phrases: [{ text: "Lately I've been…", meaning_en: "Talking about recent activity", meaning_he: "לאחרונה אני…" }],
  task: { completed: true, met: ["Talks about at least one future plan"], feedback_en: "Good plan for next week." },
  praise_en: "You kept the conversation going.",
  best_sentence: "Next week I'm planning to take the practice test.",
  memory: ["He has an AZ-900 exam next month."],
};

/** Fresh learners have warm-up items (placement mistakes); most tests skip straight past them. */
async function startSkippingWarmup(page: Page) {
  await page.getByRole("button", { name: /start/i }).click();
  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function mockApis(page: Page, chatBodies: unknown[]) {
  await page.route("**/api/tts", (route: Route) =>
    route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav() }),
  );
  await page.route("**/api/chat", async (route: Route) => {
    // The fresh first line fails here, so the scripted opener stays (tested on its own below).
    if (route.request().postDataJSON()?.opening) return route.fulfill({ status: 500, body: "{}" });
    chatBodies.push(route.request().postDataJSON());
    const lines = [
      { t: "delta", text: "Oh nice, so you've been studying for two weeks. " },
      { t: "delta", text: "What's the hardest part so far?" },
      { t: "done", model: "deepseek/deepseek-v3.2", usage: { promptTokens: 1000, completionTokens: 30 } },
    ];
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: lines.map((l) => JSON.stringify(l)).join("\n") + "\n",
    });
  });
  // The app asks for the fixes and the teacher's wrap-up as two separate requests. The
  // first wrap-up request fails here, so the "Make the summary" button is tested too.
  let coachCalls = 0;
  await page.route("**/api/analyze", (route: Route) => {
    const only = route.request().postDataJSON()?.only;
    if (only === "coach") {
      coachCalls++;
      if (coachCalls === 1) {
        return route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"analysis_failed"}' });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          coach: { felt_en: "You kept going when it got hard.", homework: { task_en: "Use since twice." } },
          model: "deepseek/deepseek-v3.2",
          usage: { promptTokens: 1500, completionTokens: 300 },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        analysis: ANALYSIS,
        model: "deepseek/deepseek-v3.2",
        usage: { promptTokens: 2000, completionTokens: 400 },
      }),
    });
  });
}

test("a quiet-mode conversation produces a report and updates progress", async ({ page }) => {
  const chatBodies: { history: { role: string; text: string; input?: string }[]; targetKeys: string[] }[] = [];
  await mockApis(page, chatBodies);

  await page.goto("/session/free-your-week");
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await expect(page.getByText("Talk about what you've been doing lately")).toBeVisible();
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);

  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  const box = page.getByLabel("Your reply");
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  await box.fill("I study for AZ-900 two weeks");
  await box.press("Enter");

  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  expect(chatBodies).toHaveLength(1);
  expect(chatBodies[0].history.at(-1)).toMatchObject({
    role: "learner",
    text: "I study for AZ-900 two weeks",
    input: "text",
  });
  expect(chatBodies[0].targetKeys.length).toBeGreaterThan(0);

  // "I'm stuck" in quiet mode: type Hebrew, it goes out marked as stuck.
  await page.getByRole("button", { name: "I'm stuck" }).click();
  const heBox = page.getByLabel("Write it in Hebrew");
  await heBox.fill("אני רוצה לעבור את המבחן בחודש הבא");
  await heBox.press("Enter");
  await expect(page.locator('p[lang="he"]').filter({ hasText: "אני רוצה לעבור" })).toHaveAttribute("dir", "rtl");
  await expect.poll(() => chatBodies.length).toBe(2);
  expect(chatBodies[1].history.at(-1)).toMatchObject({ input: "stuck" });

  // Finish asks first; "Keep talking" goes back to the conversation.
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.getByRole("button", { name: "Keep talking" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);
  await page.getByText("Score, mission, saved phrases and more").click();
  await expect(page.getByText("Mission complete", { exact: true })).toBeVisible();
  await expect(page.getByText("I've been studying for AZ-900 for two weeks")).toBeVisible();
  // This report came without the wrap-up: one tap makes it.
  const summary = page.getByRole("region", { name: "Lesson summary" });
  await summary.getByRole("button", { name: "Make the summary" }).click();
  await expect(summary.getByText("You kept going when it got hard.")).toBeVisible();
  await expect(summary.getByText("Use since twice.")).toBeVisible();
  await page.getByRole("button", { name: "Translate" }).first().click();
  await expect(page.getByText("משתמשים ב-present perfect")).toBeVisible();
  await expect(page.getByRole("link", { name: /Drill this trap from Hebrew: For and since/ })).toHaveAttribute(
    "href",
    "/say/for-and-since",
  );
  await expect(page.getByText("Saved to your phrase bank")).toBeVisible();
  await expect(page.getByText("Your tutor will remember:")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your best sentence" })).toContainText(
    "Next week I'm planning to take the practice test.",
  );
  await expect(page.getByRole("link", { name: /Up next/ })).toBeVisible();
  // Next to it, one alternative and nothing more.
  const more = page.getByRole("region", { name: "Next conversation" });
  await expect(more.getByRole("link")).toHaveCount(2);
  await expect(more.getByRole("link", { name: /Something different/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Session stats" }).or(page.getByLabel("Session stats"))).toContainText(
    "“I'm stuck”",
  );

  await page.getByRole("link", { name: "Done", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: /Last report/ })).toBeVisible();
  // Every lesson stays in one place to go over again.
  await page.getByRole("link", { name: /All your lessons/ }).click();
  await expect(page.getByRole("heading", { name: "Your lessons" })).toBeVisible();
  await page.getByRole("link", { name: /Your week/ }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByText("I've been studying for AZ-900 for two weeks")).toBeVisible();
  await page.goto("/");

  await page.goto("/progress");
  await expect(page.getByRole("heading", { name: "Recent conversations" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Your week/ })).toBeVisible();
  await page.getByText("Levels, checks and all the numbers").click();
  await expect(page.getByText("Phrases saved").locator("..")).toContainText("1");
  const week = page.getByRole("region", { name: "This week" });
  await expect(week).toContainText("Days practiced");
  await expect(week).toContainText("1 / 5");
  await expect(page.getByRole("region", { name: "Speaking checks" })).toContainText("No check yet");

  // Continuity: the fact from the report is listed in settings and sent to the tutor next time.
  await page.goto("/settings");
  const memory = page.getByRole("region", { name: "What your tutor remembers" });
  await expect(memory).toContainText("He has an AZ-900 exam next month.");
  await page.goto("/session/free-ai-tools");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await page.getByLabel("Your reply").fill("I use Claude every day");
  await page.getByLabel("Your reply").press("Enter");
  await expect.poll(() => chatBodies.length).toBe(3);
  expect((chatBodies[2] as unknown as { memory: string[] }).memory).toEqual(["He has an AZ-900 exam next month."]);
});

test("the plan: day 1 from its link, the week's words reach the tutor, the report leads to day 2", async ({ page }) => {
  const chatBodies: { practicePhrases: string[]; targetKeys: string[] }[] = [];
  await mockApis(page, chatBodies);
  await page.goto("/session/free-your-week?plan=w1d1");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  const box = page.getByLabel("Your reply");
  await box.fill("I've been juggling work and studying, my routine is crazy");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(1);
  // The tutor gets this week's words to work in, and the week's focus mistake.
  expect(chatBodies[0].practicePhrases.some((p) => ["routine", "demanding", "flexible", "to juggle"].includes(p))).toBe(
    true,
  );
  expect(chatBodies[0].targetKeys).toContain("present_perfect_duration");

  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);
  await page.getByText("Score, mission, saved phrases and more").click();
  await expect(page.getByRole("heading", { name: "Words of the week" })).toBeVisible();
  await expect(page.getByText("routine", { exact: true })).toBeVisible();
  const upNext = page.getByRole("link", { name: /Up next · Week 1, day 2/ });
  await expect(upNext).toHaveAttribute("href", "/session/plan-w1d2?plan=w1d2");

  // Home now shows day 1 done and offers to keep going.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today's done. Keep going?" })).toBeVisible();
  await expect(page.getByRole("listitem", { name: "Day 1, done" })).toBeVisible();
  await expect(page.getByText("Next: Day 2 of 5 · 10 min · A normal day in your life")).toBeVisible();
  await expect(page.getByText("1 of 60 plan days done", { exact: false })).toBeVisible();

  // The plan's own topic day opens as a tutor conversation.
  await page.goto("/session/plan-w1d2?plan=w1d2");
  await expect(page.getByRole("heading", { name: "A normal day in your life" })).toBeVisible();
});

test("ending before saying anything discards the session", async ({ page }) => {
  await mockApis(page, []);
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/progress");
  await expect(page.getByRole("heading", { name: "Recent conversations" })).toHaveCount(0);
});

test("a chat failure shows a retry that works", async ({ page }) => {
  let fail = true;
  await page.route("**/api/tts", (route) =>
    route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav() }),
  );
  await page.route("**/api/chat", (route) => {
    if (route.request().postDataJSON()?.opening) return route.fulfill({ status: 500, body: "{}" });
    if (fail) {
      fail = false;
      return route.fulfill({ status: 429, contentType: "application/json", body: '{"error":"provider_error"}' });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({ t: "delta", text: "Got it, tell me more?" }) +
        "\n" +
        JSON.stringify({ t: "done", model: "m", usage: null }) +
        "\n",
    });
  });
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  const box = page.getByLabel("Your reply");
  await box.fill("Hello there");
  await box.press("Enter");
  const alert = page.getByRole("alert").filter({ hasText: "busy" });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Got it, tell me more?")).toBeVisible();
});

test("practice library lists every category and opens a scenario", async ({ page }) => {
  await page.goto("/practice");
  await expect(page.getByText(/Free practice/)).toBeVisible();
  await page.getByRole("button", { name: "How it works" }).click();
  await expect(page.getByText(/Numbered ones go from easier to harder/)).toBeVisible();
  // One clear suggestion at the top, with a way to see another.
  const suggested = page.getByRole("region", { name: "Suggested for you" });
  await expect(suggested.getByRole("link", { name: /Start/ })).toBeVisible();
  const firstIdea = await suggested.locator("p").nth(1).textContent();
  await suggested.getByRole("button", { name: "Something else" }).click();
  await expect(suggested.locator("p").nth(1)).not.toHaveText(firstIdea ?? "");
  const goals = page.getByRole("tablist", { name: "Goals" });
  for (const g of ["Job interview", "At work", "Life abroad", "Everyday talk"]) {
    await expect(goals.getByRole("tab", { name: new RegExp(g) })).toBeVisible();
  }
  // Interview is first, in order, ending with the full mock; the first step is marked next.
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("link").first()).toContainText("Tell me about yourself");
  await expect(panel.getByRole("link").first()).toContainText("Next");
  // The next few are listed; the rest is one tap away.
  await expect(panel.getByRole("link", { name: /Full mock interview/ })).toHaveCount(0);
  await panel.getByRole("button", { name: /Show all \d+ conversations/ }).click();
  await expect(panel.getByRole("link").last()).toContainText("Full mock interview");
  // Everyday talk joins free talk and world topics.
  await goals.getByRole("tab", { name: /Everyday talk/ }).click();
  await expect(panel).toHaveAccessibleName("Everyday talk");
  await panel.getByRole("button", { name: /Show all 13 conversations/ }).click();
  await expect(panel.getByRole("link", { name: /Your week/ })).toBeVisible();
  await expect(panel.getByRole("link", { name: /Will AI take our jobs/ })).toBeVisible();
  // The chosen goal is remembered.
  await goals.getByRole("tab", { name: /Life abroad/ }).click();
  await page.reload();
  await expect(goals.getByRole("tab", { name: /Life abroad/ })).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: /Show all/ }).click();
  await page.getByRole("link", { name: /Problem at the airport/ }).click();
  await expect(page.getByRole("heading", { name: "Problem at the airport" })).toBeVisible();
  await expect(page.getByText("Kate · Australian accent")).toBeVisible();
  await expect(page.getByText(/talking with Kate, a busy/)).toBeVisible();
});

test("warm-up: recall the correct sentence by typing, then the conversation starts", async ({ page }) => {
  await mockApis(page, []);
  // The first conversation goes straight in: nothing to review yet.
  await page.goto("/session/work-standup");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: "Start conversation" }).click();
  await page.getByLabel("Your reply").fill("Yesterday I finished the report");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);

  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  // Up to three items, now that there is a conversation to review.
  await page.getByRole("button", { name: /Warm up \(3\) & start/ }).click();

  await expect(page.getByText("Earlier you said:")).toBeVisible();
  await expect(page.getByText("I live in Shoham for ten years.")).toBeVisible();
  // The answer is hidden until he tries.
  await expect(page.getByText("I've been living in Shoham for ten years.")).toHaveCount(0);
  await page.getByLabel("Your answer").fill("I have been living in Shoham for ten years");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correct" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByText("I'm looking forward to meet you.")).toBeVisible();
  await page.getByRole("button", { name: "Show me the answer" }).click();
  await expect(page.getByText("I'm looking forward to meeting you.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  // Skipping the last item goes straight into the conversation.
  await expect(page.getByLabel("Item 3 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();

  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();

  // Those two are scheduled for later; the next visit warms up on the next two mistakes.
  await page.goto("/session/interview-about-you");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: /Warm up \(\d\)/ }).click();
  await expect(page.getByText("An Azure exam that called AZ-900.")).toBeVisible();
});

test("without Azure the tutor speaks with the browser's voice and the conversation flows", async ({ page }) => {
  // A fake speechSynthesis that records what it was asked to say and "finishes" right away.
  await page.addInitScript(() => {
    const said: string[] = [];
    (window as unknown as { __said: string[] }).__said = said;
    const synth = {
      // The real utterance only accepts genuine voice objects, so offer none.
      getVoices: () => [],
      speak(u: SpeechSynthesisUtterance) {
        if (u.text) said.push(u.text);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 20);
      },
      cancel() {},
      addEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth });
  });
  const chatBodies: unknown[] = [];
  await mockApis(page, chatBodies);
  await page.route("**/api/tts", (route: Route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"not_configured"}' }),
  );

  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  await expect.poll(said).toContain("Hey! So, what have you been up to this week?");

  const box = page.getByLabel("Your reply");
  await box.fill("I study for AZ-900 two weeks");
  await box.press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await expect.poll(said).toContain("What's the hardest part so far?");
  await expect(page.getByRole("alert").filter({ hasText: /voice|Azure/i })).toHaveCount(0);

  await box.fill("Remembering all the service names");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(2);
});

test("let me check: pauses don't send, stop shows the words to fix before sending; hands-free waits for silence", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("sw_prefs_v1"))
      localStorage.setItem(
        "sw_prefs_v1",
        JSON.stringify({ accurateSpeech: false, checkBeforeSend: true, revision: 2 }),
      );
  });
  // A fake microphone and browser recognizer the test drives (Azure isn't configured here).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    type Handler = ((e: unknown) => void) | null;
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: Handler = null;
      onerror: Handler = null;
      onend: (() => void) | null = null;
      start() {
        (window as unknown as { __rec: FakeRecognition }).__rec = this;
      }
      stop() {}
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition });
  });
  const chatBodies: { history: { role: string; text: string; input?: string }[] }[] = [];
  await mockApis(page, chatBodies);
  // Waits for the recognizer to start (it first asks Azure, which answers "not configured").
  const say = (text: string) =>
    page
      .waitForFunction(() => "__rec" in window)
      .then(() =>
        page.evaluate((t) => {
          const rec = (window as unknown as { __rec: { onresult: (e: unknown) => void } }).__rec;
          rec.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] });
        }, text),
      );
  const freshListen = () => page.evaluate(() => delete (window as unknown as { __rec?: unknown }).__rec);

  await page.goto("/session/free-your-week");
  await startSkippingWarmup(page);
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tap to talk" })).toBeVisible();

  // Tap mode: pauses between phrases don't send; stop shows everything heard, to fix or add to.
  await freshListen();
  await page.getByRole("button", { name: "Start talking" }).click();
  await say("I study for AZ-900");
  await say("two weeks");
  await page.waitForTimeout(3000);
  expect(chatBodies).toHaveLength(0);
  await page.getByRole("button", { name: "Done talking" }).click();
  const heard = page.getByRole("textbox", { name: /Heard/ });
  await expect(heard).toHaveValue("I study for AZ-900 two weeks");
  expect(chatBodies).toHaveLength(0);
  // Keep talking adds to what's there.
  await freshListen();
  await page.getByRole("button", { name: "Keep talking" }).click();
  await say("already");
  await page.getByRole("button", { name: "Done talking" }).click();
  await expect(heard).toHaveValue("I study for AZ-900 two weeks already");
  await heard.fill("I've been studying for AZ-900 for two weeks");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => chatBodies.length).toBe(1);
  expect(chatBodies[0].history.at(-1)).toMatchObject({
    role: "learner",
    text: "I've been studying for AZ-900 for two weeks",
    input: "voice",
  });

  // A long silence: the browser keeps ending its session. After a few empty rounds the app stops
  // reopening the microphone (each reopening beeps on Android) and shows what was said to check.
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await freshListen();
  await page.getByRole("button", { name: "Start talking" }).click();
  await say("Hello there");
  // Short quiet rounds keep the microphone open (a thinking pause)...
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => (window as unknown as { __rec: { onend: () => void } }).__rec.onend());
  }
  await expect(page.getByRole("textbox", { name: /Heard/ })).toHaveCount(0);
  // ...but after 20 quiet seconds it stops.
  await page.evaluate(() => {
    const later = Date.now() + 25_000;
    Date.now = () => later;
    (window as unknown as { __rec: { onend: () => void } }).__rec.onend();
  });
  await expect(page.getByRole("textbox", { name: /Heard/ })).toHaveValue("Hello there");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => chatBodies.length).toBe(2);
  expect(chatBodies[1].history.at(-1)).toMatchObject({ text: "Hello there" });

  // Hands-free: listening starts by itself and the turn goes out after a real silence.
  await expect(page.getByText("What's the hardest part so far?").last()).toBeVisible();
  await page.getByRole("button", { name: "Tap to talk" }).click();
  await expect(page.getByRole("button", { name: "Hands-free" })).toBeVisible();
  await freshListen();
  await page.getByRole("button", { name: "Start talking" }).click();
  await say("Remembering");
  await say("all the service names");
  await expect.poll(() => chatBodies.length, { timeout: 8000 }).toBe(3);
  expect(chatBodies[2].history.at(-1)).toMatchObject({ text: "Remembering all the service names", input: "voice" });

  // The choice is remembered for the next conversation.
  await page.reload();
  await startSkippingWarmup(page);
  await expect(page.getByRole("button", { name: "Hands-free" })).toBeVisible();
});

test("interview reports show answer structure, and progress shows readiness", async ({ page }) => {
  await page.addInitScript(() => {
    const report = {
      corrections: [],
      other_errors: [],
      correct_uses: [],
      phrases: [],
      task: { completed: true, met: ["States a clear result or lesson"], feedback_en: "Clear story." },
      praise_en: "",
      interview: {
        answers: [
          {
            question: "Tell me about a challenge you handled.",
            direct: true,
            example: true,
            actions: true,
            result: false,
            tip_en: "End with what changed, ideally a number.",
            better_start: "Last year, our main server went down two days before a launch.",
          },
        ],
        readiness: 3,
        note_en: "Close your stories with the outcome.",
      },
    };
    const day = new Date().toISOString().slice(0, 10);
    const state = {
      v: 1,
      errors: {},
      phrases: [],
      spend: {},
      sessions: [
        {
          id: "iv1",
          scenarioId: "interview-star",
          mode: "quiet",
          startedAt: new Date().toISOString(),
          endedAt: new Date().toISOString(),
          day,
          turns: [{ role: "learner", text: "We had a big problem with the server.", input: "text" }],
          speakingSeconds: 120,
          stuckCount: 0,
          fixedAloud: [],
          xp: 20,
          costUsd: 0,
          report,
        },
      ],
    };
    if (!localStorage.getItem("sw_learner_v1")) localStorage.setItem("sw_learner_v1", JSON.stringify(state));
  });

  await page.goto("/report/iv1");
  const card = page.getByRole("region", { name: "Your interview answers" });
  await expect(card).toContainText("3/5");
  await expect(card.getByText("Missing: ")).toHaveCount(1);
  await expect(card).toContainText("Result or lesson");
  await expect(card).toContainText("Strong start: Last year, our main server went down");
  await card.getByRole("button", { name: "What do these four mean?" }).click();
  await expect(card).toContainText("They are hiring you, not your team.");
  await card.getByRole("button", { name: "Translate" }).click();
  await expect(card.getByText(/מגייסים אותך/)).toBeVisible();
  await card.getByRole("button", { name: "Save the strong start to practice" }).click();
  await expect(card.getByLabel("Saved to your phrase bank")).toBeVisible();
  await page.getByText("Score, mission, saved phrases and more").click();
  await expect(page.getByText("States a clear result or lesson")).toBeVisible();

  await page.goto("/progress");
  await page.getByText("Levels, checks and all the numbers").click();
  const ready = page.getByRole("region", { name: "Interview readiness" });
  await expect(ready).toContainText("1 of 6 interview scenarios practiced");
  await expect(ready).toContainText("3/5");
  // One answer isn't enough to call a pattern yet.
  await expect(ready).toContainText("Each interview report checks four things");
});

test("quick review: two minutes on due items without a conversation", async ({ page }) => {
  await mockApis(page, []);
  await page.goto("/review");
  await expect(page.getByText("Nothing is due right now.")).toBeVisible();

  // One real conversation makes the placement mistakes reviewable.
  await page.goto("/session/work-standup");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: "Start conversation" }).click();
  await page.getByLabel("Your reply").fill("Yesterday I finished the report");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);

  await page.goto("/practice");
  await page
    .getByRole("link", { name: /Quick review/ })
    .first()
    .click();
  await page.getByRole("button", { name: /Type it/ }).click();
  await page.getByRole("button", { name: /Review \d items/ }).click();
  await expect(page.getByText("Earlier you said:")).toBeVisible();
  await page.getByLabel("Your answer").fill("I have been living in Shoham for ten years");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correct" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next" })).toBeInViewport();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Done." })).toBeVisible();
});

test("today's challenge shows before starting, and the tutor opens with a fresh line", async ({ page }) => {
  const bodies: { opening?: boolean; challenge?: string; history: unknown[] }[] = [];
  await page.route("**/api/chat", (route: Route) => {
    const body = route.request().postDataJSON();
    bodies.push(body);
    const text = body.opening ? "Hi Hagai! Quick one: what was the best part of your week?" : "Why that part?";
    return route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: JSON.stringify({ t: "delta", text }) + "\n" + JSON.stringify({ t: "done", model: "m", usage: null }) + "\n",
    });
  });
  await page.goto("/session/free-your-week");
  await page.getByText("A challenge and phrases to try").click();
  const card = page.getByRole("region", { name: /Today's challenge/ });
  await expect(card).toBeVisible();
  const first = await card.getByRole("heading").textContent();
  await card.getByRole("button", { name: "Another" }).click();
  await expect(card.getByRole("heading")).not.toHaveText(first ?? "");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await expect(page.getByText("Hi Hagai! Quick one: what was the best part of your week?")).toBeVisible();
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toHaveCount(0);
  await page.getByLabel("Your reply").fill("The weekend with my family");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("Why that part?")).toBeVisible();
  expect(bodies[0]).toMatchObject({ opening: true, history: [] });
  const reply = bodies.find((b) => !b.opening)! as { challenge?: string; move?: string; history: unknown[] };
  expect(reply.challenge).toBeTruthy();
  // The first reply after the opening line is a "share", not another question.
  expect(reply.move).toBe("share");
  expect(reply.history[0]).toMatchObject({
    role: "tutor",
    text: "Hi Hagai! Quick one: what was the best part of your week?",
  });
});

test("demo mode: once the tutor wraps up, a button leads to the sample report", async ({ page }) => {
  await page.goto("/session/free-your-week?demo=1");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: "Start conversation" }).click();
  const box = page.getByLabel("Your reply");
  for (const [i, reply] of ["I study for AZ-900", "Two weeks", "Networking is hard"].entries()) {
    await box.fill(reply);
    await box.press("Enter");
    const next = ["How long have you been doing that?", "What's the hardest part so far?"][i];
    if (next) await expect(page.getByText(next)).toBeVisible();
  }
  await expect(page.getByText(/That was great talking with you/)).toBeVisible();
  await expect(box).toHaveCount(0);
  await page.getByRole("button", { name: "See the sample report" }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByRole("note")).toContainText("Sample report from the demo");
});

test("demo mode: a full conversation and sample report with no keys at all", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Try a demo conversation/ }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: "Start conversation" }).click();
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();

  const box = page.getByLabel("Your reply");
  await box.fill("I study for AZ-900 two weeks");
  await box.press("Enter");
  await expect(page.getByText("How long have you been doing that?")).toBeVisible();
  await box.fill("Two weeks, it's hard but fun");
  await box.press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();

  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByRole("note")).toContainText("Sample report from the demo");
  await expect(page.getByText("I've been living in Shoham for ten years.").first()).toBeVisible();
  // The teacher's wrap-up: a score, what to do now (real links only) and homework.
  const summary = page.getByRole("region", { name: "Lesson summary" });
  await expect(summary.getByLabel(/Score \d+ out of 100/)).toBeVisible();
  await expect(summary.getByText("The one thing to work on")).toBeVisible();
  await expect(summary.getByRole("link", { name: /Say it: / })).toHaveAttribute("href", "/say/for-and-since");
  await expect(summary.getByText("Say three sentences about your week using for or since.")).toBeVisible();

  // It doesn't count: progress still shows no conversations.
  await page.goto("/progress");
  await expect(page.getByRole("heading", { name: "Recent conversations" })).toHaveCount(0);
});

test("the coach: a weekly check-in after 3 days, and the tutor adapts to the answer", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00"));
  await page.addInitScript(() => {
    const report = { corrections: [], other_errors: [], correct_uses: [], phrases: [], task: { completed: true } };
    const session = (id: string, day: string) => ({
      id,
      scenarioId: "free-your-week",
      mode: "voice",
      startedAt: `${day}T15:00:00.000Z`,
      endedAt: `${day}T15:10:00.000Z`,
      day,
      turns: [
        { role: "tutor", text: "How was your day?" },
        { role: "learner", text: "I went to the gym", input: "voice" },
      ],
      speakingSeconds: 300,
      stuckCount: 0,
      fixedAloud: [],
      xp: 20,
      costUsd: 0,
      report,
    });
    const state = {
      v: 1,
      errors: {},
      phrases: [],
      spend: {},
      sessions: [session("c1", "2026-10-25"), session("c2", "2026-10-26"), session("c3", "2026-10-27")],
    };
    if (!localStorage.getItem("sw_learner_v1")) localStorage.setItem("sw_learner_v1", JSON.stringify(state));
  });

  await page.goto("/");
  const ask = page.getByRole("region", { name: "How did this week feel?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Too hard" }).click();
  await expect(page.getByText("Your tutor will slow down and keep it simpler")).toBeVisible();

  // Asked once a week; the tip and the tutor's new pace are on Progress.
  await page.reload();
  await expect(page.getByRole("region", { name: "How did this week feel?" })).toHaveCount(0);
  await page.goto("/progress");
  await page.getByText("Levels, checks and all the numbers").click();
  await expect(page.getByRole("region", { name: "How your tutor adapts" })).toContainText(
    "Simpler and a bit slower, because you said the week felt hard",
  );
  await expect(page.getByRole("region", { name: "How your tutor adapts" })).toContainText("Add one more sentence");
});

test("a conversation cut off midway shows on Home: resume it or get the report", async ({ page }) => {
  await page.addInitScript(() => {
    const now = new Date();
    const state = {
      v: 1,
      errors: {},
      phrases: [],
      spend: {},
      sessions: [
        {
          id: "cut1",
          scenarioId: "free-your-week",
          mode: "quiet",
          startedAt: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
          day: now.toISOString().slice(0, 10),
          turns: [
            { role: "tutor", text: "Hey! So, what have you been up to this week?" },
            { role: "learner", text: "I worked a lot this week.", input: "text" },
            { role: "tutor", text: "What kept you busy?" },
            { role: "learner", text: "Many reports in the office.", input: "text" },
          ],
          speakingSeconds: 40,
          stuckCount: 0,
          fixedAloud: [],
          xp: 0,
          costUsd: 0,
        },
      ],
    };
    if (!localStorage.getItem("sw_learner_v1")) localStorage.setItem("sw_learner_v1", JSON.stringify(state));
  });
  await page.goto("/");
  const card = page.getByRole("region", { name: "Unfinished conversation" });
  await expect(card).toContainText("2 replies");
  await expect(card.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/session/free-your-week");
  await card.getByRole("button", { name: "Get the report" }).click();
  await expect(page).toHaveURL(/\/report\/cut1/);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Unfinished conversation" })).toHaveCount(0);
});

test("pause in the middle: the clock stops, Continue picks up, and later it waits on Home", async ({ page }) => {
  const chatBodies: unknown[] = [];
  await mockApis(page, chatBodies);
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  const box = page.getByLabel("Your reply");
  await box.fill("I worked a lot this week");
  await box.press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();

  await page.getByRole("button", { name: "Pause" }).click();
  const dialog = page.getByRole("dialog", { name: "Paused" });
  await expect(dialog).toBeVisible();
  const clock = await page.getByLabel("Elapsed time").textContent();
  await page.waitForTimeout(2200);
  await expect(page.getByLabel("Elapsed time")).toHaveText(clock ?? "");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toHaveCount(0);
  await box.fill("Reports, mostly");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(2);

  // Something urgent: pause and leave. Home keeps it, and it opens where it stopped.
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("dialog", { name: "Paused" }).getByRole("link", { name: "Continue later" }).click();
  await expect(page).toHaveURL("/");
  const card = page.getByRole("region", { name: "Paused conversation" });
  await expect(card).toContainText("2 replies");
  await card.getByRole("link", { name: "Continue" }).click();
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: "Continue where you left off" }).click();
  await expect(page.getByText("Reports, mostly")).toBeVisible();
});

test("a report that was never made waits on Home and in the lessons list", async ({ page }) => {
  await mockApis(page, []);
  await page.addInitScript(() => {
    const at = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const state = {
      v: 1,
      errors: {},
      phrases: [],
      spend: {},
      sessions: [
        {
          id: "closed1",
          scenarioId: "free-your-week",
          mode: "quiet",
          startedAt: at,
          endedAt: at,
          day: at.slice(0, 10),
          turns: [
            { role: "tutor", text: "Hey! So, what have you been up to this week?" },
            { role: "learner", text: "I study for AZ-900 two weeks", input: "text" },
          ],
          speakingSeconds: 40,
          stuckCount: 0,
          fixedAloud: [],
          xp: 0,
          costUsd: 0,
        },
      ],
    };
    if (!localStorage.getItem("sw_learner_v1")) localStorage.setItem("sw_learner_v1", JSON.stringify(state));
  });
  await page.goto("/reports");
  await expect(page.getByText(/Report not made yet/)).toBeVisible();
  await page.goto("/");
  const card = page.getByRole("region", { name: "Your report isn't ready yet" });
  await card.getByRole("link", { name: "Make it" }).click();
  await expect(page).toHaveURL(/\/report\/closed1/);
  await page.getByText("Score, mission, saved phrases and more").click();
  await expect(page.getByText("Mission complete", { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Your report isn't ready yet" })).toHaveCount(0);
});

test("surprise conversation: a topic and a format, each can be swapped, and the tutor gets both", async ({ page }) => {
  const bodies: { format?: string; topic?: string; opening?: boolean }[] = [];
  await page.route("**/api/chat", (route: Route) => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({ t: "delta", text: "Interesting. Why?" }) +
        "\n" +
        JSON.stringify({ t: "done", model: "m", usage: null }) +
        "\n",
    });
  });
  await page.goto("/session/free-surprise");
  const card = page.getByRole("region", { name: /Today's conversation/ });
  await expect(card).toBeVisible();
  const topic = await card.getByText(/^Topic:/).textContent();
  await card.getByRole("button", { name: "Another topic" }).click();
  await expect(card.getByText(/^Topic:/)).not.toHaveText(topic ?? "");
  const format = await card.getByRole("heading").textContent();
  await card.getByRole("button", { name: "Another format" }).click();
  await expect(card.getByRole("heading")).not.toHaveText(format ?? "");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await page.getByLabel("Your reply").fill("I think phones are a problem");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("Interesting. Why?").last()).toBeVisible();
  const reply = bodies.find((b) => !b.opening)!;
  expect(reply.format).toBeTruthy();
  expect(reply.topic).toBeTruthy();
});

test("the report retries once on its own when the first try fails", async ({ page }) => {
  await mockApis(page, []);
  let calls = 0;
  await page.route("**/api/analyze", (route: Route) => {
    // Only the request for the fixes is counted; the wrap-up is its own request.
    if (route.request().postDataJSON()?.only === "coach") return route.fallback();
    calls++;
    if (calls === 1)
      return route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"analysis_failed"}' });
    return route.fallback();
  });
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await page.getByLabel("Your reply").fill("I study for AZ-900 two weeks");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);
  await page.getByText("Score, mission, saved phrases and more").click();
  await expect(page.getByText("Mission complete", { exact: true })).toBeVisible();
  expect(calls).toBe(2);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("time's up is a question, asked once: keep talking and nothing ends by itself", async ({ page }) => {
  const chatBodies: { wrapUp?: boolean }[] = [];
  await mockApis(page, chatBodies);
  await page.clock.install();
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  const box = page.getByLabel("Your reply");
  await box.fill("I worked a lot this week");
  await box.press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();

  await page.clock.runFor(11 * 60 * 1000);
  const choice = page.getByRole("group", { name: "Planned time is up" });
  await expect(choice).toContainText("That's your 10 minutes.");
  // Answering without choosing is fine too: the tutor just goes on.
  await box.fill("Reports, mostly");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(2);
  expect(chatBodies[1].wrapUp).toBe(false);
  await choice.getByRole("button", { name: "Keep talking" }).click();
  await expect(choice).toHaveCount(0);
  await page.clock.runFor(20 * 60 * 1000);
  await expect(choice).toHaveCount(0);
  await box.fill("One more thing");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(3);
  expect(chatBodies[2].wrapUp).toBe(false);
  await expect(page).toHaveURL(/\/session\//);
});

test("a very long conversation keeps going: the server accepts far more than 80 turns", async ({ request }) => {
  const history = Array.from({ length: 400 }, (_, i) => ({
    role: i % 2 ? "learner" : "tutor",
    text: "word ".repeat(9),
  }));
  // No key here, so "not configured" is the furthest a valid request can get; a refused one is 400.
  const chat = await request.post("/api/chat", { data: { scenarioId: "free-your-week", history } });
  expect(chat.status()).toBe(503);
  const report = await request.post("/api/analyze", { data: { scenarioId: "free-your-week", history, only: "core" } });
  expect(report.status()).toBe(503);
  const longAnswer = [{ role: "learner", text: "word ".repeat(2000) }];
  const long = await request.post("/api/chat", { data: { scenarioId: "free-your-week", history: longAnswer } });
  expect(long.status()).toBe(503);
});

test("time's up: see the summary in one tap", async ({ page }) => {
  await mockApis(page, []);
  await page.clock.install();
  await page.goto("/session/free-your-week");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await page.getByLabel("Your reply").fill("I worked a lot this week");
  await page.getByLabel("Your reply").press("Enter");
  await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
  await page.clock.runFor(11 * 60 * 1000);
  await page.getByRole("group", { name: "Planned time is up" }).getByRole("button", { name: "See my summary" }).click();
  await expect(page).toHaveURL(/\/report\//);
});

test("the level check ends with a choice, not a jump to another screen", async ({ page }) => {
  const chatBodies: { wrapUp?: boolean }[] = [];
  await mockApis(page, chatBodies);
  await page.clock.install();
  await page.goto("/session/placement");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  const box = page.getByLabel("Your reply");
  await expect(box).toBeVisible();
  await page.clock.runFor(16 * 60 * 1000);
  await box.fill("I live near Tel Aviv");
  await box.press("Enter");
  await expect.poll(() => chatBodies.length).toBe(1);
  expect(chatBodies[0].wrapUp).toBe(true);
  await page.clock.runFor(5000);
  await expect(page.getByRole("button", { name: "See my summary" })).toBeVisible();
  await expect(page).toHaveURL(/\/session\//);
  await page.getByRole("button", { name: "Keep talking" }).click();
  await expect(box).toBeVisible();
});

test("plan days start by learning three of the week's words, then the next three", async ({ page }) => {
  await mockApis(page, []);
  await page.goto("/session/free-your-week?plan=w1d1");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: /start/i }).click();
  await expect(page.getByText("Week 1 words · learn")).toBeVisible();
  await expect(page.getByRole("heading", { name: "routine" })).toBeVisible();
  await expect(page.getByText("My morning routine starts with a run.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "demanding" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "flexible" })).toBeVisible();
  await page.getByRole("button", { name: "Start talking" }).click();
  await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();
  await page.getByLabel("Your reply").fill("My routine is busy");
  await page.getByLabel("Your reply").press("Enter");
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);

  // Next plan day: the next words of the week.
  await page.goto("/session/plan-w1d2?plan=w1d2");
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await page.getByRole("button", { name: /start/i }).click();
  await expect(page.getByRole("heading", { name: "to juggle" })).toBeVisible();
});

test("one-minute talk: pick a topic card, the tutor reads it out, a long answer, then a report", async ({ page }) => {
  const chatBodies: { history: { role: string; text: string }[]; scenarioId: string }[] = [];
  await mockApis(page, chatBodies);
  await page.goto("/practice");
  await page.getByRole("link", { name: /One-minute talk/ }).click();
  const card = page.getByRole("region", { name: "Your topic" });
  const first = await card.locator("p").nth(1).textContent();
  await page.getByRole("button", { name: "Another topic" }).click();
  await expect(card.locator("p").nth(1)).not.toHaveText(first!);
  const title = (await card.locator("p").nth(1).textContent())!;
  await page.getByRole("link", { name: /Talk about it/ }).click();

  await expect(page.getByRole("region", { name: "Your topic" })).toContainText(title);
  await page.getByRole("button", { name: /Quiet mode/ }).click();
  await startSkippingWarmup(page);
  await expect(page.getByText(`Your topic: ${title}.`, { exact: false })).toBeVisible();
  await page
    .getByLabel("Your reply")
    .fill("First of all I usually wake up early. Then I go to the office and the busiest part is noon.");
  await page.getByLabel("Your reply").press("Enter");
  await expect.poll(() => chatBodies.length).toBe(1);
  expect(chatBodies[0].scenarioId).toBe("minute-talk");
  expect(chatBodies[0].history[0].text).toContain(title);
  await endEarly(page);
  await expect(page).toHaveURL(/\/report\//);
});

test.describe("accurate recognition in a conversation", () => {
  test("tap mode records the whole answer, writes it down on stop; hands-free sends after a pause", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("sw_prefs_v1", JSON.stringify({ accurateSpeech: true })));
    // A fake microphone that "talks" for about a second each time it's opened.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const dest = ctx.createMediaStreamDestination();
        osc.frequency.value = 220;
        gain.gain.setValueAtTime(0, ctx.currentTime);
        gain.gain.setValueAtTime(0.6, ctx.currentTime + 0.7);
        gain.gain.setValueAtTime(0, ctx.currentTime + 1.8);
        osc.connect(gain).connect(dest);
        osc.start();
        return dest.stream;
      };
    });
    const answers = ["I've been studying for AZ-900 for two weeks", "The hardest part is networking"];
    let posted = 0;
    await page.route("**/api/transcribe", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { available: true } });
      await route.fulfill({ json: { text: answers[posted++] ?? "", costUsd: 0.0003 } });
    });
    const chatBodies: { history: { role: string; text: string; input?: string }[] }[] = [];
    await mockApis(page, chatBodies);

    await page.goto("/session/free-your-week");
    await startSkippingWarmup(page);
    await expect(page.getByText("Hey! So, what have you been up to this week?")).toBeVisible();

    // Tap mode: nothing is sent while he talks and pauses; "done" writes it down and sends it.
    await page.getByRole("button", { name: "Start talking" }).click();
    await page.waitForTimeout(3000);
    expect(posted).toBe(0);
    await page.getByRole("button", { name: "Done talking" }).click();
    await expect.poll(() => chatBodies.length, { timeout: 10_000 }).toBe(1);
    expect(chatBodies[0].history.at(-1)).toMatchObject({ role: "learner", text: answers[0], input: "voice" });

    // Something was heard wrong: Edit takes the answer and the reply to it back.
    await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
    await page.getByRole("button", { name: /Not what you said/ }).click();
    const heard = page.getByRole("textbox", { name: /Heard/ });
    await expect(heard).toHaveValue(answers[0]);
    await expect(page.getByText("What's the hardest part so far?")).toHaveCount(0);
    await heard.fill("I've been studying for three weeks");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect.poll(() => chatBodies.length).toBe(2);
    expect(chatBodies[1].history.filter((t) => t.role === "learner").map((t) => t.text)).toEqual([
      "I've been studying for three weeks",
    ]);

    // Hands-free: the answer goes out by itself once he pauses.
    await expect(page.getByText("What's the hardest part so far?")).toBeVisible();
    await page.getByRole("button", { name: "Tap to talk" }).click();
    await expect(page.getByRole("button", { name: "Hands-free" })).toBeVisible();
    await expect.poll(() => chatBodies.length, { timeout: 15_000 }).toBe(3);
    expect(chatBodies[2].history.at(-1)).toMatchObject({ role: "learner", text: answers[1], input: "voice" });
  });

  /** A fake microphone that "talks" for about a second each time it's opened. */
  async function talkingMic(page: Page, prefs: object) {
    await page.addInitScript((p) => localStorage.setItem("sw_prefs_v1", JSON.stringify({ revision: 3, ...p })), prefs);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const dest = ctx.createMediaStreamDestination();
        gain.gain.setValueAtTime(0, ctx.currentTime);
        gain.gain.setValueAtTime(0.6, ctx.currentTime + 0.7);
        gain.gain.setValueAtTime(0, ctx.currentTime + 1.8);
        osc.connect(gain).connect(dest);
        osc.start();
        return dest.stream;
      };
    });
  }

  test("an answer that couldn't be written down is kept, and Retry sends it", async ({ page }) => {
    await talkingMic(page, {});
    let broken = true;
    await page.route("**/api/transcribe", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { available: true } });
      return broken
        ? route.fulfill({ status: 502, json: { error: "provider_error" } })
        : route.fulfill({ json: { text: "I passed the exam", costUsd: 0.0003 } });
    });
    const chatBodies: { history: { text: string }[] }[] = [];
    await mockApis(page, chatBodies);
    await page.goto("/session/free-your-week");
    await startSkippingWarmup(page);
    await page.getByRole("button", { name: "Start talking" }).click();
    await page.waitForTimeout(2300);
    await page.getByRole("button", { name: "Done talking" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Your answer is recorded" });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(alert).toBeVisible();
    broken = false;
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect.poll(() => chatBodies.length).toBe(1);
    expect(chatBodies[0].history.at(-1)).toMatchObject({ text: "I passed the exam" });
    await expect(alert).toHaveCount(0);
  });

  test("hands-free sends nothing while the Finish sheet is open, and goes on after it", async ({ page }) => {
    await talkingMic(page, { micMode: "handsfree" });
    await page.route("**/api/transcribe", (route) =>
      route.fulfill({
        json: route.request().method() === "GET" ? { available: true } : { text: "Hello there", costUsd: 0 },
      }),
    );
    const chatBodies: unknown[] = [];
    await mockApis(page, chatBodies);
    await page.goto("/session/free-your-week");
    await startSkippingWarmup(page);
    await expect.poll(() => chatBodies.length, { timeout: 15_000 }).toBe(1);
    await page.getByRole("button", { name: "Finish", exact: true }).click();
    await page.waitForTimeout(6000);
    expect(chatBodies.length).toBe(1);
    await page.getByRole("button", { name: "Keep talking" }).click();
    await expect.poll(() => chatBodies.length, { timeout: 15_000 }).toBe(2);
  });
});
