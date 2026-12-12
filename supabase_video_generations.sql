-- Apply this SQL in your Supabase SQL Editor. Safe to run more than once.
--
-- One row per finished video. The backend writes and deletes rows with the
-- service-role key, which bypasses Row Level Security; the frontend only reads
-- them (Assets page, Image to Video history) with the public key.

CREATE TABLE IF NOT EXISTS video_generations (
    id SERIAL PRIMARY KEY,
    generation_type TEXT,
    model TEXT,
    prompt TEXT,
    aspect_ratio TEXT,
    duration INTEGER,
    resolution TEXT,
    result_video_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Anyone may read; only the backend may add, change or delete rows.
ALTER TABLE video_generations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public select" ON video_generations;
DROP POLICY IF EXISTS "public insert" ON video_generations;
CREATE POLICY "public select" ON video_generations FOR SELECT USING (true);

NOTIFY pgrst, 'reload schema';
