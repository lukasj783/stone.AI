# Image Model Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the model grids in Create Image, Chat to Edit and Edit (inpaint) with one shared picker in the storyboard picker's style, grouped by maker, and add the storyboard's edit models to Chat to Edit.

**Architecture:** Pure helpers in `lib/workspace/image-models.ts` (grouping by maker, provider tags, turning storyboard options into choices) are unit-tested with `node --test`. A presentational `ImageModelPicker` renders a native `<select>` with one `<optgroup>` per maker, styled like `StoryboardModelPicker`. Each panel keeps its own model list and request logic.

**Tech Stack:** Next.js / React 19 client components, TypeScript, Tailwind, `node --test --experimental-strip-types`.

**Spec:** `docs/superpowers/specs/2026-12-12-image-model-picker-design.md`

## Global Constraints

- No backend change. Requests send the same `model` ID and `provider` as the chosen entry.
- Providers stay `'replicate' | 'wavespeed'`; Chat to Edit's storyboard models are all `'wavespeed'`.
- Makers: `google/` → `Google`, `openai/` → `OpenAI`, `bytedance/` → `ByteDance`; Seedream entries say `ByteDance`, never `Byteplus`.
- Storyboard models come from `listStoryboardModels()` (`GET /api/story/storyboard/models`), never a copied list.

## Review Focus

- The storyboard list fails to load (backend down): Chat to Edit still shows and runs its own models, with no error banner. Pinned in Task 1 (`storyboardChoices` is pure) and checked by hand in Task 5.
- A storyboard model whose ID Chat to Edit already lists appears once. Test in Task 1.
- Two models share a name on different providers (Nano Banana 2 in Create): the dropdown tells them apart. Test in Task 1.
- A storyboard ID with an unknown maker prefix still gets a group (its `family`). Test in Task 1.
- Model-specific settings still follow the choice: Create's resolution/search for `NANO_BANANA_2_MODELS`, Chat's resolution for `nanobanana2`, inpaint's Nano Banana Pro options. Checked by hand in Task 5.

---

### Task 1: Model helpers

**Files:**
- Create: `frontend/my-app/lib/workspace/image-models.ts`
- Test: `frontend/my-app/lib/workspace/image-models.test.ts`

**Interfaces:**
- Produces:
  - `type ImageProvider = 'replicate' | 'wavespeed'`
  - `interface ImageModelChoice<Id extends string = string> { id: Id; name: string; maker: string; provider: ImageProvider }`
  - `makerFromModelId(id: string, fallback: string): string`
  - `groupByMaker<M extends ImageModelChoice>(models: readonly M[]): { maker: string; models: M[] }[]` (groups in order of first appearance)
  - `optionLabel(model: ImageModelChoice, all: readonly ImageModelChoice[]): string` (`name`, plus ` · Replicate` / ` · WaveSpeed` only when another entry has the same name)
  - `storyboardChoices(options: readonly StoryboardModelOption[], existingIds: ReadonlySet<string>): ImageModelChoice[]`

- [ ] **Step 1: Write the failing tests** in `image-models.test.ts` (import with `.ts` extensions; `StoryboardModelOption` as `import type`):
  - `makerFromModelId('openai/gpt-image-2.6-flare/edit', 'X') === 'OpenAI'`; `'google/...' → 'Google'`; `'bytedance/...' → 'ByteDance'`; `('acme/thing', 'Acme Family') === 'Acme Family'`.
  - `groupByMaker` of `[G1, B1, G2]` gives `[{maker:'Google', models:[G1,G2]}, {maker:'ByteDance', models:[B1]}]`.
  - `optionLabel` gives `'Nano Banana 2 · Replicate'` and `'Nano Banana 2 · WaveSpeed'` when both are in `all`, and plain `'Seedream 4.5'` when its name is unique.
  - `storyboardChoices([{id:'google/nano-banana-2.1/edit', label:'Nano Banana 2.1 Edit', family:'Google Nano Banana', ...}, {id:'google/nano-banana-pro/edit', ...}], new Set(['google/nano-banana-pro/edit']))` returns one choice: `{ id:'google/nano-banana-2.1/edit', name:'Nano Banana 2.1 Edit', maker:'Google', provider:'wavespeed' }`.

- [ ] **Step 2: Run** `npm test` in `frontend/my-app`. Expected: `image-models.test.ts` fails (module not found).
- [ ] **Step 3: Implement** the five exports in `image-models.ts`.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** the two files.

### Task 2: `ImageModelPicker` component

**Files:**
- Create: `frontend/my-app/components/workspace/image/ImageModelPicker.tsx`

**Interfaces:**
- Consumes: Task 1's `ImageModelChoice`, `groupByMaker`, `optionLabel`.
- Produces: `export default function ImageModelPicker<Id extends string>({ models, value, onChange, disabled, label }: { models: readonly ImageModelChoice<Id>[]; value: Id; onChange: (id: Id) => void; disabled?: boolean; label?: string /* default 'Model' */ })`

- [ ] **Step 1: Implement.** Same markup and classes as `StoryboardModelPicker` with `align="start"`: a `Cpu` icon label, a full-width `<select>` with one `<optgroup label={maker}>` per group and `optionLabel` text, and under it a caption with the chosen ID in `font-mono` followed by ` · Replicate` or ` · WaveSpeed`.
- [ ] **Step 2: Verify** with `npx tsc --noEmit -p .` and `npx eslint components/workspace/image/ImageModelPicker.tsx`. Expected: no output for the new file.
- [ ] **Step 3: Commit.**

### Task 3: Create Image uses the picker

**Files:**
- Modify: `frontend/my-app/components/workspace/image/CreatePanel.tsx`

- [ ] **Step 1:** Turn `sampleModels` into `ImageModelChoice[]` (`apiModel` → `id`, `creator` → `maker`, drop `thumbnail`/`tags`/`isNew`, `Byteplus` → `ByteDance`), same 11 models in the same order and the same default (first entry).
- [ ] **Step 2:** Replace the `ModelRow` field with `<ImageModelPicker models={...} value={selectedModel.id} onChange={...} disabled={isLoading} />`. Delete the model grid modal, `modelCategories`, `modelTabs` and their state. Requests use `selectedModel.id` and `selectedModel.provider`.
- [ ] **Step 3: Verify** with `tsc` and `eslint` on the file. Expected: no new errors.
- [ ] **Step 4: Commit.**

### Task 4: Chat to Edit and Edit (inpaint) use the picker

**Files:**
- Modify: `frontend/my-app/components/workspace/image/ChatPanel.tsx`
- Modify: `frontend/my-app/components/image-editor/InpaintPanel.tsx`

- [ ] **Step 1 (Chat):** Convert `imageToImageModels` to `ImageModelChoice[]` as in Task 3, keeping the default (`nanobanana2`). On mount, call `listStoryboardModels()` and append `storyboardChoices(options, ids already listed)`. On failure, keep the base list and show nothing.
- [ ] **Step 2 (Chat):** Replace the `ModelRow` and the model grid with `ImageModelPicker`; delete `modelCategories`, `modelTabs`, `filteredModels` and their state.
- [ ] **Step 3 (Inpaint):** Convert `inpaintModels` to `ImageModelChoice<InpaintModel>[]` (both `provider: 'wavespeed'`), replace its `ModelRow` and grid with `ImageModelPicker`.
- [ ] **Step 4: Verify** with `tsc`, `eslint` on both files, and `npm test`.
- [ ] **Step 5: Commit.**

### Task 5: Check in the running app

- [ ] In the browser, on `/image/create`, `/image/chat` and `/image/edit` (Inpaint mode): the picker shows maker groups; Chat lists the 8 storyboard models under Google, OpenAI and ByteDance with no duplicates; Create shows the two Nano Banana 2 entries with their provider tags.
- [ ] Choosing a model changes the caption, and Create's/Chat's resolution controls still appear only for the same models as before.
- [ ] No console errors.
