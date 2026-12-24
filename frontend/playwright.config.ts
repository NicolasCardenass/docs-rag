import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests run the real API, with the offline mock providers and an empty index, and a
 * production build of the web app, on their own ports so that a development setup can stay up.
 */
export const API = "http://localhost:4810";
export const WEB = "http://localhost:4811";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB,
    trace: "retain-on-failure",
    // Use a preinstalled Chromium when provided (e.g. CHROMIUM_PATH=/usr/bin/chromium).
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "uv run uvicorn docs_rag.main:app --port 4810",
      cwd: "../backend",
      url: `${API}/health`,
      env: {
        DOCS_RAG_DATA_DIR: "../frontend/test-results/api-data",
        DOCS_RAG_CORS_ORIGINS: JSON.stringify([WEB]),
        DOCS_RAG_EMBEDDING_PROVIDER: "mock",
        DOCS_RAG_LLM_PROVIDER: "mock",
      },
    },
    {
      // The address of the API is fixed at build time.
      command: "npm run build && npm run start -- --port 4811",
      url: WEB,
      timeout: 180_000,
      env: { NEXT_PUBLIC_API_URL: API },
    },
  ],
});
