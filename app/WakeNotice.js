"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { currentWait, subscribeToWaits, waitForBackend } from "./backend";

// A backend that's awake answers /health well within this, so the notice only appears when it is really waking.
const SHOW_AFTER_MS = 1000;

// Shown while the dashboard waits for the backend: when a page opens, and again whenever a request finds that the
// backend fell asleep. The requests themselves wait for the same /health answer (callApi), so nothing fails behind it.
export default function WakeNotice() {
  // The wait in progress (1, 2, …), or 0. It lives in backend.js, outside React, hence useSyncExternalStore; on the
  // server's pre-render there is none.
  const wait = useSyncExternalStore(subscribeToWaits, currentWait, () => 0);
  const [slowWait, setSlowWait] = useState(0); // the last wait that lasted over SHOW_AFTER_MS

  // Opening a page starts the first wait at once, so the backend wakes while someone is still typing a question
  useEffect(() => {
    waitForBackend();
  }, []);

  useEffect(() => {
    if (wait === 0) {
      return;
    }
    const timer = setTimeout(() => setSlowWait(wait), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [wait]);

  if (wait === 0 || slowWait !== wait) return null;

  return (
    <div className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Waking the backend. It runs on a free server that sleeps after 15 minutes idle, and waking it can take up to
      2 minutes. The page carries on as soon as it answers.
    </div>
  );
}
