# OpenArt Director: AI Music Video, Key Concepts and Workflow

Research notes from inspecting https://openart.ai/suite/director (December 2026).

**Sources**
- The live Director page, inspected with Playwright while logged out. Projects and examples need a sign-in, so the logged-in screens come from the next source.
- OpenArt's official tutorial "Vibe Direct Your Own Music Video | OpenArt Director" (https://www.youtube.com/watch?v=VUMGl7giVM4): its transcript, plus frames captured at each step. The frames are in `.playwright-mcp/mv-frame-*.png`; each file is named after its second in the video.
- The public Music Video feed (`/suite/director/feed/music-video`) and its post pages.

Items marked *(inferred)* are my reading of the evidence, not something the UI shows directly.

---

## 1. Core idea: "vibe directing"

The user never writes technical prompts. They give a **song**, an optional **character**, and a **plain-language vibe**. An LLM agent (the "director", named **Ori** in the UI) then does the following:

1. asks a few multiple-choice clarifying questions,
2. plans the scenes and shots from the song and its lyrics,
3. generates **anchors**, which are reference images for cast, locations and props,
4. writes a prompt for each shot and renders the clips,
5. lays the clips out on a timeline over the song.

The user can redirect in chat at each checkpoint ("Guide me" mode), or let the agent run straight through ("Just make it").

> "No complicated prompts, no editing skill, no generating clip one by one. I literally just described the vibe I wanted and it built this." (tutorial)

---

## 2. End-to-end workflow

```
[Director home] ──Music Video quick start──► [Music Video intake form]
                                                  │ song + character + visual direction
                                                  ▼
                                    "Direct my music video →"
                                                  │
                                                  ▼
[Agent chat]  clarifying multiple-choice questions  ◄── user answers (free text allowed)
      │
      ▼
 Scene plan  ──"Scene plan locked"──►  user can redirect ("add more extravagant scenes…")
      │
      ▼
 ANCHORS (visual DNA): Cast × N, Locations × N, Props × N   ← "first image spend"
      │        [View]  [Looks good!]   or "flag any to regenerate"
      ▼
 Shot prompts written ──► clips rendered (image → video, ~6–8s each)
      │
      ▼
[Editor] timeline: video track + song track + voiceover + captions
      │
      ▼
 Edit by chat ("Edit shot 2.1 …"), by clip (Recreate / Edit prompt),
 or by hand (drag to replace or insert, speed, volume)  ──► Download
```

### Step 1: Entry (Director home, `/suite/director`)
- Hero composer: "Vibe Direct Your Next Video. Create videos by chatting with AI."
  - The rotating placeholder includes "Turn my song into a music video…"
  - `+` Attach: **Upload from local** (Images / Audio / Videos / Docs) or **Upload from my assets** (Characters / Media).
  - **Model picker**: the LLM that drives the agent (Sonnet 5.5, Opus 5 / 5.5, GPT 5.5, GPT 5.6 Sol, GPT 6.1 Sol, GPT 6 Astra…).
  - **Run mode**: `Guide me` ("I'll review each step before moving on") or `Just make it` ("Skip straight to the finished video").
  - Voice input, plus a **Start directing** button that stays disabled until there is input.
- **Quick Starts** row of template cards: Launch Video, Short Film, **Music Video**, Real Estate, Product Ads, Ad Remake, Social Content, UGC Ads, Micro Drama, Brand Film, Explainer, Film Trailer. Clicking one sets `?quickStart=music-video`.
- **Director Projects** (your projects plus "Example" projects) and an **Inspirations** feed by category, where each post has a **Direct this** remix button.

### Step 2: Music Video intake form
The title reads "Make Music Videos. One song. Any mood. Infinite vibes." The left side is a carousel of example music videos with a play bar. The right side is a three-field form:

| Field | Required | Notes |
|---|---|---|
| **Your song** | yes | Audio upload; the tile shows the file name (e.g. `cash flow.mp3`) |
| **Who's in your story?** | optional | Character reference image(s), auto-tagged `@image1`, `@image2` … |
| **Visual direction** | optional | Free-text vibe, **500-character limit** with a live counter |

The call to action is **"Direct my music video →"**.

Example visual direction from the tutorial:
> "Create a performance based + narrative music video. Make it unhinged, arrogant, extreme show-off money vibe and make sure the lead moves to beats and include some content that is handheld camera vibe. In realistic looking setting and realistic movement. Make sure the music video action and setting is designed based on the lyrics. Move to beats. Be creative. Immense swag and be dynamic with the camera angle."

Feed posts show that a "starting brief" can also be a structured spec: duration (2:31), format (16:9), style, mood, and editing style (pacing, angle changes).

### Step 3: Clarifying questions (agent chat)
- The agent asks a few **multiple-choice questions** while it works.
- Free-text answers are accepted, even "no idea what that's about, just go with what the music is about…".
- *(inferred)* The questions settle concept, narrative versus performance balance, and look. The song's lyrics and beats feed the plan: the brief asks for action "based on the lyrics" and "move to beats".

### Step 4: Scene plan
- The agent produces a scene plan and announces "Scene plan locked".
- Shots are addressed as **scene.shot** (e.g. `shot 2.1`), and the user can refer to them in chat.
- This is the **first redirect checkpoint**. In the tutorial the user typed "add a few more extravagant scenes like a private jet…", and the agent re-planned with new locations (jet cabin, mansion-pool-yacht) plus props (champagne).

### Step 5: Anchors (the consistency system)
- Agent message: "Now I'll generate the visual anchors: your lead built from your reference, the props, and the three locations. This is the first image spend."
- Anchors are the **"visual DNA for every shot"**: reference images that every shot is conditioned on, so the character, locations and props don't drift between clips.
- They come back as an **Anchors card**, e.g. "Your Cash Flow Anchors: Cast × 3 · Locations × 4 · Props × 6", with **View** and **Looks good!** buttons. The user approves them, or flags any for regeneration.
- On re-plan the agent **reuses the existing anchors verbatim** and only generates the new ones ("6 new… plus your 7 reused ones held verbatim").
- It retries failures on its own ("One location hit a transient hiccup and was auto-retried successfully").

### Step 6: Shot prompts and rendering
- After approval, the agent "writes the shot prompts and starts rendering".
- Clips are short: duration badges read **6s** and **8s**. *(inferred)* Each one is generated image→video from anchor-conditioned keyframes.
- A full-screen **"Generating…"** state with a glowing frame appears while the video is assembled.

### Step 7: Editor and revision
Three ways to edit, from easiest to most manual:
1. **Chat (recommended)**: "Edit shot 2.1. I want a handheld, real-camera feeling… helicopter dropping USD bills… top-down, then a fast drone-style zoom out… She does not have to sing in this scene." The agent rewrites the prompt behind the scenes and regenerates.
2. **Per clip**: select the clip on the timeline, then **Edit** to change its prompt by hand, or **Recreate** to regenerate it. **History** keeps earlier versions.
3. **Manual timeline**: drag a generated asset **onto** a clip until it turns pink to **replace** it; drop it **between** clips to **insert**. Each clip has its own **speed** and **volume**.

---

## 3. UI components (logged-in project view)

### 3.1 Agent chat panel (left)
- **Header**: project-name dropdown (e.g. "Cash Flow Flex"), plus **Trace** and **Dev** buttons. *(inferred)* These show the agent's tool-call trace.
- **Agent status**: "Ori has been at it for 2m 23s", with a live timer.
- **Step checklist card**: the agent's tool steps as a checklist, for example:
  - Generating the lead, props, and locations
  - Loading the reference-anchor generation capability for this music video
  - Reading the music video's cast, prop, and location list
  - Reviewing how each reference anchor should be rendered
  - Creating the reference images for the Lead, props, and locations
  - **Generate Images**: inline thumbnail strip of results as they arrive
- **Structured result cards** inside the chat: the Anchors card with counts and View / Looks good! buttons, and a Continue reply chip.
- **Composer**: placeholder "What's your vision? Tip: use @ to reference a shot." It has `+` attach, `@` mention (shots and assets), the run-mode toggle (Guide me), a send button, and a **stop** button while the agent runs.
- Final output card with a **Download** button.

### 3.2 Preview player (center)
- A large preview of the selected clip or the full cut, with timecode `00:00:06 / 00:00:48`, play/pause and fullscreen.

### 3.3 Inspector (right)
- Variants and thumbnails of the selected shot, with duration badges (`6s`, `8s`).
- **Volume** slider (100%) and **Speed** slider (1.00x).
- **Edit** (prompt) and **History** (versions) buttons, plus a **Generate** button.

### 3.4 Timeline (bottom)
- **Toolbar**: Recreate, Edit, split left/right, duplicate, download, delete, plus a zoom slider.
- **Add row**: **Add shot**, **Add music**, **Add voiceover**, **Add caption**.
- **Tracks**:
  1. Video track: clip thumbnails, each with a play icon; the selected clip has a pink outline.
  2. Music track: the song as one purple waveform clip.
  3. Extra audio track (`+`), for voiceover.
  4. Caption/overlay track (`+`, eye icon).
- Pink playhead; drag-and-drop replace or insert as described in Step 7.

### 3.5 Feed and remix
- Post detail: the video, author, category tag, **Starting brief** (expandable), **References** (image grid), and a **Direct this** button that starts a new project from that brief and those references.

---

## 4. Data model *(inferred from the UI)*

```
Project
 ├─ title, aspect ratio, run mode (guide | auto), agent model
 ├─ brief: song (audio asset), characters[@imageN], visualDirection (≤500 chars)
 ├─ chat: messages + agent steps (tool calls, trace)
 ├─ anchors: { cast[], locations[], props[] }   (reference images, reusable)
 ├─ scenes[]
 │    └─ shots[] (id "scene.shot", e.g. 2.1)
 │         ├─ prompt (agent-written, user-editable)
 │         ├─ anchorRefs[]          (which cast/location/props it uses)
 │         ├─ songRange (start/end in the track)
 │         └─ versions[] (history) ─ clip: video url, duration, speed, volume
 └─ timeline: videoTrack[clipRefs], musicTrack(song), voiceoverTrack, captionTrack
```

---

## 5. Known limitations (stated by OpenArt in the tutorial)

- **Video and audio are separate tracks.** If you delete a clip, the video shifts and **goes out of sync with the song**. OpenArt says it is working on this.

**Lesson for our build**: lock each shot to a **time range in the song**, not to a position in a list. Deleting a shot should leave a gap or stretch a neighbor, not ripple the rest out of sync.

---

## 6. Takeaways for building our own version

1. **Intake form**: a song plus optional character plus a 500-character vibe gives a low-effort start. Keep a free-form chat entry too.
2. **Analyze the song first**: duration, BPM and beat grid, sections (verse/chorus), and lyrics via transcription. Then plan shots to land on beats and section changes, and size each shot's length to the gap between beats.
3. **Checkpointed agent**: clarify, plan, anchors, render. Pause for approval in "Guide me" mode; run straight through in "Just make it" mode.
4. **Anchors as the consistency layer**: generate cast, location and prop reference images once, reuse them for every shot, and only regenerate what changed.
5. **Addressable shots** (`2.1`) and `@` mentions, so a chat edit can target one shot.
6. **Show the agent's work**: a step checklist, inline thumbnails, a running timer, a stop button, and a Trace/Dev view.
7. **Three editing layers**: chat edit, per-clip prompt edit or recreate with version history, and a manual timeline (replace or insert by drag, speed, volume).
8. **Timeline tracks**: video, song, voiceover, captions. Fix OpenArt's sync problem by anchoring shots to song time.
9. **Remixable feed**: publish the brief and references with the video, with a "Direct this" button to start a new project from them.
