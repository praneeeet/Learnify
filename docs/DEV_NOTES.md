# StudyOS v2 — developer notes (for everyone working on the rewrite)

Repo root: `C:\Users\Syed Noorul Hussain\Downloads\StudyOS\StudyOS` (Windows; use Git Bash syntax in shell commands).
Read `docs/API.md` first: it is the contract. `ROADMAP.md` explains the product goals.

## Stack
- Server: Node 24, Express 4, PostgreSQL (pg), zod v4, Gemini via `@google/genai` (wrapped in `server/services/ai/gemini.js`).
- Client: React 18 + Vite 5 + Tailwind 3 (`darkMode: 'class'`), react-router 6, lucide-react, recharts, pdfjs-dist 6, react-markdown + KaTeX.
- Schema: `server/db/migrations/001_core.sql` (+ `002_vector.sql`). Read it before writing SQL. All user-owned tables have `user_id`.

## Ground rules
- Only edit files you own (listed in your brief). Shared files are read-only for you: `server/config/*`, `server/middleware/*`,
  `server/services/ai/gemini.js`, `server/services/{retrievalService,xpService,streakService,learningMath}.js`, `server/routes/index.js`,
  `server/app.js`, `server/server.js`, `server/db/migrate.js`, existing migrations, `server/tests/helpers.js`,
  `client/src/services/api.js`, `client/src/components/{ui,Markdown,Toast}.jsx`, `client/src/context/AuthContext.jsx`, `client/src/hooks/useAsync.js`.
  If you need a change there, put it in your final report instead.
- If a column is genuinely missing you may add an additive migration with your prefix: `010_a_*.sql`, `020_b_*.sql`, `030_c_*.sql`, `040_d_*.sql`
  (then run `DB_PORT=5544 DB_PASSWORD=studyos_test DB_NAME=studyos_test node server/db/migrate.js`).
- Never read or edit `.env`. Never run git commands that change state (no add/commit/checkout/reset/stash/rm).
- The old v1 code is in git for reference only: `git show HEAD:server/controllers/materialsController.js`, `git show HEAD:client/src/pages/PracticePage.jsx`, etc.
  It contained fake behaviour (hardcoded answers, option A always correct, client-side XP) — do not copy that.
- No fake data, no hardcoded demo numbers in features. Empty states instead.
- Every SQL statement touching user data filters by `user_id = req.userId`. Other users' rows → 404.
- ESM, async/await, small focused modules. Comments only where something is non-obvious.

## Databases for development and tests (already running, already migrated)
- **Main test DB** (real PostgreSQL 18, no pgvector): `localhost:5544`, user `postgres`, password `studyos_test`, db `studyos_test`.
- **pgvector DB** (PGlite, single connection): `127.0.0.1:5545`, user `postgres`, any password, db `postgres`. Use `DB_POOL_MAX=1`.
  Only the RAG agent needs it, to check the pgvector code path.

## Running things
- Tests: `npx vitest run server/tests/<yourfile>.test.js` from the repo root. Vitest config points at the 5544 DB and sets `AI_DISABLED=1`.
  Write tests with `newUser()` from `server/tests/helpers.js` (`const { api, user } = await newUser(); await api.post('/api/tasks').send({...})`).
  Always include an isolation test: user B cannot read/modify user A's rows.
- Manual server: `DB_PORT=5544 DB_PASSWORD=studyos_test DB_NAME=studyos_test PORT=<your port> START_WORKERS=0 node server/server.js`
  (run in background, stop it when done). Ports: agent A 5101, B 5102, C 5103, D 5104.
- Real Gemini calls: allowed but keep them few (≤ 10 per agent, final smoke check only). Set `TEST_AI=1` for vitest or omit `AI_DISABLED`
  for the manual server (the server then reads the key from `.env` by itself — you never need to see it). The key is on a free tier:
  ~12 requests/minute (pacing and retries are built into gemini.js), Google Search grounding is NOT available (searchWeb throws `search_unavailable`).
  Models: chat `gemini-3.5-flash`, fast `gemini-3.5-flash-lite`, embeddings `gemini-embedding-001` (768 dims, unit-normalised).
- Client build check: `npm run build --prefix client` (must compile with zero errors).

## Client conventions
- Use only `client/src/services/api.js` for HTTP. `ApiError` has `.status`, `.code`, `.message`.
- UI kit in `client/src/components/ui.jsx`: Button, IconButton, Card, PageHeader, Spinner, PageLoader, EmptyState, ErrorState, Badge,
  masteryTone, ProgressBar, StatCard, Tabs, Field, Input, Textarea, Select, Modal, ConfirmDialog, Skeleton, timeAgo, isoDate, cx.
- `useToast()` from `components/Toast.jsx`; `useAuth()` from `context/AuthContext.jsx` (`user`, `applyXp(res.xp)` after XP-awarding calls, `refreshUser()`).
- `useAsync(fn, deps)` / `useAction(fn)` from `hooks/useAsync.js`.
- `<Markdown text citations onCitation />` renders AI answers with [S1] chips.
- Every page: loading state, error state with retry, empty state, works at 375 px width, dark mode (`dark:` classes), keyboard accessible,
  labelled inputs. Honour the query params listed at the end of docs/API.md.
- Brand colour `#3555F5`. Rounded-3xl cards, slate neutrals — keep the existing look.
