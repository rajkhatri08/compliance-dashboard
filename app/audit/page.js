"use client";

import { useState, useEffect } from "react";
import Nav from "../Nav";
import WakeNotice from "../WakeNotice";
import { callApi } from "../backend";
import { AuditConflicts } from "../conflicts";
import { chunkGovernance, readableTime } from "../format";
import { Markdown } from "../markdown";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";

export default function Audit() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // callApi waits for the backend's /health first; the state is set only once the reply has come
  useEffect(() => {
    callApi("/audit")
      .then((data) => setEntries(data.entries))
      .catch((failure) => setError(failure.message))
      .finally(() => setLoading(false));
  }, []);

  const counts = { GOLD: 0, SILVER: 0, BRONZE: 0 };
  entries.forEach((e) => {
    counts[e.tier] = counts[e.tier] + 1;
  });

  const chartData = [
    { tier: "GOLD", count: counts.GOLD, fill: "#ca8a04" },
    { tier: "SILVER", count: counts.SILVER, fill: "#6b7280" },
    { tier: "BRONZE", count: counts.BRONZE, fill: "#c2410c" },
  ];

  // The page's frame, and so its width, comes from app/layout.js, as every page's does
  return (
    <>
      <Nav />

      <WakeNotice />

      <h1 className="text-2xl font-bold">Audit Log</h1>

      {loading && <p className="mt-4 text-gray-500">Loading...</p>}
      {error && <p className="mt-4 text-sm text-red-700 dark:text-red-400">{error}</p>}
      {!loading && !error && (
        <p className="mt-1 text-gray-600 text-sm">{entries.length} queries recorded</p>
      )}
      {!loading && !error && entries.length === 0 && (
        <p className="mt-4 text-gray-500">No questions recorded yet.</p>
      )}

      {!loading && entries.length > 0 && (
        <div className="mt-6 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <XAxis dataKey="tier" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="count">
                {chartData.map((d) => <Cell key={d.tier} fill={d.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-6">
        {entries.map((e) => (
          <div key={e.id} className="border-b py-3">
            <div className="flex gap-3 items-center">
              <span className={
                e.tier === "GOLD" ? "px-2 py-0.5 rounded text-xs font-bold bg-yellow-100 text-yellow-800" :
                e.tier === "SILVER" ? "px-2 py-0.5 rounded text-xs font-bold bg-gray-200 text-gray-800" :
                "px-2 py-0.5 rounded text-xs font-bold bg-orange-100 text-orange-800"
              }>
                {e.tier}
              </span>
              <span className="text-xs text-gray-500">{readableTime(e.timestamp)}</span>
              <span className="text-xs text-gray-500">
                distance {typeof e.top_distance === "number" ? e.top_distance.toFixed(3) : "—"}
              </span>
            </div>

            <p className="mt-2">{e.question}</p>
            <p className="text-sm text-gray-600">{e.reason}</p>

            {e.warnings.length > 0 && (
              <ul className="mt-1 text-xs text-red-700">
                {e.warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}
              </ul>
            )}

            {/* The compliance check recorded with the answer (P2.4), as the Query page showed it; null before P2.4 */}
            <AuditConflicts conflicts={e.conflicts} />

            {e.answer && (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-gray-600">Answer and sources</summary>
                {/* At the Query page's reading width, max-w-prose: about 75 characters a line */}
                <div className="mt-1 max-w-prose">
                  <Markdown text={e.answer} />
                </div>
                {e.chunks && e.chunks.length > 0 && (
                  <ul className="mt-2 text-xs text-gray-500 font-mono">
                    {e.chunks.map((c) => (
                      <li key={c.chunk_id}>
                        {c.chunk_id} · distance {c.distance.toFixed(3)}
                        {/* the governance its document had when the tier was decided; older rows don't record it */}
                        {chunkGovernance(c) && " · " + chunkGovernance(c)}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
