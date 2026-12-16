-- Shot videos: the batches they are rendered in, and what WaveSpeed is doing for each job.
--
-- The same table and columns as supabase_shot_video_batches.sql, which was never part of the
-- migrations. Safe to run when they already exist. Only the backend reads and writes them.

create table if not exists public.video_generation_batches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  model text not null default '',
  settings jsonb not null default '{}',
  status generation_status not null default 'queued',
  total_jobs integer not null default 0,
  completed_jobs integer not null default 0,
  failed_jobs integer not null default 0,
  error_message text,
  created_at timestamptz default current_timestamp,
  updated_at timestamptz default current_timestamp,
  completed_at timestamptz
);

create index if not exists video_generation_batches_project_status_idx
  on public.video_generation_batches (project_id, status, created_at desc);

create or replace trigger video_generation_batches_updated_at
  before update on public.video_generation_batches
  for each row
  execute function update_updated_at();

alter table public.generation_jobs
  add column if not exists batch_id uuid references public.video_generation_batches(id) on delete cascade,
  add column if not exists provider_prediction_id text,
  add column if not exists provider_result_url text,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists next_poll_at timestamptz;

create index if not exists generation_jobs_batch_status_idx
  on public.generation_jobs (batch_id, status, created_at);

alter table public.video_generation_batches enable row level security;

notify pgrst, 'reload schema';
