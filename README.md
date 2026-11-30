# Compliance Dashboard

Frontend for [Source-Governed RAG](https://github.com/rajkhatri08/source-governed-rag) — a retrieval system for regulatory compliance documents where source governance overrides similarity ranking.

**Live:** https://compliance-dashboard-omega-amber.vercel.app

> The backend runs on a free tier that sleeps after 15 minutes of inactivity. The first load can take up to 2 minutes: each page shows a notice and waits until the backend answers, then loads. Everything after that is fast. A tab that hasn't heard from the backend for 10 minutes checks on it again before it sends anything, with the notice if it has to wake. Every request has a time limit. A question or a page's data that gets no reply is sent once more when the backend answers; an upload or a governance change isn't, because it may have gone through, and the page says how to check.

---

## Pages

**Query** — Ask a compliance question. Returns the answer with a gold/silver/bronze tier, a stated reason for that tier, and named warnings for any expired or unapproved source that contributed. When the sources don't hold an answer, the page says "No answer" instead of showing one. The answer keeps the model's formatting: paragraphs, lists, bold, italics and inline code. Links, images and HTML in it are shown as plain text, never followed or loaded, since an answer can repeat text from an uploaded document. A small line says how long the answer took, step by step (retrieval, the governance read, the model, the audit write).

Try: *"how long do we have to report a data breach"* — the corpus contains three sources that disagree, and the governance layer flags which ones shouldn't be trusted.

**Documents** — Inventory of documents showing type (regulation or internal policy), owner, version, review date and computed governance status, in upload order.
- **History, for everyone:** each document's governance history, saying who approved, revoked, retired or reinstated it, or changed its type, and when.
- **Uploads, for everyone,** and always unapproved. The uploader picks the type; internal policy is the default.
- **Reviewers only:** approving, revoking, retiring, reinstating and changing a document's type, each written through to Postgres. Making a document a regulation revokes its approval, so it needs approving again; making it an internal policy keeps it.

**Audit** — Every query recorded with its time (in your own time zone), tier, reason, top retrieval distance and warnings, newest first, with a bar chart showing the tier distribution across all logged queries. Each answer, formatted as on the Query page, lists the exact chunks it used, with their documents' approval and review date as they were when the tier was decided.

**Reviewer sign-in** (in the navigation bar) — paste a reviewer token. The API checks it at once and names its reviewer. The token is kept in the tab's session storage until the tab closes or you sign out. Hiding the buttons from visitors isn't the protection: the API refuses any governance change without a valid token.

---

## Stack

Next.js 16 (App Router) · React · Tailwind CSS · Recharts

Client components throughout, since every page fetches from the API at runtime. State is held with `useState`; pages fetch in `useEffect`.

| File | Role |
|---|---|
| `app/backend.js` | Every call to the API: waits for `/health` first, and again after 10 quiet minutes; gives each request a time limit; sends the reviewer's token; turns any failure into a message to show; and, if the backend fell asleep, waits again and resends a read or a question once |
| `app/reviewer.js` | The reviewer's token in session storage (`useSyncExternalStore`) |
| `app/format.js` | The text built from the API's replies: timings, history lines, an audit chunk's governance, times in your own time zone, and what to do when an upload or a change got no reply |
| `app/markdown.js` | An answer's Markdown, drawn: paragraphs, line breaks, lists, bold, italics, inline code. Everything else (links, images, HTML) is shown as plain text |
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
npm test        # unit tests of app/backend.js, app/format.js and app/markdown.js, with Node's own test runner
```
