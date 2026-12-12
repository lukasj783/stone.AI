-- Apply this SQL in your Supabase SQL Editor. Safe to run more than once.
--
-- One row per image generation. The backend adds, updates and deletes rows
-- with the service-role key, which bypasses Row Level Security; the frontend
-- only reads them (Assets page, Image home) with the public key.

CREATE TABLE IF NOT EXISTS image_generations (
    id SERIAL PRIMARY KEY,
    model TEXT,
    prompt TEXT,
    aspect_ratio TEXT,
    num_images INTEGER,
    resolution TEXT,
    image_mapping JSONB,
    result_images TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Anyone may read; only the backend may add, change or delete rows.
ALTER TABLE image_generations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public select" ON image_generations;
DROP POLICY IF EXISTS "public insert" ON image_generations;
CREATE POLICY "public select" ON image_generations FOR SELECT USING (true);

NOTIFY pgrst, 'reload schema';
