# StudyOS Roadmap

_Last updated: 22 Nov 2026_

## Implementation status (v2, 22 Nov 2026)

Phases 0–7 are implemented in code. All 13 API test files (128 tests) pass, and the client builds. The main flows were clicked through in a browser against a seeded demo account (desktop and 375 px):
- dashboard, planner and plan generation, materials, PDF and slides upload and ingestion, the reader;
- the streamed tutor answer with citations, a quiz answer, gaps, graph, past papers, analytics, settings.

**Needs you**
- [ ] Rotate the Gemini key and the JWT secret. `.env` was pushed to GitHub before v2. If the repo is public, also remove `.env` and `uploads/` from the git history (`git filter-repo`).
- [ ] Set `DB_PASSWORD` in `.env` to your local PostgreSQL 18 password, then run `npm run init:db`. The old value does not work with your local server.

**Built but not yet tried with real AI calls:** scanned-PDF transcription, photo answer grading, Feynman grading, Socratic mode, follow-up question rewriting.

**Free-tier limits seen while testing**
- `gemini-3.5-flash` allows about 20 requests per day. StudyOS switches to `gemini-3.5-flash-lite` automatically when that runs out.
- Google Search grounding is not available on this key. "Find resources" shows search links instead of live web results.

**Not done (deliberately deferred or smaller than planned)**
- [ ] FSRS scheduling (an SM-2 variant with confidence is used).
- [ ] Email and web-push reminders (in-app notifications only).
- [ ] PWA / offline mode.
- [ ] S3/R2 file storage (local `uploads/`).
- [ ] Sentry and an OpenAPI spec (structured console logs and `docs/API.md` instead).
- [ ] TanStack Query (pages refetch on mount instead).
- [ ] Resuming a mock exam after a page refresh.
- [ ] Renaming a concept from the graph.
- [ ] Touch drag-reorder in notes (keyboard and menu reorder work).
- [ ] Upload progress percentage.
- [ ] The planner leaves late-week days under-filled once each topic's session cap is reached.
- [ ] Phase 8 (course spaces, sharing, Anki import, mobile app).

**Changed from this plan:** background jobs use a PostgreSQL-backed in-process queue instead of pg-boss, and the notes editor is custom-built instead of TipTap.

## Part 1: Analysis

### What was checked
- All server code, the schema and the seed data.
- All 9 React pages, with the main findings re-checked against the code.
- The client builds cleanly (Vite, 294 kB of JavaScript).
- Git has one commit ("stage 1 : commit"), and it has been pushed to `origin/main` on GitHub.

### Dependency note
The lock file installs **pdf-parse 2.4.5** and **@google/genai 3.0.0**, which match the code. But `package.json` still asks for `pdf-parse ^1.1.1` and `@google/genai ^0.1.2`, and the root `node_modules` folder is deleted in the working copy. The next `npm install` will install the old versions and break both PDF parsing and the AI calls.

### Scope
**Vision:** an AI study companion for university students. It organises their courses, plans towards an exam date, teaches from their own materials, and finds and fixes what they don't understand.

**First users:** university students preparing for semester exams. Start with one university or exam type.

| Area | Modules |
|---|---|
| Organise | Subjects, materials vault, notes |
| Learn | Built-in reader/browser, AI tutor that answers from your materials (RAG) |
| Practise | Flashcards with spaced repetition, quizzes, Feynman teach-back, written answers |
| Diagnose | Knowledge graph, learning gaps, readiness score, misconceptions |
| Plan | Exams, planner, focus sessions, streaks |

**Not in version 1:** native mobile apps, LMS integrations (Moodle, Google Classroom), payments, teacher dashboards.

### Status by module
| Module | Status | What's wrong |
|---|---|---|
| Auth | Partly works | No token, a bad token or "guest mode" all act as user 1. The sidebar sign-out doesn't clear the session ([Sidebar.jsx:89](client/src/components/layout/Sidebar.jsx)). No route guards, no password reset. |
| Dashboard | Partly works | "Hours this week" counts all-time hours. New tasks are always 25 min and "General". No edit or delete. |
| Materials | Partly works | Upload, link, delete and AI extraction work. Uploads always go to your first subject. The drag-and-drop zone ignores drops. "Preview" shows only the summary. Only 5,000 characters are kept. |
| Reader / browsing | Missing | Links are scraped with a regex. There's no document viewer. |
| Notes | Partly works | To-do ticks are never saved ([NotesPage.jsx:223](client/src/pages/NotesPage.jsx)). No edit or delete. New blocks are always bullets. |
| Chat | Mostly fake | Pastes everything into the prompt. Sources are hardcoded, and canned answers appear when the AI fails. It ignores the `?q`, `?doc` and `?topic` links that other pages send. |
| Practice | Works, but has a serious bug | The server never sends the correct answer, so the client marks **option A as correct** every time ([PracticePage.jsx:534](client/src/pages/PracticePage.jsx)). Flashcards cycle through all cards instead of the ones due. Rating buttons show fixed intervals. |
| Gaps | Mostly fake | The "heal this gap" quiz is static: **clicking A always heals the gap** ([GapsPage.jsx:542](client/src/pages/GapsPage.jsx)). Misconceptions and retention risks are hardcoded. "Scan" is a timer. |
| Planner | Partly works | Tasks move between columns with buttons, not drag and drop. "Replan" does nothing. The exam date is free text. No calendar. |
| Graph | Partly works | Shows every user's concepts. The detail panel text is the same for every node. "Rearrange" does nothing. No zoom. |
| XP / streaks | Broken | XP is **awarded twice in 6 flows** (server and client both add it), and anyone can add any amount through `/user/xp`. The streak never updates. Focus sessions aren't saved. |
| Infrastructure | Weak | Two apps in one repo. No migrations, no tests that run, no CI, no `.gitignore`, no mobile layout, no error boundary. |

### Fix these before anything else
1. **Secrets and personal files are on GitHub.** The pushed repo contains:
   - `.env`: the Gemini key, the JWT secret and the database password;
   - `uploads/`: including personal documents;
   - 12,997 `node_modules` files (50 MB).
2. **Users aren't separated.** Anyone can act as user 1. Task and note endpoints don't check who owns the item. Concepts and quizzes are shared across all users.
3. **Practice and Gaps reward wrong answers:** option A is marked correct in Practice, and clicking A heals any gap.
4. **XP is double-counted** and can be edited from the browser.
5. **The `package.json` versions don't match what's installed** (see the dependency note above).

## Part 2: The plan

| Phase | Goal | Effort (1 developer) | Milestone |
|---|---|---|---|
| 0 | Safety and repo cleanup | 1–2 days | |
| 1 | Foundation: make what exists correct | ~1.5 weeks | **M1: Trustworthy MVP** |
| 2 | Learn from materials: ingestion, RAG, reader | ~2 weeks | **M2: Study from your own materials** |
| 3 | A real learning engine | ~1–1.5 weeks | |
| 4 | A real planner | ~1–1.5 weeks | **M3: Full study loop** |
| 5 | Distinctive features | ~3–4 weeks | **M4: Beta** |
| 6 | Product polish | ~1.5–2 weeks | |
| 7 | Production readiness | ~1–1.5 weeks | **M5: Launch** |
| 8 | Growth | After launch | |

**Total: about 12–15 weeks for one full-time developer.**

### Phase 0: Safety and repo cleanup (1–2 days)
- [ ] **Rotate the Gemini key** in Google AI Studio. Also change the JWT secret and the database password.
- [ ] Add a `.gitignore` (`.env`, `node_modules/`, `uploads/`, `client/dist/`) and remove those files from git tracking. Add a `.env.example`.
- [ ] If the repo is public now, or ever will be, remove `.env` and `uploads/` from git history with `git filter-repo`, then force-push. This rewrites history, so do it carefully.
- [ ] Set `pdf-parse` to `^2.4.5` and `@google/genai` to `^3.0.0` in `package.json`, reinstall, and commit the lock file.
- [ ] Delete the old root `server.js` and `views/`, and drop the `ejs` and `cookie-session` dependencies.
- [ ] Add one `npm run dev` command that starts both server and client, plus a setup README.

**Done when:** a fresh clone runs with `npm install`, `npm run init:db` and `npm run dev`, and the repo contains no secrets or personal files.

### Phase 1: Foundation (~1.5 weeks)
**Backend**
- [ ] **Auth:** require a valid login everywhere except login, sign-up and the health check. Remove the user-1 fallback and guest mode, or replace guest mode with a demo account that has its own separate data. Add password rules.
- [ ] **Separate users:**
  - add `user_id` to concepts, prerequisites and quiz questions;
  - filter every query by user;
  - check ownership on tasks (toggle, status, delete), notes, blocks, flashcards and materials;
  - give concepts unique IDs (UUIDs) so one user's upload can't overwrite another's.
- [ ] **Migrations:** use node-pg-migrate. `schema.sql` becomes migration `001_init`.
- [ ] **Validation and errors:** check request bodies with zod, add one central error handler, and use the same response shape everywhere.
- [ ] **XP rules:** one server-side `awardXp(user, event)` function with a fixed points table and daily caps, logged in an `xp_events` table. Remove `/user/xp`.
- [ ] **Quizzes:** return the correct answer in the attempt response, never before the user answers.
- [ ] **Uploads:** put each upload's inserts in one transaction, add a subject picker, check file size and type, store relative paths, and serve files only to their logged-in owner.
- [ ] **Streaks:** calculate them from real daily activity.

**Frontend**
- [ ] Add a `ProtectedRoute`, log out automatically on a 401 response, and fix the sidebar sign-out.
- [ ] Use **TanStack Query** for data fetching, so a task added on one page shows up everywhere without a reload.
- [ ] Remove every client-side `addXP` call; just show the XP the server returns.
- [ ] Show the real correct answer in Practice. Make gap healing use real questions for that concept.
- [ ] Make cross-page links work: Chat reads `?q`, `?doc` and `?topic`; Practice reads `?subject` and `?concept`; Materials, Notes and Gaps read `?q`.
- [ ] **Notes:** save to-do ticks; edit, delete and reorder blocks; let users choose the block type.
- [ ] Add edit and delete for tasks, subjects, flashcards and notes, and rename for materials.
- [ ] Add loading, error and empty states, an error boundary and a 404 page.
- [ ] Make it work on phones: a collapsible sidebar and mobile navigation. Make modals accessible.
- [ ] Add API tests for auth and ownership (Vitest and Supertest), and fix `test-production-ready.js`.

**Done when:** two users see only their own data, nothing in Practice or Gaps is faked, XP is correct, and the app works at phone width.

### Phase 2: Learn from materials (~2 weeks)
- [ ] **Background ingestion** with **pg-boss**, a job queue that runs on PostgreSQL so no Redis is needed. Each material shows pending, processing, ready or failed, with retries.
- [ ] **Text extraction:**
  - PDFs page by page (pdf-parse v2 already does this);
  - DOCX files, and PPTX one slide at a time;
  - web pages with Readability and jsdom;
  - YouTube transcripts;
  - OCR (tesseract.js) for scanned PDFs.
- [ ] **pgvector:** a `chunks` table with vector and keyword indexes, using Gemini embeddings (768 dimensions).
- [ ] **Search:** vector and keyword search together, merged by rank. Searches can be limited to one document, follow-up questions are rewritten so they make sense on their own, and recent chat history is used.
- [ ] **Answers:**
  - every claim cites a source like `[S1]`, and the AI says "not in your materials" when it can't find the answer;
  - remove the canned fallback answers;
  - stream replies, and render markdown and LaTeX.
- [ ] **Generate from the whole document:** summaries, concepts, flashcards and quizzes, each with its source page.
- [ ] **Built-in reader:**
  - a PDF.js viewer and a clean reading view for web pages;
  - citations open at the exact page with the passage highlighted;
  - highlights and annotations are saved;
  - select text to "Ask AI", "Make flashcard" or "Clip to note".
- [ ] Notes are indexed for search too.
- [ ] An evaluation set of test questions, plus a script that scores search quality.

**Done when:** answers cite real pages, clicking a citation opens that page, and the right passage is in the top 5 results for at least 80% of the test questions.

#### How RAG works here
```
INGESTION (when a file, link or note is added; runs in the background)
  file/URL -> extract text page by page -> split into chunks (~600 tokens, keep page + heading)
           -> Gemini embeddings (768 dims) -> INSERT into chunks (pgvector + full-text index)

ANSWERING (each chat message)
  question -> rewrite follow-ups as a standalone question -> embed it
           -> search two ways: vector top 30 + keyword top 30, filtered by user / doc
           -> merge the lists (reciprocal rank fusion) -> top 8 chunks labelled [S1]..[S8]
           -> Gemini answers from those chunks only, citing [S#]
           -> return the answer + only the sources it cited (material, page, link)
```

New server files: `services/extractors.js`, `services/chunker.js`, `services/embeddingService.js`, `services/ingestService.js`, `services/retrievalService.js`, migration `002_rag.sql`. Rewrite `generateChatReply` in `services/aiService.js`.

pgvector has no Windows installer. Either run `pgvector/pgvector:pg17` in Docker, or build pgvector with `nmake` against the local PostgreSQL 17.

### Phase 3: A real learning engine (~1–1.5 weeks)
- [ ] **Flashcards:**
  - log every review in a `review_logs` table;
  - show a due queue ("12 cards due");
  - show the real next interval.
  - Optionally switch from SM-2 to **FSRS**, the newer scheduling algorithm Anki now uses.
- [ ] **Mastery per concept**, calculated from quiz attempts and reviews, and decaying over time.
- [ ] **Quiz attempts record** response time and how confident the user was.
- [ ] **Gaps:**
  - detected from real data (low mastery, errors, weak prerequisites), with computed severity;
  - healing needs several correct answers across two sessions.
- [ ] **Misconceptions** generated from the wrong options users actually pick, each with a citation from their materials.
- [ ] **Retention risk** from a forgetting curve and each card's next review date.
- [ ] **Readiness** from mastery, weighted by how much of the syllabus it covers.
- [ ] **Graph:** per user, coloured by real mastery, with zoom and pan, editable prerequisites, and real stats per node.

**Done when:** every number on the Gaps and Graph pages comes from attempts and reviews, with nothing seeded.

### Phase 4: A real planner (~1–1.5 weeks)
- [ ] An **`exams` table** with name, real date, subjects and syllabus. Support several exams, with a countdown.
- [ ] **Saved focus sessions** (`study_sessions`): configurable lengths, linked to a task or concept. Streaks and weekly hours come from these.
- [ ] **A real scheduler:**
  - spreads work over the days left: due cards, gap fixes, unread material, revision;
  - respects the user's daily hours and busy days;
  - replans after a missed day.
- [ ] **Views:** today, week and calendar, with drag and drop in both the board and the calendar (dnd-kit).
- [ ] **Task fields:** due date, estimate, linked concept, priority.
- [ ] **ICS export** for adding the plan to any calendar app.

**Done when:** setting an exam date produces a day-by-day plan that updates itself after a missed day.

### Phase 5: Distinctive features (~3–4 weeks)
| # | Feature | Effort |
|---|---|---|
| 1 | **Root-cause tracing:** a wrong answer leads to testing its prerequisites until the real gap is found | 3–4 days |
| 2 | **The browser fetches the fix:** search the web and YouTube for the weak concept, rank results, open them in the reader, finish with a check question | 4–5 days |
| 3 | **Planner ranked by marks per hour:** past papers are mapped to topics to learn how often each appears and how many marks it carries | 5–6 days |
| 4 | **Written-answer grading:** typed or photographed handwriting (Gemini vision), graded against the expected points | 4–5 days |
| 5 | **Confidence tracking:** "sure but wrong" answers get reviewed harder, with a dashboard showing where users overestimate themselves | 1–2 days |
| 6 | **Score forecast:** predicted score today and on exam day, plus the actions that would raise it most | 2–3 days |
| 7 | **Reader that notices how you read:** time spent, skipped sections, check questions before key parts | 3 days |
| 8 | **Socratic tutor:** voice teach-back where the AI asks follow-up questions instead of giving answers | 2–3 days |
| 9 | **Lecturer-vs-AI check:** flags where the AI's answer disagrees with the lecturer's notes | 1–2 days |

Build order: 1 and 2 first, then 3, then 4, then 5 and 6, then 7, 8 and 9. For the beta, items 1–4 are enough.

### Phase 6: Product polish (~1.5–2 weeks)
- [ ] **Search everywhere** (keyword and meaning) from a Ctrl+K command palette.
- [ ] **A proper notes editor** (TipTap or BlockNote) with markdown, LaTeX, code, images, and links back to materials.
- [ ] **An analytics page:** study time, accuracy trends, upcoming cards due.
- [ ] **Reminders** by web push or email, for due cards and the day's plan.
- [ ] **Onboarding:** create an exam, upload the syllabus, get a plan generated.
- [ ] **Settings and profile:** name, password, focus-timer lengths, daily hours, data export, account deletion.
- [ ] Dark mode, plus a **PWA** (installable, flashcards work offline).
- [ ] A timed **mock exam** mode.
- [ ] An accessibility pass.

### Phase 7: Production readiness (~1–1.5 weeks)
- [ ] **Security:**
  - security headers (helmet);
  - rate limits, especially on AI endpoints;
  - a CORS allowlist;
  - checking that uploaded files really are the type they claim;
  - prompts that treat document text as data, never as instructions.
- [ ] **AI cost control:** a daily quota per user, caching, batched embeddings, the cheapest suitable model for each job, and token logging.
- [ ] **Testing:**
  - unit tests for flashcard scheduling, the planner and mastery;
  - API tests;
  - end-to-end tests with Playwright: sign up, upload, chat, quiz, plan.
- [ ] **CI** with GitHub Actions: lint, test and build on every push.
- [ ] **Monitoring:** structured logs (pino), error tracking (Sentry), health checks.
- [ ] **Deployment:** Docker Compose (app plus PostgreSQL with pgvector), S3 or R2 storage for uploads, backups, HTTPS and a domain.
- [ ] **Privacy:** a privacy policy, data export and deletion, and sending personal documents to the AI only when needed.
- [ ] **Docs:** README, API docs (OpenAPI), contributing guide.

### Phase 8: Growth (after launch)
- [ ] **Shared course spaces:** materials, past papers, and anonymous stats for the whole class.
- [ ] Share and copy flashcard decks, and import Anki decks (`.apkg`).
- [ ] Study groups and challenges.
- [ ] A mobile app (Expo, or the PWA wrapped with Capacitor).
- [ ] A teacher or TA view, possibly paid.
- [ ] **Monetisation:** a free tier with an AI quota, and paid unlimited grading and resource fetching.

## Part 3: Tech choices
| Area | Choice | Why |
|---|---|---|
| Database | PostgreSQL + pgvector | One database for app data and the search vectors |
| Migrations | node-pg-migrate | Versioned schema changes |
| Background jobs | pg-boss | Runs on PostgreSQL, no Redis needed |
| Validation | zod | Checks every request body |
| Client data | TanStack Query | Caching and automatic refresh across pages |
| Notes editor | TipTap / BlockNote | Rich text, markdown, LaTeX |
| Reader | PDF.js + Readability | Page-accurate citations and clean web pages |
| Drag and drop | dnd-kit | Board and calendar |
| Tests | Vitest, Supertest, Playwright | Unit, API, end-to-end |
| Monitoring | pino, Sentry | Logs and error tracking |
| Deployment | Docker Compose | Same setup locally and on a server |

**New tables:** `exams`, `exam_subjects`, `study_sessions`, `chunks`, `chunk_concepts`, `highlights`, `review_logs`, `xp_events`, `past_papers`, `paper_questions`, `question_concepts`, `answer_submissions`.

**Changed tables:** `user_id` on concepts, prerequisites and quiz questions; confidence and response time on quiz attempts; ingest status on materials.

## Part 4: Risks
- **AI cost and quotas:** use quotas, caching and batching, and the cheapest model that does the job well.
- **AI making things up:** require citations, and say "not in your materials" rather than guess.
- **Copyright on fetched web content:** store links and short excerpts, not full copies, and follow robots.txt.
- **Privacy of student uploads:** encrypted storage, account deletion, and no uploads in git.
- **Too much scope for one developer:** keep the beta to Phases 0–4 plus distinctive features 1–4. Everything else can wait.
