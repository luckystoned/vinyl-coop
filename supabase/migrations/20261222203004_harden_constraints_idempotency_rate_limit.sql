-- Hardening: data constraints, DB-backed idempotency, login rate limiting,
-- storage limits. Additive: safe to apply while the app still uses the anon key.

-- 1. Value constraints (previously only enforced by the API)
ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_bpm_range CHECK (bpm IS NULL OR (bpm > 0 AND bpm <= 400)),
  ADD CONSTRAINT tracks_energy_range CHECK (energy IS NULL OR energy BETWEEN 1 AND 5);

ALTER TABLE public.practice_logs
  ADD CONSTRAINT practice_logs_rating_range CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);

-- 2. Idempotency token for transitions (replaces the in-memory map)
ALTER TABLE public.practice_logs ADD COLUMN IF NOT EXISTS client_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS practice_logs_client_token_key
  ON public.practice_logs (client_token);

-- 3. Login rate limiting shared across serverless instances.
--    RLS enabled with no policies: only the service role can touch it.
CREATE TABLE IF NOT EXISTS public.login_attempts (
  ip TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.login_attempts FROM anon, authenticated;

-- 4. Redundant policy ("Allow public all tracks" already covered SELECT)
DROP POLICY IF EXISTS "Allow public read tracks" ON public.tracks;

-- 5. Covers bucket: cap size and restrict to images
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'covers';
