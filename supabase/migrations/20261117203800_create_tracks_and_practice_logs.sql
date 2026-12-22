CREATE TABLE IF NOT EXISTS public.tracks (
    id TEXT PRIMARY KEY,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    track TEXT NOT NULL,
    bpm NUMERIC(6, 2),
    key TEXT,
    camelot_key TEXT,
    energy INTEGER,
    dj_use TEXT,
    vinyl_side TEXT,
    tags TEXT[] DEFAULT '{}',
    cover_url TEXT,
    genre TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.practice_logs (
    transition_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source_track_id TEXT NOT NULL,
    source_artist TEXT,
    source_album TEXT,
    source_track TEXT,
    target_track_id TEXT NOT NULL,
    target_artist TEXT,
    target_album TEXT,
    target_track TEXT,
    mode TEXT NOT NULL,
    genre_filter TEXT NOT NULL,
    transition_type TEXT NOT NULL,
    suggested_pitch_pct NUMERIC(6, 2) NOT NULL,
    used_pitch_pct NUMERIC(6, 2) NOT NULL,
    pitch_bend_pct NUMERIC(6, 2),
    rating INTEGER,
    notes TEXT,
    recommendation_reasons TEXT
);

CREATE INDEX IF NOT EXISTS idx_practice_logs_session_id ON public.practice_logs(session_id);
CREATE INDEX IF NOT EXISTS idx_practice_logs_created_at ON public.practice_logs(created_at DESC);

ALTER TABLE public.tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read tracks" ON public.tracks
    FOR SELECT TO anon, authenticated
    USING (true);

CREATE POLICY "Allow public all tracks" ON public.tracks
    FOR ALL TO anon, authenticated
    USING (true)
    WITH CHECK (true);

CREATE POLICY "Allow public all practice_logs" ON public.practice_logs
    FOR ALL TO anon, authenticated
    USING (true)
    WITH CHECK (true);

GRANT ALL ON TABLE public.tracks TO anon, authenticated;
GRANT ALL ON TABLE public.practice_logs TO anon, authenticated;
