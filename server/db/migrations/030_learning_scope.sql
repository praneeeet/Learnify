-- Add chat source scope ('materials' | 'hybrid' | 'outside') and optional subject scoping.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS scope VARCHAR(20) NOT NULL DEFAULT 'materials';
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS subject_id INT REFERENCES subjects(id) ON DELETE SET NULL;
