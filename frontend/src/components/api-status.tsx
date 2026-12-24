"use client";

import { useEffect, useState } from "react";
import { getHealth } from "@/lib/api";

type Status = { state: "checking" } | { state: "online"; version: string } | { state: "offline" };

const POLL_INTERVAL_MS = 15_000;

/** Shows whether the backend API is reachable. */
export function ApiStatus() {
  const [status, setStatus] = useState<Status>({ state: "checking" });

  useEffect(() => {
    let controller = new AbortController();

    async function check() {
      controller.abort();
      controller = new AbortController();
      try {
        const health = await getHealth(controller.signal);
        setStatus({ state: "online", version: health.version });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setStatus({ state: "offline" });
        }
      }
    }

    void check();
    const timer = setInterval(check, POLL_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);

  const label =
    status.state === "online"
      ? `API online, v${status.version}`
      : status.state === "offline"
        ? "API offline"
        : "Checking API…";

  return (
    <span
      role="status"
      className={`ml-auto text-sm ${status.state === "offline" ? "font-strong text-warning" : ""}`}
    >
      {label}
    </span>
  );
}
