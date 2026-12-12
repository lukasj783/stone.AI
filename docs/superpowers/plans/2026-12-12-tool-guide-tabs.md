# Tool Guide Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every Image tool a guide (example picture with an optional looping clip, summary, what you need, what you get, tips) shown as a hover card on the Image tabs, as a hideable strip inside each panel tool, and on the Home page, all from one set of entries.

**Architecture:** A plain-data module (`lib/workspace/tool-guides.ts`) holds one `ToolGuide` per Image tool slug, tested by Node like the other workspace data. A shared `GuideExample` shows a guide's picture or, when it has one, its clip (playing only while visible, never under reduced motion); a presentational `ToolGuideCard` renders a guide; `WorkspaceTabs` gains an optional `guides` map (by href) and shows icons, a hover/focus tooltip card, and a wider Edit menu; `ImageToolPanel` mounts a `ToolGuideStrip` above `panel` tools; `HomePanel` reads the same entries.

**Tech Stack:** Next.js 16 App Router, React 19.2, Tailwind v4, lucide-react, Node's built-in test runner (`npm test` = `node --test --experimental-strip-types "lib/**/*.test.ts"`).

**Spec:** `docs/superpowers/specs/2026-12-12-tool-guide-tabs-design.md`

All paths below are relative to `frontend/my-app/` unless they start with `docs/`.

## Global Constraints

- No invented facts: no times, prices or model names that the code does not already fix. A field with no known value is left out.
- Tools whose results are not real yet carry a `preview` note that every surface shows: Image Upscale ("Upscaling isn't connected yet: results are your original image.") and Train a Model ("Training isn't connected yet.").
- The Video workspace's tabs keep their current look: `guides` is optional and Video passes none.
- Guide data stays plain data: no React or lucide imports in `lib/workspace/tool-guides.ts`; icons are string names.
- Imports between `lib/workspace` modules that tests load use `.ts` extensions (as `tabs.ts` does); type-only imports use `import type`.
- The tab card is a tooltip: `role="tooltip"`, linked by `aria-describedby`, holds no links or buttons, opens after ~300 ms on hover or on keyboard focus, stays open while hovered, closes on Escape, pointer leave or blur. It never opens on devices without hover (`(hover: hover)` media query false).
- The strip shows on `panel` tools other than Home; never on `full` tools (Edit Image, Character).
- Clips: MP4 (H.264), 16:9, silent, at most about 6 s and 1.5 MB, under `public/videos/tools/`. A clip is never shown without its picture: the picture is the video's poster, the fallback when it fails, and what people with reduced motion see. Clips play only while visible and pause otherwise; the Edit menu's compact thumbnails show the picture only. No clip files ship in this plan.
- Lint rule `react-hooks/static-components`: look icons up from a module-level record (`GUIDE_ICONS[guide.icon]`), never through a function that returns a component during render.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work on branch `video-references-auto-trim`.

## Review Focus

1. Browser storage throws or is missing (Safari private mode, storage blocked): the strip still shows, Hide still hides it for the visit, nothing crashes. Pinned by `guide-dismissal` tests in Task 2.
2. A guide names an example picture that is not on disk: the card would show a broken image. Pinned by the "example files exist" test in Task 1.
3. A clip that fails to load (missing file, unsupported format, slow network): the picture shows in its place and nothing flickers or stays blank. Pinned by `shouldPlayClip` tests in Task 1 and the broken-clip browser check in Task 3. (A tool added without a guide is caught by Task 1's "one guide per tool" test.)
4. Keyboard users: focusing a tab shows the card, Escape hides it while focus stays on the tab, Tab moves on without entering the card. Browser check in Task 3.
5. Touch screens: tapping a tab navigates on the first tap and no card appears. Browser check in Task 3 (emulate `hover: none`).

---

### Task 1: Guide entries for every Image tool

**Files:**
- Create: `lib/workspace/tool-guides.ts`
- Test: `lib/workspace/tool-guides.test.ts`

**Interfaces:**
- Consumes: `IMAGE_BASE`, `IMAGE_TOOLS` from `./image-tools.ts`; `toolHref(base: string, slug: string): string` from `./resolve-tool.ts`.
- Produces:
  - `type GuideIcon = 'home' | 'create' | 'edit' | 'chat' | 'face-swap' | 'multiple-angle' | 'upscale' | 'character' | 'train'`
  - `interface GuideExampleMedia { after: string; before?: string; clip?: string }` (`after` is the picture and the clip's poster)
  - `interface ToolGuide { icon: GuideIcon; summary: string; needs: readonly string[]; gives: string; tips: readonly string[]; example?: GuideExampleMedia; preview?: string }`
  - `const IMAGE_TOOL_GUIDES: Readonly<Record<string, ToolGuide>>` keyed by tool slug (`''` is Home)
  - `function guidesByHref(base: string, guides: Readonly<Record<string, ToolGuide>>): Record<string, ToolGuide>`
  - `function shouldPlayClip(state: { hasClip: boolean; active: boolean; inView: boolean; reducedMotion: boolean; failed: boolean }): boolean`

- [ ] **Step 1: Write the failing tests** in `lib/workspace/tool-guides.test.ts`

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE_BASE, IMAGE_TOOLS } from './image-tools.ts';
import { IMAGE_TOOL_GUIDES, guidesByHref, shouldPlayClip } from './tool-guides.ts';

test('one guide per Image tool, and none for tools that do not exist', () => {
  assert.deepEqual(Object.keys(IMAGE_TOOL_GUIDES).sort(), IMAGE_TOOLS.map((t) => t.slug).sort());
});

test('every guide has a short summary, something needed, an output and one to three tips', () => {
  for (const [slug, guide] of Object.entries(IMAGE_TOOL_GUIDES)) {
    assert.ok(guide.summary.length > 0 && guide.summary.length <= 100, `summary of "${slug}"`);
    assert.ok(guide.needs.length >= 1, `needs of "${slug}"`);
    assert.ok(guide.gives.length > 0, `gives of "${slug}"`);
    assert.ok(guide.tips.length >= 1 && guide.tips.length <= 3, `tips of "${slug}"`);
  }
});

test('example pictures live under /images/tools/ and exist on disk', () => {
  for (const [slug, guide] of Object.entries(IMAGE_TOOL_GUIDES)) {
    for (const src of [guide.example?.after, guide.example?.before].filter(Boolean) as string[]) {
      assert.ok(src.startsWith('/images/tools/'), `${slug}: ${src}`);
      assert.ok(existsSync(join('public', src)), `${slug}: ${src} is missing from public/`);
    }
  }
});

test('clips live under /videos/tools/, are MP4 and exist on disk', () => {
  for (const [slug, guide] of Object.entries(IMAGE_TOOL_GUIDES)) {
    const clip = guide.example?.clip;
    if (!clip) continue;
    assert.ok(clip.startsWith('/videos/tools/') && clip.endsWith('.mp4'), `${slug}: ${clip}`);
    assert.ok(existsSync(join('public', clip)), `${slug}: ${clip} is missing from public/`);
  }
});

test('a clip plays only when it exists, is active, on screen, allowed to move and not broken', () => {
  const ok = { hasClip: true, active: true, inView: true, reducedMotion: false, failed: false };
  assert.equal(shouldPlayClip(ok), true);
  assert.equal(shouldPlayClip({ ...ok, hasClip: false }), false);
  assert.equal(shouldPlayClip({ ...ok, active: false }), false);
  assert.equal(shouldPlayClip({ ...ok, inView: false }), false);
  assert.equal(shouldPlayClip({ ...ok, reducedMotion: true }), false);
  assert.equal(shouldPlayClip({ ...ok, failed: true }), false);
});

test('Create, Chat to Edit and Edit Image use the existing example pictures', () => {
  assert.equal(IMAGE_TOOL_GUIDES.create.example?.after, '/images/tools/create-image.jpg');
  assert.equal(IMAGE_TOOL_GUIDES.chat.example?.after, '/images/tools/chat-image.jpg');
  assert.equal(IMAGE_TOOL_GUIDES.edit.example?.after, '/images/tools/edit-image.jpg');
});

test('tools that do not produce real results yet say so', () => {
  assert.match(IMAGE_TOOL_GUIDES.upscale.preview ?? '', /isn't connected yet/);
  assert.match(IMAGE_TOOL_GUIDES.train.preview ?? '', /isn't connected yet/);
  assert.equal(IMAGE_TOOL_GUIDES.create.preview, undefined);
});

test('guidesByHref keys guides by the address their tab links to', () => {
  const byHref = guidesByHref(IMAGE_BASE, IMAGE_TOOL_GUIDES);
  assert.equal(byHref['/image'], IMAGE_TOOL_GUIDES['']);
  assert.equal(byHref['/image/face-swap'], IMAGE_TOOL_GUIDES['face-swap']);
  assert.equal(Object.keys(byHref).length, IMAGE_TOOLS.length);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test --experimental-strip-types lib/workspace/tool-guides.test.ts`
Expected: FAIL, cannot find module `./tool-guides.ts`.

- [ ] **Step 3: Write `lib/workspace/tool-guides.ts`** with the types and functions above and exactly this copy (it is checked against what each panel actually does; do not add times, prices or models):

| slug | icon | summary | needs | gives | tips | example.after | preview |
|---|---|---|---|---|---|---|---|
| `''` | home | Start here: every Image tool in one place, and your latest images. | Nothing yet: pick a tool to begin | Shortcuts to each tool and your most recent images | Hover a tab to see what that tool needs before you open it. | none | none |
| create | create | Make new images from a written description. | A prompt describing the picture | Up to 8 images at the size you choose | Say what the subject is, then the setting, light and style. / Pick the size before you generate; it can't be changed afterwards. | /images/tools/create-image.jpg | none |
| edit | edit | Change part of an image: paint over an area and describe what goes there. | An image to edit / A brushed area over the part to change / A prompt for the new content | Edited versions you can place back on the canvas | Brush a little past the edges of what you want to change. / Describe the new content ("a red scarf"), not the action ("add a scarf"). | /images/tools/edit-image.jpg | none |
| chat | chat | Edit an image by describing the change in plain words. | One or more images / A prompt describing the change | Edited images you can compare with the original | Say what should stay the same as well as what should change. / Make one change per message for the most control. | /images/tools/chat-image.jpg | none |
| face-swap | face-swap | Put the face from one photo onto the person in another. | A photo with the face to use / A target photo to put it on | One image: the target photo with the new face | Use a clear, front-facing face in even light. / Faces at a similar angle in both photos swap best. | none | none |
| multiple-angle | multiple-angle | See your subject from other camera angles. | A reference image of the subject / Optional: a prompt | A set of images from different viewpoints | Set the angle in the 3D preview before you generate. / A plain background keeps the subject consistent. | none | none |
| upscale | upscale | Make an image larger and sharper. | One JPG, PNG or WEBP image, up to 10 MB | The image at 2x or 4x its size, with a before/after view | For portraits, keep face enhancement on and start at 2x. / Use 4x when the source is already sharp. | none | Upscaling isn't connected yet: results are your original image. |
| character | character | Design a character once and keep them consistent across images. | A description, or reference images with a prompt | A character sheet you review, then save to reuse | Describe fixed features (face, hair, outfit) rather than poses. | none | none |
| train | train | Train a custom model on your own images. | A set of images of one subject or style | A model trained on your images | Use images with the same subject in varied poses and light. | none | Training isn't connected yet. |

`guidesByHref` maps each slug through `toolHref(base, slug)`. No guide sets `clip` yet.

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test --experimental-strip-types lib/workspace/tool-guides.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/workspace/tool-guides.ts lib/workspace/tool-guides.test.ts
git commit -m "Describe every Image tool in one set of guide entries"
```

### Task 2: Remembering a hidden guide

**Files:**
- Create: `lib/workspace/guide-dismissal.ts`
- Test: `lib/workspace/guide-dismissal.test.ts`

**Interfaces:**
- Produces:
  - `type GuideStorage = Pick<Storage, 'getItem' | 'setItem'>`
  - `function guideHiddenKey(slug: string): string` returning `` `tool-guide-hidden:${slug}` ``
  - `function isGuideHidden(storage: GuideStorage | null | undefined, slug: string): boolean`
  - `function hideGuide(storage: GuideStorage | null | undefined, slug: string): void` (stores `'1'`)

- [ ] **Step 1: Write the failing tests**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { guideHiddenKey, hideGuide, isGuideHidden, type GuideStorage } from './guide-dismissal.ts';

const memory = (): GuideStorage => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const broken: GuideStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};

test('a guide is shown until hidden, per tool', () => {
  const storage = memory();
  assert.equal(isGuideHidden(storage, 'create'), false);
  hideGuide(storage, 'create');
  assert.equal(isGuideHidden(storage, 'create'), true);
  assert.equal(isGuideHidden(storage, 'face-swap'), false);
  assert.equal(guideHiddenKey('create'), 'tool-guide-hidden:create');
});

test('blocked or missing storage shows the guide and never throws', () => {
  assert.equal(isGuideHidden(broken, 'create'), false);
  assert.doesNotThrow(() => hideGuide(broken, 'create'));
  assert.equal(isGuideHidden(null, 'create'), false);
  assert.doesNotThrow(() => hideGuide(undefined, 'create'));
});
```

- [ ] **Step 2: Run to see it fail**

Run: `node --test --experimental-strip-types lib/workspace/guide-dismissal.test.ts`
Expected: FAIL, cannot find module `./guide-dismissal.ts`.

- [ ] **Step 3: Implement `lib/workspace/guide-dismissal.ts`**, each storage call in try/catch.

- [ ] **Step 4: Run to see it pass, then the whole suite**

Run: `node --test --experimental-strip-types lib/workspace/guide-dismissal.test.ts` then `npm test`
Expected: PASS; suite all green (60 existing + 10 new).

- [ ] **Step 5: Commit**

```bash
git add lib/workspace/guide-dismissal.ts lib/workspace/guide-dismissal.test.ts
git commit -m "Remember which tool guides a person has hidden"
```

### Task 3: Guide cards on the tabs

**Files:**
- Create: `components/workspace/GuideExample.tsx`, `components/workspace/ToolGuideCard.tsx`
- Modify: `components/workspace/WorkspaceTabs.tsx`, `components/workspace/WorkspaceFrame.tsx`, `components/workspace/image/ImageFrame.tsx`

**Interfaces:**
- Consumes: `ToolGuide`, `GuideIcon`, `GuideExampleMedia`, `IMAGE_TOOL_GUIDES`, `guidesByHref`, `shouldPlayClip` (Task 1).
- Produces:
  - `export default function GuideExample(props: { example?: GuideExampleMedia; icon: GuideIcon; active: boolean; allowClip?: boolean; sizes: string; className?: string })` in `GuideExample.tsx`: the picture, or the clip when `allowClip` (default true) and `example.clip` are set; or the icon placeholder when there is no example.
  - `export const GUIDE_ICONS: Record<GuideIcon, LucideIcon>` in `ToolGuideCard.tsx`: home `House`, create `Sparkles`, edit `Brush`, chat `MessageSquare`, face-swap `RefreshCw`, multiple-angle `Camera`, upscale `Scaling`, character `UserRound`, train `BrainCircuit`.
  - `export default function ToolGuideCard(props: { title: string; guide: ToolGuide; variant: 'full' | 'compact'; id?: string; className?: string })`. `full`: example picture on top (or an icon placeholder on a soft gradient when there is no example), title, summary, "You need" list, "You get" line, tips, and the `preview` note in amber when set. `compact`: 56 px thumbnail (or icon) beside title and summary, plus the preview note.
  - `WorkspaceTabs` props gain `guides?: Readonly<Record<string, ToolGuide>>` (keyed by href). `WorkspaceFrame` gains the same optional prop and passes it through.

- [ ] **Step 1: Write `GuideExample.tsx`.** A 16:9 box. Picture: `next/image` with `fill`, `object-cover` (illustrations, not results), `alt=""` (the title beside it names it). Clip: a `<video muted loop playsInline preload="none" poster={example.after} aria-hidden>` layered over the picture, made visible only once it is playing (so a failed or slow clip leaves the picture showing). Track `inView` with an `IntersectionObserver` (threshold 0.25), `reducedMotion` with `matchMedia('(prefers-reduced-motion: reduce)')` (and its `change` event), and `failed` from the video's `error` event; call `play()` (catching its rejection) when `shouldPlayClip(...)` is true and `pause()` otherwise. Icon placeholder: `GUIDE_ICONS[icon]` centred on a soft zinc gradient. `GUIDE_ICONS` lives in this file and `ToolGuideCard` re-exports it.

- [ ] **Step 1b: Write `ToolGuideCard.tsx`** as above, using `GuideExample` (`active` from a new `active?: boolean` prop the tab passes as its open state; `allowClip={false}` in the `compact` variant).

- [ ] **Step 2: Rich single tabs in `WorkspaceTabs.tsx`.** When `guides?.[href]` exists: show `GUIDE_ICONS[guide.icon]` (16 px, `aria-hidden`) before the label, and wrap the tab in a hover/focus tooltip:
  - open after 300 ms on `pointerenter` or immediately on `focus` (keyboard), only when `window.matchMedia('(hover: hover)').matches` for pointer opening; close after 150 ms on `pointerleave` from both the tab and the card, on `blur`, and on Escape (focus stays on the tab);
  - render `<ToolGuideCard variant="full" id={cardId} title={item.label} ...>` absolutely below the tab, `w-80`, `z-50`, with `role="tooltip"` on its root; the link gets `aria-describedby={open ? cardId : undefined}`;
  - keep the card inside the viewport: align left by default, right-align when the tab's right half is past the middle of the window.
  Tabs without a guide render exactly as today.

- [ ] **Step 3: Wider Edit menu.** In `TabDropdown`, when every item has a guide, the menu becomes `w-[28rem]` with each item a link containing `<ToolGuideCard variant="compact" title={item.label} guide={...} />`; the current item keeps its highlight and `aria-current`. Otherwise the menu stays as today.

- [ ] **Step 4: Pass the guides.** `ImageFrame` builds `const IMAGE_GUIDES = guidesByHref(IMAGE_BASE, IMAGE_TOOL_GUIDES)` at module scope and passes `guides={IMAGE_GUIDES}` to `WorkspaceFrame`. `VideoFrame` is not touched.

- [ ] **Step 5: Type-check and lint**

Run: `npx tsc --noEmit -p .` and `npx eslint components/workspace/ToolGuideCard.tsx components/workspace/WorkspaceTabs.tsx components/workspace/WorkspaceFrame.tsx components/workspace/image/ImageFrame.tsx`
Expected: no output from either.

- [ ] **Step 6: Check in the browser** at `http://localhost:3000/image` (the person's own dev server; do not restart it):
  - hovering Create shows its card with the example picture after a short pause; moving onto the card keeps it open; leaving closes it;
  - with a throwaway clip (copy any short MP4 to `public/videos/tools/create.mp4` and set `create`'s `example.clip`): the Create card plays it while open and pauses when closed; with "reduce motion" emulated it shows the picture only; renaming the file to break the path leaves the picture showing with no blank box; **remove the throwaway file and the `clip` line before committing**;
  - Tab key onto Character shows its card; Escape hides it and focus stays on the tab; Tab again moves to Train with no stop inside the card;
  - the Edit menu lists five compact cards, Image Upscale shows the amber preview note;
  - with `hover: none` emulated (or a phone width with touch), one tap on Create opens Create and no card appears;
  - `/video` tabs look unchanged; the console has no errors.
  Expected: all of the above.

- [ ] **Step 7: Commit**

```bash
git add components/workspace/ToolGuideCard.tsx components/workspace/WorkspaceTabs.tsx components/workspace/WorkspaceFrame.tsx components/workspace/image/ImageFrame.tsx
git commit -m "Show each Image tool's guide on its tab"
```

### Task 4: Guide strip inside each tool

**Files:**
- Create: `components/workspace/ToolGuideStrip.tsx`
- Modify: `components/workspace/image/ImageToolPanel.tsx`

**Interfaces:**
- Consumes: `GuideExample`, `GUIDE_ICONS` (Task 3); `IMAGE_TOOL_GUIDES` (Task 1); `isGuideHidden`, `hideGuide` (Task 2); `IMAGE_TOOLS` for each tool's `label` and `layout`.
- Produces: `export default function ToolGuideStrip({ slug, title, guide }: { slug: string; title: string; guide: ToolGuide })`.

- [ ] **Step 1: Write `ToolGuideStrip.tsx`.** A single row (wrapping on small screens): `GuideExample` at about 160 px wide with `active` true (so a clip plays while the strip is on screen), title and summary, "You need" items as small chips, the first tip, the preview note if set, and a "Hide guide" button (`aria-label="Hide the {title} guide"`). It renders nothing until mounted (read `isGuideHidden(window.localStorage, slug)` in an effect, so a hidden guide never flashes); Hide calls `hideGuide` and removes the strip. Use a `<section aria-label="{title} guide">`.

- [ ] **Step 2: Mount it in `ImageToolPanel`.** Above the `Suspense`, render the strip when the tool's `layout` is `'panel'`, its slug is not `''`, and a guide exists. Key it by slug so switching tools re-reads the hidden state.

- [ ] **Step 3: Type-check, lint and test**

Run: `npx tsc --noEmit -p .`, `npx eslint components/workspace/ToolGuideStrip.tsx components/workspace/image/ImageToolPanel.tsx`, `npm test`
Expected: no tsc or eslint output; tests all pass.

- [ ] **Step 4: Check in the browser**
  - `/image/create` shows the strip above the form; Hide removes it; reloading keeps it hidden; `/image/face-swap` still shows its own;
  - `/image/edit` and `/image/character` show no strip; `/image` (Home) shows none;
  - `/image/upscale` shows the amber note;
  - with storage blocked (DevTools: block site data), the strip shows, Hide hides it, no console errors.
  Expected: all of the above.

- [ ] **Step 5: Commit**

```bash
git add components/workspace/ToolGuideStrip.tsx components/workspace/image/ImageToolPanel.tsx
git commit -m "Show a hideable guide at the top of each Image tool"
```

### Task 5: Home reads the same guides

**Files:**
- Modify: `components/workspace/image/HomePanel.tsx`

**Interfaces:**
- Consumes: `IMAGE_TOOL_GUIDES` (Task 1), `GUIDE_ICONS` (Task 3), `IMAGE_TOOLS`, `IMAGE_BASE`, `toolHref`.

- [ ] **Step 1: Hero cards** (Create, Chat to Edit, Edit Image, in that order): title from the tool's `label`, subtitle from `guide.summary`, and the picture area replaced by `GuideExample` (`active` true, so a clip plays while the card is on screen). Keep each card's gradient and button text. The button becomes a `Link` to `toolHref(IMAGE_BASE, slug)` (Ruling: a card naming a tool should open it; today the button does nothing).

- [ ] **Step 2: Tool list**: Multiple Angle, Face Swap, Image Upscale, Character, Train a Model, in that order, each with the tool's `label`, `guide.summary`, `GUIDE_ICONS[guide.icon]`, and a link to the tool. Keep the colours and the "New" badges on Multiple Angle and Face Swap. "Face Realism" is removed (it has no tool, per the spec's call). Cards for tools with `preview` show the note.

- [ ] **Step 3: Type-check, lint and test**

Run: `npx tsc --noEmit -p .`, `npx eslint components/workspace/image/HomePanel.tsx`, `npm test`
Expected: clean; tests pass.

- [ ] **Step 4: Check in the browser**: `/image` shows the three hero cards with the same pictures as before, each opening its tool; the tool list names "Face Swap" (not "Swap") and has no "Face Realism"; the wording matches the tab cards.

- [ ] **Step 5: Commit**

```bash
git add components/workspace/image/HomePanel.tsx
git commit -m "Build the Image home cards from the tool guides"
```

### Task 6: Final checks and the picture list

- [ ] **Step 1: Full verification**

Run: `npm test`, `npx tsc --noEmit -p .`, `npx eslint components/workspace lib/workspace`
Expected: all tests pass; no type or lint errors.

- [ ] **Step 2: Hand over the missing pictures.** In the final message, list the example pictures to add (16:9 JPGs, about 1280×720), each with the guide line to set once it exists:
  - `public/images/tools/face-swap.jpg` → `IMAGE_TOOL_GUIDES['face-swap'].example`
  - `public/images/tools/multiple-angle.jpg` → `multiple-angle`
  - `public/images/tools/upscale.jpg` → `upscale` (ideally a before/after pair: `upscale-before.jpg` as `example.before`)
  - `public/images/tools/character.jpg` → `character`
  - `public/images/tools/train.jpg` → `train`
  Home needs none.

  Then list the suggested clips (MP4, 16:9, silent, ≤ 6 s, ≤ 1.5 MB, in `public/videos/tools/<slug>.mp4`, set as `example.clip`):
  - Face Swap, Edit Image, Image Upscale: a before→after wipe across the same picture;
  - Create Image, Chat to Edit: the prompt typing out, then the result fading in;
  - Multiple Angle: the subject turning through several camera angles;
  - Character: the character sheet filling in; Train a Model: a grid of training photos turning into one result.
