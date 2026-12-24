import { expect, test, type Page } from "@playwright/test";
import { markQuotes, splitAnswer } from "../src/lib/citations";
import { ask, CITED, CITED_TWICE, openApp, replyWith, resetDocuments, UNANSWERED } from "./support";

const SENTENCE =
  "A step-up transformer increases voltage for long-distance transmission, which reduces " +
  "current and therefore resistive losses in the lines.";

test.describe("citations in the browser", () => {
  test.beforeAll(({ request }) => resetDocuments(request));
  test.beforeEach(({ page }) => openApp(page));

  test("the keyboard goes from a sentence to its source and back", async ({ page }) => {
    await ask(page, CITED);
    const citation = page.getByRole("button", { name: "Show source 1" });
    await expect(citation).toHaveAccessibleDescription(SENTENCE);

    await citation.focus();
    await page.keyboard.press("Enter");
    const source = page
      .getByRole("list", { name: "Sources" })
      .getByRole("button", { name: "[1] power-transformers.md p. 1 cited" });
    await expect(source).toBeFocused();
    await expect(source).toBeInViewport({ ratio: 1 });
    await expect(source).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("mark")).toHaveText(SENTENCE);

    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Back to the answer" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(citation).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(citation).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("mark")).toHaveCount(0);
  });

  test("only cited passages are sources", async ({ page }) => {
    await ask(page, CITED_TWICE);
    await expect(page.getByRole("list", { name: "Sources" }).getByRole("listitem")).toHaveCount(2);
    await page.getByText("1 passage retrieved, not cited").click();
    await expect(page.getByRole("button", { name: "[3] solar-power.md p. 1" })).toBeVisible();
  });

  test("an answer without citations has no sources", async ({ page }) => {
    await ask(page, UNANSWERED);
    await expect(page.getByText("No source.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Sources" })).toHaveCount(0);

    await page.getByText("3 passages retrieved, not cited").click();
    const retrieved = page.getByRole("list", { name: "Retrieved passages, not cited" });
    await retrieved.getByRole("button").first().click();
    await expect(retrieved.getByText("At question time")).toBeVisible();
  });
});

test.describe("answers written by a real model", () => {
  test.beforeAll(({ request }) => resetDocuments(request));
  test.beforeEach(({ page }) => openApp(page));

  /** The underlined words of the answer, whichever way its citations are being used. */
  const underlined = (page: Page) =>
    page.locator(".claim").evaluateAll((claims) =>
      claims
        .flatMap((claim) => [...claim.querySelectorAll(".claim-text")])
        .filter((text) => getComputedStyle(text).textDecorationLine === "underline")
        .map((text) => text.textContent)
        .join(""),
    );

  test("only words that are in the passage are underlined", async ({ page }) => {
    await replyWith(
      page,
      "When current doubles, losses become four times larger. [1] " +
        "Losses grow with the square of the current. [1][2]",
      ["Losses grow with the square of\nthe current. More text.", "Something else entirely."],
    );
    await ask(page, "Why?");

    const own = page.getByRole("button", { name: "Show source 1" }).first();
    const quoted = page.getByRole("button", { name: "Show source 1" }).last();
    const sentence = "Losses grow with the square of the current.";
    await own.hover();
    expect(await underlined(page), "pointer on a citation in other words").toBe("");
    await quoted.hover();
    expect(await underlined(page), "pointer on a quote").toBe(sentence);

    await own.click();
    await page.mouse.move(0, 0);
    await expect(page.locator("mark")).toHaveText(sentence);
    expect(await underlined(page), "open passage with one of the sentences").toBe(sentence);

    await page.getByRole("button", { name: "Show source 2" }).click();
    await page.mouse.move(0, 0);
    await expect(page.getByText("Something else entirely.")).toBeVisible();
    await expect(page.locator("mark")).toHaveCount(0);
    expect(await underlined(page), "open passage without the sentence").toBe("");
  });

  for (const width of [320, 390, 1280]) {
    test(`citations on consecutive lines have their own area, ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await replyWith(page, "Oil [1]\nGas [2]\nAir [3]", ["Oil.", "Gas.", "Air."]);
      await ask(page, "What cools it?");
      await expect(page.getByRole("button", { name: /^Show source/ })).toHaveCount(3);

      const owners = await page.locator(".cite").evaluateAll((citations) =>
        citations.map((citation) => {
          const { left, top, width, height } = citation.getBoundingClientRect();
          return [0.05, 0.25, 0.5, 0.75, 0.95].map(
            (part) => document.elementFromPoint(left + width / 2, top + height * part)?.textContent,
          );
        }),
      );
      expect(owners).toEqual(["[1]", "[2]", "[3]"].map((label) => Array(5).fill(label)));
    });

    test(`many citations together wrap, ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const all = Array.from({ length: 20 }, (_, index) => `[${index + 1}]`).join("");
      const answer = `Cooling ${all} electroencephalograph ${all} ${"W".repeat(60)} ${all}`;
      await replyWith(page, answer, Array(20).fill("Some text."));
      await ask(page, "What cools it?");
      await expect(page.locator(".cite")).toHaveCount(60);

      const answerBox = await page
        .locator("[aria-live] .claim")
        .first()
        .locator("..")
        .boundingBox();
      const furthest = await page
        .locator(".cite")
        .evaluateAll((citations) =>
          Math.max(...citations.map((citation) => citation.getBoundingClientRect().right)),
        );
      expect(furthest).toBeLessThanOrEqual(answerBox!.x + answerBox!.width);
      const { scrollWidth, clientWidth } = await page.evaluate(() => document.documentElement);
      expect(scrollWidth).toBe(clientWidth);
    });
  }
});

test.describe("splitAnswer", () => {
  const passages = new Set([1, 2]);

  test("takes the last sentence before each citation", () => {
    expect(splitAnswer("Intro. Losses grow [1]. They heat up. [1][2] End", passages)).toEqual([
      { type: "text", text: "Intro. " },
      { type: "claim", text: "Losses grow", citations: [1] },
      { type: "text", text: ". " },
      { type: "claim", text: "They heat up.", citations: [1, 2] },
      { type: "text", text: " End" },
    ]);
  });

  test("leaves unknown citations as text", () => {
    expect(splitAnswer("Losses grow [7].", passages)).toEqual([
      { type: "text", text: "Losses grow [7]." },
    ]);
  });

  test("accepts citations with no words before them", () => {
    expect(splitAnswer("[1] It grows. [2]", passages)).toEqual([
      { type: "claim", text: "", citations: [1] },
      { type: "text", text: " " },
      { type: "claim", text: "It grows.", citations: [2] },
    ]);
  });
});

test.describe("markQuotes", () => {
  test("finds the words across line breaks", () => {
    expect(markQuotes("# Title\n\nLosses grow (a\nlot). End.", ["Losses grow (a lot)."])).toEqual([
      { text: "# Title\n\n", quoted: false },
      { text: "Losses grow (a lot).", quoted: true },
      { text: " End.", quoted: false },
    ]);
  });

  test("joins quotes that overlap and ignores parts of words", () => {
    expect(markQuotes("One two three four five.", ["One two three", "two three four"])).toEqual([
      { text: "One two three four", quoted: true },
      { text: " five.", quoted: false },
    ]);
    expect(markQuotes("Concurrent use is rare.", ["current use is"])).toEqual([
      { text: "Concurrent use is rare.", quoted: false },
    ]);
  });

  test("marks nothing when the answer uses other words", () => {
    expect(markQuotes("Losses grow.", ["The losses are larger."])).toEqual([
      { text: "Losses grow.", quoted: false },
    ]);
  });
});
