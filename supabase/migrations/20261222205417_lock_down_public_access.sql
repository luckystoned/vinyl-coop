-- Lock down public access. REQUIRES the backend to run with
-- SUPABASE_SERVICE_ROLE_KEY (service role bypasses RLS). Applying this while
-- the backend still uses the anon key will break every read and write.
--
-- RLS stays enabled with no policies, so anon/authenticated get nothing.

DROP POLICY IF EXISTS "Allow public all tracks" ON public.tracks;
DROP POLICY IF EXISTS "Allow public read tracks" ON public.tracks;
DROP POLICY IF EXISTS "Allow public all practice_logs" ON public.practice_logs;

REVOKE ALL ON TABLE public.tracks FROM anon, authenticated;
REVOKE ALL ON TABLE public.practice_logs FROM anon, authenticated;

-- Covers: the bucket is public, so images keep loading through their public
-- URL without any policy. Uploads/updates now go only through the backend.
DROP POLICY IF EXISTS "Public can upload vinyl covers" ON storage.objects;
DROP POLICY IF EXISTS "Public can update vinyl covers" ON storage.objects;
DROP POLICY IF EXISTS "Public can view vinyl covers" ON storage.objects;
