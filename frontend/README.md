# Docs RAG — frontend

Web interface (Next.js, TypeScript, Tailwind CSS) to upload documents and chat with them through
the [backend API](../backend/README.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/screenshot-dark.png" />
  <img src="../docs/screenshot-light.png" alt="An answer with its citation open: the quoted sentence is underlined in the answer and in the passage" />
</picture>

## Development

Requirements: Node.js 22.13+ (or 24+) and the backend running (by default on `http://localhost:8000`).

```bash
cd frontend
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL if the API is elsewhere
npm install
npm run dev                  # http://localhost:3000
```

| Script                 | Description                    |
| ---------------------- | ------------------------------ |
| `npm run dev`          | Development server             |
| `npm run build`        | Production build               |
| `npm run lint`         | ESLint                         |
| `npm run typecheck`    | TypeScript type-check          |
| `npm run format:check` | Check formatting with Prettier |
| `npm run test:e2e`     | Browser tests                  |

The header shows whether the API is reachable; it polls `GET /health` every 15 seconds.

## Answers and sources

- The line on the left of an answer is solid when it cites a passage, and joins it to its sources.
  It is dashed when the finished answer cites none, which the text "No source" also says.
- A citation opens its passage and moves the focus there; "Back to the answer" returns it.
- The sentence before a citation is looked for, word for word, in the passage. When it is there, it
  is underlined in both places. An answer in the model's own words, or a sentence of one or two
  words, keeps the citation without the underline.
- Passages that were retrieved but not cited stay folded below the answer.

## Styles

Colors, type and spacing are in `src/styles/tokens.css`, and Tailwind only knows those values. The
theme follows the system. Fonts are bundled, so the page makes no requests to other sites.

## Browser tests

```bash
npx playwright install chromium   # once, or set CHROMIUM_PATH to an installed one
npm run test:e2e
```

They need [uv](https://docs.astral.sh/uv/): Playwright starts the real API with the offline mock
providers on port 4810 and a production build of this app on port 4811. `e2e/citations.spec.ts` goes
from a sentence to its source and back with the keyboard; `e2e/a11y.spec.ts` runs axe-core on the
page's states, from loading to errors, in both themes, at desktop and phone sizes;
`e2e/interruptions.spec.ts` overlaps uploads and deletes and cuts an answer short.
