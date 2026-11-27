# StudyOS

An AI study companion for university students. It organises your courses, plans the days up to your exam, teaches you from **your own materials** with page-level citations, and finds out what you don't understand and why.

- **Organise:** subjects, exams, a materials vault (PDF, Word, PowerPoint, text, web pages, YouTube), and block-based notes.
- **Learn:** a built-in reader (PDF.js) with highlights, "Ask AI" on selected text, clip-to-note, reading tracking and check questions. An AI tutor answers from your materials using RAG, cites `[S1]` sources that open the exact page, and has a Socratic mode.
- **Practise:** spaced-repetition flashcards with confidence ratings, grounded quizzes that show the real answer, Feynman explanations, timed mock exams, and grading of written or photographed answers.
- **Diagnose:** a knowledge graph with real mastery, learning gaps with root-cause tracing through prerequisites, misconceptions from your actual wrong answers, retention risk and calibration.
- **Plan:** a scheduler that fills each day up to your exam, ranked by marks per hour from past papers. It also has rebalancing for missed days, a Pomodoro focus timer that logs sessions, streaks, a score forecast, analytics and an ICS calendar export.

## Quick start (local)

Requirements: Node 20+ and PostgreSQL 14+. pgvector is optional (without it, similarity is computed in Node).

```bash
npm run setup                 # installs server + client dependencies
cp .env.example .env          # then edit DB_PASSWORD, JWT_SECRET, GEMINI_API_KEY
npm run init:db               # creates the database, applies migrations, seeds the demo account
npm run dev                   # API on :5000, client on http://localhost:5173
```

Demo login: `demo@studyos.local` / `demo12345`, or use **Try the demo** on the sign-in page (creates a private demo account).

Without `GEMINI_API_KEY` the app still works: AI features (tutor, generation, grading) return a clear "AI unavailable" message, and search falls back to keywords.

### With Docker (includes PostgreSQL + pgvector)

```bash
export JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
export GEMINI_API_KEY=your_key
docker compose up --build     # http://localhost:5000
docker compose exec app node server/db/seed.js   # optional demo account
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (auto-restart) + Vite client |
| `npm start` | Production server (serves `client/dist` if built) |
| `npm run build` | Build the client |
| `npm run db:migrate` | Apply pending migrations (`-- --reset --yes` drops and recreates everything) |
| `npm run db:seed` | Recreate the demo account |
| `npm test` | API tests (needs a test PostgreSQL; see below) |
| `npm run rag:eval -- --email demo@studyos.local` | Retrieval quality check (Recall@5) |

## Configuration (`.env`)

See `.env.example`. Important values:

| Variable | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection |
| `JWT_SECRET` | 32+ random characters (required in production) |
| `GEMINI_API_KEY` | Google AI Studio key |
| `CHAT_MODEL`, `FAST_MODEL`, `EMBED_MODEL` | Gemini model ids (defaults: `gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemini-embedding-001`) |
| `AI_DAILY_QUOTA` | AI requests per user per day (default 200) |
| `AI_RPM` | Global pacing of Gemini calls per minute (default 12, suits free-tier keys) |
| `CORS_ORIGINS` | Allowed browser origins |

## How it works

```
client (React, Vite)  ──/api──►  Express (server/app.js)
                                   ├─ routes/*  → controllers/*  → services/*
                                   ├─ services/ai/gemini.js      one wrapper for every Gemini call (quota, pacing, retries)
                                   ├─ services/ingestService.js  background ingestion worker (DB-backed queue)
                                   └─ PostgreSQL (migrations in server/db/migrations)
```

**RAG pipeline.** On upload, text is extracted page by page and split into ~600-token chunks that keep their page and heading. Chunks are embedded (768-dim) and stored in `chunks`, with `embedding_v vector(768)` plus an HNSW index when pgvector is installed. Each question is rewritten into a standalone query. The server runs vector search and PostgreSQL full-text search together, merges them with reciprocal rank fusion, and gives the top 8 chunks to Gemini labelled `[S1]..[S8]`. Only the citations the answer actually uses are returned.

**Learning model.** Every quiz answer and flashcard review is evidence for a concept's mastery, which is an exponentially weighted, confidence-adjusted score that decays with time. Gaps are detected from that evidence and from the prerequisite graph. Root-cause tracing asks one diagnostic question per prerequisite until it finds the deepest weak concept. The planner and forecast use the same maths (`server/services/learningMath.js`).

API contract: [`docs/API.md`](docs/API.md). Developer notes: [`docs/DEV_NOTES.md`](docs/DEV_NOTES.md). Roadmap: [`ROADMAP.md`](ROADMAP.md).

## Tests

API tests run against a real PostgreSQL database (never your dev database). By default they expect `localhost:5544`, user `postgres`, password `studyos_test` and database `studyos_test`; override these with `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD` and `TEST_DB_NAME`. For example:

```bash
docker run -d --name studyos-test-db -e POSTGRES_PASSWORD=studyos_test -p 5544:5432 pgvector/pgvector:pg17
npm test
```

AI is disabled in tests unless `TEST_AI=1`. CI (`.github/workflows/ci.yml`) runs the tests and the client build on every push.

## Security notes

- Every query is scoped to the signed-in user; other users' rows return 404.
- XP is only awarded on the server, with daily caps.
- Uploaded files are stored outside the web root and are served only to their owner.
- Web pages fetched for ingestion are fetched with a timeout and size cap, and private network addresses are refused.
- Helmet security headers, CORS allowlist, and rate limits on auth, API and AI routes are all enabled.
- Never commit `.env` or `uploads/` (both are in `.gitignore`).
