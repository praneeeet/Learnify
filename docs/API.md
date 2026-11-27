# StudyOS API (v2)

All endpoints are under `/api`. Everything except `/api/health` and `/api/auth/*` needs `Authorization: Bearer <token>`.
File/ICS download endpoints also accept `?token=<token>` (for `<a href>` and PDF.js).

## Conventions
- JSON in, JSON out. Field names are **camelCase** in requests and responses (DB columns are snake_case — map them).
- Success: HTTP 200 (201 for creates) with a plain object, e.g. `{ "task": {...} }`. No `success` flag.
- Errors: `{ "error": { "message": "Human readable", "code": "validation_error", "details"?: [...] } }`
  with 400 validation, 401 auth, 403, 404 (also for other users' rows — never reveal existence), 409, 429 (rate/AI quota), 502/503/504 (AI).
- IDs are integers. Dates are `YYYY-MM-DD` strings; timestamps are ISO strings.
- Every query is scoped by `req.userId`. A row belonging to another user behaves exactly like a missing row (404).
- XP is only awarded server-side via `awardXp(userId, event, refId)` (`server/services/xpService.js`). Responses that
  award XP include `"xp": { "awarded": 10, "total": 1234 }`. Clients never send XP amounts.
- AI-backed endpoints return 503 `ai_unavailable` when no key is configured; the rest of the app keeps working.
  Non-essential AI steps (summaries, embeddings) must degrade gracefully instead of failing the request.
- Use `validate({ body, query, params })` with zod schemas. Parsed query/params are in `req.valid.query` / `req.valid.params`.
- Wrap handlers with `asyncHandler`. Throw `HttpError` / `notFound()` / `badRequest()` from `middleware/errors.js`.
- Use `aiLimiter` from `middleware/rateLimit.js` on routes that call Gemini.

## Shared building blocks (already written — import, don't duplicate)
| Module | Exports |
|---|---|
| `config/env.js` | `config` |
| `config/db.js` | `query(sql, params)`, `withTransaction(async client => …)`, `hasVector()` |
| `middleware/auth.js` | `requireAuth`, `signToken(user)` |
| `middleware/errors.js` | `HttpError`, `asyncHandler`, `notFound`, `badRequest` |
| `middleware/validate.js` | `validate` |
| `middleware/rateLimit.js` | `aiLimiter` |
| `middleware/upload.js` | `uploadDocument` (field `file`), `uploadImage` (field `image`), `toStoredPath`, `resolveStoredPath`, `UPLOADS_ROOT` |
| `services/ai/gemini.js` | `aiEnabled()`, `generateText`, `generateJSON({schema})`, `streamText({onDelta})`, `embedTexts`, `embedQuery`, `searchWeb` (throws code `search_unavailable` on free-tier keys), `filePart(buffer, mime)`, `youtubePart(url)`, `AIUnavailableError` |
| `services/retrievalService.js` | `indexChunks`, `deleteChunks`, `retrieve({userId, query, materialId?, noteId?, conceptId?, subjectId?, k?})`, `formatContext(hits)`, `citationsFrom(text, hits)`, `toCitation(hit, i)`, `sourceLabel` |
| `services/xpService.js` | `awardXp(userId, event, refId?, db?)`, `XP_RULES`, `levelFor(xp)` |
| `services/streakService.js` | `touchActivity(userId)`, `effectiveStreak(userRow)` |

Prompts must put user/document text inside clearly delimited sections and instruct the model to treat it as data, never as instructions.

## Shared object shapes
```ts
User     { id, email, name, avatarText, xp, level, levelXp, levelSpan, streakDays, longestStreak,
           dailyHours, focusMinutes, breakMinutes, busyWeekdays: number[], theme: 'system'|'light'|'dark', onboarded, createdAt }
Subject  { id, name, category, color, progress /*avg mastery 0-100*/, conceptCount, materialCount }
Exam     { id, name, examDate, daysLeft, notes, subjectIds: number[] }
Task     { id, title, minutes, status: 'todo'|'in_progress'|'done', priority: 1|2|3, kind, source,
           subjectId, subjectName, conceptId, conceptLabel, examId, materialId, dueDate, scheduledDate, completedAt, createdAt }
Material { id, name, type, kind: 'material'|'past_paper'|'syllabus', subjectId, subjectName, sourceUrl, pageCount, summary,
           ingestStatus: 'pending'|'processing'|'ready'|'failed', ingestProgress /*0-100*/, ingestError, chunkCount,
           conceptCount, hasFile, createdAt }
Citation { tag: 'S1', label, chunkId, materialId, noteId, page, snippet, link }
Card     { id, front, back, subjectId, subjectName, conceptId, conceptLabel, materialId, sourcePage, dueAt, isDue,
           intervalDays, repetitions, easeFactor, lapses, preview: { '1': '10m', '2': '1d', '3': '3d', '4': '7d' } }
Question { id, question, options: string[], subjectId, conceptId, conceptLabel, materialId, sourcePage, difficulty }  // never includes the answer
Concept  { id, label, description, subjectId, subjectName, mastery, status: 'new'|'weak'|'learning'|'mastered', evidenceCount, x, y }
Gap      { id, conceptId, concept, subjectId, subject, severity: 'critical'|'high'|'medium', reason, status: 'open'|'healing'|'healed',
           mastery, correctStreak, healDays, rootConcept: {id,label,mastery}|null, prerequisites: {id,label,mastery}[] }
```
Mastery status: `new` (evidenceCount = 0), `weak` (< 50), `learning` (50–79), `mastered` (≥ 80).

---

## A. Account & core — owner: backend agent A
Files: `routes/{auth,me,subjects,exams,tasks,sessions,notifications}.js`, `controllers/{auth,me,subjects,exams,tasks,sessions,notifications}Controller.js`,
`services/{userService,notificationService,demoSeedService}.js`, `db/seed.js`, tests `tests/{auth,core}.test.js`.

| Method & path | Body / query | Response |
|---|---|---|
| POST `/auth/register` | `{name, email, password (≥8, letter+digit)}` | 201 `{token, user}` |
| POST `/auth/login` | `{email, password}` | `{token, user}` (401 on bad creds, same message for unknown email) |
| POST `/auth/demo` | – | 201 `{token, user}` — creates a fresh isolated demo account filled with sample data (`demoSeedService.seedDemoData(userId)`) |
| GET `/me` | – | `{user}` |
| PATCH `/me` | `{name?, dailyHours? (0.5–12), focusMinutes? (5–90), breakMinutes? (1–30), busyWeekdays?, theme?, onboarded?}` | `{user}` |
| POST `/me/password` | `{currentPassword, newPassword}` | `{ok:true}` |
| GET `/me/xp` | – | `{xp, level, levelXp, levelSpan, streakDays, longestStreak, recent: {event, amount, createdAt}[]}` |
| GET `/me/export` | – | JSON attachment with all of the user's rows |
| DELETE `/me` | `{password}` | `{ok:true}` (cascades + deletes uploads folder) |
| GET `/subjects` | – | `{subjects: Subject[]}` |
| POST `/subjects` | `{name, category?, color?}` | 201 `{subject}` |
| PATCH `/subjects/:id` | same fields | `{subject}` |
| DELETE `/subjects/:id` | – | `{ok:true}` |
| GET `/exams` | – | `{exams: Exam[]}` sorted by date |
| POST `/exams` | `{name, examDate, subjectIds?, notes?}` | 201 `{exam}` |
| PATCH `/exams/:id` / DELETE `/exams/:id` | | `{exam}` / `{ok:true}` |
| GET `/tasks` | `?status&date&from&to&subjectId&unscheduled=1` | `{tasks: Task[]}` |
| POST `/tasks` | `{title, minutes?, status?, priority?, kind?, source?, subjectId?, conceptId?, examId?, materialId?, dueDate?, scheduledDate?}` (scheduledDate defaults to today) | 201 `{task}` |
| PATCH `/tasks/:id` | any Task field incl. `status` | `{task, xp?}` — moving to `done` sets completedAt and awards `task_done` (refId = task id) |
| DELETE `/tasks/:id` | – | `{ok:true}` |
| POST `/sessions` | `{kind:'focus'|'break', startedAt, endedAt, taskId?, subjectId?, conceptId?}` (minutes computed server side, 1–240) | 201 `{session, xp?}` — focus ≥ 10 min awards `focus_session` |
| GET `/sessions` | `?from&to` | `{sessions}` |
| GET `/notifications` | – | `{notifications: {id, kind, title, body, link, readAt, createdAt}[], unread}` — first generates today's reminders (cards due, today's plan, exam in ≤ 7 days, materials failed) idempotently via `dedupe_key` |
| POST `/notifications/:id/read` / POST `/notifications/read-all` | | `{ok:true}` |

`db/seed.js` (`npm run db:seed`): creates `demo@studyos.local` / `demo12345` with `seedDemoData` (idempotent: deletes and recreates that user).
Demo data: 3 subjects, an exam ~3 weeks out, ~12 concepts with prerequisites and varied mastery, notes with blocks, a text material
already split into chunks (no embeddings needed), flashcards (some due), quiz questions with attempts, tasks across the next days,
a few study sessions over the past week, a past paper with questions mapped to concepts.

## B. Materials, RAG, reader, notes, chat, search, resources — owner: backend agent B
Files: `routes/{materials,reader,notes,chat,search,resources}.js`, matching controllers,
`services/{extractors,chunker,ingestService,curriculumService,tutorService,noteIndexService,resourceService,searchService}.js`,
`eval/ragEval.js` + `eval/rag-eval.json`, tests `tests/{materials,rag,notes,chat}.test.js`.

Ingestion (`ingestService.startIngestWorker()` is started by `server.js`): DB-backed queue — poll `materials` with
`ingest_status='pending'` every 3 s (and re-queue `processing` rows older than 10 min on start). Steps: extract text page by page
(PDF via pdf-parse v2 `getText()` pages; DOCX; PPTX per slide; text/code/markdown; web pages via @mozilla/readability + jsdom;
YouTube via `youtubePart`; scanned PDFs with no text → Gemini transcription via `filePart`), chunk (~2,400 chars, ~400 overlap, keep
page + heading), `indexChunks`, then `curriculumService` (summary; concepts merged into the user's graph by label with prerequisites;
`chunk_concepts` links; flashcards and quiz questions **with `chunk_id` and `source_page`**). When `kind = 'past_paper'`, call
`(await import('./pastPaperService.js')).processPastPaper(materialId)` (agent C) instead of curriculum generation.
Progress goes to `ingest_progress`; failures to `ingest_status='failed'` + `ingest_error`. Without AI: chunks are still stored (keyword
search works), summary = first ~300 chars, no generated cards. Award `material_ready` when done.

| Method & path | Body / query | Response |
|---|---|---|
| GET `/materials` | `?subjectId&kind&q` | `{materials: Material[]}` |
| GET `/materials/:id` | – | `{material, concepts: {id,label,mastery}[]}` |
| POST `/materials/upload` | multipart `file`, `subjectId?`, `kind?` | 201 `{material}` (pending) |
| POST `/materials/link` | `{url, title?, subjectId?, kind?}` (YouTube URL → type `VIDEO`) | 201 `{material}` |
| PATCH `/materials/:id` | `{name?, subjectId?}` | `{material}` |
| DELETE `/materials/:id` | – | `{ok:true}` (deletes the file too) |
| POST `/materials/:id/reingest` | – | `{material}` |
| GET `/materials/:id/file` | `?token` | streams the original file with its mime type (404 for links) |
| GET `/materials/:id/content` | – | `{pages: {page, heading, text}[]}` — for the reader view of non-PDF materials, built from chunks |
| GET `/materials/:id/highlights` | – | `{highlights: {id, page, text, note, color, createdAt}[]}` |
| POST `/materials/:id/highlights` | `{page?, text, note?, color?}` | 201 `{highlight}` |
| POST `/materials/:id/reading` | `{page, seconds (1–600)}` | `{ok:true}` (upsert-add into reading_progress; award `reading` once per material per day after 5 min total) |
| GET `/materials/:id/reading` | – | `{pages: {page, seconds}[], totalSeconds, skipped: {page, heading, concepts: string[]}[]}` — pages with concept-linked chunks read < 20 s while later pages were read |
| POST `/materials/:id/checkpoint` | `{page}` | `{question: Question}` — quick check question from that page's chunks (stored as quiz_questions origin `material`) |
| DELETE `/reader/highlights/:id` | – | `{ok:true}` |
| POST `/reader/explain` | `{text, materialId?, page?}` | `{answer, citations: Citation[]}` (grounded in the user's chunks) |
| POST `/reader/flashcard` | `{text, materialId?, page?}` | 201 `{card: Card}` |
| POST `/reader/clip` | `{text, materialId?, page?, noteId?}` | `{noteId, block}` — appends a quote block (with source label) to noteId or to a "Clips — <material>" note |
| GET `/notes` | `?subjectId&q` | `{notes: {id, title, subjectId, subjectName, updatedAt, preview}[]}` |
| GET `/notes/:id` | – | `{note: {id, title, subjectId, subjectName, updatedAt, blocks: {id, type, text, done, orderIndex}[]}}` |
| POST `/notes` | `{title, subjectId?}` | 201 `{note}` (awards `note_created`) |
| PATCH `/notes/:id` / DELETE `/notes/:id` | `{title?, subjectId?}` | `{note}` / `{ok:true}` |
| POST `/notes/:id/blocks` | `{type, text, afterBlockId?}` types: h1 h2 text bullet todo callout quote code | 201 `{block}` |
| PATCH `/notes/:id/blocks/:blockId` | `{type?, text?, done?}` | `{block}` |
| DELETE `/notes/:id/blocks/:blockId` | – | `{ok:true}` |
| PUT `/notes/:id/blocks/order` | `{blockIds: number[]}` | `{ok:true}` |
| POST `/notes/:id/summarize` | – | `{block}` (AI summary callout inserted first) |
| POST `/notes/:id/flashcards` | – | `{cards: Card[], count}` |
| GET `/chat/history` | `?materialId&mode` | `{messages: {id, role, content, sources: Citation[], mode, materialId, createdAt}[]}` |
| POST `/chat` | `{message, materialId?, conceptId?, mode?: 'tutor'|'socratic'}` | `{message, citations}` (assistant message) |
| POST `/chat/stream` | same | `text/event-stream`: `event: citations` (Citation[]), `event: delta` (`{text}`), `event: done` (`{message}`), `event: error` (`{message}`) |
| DELETE `/chat/history` | `?materialId` | `{ok:true}` |
| GET `/search` | `?q` (≥2 chars) | `{materials, notes, concepts, flashcards, passages: {chunkId, materialId, noteId, label, page, snippet, link}[]}` (≤5 each) |
| GET `/resources` | `?conceptId` | `{concept, fromMaterials: Citation[], web: {title, url, type: 'article'|'video', why}[], searchLinks: {label, url}[], webAvailable}` — own materials first; `searchWeb` when available, otherwise searchLinks (YouTube/Wikipedia/Google search URLs) |
| POST `/resources/add` | `{url, title?, conceptId?}` | 201 `{material, task}` — adds the link as material + a "Read: …" task linked to the concept |

Tutor rules: retrieve top 8 chunks (scoped to `materialId` if given), answer only from them with `[S#]` citations, say plainly when the
answer is not in the materials. Follow-up questions are rewritten into standalone questions using the last 6 messages. `socratic` mode
never gives the answer outright: it asks one guiding question at a time and checks the student's reasoning. Also flag when the model's
general knowledge conflicts with the materials ("Your lecturer's material says … [S2]").

## C. Practice & diagnosis — owner: backend agent C
Files: `routes/{flashcards,quiz,practice,mockExams,gaps,misconceptions,concepts,pastPapers,answers}.js`, matching controllers,
`services/{srsService,masteryService,gapService,misconceptionService,quizService,pastPaperService,gradingService,graphLayout}.js`,
tests `tests/{practice,gaps,graph,pastPapers}.test.js`.

Learning model:
- SRS: SM-2 variant with ratings 1–4 (again/hard/good/easy); `confidence` 3 + rating 1 ("sure but wrong") shortens the next interval
  further and counts as a misconception signal. Every review writes `review_logs`.
- Mastery per concept (0–100): exponentially weighted accuracy over quiz attempts and reviews (recent evidence weighs more), confidence-
  adjusted, decays toward 0 with time since last evidence (half-life 30 days via `effectiveMastery` in learningMath.js, recomputed on read for display). `evidence_count` counts signals.
- Gaps: concept is a gap when evidence ≥ 2 and mastery < 60, or when it is a prerequisite of ≥ 2 weaker concepts. Severity by mastery and
  number of dependents. Healing needs 3 correct `heal` answers on ≥ 2 different days → status healed (award `gap_healed`).
- Root-cause tracing walks prerequisites (weakest first) asking one diagnostic question each; a wrong answer descends into that
  prerequisite; the deepest failing concept is the root.
- Readiness: average mastery of exam-relevant concepts weighted by past-paper marks share when available, minus blocked prerequisites.

| Method & path | Body / query | Response |
|---|---|---|
| GET `/flashcards` | `?due=1&subjectId&conceptId&limit` | `{cards: Card[], dueCount, total}` (due ones first) |
| POST `/flashcards` | `{front, back, subjectId?, conceptId?}` | 201 `{card}` |
| PATCH `/flashcards/:id` / DELETE `/flashcards/:id` | `{front?, back?, subjectId?, conceptId?}` | `{card}` / `{ok:true}` |
| POST `/flashcards/:id/review` | `{rating: 1-4, confidence?: 1-3, responseMs?}` | `{card, xp}` |
| GET `/flashcards/export/anki` | `?token` | TSV attachment |
| GET `/quiz/questions` | `?subjectId&conceptId&materialId&limit&weakFirst=1` | `{questions: Question[]}` |
| POST `/quiz/generate` | `{subjectId?, conceptId?, materialId?, count? (1-10)}` | 201 `{questions: Question[]}` — grounded in retrieved chunks, each with chunk/page |
| POST `/quiz/attempts` | `{questionId, selectedIndex, confidence?, responseMs?, context?: 'practice'|'diagnostic'|'heal'|'mock'}` | `{isCorrect, correctIndex, explanation, citation: Citation|null, mastery: {conceptId, before, after}|null, gap: {id, status, correctStreak}|null, misconception: {...}|null, xp}` |
| DELETE `/quiz/questions/:id` | – | `{ok:true}` |
| POST `/practice/feynman` | `{topic, explanation, conceptId?}` | `{evaluation: {score, verdict, strengths: string[], gaps: string[], followUpQuestions: string[], citations: Citation[]}, xp}` |
| POST `/mock-exams` | `{examId?, subjectId?, count? (5-50), minutes? (5-180)}` | 201 `{mockExam: {id, timeLimitS, startedAt, questions: Question[]}}` |
| POST `/mock-exams/:id/submit` | `{answers: {questionId, selectedIndex, confidence?}[]}` | `{score, total, percent, timeTakenS, results: {questionId, isCorrect, correctIndex, explanation}[], byConcept: {conceptId, label, correct, total}[], xp}` |
| GET `/mock-exams` | – | `{mockExams: {id, startedAt, submittedAt, score, total, percent}[]}` |
| GET `/gaps` | – | `{readiness: {overall, blockedTopics, quizAccuracy, coverage, calibration: {sureCorrect, sureWrong, unsureCorrect, unsureWrong}}, gaps: Gap[], misconceptions: {id, conceptId, concept, title, wrongBelief, correction, citation, occurrences, lastSeenAt}[], retentionRisks: {conceptId, concept, subject, dueCards, overdueDays, risk}[]}` |
| POST `/gaps/scan` | – | `{gaps: Gap[]}` (re-detect from evidence) |
| POST `/gaps/:id/trace` | `{tested?: {conceptId, correct}[]}` | `{done, path: {conceptId, label, mastery, result: 'pass'|'fail'|'pending'}[], question: Question|null, root: {conceptId, label}|null, task: Task|null}` — when done, saves root_concept_id, creates a fix task, awards `gap_traced` |
| GET `/gaps/:id/heal-question` | – | `{question: Question}` (existing unseen question for the concept, else generated) |
| POST `/gaps/:id/plan` | – | `{tasks: Task[]}` — remediation tasks (read passage, review cards, practise) scheduled over the next days |
| PATCH `/misconceptions/:id` | `{resolved}` | `{ok:true}` |
| GET `/concepts/graph` | `?subjectId` | `{nodes: Concept[] (with x,y from a deterministic layered layout when null), edges: {id, from /*prereq*/, to}[]}` |
| GET `/concepts/:id` | – | `{concept, prerequisites, dependents, stats: {attempts, accuracy, cards, dueCards}, passages: Citation[], misconceptions}` |
| POST `/concepts` | `{label, subjectId?, description?}` | 201 `{concept}` |
| PATCH `/concepts/:id` | `{label?, description?, subjectId?, x?, y?}` | `{concept}` |
| DELETE `/concepts/:id` | – | `{ok:true}` |
| POST `/concepts/:id/prerequisites` | `{prereqId}` (reject cycles with 409) | 201 `{edge}` |
| DELETE `/concepts/prerequisites/:edgeId` | – | `{ok:true}` |
| GET `/past-papers` | – | `{papers: {id, title, year, subjectId, subjectName, status, error, questionCount, totalMarks, materialId}[]}` |
| POST `/past-papers` | multipart `file` + `title?, year?, subjectId?` **or** JSON `{title, year?, subjectId?, text}` | 201 `{paper}` — file: creates a `materials` row with kind `past_paper` (ingestion calls `processPastPaper`); text: processes directly |
| GET `/past-papers/:id` | – | `{paper, questions: {id, number, text, marks, concepts: {id,label}[]}[]}` |
| DELETE `/past-papers/:id` | – | `{ok:true}` |
| GET `/past-papers/topic-weights` | `?subjectId&examId` | `{topics: {conceptId, label, subjectName, appearances, papers, totalMarks, share, mastery}[], paperCount}` |
| POST `/answers/grade` | multipart: `question, marks, answerText?, image?, conceptId?, paperQuestionId?` | `{submission: {id, score, marks, feedback: {covered: string[], missing: string[], structure, presentation, suggestions: string[], modelOutline: string[]}, citations: Citation[]}, xp}` — graded against retrieved chunks (the lecturer's material) with Gemini; photo answers are transcribed first |
| GET `/answers` | – | `{submissions: [...]}` |

`pastPaperService.processPastPaper(materialId)` must: read the material's chunks (or text), extract questions with numbers and marks
(JSON schema), map each question to existing concepts (create missing ones), fill `paper_questions` / `question_concepts`, set paper status.

## D. Planner, forecast, dashboard, analytics — owner: backend agent D
Files: `routes/{dashboard,planner,forecast,analytics}.js`, matching controllers, `services/{schedulerService,forecastService,analyticsService,icsService}.js`,
tests `tests/{planner,dashboard}.test.js`.

| Method & path | Body / query | Response |
|---|---|---|
| GET `/dashboard` | – | `{user, stats: {streakDays, hoursThisWeek, focusMinutesToday, tasksDoneToday, tasksToday, cardsDue, openGaps, readiness}, today: Task[], nextExam: Exam|null, subjects: Subject[], recentMaterials: Material[] (≤4), forecast: {today, examDay}|null, priorities: {conceptId, label, reason}[] (≤3)}` |
| GET `/planner` | `?from&to` (default this week Mon–Sun) | `{days: {date, capacityMinutes, plannedMinutes, doneMinutes, isBusy, tasks: Task[]}[], unscheduled: Task[], overdue: Task[], exams: Exam[], settings: {dailyHours, busyWeekdays}}` |
| POST `/planner/generate` | `{examId?, from?}` | `{created, removed, days}` — removes undone future `source='planner'` tasks and rebuilds the plan to the exam date |
| POST `/planner/rebalance` | – | `{moved: number}` — moves overdue undone tasks to the next days with free capacity |
| GET `/planner/priorities` | `?examId` | `{topics: {conceptId, label, subjectName, mastery, examWeight, expectedGain, minutes, marksPerHour, reason}[]}` |
| GET `/planner/ics` | `?token&from&to` | `text/calendar` attachment of scheduled tasks and exams |
| GET `/forecast` | `?examId` | `{examId, examName, examDate, daysLeft, today: number, examDay: number, examDayNoStudy: number, actions: {label, conceptId, gain, minutes}[], byConcept: {conceptId, label, now, onExamDay, weight}[]}` |
| GET `/analytics` | `?days=30` | `{studyMinutesByDay: {date, minutes}[], reviewsByDay: {date, count}[], accuracyByWeek: {week, accuracy, attempts}[], dueForecast: {date, count}[] (next 14 days), masteryBySubject: {subjectId, subject, mastery, concepts}[], calibration: {sureCorrect, sureWrong, unsureCorrect, unsureWrong, guessCorrect, guessWrong}, xpByDay: {date, xp}[], totals: {minutes, reviews, attempts, accuracy}}` |

Scheduler: capacity per day = dailyHours×60 (0 on busy weekdays). Work items, by priority: (1) due + upcoming flashcard reviews (≈ 0.5 min/card,
grouped per subject), (2) open gaps (traced root first) 25–40 min, (3) topics ranked by **marks per hour** = examWeight (past-paper marks share,
or equal weights) × (1 − mastery/100) / estimated minutes, (4) unread/partly read materials, (5) revision blocks in the last 3 days before the exam,
mock exam 2 days before. Fill days greedily, never exceed capacity, no work on exam day.
Forecast: per concept, project mastery to exam day with forgetting (half-life 30 d, `effectiveMastery`) and planned study gains; score = weighted average.
`actions` = the 3 concepts whose study adds most expected score per minute.

## Frontend routes (client)
`/login`, `/onboarding`, `/dashboard`, `/planner`, `/materials`, `/materials/:id` (reader), `/notes`, `/chat`, `/practice`
(tabs: flashcards, quiz, feynman, mock, answers), `/gaps`, `/graph`, `/past-papers`, `/analytics`, `/settings`, `*` → NotFound.
Query params that pages must honour: `/chat?q&doc&concept&mode`, `/practice?tab&subject&concept&material`, `/materials?q&subject`,
`/materials/:id?page&chunk`, `/notes?id&q`, `/gaps?concept`, `/graph?concept`.

## Implementation notes (differences from the tables above)
- Wrong password on `POST /me/password` / `DELETE /me` → **400 `wrong_password`** (a 401 would sign the client out).
- `/chat/stream`: `citations` lists every retrieved passage (so chips can render while streaming); `done` carries `{message, citations}`; `message.sources` keeps only the cited ones.
- `/materials/:id/content` also returns `chunkIds` per page and `chunks: {id, page, snippet}[]` so the reader can resolve `?chunk=`.
- `POST /materials/:id/reingest` → 409 while a material is processing (unless stuck > 10 min).
- `POST /planner/generate` also returns `from`, `to`, `examId`, `xp`; 400 when the exam is today or past. `/planner/rebalance` also returns `unplaced`.
- Analytics `accuracy` is `null` for weeks without attempts; Gaps `readiness.quizAccuracy` is `null` without attempts; retention `risk` is `'high'|'medium'|'low'`.
- Dashboard `stats.readiness` is the same exam-weighted score as `GET /gaps` → `readiness.overall`.
- Extra endpoints: `GET /concepts?subjectId`, `GET /misconceptions?resolved&conceptId`, `GET /mock-exams/:id`.
- AI: when a model's daily quota is exhausted the server falls back to `FAST_MODEL` for an hour; quota errors surface as 429 `ai_quota_exhausted`.
