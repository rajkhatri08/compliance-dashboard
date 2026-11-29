# Compliance Dashboard

Frontend for [Source-Governed RAG](https://github.com/rajkhatri08/source-governed-rag) — a retrieval system for regulatory compliance documents where source governance overrides similarity ranking.

**Live:** https://compliance-dashboard-omega-amber.vercel.app

> The backend runs on a free tier that sleeps after 15 minutes of inactivity. The first load can take up to 2 minutes: each page shows a notice and waits until the backend answers, then loads. Everything after that is fast. If the backend falls asleep while a page is open, a question or a page's data waits for it the same way and is fetched once more. An upload or a governance change shows the error instead, because it may have gone through.

---

## Pages

**Query** — Ask a compliance question. Returns the answer with a gold/silver/bronze tier, a stated reason for that tier, and named warnings for any expired or unapproved source that contributed. When the sources don't hold an answer, the page says "No answer" instead of showing one. A small line says how long the answer took, step by step (retrieval, the governance read, the model, the audit write).

Try: *"how long do we have to report a data breach"* — the corpus contains three sources that disagree, and the governance layer flags which ones shouldn't be trusted.

**Documents** — Inventory of documents showing owner, version, review date and computed governance status, in upload order.
- **History, for everyone:** each document's governance history, saying who approved, revoked, retired or reinstated it, and when.
- **Uploads, for everyone,** and always unapproved.
- **Reviewers only:** approving, revoking, retiring and reinstating, each written through to Postgres.

**Audit** — Every query recorded with its time (in your own time zone), tier, reason, top retrieval distance and warnings, newest first, with a bar chart showing the tier distribution across all logged queries. Each answer lists the exact chunks it used, with their documents' approval and review date as they were when the tier was decided.

**Reviewer sign-in** (in the navigation bar) — paste a reviewer token. The API checks it at once and names its reviewer. The token is kept in the tab's session storage until the tab closes or you sign out. Hiding the buttons from visitors isn't the protection: the API refuses any governance change without a valid token.

---

## Stack

Next.js 16 (App Router) · React · Tailwind CSS · Recharts

Client components throughout, since every page fetches from the API at runtime. State is held with `useState`; pages fetch in `useEffect`.

| File | Role |
|---|---|
| `app/backend.js` | Every call to the API: waits for `/health` first, sends the reviewer's token, turns any failure into a message to show, and, if the backend fell asleep, waits again and resends a read or a question once |
| `app/reviewer.js` | The reviewer's token in session storage (`useSyncExternalStore`) |
| `app/format.js` | The text built from the API's replies: timings, history lines, an audit chunk's governance, times in your own time zone |
| `app/Nav.js`, `app/WakeNotice.js` | The navigation bar with the sign-in, and the notice shown while the backend wakes up |

---

## Running locally

Create `.env.local` with the backend's URL (Next.js reads it when `npm run dev` starts):

```bash
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
```

Then:

```bash
npm install
npm run dev     # http://localhost:3000
npm run lint
npm test        # unit tests of app/backend.js and app/format.js, with Node's own test runner
```
