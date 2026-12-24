import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { API } from "../playwright.config";

const CORPUS = path.join(__dirname, "../../backend/eval/corpus");

export const CITED = "Why is voltage stepped up for long-distance transmission?";
export const CITED_TWICE = "What reduces hallucinations and what losses do transformers have?";
export const UNANSWERED = "Who won the 1998 World Cup?";

/** Leave only these three documents of the evaluation corpus in the index. */
export async function resetDocuments(request: APIRequestContext) {
  const documents = (await (await request.get(`${API}/documents`)).json()) as { id: string }[];
  for (const { id } of documents) await request.delete(`${API}/documents/${id}`);
  for (const name of ["rag-overview.md", "power-transformers.md", "solar-power.md"]) {
    const file = { name, mimeType: "text/markdown", buffer: await readFile(`${CORPUS}/${name}`) };
    const response = await request.post(`${API}/documents`, { multipart: { file } });
    expect(response.status(), name).toBe(201);
  }
}

export async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Delete solar-power.md" })).toBeVisible();
}

export async function ask(page: Page, question: string) {
  await page.getByLabel("Question").fill(question);
  await page.keyboard.press("Enter");
}

/** Make the next answers this text, citing these passages, as a real model could write it. */
export async function replyWith(page: Page, answer: string, passages: string[]) {
  const sources = passages.map((text, index) => ({
    number: index + 1,
    document_id: "1",
    filename: "notes.md",
    page: 1,
    text,
  }));
  const cited = sources.map(({ number }) => number).filter((n) => answer.includes(`[${n}]`));
  const event = (name: string, data: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  await page.route(`${API}/chat/stream`, (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: event("sources", sources) + event("done", { answer, cited, model: "test" }),
    }),
  );
}
