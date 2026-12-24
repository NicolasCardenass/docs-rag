"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Source } from "@/lib/api";
import { isQuote, markQuotes, splitAnswer } from "@/lib/citations";
import { plural } from "@/lib/format";
import { Chevron } from "./chevron";

export type Turn = {
  id: string;
  question: string;
  answer: string;
  sources: Source[];
  cited: number[];
  status: "streaming" | "done" | "error" | "stopped";
  error?: string;
};

/**
 * A question and its answer. The line on the left joins the answer to the passages it cites:
 * solid when there are any, dashed when the finished answer cites none. Passages that were
 * retrieved but not cited stay off the line, folded and named for what they are.
 */
export function TurnView({ turn }: { turn: Turn }) {
  const [openSource, setOpenSource] = useState<number | null>(null);
  const turnRef = useRef<HTMLElement>(null);
  const followed = useRef<HTMLButtonElement>(null);
  const id = useId();

  const parts = splitAnswer(turn.answer, new Set(turn.sources.map((source) => source.number)));
  const claims = parts.filter((part) => part.type === "claim");
  // The server confirms the citations at the end; until then, the ones already written count.
  const citedNumbers =
    turn.status === "done" ? turn.cited : claims.flatMap((claim) => claim.citations);
  const cited = turn.sources.filter((source) => citedNumbers.includes(source.number));
  const others = turn.sources.filter((source) => !citedNumbers.includes(source.number));
  const declined = turn.status === "done" && cited.length === 0;

  const sourceId = (number: number) => `${id}-source-${number}`;

  /** From a citation to its passage: open it and move the focus there. */
  function follow(number: number, citation: HTMLButtonElement) {
    if (openSource === number) return setOpenSource(null);
    followed.current = citation;
    flushSync(() => setOpenSource(number));
    const source = document.getElementById(sourceId(number));
    source?.scrollIntoView({ block: "nearest" });
    source?.querySelector("button")?.focus({ preventScroll: true });
  }

  /** And back: to the citation that was followed, or to the first one of that passage. */
  function goBack(number: number) {
    const selector = `[aria-controls="${sourceId(number)}"]`;
    const citation = followed.current?.matches(selector)
      ? followed.current
      : turnRef.current?.querySelector<HTMLButtonElement>(selector);
    citation?.focus();
  }

  const row = (source: Source) => (
    <SourceRow
      key={source.number}
      id={sourceId(source.number)}
      source={source}
      claims={claims.filter((c) => c.citations.includes(source.number)).map((c) => c.text)}
      cited={citedNumbers.includes(source.number)}
      open={openSource === source.number}
      onToggle={() => setOpenSource(openSource === source.number ? null : source.number)}
      onBack={() => goBack(source.number)}
    />
  );

  return (
    <article ref={turnRef} className="turn">
      <h2 className="max-w-text font-strong text-lg wrap-anywhere whitespace-pre-wrap">
        {turn.question}
      </h2>

      <div
        className="answer"
        data-line={
          turn.status === "error"
            ? "error"
            : cited.length > 0
              ? "cited"
              : declined
                ? "declined"
                : undefined
        }
      >
        <div
          className="max-w-text wrap-anywhere"
          aria-live="polite"
          aria-busy={turn.status === "streaming"}
        >
          {parts.map((part, index) =>
            part.type === "text" ? (
              <span key={index} className="whitespace-pre-wrap">
                {part.text}
              </span>
            ) : (
              <Claim
                key={index}
                id={`${id}-claim-${index}`}
                text={part.text}
                citations={part.citations.map((number, position) => {
                  const source = turn.sources.find((source) => source.number === number);
                  if (!source) {
                    return (
                      <span key={position} className="ml-1.5 inline-block">
                        [{number}]
                      </span>
                    );
                  }
                  return (
                    <button
                      key={position}
                      type="button"
                      onClick={(event) => follow(number, event.currentTarget)}
                      aria-expanded={openSource === number}
                      aria-controls={sourceId(number)}
                      aria-label={`Show source ${number}`}
                      aria-describedby={`${id}-claim-${index}-start ${id}-claim-${index}-end`}
                      data-quotes={isQuote(source.text, part.text) || undefined}
                      className="marker cite"
                    >
                      [{number}]
                    </button>
                  );
                })}
              />
            ),
          )}
          {turn.status === "streaming" && !turn.answer && (
            <span className="text-muted">
              {turn.sources.length > 0
                ? `Reading ${plural(turn.sources.length, "passage")}…`
                : "Searching your documents…"}
            </span>
          )}
          {turn.status === "stopped" && <span className="text-muted text-sm"> (stopped)</span>}
          {declined && (
            <p className="mt-2">
              <strong className="font-strong">No source.</strong> This answer does not cite any
              passage of your documents.
            </p>
          )}
        </div>

        {turn.status === "error" && (
          <p role="alert" className="text-danger mt-2 wrap-anywhere first:mt-0">
            {turn.error}
          </p>
        )}

        {cited.length > 0 && (
          <ol className="mt-3" aria-label="Sources">
            {cited.map(row)}
          </ol>
        )}
      </div>

      {others.length > 0 && (
        <details className="others">
          <summary>
            {plural(others.length, "passage")} retrieved{turn.status === "done" && ", not cited"}
            <Chevron />
          </summary>
          <p className="max-w-text text-muted text-sm">
            The search returns the closest passages, even when they do not answer the question.
          </p>
          <ol aria-label="Retrieved passages, not cited">{others.map(row)}</ol>
        </details>
      )}
    </article>
  );
}

/**
 * A sentence and its citations. The first one stays on the line of the last word, or of its last
 * letters when it is long, and the others may go to the next line.
 */
function Claim({
  id,
  text,
  citations,
}: {
  id: string;
  text: string;
  citations: React.ReactNode[];
}) {
  const end = Math.max(0, text.search(/\S{1,12}$/));
  return (
    <span className="claim">
      <span id={`${id}-start`} className="claim-text">
        {text.slice(0, end)}
      </span>
      <span className="whitespace-nowrap">
        <span id={`${id}-end`} className="claim-text">
          {text.slice(end)}
        </span>
        {citations[0]}
      </span>
      {citations.slice(1)}
    </span>
  );
}

function SourceRow({
  id,
  source,
  claims,
  cited,
  open,
  onToggle,
  onBack,
}: {
  id: string;
  source: Source;
  claims: string[];
  cited: boolean;
  open: boolean;
  onToggle: () => void;
  onBack: () => void;
}) {
  return (
    <li id={id} className="source" data-cited={cited || undefined}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="source-toggle">
        <span className="marker">[{source.number}]</span>
        <span className="source-name">{source.filename}</span>
        <span className="data text-muted text-sm whitespace-nowrap">p. {source.page}</span>
        {cited && <span className="ml-auto text-sm">cited</span>}
        <Chevron />
      </button>
      {open && (
        <div className="pb-4">
          <p className="passage">
            {markQuotes(source.text, claims).map((part, index) =>
              part.quoted ? <mark key={index}>{part.text}</mark> : part.text,
            )}
          </p>
          {cited && (
            <button type="button" onClick={onBack} className="btn btn-quiet">
              Back to the answer
            </button>
          )}
        </div>
      )}
    </li>
  );
}
