# Tool guide tabs: design

## Intent

Before someone creates anything in the Image workspace, they should be able to see what each tool does, what it needs from them and what they will get, with an example picture. Today the Image tab bar (Home, Create, Edit, Character, Train) is a row of plain words, and the only descriptions live on the Home page, written separately from the tabs and partly out of step with them ("Swap" on Home is "Face Swap" in the tabs).

## Goals

- One guide entry per Image tool, kept next to the tool list so the tabs, the in-tool guide and Home read from the same place.
- Rich tabs: an icon beside each tab's name; on hover or keyboard focus, a guide card with the example picture, a one-line summary, "You need", "You get" and two or three tips.
- The Edit tab's dropdown becomes a wider menu with a small guide card per tool (Edit Image, Chat to Edit, Face Swap, Multiple Angle, Image Upscale).
- An in-tool guide strip above each panel tool's form, shown until the person hides it; once hidden it stays hidden for that tool on that browser.
- Home's hero cards and tool list read from the same guide entries.
- Example clips: each guide may add a short, silent, looping clip next to its picture. The picture is required whenever there is an example: it shows while the clip loads, when it fails, and for people who ask their system to reduce motion. A clip plays only while it can be seen (the tab card is open, the strip or Home card is on screen) and pauses otherwise.

## Non-goals

- Reference input storage, a shared references tray, or remembering a tool's inputs across tabs (discussed, not chosen).
- Producing the missing example pictures or any clips: placeholders ship, clip support ships with no clips, and the list of needed pictures and suggested clips is handed over. The person adds clips one at a time; each appears once its file is in place and its guide names it.

## Anti-goals

- Made-up facts: no invented times, prices or model names. A field with no known value is left out, not guessed.
- Guide content that blocks the work: the strip can always be hidden, the tab card never covers the tab it describes, and nothing opens on its own except the strip on a tool's first visit.
- A second copy of the descriptions that can drift: Home, tabs and strip read the same entries.

## Approaches

1. **Guide on the tab only** (hover card). Helps people choose a tool; gives nothing on phones, where there is no hover.
2. **Guide inside the tool only** (strip above the form). Helps once inside; the tab bar stays plain, which is what the person wanted to change.
3. **Both, from one set of guide entries** (chosen). The tab card helps choose, the strip helps on arrival and on phones; one data source keeps them in step.

The person approved option 3 with the tab card first.

## Decided

- Guide data is plain data (no React) so Node tests can load it; icons are named by string and mapped to lucide icons in the component.
- The tab card is supplementary text, not a menu: it is a tooltip (`role="tooltip"`, linked to the tab by `aria-describedby`), opens after a short delay on hover or focus, stays open while the pointer is on it, and closes on Escape or on leaving. The tab link itself still navigates.
- On touch screens (no hover) the tab card does not open; the in-tool strip carries the guide there.
- The strip appears on `panel` tools only. `full` tools (Edit Image, Character) take the whole screen and already hide the tab bar; they get no strip. Home gets no strip: Home is the overview.
- Clips are MP4 (H.264), 16:9, silent, at most about 6 seconds and 1.5 MB, stored in `public/videos/tools/`. The small thumbnails in the Edit menu always show the picture, never a clip.
- Example pictures: Create, Chat to Edit and Edit Image use the existing `public/images/tools/*.jpg`. The other six tools show an icon placeholder until a picture is added at a path the plan lists.

## My calls (for the person to check)

- Home's tool list has a "Face Realism" card that has no tool behind it. It is dropped, since every card now comes from a real tool's guide.
- No time or cost figures ship: the code does not record them anywhere reliable. The "You get" line names the output (and the models where the tool has a fixed list).

## Left to the builder

Exact spacing, the hover delay (around 300 ms), card width, and the wording of each guide entry within the rules above.

## Addendum: Video workspace (same day)

The person asked for the same on the Video tabs. Video gets one guide per tool (`VIDEO_TOOL_GUIDES`), the same tab cards, a guide strip above each tool page (mounted by the Video frame, since video tools are pages, not panels), and Video Home's cards built from the guides. Elements to Video carries a "isn't connected yet" note (its Create button does nothing). Video Home's old Image to Video description ("voice-driven lip movement") was wrong and is replaced by the guide's. No video tool has an example picture yet; all show their icon until pictures or clips are added.
