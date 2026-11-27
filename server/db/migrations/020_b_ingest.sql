-- Agent B: ingestion bookkeeping and per-day reading time.
-- ingest_started_at lets the worker re-queue materials stuck in 'processing' (e.g. after a crash).
ALTER TABLE materials ADD COLUMN IF NOT EXISTS ingest_started_at TIMESTAMPTZ;

-- reading_progress keeps the all-time total in seconds_spent; day/day_seconds hold today's share
-- so the `reading` XP can be awarded once per material per day after 5 minutes of reading that day.
ALTER TABLE reading_progress ADD COLUMN IF NOT EXISTS day DATE;
ALTER TABLE reading_progress ADD COLUMN IF NOT EXISTS day_seconds INT NOT NULL DEFAULT 0;
