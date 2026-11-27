# Learnify (StudyOS v2) — Complete System Architecture & Module Guide

> **Who this is for:** Anyone on the team (especially beginners to React, Node/Express, PostgreSQL, or AI/RAG) who needs to understand **how the frontend, backend, database, AI/LLM, and vector search connect**, **how every module works**, and **where to edit code during a viva or demo**.
>
> **Naming note:** The user-facing UI is branded **Learnify**, while the repository folder, npm package (`studyos`), internal storage keys (`studyos_token`), and default database name (`studyos_db`) use **StudyOS**.

---

## 1. System Overview & How Everything Connects

Learnify is a full-stack web application split into **three layers**:

```
┌─────────────────────────────────────────────────────────────────────────┐
│  1. FRONTEND (Browser)                                                  │
│     React 18 + Tailwind CSS + Vite (http://localhost:5173)              │
│     - Renders UI pages, PDF viewer, charts, and knowledge graph         │
│     - Calls backend via client/src/services/api.js                      │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTP / JSON / SSE (/api/*)
                                    │ (Vite proxy forwards /api → :5000)
┌───────────────────────────────────▼─────────────────────────────────────┐
│  2. BACKEND (Node.js Server)                                            │
│     Express 4 API + Background Worker (http://localhost:5000)           │
│     - Routes → Middleware (JWT Auth, Rate Limit, Zod) → Controllers     │
│     - Services: RAG, Learning Math, Scheduler, Past Papers, XP/Streaks  │
│     - Single AI Gateway: server/services/ai/gemini.js (+ openrouter.js) │
└───────────┬───────────────────────────────────────────┬─────────────────┘
            │ SQL (pg driver pool)                      │ HTTPS (REST/SSE)
            ▼                                           ▼
┌─────────────────────────────────┐       ┌───────────────────────────────┐
│  3. DATABASE (PostgreSQL 17)    │       │  4. LLM PROVIDER              │
│     - 27 relational tables      │       │     Google Gemini API         │
│     - tsvector full-text index  │       │     OR OpenRouter API         │
│     - pgvector HNSW (optional)  │       │     (Text, JSON, SSE, Vision) │
│       or REAL[] Node fallback   │       └───────────────────────────────┘
└─────────────────────────────────┘
```

### Request Flow Step-by-Step (Frontend → Backend → Database → Back)
1. **User clicks a button in React** (e.g., creating a task or opening `/materials`).
2. **`client/src/services/api.js`** sends `fetch('/api/tasks', ...)` with the saved JWT token in `Authorization: Bearer <token>`.
3. **Vite Dev Proxy (`client/vite.config.js`)** sees `/api` on port `5173` and forwards it to `http://localhost:5000/api`. *(In production `npm start`, Express serves the built `client/dist/` folder directly on port `5000`.)*
4. **Express (`server/app.js` → `server/routes/index.js`)** runs security headers (`helmet`), CORS, and request logging, then routes to the matching file in `server/routes/`.
5. **Middleware (`server/middleware/`)**:
   * `requireAuth` (`auth.js`) verifies the JWT token and attaches `req.userId`.
   * `apiLimiter` / `aiLimiter` (`rateLimit.js`) prevents abuse.
   * `validate(...)` (`validate.js`) checks `params`, `query`, and `body` using **Zod** schemas (returning `400 validation_error` if invalid).
6. **Controller (`server/controllers/*.js`)** handles HTTP input/output and delegates business logic to **Services (`server/services/*.js`)**.
7. **Database (`server/config/db.js`)** executes parameterized SQL (`$1, $2, ...`) using `pg` connection pooling (`query()`) or ACID transactions (`withTransaction()`). Every user-data query filters by `user_id = req.userId`.
8. **Response** returns camelCase JSON (e.g., `{ task }`), and `api.js` updates React state on screen.

---

## 2. Internal Tools, Libraries & Stack

### Frontend (`client/package.json`)
| Tool / Library | Version | Purpose in Learnify |
|---|---|---|
| **React** | `18.3.1` | Component UI library (`useState`, `useEffect`, Contexts). |
| **React Router DOM** | `6.26.0` | Client-side page routing (`/dashboard`, `/materials/:id`, `/chat`, etc.) and URL query params (`?subject=`, `?doc=`, `?scope=`). |
| **Vite** | `5.3.5` | Dev server with Hot Module Replacement (HMR) + production bundler (`client/dist`). |
| **Tailwind CSS** | `3.4.7` | Utility-first styling with `darkMode: 'class'` for light/dark themes. |
| **Lucide React** | `0.383.0` | Clean SVG icons across navigation, cards, and modals. |
| **PDF.js (`pdfjs-dist`)** | `6.5.438` | Renders PDF pages in-browser with selectable text layers (`PdfViewer.jsx`). |
| **React Markdown + KaTeX** | `10.1.0` / `0.19.1` | Renders AI answers and notes with GFM tables (`remark-gfm`) and LaTeX math (`remark-math` + `rehype-katex`). |
| **Recharts** | `2.12.7` | Charts on `/analytics` (study minutes, review load, accuracy trends). |

### Backend (`package.json`)
| Tool / Library | Version | Purpose in Learnify |
|---|---|---|
| **Node.js (ESM)** | `>=20` | JavaScript runtime (`"type": "module"`, auto-reloads in dev with `node --watch-path=server`). |
| **Express** | `4.19.2` | HTTP API framework, static serving, and SSE streaming. |
| **PostgreSQL (`pg`)** | `8.23.1` | Connection pool, SQL queries, transactions, custom date/bigint type parsers (`server/config/db.js`). |
| **Zod** | `4.6.7` | Runtime validation for request bodies, query strings, route params, and LLM inputs. |
| **`@google/genai`** | `3.0.0` | Official Google Gemini SDK (text, structured JSON schema, SSE streaming, embeddings, vision, YouTube). |
| **Native `fetch` (OpenRouter)** | Node built-in | OpenAI-compatible HTTP/SSE adapter (`server/services/ai/openrouter.js`) when using `OPENROUTER_API_KEY`. |
| **Multer** | `2.5.0` | Multipart file uploads saved to `uploads/<userId>/` (`server/middleware/upload.js`). |
| **`pdf-parse`** | `2.4.5` | Extracts text page-by-page from digital PDFs (`server/services/extractors.js`). |
| **`@mozilla/readability` + `jsdom`** | `0.6.0` / `29.1.1` | Cleans HTML web articles into readable study text (with SSRF private-IP blocking). |
| **`jsonwebtoken` + `bcryptjs`** | `9.0.3` / `3.0.3` | JWT authentication tokens (`14d` expiry) and salted password hashing. |
| **Helmet + CORS + Rate Limit** | `8.3` / `2.8` / `8.7` | CSP security headers, origin allowlist, and per-user/IP rate limits. |
| **Vitest + Supertest** | `5.1.1` / `7.3.2` | 13 automated API integration test suites (`server/tests/*.test.js`). |

---

## 3. Repository Structure

```text
StudyOS/
├── client/                         # React Frontend
│   ├── index.html                  # HTML entry, favicon, dark-mode pre-boot script
│   ├── vite.config.js              # Dev server (:5173) & /api proxy to :5000
│   └── src/
│       ├── App.jsx                 # Route definitions & lazy-loaded pages
│       ├── context/                # Global AuthContext, ThemeContext, TimerContext
│       ├── hooks/useAsync.js       # Reusable async loading/error/action hooks
│       ├── services/api.js         # Central HTTP + SSE client
│       ├── components/
│       │   ├── ui.jsx              # Shared Button, Card, Modal, Badge, Input, Select
│       │   ├── layout/             # AppLayout, Sidebar (+ Subjects), Topbar
│       │   ├── CommandPalette.jsx  # Ctrl+K global search & navigation
│       │   ├── FocusTimer.jsx      # Pomodoro widget synced with TimerContext
│       │   └── <feature>/          # Feature subcomponents (chat, reader, graph, gaps, practice, planner, notes, materials, papers, dashboard)
│       └── pages/                  # 15 route pages
├── server/                         # Node.js Backend
│   ├── server.js                   # Entry: runs DB migrations, starts Express & ingest worker
│   ├── app.js                      # Express setup: Helmet, CORS, logging, /api/health, static dist
│   ├── config/
│   │   ├── env.js                  # Loads .env & selects Gemini vs OpenRouter provider
│   │   └── db.js                   # pg Pool, withTransaction(), hasVector()
│   ├── db/
│   │   ├── migrate.js              # Sequential SQL migration runner + UTF-8 DB creator
│   │   ├── seed.js                 # Seeds demo@studyos.local / demo12345
│   │   └── migrations/             # 001_core.sql, 002_vector.sql, 020_b_ingest.sql, 030_learning_scope.sql
│   ├── middleware/                 # auth.js, validate.js, rateLimit.js, upload.js, errors.js
│   ├── routes/                     # 26 Express route modules mounted in routes/index.js
│   ├── controllers/                # 26 request/response handlers
│   ├── services/                   # Core business logic & AI wrapper (services/ai/)
│   ├── eval/ragEval.js             # Recall@k and MRR retrieval benchmark
│   └── tests/                      # Vitest + Supertest integration suite
└── uploads/                        # User-uploaded files & answer photos (gitignored)
```

---

## 4. Database Schema (`server/db/migrations/`)

Applied automatically on server startup by `server/db/migrate.js` (`schema_migrations` tracks applied files):

### A. Users, Gamification & AI Accounting
* **`users`**: `id`, `email` (unique), `password_hash`, `name`, `avatar_text`, `xp`, `streak_days`, `longest_streak`, `last_active_date`, `daily_hours`, `focus_minutes`, `break_minutes`, `busy_weekdays` (`INT[]`), `theme`, `onboarded`.
* **`xp_events`**: Audit log (`user_id`, `event`, `amount`, `ref_id`, `created_at`) enforcing server-side XP rules and daily caps.
* **`ai_usage`**: `(user_id, day)` primary key tracking daily `requests`, `tokens_in`, and `tokens_out` (`AI_DAILY_QUOTA`, default 200/day).
* **`notifications`**: In-app reminders (`kind`, `title`, `body`, `link`, `dedupe_key`, `read_at`) generated idempotently per day.

### B. Courses, Exams, Tasks & Focus Sessions
* **`subjects`**: `id`, `user_id`, `name`, `category`, `color`.
* **`exams`** & **`exam_subjects`**: Exams (`name`, `exam_date`, `notes`) linked M:N to subjects via `(exam_id, subject_id)`.
* **`tasks`**: `title`, `minutes`, `status` (`todo` | `in_progress` | `done`), `priority` (`1..3`), `kind` (`custom` | `review` | `gap` | `reading` | `practice` | `revision` | `past_paper`), `source` (`user` | `planner` | `gap` | `chat` | `resource`), `due_date`, `scheduled_date`, `completed_at`, optional links to `subject_id`, `concept_id`, `exam_id`, `material_id`.
* **`study_sessions`**: Logged Pomodoro blocks (`kind`: `focus` | `break`, `started_at`, `ended_at`, `minutes`, linked to optional task/subject/concept).

### C. Materials, Reader, Notes & RAG Chunks
* **`materials`**: `user_id`, `subject_id`, `name`, `type` (`PDF`, `DOCX`, `SLIDES`, `TXT`, `MD`, `CODE`, `DATA`, `LATEX`, `LINK`, `VIDEO`), `kind` (`material` | `past_paper` | `syllabus`), `source_url`, `file_path`, `page_count`, `summary`, `ingest_status` (`pending` | `processing` | `ready` | `failed`), `ingest_progress`, `ingest_error`, `ingest_started_at`, `chunk_count`.
* **`highlights`**: Saved passage highlights & margin notes (`material_id`, `page`, `text`, `note`, `color`).
* **`reading_progress`**: Tracks `(user_id, material_id, page)` total `seconds_spent` plus `day` / `day_seconds` (for daily reading XP and skipped-page detection).
* **`notes`** & **`note_blocks`**: Block-based notes (`h1`, `h2`, `text`, `bullet`, `todo`, `callout`, `quote`, `code`) ordered by `order_index`.
* **`chunks`**: Stores text segments from either a `material_id` or `note_id` (`CHECK (material_id IS NOT NULL OR note_id IS NOT NULL)`):
  * `page`, `heading`, `content`, `token_est`
  * `tsv` (`tsvector` generated column with GIN index `idx_chunks_tsv` for PostgreSQL English full-text search)
  * `embedding` (`REAL[]` array — always present)
  * `embedding_v` (`vector(768)` with HNSW cosine index `idx_chunks_embedding_v` — added by `002_vector.sql` when `pgvector` is installed)
* **`chunk_concepts`**: M:N join table linking chunks to concepts (`chunk_id`, `concept_id`).

### D. Knowledge Graph, Practice, Diagnosis & Chat
* **`concepts`**: `id`, `user_id`, `subject_id`, `source_material_id`, `label` (unique case-insensitively per user: `uq_concepts_user_label`), `description`, `mastery` (`0..100`), `evidence_count`, `mastery_updated_at`, `pos_x`, `pos_y`.
* **`concept_prerequisites`**: Directed edges (`prereq_id → concept_id`, `CHECK (prereq_id <> concept_id)`).
* **`flashcards`** & **`review_logs`**: SM-2 card state (`repetitions`, `interval_days`, `ease_factor`, `lapses`, `due_at`, `source_page`) and historical review logs (`rating` 1–4, `confidence` 1–3).
* **`quiz_questions`** & **`quiz_attempts`**: Questions (`options` JSONB, `correct_index`, `explanation`, `difficulty`, `origin`: `material` | `generated` | `diagnostic` | `seed` | `outside`) and student attempts (`selected_index`, `is_correct`, `confidence`, `response_ms`, `context`).
* **`mock_exams`**: Timed multi-question sessions (`question_ids INT[]`, `time_limit_s`, `score`, `total`).
* **`learning_gaps`**: `(user_id, concept_id)` unique row tracking `root_concept_id`, `severity` (`medium` | `high` | `critical`), `status` (`open` | `healing` | `healed`), `correct_streak`, `heal_sessions DATE[]`.
* **`misconceptions`**: Wrong beliefs captured per `(user_id, question_id, wrong_index)` with `title`, `wrong_belief`, `correction`, `citation`, `occurrences`, `resolved`.
* **`past_papers`**, **`paper_questions`**, **`question_concepts`**: Past exam papers, extracted questions/marks, and M:N topic mappings.
* **`answer_submissions`**: Written or photographed exam answers graded against rubrics (`score`, `feedback` JSONB, `image_path`).
* **`chat_messages`**: Conversation history (`material_id`, `subject_id`, `mode`: `tutor` | `socratic`, `scope`: `materials` | `hybrid` | `outside`, `role`, `content`, `sources` JSONB).

---

## 5. How RAG, Vector Search & LLMs Work Together

### Step 1: Background Document Ingestion (`ingestService.js`)
When a user uploads a file or adds a link, the API inserts a `materials` row with `ingest_status = 'pending'` and returns `201` immediately so the UI stays fast. A DB-backed worker in `server/services/ingestService.js` polls every **3 seconds** (and recovers jobs stuck >10 minutes on crash):

1. **Extract (`extractors.js`)**:
   * **PDF**: `pdf-parse` extracts text page-by-page. If selectable text is nearly empty (a scanned PDF ≤ 18 MB), it sends the PDF via `filePart()` to the LLM to transcribe page by page.
   * **DOCX / PPTX**: Reads Office Open XML ZIP entries directly (`word/document.xml` and `ppt/slides/slide*.xml` + speaker notes).
   * **Web Pages**: `fetchPublic()` blocks private/local IPs (SSRF protection), caps download size/redirects, and uses `@mozilla/readability` + `jsdom` to strip navbars/ads.
   * **YouTube**: Uses Gemini `youtubePart()` to generate a timestamped study transcript. *(Requires a Gemini key; OpenRouter rejects `fileData` video parts cleanly.)*
   * **Notes (`noteIndexService.js`)**: Editing a note triggers a 5-second debounced re-chunk & re-index into `chunks` so personal notes are searchable too!
2. **Chunk (`chunker.js`)**:
   * `chunkPages()` splits text into chunks of **~2,400 chars (~600 tokens)** with **~400 chars** of sentence-aligned overlap (`overlapTail`).
   * **Never crosses page boundaries**, guaranteeing every chunk preserves an exact `page` number and `heading` for `[S#]` citations.
3. **Embed & Store (`retrievalService.js` → `indexChunks`)**:
   * If embeddings are enabled, `embedTexts()` requests 768-dimensional unit-normalized vectors in batches of 100.
   * Stores text in `chunks.content`, auto-generates PostgreSQL `chunks.tsv` (`to_tsvector`), and saves vectors in `chunks.embedding` (`REAL[]`) and `chunks.embedding_v` (`vector(768)` if `pgvector` is installed).
   * If embeddings fail or aren't configured (e.g., `OPENROUTER_EMBED_MODEL` unset), chunks are still stored and keyword search continues working seamlessly.
4. **Curriculum Extraction (`curriculumService.js` / `pastPaperService.js`)**:
   * If `kind = 'past_paper'`, `processPastPaper()` extracts numbered questions, marks, and concept mappings.
   * Otherwise, `generateCurriculum()` calls the LLM (capped at 6 calls max) to produce a `summary`, extract up to 15 `concepts` + `prerequisites` (reusing existing user concepts case-insensitively), tag `chunk_concepts`, and generate grounded `flashcards` and `quiz_questions` linked to their exact `chunk_id` and `source_page`.

### Step 2: Hybrid Retrieval & Grounded Answering (`retrievalService.js` + `tutorService.js`)
When a user asks a question in **AI Tutor** (`/chat`):
1. **Follow-up Rewriting (`rewriteQuestion`)**: If there is chat history, an LLM call rewrites pronouns (e.g., *"what about its time complexity?"*) into a standalone search query using the last 6 messages.
2. **Dual Search (`retrieve`)** *(skipped in `Outside Materials` mode)*:
   * **Keyword Search (`keywordSearch`)**: Queries PostgreSQL `chunks.tsv` (`websearch_to_tsquery` + OR-word fallback) for top 30 hits.
   * **Vector Search (`vectorSearch`)**: Embeds the query (`embedQuery`) and takes top 30 by cosine distance (`<=>` in `pgvector` HNSW index, or dot-product in Node on `REAL[]` when `pgvector` is absent).
   * **Reciprocal Rank Fusion (RRF)**: Merges both lists using $\text{score} = \sum \frac{1}{60 + \text{rank}}$ and selects the top 8 chunks (`[S1]..[S8]`).
3. **Prompting & Citation Extraction (`runTurn`)**:
   * Streams tokens over Server-Sent Events (`POST /api/chat/stream`: `citations` → `delta*` → `done`).
   * `citationsFrom(text, hits)` inspects which `[S#]` tags the LLM actually used in its final answer and persists only those cited sources in `chat_messages.sources`.

### Step 3: Multi-Provider LLM Gateway (`services/ai/gemini.js` & `openrouter.js`)
Every AI feature imports from `server/services/ai/gemini.js`, which provides:
* **Provider Auto-Selection (`config/env.js`)**: Uses Google Gemini (`@google/genai`) when `GEMINI_API_KEY` is set, or routes to OpenRouter (`openrouter.js` using `https://openrouter.ai/api/v1`) when `OPENROUTER_API_KEY` (or an `sk-or-` key) is present.
* **Rate Pacing & Retries**: `pace()` spaces calls (`AI_RPM`, default 12/min); `withRetry()` retries transient `429`/`500`/`503` errors with exponential backoff; `withModelFallback()` falls back from `CHAT_MODEL` to `FAST_MODEL` for 1 hour if Gemini daily quota is hit.
* **Per-User Daily Quota**: `checkQuota()` & `recordUsage()` enforce `AI_DAILY_QUOTA` (default 200/day) in the `ai_usage` table.
* **Graceful Degradation**: Without an API key (`aiEnabled() === false`), non-AI features and keyword search work normally while AI endpoints return `503 ai_unavailable`.

---

## 6. How Every Module Works & Connects Together

### 1. Authentication, Onboarding & Settings
* **Frontend**: `LoginPage.jsx`, `OnboardingPage.jsx`, `SettingsPage.jsx`, `ProtectedRoute.jsx`, `AuthContext.jsx`.
* **Backend**: `authController.js`, `meController.js`, `userService.js`, `demoSeedService.js`.
* **Connections**: Login/Register returns a 14-day JWT (`signToken`) stored in `localStorage` (`studyos_token`). **Try the demo** (`POST /api/auth/demo`) creates a fresh isolated account populated via `demoSeedService.seedDemoData()`. Settings updates study capacity (`dailyHours`, `busyWeekdays`, `focusMinutes`, `breakMinutes`), subjects, exams, password, JSON data export (`GET /api/me/export`), and full account deletion (`DELETE /api/me`).

### 2. Subjects & Course Organization
* **Frontend**: `Sidebar.jsx` (`AddSubjectModal` + live subject list), `DashboardCards.jsx`, `SettingsPage.jsx`, `MaterialsPage.jsx` (Subject Course Hub header).
* **Backend**: `subjectsController.js` (`listSubjects` aggregates average concept mastery, concept count, and material count per subject).
* **Connections**: Almost every table (`materials`, `notes`, `concepts`, `flashcards`, `quiz_questions`, `past_papers`, `tasks`, `exam_subjects`) links to `subject_id`. Creating a subject in the sidebar broadcasts `studyos:subjects-changed` so open pages refresh immediately.

### 3. Materials Library & Built-in Reader
* **Frontend**: `MaterialsPage.jsx`, `ReaderPage.jsx`, `PdfViewer.jsx` (`pdfjs-dist`), `TextViewer.jsx`, `ReaderSidebar.jsx`, `SelectionToolbar.jsx`, `CheckpointCard.jsx`.
* **Backend**: `materialsController.js`, `readerController.js`, `ingestService.js`, `extractors.js`.
* **Connections**: Uploading attaches `subject_id` and queues ingestion. Opening `/materials/:id?page=X&chunk=Y` (e.g., from an AI citation `[S1]`) jumps directly to that page and highlights the chunk. Selecting text in the reader offers **Ask AI** (`POST /api/reader/explain`), **Make flashcard** (`POST /api/reader/flashcard`), or **Clip to note** (`POST /api/reader/clip`). Reading time (`POST /api/materials/:id/reading`) tracks seconds per page, flags concept-linked pages read `< 20s` while later pages were read as **skipped sections**, and awards `reading` XP once per material per day after 5 minutes.

### 4. Block-Based Notes
* **Frontend**: `NotesPage.jsx`, `NotesList.jsx`, `NoteEditor.jsx`, `Block.jsx`.
* **Backend**: `notesController.js`, `noteIndexService.js`.
* **Connections**: Notes support `?subject=` filtering and `?q=` search. Every block edit triggers a debounced `scheduleReindex(noteId)` so notes become searchable via `/api/search` (`CommandPalette.jsx`) and retrievable by the AI Tutor. Notes can also generate an AI summary callout (`POST /api/notes/:id/summarize`) or flashcards (`POST /api/notes/:id/flashcards`).

### 5. AI Tutor (`/chat`)
* **Frontend**: `ChatPage.jsx`, `ChatMessage.jsx`, `ChatComposer.jsx` (with Web Speech voice input `useSpeechInput.js`).
* **Backend**: `chatController.js`, `tutorService.js`.
* **Connections**:
  * **3 Knowledge Scopes**: `My Materials` (strict RAG with `[S#]` citations), `Materials + Expand` (`hybrid` — cites materials first, then expands under *Beyond your materials*), and `Outside Materials` (`outside` — unrestricted open learning for prerequisites or new topics).
  * **2 Teaching Modes**: `Tutor` (direct answers) and `Socratic` (guiding questions, ≤120 words, never reveals the answer outright).
  * **Bridges**: Assistant replies have one-click **Add to planner** (`POST /api/tasks`) and **Make flashcard** (`POST /api/reader/flashcard`).

### 6. Practice Hub (`/practice`)
* **Frontend**: `PracticePage.jsx` + 5 tabs (`FlashcardsTab`, `QuizTab`, `FeynmanTab`, `MockExamTab`, `AnswersTab`).
* **Backend**: `flashcardsController.js`, `srsService.js`, `quizController.js`, `quizService.js`, `practiceController.js`, `mockExamsController.js`, `answersController.js`, `gradingService.js`.
* **Connections**:
  * **Flashcards (SM-2 + Confidence)**: `srsService.schedule()` calculates next intervals for ratings `1..4` (Again/Hard/Good/Easy). Rating `1` + confidence `3` ("sure but wrong") drops ease factor harder (`-0.35`), sets a 5-minute retry interval, records a `review_logs` row, and updates concept mastery via `recordEvidence()`. Exports to Anki TSV (`/api/flashcards/export/anki`).
  * **Quizzes (Grounded + Outside)**: `GET /api/quiz/questions` never leaks `correct_index`; grading happens server-side on `POST /api/quiz/attempts`, which atomically updates `quiz_attempts`, `masteryService.recordEvidence()`, `gapService.applyAnswer()`, `xpService.awardXp()`, and `misconceptionService.recordWrongAnswer()`. `POST /api/quiz/generate` supports both `source: 'materials'` and `source: 'outside'` (any custom topic).
  * **Feynman Mode**: Grades student explanations against retrieved chunks (returning `score`, `verdict`, `strengths`, `gaps`, `followUpQuestions`, `citations`).
  * **Timed Mock Exams**: Builds a timed question set, persists attempts, and returns per-concept accuracy breakdowns.
  * **Written / Photo Grading**: Uses `uploadImage` + LLM vision (`filePart`) to transcribe handwritten photos into LaTeX/text, then grades against a rubric and course passages.

### 7. Knowledge Graph, Learning Gaps & Misconceptions (`/graph`, `/gaps`)
* **Frontend**: `GraphPage.jsx` (`GraphCanvas`, `ConceptPanel`, `ConceptList`), `GapsPage.jsx` (`GapCard`, `TraceModal`, `HealModal`, `ResourcesModal`, `ReadinessPanel`, `MisconceptionList`, `RetentionRisks`).
* **Backend**: `conceptsController.js`, `graphLayout.js`, `learningMath.js`, `masteryService.js`, `gapService.js`, `misconceptionService.js`, `resourceService.js`.
* **Connections**:
  * **Mastery Math (`learningMath.js`)**: Decays with a **30-day half-life** (`effectiveMastery`). Quiz attempts and flashcard reviews adjust mastery exponentially (`updateMastery`). Statuses: `new` (0 evidence), `weak` (`<50`), `learning` (`50–79`), `mastered` (`>=80`).
  * **Gap Detection (`gapService.scan`)**: Flags concepts with `evidence >= 2 && mastery < 60` OR concepts acting as a prerequisite to `>= 2` weak concepts while unmastered.
  * **Root-Cause Tracing (`POST /api/gaps/:id/trace`)**: Walks `concept_prerequisites` weakest-first using diagnostic questions until finding the deepest failing prerequisite (`root_concept_id`), creating a `"Fix root cause"` task and awarding `gap_traced` XP.
  * **Anti-Cramming Healing**: Requires **3 consecutive correct `heal` answers across ≥ 2 distinct days** (`HEAL_CORRECT = 3`, `HEAL_DAYS = 2`).
  * **Resources (`GET /api/resources`)**: Surfaces the student's own passages first, plus search links (YouTube/Wikipedia/Google) or web search results, with one-click import (`POST /api/resources/add`) into `materials` + `tasks`.

### 8. Past Papers, Smart Planner, Score Forecast, Focus Timer & Analytics
* **Frontend**: `PastPapersPage.jsx`, `PlannerPage.jsx`, `DashboardPage.jsx`, `AnalyticsPage.jsx`, `FocusTimer.jsx`, `TimerContext.jsx`.
* **Backend**: `pastPaperService.js`, `schedulerService.js`, `forecastService.js`, `analyticsService.js`, `icsService.js`, `sessionsController.js`, `xpService.js`, `streakService.js`.
* **Connections**:
  * **Past Papers**: Extracts questions and mark values, maps them to `concepts` (`question_concepts`), and computes each topic's `examWeight` (share of past-paper marks).
  * **Smart Planner (`schedulerService.generatePlan`)**: Scopes to the next exam's subjects (`exam_subjects`), respects `daily_hours * 60` capacity and `busy_weekdays`, and fills days greedily in priority order: (1) due flashcards, (2) open/traced gaps, (3) topics ranked by **marks per hour** = `examWeight * (1 - mastery/100) / estimatedMinutes`, (4) unread materials, (5) final 3-day revision & mock exam 2 days before exam day. Also supports overdue rebalancing (`POST /api/planner/rebalance`) and iCalendar export (`GET /api/planner/ics`).
  * **Score Forecast (`forecastService.js`)**: Simulates future mastery to exam day combining forgetting decay + scheduled `studyGain(m, minutes)` to show *Score Today*, *Projected Score on Exam Day*, *Without More Study*, and top 3 highest-impact next actions.
  * **Focus Timer, XP & Streaks**: Completing a `focus` session ≥ 10 min (`POST /api/sessions`) awards `focus_session` XP (`xpService.js`, server-only with daily caps and duplicate protection) and updates `streak_days` (`streakService.js`).

---

## 7. Quick Cheat Sheet: "Panel Asks to Change Something"

| If the Panel Asks To Change… | Open This File | Look For |
|---|---|---|
| **App name / logo / nav links** | `client/src/components/layout/Sidebar.jsx` | `Logo`, `NAV_ITEMS` |
| **Page titles or routes** | `client/src/App.jsx` & `client/index.html` | `<Route path=...>`, `<title>` |
| **Dashboard cards / hero text** | `client/src/pages/DashboardPage.jsx` | Hero section, `StatsRow` |
| **Shared button / card / modal styles** | `client/src/components/ui.jsx` | `BTN`, `Card`, `Modal`, `Badge` |
| **XP points or daily caps** | `server/services/xpService.js` | `XP_RULES` object |
| **Mastery decay or weak/mastered thresholds** | `server/services/learningMath.js` | `MASTERY_HALF_LIFE_DAYS`, `masteryStatus()` |
| **Gap detection / healing days** | `server/services/gapService.js` | `HEAL_CORRECT`, `HEAL_DAYS`, `detect()` |
| **AI Tutor instructions / tone** | `server/services/tutorService.js` | `RULES`, `SYSTEM_TUTOR`, `SYSTEM_OUTSIDE` |
| **Chunk size / overlap** | `server/services/chunker.js` | `chunkPages(pages, { target: 2400, overlap: 400 })` |
| **Quiz validation / max question count** | `server/routes/quiz.js` & `client/src/components/practice/QuizTab.jsx` | Zod `.max(...)` and `<Select>` options |
| **AI provider / models / rate pacing** | `server/config/env.js` & `server/services/ai/gemini.js` | `config.ai`, `RPM` |
