// Every call the dashboard makes to the API goes through this file. It holds no React, so that Node's test runner can
// load it (tests/backend.test.js). Nothing here runs at import time: Next.js imports it on the server too, to render
// the pages before they reach the browser, and there is no backend to call from there.

export const API_URL = process.env.NEXT_PUBLIC_API_URL;

export const UNREACHABLE = "Backend unreachable — it may be waking up, retry in a minute.";

// Render's free server sleeps after 15 idle minutes, and a wake-up takes up to about 2 minutes. Meanwhile a request
// may get no reply at all, or a 503 from Render's proxy without CORS headers, which the browser hides from the page,
// so a failed fetch and any status but 200 both mean "not yet".
const POLL_PAUSE_MS = 3000; // between two attempts
const ATTEMPT_TIMEOUT_MS = 10000; // per attempt, so that one hung request can't stall the poll
// Then a page's first requests are sent anyway, and one that found the backend asleep gives up: either way the page
// shows its own error if the backend is still down.
const GIVE_UP_MS = 5 * 60 * 1000;

// A tab that hasn't heard from the backend for this long asks /health before it sends anything, because the backend
// may have fallen asleep meanwhile (it sleeps after 15 minutes). At Ship 2, an upload sent from a tab left open for
// hours woke the sleeping server but never reached the app, and got no reply at all.
const QUIET_LIMIT_MS = 10 * 60 * 1000;

// How long each kind of request may go without a reply. Each is well above the slowest reply measured, so only a
// request that got lost reaches it; it then counts as no reply at all (status 0).
const READ_TIMEOUT_MS = 30 * 1000; // the lists, the audit log, a history, the sign-in check
const QUESTION_TIMEOUT_MS = 90 * 1000; // the backend gives up on the model after 60 s and answers 503 itself
const CHANGE_TIMEOUT_MS = 60 * 1000; // approve, revoke, retire: one transaction each
// An upload or a reinstate embeds its chunks: on Render about 3 s each, so the 100 allowed take about 5.5 minutes
const INDEXING_TIMEOUT_MS = 10 * 60 * 1000;

// True if /health answers 200 within timeoutMs.
export async function healthAnswers(timeoutMs) {
  try {
    const res = await fetch(API_URL + "/health", { signal: AbortSignal.timeout(timeoutMs) });
    return res.status === 200;
  } catch {
    // No reply: the network failed, the browser hid a reply without CORS headers, or the timeout aborted it
    return false;
  }
}

// Asks /health until it answers 200 (true), or until giveUpMs have passed (false).
export async function pollHealth(pauseMs, timeoutMs, giveUpMs) {
  const started = Date.now();
  while (Date.now() - started < giveUpMs) {
    if (await healthAnswers(timeoutMs)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  return false;
}

let backendReady = null; // the current wait for /health, shared by every page: a promise of true, or false (gave up)
let waitCount = 0; // the waits started in this tab: one when a page opens, one more each time the backend is lost
let waiting = false; // a wait is in progress
const waitListeners = new Set(); // WakeNotice, told when a wait starts or ends
// When the backend last answered this tab (Date.now(), the wall clock, so a laptop that slept counts as time gone by):
// a /health 200, or any reply from the API itself. Render's own error pages don't count. 0: not yet.
let lastAnswer = 0;

function setWaiting(value) {
  waiting = value;
  waitListeners.forEach((listener) => listener());
}

function heardFromBackend() {
  lastAnswer = Date.now();
}

// Resolves once /health has answered 200, or once the poll gives up. Every caller waits on the same promise, so there
// is one poll however many components ask: in development, React's Strict Mode runs each effect twice. A new poll
// starts when the page opens, once a request has found the backend asleep (backendLost), and, if none is running,
// whenever the backend hasn't answered this tab for QUIET_LIMIT_MS.
export function waitForBackend() {
  const quiet = Date.now() - lastAnswer > QUIET_LIMIT_MS;
  if (backendReady === null || (quiet && !waiting)) {
    waitCount += 1;
    setWaiting(true);
    backendReady = pollHealth(POLL_PAUSE_MS, ATTEMPT_TIMEOUT_MS, GIVE_UP_MS).then((answered) => {
      if (answered) {
        heardFromBackend();
      }
      setWaiting(false);
      return answered;
    });
  }
  return backendReady;
}

// Called by a request that found the backend asleep after `ready`, the wait it was sent after, had ended. Only the
// first such request starts a new wait; one that fails later, though sent before that wait began, joins it.
function backendLost(ready) {
  if (backendReady === ready) {
    backendReady = null;
  }
}

// For WakeNotice: the number of the wait in progress, or 0 when there is none. Waits never overlap: a new one starts
// only after the one before it has ended.
export function currentWait() {
  return waiting ? waitCount : 0;
}

export function subscribeToWaits(listener) {
  waitListeners.add(listener);
  return () => waitListeners.delete(listener);
}

// A call that failed. `status` is the HTTP status, or 0 when no reply arrived at all. `fromApi` says whether the
// message is the API's own; when it isn't, nobody knows whether the request changed anything.
export class ApiError extends Error {
  constructor(status, message, fromApi) {
    super(message);
    this.status = status;
    this.fromApi = fromApi;
  }
}

// The API's own explanation of an error (its "detail"), or null when the reply isn't one: the HTML page Render sends
// with a 502 when the backend crashes or restarts, or the list FastAPI writes for a malformed request.
async function apiDetail(res) {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") {
      return body.detail;
    }
  } catch {
    // not JSON
  }
  return null;
}

// One request, within its time limit, and its reply checked: the reply's JSON, or an ApiError.
async function send(path, options, timeoutMs) {
  let res;
  try {
    // A new signal for each attempt, so that a request sent once more gets its whole time limit again
    res = await fetch(API_URL + path, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // No reply: the network failed, the browser hid a reply without CORS headers, or the time limit ran out
    throw new ApiError(0, UNREACHABLE, false);
  }
  if (!res.ok) {
    const detail = await apiDetail(res);
    if (detail === null) {
      throw new ApiError(res.status, "The server answered with an error (HTTP " + res.status + ").", false);
    }
    heardFromBackend(); // the API's own error: it is awake
    throw new ApiError(res.status, detail, true);
  }
  heardFromBackend();
  try {
    return await res.json();
  } catch {
    throw new ApiError(0, UNREACHABLE, false); // the reply was cut off, by the time limit or the network
  }
}

// The time limit for a request, by what it does (see the limits at the top of this file).
export function timeoutFor(method, path) {
  if (method === "GET") {
    return READ_TIMEOUT_MS;
  }
  if (path === "/query") {
    return QUESTION_TIMEOUT_MS;
  }
  if (path === "/upload" || path.endsWith("/reinstate")) {
    return INDEXING_TIMEOUT_MS;
  }
  return CHANGE_TIMEOUT_MS;
}

// A read, or a question, can be sent twice without harm: a question changes nothing, though each one asked is an
// audit row. An upload or a governance change that got no reply may have gone through all the same, so it is never
// sent again by itself: the page shows the error instead.
function safeToRepeat(method, path) {
  return method === "GET" || (method === "POST" && path === "/query");
}

// What a backend that fell asleep since it last answered looks like: no reply at all (lost, or past its time limit;
// while Render wakes the server, a 503 from its proxy has no CORS headers, so the browser hides it), or Render's own
// 503 page if one gets through. The API's own 503s (the model is busy, another document is being indexed) say so in
// their detail, and don't count.
function foundAsleep(failure) {
  return failure.status === 0 || (failure.status === 503 && !failure.fromApi);
}

// Calls the API once the backend is awake, and returns the reply's JSON; throws an ApiError instead if the call
// fails. Nothing is sent before /health has answered, the first time and after a quiet spell, and every request has a
// time limit (timeoutFor). `json` is sent as a JSON body and `form` as a multipart form. A reviewer's `token` is sent
// as "Authorization: Bearer <token>": the only place the dashboard writes it.
export async function callApi(path, { method = "GET", json, form, token } = {}) {
  const options = { method, headers: {} };
  if (json !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(json);
  }
  if (form !== undefined) {
    options.body = form; // the browser writes the multipart Content-Type itself, with its boundary
  }
  if (token) {
    options.headers.Authorization = "Bearer " + token;
  }

  const timeoutMs = timeoutFor(method, path);
  const ready = waitForBackend();
  await ready;
  try {
    return await send(path, options, timeoutMs);
  } catch (failure) {
    if (!(safeToRepeat(method, path) && foundAsleep(failure))) {
      throw failure;
    }
    // The backend fell asleep after it last answered. Wait for it again, with every other caller and with the notice
    // up, then send this request once more: once only, so a backend that is really down still ends in an error.
    backendLost(ready);
    if (!(await waitForBackend())) {
      throw failure; // /health didn't answer within the poll's limit
    }
    return send(path, options, timeoutMs);
  }
}
