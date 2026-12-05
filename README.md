# Compliance Dashboard

Frontend for [Source-Governed RAG](https://github.com/rajkhatri08/source-governed-rag) — a retrieval system for regulatory compliance documents where source governance overrides similarity ranking.

**Live:** https://compliance-dashboard-omega-amber.vercel.app

> The backend runs on a free tier that sleeps after 15 minutes of inactivity. The first load can take up to 2 minutes: each page shows a notice and waits until the backend answers, then loads. Everything after that is fast. A tab that hasn't heard from the backend for 10 minutes checks on it again before it sends anything, with the notice if it has to wake. Every request has a time limit. A question or a page's data that gets no reply is sent once more when the backend answers; an upload or a governance change isn't, because it may have gone through, and the page says how to check.

---

## Pages

**Query** — Ask a compliance question. Returns the answer with a gold/silver/bronze tier, a stated reason for that tier, and named warnings for any source that contributed while past its review date ("review overdue") or unapproved. When the sources don't hold an answer, the page says "No answer" instead of showing one. The answer keeps the model's formatting: paragraphs, lists, bold, italics and inline code. Links, images and HTML in it are shown as plain text, never followed or loaded, since an answer can repeat text from an uploaded document. Under it, the **sources** it was drawn from, numbered as the model saw them, so an answer's [2] is the line marked [2], with its document, the heading its passage starts with ("Art. 33 GDPR") and its distance. Under the question box, a note: questions are recorded in the public audit log, so don't include confidential information. The API answers at most 200 questions a day across all visitors; a signed-in reviewer's questions carry the token and are never refused. A small line says how long the answer took, step by step (retrieval, the governance read, the compliance check, the model, the audit write).

Under the answer, the **compliance check** compares the time limits the sources used state, topic by topic.
- **What it describes:** the sources used, not the answer, and it never changes the tier. A refused answer can still have one, and an access question can bring a breach card along when retrieval finds both.
- **One card per topic,** the topic whose source matched the question best first. Each card shows:
  - its status in words: **Gap**, **Uncertain** and **Policies disagree** ask someone to look (red or amber, with a heavier border); **Consistent** and **No regulation in force** only inform (grey);
  - the reason;
  - the regulatory floor, with its document, heading and quote;
  - each internal policy's time limit, standing (in force, review overdue or not approved) and verdict, with its quote.
- **Quotes are shown exactly as the backend verified them,** GDPR's paragraph and sentence numbers included ("1. 1In the case…").
- **Document text is always plain text:** file names, headings, quotes and recipients come from uploaded documents, so none of it is read as Markdown or HTML.

Try: *"how long do we have to report a data breach"*. The corpus contains three sources that disagree: the governance layer flags which ones shouldn't be trusted, and the compliance check shows the retention policy's 30 days to the DPO as a gap against GDPR's 72 hours.

**Documents** — Inventory of documents showing type (regulation or internal policy), owner, version, review date and computed governance status, in upload order.
- **History, for everyone:** each document's governance history, saying who approved, revoked, retired or reinstated it, or changed its type, and when.
- **Uploads, for reviewers only,** and always unapproved. Signed out, the page says "Sign in as a reviewer to upload." where the form was: before the final ship, anyone with the link could upload into production. The uploader picks the type; internal policy is the default. If the document's obligations couldn't be extracted (the model busy, or the provider rejecting the server's access), the message says the compliance check can't use it until they are.
- **Reviewers only:** approving, revoking, retiring, reinstating and changing a document's type, each written through to Postgres. Making a document a regulation revokes its approval, so it needs approving again; making it an internal policy keeps it.
- **Obligations, for reviewers:** the obligations extracted from each document at upload. Each shows its topic, time limit, recipient, summary and verified quote, under the extraction's status (done, failed or not yet), so a reviewer reads them before approving.
- **Flagged documents:** the backend scans each upload for instruction-like text, written to steer an AI model ("ignore previous instructions", "mark the answer GOLD").
  - **On the list:** a flagged document is marked **FLAGGED**, and its flags appear in plain words under its name.
  - **On upload:** the message names them.
  - **On approval:** approving one asks first, naming the flags.
  - **After approval:** the flags stay, since approval doesn't change the text. Answers drawn from a flagged document carry the warning "instruction-like text in source".
  - **What a flag doesn't do:** it never rejects an upload or changes a tier. The scanner catches only plain wordings.

**Audit** — Every query recorded with its time (in your own time zone), tier, reason, top retrieval distance and warnings, newest first, with a bar chart showing the tier distribution across all logged queries. Each answer, formatted as on the Query page, lists the exact chunks it used, numbered as on the Query page, each with its heading and its document's approval and review date as they were when the tier was decided.

Each row also shows the compliance check recorded with its answer:
- **Reports:** each one's status and topic, with the same cards, compact, inside;
- **None comparable:** "no time limits to compare";
- **Older rows:** "not compared (before P2.4)".

**Reviewer sign-in** (in the navigation bar) — paste a reviewer token. The API checks it at once and names its reviewer. The token is kept in the tab's session storage until the tab closes or you sign out. Signed in, the tab's questions also carry the token, so the daily limit never refuses them. Hiding the buttons and the upload form from visitors isn't the protection: the API refuses any upload or governance change without a valid token.

---

## Stack

Next.js 16 (App Router) · React · Tailwind CSS · Recharts

Client components throughout, since every page fetches from the API at runtime. State is held with `useState`; pages fetch in `useEffect`.

| File | Role |
|---|---|
| `app/backend.js` | Every call to the API: waits for `/health` first, and again after 10 quiet minutes; gives each request a time limit; sends the reviewer's token; turns any failure into a message to show; and, if the backend fell asleep, waits again and resends a read or a question once |
| `app/reviewer.js` | The reviewer's token in session storage (`useSyncExternalStore`) |
| `app/format.js` | The text built from the API's replies: timings, history lines, an audit chunk's governance, times in your own time zone, what to do when an upload or a change got no reply, and the compliance check's words: each status, topic, verdict and standing, a claim's time limit and place, and a document's obligations |
| `app/conflicts.js` | The compliance check's cards: under the answer (`ConflictPanel`), on the Audit page, compact (`AuditConflicts`), and one report (`ConflictCard`). Everything taken from a document is drawn as text |
| `app/sources.js` | The sources an answer was drawn from, numbered from [1] as the model saw them (`SourceList`): under the answer, and compact on the Audit page. Every line is drawn as text |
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
npm test        # unit tests of app/backend.js, app/format.js, app/markdown.js, app/conflicts.js and app/sources.js, with Node's own test runner
```
