import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { UNREACHABLE, callApi, currentWait, pollHealth, waitForBackend } from "../app/backend.js";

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
