"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError, streamChat } from "@/lib/api";
import { TurnView, type Turn } from "./turn";

type ChatProps = {
  hasDocuments: boolean;
};

export function Chat({ hasDocuments }: ChatProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const controllerRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const hintId = useId();
  const busy = turns.at(-1)?.status === "streaming";

  useEffect(() => {
    if (turns.length > 0) endRef.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function patch(id: string, change: (turn: Turn) => Partial<Turn>) {
    setTurns((current) => current.map((t) => (t.id === id ? { ...t, ...change(t) } : t)));
  }

  async function ask(text: string) {
    const id = crypto.randomUUID();
    const controller = new AbortController();
    controllerRef.current = controller;
    setTurns((current) => [
      ...current,
      { id, question: text, answer: "", sources: [], cited: [], status: "streaming" },
    ]);
    try {
      for await (const event of streamChat({ question: text }, controller.signal)) {
        if (event.type === "sources") patch(id, () => ({ sources: event.sources }));
        else if (event.type === "token") patch(id, (t) => ({ answer: t.answer + event.text }));
        else if (event.type === "done")
          patch(id, () => ({ answer: event.answer, cited: event.cited, status: "done" }));
        else patch(id, () => ({ status: "error", error: event.detail }));
      }
      // The connection can close before the server says that the answer is complete.
      patch(id, (t) =>
        t.status === "streaming"
          ? { status: "error", error: "The connection closed before the end of the answer." }
          : {},
      );
    } catch (error) {
      if (controller.signal.aborted) patch(id, () => ({ status: "stopped" }));
      else
        patch(id, () => ({
          status: "error",
          error: error instanceof ApiError ? error.message : "Could not reach the API.",
        }));
    }
  }

  function submit() {
    const text = question.trim();
    if (!text || busy) return;
    setQuestion("");
    void ask(text);
  }

  return (
    <section aria-label="Chat" className="bg-surface flex min-w-0 flex-col">
      <div className="flex-1 px-4 md:px-8">
        <div className={turns.length > 0 ? "sr-only" : "max-w-text py-8 md:py-12"}>
          <h1 className="title text-xl md:text-2xl">Chat with your documents</h1>
          <p className="mt-3">
            {hasDocuments
              ? "Ask a question. Answers are grounded on your documents and cite the passages they come from."
              : "Upload a PDF, text or Markdown file, then ask a question about it."}
          </p>
        </div>
        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} />
        ))}
      </div>

      <p role="status" className="sr-only">
        {busy && "Searching your documents…"}
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="border-line bg-surface sticky bottom-0 border-t px-4 py-3 md:px-8 md:py-4"
      >
        <label htmlFor={inputId} className="sr-only">
          Question
        </label>
        <div className="max-w-chat flex items-end gap-2">
          <textarea
            id={inputId}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            rows={2}
            maxLength={2000}
            placeholder="Ask about your documents…"
            aria-describedby={hintId}
            className="field min-w-0 flex-1 resize-y py-2"
          />
          {busy ? (
            <button type="button" onClick={() => controllerRef.current?.abort()} className="btn">
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!question.trim()} className="btn btn-fill">
              Ask
            </button>
          )}
        </div>
        <p id={hintId} className="text-muted mt-2 text-sm max-md:hidden">
          Enter to send, Shift+Enter for a new line
        </p>
      </form>
      {/* After the form, so that the end of the conversation is not left behind it. */}
      <div ref={endRef} />
    </section>
  );
}
