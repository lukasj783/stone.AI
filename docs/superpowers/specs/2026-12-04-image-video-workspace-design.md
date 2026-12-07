# Image and Video workspaces: design

Date: 2026-12-04
Status: approved 2026-12-04

## Why

The app is slow when it runs with `npm run dev` (`next dev --turbopack`). Next.js compiles each route the first time it is visited, and again after every restart. The Image and Video sections have 14 separate routes:

- `image/`: home, create, edit, chat, face-swap, character, multiple-angle, upscale, train
- `video/`: home, text-to-video, image-to-video, elements-to-video, video-to-video

That is 14 separate compile waits, and switching tools rebuilds the whole screen each time.

The goal is to turn each section into one workspace: one route that compiles once, a frame that stays on screen, and only the tool panel changing when the user switches tools.

## Today

- Every tool page is a large `"use client"` component (233 to 1,070 lines, about 7,600 in total) that builds the whole screen itself: a left aside with its own hard-coded `secondaryNav` list, a "Remaining Credits" box, a header, the form, and its own output panel.
- The `secondaryNav` lists have drifted apart. For example, [face-swap/page.tsx:34](../../../frontend/my-app/app/(dashboard)/image/face-swap/page.tsx) leaves out Multiple Angle, and the credits box shows "0 / 40" on some pages and "480" on others.
- `app/(dashboard)/layout.tsx` (top bar and main sidebar) already stays on screen between routes. `image/` and `video/` have no layout of their own.
- Heavy libraries are already lazy-loaded: Multiple Angle loads `ThreeScene` (three.js) with `next/dynamic`, and Edit loads `KonvaCanvas` the same way. `video-to-video` imports `VideoTrimmerModal` (`@ffmpeg/ffmpeg`) statically.
- Inbound links that must keep working:
  - `components/navigation/Sidebar.tsx` links to `/video`, `/image` and `/image/character`.
  - `app/(dashboard)/character/page.tsx` redirects to `/image/character` without passing its query string on.
  - `image/character` reads query parameters (`intent`, `name`, `role`, `projectId` or `project_id`). Nothing in the frontend passes them today, but the handling stays, because those links may be typed in or come from outside the app.
- Each tool page has its own header row: an icon, the title and a model badge. In Create and Chat to Edit, that badge is a working model picker tied to the tool's state. The Image and Video home pages each have their own large heading.
- The home pages' cards don't match the tool list. Some cards are for tools that don't exist (Image "Face Realism", Video "Motion-Sync Video" and "Lip-Sync Video"), some have different names ("Camera Angle Control", "Swap"), and the Image cards don't link anywhere.
- Edit (a full-bleed canvas) and Character (a standalone page) have no tool menu today. Every other tool page, including Chat to Edit, has the menu and the credits box.
- `audio/` already uses a shared `layout.tsx` with a single `AudioNav`. It is a working example of the shared-frame pattern, but it still has one route per tool.

## Goals

1. **One route per section.** `/image` and every `/image/<tool>` are served by a single route, and `/video` and `/video/<tool>` by another. In dev, each section compiles once per server start, instead of once per tool.
2. **The frame stays on screen.** The frame is the left column that every tool page repeats today: the tool menu and the credits box. It stays mounted when the user switches tools, and only the tool panel changes, with no full-screen redraw. The frame has no shared header. Each panel keeps its own header row (icon, title, model badge or picker) as it is today, and each home panel keeps its own large heading. *(Decision made while writing this doc: this keeps the look unchanged and leaves model pickers with the tool state they belong to.)*
3. **Addresses don't change.** `/image/face-swap`, `/video/text-to-video` and so on keep working as they are, including query parameters, bookmarks and the browser Back button.
4. **Load on demand.** Each tool's code loads when that tool is opened. After the workspace first appears, the other tools in the section preload in the background while the browser is idle, so switching is usually instant in dev too.
5. **One tool list.** A single registry per section (slug, label, loader, layout kind) drives the tool menu and the route's list of valid slugs. Adding a tool means one registry entry plus its panel component. The home pages keep their current hand-written cards, unchanged, inside the home panel. *(Decision made while writing this doc: building the cards from the registry would rename or remove cards, which is a visible change and outside this work.)*

## Non-goals

- No visual redesign. Keep the current zinc and purple look, the spacing and the existing classes. The OpenArt-style surfaces and corners discussed earlier are not part of this work.
- No shared results gallery yet. Each tool keeps its own output area, so results behave as they do today: they are not carried across tools. A shared gallery can come later.
- No changes to the backend or API calls. Tools call the same endpoints with the same fields.
- No changes to Audio, Story, Studio, Storyboard or Editor.
- No real credits data. The credits box stays a placeholder. It moves into the frame once and uses the Image home version ("480" with the bar).

## Anti-goals (this fails even if it technically works)

- The first visit to `/image` is noticeably slower than visiting a single tool today. This would happen if every tool's code were bundled into the first load.
- Any tool loses behaviour it has today: generation, uploads, advanced settings, download buttons, error banners, Character's query-parameter intents, the Edit canvas, the Multiple Angle 3D preview, or the Video-to-Video trimmer.
- One tool's state leaks into another. Uploaded files, prompts or open settings from Face Swap must not show up in Upscale.

## Approaches considered

1. **One route per section with the tool in the path (chosen).** `app/(dashboard)/image/[[...tool]]/page.tsx` serves `/image` and `/image/<tool>`, and `image/layout.tsx` holds the frame. Same for `video/`. Addresses don't change, each section compiles once, the frame stays mounted, and tool panels load lazily from the registry.
2. **One page with the tool in a query string** (`/image?tool=face-swap`). It is as fast as option 1, but every existing link and bookmark breaks. It has no advantage.
3. **Keep the separate routes and add a shared `layout.tsx`.** This is the least work and the frame would stay on screen, but each tool remains its own route and still compiles separately in dev. It doesn't fix the slowness, so it was rejected.

The user picked option 1.

## Design

### Routes

```text
app/(dashboard)/image/layout.tsx           ← Image frame (stays mounted)
app/(dashboard)/image/[[...tool]]/page.tsx  ← resolves the slug, renders that tool's panel or the home
app/(dashboard)/video/layout.tsx
app/(dashboard)/video/[[...tool]]/page.tsx
```

- No slug renders the section home, which becomes a panel like any other.
- A known slug renders that tool's panel.
- An unknown slug, or more than one path segment, calls `notFound()`.
- Static folders win over the catch-all in Next.js, so a tool that hasn't moved yet keeps its old `image/<tool>/page.tsx` while the move is under way. When a tool moves, delete its old folder in the same change.
- The frame lives in `image/layout.tsx`, above the dynamic segment, so it stays mounted when the slug changes. The page under `[[...tool]]` remounts when the slug changes. This is intended: each tool starts with fresh state, which covers anti-goal 3.

### Registry

`lib/workspace/image-tools.ts` and `lib/workspace/video-tools.ts` (the builder may choose the exact location). Each entry has:

- `slug` (`''` for the home) and `label`, the menu text. The menu entries and their order match the most complete current `secondaryNav` (the one in `image/page.tsx` for Image, and the one in `video/page.tsx` for Video).
- `load: () => import('...')`, the lazily loaded panel component
- `layout: 'panel' | 'full'`
  - `panel` tools render inside the frame, next to the tool menu. Every tool that has the menu today is a `panel` tool, Chat to Edit included.
  - `full` tools take the whole content area. The frame hides its menu column for them but stays mounted. Only Edit and Character are `full`, because neither has the menu today.

The tool menu and slug validation read this registry. Delete every hard-coded `secondaryNav` array.

### Tool panels

- Each tool's existing page body becomes a panel component in a non-route location, for example `components/workspace/image/FaceSwapPanel.tsx`. Remove the copied aside, nav and credits box from each one, and keep its form, its output area and its logic.
- Extract shared pieces only where several panels already repeat them. The obvious candidates are the image upload box and the Advanced Settings block (seed, width, height, steps, guidance), which Face Swap, Upscale and Create all repeat. Don't create a shared abstraction for something only one tool uses.
- Keep heavy libraries lazy inside their panels as they are today (`ThreeScene`, `KonvaCanvas`). Change `VideoTrimmerModal` to load with `next/dynamic`, so ffmpeg only loads when the trimmer opens.
- Tools that read query parameters (Character) keep reading them with `useSearchParams` inside their panel, inside a `Suspense` boundary as today.

### Loading and preloading

- The page renders the current tool's panel through `next/dynamic` (or `React.lazy` with `Suspense`), with a small loading state inside the panel area. The frame does not show a loading state.
- After the frame mounts, call every registry `load()` for the section during browser idle time (`requestIdleCallback`, with a `setTimeout` fallback). This preloads the other tools, which in dev also makes Turbopack compile them in the background.
- Menu links use Next.js `<Link>`, so navigation happens on the client.

### Migration order

Each phase leaves the app working and can be committed on its own.

1. **Image frame and the first panels.** Add `image/layout.tsx`, the `[[...tool]]` route and the registry. Move the Image home, Create, Face Swap, Upscale and Multiple Angle into panels, and delete their old folders. Check each moved tool by hand against its behaviour before the move.
2. **Video.** Do the same for the Video home, Text to Video, Image to Video, Elements to Video and Video to Video.
3. **The remaining Image tools.** Move Chat to Edit and Train (both `panel`) and Edit and Character (both `full`) into the Image workspace. Chat to Edit waits until this phase only because it is the largest page (about 1,060 lines). Afterwards, no `image/<tool>` or `video/<tool>` folders are left.

### How we know it worked

Before phase 1, restart `npm run dev` and record what the terminal shows for compile times while visiting `/image`, then each Image tool, then `/video` and each Video tool. Repeat after each phase. Success means:

- Visiting `/image` causes one route compile, and switching between Image tools after that causes no new route compile. The same holds for Video.
- Once the background preload has finished, switching tools shows no blank screen and no visible wait for the frame.
- `npm run build` and `npm run lint` pass, and no new TypeScript errors appear.
- Every moved tool still does what it did before. Check each against the list under Anti-goals.

## Left to the builder

- Exact file and folder names for the registry and panels.
- Whether `[[...tool]]/page.tsx` is a server component that reads `params` and exports `generateMetadata` for per-tool tab titles, or a client component using `useParams`. Per-tool titles are welcome but not required.
- How the frame lays out `full` tools, as long as the frame stays mounted.
- Which repeated pieces are worth extracting, as long as no tool's behaviour changes.
- Whether `generateStaticParams` is added for the known slugs.
