/**
 * An answer, cut into plain text and claims. A claim is the sentence right before one or more
 * `[n]` markers: the words that those passages support.
 */
export type AnswerPart =
  { type: "text"; text: string } | { type: "claim"; text: string; citations: number[] };

const MARKERS = /\s*\[\d+\](?:\s*\[\d+\])*/g;
const SENTENCE_BREAK = /[.!?]["')\]]*\s+|\n\s*/g;
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** Index where the last sentence of `text` starts, after any space. */
function lastSentence(text: string): number {
  let start = text.search(/\S/);
  for (const match of text.trimEnd().matchAll(SENTENCE_BREAK)) {
    start = match.index + match[0].length;
  }
  return start;
}

/** Split an answer into text and claims. Markers of passages that don't exist stay in the text. */
export function splitAnswer(answer: string, passages: ReadonlySet<number>): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let last = 0;
  for (const match of answer.matchAll(MARKERS)) {
    const citations = Array.from(match[0].matchAll(/\d+/g), ([digits]) => Number(digits));
    if (!citations.some((number) => passages.has(number))) continue;

    const before = answer.slice(last, match.index);
    const start = HAS_WORDS.test(before) ? lastSentence(before) : before.length;
    if (start > 0) parts.push({ type: "text", text: before.slice(0, start) });
    parts.push({ type: "claim", text: before.slice(start), citations });
    last = match.index + match[0].length;
  }
  if (last < answer.length) parts.push({ type: "text", text: answer.slice(last) });
  return parts;
}

export type PassagePart = { text: string; quoted: boolean };

/** Undo the line breaks of a file wrapped at a fixed width, so that the browser wraps the text. */
function joinLines(text: string): string {
  return text.replace(/(.+)\n(?=(\p{L}))/gu, (match, line: string, next: string) =>
    line.length >= 60 || /\p{Ll}/u.test(next) ? `${line} ` : match,
  );
}

/**
 * Mark the claims that a passage contains word for word, whatever the line breaks. A model may
 * also cite a passage in its own words, and then nothing is marked.
 */
export function markQuotes(passage: string, claims: string[]): PassagePart[] {
  const text = joinLines(passage);

  const ranges: [start: number, end: number][] = [];
  for (const claim of claims) {
    const words = claim.split(/\s+/).filter(Boolean);
    if (words.length < 3) continue; // "Yes." would be found anywhere.
    const pattern = words.map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("\\s+");
    // Whole words only: "current use" is not a quote of "concurrent use".
    const match = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "u").exec(text);
    if (match) ranges.push([match.index, match.index + match[0].length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const parts: PassagePart[] = [];
  let last = 0;
  for (const [start, end] of ranges) {
    if (end <= last) continue; // The same words, cited twice.
    const previous = parts.at(-1);
    if (previous?.quoted && start <= last) {
      previous.text += text.slice(last, end);
    } else {
      if (start > last) parts.push({ text: text.slice(last, start), quoted: false });
      parts.push({ text: text.slice(start, end), quoted: true });
    }
    last = end;
  }
  if (last < text.length) parts.push({ text: text.slice(last), quoted: false });
  return parts;
}

/** Whether a passage contains a claim word for word, that is, whether `markQuotes` marks it. */
export function isQuote(passage: string, claim: string): boolean {
  return markQuotes(passage, [claim]).some((part) => part.quoted);
}
