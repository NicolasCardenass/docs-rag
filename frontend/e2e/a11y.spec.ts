import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import axe from "axe-core";
import { API, WEB } from "../playwright.config";
import { ask, CITED, CITED_TWICE, openApp, resetDocuments, UNANSWERED } from "./support";

/**
 * Runs every default axe-core rule, contrast included, on every state of the page, in both themes
 * and on a desktop and a phone, and checks that nothing scrolls sideways or comes from elsewhere.
 */
const themes = {
  light: { colorScheme: "light", ground: "rgb(227, 231, 230)" },
  dark: { colorScheme: "dark", ground: "rgb(14, 42, 51)" },
} as const;

const viewports = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
};

async function check(page: Page, screen: string, ground: string) {
  // Make sure the intended theme is the one being checked.
  await expect(page.locator("html")).toHaveCSS("background-color", ground);

  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const results = await window.axe.run();
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map((node) => `${id}: ${node.html}\n${node.failureSummary}`),
    );
  });
  expect(violations, screen).toEqual([]);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${screen}: sideways scroll`).toBe(0);
}

/** An answer that never ends, to look at the page while it is being written. */
let unfinished: Server;

test.beforeAll(async ({ request }) => {
  await resetDocuments(request);
  const sources = [{ number: 1, document_id: "1", filename: "notes.md", page: 1, text: "Notes." }];
  unfinished = createServer((_, response) => {
    response.writeHead(200, {
      "Access-Control-Allow-Origin": WEB,
      "Content-Type": "text/event-stream",
    });
    response.write(`event: sources\ndata: ${JSON.stringify(sources)}\n\n`);
    response.write(`event: token\ndata: {"text": "The first sentence. [1] The second"}\n\n`);
  });
  await new Promise<void>((resolve) => unfinished.listen(0, resolve));
});

test.afterAll(() => {
  unfinished.closeAllConnections();
  unfinished.close();
});

for (const [theme, { colorScheme, ground }] of Object.entries(themes)) {
  for (const [device, viewport] of Object.entries(viewports)) {
    test.describe(`accessibility, ${theme} theme, ${device}`, () => {
      test.use({ colorScheme, viewport, contextOptions: { reducedMotion: "reduce" } });

      const external: string[] = [];
      test.beforeEach(({ page }) => {
        external.length = 0;
        page.on("request", (request) => {
          const { origin } = new URL(request.url());
          if (origin !== WEB && origin !== API) external.push(request.url());
        });
      });
      test.afterEach(() => expect(external, "requests to other sites").toEqual([]));

      test("documents", async ({ page }) => {
        await page.route(`${API}/documents`, () => {});
        await page.goto("/");
        await expect(page.getByText("Loading documents…")).toBeVisible();
        await check(page, "loading", ground);

        await page.unroute(`${API}/documents`);
        await page.route(`${API}/documents`, (route) => route.fulfill({ json: [] }));
        await page.goto("/");
        await expect(page.getByText("No documents yet.")).toBeVisible();
        await check(page, "no documents", ground);

        await page.unroute(`${API}/documents`);
        await openApp(page);
        const text = (name: string) => ({
          name,
          mimeType: "text/plain",
          buffer: Buffer.from(" "),
        });
        const files = page.getByLabel("Choose files");
        await files.setInputFiles([text("photo.png"), text(`${"blank-".repeat(20)}.txt`)]);
        await expect(page.getByText("Unsupported file type")).toBeVisible();
        await expect(page.getByText("No extractable text")).toBeVisible();
        await check(page, "refused files", ground);

        await page.route(`${API}/documents`, () => {});
        await files.setInputFiles([text(`${"slow-".repeat(20)}.txt`)]);
        await expect(page.getByText("Indexing slow-")).toBeVisible();
        await check(page, "indexing", ground);

        await page.goto("/nowhere");
        await expect(page.getByText("This page could not be found.")).toBeVisible();
        await check(page, "not found", ground);
      });

      test("answers", async ({ page }) => {
        await openApp(page);
        await check(page, "no questions yet", ground);

        await ask(page, UNANSWERED);
        await page.getByText("3 passages retrieved, not cited").click();
        await page.getByRole("button", { name: /^\[1\]/ }).click();
        await check(page, "answer without a source", ground);

        await ask(page, CITED_TWICE);
        const citation = page.getByRole("button", { name: "Show source 2" });
        await citation.focus();
        await check(page, "citation in focus", ground);
        await citation.press("Enter");
        await expect(page.locator("mark")).toBeVisible();
        await check(page, "open source", ground);
      });

      test("unfinished answers and errors", async ({ page }) => {
        await page.route(`${API}/chat/stream`, () => {});
        await openApp(page);
        await ask(page, CITED);
        await expect(page.getByText("Searching your documents…").first()).toBeVisible();
        await check(page, "searching", ground);
        await page.getByRole("button", { name: "Stop" }).click();
        await expect(page.getByText("(stopped)")).toBeVisible();

        await page.unroute(`${API}/chat/stream`);
        const { port } = unfinished.address() as AddressInfo;
        await page.route(`${API}/chat/stream`, (route) =>
          route.continue({ url: `http://localhost:${port}/` }),
        );
        await ask(page, CITED);
        await expect(page.getByText("The second")).toBeVisible();
        await check(page, "answer being written", ground);
        await page.getByRole("button", { name: "Stop" }).click();

        await page.unroute(`${API}/chat/stream`);
        await page.route(`${API}/**`, (route) => route.abort());
        await ask(page, CITED);
        await expect(page.getByRole("alert").filter({ hasText: "API." })).toBeVisible();
        await check(page, "failed answer", ground);

        await page.goto("/");
        await expect(page.getByText("API offline")).toBeVisible();
        await expect(page.getByText("Is the backend running?")).toBeVisible();
        await check(page, "offline", ground);
      });
    });
  }
}

declare global {
  interface Window {
    axe: typeof axe;
  }
}
