"use client";

import { useEffect, useId, useState } from "react";
import {
  ApiError,
  deleteDocument,
  listDocuments,
  uploadDocument,
  type DocumentRecord,
} from "@/lib/api";
import { formatBytes, plural } from "@/lib/format";

const ACCEPTED = ".pdf,.txt,.md,.markdown";

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Could not reach the API. Is the backend running?";
}

type DocumentPanelProps = {
  /** Called whenever the list changes, so other components can react. */
  onDocumentsChange?: (documents: DocumentRecord[]) => void;
};

export function DocumentPanel({ onDocumentsChange }: DocumentPanelProps) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const [uploading, setUploading] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();

  useEffect(() => onDocumentsChange?.(documents), [documents, onDocumentsChange]);

  useEffect(() => {
    const controller = new AbortController();
    listDocuments(controller.signal)
      .then((loaded) => {
        // Keep what was uploaded while the list was loading.
        setDocuments((current) => [
          ...current.filter(({ id }) => !loaded.some((document) => document.id === id)),
          ...loaded,
        ]);
        setStatus("loaded");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(errorText(err));
        setStatus("failed");
      });
    return () => controller.abort();
  }, []);

  async function upload(files: FileList | File[]) {
    setError(null);
    const list = Array.from(files);
    setUploading((current) => [...current, ...list.map((f) => f.name)]);
    const failures: string[] = [];
    // Upload one at a time: indexing is CPU/API bound on the server anyway.
    for (const file of list) {
      try {
        const added = await uploadDocument(file);
        // Another upload or a delete may have changed the list in the meantime.
        setDocuments((current) => [added, ...current]);
      } catch (err) {
        failures.push(`${file.name}: ${errorText(err)}`);
      } finally {
        setUploading((current) => current.filter((name) => name !== file.name));
      }
    }
    if (failures.length) setError(failures.join("\n"));
  }

  async function remove(document: DocumentRecord) {
    setError(null);
    try {
      await deleteDocument(document.id);
      setDocuments((current) => current.filter((d) => d.id !== document.id));
    } catch (err) {
      setError(errorText(err));
    }
  }

  const empty = status === "loaded" && documents.length === 0 && uploading.length === 0;

  return (
    <section
      aria-labelledby="documents-heading"
      className="relative grid grid-cols-[1fr_auto] items-center gap-x-4 pt-3 md:sticky md:top-0 md:max-h-dvh md:grid-cols-1 md:overflow-y-auto md:py-4"
    >
      <h2 id="documents-heading" className="font-strong px-4 md:pb-3">
        Documents
      </h2>

      {/* On phones, where nothing can be dropped, only the button and the formats are left. */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length) void upload(event.dataTransfer.files);
        }}
        data-dragging={dragging || undefined}
        className="drop-area"
      >
        <p className="max-md:hidden">{dragging ? "Release to upload" : "Drop files here or"}</p>
        <label
          htmlFor={inputId}
          className={`btn max-md:col-start-2 max-md:row-span-2 max-md:row-start-1 max-md:mr-4 md:my-2 ${empty ? "btn-fill" : ""}`}
        >
          Choose files
        </label>
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED}
          multiple
          className="sr-only"
          onChange={(event) => {
            if (event.target.files?.length) void upload(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="text-muted text-sm max-md:pl-4">PDF, TXT or Markdown</p>
      </div>

      {error && (
        <p
          role="alert"
          className="message text-danger col-span-full mx-4 mt-4 wrap-anywhere whitespace-pre-line"
        >
          {error}
        </p>
      )}

      <ul
        className="document-list"
        aria-live="polite"
        aria-busy={status === "loading" || undefined}
      >
        {status === "loading" && <li className="document text-muted">Loading documents…</li>}
        {uploading.map((name) => (
          <li key={`uploading-${name}`} className="document text-muted">
            <span className="wrap-anywhere">Indexing {name}…</span>
          </li>
        ))}
        {documents.map((document) => (
          <li key={document.id} className="document">
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-sm" title={document.filename}>
                {document.filename}
              </p>
              <p className="data text-muted text-sm">
                {plural(document.pages, "page")}, {plural(document.chunks, "chunk")},{" "}
                {formatBytes(document.size_bytes)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void remove(document)}
              aria-label={`Delete ${document.filename}`}
              className="btn btn-quiet text-sm"
            >
              Delete
            </button>
          </li>
        ))}
        {empty && <li className="document text-muted">No documents yet.</li>}
      </ul>
    </section>
  );
}
