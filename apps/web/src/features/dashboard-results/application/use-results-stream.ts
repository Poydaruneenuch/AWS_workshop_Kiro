"use client";

import { useEffect, useRef, useState } from "react";

import { parsePublicResultsView, type PublicResultsView } from "./results.types";

/** Connection phase of the live results stream. */
export type StreamPhase = "connecting" | "live" | "offline";

export interface ResultsStreamState {
  /** Latest known view — seeded from the SSR snapshot, updated by SSE. */
  readonly view: PublicResultsView;
  /** Stream connection phase (degrades to `offline` if EventSource fails). */
  readonly phase: StreamPhase;
  /** Increments each time a fresh snapshot is applied (drives aria-live). */
  readonly updateCount: number;
}

/**
 * Build the browser-facing SSE URL. The browser talks to the same-origin Next
 * proxy (`/api/v1`) which rewrites to the API origin (see next.config.mjs), so
 * an absolute origin is only used when `NEXT_PUBLIC_API_BASE_URL` is set.
 */
function buildStreamUrl(electionId: string): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";
  const normalized = base.replace(/\/$/, "");
  return `${normalized}/dashboard/${encodeURIComponent(electionId)}/stream`;
}

/**
 * Application use-case hook (client): subscribes to the public results SSE
 * stream and keeps the displayed snapshot fresh in real time (US-022.3).
 *
 * Design notes:
 *  - Seeds state with the SSR-fetched `initialView` so first paint needs no JS
 *    and the page is fully usable even if EventSource never connects.
 *  - Listens to BOTH the default `message` event (current behaviour: the global
 *    envelope interceptor collapses named events into `message` frames) AND a
 *    named `results` event, parsing each frame defensively for the inner view.
 *  - Ignores `heartbeat` frames (the parser returns null for them).
 *  - Degrades gracefully: on transport error it flips to `offline` and retains
 *    the last good snapshot rather than throwing.
 *  - No-ops when `EventSource` is unavailable (e.g. SSR / unsupported runtime).
 */
export function useResultsStream(
  electionId: string,
  initialView: PublicResultsView,
): ResultsStreamState {
  const [view, setView] = useState<PublicResultsView>(initialView);
  const [phase, setPhase] = useState<StreamPhase>("connecting");
  const [updateCount, setUpdateCount] = useState(0);
  // Keep the latest seed without re-subscribing when the parent re-renders.
  const initialRef = useRef(initialView);
  initialRef.current = initialView;

  useEffect(() => {
    if (typeof EventSource === "undefined") {
      setPhase("offline");
      return;
    }

    let closed = false;
    const url = buildStreamUrl(electionId);
    let source: EventSource;
    try {
      source = new EventSource(url);
    } catch {
      setPhase("offline");
      return;
    }

    const apply = (raw: unknown): void => {
      const next = parsePublicResultsView(raw);
      if (!next || closed) return;
      setView(next);
      setUpdateCount((n) => n + 1);
    };

    const onOpen = (): void => {
      if (!closed) setPhase("live");
    };
    const onMessage = (event: MessageEvent): void => {
      if (!closed) setPhase("live");
      apply(event.data);
    };
    const onError = (): void => {
      // EventSource auto-reconnects; surface a non-fatal offline indicator and
      // keep the last good snapshot on screen.
      if (!closed) setPhase("offline");
    };

    source.addEventListener("open", onOpen);
    source.addEventListener("message", onMessage);
    // Named `results` frames (if the event name survives the envelope) too.
    source.addEventListener("results", onMessage as EventListener);
    source.addEventListener("error", onError);

    return () => {
      closed = true;
      source.removeEventListener("open", onOpen);
      source.removeEventListener("message", onMessage);
      source.removeEventListener("results", onMessage as EventListener);
      source.removeEventListener("error", onError);
      source.close();
    };
  }, [electionId]);

  return { view, phase, updateCount };
}
