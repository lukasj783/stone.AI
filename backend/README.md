# Backend API

## Environment Variables

Create a `.env` file in `backend` (or set environment variables in your shell):

```env
REPLICATE_API_TOKEN=<paste-your-token-here>
CORS_ORIGINS=http://localhost:3000
SUPABASE_URL=<your-supabase-url>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
WAVESPEED_API_KEY=<your-wavespeed-api-key>
REDIS_URL=redis://localhost:6379/0
SHOT_VIDEO_POLL_SECONDS=5
```

`CORS_ORIGINS` accepts comma-separated origins.

### ElevenLabs voices (narration and dialogue)

```env
ELEVENLABS_API_KEY=<your-elevenlabs-api-key>
# Optional:
ELEVENLABS_MODEL=eleven_v4              # eleven_v4_turbo for low-latency use
ELEVENLABS_OUTPUT_FORMAT=mp3_44100_128
ELEVENLABS_MAX_CONCURRENCY=2            # parallel requests; your plan caps this
AUDIO_STORAGE_BUCKET=output-audio
ELEVENLABS_STT_MODEL=scribe_v2          # times the lyrics of music video songs
```

Apply `supabase/migrations/20261123090000_voice_line_audio.sql` to create the public
`output-audio` bucket. The studio's **Audio → Voices** page assigns an ElevenLabs voice
to each character and a narrator, then voices a scene line by line. Screenplay
parentheticals become ElevenLabs audio tags (`(whispering)` → `[whispers]`,
`(beat)` → `[short pause]`); directions that are not about the voice (`V.O.`,
`to Amina`, `pointing to the bottle`) are left out and listed under each line.

**Voice cloning** (ElevenLabs Instant Voice Clone, paid plans only): the Voices page's
**Clone a voice** form uploads up to 10 recordings (20 MB each) of one speaker and can hand
the clone straight to a character or the narrator. The request is refused unless the user
confirms the speaker agreed to it; the confirmation time is stored with the voice
(`characters.metadata.tts.clone`, `projects.settings.audio.narrator_clone`). ElevenLabs may
still require the speaker to pass its voice captcha on elevenlabs.io before the clone
can speak, and it blocks samples that match protected Voice Library voices.

**Voice design** (ElevenLabs Voice Design, `ELEVENLABS_DESIGN_MODEL`, default `eleven_ttv_v3`):
**Design** on the Voices page writes a voice description from the character's profile
(age, gender, tone, accent, pace, pitch, personality and the project language) and uses
their own script lines as preview text, so a Swahili character's previews speak
Swahili. ElevenLabs returns a few previews; the one you keep is saved to the account and
assigned. No recordings or consent step are involved, which suits fictional characters.

- `GET /api/story/audio/voices/design/suggestion?project_id=...&target=<character id|narrator>`
- `POST /api/story/audio/voices/design` `{project_id, description, sample_text?}` → previews (base64 mp3)
- `POST /api/story/audio/voices/design/save` `{project_id, generated_voice_id, voice_name, description, character_id? | as_narrator?}`
- `GET /api/story/audio/voices` ElevenLabs voices for the key
- `POST /api/story/audio/voices/clone` multipart: `project_id`, `name`, `files[]`, `consent_confirmed=true`, optional `description`, `remove_background_noise`, `character_id` or `as_narrator`
- `GET /api/story/audio/overview?project_id=...` cast, narrator, language, scenes
- `PUT /api/story/audio/settings` narrator voice, `language_code` (`sw` = Swahili), `narrate_action`
- `PUT /api/story/audio/characters/voice` set or clear a character's voice
- `GET /api/story/audio/scene?project_id=...&scene_id=...` lines as they will be sent
- `POST /api/story/audio/scene/generate` voice a scene, or only `block_ids`

## Run

```powershell
cd backend
python main.py
```

## Storyboard Shot Video Worker

Apply `supabase_shot_video_batches.sql` after `supabase_studio_schema.sql`. The
Storyboard workspace queues every completed storyboard image in a project as a
Seedance 2.0 image-to-video job. FastAPI enqueues work only; Redis and a Celery
worker submit and poll WaveSpeed independently.

Start Redis, then run the API and worker in separate terminals:

```powershell
redis-server
cd backend
python main.py
celery -A core.celery_app.celery_app worker --loglevel=INFO --concurrency=3
```

The worker needs public Supabase `output-images` URLs so WaveSpeed can read the
storyboard stills, and it writes completed MP4s to `output-videos`.

## Generate All Scenes at Once (storyboard batches)

Apply `supabase/migrations/20261126090000_storyboard_batches.sql`. A batch runs on the
Celery workers when Redis and both storyboard workers are running (`run_storyboard_workers.py`,
or double-click `start_storyboard_workers.bat` on Windows). Otherwise it runs on worker threads
inside the backend (the fallback), and a Celery batch whose Redis or workers stay gone for 60
seconds is finished there.

```env
STORYBOARD_FALLBACK=on            # off: only run batches on Celery
STORYBOARD_BATCH_CONCURRENCY=30   # frames drawn at the same time
STORYBOARD_PLAN_CONCURRENCY=10    # scenes planned at the same time
WAVESPEED_IMAGE_TIMEOUT_SECONDS=600
```

Set `STORYBOARD_FALLBACK=off` in production, or whenever the backend runs as more than one
process: the fallback keeps its work in one process's memory, so another process would report
its batches as stopped. With it off, starting a batch while Celery is down returns a clear error
(HTTP 503), and a running batch waits in Redis until the workers come back.

## Music video songs

Apply `supabase/migrations/20261215090000_music_video_songs.sql`, and install `ffmpeg` on the
machine that runs the API (it must be on `PATH`; it reads the uploaded songs).

A music video project starts on the studio's **Song** page. Uploading a song (10 seconds to
10 minutes) decodes it for its length, waveform and loudness, then runs four paid steps on a
worker thread inside the API process:

| Step | Model | Gives | Approximate price |
|---|---|---|---|
| `vocals` | WaveSpeed `wavespeed-ai/audio-vocal-isolator` | the voice without the music | $0.001 per second |
| `structure` | Replicate `cwalo/all-in-one-music-structure-analysis` | BPM, beats, bars, verse/chorus/bridge | $0.12 per song |
| `lyrics` | ElevenLabs Scribe | the time of every sung word | see your ElevenLabs plan |
| `director` | Google `gemini-4-neon` | mood, meaning, the video's story and look, an idea per section | under $0.10 per song (estimate) |

The **music director** runs on Google's own API through the `google-genai` SDK, because Neon isn't
on Replicate. It needs a key from a Google project with billing (Neon has no free tier):

```env
GEMINI_API_KEY=<your-google-api-key>
MUSIC_DIRECTOR_MODEL=gemini-4-neon      # optional
```

`GEMINI_MODEL` is something else: the text model the script tools run on Replicate. The director
gets a small copy of the song, the sections, the lyrics, the names of the references and the
user's wishes, with storage at Google switched off (`store=false`). It never supplies times. Its
proposal is marked `is_outdated` when the sections or lyrics change afterwards.

A step that fails doesn't stop the others. Without `structure`, the tempo comes from the
samples and the song is cut into 8-bar parts for the user to name. `analyse` repeats only the
unfinished steps unless told otherwise. Pasted lyrics keep their own wording and take their
times from the words that were heard; changing them later re-times them for free. Like the
storyboard fallback this assumes one API process: after a restart an unfinished analysis is
shown as stopped.

- `GET /api/music-video/{project_id}` the song map and the references
- `POST /api/music-video/{project_id}/song` multipart: `file`, optional `lyrics`, `language` (`sw` = Swahili)
- `POST /api/music-video/{project_id}/song/analyse` `{steps?, language?, director_note?}`; `{"steps": ["director"]}` asks only the director again
- `PATCH /api/music-video/{project_id}/song` `{run_id, sections?, lyric_lines?, user_lyrics?, bpm?, beat_offset?, direction?, confirmed?}`
- `POST /api/music-video/{project_id}/references` multipart: `kind` (`character|location|object|style|motion`), `file`
- `PATCH`, `DELETE /api/music-video/{project_id}/references/{reference_id}`

### The shot plan

Once the song map is confirmed, the studio's **Shot Plan** page turns it into shots. The code
cuts the song on its beats (`services/shot_cuts.py`; 0.5 to 15 seconds a shot, at most 160), and
`GEMINI_MODEL` then describes the fixed shots in one paid Replicate request: what is seen, who is
in it, where, the camera, and the type (`performance`, `dance`, `story` or `detail`). The model
never supplies times. It runs on a worker thread like the song analysis, and a failed run keeps
the earlier plan.

The user edits the plan, then applies it. Applying writes the project's characters, environments,
objects, scenes (one per song section) and shots, which Storyboards, Shot List and the Timeline
use as usual. It generates nothing. Applying again keeps the frames of shots whose picture didn't
change. If scenes or frames would be lost it answers `applied: false` with the counts, and goes
ahead only with `confirmed: true`.

- `GET /api/music-video/{project_id}/plan`
- `POST /api/music-video/{project_id}/plan` `{pacing?, note?}`; `pacing` is `calm`, `balanced` or `fast`
- `PATCH /api/music-video/{project_id}/plan` `{plan_id, concept?, look?, characters?, places?, objects?, shots?}`
- `POST /api/music-video/{project_id}/plan/apply` `{plan_id, confirmed?}`

### The shots' videos

Apply `supabase/migrations/20261215100000_shot_videos.sql`. It also adds what the Storyboard Shot
Video Worker above needs, so `supabase_shot_video_batches.sql` isn't needed any more.

Once the frames are drawn, the studio's **Video Clips** page renders every shot with the WaveSpeed
model that fits it (`services/shot_methods.py`):

| Method | Used for | Model | Per second (480p / 720p / 1080p) |
|---|---|---|---|
| `lip_sync` | `performance` shots where something is sung and the face is visible | `alibaba/happywan/talking-avatar` | $0.0475 / $0.095 / $0.19 |
| `dance` | `dance` shots, when the Song page has a dance video | `alibaba/happywan/motion-control` | $0.095 / $0.19 / $0.38 |
| `animate` | everything else | `alibaba/happywan/image-to-video` | $0.0475 / $0.095 / $0.19 |

The user can pick another method per shot. Clips are whole seconds, at least 2, and are trimmed to
the shot on the timeline. Lip sync hears the separated vocals (or the whole song when there are
none), cut to the shot. A dance video at least as long as the song is taken as danced to it, so the
same moment is used; a shorter one carries on from shot to shot and repeats. Clips have no music:
the song plays on the timeline.

Jobs run on threads inside the API process (`SHOT_RENDER_CONCURRENCY`, default 6), without Redis
or Celery, and assume one API process. A request is never sent twice: if WaveSpeed didn't answer,
the shot says so instead. After a restart, jobs WaveSpeed already has are picked up again, and the
ones that were still waiting are marked as not made. `ffmpeg` and `ffprobe` must be on `PATH`.

- `GET /api/music-video/{project_id}/videos` every shot with its frame, video, method and status
- `POST /api/music-video/{project_id}/videos` `{resolution?, shot_ids?}`; without `shot_ids`, every shot that has a frame but no video that fits. Paid
- `POST /api/music-video/{project_id}/videos/stop` cancels the shots still waiting
- `PATCH /api/music-video/{project_id}/videos/{shot_id}` `{method?, dance_id?}`; no `method` goes back to the automatic choice

## Objects and Environments (profiles and object sheets)

No migration: everything lives in `metadata` JSONB and `asset_links` roles.

**Profiles.** Fields the user types are stored in `metadata.profile` and marked in
`metadata.manual_overrides`. A blank or `null` value removes both the value and the mark.
Re-running "Extract from script" keeps them. The field lists are in `services/entity_profiles.py`.

- Objects (`props`): `size`, `shape`, `colors`, `material`, `branding`, `details`.
  Read with `GET /api/story/objects?project_id=` and change with
  `PATCH /api/story/objects/{id}` (`{"project_id", "profile": {"size": "330 ml"}}`).
- Environments: the `description` column plus `look`, `lighting`, `fixed_features`.
  `GET /api/story/environments?project_id=` lists script environments with their main image;
  `PATCH /api/story/environments/{id}` takes `description`, `tags` and `profile`.
  An unknown profile key is a 400.

**Object sheets** (`services/object_sheet.py`) work like character sheets, without the
automatic check. One 16:9 image shows the object from the front, back, left side and
three-quarter view, plus a close-up of its label. It is drawn by a storyboard model on the
blank canvas from the profile, an optional prompt and up to four reference images
tagged `object` or `style`.

- `POST /api/image/object-sheet/generate` (form: `project_id`, `object_id`, `prompt`, `model`,
  `images[]`, `image_tags[]`). Every result is linked as `object_sheet_candidate`, and the first
  one is approved automatically. An object with nothing but a name is refused with a 400.
- `POST /api/image/object-sheet/approve` (JSON `{project_id, object_id, asset_id}`) makes a
  candidate the `object_sheet` and records it in `props.metadata.object_sheet`. An asset that
  is not one of this object's candidates is a 404. The gallery's main image is not changed.

**What the storyboard sends.** A frame that shows an object with an approved sheet sends the
sheet first, then gallery images within the object's cap. The prompt says the sheet shows one
object several times, to be drawn once. An object without a sheet uses its gallery as before.
The `PROPS:` line has one `- Name: description; size; ...` entry per object. The `LOCATION:`
line adds the environment's description, look, lighting and `always: <fixed features>`.
Existing frames change only when their scene is regenerated.

## Endpoints

- `GET /` health check
- `POST /api/images/generate`
- `POST /api/video/shot-batches` queue all completed storyboard shots in a project
- `GET /api/video/shot-batches/{batch_id}?project_id=...` read batch progress
- `POST /api/video/shot-batches/{batch_id}/retry-failed` retry failed shots only

Request body example:

```json
{
  "model": "seedream45",
  "prompt": "A futuristic skyline at sunset",
  "aspect_ratio": "16:9",
  "num_images": 1
}
```
