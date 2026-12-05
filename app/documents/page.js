"use client";

import { Fragment, useState, useEffect } from "react";
import Nav from "../Nav";
import WakeNotice from "../WakeNotice";
import { callApi } from "../backend";
import {
  approveFlaggedQuestion, docTypeLabel, eventSummary, extractionLine, flaggedUploadNote, flagsLine, isFlagged,
  obligationLine, readableTime, uncertainOutcome, uploadExtractionNote,
} from "../format";
import { signOut, useReviewer } from "../reviewer";

// Two of the API's limits (upload.py). The API checks them again: they are checked here only so that a
// file the API would refuse gets an answer at once, not after a long upload. Its page and chunk limits
// need the file's text, so only the API can check those, and its message says which one was hit.
const MAX_UPLOAD_MB = 10;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const EXTENSIONS = [".pdf", ".txt"];

const DATA_NOTICE =
  "Demo system: don't upload confidential documents. The text is stored in a hosted database. " +
  "The whole document is sent to Google's Gemini API once, at upload, to list its obligations, " +
  "and the passages relevant to each question are sent with that question.";
const UPLOADED =
  "Uploaded and searchable. It's unapproved, so answers drawn from it are BRONZE until a reviewer approves it.";
const CHECK_THE_LIST = "Reload this page in a few minutes: if the document is listed, it was saved; if not, try again.";
const CHECK_THE_REINSTATE =
  "Reload this page in a few minutes: if the document is listed as active, it was reinstated; if not, try again.";
const CHECK_THE_STATUS = "Check its status in the list, or its History, before trying again.";
const TOKEN_REFUSED =
  "The API refused your reviewer token, so you've been signed out. Sign in as a reviewer again.";
// From the final ship, uploading needs a reviewer token: before, anyone with the link could upload into production.
const SIGN_IN_TO_UPLOAD = "Sign in as a reviewer to upload.";

// What the row shows while its change is being made.
const IN_PROGRESS = {
  approve: "Approving…", unapprove: "Revoking…", retire: "Retiring…", reinstate: "Reinstating…",
  "doc-type": "Changing type…",
};

// The table's cells. The right padding keeps the columns apart. A heading, a type, a date or a status stays on one
// line; a document's name, owner and version can wrap when the window is narrow, and the other cells in that row then
// line up with their first line (align-baseline on the row).
const CELL = "py-2 pr-6";
const ONE_LINE_CELL = "py-2 pr-6 whitespace-nowrap";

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

// One document's obligations as the extraction kept them (P2.2), as GET /documents/{name}/obligations returns them:
// what a reviewer reads before approving it. null while they load. The summary, recipient and quote come from the
// document and the model, so they are plain text, never Markdown or HTML; each quote is shown exactly as stored.
function ObligationsPanel({ obligations }) {
  if (obligations === null) {
    return <p>Loading…</p>;
  }
  if (obligations.error) {
    return <p className="text-red-700 dark:text-red-400">{obligations.error}</p>;
  }
  const listing = obligations.listing;
  return (
    <div className="space-y-2">
      <p>{extractionLine(listing)}</p>
      {listing.obligations.length > 0 && (
        <ul className="max-w-prose space-y-2">
          {listing.obligations.map((obligation, i) => (
            <li key={i}>
              <p className="font-medium text-gray-800 dark:text-gray-200">{obligationLine(obligation)}</p>
              <p>{obligation.obligation}</p>
              <p className="border-l-2 border-gray-300 pl-2 dark:border-gray-600">“{obligation.quote}”</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Documents() {
  const reviewer = useReviewer(); // {token, name} when signed in, else null
  const [docs, setDocs] = useState(null); // null until the first list arrives
  const [loadError, setLoadError] = useState("");
  const [reloads, setReloads] = useState(0); // counts the changes made: each one fetches the list again (below)
  const [historyFor, setHistoryFor] = useState(""); // the document whose history is open, or ""
  const [history, setHistory] = useState(null); // {filename, events} or {filename, error}
  const [obligationsFor, setObligationsFor] = useState(""); // the document whose obligations are open, or ""
  const [obligations, setObligations] = useState(null); // {filename, listing} or {filename, error}
  const [pending, setPending] = useState(null); // {filename, action} while a change is being made
  const [changeMessage, setChangeMessage] = useState("");
  const [changeError, setChangeError] = useState("");
  const [file, setFile] = useState(null);
  const [owner, setOwner] = useState("");
  const [version, setVersion] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  const [docType, setDocType] = useState("internal_policy"); // the upload's type: regulation or internal_policy
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadFlags, setUploadFlags] = useState([]); // from P3.1: what the scanner found in the last upload
  const [uploadExtraction, setUploadExtraction] = useState(""); // from Ship 3.1: why its obligations are missing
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

  // The open document's obligations (P2.5), fetched when they open, as the history is. They change only when the
  // document is extracted again, so a governance change doesn't fetch them again.
  useEffect(() => {
    if (!obligationsFor) {
      return;
    }
    let ignore = false;
    callApi("/documents/" + encodeURIComponent(obligationsFor) + "/obligations")
      .then((data) => {
        if (!ignore) {
          setObligations({ filename: obligationsFor, listing: data });
        }
      })
      .catch((failure) => {
        if (!ignore) {
          setObligations({ filename: obligationsFor, error: failure.message });
        }
      });
    return () => {
      ignore = true;
    };
  }, [obligationsFor]);

  function toggleObligations(filename) {
    setObligationsFor(obligationsFor === filename ? "" : filename);
  }

  // Approve, unapprove, retire, reinstate or (P2.1) change the type, with the reviewer's token; `json` is the change's
  // body, which only the type change has. One change at a time; afterwards the list and any open history are fetched
  // again, so they show what the API holds now, whether the change worked or not.
  async function change(filename, action, json) {
    setPending({ filename, action });
    setChangeMessage("");
    setChangeError("");
    try {
      const result = await callApi("/documents/" + encodeURIComponent(filename) + "/" + action,
        { method: "POST", token: reviewer.token, json });
      if (action === "reinstate") {
        setChangeMessage("Reinstated " + filename + ": " + result.chunks + " chunks searchable again. It's " +
          "unapproved, so answers drawn from it are BRONZE until a reviewer approves it.");
      }
      if (action === "doc-type" && result.doc_type === "regulation" && result.approved !== true) {
        setChangeMessage(filename + " is now a regulation. It's unapproved, so answers drawn from it are BRONZE " +
          "until a reviewer approves it as a regulation.");
      }
    } catch (failure) {
      if (failure.status === 401) {
        signOut(); // the token isn't accepted any more, so the buttons it would need go too
        setChangeError(TOKEN_REFUSED);
      } else {
        setChangeError(uncertainOutcome(failure, action === "reinstate" ? CHECK_THE_REINSTATE : CHECK_THE_STATUS));
      }
    } finally {
      setPending(null);
      setReloads((count) => count + 1);
    }
  }

  // From P3.1: approving a document the upload scanner flagged asks first, naming its flags.
  function approve(d) {
    if (isFlagged(d.injection_flags) && !window.confirm(approveFlaggedQuestion(d.filename, d.injection_flags))) {
      return;
    }
    change(d.filename, "approve");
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

  // A document's type, regulation or internal policy, changed by a reviewer (P2.1). From Phase 2, a regulation sets the
  // floor that internal policies are checked against, so the API revokes the approval of a document made one.
  function changeType(filename, docType) {
    const consequence = docType === "regulation"
      ? "a regulation?\n\nA regulation sets the floor that internal policies are checked against, so it needs " +
        "approving again: it will be unapproved, and answers drawn from it are BRONZE until a reviewer approves it."
      : "an internal policy?\n\nIts approval stays as it is.";
    const confirmed = window.confirm(
      "Make " + filename + " " + consequence + " The change is recorded in its history."
    );
    if (confirmed) {
      change(filename, "doc-type", { doc_type: docType });
    }
  }

  function chooseFile(event) {
    const chosen = event.target.files[0] || null;
    event.target.value = ""; // so that choosing the same file again still counts as a choice
    setFile(chosen);
    setUploadMessage("");
    setUploadFlags([]);
    setUploadExtraction("");
    setUploadError(chosen ? fileProblem(chosen) : "");
  }

  async function handleUpload() {
    setUploadError("");
    setUploadMessage("");
    setUploadFlags([]);
    setUploadExtraction("");
    setUploading(true);

    const form = new FormData();
    form.append("file", file);
    form.append("owner", owner);
    form.append("version", version);
    form.append("review_date", reviewDate);
    form.append("doc_type", docType);

    let result;
    try {
      // From the final ship, with the reviewer's token: the form is offered only while someone is signed in
      result = await callApi("/upload", { method: "POST", form: form, token: reviewer.token });
    } catch (failure) {
      if (failure.status === 401) {
        signOut(); // the token isn't accepted any more, so the form it needs goes too
        setUploadError(TOKEN_REFUSED);
      } else {
        setUploadError(uncertainOutcome(failure, CHECK_THE_LIST)); // 409, 413, 422, 429 and 503 in the API's words
      }
      return;
    } finally {
      setUploading(false);
    }

    setFile(null);
    setOwner("");
    setVersion("");
    setReviewDate("");
    setDocType("internal_policy");
    setUploadMessage(UPLOADED);
    setUploadFlags(isFlagged(result.injection_flags) ? result.injection_flags : []);
    setUploadExtraction(uploadExtractionNote(result.extraction_status));
    setReloads((count) => count + 1);
  }

  const columns = reviewer ? 9 : 7; // the history and obligations rows span them all

  // The page's frame, and so its width, comes from app/layout.js, as every page's does
  return (
    <>
      <Nav />

      <WakeNotice />

      <h1 className="text-2xl font-bold">Document Inventory</h1>
      {!reviewer && (
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Sign in as a reviewer to approve, revoke, retire or reinstate documents, change their type, or read the
          obligations extracted from them.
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
        // On a window too narrow for the table, it scrolls sideways in this box rather than squeezing its columns
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className={ONE_LINE_CELL}>Document</th>
                <th className={ONE_LINE_CELL}>Type</th>
                <th className={ONE_LINE_CELL}>Owner</th>
                <th className={ONE_LINE_CELL}>Version</th>
                <th className={ONE_LINE_CELL}>Review date</th>
                <th className={ONE_LINE_CELL}>Status</th>
                <th className={ONE_LINE_CELL}>History</th>
                {reviewer && <th className={ONE_LINE_CELL}>Obligations</th>}
                {reviewer && <th className={ONE_LINE_CELL}>Action</th>}
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <Fragment key={d.filename}>
                  <tr className={d.retired ? "border-b align-baseline text-gray-400" : "border-b align-baseline"}>
                    <td className={CELL}>
                      {d.filename}
                      {isFlagged(d.injection_flags) && (
                        <p className="text-xs text-amber-800 dark:text-amber-400">{flagsLine(d.injection_flags)}</p>
                      )}
                    </td>
                    <td className={ONE_LINE_CELL}>{docTypeLabel(d.doc_type)}</td>
                    <td className={CELL}>{d.owner}</td>
                    <td className={CELL}>{d.version}</td>
                    <td className={ONE_LINE_CELL}>{d.review_date}</td>
                    <td className={ONE_LINE_CELL}>
                      {d.retired && <span className="text-gray-500">RETIRED</span>}
                      {!d.retired && !d.approved && <span className="text-orange-700">UNAPPROVED</span>}
                      {!d.retired && !d.approved && d.expired && <span>{" · "}</span>}
                      {/* Past its review date (the API's `expired`): still current policy, so "review overdue", as
                          the tier's reason, the compliance card and the answer's warning say (Ship 3.1) */}
                      {!d.retired && d.expired && <span className="text-red-700">REVIEW OVERDUE</span>}
                      {!d.retired && d.approved && !d.expired && <span className="text-green-700">CURRENT</span>}
                      {!d.retired && isFlagged(d.injection_flags) && (
                        <span>{" · "}<span className="text-amber-700">FLAGGED</span></span>
                      )}
                    </td>
                    <td className={CELL}>
                      <button className="text-xs underline" onClick={() => toggleHistory(d.filename)}>
                        {historyFor === d.filename ? "Hide" : "Show"}
                      </button>
                    </td>
                    {reviewer && (
                      <td className={CELL}>
                        <button className="text-xs underline" onClick={() => toggleObligations(d.filename)}>
                          {obligationsFor === d.filename ? "Hide" : "Show"}
                        </button>
                      </td>
                    )}
                    {reviewer && (
                      <td className={CELL}>
                        {pending && pending.filename === d.filename && (
                          <span className="text-xs text-gray-500">{IN_PROGRESS[pending.action]}</span>
                        )}
                        {!(pending && pending.filename === d.filename) && !d.retired && (
                          // One line when there's room; on a narrow window they wrap with even gaps, never mid-label.
                          // Approve is wider than Revoke, so the first button has a minimum width: the buttons after it
                          // then start at the same place on every row.
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            <button
                              className="min-w-12 text-left text-xs underline whitespace-nowrap disabled:no-underline disabled:text-gray-400"
                              disabled={pending !== null}
                              onClick={() => (d.approved ? change(d.filename, "unapprove") : approve(d))}
                            >
                              {d.approved ? "Revoke" : "Approve"}
                            </button>
                            <button
                              className="text-xs underline whitespace-nowrap text-gray-500 disabled:no-underline disabled:text-gray-400"
                              disabled={pending !== null}
                              onClick={() => retire(d.filename)}
                            >
                              Retire
                            </button>
                            <button
                              className="text-xs underline whitespace-nowrap text-gray-500 disabled:no-underline disabled:text-gray-400"
                              disabled={pending !== null}
                              onClick={() => changeType(d.filename,
                                d.doc_type === "regulation" ? "internal_policy" : "regulation")}
                            >
                              {d.doc_type === "regulation" ? "Set as internal policy" : "Set as regulation"}
                            </button>
                          </div>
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
                  {reviewer && obligationsFor === d.filename && (
                    <tr className="border-b">
                      <td colSpan={columns} className="pb-3 pl-4 text-xs text-gray-600 dark:text-gray-400">
                        <ObligationsPanel
                          obligations={obligations && obligations.filename === d.filename ? obligations : null}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* From the final ship, the form only for a signed-in reviewer: the API refuses an upload without the token.
          Signed out, one line instead, and the message of an upload whose token was just refused. */}
      <div className="mt-10 border-t pt-6">
        <h2 className="font-bold">Upload a document</h2>
        {!reviewer && (
          <>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{SIGN_IN_TO_UPLOAD}</p>
            {uploadError && <p className="mt-3 text-sm text-red-700 dark:text-red-400">{uploadError}</p>}
          </>
        )}
        {reviewer && (
          <>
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
              <select
                className="border rounded px-3 py-2 text-sm"
                aria-label="Document type"
                value={docType}
                disabled={uploading}
                onChange={(e) => setDocType(e.target.value)}
              >
                <option value="internal_policy">Internal policy</option>
                <option value="regulation">Regulation</option>
              </select>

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
              {isFlagged(uploadFlags) && (
                <p className="text-sm text-amber-800 dark:text-amber-400">{flaggedUploadNote(uploadFlags)}</p>
              )}
              {uploadExtraction && <p className="text-sm text-amber-800 dark:text-amber-400">{uploadExtraction}</p>}
              {uploadError && <p className="text-sm text-red-700 dark:text-red-400">{uploadError}</p>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
