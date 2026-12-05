"use client";

import { useState } from "react";
import Nav from "./Nav";
import WakeNotice from "./WakeNotice";
import { callApi } from "./backend";
import { ConflictPanel } from "./conflicts";
import { querySourceLine, timingLine } from "./format";
import { Markdown } from "./markdown";
import { useReviewer } from "./reviewer";
import { SourceList, TITLE as SOURCES_TITLE } from "./sources";

// From the final ship: anyone can read /audit, which keeps every question as it was asked
const PUBLIC_LOG_NOTE = "Questions are recorded in the public audit log, so don't include confidential information.";

export default function Home() {
  const reviewer = useReviewer(); // {token, name} when a reviewer is signed in in this tab, else null
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // callApi waits for the backend first, so a question asked while it wakes is sent once it has answered /health.
  // From the final ship, a signed-in reviewer's token goes with it: the API's daily limit on questions never refuses a
  // reviewer's. Signed out, the question goes without one, and counts like anyone's.
  async function ask() {
    setLoading(true);
    setError("");
    setResult(null);
    try {
      setResult(await callApi("/query", { method: "POST", json: { question: question }, token: reviewer?.token }));
    } catch (failure) {
      setError(failure.message); // the model's 503, the daily limit's 429 and every 500 come with the API's own words
    } finally {
      setLoading(false);
    }
  }

  // The page's frame, and so its width, comes from app/layout.js, as every page's does
  return (
    <>
      <Nav />

      <WakeNotice />

      {/* A reading column, max-w-prose (65ch: 65 of the page's Arial "0"s): about 75 characters of an answer a line
          (a median of 73 over the recorded answers, measured). The question box lines up with it. */}
      <div className="max-w-prose">
        <h1 className="text-2xl font-bold">Source-Governed RAG</h1>
        <p className="mt-2 text-gray-600">Compliance document intelligence</p>

        <div className="mt-6 flex gap-2">
          <input
            className="flex-1 border rounded px-3 py-2"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a compliance question"
          />
          <button
            className="bg-black text-white px-4 py-2 rounded disabled:bg-gray-400 dark:bg-white dark:text-black dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
            onClick={ask}
            disabled={!question.trim() || loading}
          >
            Ask
          </button>
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{PUBLIC_LOG_NOTE}</p>

        {loading && <p className="mt-4">Thinking...</p>}

        {error && <p className="mt-4 text-sm text-red-700 dark:text-red-400">{error}</p>}

        {result && (
          <div className="mt-6">
            <span className={
              result.tier === "GOLD" ? "px-3 py-1 rounded text-sm font-bold bg-yellow-100 text-yellow-800" :
              result.tier === "SILVER" ? "px-3 py-1 rounded text-sm font-bold bg-gray-200 text-gray-800" :
              "px-3 py-1 rounded text-sm font-bold bg-orange-100 text-orange-800"
            }>
              {result.tier}
            </span>

            <p className="mt-2 text-sm text-gray-600">{result.reason}</p>

            {result.warnings.length > 0 && (
              <ul className="mt-3 text-sm text-red-700">
                {result.warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}
              </ul>
            )}

            {result.refused ? (
              // The system declined: what it says is why there's no answer, not an answer
              <p className="mt-4 rounded border border-gray-300 bg-gray-100 px-3 py-2 text-gray-800">
                <span className="font-bold">No answer.</span> {result.answer}
              </p>
            ) : (
              // The model's Markdown, drawn without links, images or HTML (app/markdown.js)
              <div className="mt-4">
                <Markdown text={result.answer} />
              </div>
            )}

            {/* The sources the answer was drawn from (P3.2), numbered as the model saw them: its [2] is the line
                marked [2]. A refused answer lists them too, since they decided its tier. From the final ship, each
                with its chunk's heading; `?.` gives undefined, so no heading, when an older API sends no headings. */}
            {result.sources.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">{SOURCES_TITLE}</p>
                <SourceList lines={result.sources.map((id, i) =>
                  querySourceLine(id, result.distances[i], result.headings?.[i]))} />
              </div>
            )}

            {/* Where the sources used disagree (P2.5): about the sources, never the answer or its tier */}
            <ConflictPanel conflicts={result.conflicts} sourcesUsed={result.sources.length > 0} />

            {result.timings_ms && <p className="mt-3 text-xs text-gray-500">{timingLine(result.timings_ms)}</p>}
          </div>
        )}
      </div>
    </>
  );
}
