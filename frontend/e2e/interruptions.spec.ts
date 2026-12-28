import { expect, test, type Page, type Route } from "@playwright/test";
import { API } from "../playwright.config";
import { ask } from "./support";

/** Things that happen at the same time or stop halfway. The API is simulated to fix their order. */

const record = (id: string) => ({
  id,
  filename: `${id}.txt`,
  media_type: "text/plain",
  size_bytes: 10,
  pages: 1,
  chunks: 1,
  created_at: "2026-01-01T00:00:00Z",
});

const deleteButton = (page: Page, id: string) =>
  page.getByRole("button", { name: `Delete ${id}.txt` });

/** Choose a file and wait until the page is uploading it. */
async function startUpload(page: Page, id: string) {
  const buffer = Buffer.from("text");
  await page
    .getByLabel("Choose files")
    .setInputFiles([{ name: `${id}.txt`, mimeType: "text/plain", buffer }]);
  await expect(page.getByText(`Indexing ${id}.txt…`)).toBeVisible();
}

test("uploads and deletes that overlap keep the list right", async ({ page }) => {
  const uploads: Route[] = [];
  await page.route(`${API}/documents`, async (route) => {
    if (route.request().method() === "POST") uploads.push(route);
    else await route.fulfill({ json: [record("old")] });
  });
  await page.route(`${API}/documents/old`, (route) => route.fulfill({ status: 204 }));
  await page.goto("/");
  await expect(deleteButton(page, "old")).toBeVisible();

  await startUpload(page, "first");
  await startUpload(page, "second");
  await expect.poll(() => uploads.length).toBe(2);
  await deleteButton(page, "old").click();
  await expect(deleteButton(page, "old")).toHaveCount(0);

  await uploads[0].fulfill({ status: 201, json: record("first") });
  await expect(deleteButton(page, "first")).toBeVisible();
  await uploads[1].fulfill({ status: 201, json: record("second") });
  await expect(deleteButton(page, "second")).toBeVisible();

  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(2);
  await expect(deleteButton(page, "first")).toBeVisible();
});

test("a document uploaded while the list loads stays in it", async ({ page }) => {
  const lists: Route[] = [];
  await page.route(`${API}/documents`, async (route) => {
    if (route.request().method() === "GET") lists.push(route);
    else await route.fulfill({ status: 201, json: record("new") });
  });
  await page.goto("/");
  await expect.poll(() => lists.length).toBe(1);

  const file = { name: "new.txt", mimeType: "text/plain", buffer: Buffer.from("text") };
  await page.getByLabel("Choose files").setInputFiles([file]);
  await expect(deleteButton(page, "new")).toBeVisible();

  await lists[0].fulfill({ json: [record("old")] });
  await expect(deleteButton(page, "old")).toBeVisible();
  await expect(deleteButton(page, "new")).toBeVisible();
});

test("an answer cut short is an error, and another question can be asked", async ({ page }) => {
  await page.route(`${API}/chat/stream`, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'event: sources\ndata: []\n\nevent: token\ndata: {"text": "The first half"}\n\n',
    }),
  );
  await page.goto("/");
  await ask(page, "Why?");

  await expect(page.getByText("The connection closed before the end")).toBeVisible();
  await expect(page.getByText("The first half")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ask" })).toBeVisible();
});
