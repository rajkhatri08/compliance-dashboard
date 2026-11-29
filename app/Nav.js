"use client";

import { useState } from "react";
import Link from "next/link";
import { callApi } from "./backend";
import { signIn, signOut, useReviewer } from "./reviewer";

// The links between the pages, and the reviewer's sign-in. Signing in only decides which buttons the dashboard
// offers and lets it send the token: the API checks the token on every change, whatever a page shows.
export default function Nav() {
  const reviewer = useReviewer();
  const [open, setOpen] = useState(false); // the sign-in form is showing
  const [token, setToken] = useState("");
  const [checking, setChecking] = useState(false);
  const [signInError, setSignInError] = useState("");

  // The API checks the token at once (GET /reviewer), so a mistyped one is refused here, not by the first change.
  async function submit(event) {
    event.preventDefault(); // a form's submit would otherwise reload the page
    const pasted = token.trim();
    setChecking(true);
    setSignInError("");
    try {
      const data = await callApi("/reviewer", { token: pasted });
      signIn(pasted, data.reviewer);
      setOpen(false);
      setToken("");
    } catch (failure) {
      setSignInError(failure.status === 401 ? "That token wasn't accepted." : failure.message);
    } finally {
      setChecking(false);
    }
  }

  function cancel() {
    setOpen(false);
    setToken("");
    setSignInError("");
  }

  return (
    <nav className="mb-6 text-sm">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/" className="underline">Query</Link>
        <Link href="/documents" className="underline">Documents</Link>
        <Link href="/audit" className="underline">Audit</Link>

        <div className="ml-auto flex items-center gap-3">
          {reviewer && (
            <>
              <span className="text-gray-600 dark:text-gray-400">Signed in as {reviewer.name}</span>
              <button className="underline" onClick={signOut}>Sign out</button>
            </>
          )}
          {!reviewer && !open && (
            <button className="underline" onClick={() => setOpen(true)}>Reviewer sign-in</button>
          )}
          {!reviewer && open && (
            <form className="flex items-center gap-2" onSubmit={submit}>
              {/* A password field, so the token isn't shown on a shared or projected screen */}
              <input
                type="password"
                autoComplete="off"
                aria-label="Reviewer token"
                placeholder="Reviewer token"
                className="border rounded px-2 py-1"
                value={token}
                disabled={checking}
                onChange={(e) => setToken(e.target.value)}
              />
              <button type="submit" className="underline disabled:text-gray-400" disabled={!token.trim() || checking}>
                {checking ? "Checking…" : "Sign in"}
              </button>
              <button type="button" className="underline" onClick={cancel}>Cancel</button>
            </form>
          )}
        </div>
      </div>
      {signInError && <p className="mt-2 text-right text-red-700 dark:text-red-400">{signInError}</p>}
    </nav>
  );
}
