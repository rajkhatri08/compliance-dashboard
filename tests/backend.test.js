import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { UNREACHABLE, callApi, currentWait, pollHealth, timeoutFor, waitForBackend } from "../app/backend.js";

// No test may reach a real server, even one that forgets its fake: this replaces the real fetch for the whole file,
// and each test's own fake goes on top of it.
globalThis.fetch = async (url) => {
  throw new Error("a request with no fake in place: " + url);
};

afterEach(() => mock.restoreAll()); // back to the guard above after each test

// Stands in for the API: /health answers 200, and every other request gets `reply(url, options)`.
function fakeApi(reply) {
  return mock.method(globalThis, "fetch", async (url, options) =>
    url.endsWith("/health") ? Response.json({ status: "ok" }) : reply(url, options));
}

// The requests the page itself made: callApi asks /health first, once per tab.
function pageRequests(fetch) {
  return fetch.mock.calls.filter((call) => !call.arguments[0].endsWith("/health"));
}

test("a successful reply gives its JSON", async () => {
  fakeApi(() => Response.json({ count: 0, documents: [] }));
  assert.deepEqual(await callApi("/documents"), { count: 0, documents: [] });
});

test("an error reply is thrown with the API's own words and its status", async () => {
  const busy = "another document is being indexed; please try again in a few minutes";
  fakeApi(() => Response.json({ detail: busy }, { status: 503 }));
  await assert.rejects(callApi("/documents/policy.txt/reinstate", { method: "POST" }),
    { status: 503, message: busy, fromApi: true });
});

test("a reply that isn't the API's, like Render's HTML error page, gets a plain message with its status", async () => {
  fakeApi(() => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } }));
  await assert.rejects(callApi("/upload", { method: "POST" }),
    { status: 502, message: "The server answered with an error (HTTP 502).", fromApi: false });
});

test("an error whose detail isn't a sentence, like FastAPI's list for a malformed request, gets the plain message", async () => {
  fakeApi(() => Response.json({ detail: [{ loc: ["body", "question"], msg: "Field required" }] }, { status: 422 }));
  await assert.rejects(callApi("/query", { method: "POST", json: {} }),
    { status: 422, message: "The server answered with an error (HTTP 422).", fromApi: false });
});

test("an upload or a governance change that gets no reply is status 0, and isn't sent again: it may have gone through", async () => {
  const fetch = fakeApi(() => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(callApi("/upload", { method: "POST", form: new FormData() }),
    { status: 0, message: UNREACHABLE, fromApi: false });
  await assert.rejects(callApi("/documents/policy.txt/approve", { method: "POST", token: "the-reviewers-token" }),
    { status: 0, message: UNREACHABLE, fromApi: false });
  assert.equal(pageRequests(fetch).length, 2); // each sent once
});

test("a question that finds the backend asleep waits for /health to answer again, then is asked once more", async () => {
  let asked = 0;
  const fetch = fakeApi(() => {
    asked += 1;
    if (asked === 1) {
      throw new TypeError("Failed to fetch"); // asleep: while Render wakes it, its 503 has no CORS headers
    }
    return Response.json({ tier: "SILVER" });
  });
  const question = { question: "how fast must a breach be reported" };
  assert.deepEqual(await callApi("/query", { method: "POST", json: question }), { tier: "SILVER" });
  const order = fetch.mock.calls.map((call) => (call.arguments[0].endsWith("/health") ? "health" : "query"));
  assert.deepEqual(order.slice(-3), ["query", "health", "query"]);
});

test("a read that gets Render's own 503 page waits for the backend too, then is sent once more", async () => {
  let sent = 0;
  fakeApi(() => {
    sent += 1;
    if (sent === 1) {
      return new Response("<html>Service Unavailable</html>", { status: 503, headers: { "Content-Type": "text/html" } });
    }
    return Response.json({ count: 0, entries: [] });
  });
  assert.deepEqual(await callApi("/audit"), { count: 0, entries: [] });
  assert.equal(sent, 2);
});

test("the API's own 503, the model being busy, is shown at once: the backend is awake", async () => {
  const fetch = fakeApi(() => Response.json({ detail: "model unavailable, please retry" }, { status: 503 }));
  await assert.rejects(callApi("/query", { method: "POST", json: { question: "q" } }),
    { status: 503, message: "model unavailable, please retry", fromApi: true });
  assert.equal(pageRequests(fetch).length, 1);
});

test("a read is sent again only once: if the backend still gives no reply, the error is shown", async () => {
  const fetch = fakeApi(() => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(callApi("/documents"), { status: 0, message: UNREACHABLE, fromApi: false });
  assert.equal(pageRequests(fetch).length, 2);
});

test("requests that find the backend asleep together share one new wait, which the notice can see", async () => {
  fakeApi(() => Response.json({}));
  await callApi("/documents"); // the backend answered once in this tab
  mock.restoreAll();

  let awake = false;
  const held = []; // the /health requests waiting for the backend to wake, each one's way to answer it
  mock.method(globalThis, "fetch", (url) => {
    if (url.endsWith("/health")) {
      return new Promise((resolve) => held.push(resolve));
    }
    return awake ? Promise.resolve(Response.json({ ok: true })) : Promise.reject(new TypeError("Failed to fetch"));
  });
  const documents = callApi("/documents");
  const audit = callApi("/audit");
  while (held.length === 0) {
    await new Promise((resolve) => setImmediate(resolve)); // until a request has failed and a new wait has begun
  }
  await new Promise((resolve) => setImmediate(resolve)); // and the other request has failed too
  const shownFor = currentWait(); // what WakeNotice shows the notice for
  const waits = held.length;

  // Wake every held request, so that a failure below can't leave a wait open for the tests after it
  awake = true;
  held.forEach((answer) => answer(Response.json({ status: "ok" })));
  assert.deepEqual(await documents, { ok: true });
  assert.deepEqual(await audit, { ok: true });
  assert.notEqual(shownFor, 0);
  assert.equal(waits, 1); // one new wait for both
  assert.equal(currentWait(), 0); // and it has ended
});

test("a reviewer's token is sent as a Bearer header, and no Authorization header is sent without one", async () => {
  const fetch = fakeApi(() => Response.json({}));
  await callApi("/documents/policy.txt/approve", { method: "POST", token: "the-reviewers-token" });
  await callApi("/documents");
  const [approve, list] = pageRequests(fetch);
  assert.equal(approve.arguments[1].headers.Authorization, "Bearer the-reviewers-token");
  assert.equal(list.arguments[1].headers.Authorization, undefined);
});

test("a question is sent as JSON, and an upload as the browser's own multipart form", async () => {
  const fetch = fakeApi(() => Response.json({}));
  await callApi("/query", { method: "POST", json: { question: "how fast must a breach be reported" } });
  const form = new FormData();
  await callApi("/upload", { method: "POST", form });
  const [query, upload] = pageRequests(fetch);
  assert.equal(query.arguments[1].headers["Content-Type"], "application/json");
  assert.equal(query.arguments[1].body, '{"question":"how fast must a breach be reported"}');
  assert.equal(upload.arguments[1].body, form);
  assert.equal(upload.arguments[1].headers["Content-Type"], undefined); // set by the browser, with its boundary
});

test("each kind of request has its own time limit", () => {
  assert.equal(timeoutFor("GET", "/documents"), 30_000);
  assert.equal(timeoutFor("GET", "/governance-events?filename=a.txt"), 30_000);
  assert.equal(timeoutFor("POST", "/query"), 90_000);
  for (const action of ["approve", "unapprove", "retire", "doc-type"]) {
    assert.equal(timeoutFor("POST", "/documents/a.txt/" + action), 60_000);
  }
  assert.equal(timeoutFor("POST", "/documents/a.txt/reinstate"), 600_000);
  assert.equal(timeoutFor("POST", "/upload"), 600_000);
});

// What fetch rejects with when a request's time limit (AbortSignal.timeout) runs out
function timedOut() {
  throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
}

test("every request is sent with a time limit, and a read sent again gets a fresh one", async () => {
  const signals = [];
  const fetch = fakeApi((url, options) => {
    signals.push(options.signal);
    return signals.length === 1 ? timedOut() : Response.json({ count: 0, documents: [] });
  });
  assert.deepEqual(await callApi("/documents"), { count: 0, documents: [] });
  const order = fetch.mock.calls.map((call) => (call.arguments[0].endsWith("/health") ? "health" : "documents"));
  assert.deepEqual(order.slice(-3), ["documents", "health", "documents"]); // past its limit, it waited, then went again
  assert.equal(signals.length, 2);
  assert.ok(signals.every((signal) => signal instanceof AbortSignal));
  assert.notEqual(signals[0], signals[1]);
  assert.equal(signals[1].aborted, false);
});

test("an upload or a change that runs out of time is status 0 and isn't sent again: it may have gone through", async () => {
  const fetch = fakeApi(timedOut);
  await assert.rejects(callApi("/upload", { method: "POST", form: new FormData() }), { status: 0, fromApi: false });
  await assert.rejects(callApi("/documents/policy.txt/approve", { method: "POST", token: "the-reviewers-token" }),
    { status: 0, fromApi: false });
  assert.equal(pageRequests(fetch).length, 2); // each sent once
});

test("a tab that hasn't heard from the backend for over 10 minutes asks /health before it sends anything", async () => {
  fakeApi(() => Response.json({}));
  await callApi("/documents"); // the backend answers now
  mock.restoreAll();

  const later = Date.now() + 10 * 60 * 1000 + 1;
  mock.method(Date, "now", () => later);
  const held = []; // the /health requests waiting for the backend to wake, each one's way to answer it
  const fetch = mock.method(globalThis, "fetch", (url) =>
    url.endsWith("/health") ? new Promise((resolve) => held.push(resolve)) : Promise.resolve(Response.json({ stored: true })));
  const upload = callApi("/upload", { method: "POST", form: new FormData() });
  // Until the new wait has asked /health; bounded, so that if no wait starts, the test fails below instead of hanging
  for (let turn = 0; held.length === 0 && turn < 100; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const sentMeanwhile = pageRequests(fetch).length;
  const shownFor = currentWait(); // what WakeNotice shows the notice for

  // Answer every held request first, so that a failure below can't leave a wait open for the tests after it
  held.forEach((answer) => answer(Response.json({ status: "ok" })));
  assert.deepEqual(await upload, { stored: true });
  assert.equal(sentMeanwhile, 0); // nothing went to the backend before /health had answered
  assert.notEqual(shownFor, 0);
  assert.equal(pageRequests(fetch).length, 1); // then the upload, once
});

test("a tab that heard from the backend 9 minutes ago sends at once", async () => {
  fakeApi(() => Response.json({}));
  await callApi("/documents");
  mock.restoreAll();

  const nineMinutesLater = Date.now() + 9 * 60 * 1000;
  mock.method(Date, "now", () => nineMinutesLater);
  const fetch = fakeApi(() => Response.json({ stored: true }));
  await callApi("/upload", { method: "POST", form: new FormData() });
  assert.deepEqual(fetch.mock.calls.map((call) => call.arguments[0].endsWith("/upload")), [true]); // no /health first
});

test("the API's own error counts as hearing from the backend, and Render's error page doesn't", async () => {
  let now = Date.now();
  mock.method(Date, "now", () => now);
  const replies = [
    () => Response.json({ detail: "a document with this name already exists" }, { status: 409 }),
    () => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "Content-Type": "text/html" } }),
    () => Response.json({ stored: true }),
  ];
  const fetch = fakeApi(() => replies.shift()());
  await assert.rejects(callApi("/upload", { method: "POST", form: new FormData() }), { status: 409 });
  now += 9 * 60 * 1000;
  await assert.rejects(callApi("/upload", { method: "POST", form: new FormData() }), { status: 502 });
  now += 2 * 60 * 1000; // 11 minutes after the API's 409, 2 after Render's 502
  assert.deepEqual(await callApi("/upload", { method: "POST", form: new FormData() }), { stored: true });
  const order = fetch.mock.calls.map((call) => (call.arguments[0].endsWith("/health") ? "health" : "upload"));
  assert.deepEqual(order.slice(-4), ["upload", "upload", "health", "upload"]);
});

test("the poll goes on through failed requests and other statuses until /health answers 200", async () => {
  const replies = [
    () => {
      throw new TypeError("Failed to fetch"); // what Render's spin-up 503, without CORS headers, looks like
    },
    () => new Response("", { status: 503 }),
    () => Response.json({ status: "ok" }),
  ];
  const fetch = mock.method(globalThis, "fetch", async () => replies.shift()());
  assert.equal(await pollHealth(1, 1000, 5000), true);
  assert.equal(fetch.mock.callCount(), 3);
});

test("an attempt that hangs is abandoned at its timeout, and the poll goes on", async () => {
  let attempts = 0;
  let aborted = false;
  mock.method(globalThis, "fetch", (url, options) => {
    attempts += 1;
    if (attempts === 1) {
      // Never answers: only the attempt's own timeout ends it. Without a signal, this throws, and `aborted` stays false.
      return new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          aborted = true;
          reject(options.signal.reason);
        });
      });
    }
    return Promise.resolve(Response.json({ status: "ok" }));
  });
  assert.equal(await pollHealth(1, 50, 5000), true);
  assert.equal(aborted, true);
  assert.equal(attempts, 2);
});

test("the poll gives up after its time limit", async () => {
  mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  assert.equal(await pollHealth(5, 1000, 30), false);
});

test("every caller in a tab waits on the same poll", async () => {
  fakeApi(() => Response.json({}));
  const first = waitForBackend();
  assert.equal(waitForBackend(), first);
  assert.equal(await first, true);
});
