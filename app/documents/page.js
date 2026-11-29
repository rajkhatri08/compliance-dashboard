"use client";

import { Fragment, useState, useEffect } from "react";
import Nav from "../Nav";
import WakeNotice from "../WakeNotice";
import { callApi } from "../backend";
import { eventSummary, readableTime } from "../format";
import { signOut, useReviewer } from "../reviewer";

// Two of the API's limits (upload.py). The API checks them again: they are checked here only so that a
// file the API would refuse gets an answer at once, not after a long upload. Its page and chunk limits
// need the file's text, so only the API can check those, and its message says which one was hit.
const MAX_UPLOAD_MB = 10;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const EXTENSIONS = [".pdf", ".txt"];

const DATA_NOTICE =
  "Demo system: don't upload confidential documents. The text is stored in a hosted database, " +
  "and the passages relevant to a question are sent to Google's Gemini API.";
const UPLOADED =
  "Uploaded and searchable. It's unapproved, so answers drawn from it are BRONZE until a reviewer approves it.";
const CHECK_THE_LIST = "Reload this page in a few minutes: if the document is listed, it was saved; if not, try again.";
const CHECK_THE_REINSTATE =
  "Reload this page in a few minutes: if the document is listed as active, it was reinstated; if not, try again.";
const TOKEN_REFUSED =
  "The API refused your reviewer token, so you've been signed out. Sign in as a reviewer again.";

// What the row shows while its change is being made.
const IN_PROGRESS = { approve: "Approving…", unapprove: "Revoking…", retire: "Retiring…", reinstate: "Reinstating…" };

// What's wrong with the file, in the API's own words, or "" if it can be sent.
function fileProblem(file) {
  const name = file.name.toLowerCase();
  if (!EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return "only .pdf and .txt files can be uploaded";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "the file is larger than " + MAX_UPLOAD_MB + " MB, the upload limit";
  }
  return "";
}

// The message for a failed upload or reinstate. Both can take minutes, so contact can be lost in the middle; when the
// reply isn't the API's own, nobody knows whether the document was stored, and `check` says how to find out.
function longRequestError(failure, check) {
  if (failure.status === 0) {
    return "Lost contact with the backend. " + check;
  }
  if (!failure.fromApi) {
    return failure.message + " " + check;
  }
  return failure.message;
}

// One document's governance history, newest first, as GET /governance-events returns it; null while it loads.
function HistoryPanel({ history }) {
  if (history === null) {
    return <p>Loading…</p>;
  }
  if (history.error) {
    return <p className="text-red-700 dark:text-red-400">{history.error}</p>;
  }
  if (history.events.length === 0) {
    return <p>No changes recorded yet.</p>;
  }
  return (
    <ul className="space-y-1">
      {history.events.map((event) => (
        // The API gives UTC; the browser shows it in the viewer's own time zone
        <li key={event.id}>{readableTime(event.timestamp)} · {eventSummary(event)}</li>
      ))}
    </ul>
  );
}

export default function Documents() {
  const reviewer = useReviewer(); // {token, name} when signed in, else null
  const [docs, setDocs] = useState(null); // null until the first list arrives
  const [loadError, setLoadError] = useState("");
  const [reloads, setReloads] = useState(0); // counts the changes made: each one fetches the list again (below)
  const [historyFor, setHistoryFor] = useState(""); // the document whose history is open, or ""
  const [history, setHistory] = useState(null); // {filename, events} or {filename, error}
  const [pending, setPending] = useState(null); // {filename, action} while a change is being made
  const [changeMessage, setChangeMessage] = useState("");
  const [changeError, setChangeError] = useState("");
  const [file, setFile] = useState(null);
  const [owner, setOwner] = useState("");
  const [version, setVersion] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadError, setUploadError] = useState("");

  // The list, once the backend has answered /health (callApi waits), and again after each change. If an older fetch
  // answers after a newer one has started, `ignore` stops it overwriting the newer list.
  useEffect(() => {
    let ignore = false;
    callApi("/documents")
      .then((data) => {
        if (!ignore) {
          setDocs(data.documents);
          setLoadError("");
        }
      })
      .catch((failure) => {
        if (!ignore) {
          setLoadError(failure.message);
        }
      });
    return () => {
      ignore = true;
    };
  }, [reloads]);

  // The open document's history, fetched when it opens and after each change. `ignore` again: a late reply for one
  // document is never shown under another.
  useEffect(() => {
    if (!historyFor) {
      return;
    }
    let ignore = false;
    callApi("/governance-events?filename=" + encodeURIComponent(historyFor))
      .then((data) => {
        if (!ignore) {
          setHistory({ filename: historyFor, events: data.events });
        }
      })
      .catch((failure) => {
        if (!ignore) {
          setHistory({ filename: historyFor, error: failure.message });
        }
      });
    return () => {
      ignore = true;
    };
  }, [historyFor, reloads]);

  function toggleHistory(filename) {
    setHistoryFor(historyFor === filename ? "" : filename);
  }

  // Approve, unapprove, retire or reinstate, with the reviewer's token. One change at a time; afterwards the list and
  // any open history are fetched again, so they show what the API holds now, whether the change worked or not.
  async function change(filename, action) {
    setPending({ filename, action });
    setChangeMessage("");
    setChangeError("");
    try {
      const result = await callApi("/documents/" + encodeURIComponent(filename) + "/" + action,
        { method: "POST", token: reviewer.token });
      if (action === "reinstate") {
        setChangeMessage("Reinstated " + filename + ": " + result.chunks + " chunks searchable again. It's " +
          "unapproved, so answers drawn from it are BRONZE until a reviewer approves it.");
      }
    } catch (failure) {
      if (failure.status === 401) {
        signOut(); // the token isn't accepted any more, so the buttons it would need go too
        setChangeError(TOKEN_REFUSED);
      } else if (action === "reinstate") {
        setChangeError(longRequestError(failure, CHECK_THE_REINSTATE));
      } else {
        setChangeError(failure.message);
      }
    } finally {
      setPending(null);
      setReloads((count) => count + 1);
    }
  }

  function retire(filename) {
    const confirmed = window.confirm(
      "Retire " + filename + "?\n\n" +
      "It stops being used to answer questions immediately. " +
      "It can be reinstated, but only unapproved: it would need a fresh approval."
    );
    if (confirmed) {
      change(filename, "retire");
    }
  }

  function reinstate(filename) {
    const confirmed = window.confirm(
      "Reinstate " + filename + "?\n\n" +
      "It is used to answer questions again at once, but unapproved: answers drawn from it are BRONZE " +
      "until a reviewer approves it. If its vectors have to be computed again, this can take a few minutes."
    );
    if (confirmed) {
      change(filename, "reinstate");
    }
  }

  function chooseFile(event) {
    const chosen = event.target.files[0] || null;
    event.target.value = ""; // so that choosing the same file again still counts as a choice
    setFile(chosen);
    setUploadMessage("");
    setUploadError(chosen ? fileProblem(chosen) : "");
  }

  async function handleUpload() {
    setUploadError("");
    setUploadMessage("");
    setUploading(true);

    const form = new FormData();
    form.append("file", file);
    form.append("owner", owner);
    form.append("version", version);
    form.append("review_date", reviewDate);

    try {
      await callApi("/upload", { method: "POST", form: form });
    } catch (failure) {
      setUploadError(longRequestError(failure, CHECK_THE_LIST)); // 409, 413, 422, 429 and 503 in the API's words
      return;
    } finally {
      setUploading(false);
    }

    setFile(null);
    setOwner("");
    setVersion("");
    setReviewDate("");
    setUploadMessage(UPLOADED);
    setReloads((count) => count + 1);
  }

  const columns = reviewer ? 7 : 6; // the history row spans them all

  return (
    <main className="p-8 max-w-4xl">
      <Nav />

      <WakeNotice />

      <h1 className="text-2xl font-bold">Document Inventory</h1>
      {!reviewer && (
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Sign in as a reviewer to approve, revoke, retire or reinstate documents.
        </p>
      )}

      {docs === null && !loadError && <p className="mt-4 text-gray-500">Loading...</p>}
      {loadError && <p className="mt-4 text-sm text-red-700 dark:text-red-400">{loadError}</p>}
      {docs !== null && docs.length === 0 && <p className="mt-4 text-gray-500">No documents yet.</p>}

      {pending && pending.action === "reinstate" && (
        <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
          Reinstating {pending.filename}… if its vectors have to be computed again, this can take a few minutes on
          this free server.
        </p>
      )}
      {changeMessage && <p className="mt-4 text-sm text-green-700 dark:text-green-400">{changeMessage}</p>}
      {changeError && <p className="mt-4 text-sm text-red-700 dark:text-red-400">{changeError}</p>}

      {docs !== null && docs.length > 0 && (
        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className="text-left border-b">
              <th className="py-2">Document</th>
              <th>Owner</th>
              <th>Version</th>
              <th>Review date</th>
              <th>Status</th>
              <th>History</th>
              {reviewer && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <Fragment key={d.filename}>
                <tr className={d.retired ? "border-b text-gray-400" : "border-b"}>
                  <td className="py-2">{d.filename}</td>
                  <td>{d.owner}</td>
                  <td>{d.version}</td>
                  <td>{d.review_date}</td>
                  <td>
                    {d.retired && <span className="text-gray-500">RETIRED</span>}
                    {!d.retired && !d.approved && <span className="text-orange-700">UNAPPROVED</span>}
                    {!d.retired && !d.approved && d.expired && <span>{" · "}</span>}
                    {!d.retired && d.expired && <span className="text-red-700">EXPIRED</span>}
                    {!d.retired && d.approved && !d.expired && <span className="text-green-700">CURRENT</span>}
                  </td>
                  <td>
                    <button className="text-xs underline" onClick={() => toggleHistory(d.filename)}>
                      {historyFor === d.filename ? "Hide" : "Show"}
                    </button>
                  </td>
                  {reviewer && (
                    <td>
                      {pending && pending.filename === d.filename && (
                        <span className="text-xs text-gray-500">{IN_PROGRESS[pending.action]}</span>
                      )}
                      {!(pending && pending.filename === d.filename) && !d.retired && (
                        <>
                          <button
                            className="text-xs underline disabled:no-underline disabled:text-gray-400"
                            disabled={pending !== null}
                            onClick={() => change(d.filename, d.approved ? "unapprove" : "approve")}
                          >
                            {d.approved ? "Revoke" : "Approve"}
                          </button>
                          <button
                            className="text-xs underline ml-3 text-gray-500 disabled:no-underline disabled:text-gray-400"
                            disabled={pending !== null}
                            onClick={() => retire(d.filename)}
                          >
                            Retire
                          </button>
                        </>
                      )}
                      {!(pending && pending.filename === d.filename) && d.retired && (
                        <button
                          className="text-xs underline text-gray-500 disabled:no-underline disabled:text-gray-400"
                          disabled={pending !== null}
                          onClick={() => reinstate(d.filename)}
                        >
                          Reinstate
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                {historyFor === d.filename && (
                  <tr className="border-b">
                    <td colSpan={columns} className="pb-3 pl-4 text-xs text-gray-600 dark:text-gray-400">
                      <HistoryPanel history={history && history.filename === d.filename ? history : null} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}

      <div className="mt-10 border-t pt-6">
        <h2 className="font-bold">Upload a document</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Uploaded documents are unapproved until reviewed.
        </p>
        <p className="mt-3 max-w-md rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {DATA_NOTICE}
        </p>

        <div className="mt-4 flex flex-col gap-3 max-w-md">
          <label className="border-2 border-dashed rounded p-6 text-center text-sm text-gray-600 cursor-pointer hover:border-gray-500 hover:bg-gray-50 dark:text-gray-300 dark:hover:border-gray-400 dark:hover:bg-gray-900">
            {file ? (
              <span className="font-medium text-black dark:text-white">{file.name}</span>
            ) : (
              <span>Click to choose a file &middot; .txt or .pdf, up to {MAX_UPLOAD_MB} MB</span>
            )}
            <input
              type="file"
              accept=".txt,.pdf"
              className="hidden"
              disabled={uploading}
              onChange={chooseFile}
            />
          </label>

          <input
            className="border rounded px-3 py-2 text-sm"
            placeholder="Owner"
            value={owner}
            disabled={uploading}
            onChange={(e) => setOwner(e.target.value)}
          />
          <input
            className="border rounded px-3 py-2 text-sm"
            placeholder="Version"
            value={version}
            disabled={uploading}
            onChange={(e) => setVersion(e.target.value)}
          />
          <input
            className="border rounded px-3 py-2 text-sm"
            placeholder="Review date (YYYY-MM-DD)"
            value={reviewDate}
            disabled={uploading}
            onChange={(e) => setReviewDate(e.target.value)}
          />

          <button
            className="bg-black text-white px-4 py-2 rounded text-sm disabled:bg-gray-400 dark:bg-white dark:text-black dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
            onClick={handleUpload}
            disabled={!file || !owner || !version || !reviewDate || uploading || fileProblem(file) !== ""}
          >
            {uploading ? "Uploading…" : "Upload"}
          </button>

          {uploading && (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Uploading and indexing… on this free server, a long document can take several minutes.
            </p>
          )}
          {uploadMessage && <p className="text-sm text-green-700 dark:text-green-400">{uploadMessage}</p>}
          {uploadError && <p className="text-sm text-red-700 dark:text-red-400">{uploadError}</p>}
        </div>
      </div>
    </main>
  );
}
