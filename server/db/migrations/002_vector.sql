-- Optional pgvector support. If the extension is not installed on the server,
-- StudyOS keeps using chunks.embedding (REAL[]) and computes similarity in Node.
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS vector;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pgvector not available (%). Using REAL[] embeddings.', SQLERRM;
    RETURN;
  END;
  EXECUTE 'ALTER TABLE chunks ADD COLUMN IF NOT EXISTS embedding_v vector(768)';
  EXECUTE 'CREATE INDEX IF NOT EXISTS idx_chunks_embedding_v ON chunks USING hnsw (embedding_v vector_cosine_ops)';
END $$;
