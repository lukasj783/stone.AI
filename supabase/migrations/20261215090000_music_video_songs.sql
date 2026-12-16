-- Music videos start from a song: one analysed song per project (the "song map"), the pictures
-- and motion clips the video should use, and the shot plan cut to that song.
--
-- Only the backend (service role) reads and writes these tables, so row level security is on
-- with no public policies.

create table if not exists public.music_video_songs (
  project_id uuid primary key references public.projects(id) on delete cascade,
  -- Changes with every analysis, so an old background run can't overwrite a newer song.
  run_id uuid not null,
  status text not null default 'running' check (status in ('running', 'ready', 'failed')),
  -- {"vocals" | "structure" | "lyrics" | "director": {"status": ..., "message": ...}}
  steps jsonb not null default '{}',
  error_message text,

  file_name text not null,
  audio_url text not null,
  vocals_url text,
  duration double precision not null,
  language text,

  bpm double precision,
  beat_offset double precision not null default 0,
  beats jsonb not null default '[]',
  downbeats jsonb not null default '[]',
  -- Loudest sample per slice of the song, and loudness per second, both 0 to 1.
  peaks jsonb not null default '[]',
  energy jsonb not null default '[]',

  -- [{id, label, start, end}], covering the whole song without gaps.
  sections jsonb not null default '[]',
  -- The lyrics as the user pasted them, the words heard in the song, and the timed lines.
  user_lyrics text not null default '',
  words jsonb not null default '[]',
  lyric_lines jsonb not null default '[]',

  -- The music director's proposal: {summary, genre, mood, themes, story, look, sections:
  -- [{section_id, mood, meaning, idea, shot_type}], based_on}, and what the user asked it for.
  direction jsonb,
  director_note text not null default '',

  -- Set when the user has checked the song map; planning a video needs it.
  confirmed_at timestamptz,
  created_at timestamptz default current_timestamp,
  updated_at timestamptz default current_timestamp
);

drop trigger if exists music_video_songs_updated_at on public.music_video_songs;
create trigger music_video_songs_updated_at
  before update on public.music_video_songs
  for each row
  execute function update_updated_at();

create table if not exists public.music_video_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('character', 'location', 'object', 'style', 'motion')),
  name text not null,
  url text not null,
  created_at timestamptz default current_timestamp
);

create index if not exists music_video_references_project_idx
  on public.music_video_references (project_id, created_at);

create table if not exists public.music_video_plans (
  project_id uuid primary key references public.projects(id) on delete cascade,
  -- Changes every time the video is planned, so edits and old runs can't land on a newer plan.
  plan_id uuid not null,
  status text not null default 'running' check (status in ('running', 'ready', 'failed')),
  error_message text,

  pacing text not null default 'balanced' check (pacing in ('calm', 'balanced', 'fast')),
  note text not null default '',
  -- The sections and lyrics the plan was made for, to tell when it is out of date.
  based_on text not null default '',

  concept text not null default '',
  look text not null default '',
  -- [{name, description, role}], [{name, description}] and [{name, description}].
  characters jsonb not null default '[]',
  places jsonb not null default '[]',
  objects jsonb not null default '[]',
  -- [{id, start, end, type, description, shot_size, camera_angle, camera_motion, characters,
  -- place, objects}], in order and covering the whole song without gaps.
  shots jsonb not null default '[]',

  -- When the plan was last turned into scenes and shots, and whether it was changed since.
  applied_at timestamptz,
  is_changed boolean not null default false,
  created_at timestamptz default current_timestamp,
  updated_at timestamptz default current_timestamp
);

drop trigger if exists music_video_plans_updated_at on public.music_video_plans;
create trigger music_video_plans_updated_at
  before update on public.music_video_plans
  for each row
  execute function update_updated_at();

alter table public.music_video_songs enable row level security;
alter table public.music_video_references enable row level security;
alter table public.music_video_plans enable row level security;

insert into storage.buckets (id, name, public) values ('input-audios', 'input-audios', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('input-videos', 'input-videos', true)
  on conflict (id) do nothing;

notify pgrst, 'reload schema';
