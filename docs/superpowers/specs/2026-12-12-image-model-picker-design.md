# One image model picker, in the storyboard's style

Short design. Approved in conversation on 2026-12-12.

## Intent

The image tools each pick a model their own way: Create Image and Chat to Edit open a large grid with
unused tabs ("My Trained Models", "Character Library") and category chips, Edit (inpaint) has its own
grid, and the storyboard and Character use a compact dropdown grouped by family. The goal is one
consistent picker, so the same models show the same way everywhere, and so the storyboard's newer
models (Nano Banana 2.1, GPT Image 2.5/2.6 Sunburst, GPT Image 2.6 Flare, Seedream 5.0 Flash, 5.5)
are available in the image tools too.

## Goals

- One shared `ImageModelPicker` component in the storyboard picker's style: a dropdown grouped by
  **maker** (Google, OpenAI, ByteDance, Black Forest Labs, Qwen, ...), the chosen model's ID in small
  text under it.
- Both providers stay. Every model keeps its provider (Replicate or WaveSpeed), and requests go to
  the same provider as today. The picker shows a small provider tag beside a model's name only to
  tell apart two models with the same name (e.g. Nano Banana 2 on Replicate and on WaveSpeed).
- **Create Image:** its current 11 text-to-image models, in the new picker.
- **Chat to Edit:** its current models plus all storyboard edit models, read from the backend's
  storyboard list (`GET /api/story/storyboard/models`) so the two never drift apart.
- **Edit (inpaint):** its two models, in the new picker.
- Delete the old model grids in Create, Chat to Edit and Edit, with their tabs, category chips and
  search box.

## Non-goals

- No backend change. Create does not get text-to-image versions of GPT Image 2.6 or Seedream 5.5;
  that needs new WaveSpeed IDs confirmed against WaveSpeed's docs, and is a separate piece of work.
- Face Swap, Upscale and Multiple Angle each run one fixed model and get no picker.
- The storyboard and Character keep `StoryboardModelPicker` as it is.

## Anti-goals

- A request going to a different provider or model ID than the user chose.
- Model-specific settings (Nano Banana 2's resolution and search switches, Create's
  `NANO_BANANA_2_MODELS`, inpaint's Nano Banana Pro options) stopping working.

## Approaches

1. **Shared presentational picker; each tool keeps its own model list (chosen).** The picker takes a
   list of `{ id, name, maker, provider }` and the chosen ID. Tools that need the storyboard models
   load them and append them. Small, and model-specific logic stays where it is.
2. **One app-wide model registry the picker reads itself.** Cleaner in the long run, but the three
   tools take different model kinds (text-to-image, edit, inpaint) through different endpoints, so a
   single list would need per-tool filtering and moves logic out of the panels. More change than the
   goal needs.
3. **Reuse `StoryboardModelPicker` directly.** It fetches the storyboard list itself and only knows
   WaveSpeed edit models, so Create and inpaint could not use it.

## Left to the builder

- The maker for storyboard models comes from the ID prefix (`google/` → Google, `openai/` → OpenAI,
  `bytedance/` → ByteDance), falling back to the backend's `family`.
- Chat to Edit leaves out storyboard models whose ID it already lists, so nothing appears twice.
- Seedream's maker is shown as ByteDance (today some entries say "Byteplus").
