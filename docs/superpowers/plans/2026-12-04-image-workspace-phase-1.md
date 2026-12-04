# Image Workspace (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve `/image` and the Create, Face Swap, Upscale and Multiple Angle tools from one route with a frame that stays on screen, so `npm run dev` compiles the Image section once instead of once per tool.

**Architecture:**
- A route group, `app/(dashboard)/image/(workspace)/`, holds a `layout.tsx` that renders the frame (tool menu and credits box) and an optional catch-all `[[...tool]]/page.tsx`. The page checks the slug against a plain-data registry and renders the matching tool panel, loaded lazily.
- Tools that haven't moved yet (Edit, Chat to Edit, Character, Train) keep their own static folders outside the group. Static routes win over the catch-all, and the frame doesn't wrap those pages, so their menus don't appear twice.

**Tech Stack:** Next.js 16.2 (App Router, Turbopack dev), React 19.2, TypeScript 5, Tailwind v4, Node 22.14 (`node --test --experimental-strip-types` for unit tests).

**Spec:** `docs/superpowers/specs/2026-12-04-image-video-workspace-design.md` (phase 1 of its migration order). Phases 2 and 3 get their own plans.

All paths below are relative to `frontend/my-app/` unless they start with `docs/`.

## Global Constraints

- No visual redesign: keep current classes, colours and spacing. The frame's left column uses the existing `lg:w-52 space-y-8 shrink-0` aside markup from `image/face-swap/page.tsx:103-139`.
- The frame has no shared header. Each panel keeps its own header row and model badge or picker, and the home panel keeps its large heading and cards exactly as they are.
- The credits box appears once, in the frame, and uses the Image home version: `480`, a `w-[40%]` bar in `bg-yellow-500`, and an "Upgrade Now" button (`app/(dashboard)/image/page.tsx:145-159`).
- The menu entries and their order are copied from `app/(dashboard)/image/page.tsx:53-63`: Image Home, Create Image, Edit Image, Chat to Edit, Face Swap, Character, Multiple Angle, Image Upscale, Train a Model.
- Addresses don't change: `/image`, `/image/create`, `/image/face-swap`, `/image/multiple-angle`, `/image/upscale`, `/image/edit`, `/image/chat`, `/image/character` and `/image/train` all keep working.
- No backend or API changes. Panels call the same endpoints with the same fields.
- Don't extract shared upload or settings components in phase 1. Moving the pages comes first, and extraction is reconsidered after phase 2, when the Video panels show what really repeats.
- `npx tsc --noEmit` must stay at 0 errors. `npm run lint` must not go above today's baseline of **9 errors and 55 warnings**.
- Work on the existing `frontend-improvement` branch, as the user chose. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **An unknown or extra path segment** (`/image/nope`, `/image/face-swap/extra`) must show the 404 page, not a blank panel or the home. This is covered by unit tests in Task 1 and a curl check in Task 2.
2. **A tool that hasn't moved** (`/image/chat`, `/image/edit`, `/image/character`, `/image/train`) must still open its own page with exactly one "Image Controls" menu, not the frame plus its own copy. This is checked in Task 2.
3. **Opening or refreshing a tool address directly** (for example a full page load of `/image/upscale`) must render the frame with that tool highlighted. This is checked in Tasks 3 to 6.
4. **Switching tools must not carry state over.** A file uploaded in Face Swap must be gone after switching to Upscale and back. This is checked in Task 4.
5. **Browser Back after switching tools** must return to the previous tool while the frame stays mounted, without a full reload. This is checked in Task 7.

---

### Task 0: Branch and baseline compile times

**Files:**
- Create: `scripts/measure-dev-compile.mjs`

**Interfaces:**
- Produces: `node scripts/measure-dev-compile.mjs [--port 3100] [url ...]`. It prints one line per URL, `<status> <seconds>s <url>`, then a total.

- [x] **Step 1: Switch to the branch**

Run: `git -C /c/Users/AskTech/Desktop/qwen-imae switch frontend-improvement`
Expected: `Switched to branch 'frontend-improvement'`

- [ ] **Step 2: Write `scripts/measure-dev-compile.mjs`**

It must:
1. Delete `.next/dev`, so every run starts cold and Turbopack's dev cache doesn't skew the results.
2. Spawn `node node_modules/next/dist/bin/next dev --turbopack -p <port>` and poll `http://localhost:<port>/` until any HTTP response comes back (maximum 180 s).
3. Request each URL **in order, one at a time**, with `fetch` and `redirect: 'manual'`. Time each request until its body is fully read.
4. Print the results, then kill the server's process tree. On win32 use `taskkill /pid <pid> /T /F`; elsewhere use `process.kill(-pid)` with `detached: true`.

Default URL order: `/image`, `/image/create`, `/image/face-swap`, `/image/multiple-angle`, `/image/upscale`, `/image/edit`, `/image/chat`, `/image/character`, `/image/train`, `/video`, `/video/text-to-video`, `/video/image-to-video`, `/video/elements-to-video`, `/video/video-to-video`.

- [ ] **Step 3: Record the baseline**

Stop any running `npm run dev` first. Run: `node scripts/measure-dev-compile.mjs > ../../docs/superpowers/plans/2026-12-04-image-workspace-phase-1.baseline.txt`
Expected: 14 lines with status `200`, plus a total. Each Image tool URL should take noticeably longer than an already-compiled route, because each one triggers its own compile.

- [ ] **Step 4: Commit**

```bash
git add frontend/my-app/scripts/measure-dev-compile.mjs docs/superpowers/plans/2026-12-04-image-workspace-phase-1.baseline.txt docs/superpowers/specs/2026-12-04-image-video-workspace-design.md docs/superpowers/plans/2026-12-04-image-workspace-phase-1.md
git commit -m "Add the image/video workspace design, phase 1 plan and a dev compile timer"
```

---

### Task 1: Tool registry and slug resolution

**Files:**
- Create: `lib/workspace/types.ts`
- Create: `lib/workspace/resolve-tool.ts`
- Create: `lib/workspace/image-tools.ts`
- Create: `lib/workspace/image-panels.ts`
- Create: `lib/workspace/workspace.test.ts`
- Modify: `tsconfig.json`: add `"allowImportingTsExtensions": true` to `compilerOptions` (this is valid because `noEmit` is already `true`, and the test file needs `.ts` import paths for Node)
- Modify: `package.json`: add the script `"test": "node --test --experimental-strip-types \"lib/**/*.test.ts\""`

**Interfaces:**
- Produces:
  - `types.ts`:
    - `export type ToolLayout = 'panel' | 'full'`
    - `export interface ToolEntry { slug: string; label: string; layout: ToolLayout; hasPanel: boolean }`, where `slug` is `''` for the home.
    - `export type PanelLoader = () => Promise<{ default: React.ComponentType }>`, using `import type { ComponentType } from 'react'`.
  - `resolve-tool.ts`:
    - `export function resolveTool(tools: readonly ToolEntry[], segments: string[] | undefined): ToolEntry | null`
    - `export function toolHref(base: string, slug: string): string`, which returns `base` for `''` and `` `${base}/${slug}` `` otherwise.
  - `image-tools.ts`: `export const IMAGE_BASE = '/image'` and `export const IMAGE_TOOLS: readonly ToolEntry[]`.
  - `image-panels.ts`: `export const IMAGE_PANEL_LOADERS: Record<string, PanelLoader>`.
- Rule: `image-tools.ts`, `resolve-tool.ts` and `types.ts` import nothing at runtime (`import type` only), so both the server page and Node tests can load them. Only `image-panels.ts` contains `import()` calls, and only client code imports it.

- [ ] **Step 1: Write the failing tests in `lib/workspace/workspace.test.ts`**

Use `node:test` and `node:assert/strict`, and import with `.ts` extensions (`./image-tools.ts`, `./resolve-tool.ts`, `./image-panels.ts`).

```ts
test('menu order matches the current Image menu', () => {
  assert.deepEqual(IMAGE_TOOLS.map(t => t.label), ['Image Home','Create Image','Edit Image','Chat to Edit','Face Swap','Character','Multiple Angle','Image Upscale','Train a Model']);
  assert.deepEqual(IMAGE_TOOLS.map(t => t.slug), ['','create','edit','chat','face-swap','character','multiple-angle','upscale','train']);
});
test('no segments resolves to the home', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, undefined)?.slug, '');
  assert.equal(resolveTool(IMAGE_TOOLS, [])?.slug, '');
});
test('unknown slug, extra segment and tools without a panel resolve to null', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, ['nope']), null);
  assert.equal(resolveTool(IMAGE_TOOLS, ['face-swap', 'extra']), null);
  assert.equal(resolveTool(IMAGE_TOOLS, ['chat']), null); // not moved yet
});
test('toolHref', () => {
  assert.equal(toolHref('/image', ''), '/image');
  assert.equal(toolHref('/image', 'face-swap'), '/image/face-swap');
});
test('every entry with hasPanel has a loader, and no loader lacks an entry', () => {
  const withPanel = IMAGE_TOOLS.filter(t => t.hasPanel).map(t => t.slug).sort();
  assert.deepEqual(Object.keys(IMAGE_PANEL_LOADERS).sort(), withPanel);
});
```

- [ ] **Step 2: Run the tests to check they fail**

Run: `npm test`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `./image-tools.ts`.

- [ ] **Step 3: Implement the four modules**

- `image-tools.ts`: list the nine entries in the order shown above. `layout` is `'full'` for `edit` and `character` and `'panel'` for the rest. In this task, **only the home (`''`) has `hasPanel: true`**. Tasks 3 to 6 each switch one more entry to `true`.
- `image-panels.ts`: `{ '': () => import('@/components/workspace/image/HomePanel') }`. The file is created in Task 2. Node never runs the loader, so the tests pass now.
- `resolveTool`: return `null` when `segments` has more than one entry. Otherwise look up `segments?.[0] ?? ''`, and return the entry only if it exists and has `hasPanel: true`.

- [ ] **Step 4: Run the tests to check they pass**

Run: `npm test`
Expected: 5 tests pass (Node also prints an `ExperimentalWarning` about type stripping, which is fine). Then run `npx tsc --noEmit`. It reports one error, because `@/components/workspace/image/HomePanel` doesn't exist yet. Task 2 fixes that, so don't commit until then.

---

### Task 2: Frame, catch-all route and Home panel

**Files:**
- Create: `components/workspace/CreditsBox.tsx`: the credits box markup from `app/(dashboard)/image/page.tsx:145-159`, unchanged.
- Create: `components/workspace/WorkspaceFrame.tsx` (client)
- Create: `components/workspace/image/ImageFrame.tsx` (client)
- Create: `components/workspace/image/ImageToolPanel.tsx` (client)
- Create: `components/workspace/image/HomePanel.tsx` (client): the body of `app/(dashboard)/image/page.tsx`, with the `<aside>` (lines 124-160), `secondaryNav`, `usePathname` and any imports left unused removed. Its root is the former `<div className="flex-1 space-y-10 min-w-0">`. `HeroCard`, the cards and the Supabase recent-generations fetch stay exactly as they are.
- Create: `app/(dashboard)/image/(workspace)/layout.tsx` (server)
- Create: `app/(dashboard)/image/(workspace)/[[...tool]]/page.tsx` (server)
- Delete: `app/(dashboard)/image/page.tsx`

**Interfaces:**
- Consumes (from Task 1): `IMAGE_TOOLS`, `IMAGE_BASE`, `IMAGE_PANEL_LOADERS`, `resolveTool`, `toolHref`, `ToolEntry`.
- Produces:
  - `WorkspaceFrame({ title, base, tools, preload, children }: { title: string; base: string; tools: readonly ToolEntry[]; preload?: () => void; children: React.ReactNode })`
    - Renders `<div className="flex flex-col lg:flex-row gap-5">`. Inside it: the aside (heading `{title}`, one `<Link>` per tool to `toolHref(base, slug)`, active when `usePathname() === href`, using the face-swap link classes), then `<CreditsBox />`, then `<div className="flex-1 min-w-0">{children}</div>`.
    - Add `data-workspace-frame` to the root `div`. Task 7's check uses it.
    - `preload` is accepted but not called until Task 7.
  - `ImageFrame({ children })`: `<WorkspaceFrame title="Image Controls" base={IMAGE_BASE} tools={IMAGE_TOOLS}>`.
  - `ImageToolPanel({ slug }: { slug: string })`
    - At module level, build `const PANELS = new Map(Object.entries(IMAGE_PANEL_LOADERS).map(([s, load]) => [s, lazy(load)]))`.
    - Render `<Suspense fallback={<div className="flex min-h-[400px] items-center justify-center"><Loader className="animate-spin text-zinc-500" /></div>}><Panel /></Suspense>`.
    - Throw `new Error(\`No panel for image tool "${slug}"\`)` if the slug is missing from the map.
  - `page.tsx`: `type Props = { params: Promise<{ tool?: string[] }> }`.
    - `export async function generateMetadata({ params }: Props): Promise<Metadata>` returns `{ title: entry.slug ? entry.label : 'Image' }`, or `{}` when there's no entry.
    - The default export awaits `params`, runs `resolveTool(IMAGE_TOOLS, tool)`, calls `notFound()` on `null`, and otherwise returns `<ImageToolPanel slug={entry.slug} />`.
  - `layout.tsx`: `export default function ImageWorkspaceLayout({ children })` returns `<ImageFrame>{children}</ImageFrame>`.

- [ ] **Step 1: Create the files above and delete `app/(dashboard)/image/page.tsx`**

- [ ] **Step 2: Run the static checks**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: tests pass, tsc reports 0 errors, and lint is at or below 9 errors and 55 warnings.

- [ ] **Step 3: Check the routes over HTTP**

Start `npm run dev`, then run:
`for u in /image /image/nope /image/face-swap/extra /image/chat /image/edit /image/character /image/train /image/create; do curl -s -o /dev/null -w "%{http_code} $u\n" http://localhost:3000$u; done`

Expected:
- `200 /image`
- `404 /image/nope`
- `404 /image/face-swap/extra`
- `200` for `/image/chat`, `/image/edit`, `/image/character`, `/image/train` and `/image/create`. These are still the old static pages.

- [ ] **Step 4: Check in the browser (Playwright MCP)**

- On `/image`: one "Image Controls" heading, the hero heading "All-in-One Image Creation Tools", the "Image Home" link active, and the tab title `Image · Genesis Pro`.
- On `/image/chat`: exactly one element with the text "Image Controls" (`document.querySelectorAll('h3')` filtered by text has length 1).
- No new errors in the console.

- [ ] **Step 5: Commit**

```bash
git add -A frontend/my-app/lib/workspace frontend/my-app/components/workspace "frontend/my-app/app/(dashboard)/image" frontend/my-app/tsconfig.json frontend/my-app/package.json
git commit -m "Serve the Image home from a shared workspace route with a persistent tool menu"
```

---

### Task 3: Move Face Swap into a panel

This task sets out the **move recipe** that Tasks 4 to 6 repeat:
1. Copy the page into `components/workspace/image/<Name>Panel.tsx` as `export default function <Name>Panel()`.
2. Delete its `<aside>…</aside>`, the `secondaryNav` array, `usePathname` and any imports that become unused (`Link`, `CreditCard`, `cn`, and so on).
3. If the old outer `flex-row` wrapper now has only one child, return that child as the root. Otherwise keep the wrapper with the remaining columns.
4. Change nothing else: state, handlers, API calls and markup stay byte-for-byte the same.
5. Set `hasPanel: true` for its slug in `image-tools.ts`, and add its loader to `image-panels.ts`.
6. Delete the old `app/(dashboard)/image/<slug>/` folder.

**Files:**
- Create: `components/workspace/image/FaceSwapPanel.tsx`, from `app/(dashboard)/image/face-swap/page.tsx`. The root becomes the former `<div className="flex-1 min-w-0 flex flex-col gap-4">` at line 142.
- Modify: `lib/workspace/image-tools.ts` (`face-swap` gets `hasPanel: true`) and `lib/workspace/image-panels.ts` (add the `'face-swap'` loader)
- Delete: `app/(dashboard)/image/face-swap/`

**Interfaces:**
- Consumes: the Task 1 registry and the Task 2 `ImageToolPanel`.
- Produces: `FaceSwapPanel` (default export, no props).

- [ ] **Step 1: Update the expectation in the unit test**

In `workspace.test.ts`, add `assert.equal(resolveTool(IMAGE_TOOLS, ['face-swap'])?.slug, 'face-swap');` to the "no segments" test, renamed "known slugs resolve".

- [ ] **Step 2: Run the tests to check they fail**

Run: `npm test`
Expected: FAIL, because `face-swap` resolves to `null`.

- [ ] **Step 3: Apply the move recipe**

- [ ] **Step 4: Run the checks**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: everything passes, and lint is at or below the baseline.

- [ ] **Step 5: Check in the browser (Playwright MCP)**

Load `/image/face-swap` directly (full page load):
- The "Face Swap" heading, the "FLUX.2 Klein 9B" badge, both upload boxes ("Reference Face" and "Target Image"), the "Run Face Swap" button (disabled), and the "Advanced Settings" toggle, which opens the seed, width, height, steps and guidance controls.
- The "Face Swap" menu link is active, and the tab title is `Face Swap · Genesis Pro`.
- No new console errors.

- [ ] **Step 6: Commit**

`git commit -m "Move Face Swap into the Image workspace"`, staging the panel, the registry files, the test and the deleted folder.

---

### Task 4: Move Image Upscale into a panel

**Files:**
- Create: `components/workspace/image/UpscalePanel.tsx`, from `app/(dashboard)/image/upscale/page.tsx`. The root becomes the former `<div className="flex-1 min-w-0 space-y-6">` (line 112).
- Modify: `image-tools.ts` (`upscale`) and `image-panels.ts` (`'upscale'`)
- Delete: `app/(dashboard)/image/upscale/`

- [ ] **Step 1:** Add `assert.equal(resolveTool(IMAGE_TOOLS, ['upscale'])?.slug, 'upscale');` to "known slugs resolve". Run `npm test` and expect FAIL.
- [ ] **Step 2:** Apply the move recipe from Task 3.
- [ ] **Step 3:** Run `npm test && npx tsc --noEmit && npm run lint`. Expect everything to pass, with lint at or below the baseline.
- [ ] **Step 4: Check in the browser, including that no state carries over between tools**
  - Full page load of `/image/upscale`: the upscale UI renders as before (the upload area, 2x/4x and output-format choices), the "Image Upscale" link is active, and there are no new console errors.
  - Go to `/image/face-swap` and upload any PNG into "Reference Face" (Playwright `browser_file_upload`). Click the "Image Upscale" menu link, then the "Face Swap" link. The "Reference Face" box shows its empty "Upload the face to swap" state again.
- [ ] **Step 5:** `git commit -m "Move Image Upscale into the Image workspace"`

---

### Task 5: Move Create Image into a panel

**Files:**
- Create: `components/workspace/image/CreatePanel.tsx`, from `app/(dashboard)/image/create/page.tsx`. Keep the module-level constants (`sampleModels`, `modelCategories`, `modelTabs`, `galleryTabs`, `sizePresetToAspectRatio`, the `GenerationModel` type) in the panel file.
  - The page returns a fragment containing the `flex-row` wrapper plus a preview modal after it (lines 245-1069). Keep the fragment and the modal. Inside the wrapper, delete only the aside (lines 249-291) and keep the middle and right columns.
- Modify: `image-tools.ts` (`create`) and `image-panels.ts` (`'create'`)
- Delete: `app/(dashboard)/image/create/`

- [ ] **Step 1:** Add the `create` assertion to "known slugs resolve". Run `npm test` and expect FAIL.
- [ ] **Step 2:** Apply the move recipe.
- [ ] **Step 3:** Run `npm test && npx tsc --noEmit && npm run lint`. Expect everything to pass, with lint at or below the baseline.
- [ ] **Step 4: Check in the browser**
  - Full page load of `/image/create`: the "Custom Settings" panel, the model picker (it opens and lists the model tabs), the prompt box and the gallery tabs all render.
  - "Create Image" is the active link, the tab title is `Create Image · Genesis Pro`, and there are no new console errors.
- [ ] **Step 5:** `git commit -m "Move Create Image into the Image workspace"`

---

### Task 6: Move Multiple Angle into a panel

**Files:**
- Create: `components/workspace/image/MultipleAnglePanel.tsx`, from `app/(dashboard)/image/multiple-angle/page.tsx`.
  - Delete the aside (lines 101-138), which holds the menu and credits. Keep the `flex-row` wrapper (it has `h-full`) with its middle and right columns.
  - The old aside was `lg:w-64`. The frame's `lg:w-52` replaces it, and that's intended, for consistency.
- Move: `app/(dashboard)/image/multiple-angle/ThreeScene.tsx` to `components/workspace/image/ThreeScene.tsx`, unchanged. Keep `const ThreeScene = dynamic(() => import('./ThreeScene'), { ssr: false });` in the panel, so three.js still loads only with this tool.
- Modify: `image-tools.ts` (`multiple-angle`) and `image-panels.ts` (`'multiple-angle'`)
- Delete: `app/(dashboard)/image/multiple-angle/`

- [ ] **Step 1:** Add the `multiple-angle` assertion to "known slugs resolve". Run `npm test` and expect FAIL.
- [ ] **Step 2:** Apply the move recipe and move `ThreeScene.tsx`.
- [ ] **Step 3:** Run `npm test && npx tsc --noEmit && npm run lint`. Expect everything to pass, with lint at or below the baseline.
- [ ] **Step 4: Check in the browser**
  - Full page load of `/image/multiple-angle`: the "Multi-Angle Generator" controls render, and after uploading a PNG the 3D preview `<canvas>` appears.
  - "Multiple Angle" is the active link, and there are no new console errors.
- [ ] **Step 5:** `git commit -m "Move Multiple Angle into the Image workspace"`

---

### Task 7: Background preload, then measure

**Files:**
- Modify: `components/workspace/WorkspaceFrame.tsx`: call `preload` once after mount, during browser idle time.
  - Use `requestIdleCallback(() => preload(), { timeout: 3000 })`, falling back to `setTimeout(preload, 1500)` when `requestIdleCallback` isn't defined.
  - Cancel it on unmount.
- Modify: `components/workspace/image/ImageFrame.tsx`: pass `preload={() => { for (const load of Object.values(IMAGE_PANEL_LOADERS)) void load(); }}`.
- Create: `docs/superpowers/plans/2026-12-04-image-workspace-phase-1.after.txt`

- [ ] **Step 1:** Implement the preload.
- [ ] **Step 2:** Run `npm test && npx tsc --noEmit && npm run lint && npm run build`. Expect tests to pass, tsc to report 0 errors, lint to be at or below the baseline, and the build to succeed with `/image/[[...tool]]` in the route list.
- [ ] **Step 3: Check in the browser that the frame stays mounted and Back works**
  - Run `npm run dev` and open `/image`.
  - With `browser_evaluate`, run `document.querySelector('[data-workspace-frame]').__probe = 1`.
  - Click "Create Image", then "Face Swap", then "Image Upscale", then press the browser Back button.
  - Evaluate `document.querySelector('[data-workspace-frame]').__probe`. Expect `1` (same DOM node, no reload), the URL `/image/face-swap`, and the Face Swap panel showing.
  - Check the network panel: after the first idle period, the chunks for all four panels have loaded before they're clicked.
- [ ] **Step 4: Measure**

Stop the dev server. Run: `node scripts/measure-dev-compile.mjs > ../../docs/superpowers/plans/2026-12-04-image-workspace-phase-1.after.txt`

Expected:
- `/image` is still slow, since it's the one compile for the section.
- `/image/create`, `/image/face-swap`, `/image/multiple-angle` and `/image/upscale` are now each a small fraction of their baseline times.
- `/image/edit`, `/image/chat`, `/image/character` and `/image/train`, and all the `/video` URLs, are about the same as before (not moved yet).

If the moved tools don't drop well below their baselines, stop and report the two files side by side. Don't tune anything blindly.

- [ ] **Step 5: Commit**

```bash
git add frontend/my-app/components/workspace docs/superpowers/plans/2026-12-04-image-workspace-phase-1.after.txt
git commit -m "Preload Image tool panels in the background and record phase 1 compile times"
```
