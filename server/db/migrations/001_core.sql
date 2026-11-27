-- StudyOS core schema (v2)
-- Every user-owned row carries user_id. Applied by server/db/migrate.js.

-- ---------------------------------------------------------------------------
-- Users & settings
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id               SERIAL PRIMARY KEY,
  email            VARCHAR(255) NOT NULL UNIQUE,
  password_hash    VARCHAR(255) NOT NULL,
  name             VARCHAR(100) NOT NULL,
  avatar_text      VARCHAR(4)   NOT NULL DEFAULT 'S',
  xp               INT          NOT NULL DEFAULT 0,
  streak_days      INT          NOT NULL DEFAULT 0,
  longest_streak   INT          NOT NULL DEFAULT 0,
  last_active_date DATE,
  daily_hours      NUMERIC(3,1) NOT NULL DEFAULT 2.0,
  focus_minutes    INT          NOT NULL DEFAULT 25,
  break_minutes    INT          NOT NULL DEFAULT 5,
  busy_weekdays    INT[]        NOT NULL DEFAULT '{}',   -- 0=Sun..6=Sat, days with no study
  theme            VARCHAR(10)  NOT NULL DEFAULT 'system',
  onboarded        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Subjects & exams
-- ---------------------------------------------------------------------------
CREATE TABLE subjects (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       VARCHAR(120) NOT NULL,
  category   VARCHAR(60)  NOT NULL DEFAULT 'General',
  color      VARCHAR(20)  NOT NULL DEFAULT '#3555F5',
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_subjects_user ON subjects(user_id);

CREATE TABLE exams (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       VARCHAR(150) NOT NULL,
  exam_date  DATE NOT NULL,
  notes      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_exams_user_date ON exams(user_id, exam_date);

CREATE TABLE exam_subjects (
  exam_id    INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (exam_id, subject_id)
);

-- ---------------------------------------------------------------------------
-- Materials, ingestion, reader
-- ---------------------------------------------------------------------------
CREATE TABLE materials (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id      INT REFERENCES subjects(id) ON DELETE SET NULL,
  name            VARCHAR(255) NOT NULL,
  type            VARCHAR(20)  NOT NULL,          -- PDF, DOCX, SLIDES, TXT, MD, CODE, DATA, LATEX, LINK, VIDEO
  kind            VARCHAR(20)  NOT NULL DEFAULT 'material', -- material | past_paper | syllabus
  source_url      TEXT,
  file_path       TEXT,                            -- relative to uploads/
  mime            VARCHAR(120),
  size_bytes      BIGINT,
  page_count      INT,
  summary         TEXT,
  ingest_status   VARCHAR(20)  NOT NULL DEFAULT 'pending', -- pending | processing | ready | failed
  ingest_progress INT          NOT NULL DEFAULT 0,
  ingest_error    TEXT,
  chunk_count     INT          NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  ingested_at     TIMESTAMPTZ
);
CREATE INDEX idx_materials_user ON materials(user_id, created_at DESC);
CREATE INDEX idx_materials_ingest ON materials(ingest_status);

CREATE TABLE highlights (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id INT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  page        INT,
  text        TEXT NOT NULL,
  note        TEXT,
  color       VARCHAR(20) NOT NULL DEFAULT 'yellow',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_highlights_material ON highlights(user_id, material_id);

CREATE TABLE reading_progress (
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id   INT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  page          INT NOT NULL,
  seconds_spent INT NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, material_id, page)
);

-- ---------------------------------------------------------------------------
-- Notes
-- ---------------------------------------------------------------------------
CREATE TABLE notes (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INT REFERENCES subjects(id) ON DELETE SET NULL,
  title      VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notes_user ON notes(user_id, updated_at DESC);

CREATE TABLE note_blocks (
  id          SERIAL PRIMARY KEY,
  note_id     INT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  type        VARCHAR(20) NOT NULL DEFAULT 'text',  -- h1 | h2 | text | bullet | todo | callout | quote | code
  text        TEXT NOT NULL DEFAULT '',
  done        BOOLEAN NOT NULL DEFAULT FALSE,
  order_index INT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_note_blocks_note ON note_blocks(note_id, order_index);

-- ---------------------------------------------------------------------------
-- Knowledge graph
-- ---------------------------------------------------------------------------
CREATE TABLE concepts (
  id                 SERIAL PRIMARY KEY,
  user_id            INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id         INT REFERENCES subjects(id) ON DELETE SET NULL,
  source_material_id INT REFERENCES materials(id) ON DELETE SET NULL,
  label              VARCHAR(150) NOT NULL,
  description        TEXT,
  mastery            REAL NOT NULL DEFAULT 0,       -- 0..100, computed by masteryService
  evidence_count     INT  NOT NULL DEFAULT 0,
  mastery_updated_at TIMESTAMPTZ,
  pos_x              INT,
  pos_y              INT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_concepts_user_label ON concepts(user_id, lower(label));
CREATE INDEX idx_concepts_subject ON concepts(user_id, subject_id);

-- prereq_id must be understood before concept_id
CREATE TABLE concept_prerequisites (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prereq_id  INT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  concept_id INT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prereq_id, concept_id),
  CHECK (prereq_id <> concept_id)
);
CREATE INDEX idx_prereq_user ON concept_prerequisites(user_id);

-- ---------------------------------------------------------------------------
-- RAG chunks (embedding as REAL[] always; migration 002 adds a pgvector column when available)
-- ---------------------------------------------------------------------------
CREATE TABLE chunks (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id INT REFERENCES materials(id) ON DELETE CASCADE,
  note_id     INT REFERENCES notes(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  page        INT,
  heading     TEXT,
  content     TEXT NOT NULL,
  token_est   INT,
  embedding   REAL[],
  tsv         tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(heading, '') || ' ' || content)) STORED,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (material_id IS NOT NULL OR note_id IS NOT NULL)
);
CREATE INDEX idx_chunks_user_material ON chunks(user_id, material_id);
CREATE INDEX idx_chunks_note ON chunks(note_id);
CREATE INDEX idx_chunks_tsv ON chunks USING gin(tsv);

CREATE TABLE chunk_concepts (
  chunk_id   BIGINT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
  concept_id INT    NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (chunk_id, concept_id)
);
CREATE INDEX idx_chunk_concepts_concept ON chunk_concepts(concept_id);

-- ---------------------------------------------------------------------------
-- Tasks, planner, focus sessions
-- ---------------------------------------------------------------------------
CREATE TABLE tasks (
  id             SERIAL PRIMARY KEY,
  user_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id     INT REFERENCES subjects(id) ON DELETE SET NULL,
  concept_id     INT REFERENCES concepts(id) ON DELETE SET NULL,
  exam_id        INT REFERENCES exams(id) ON DELETE SET NULL,
  material_id    INT REFERENCES materials(id) ON DELETE SET NULL,
  title          VARCHAR(255) NOT NULL,
  minutes        INT NOT NULL DEFAULT 25,
  status         VARCHAR(20) NOT NULL DEFAULT 'todo',      -- todo | in_progress | done
  priority       SMALLINT NOT NULL DEFAULT 2,             -- 1 high .. 3 low
  kind           VARCHAR(20) NOT NULL DEFAULT 'custom',   -- custom | review | gap | reading | practice | revision | past_paper
  source         VARCHAR(20) NOT NULL DEFAULT 'user',     -- user | planner | gap | chat | resource
  due_date       DATE,
  scheduled_date DATE,
  completed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_tasks_user_sched ON tasks(user_id, scheduled_date);
CREATE INDEX idx_tasks_user_status ON tasks(user_id, status);

CREATE TABLE study_sessions (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id    INT REFERENCES tasks(id) ON DELETE SET NULL,
  subject_id INT REFERENCES subjects(id) ON DELETE SET NULL,
  concept_id INT REFERENCES concepts(id) ON DELETE SET NULL,
  kind       VARCHAR(10) NOT NULL DEFAULT 'focus',   -- focus | break
  started_at TIMESTAMPTZ NOT NULL,
  ended_at   TIMESTAMPTZ NOT NULL,
  minutes    INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_sessions_user_time ON study_sessions(user_id, started_at);

-- ---------------------------------------------------------------------------
-- Practice: flashcards & quizzes
-- ---------------------------------------------------------------------------
CREATE TABLE flashcards (
  id               SERIAL PRIMARY KEY,
  user_id          INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id       INT REFERENCES subjects(id) ON DELETE SET NULL,
  concept_id       INT REFERENCES concepts(id) ON DELETE SET NULL,
  material_id      INT REFERENCES materials(id) ON DELETE SET NULL,
  chunk_id         BIGINT REFERENCES chunks(id) ON DELETE SET NULL,
  source_page      INT,
  front            TEXT NOT NULL,
  back             TEXT NOT NULL,
  repetitions      INT  NOT NULL DEFAULT 0,
  interval_days    REAL NOT NULL DEFAULT 0,
  ease_factor      REAL NOT NULL DEFAULT 2.5,
  lapses           INT  NOT NULL DEFAULT 0,
  due_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_reviewed_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_flashcards_user_due ON flashcards(user_id, due_at);

CREATE TABLE review_logs (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  flashcard_id    INT NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
  rating          SMALLINT NOT NULL,          -- 1 again, 2 hard, 3 good, 4 easy
  confidence      SMALLINT,                   -- 1 guess, 2 unsure, 3 sure
  response_ms     INT,
  interval_before REAL,
  interval_after  REAL,
  reviewed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_review_logs_user ON review_logs(user_id, reviewed_at);

CREATE TABLE quiz_questions (
  id            SERIAL PRIMARY KEY,
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id    INT REFERENCES subjects(id) ON DELETE SET NULL,
  concept_id    INT REFERENCES concepts(id) ON DELETE SET NULL,
  material_id   INT REFERENCES materials(id) ON DELETE SET NULL,
  chunk_id      BIGINT REFERENCES chunks(id) ON DELETE SET NULL,
  source_page   INT,
  question      TEXT NOT NULL,
  options       JSONB NOT NULL,               -- array of strings
  correct_index SMALLINT NOT NULL,
  explanation   TEXT NOT NULL DEFAULT '',
  difficulty    SMALLINT NOT NULL DEFAULT 2,  -- 1 easy .. 3 hard
  origin        VARCHAR(20) NOT NULL DEFAULT 'generated', -- material | generated | diagnostic | seed
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_quiz_user_concept ON quiz_questions(user_id, concept_id);

CREATE TABLE quiz_attempts (
  id             SERIAL PRIMARY KEY,
  user_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id    INT NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
  selected_index SMALLINT NOT NULL,
  is_correct     BOOLEAN NOT NULL,
  confidence     SMALLINT,                    -- 1 guess, 2 unsure, 3 sure
  response_ms    INT,
  context        VARCHAR(20) NOT NULL DEFAULT 'practice', -- practice | diagnostic | mock | heal
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_attempts_user ON quiz_attempts(user_id, created_at);
CREATE INDEX idx_attempts_question ON quiz_attempts(question_id);

-- Timed mock exams
CREATE TABLE mock_exams (
  id            SERIAL PRIMARY KEY,
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_id       INT REFERENCES exams(id) ON DELETE SET NULL,
  subject_id    INT REFERENCES subjects(id) ON DELETE SET NULL,
  question_ids  INT[] NOT NULL,
  time_limit_s  INT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at  TIMESTAMPTZ,
  score         REAL,
  total         INT
);

-- ---------------------------------------------------------------------------
-- Diagnosis: gaps, misconceptions
-- ---------------------------------------------------------------------------
CREATE TABLE learning_gaps (
  id              SERIAL PRIMARY KEY,
  user_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concept_id      INT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  root_concept_id INT REFERENCES concepts(id) ON DELETE SET NULL,  -- deepest weak prerequisite found by tracing
  severity        VARCHAR(10) NOT NULL DEFAULT 'medium',          -- critical | high | medium
  reason          TEXT NOT NULL,
  status          VARCHAR(10) NOT NULL DEFAULT 'open',            -- open | healing | healed
  correct_streak  INT NOT NULL DEFAULT 0,
  heal_sessions   DATE[] NOT NULL DEFAULT '{}',                   -- distinct days with correct heal answers
  detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  healed_at       TIMESTAMPTZ,
  UNIQUE (user_id, concept_id)
);

CREATE TABLE misconceptions (
  id           SERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concept_id   INT REFERENCES concepts(id) ON DELETE SET NULL,
  question_id  INT REFERENCES quiz_questions(id) ON DELETE SET NULL,
  wrong_index  SMALLINT,
  title        VARCHAR(255) NOT NULL,
  wrong_belief TEXT NOT NULL,
  correction   TEXT NOT NULL,
  citation     TEXT,
  occurrences  INT NOT NULL DEFAULT 1,
  resolved     BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, question_id, wrong_index)
);

-- ---------------------------------------------------------------------------
-- Past papers & written answers
-- ---------------------------------------------------------------------------
CREATE TABLE past_papers (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id  INT REFERENCES subjects(id) ON DELETE SET NULL,
  exam_id     INT REFERENCES exams(id) ON DELETE SET NULL,
  material_id INT REFERENCES materials(id) ON DELETE SET NULL,
  title       VARCHAR(255) NOT NULL,
  year        INT,
  status      VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | processing | ready | failed
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE paper_questions (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paper_id   INT NOT NULL REFERENCES past_papers(id) ON DELETE CASCADE,
  number     VARCHAR(20),
  text       TEXT NOT NULL,
  marks      INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_paper_questions_paper ON paper_questions(paper_id);

CREATE TABLE question_concepts (
  paper_question_id INT NOT NULL REFERENCES paper_questions(id) ON DELETE CASCADE,
  concept_id        INT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
  PRIMARY KEY (paper_question_id, concept_id)
);

CREATE TABLE answer_submissions (
  id                SERIAL PRIMARY KEY,
  user_id           INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concept_id        INT REFERENCES concepts(id) ON DELETE SET NULL,
  paper_question_id INT REFERENCES paper_questions(id) ON DELETE SET NULL,
  question          TEXT NOT NULL,
  marks             INT NOT NULL DEFAULT 10,
  answer_text       TEXT,
  image_path        TEXT,
  score             REAL,
  feedback          JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Chat, XP, AI usage, notifications
-- ---------------------------------------------------------------------------
CREATE TABLE chat_messages (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id INT REFERENCES materials(id) ON DELETE SET NULL,  -- set when chat was scoped to one document
  mode        VARCHAR(20) NOT NULL DEFAULT 'tutor',             -- tutor | socratic
  role        VARCHAR(10) NOT NULL,                             -- user | assistant
  content     TEXT NOT NULL,
  sources     JSONB NOT NULL DEFAULT '[]',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_chat_user ON chat_messages(user_id, created_at);

CREATE TABLE xp_events (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event      VARCHAR(40) NOT NULL,
  amount     INT NOT NULL,
  ref_id     VARCHAR(60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_xp_user_day ON xp_events(user_id, event, created_at);

CREATE TABLE ai_usage (
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  requests   INT NOT NULL DEFAULT 0,
  tokens_in  BIGINT NOT NULL DEFAULT 0,
  tokens_out BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       VARCHAR(30) NOT NULL,
  title      VARCHAR(200) NOT NULL,
  body       TEXT,
  link       VARCHAR(255),
  dedupe_key VARCHAR(100),
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at DESC);
