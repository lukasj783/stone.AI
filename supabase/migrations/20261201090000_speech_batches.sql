-- Project-wide speech batches: "Generate speech for all scenes at once" on the Voices page.
--
-- A batch has one generation_jobs row per script line to speak (kind 'voice',
-- speech_batch_id set, settings.block_id naming the line). Each job is one ElevenLabs
-- request on the `speech` Celery queue (or the in-backend fallback), so the speech worker's
-- concurrency caps how many lines are spoken at the same time. Progress is read from the jobs.

create table if not exists public.speech_batches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  model text not null,
  settings jsonb not null default '{}',
  status generation_status not null default 'queued',
  total_lines integer not null default 0,
  error_message text,
  created_at timestamptz default current_timestamp,
  updated_at timestamptz default current_timestamp,
  completed_at timestamptz
);

create index if not exists speech_batches_project_status_idx
  on public.speech_batches (project_id, status, created_at desc);

drop trigger if exists speech_batches_updated_at on public.speech_batches;
create trigger speech_batches_updated_at
  before update on public.speech_batches
  for each row
  execute function update_updated_at();

alter table public.generation_jobs
  add column if not exists speech_batch_id uuid references public.speech_batches(id) on delete set null;

create index if not exists generation_jobs_speech_batch_idx
  on public.generation_jobs (speech_batch_id, status);

alter table public.speech_batches enable row level security;
drop policy if exists "public select" on public.speech_batches;
drop policy if exists "public insert" on public.speech_batches;
drop policy if exists "public update" on public.speech_batches;
drop policy if exists "public delete" on public.speech_batches;
create policy "public select" on public.speech_batches for select using (true);
create policy "public insert" on public.speech_batches for insert with check (true);
create policy "public update" on public.speech_batches for update using (true) with check (true);
create policy "public delete" on public.speech_batches for delete using (true);

notify pgrst, 'reload schema';
