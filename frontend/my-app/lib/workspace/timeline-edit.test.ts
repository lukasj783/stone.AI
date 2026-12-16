import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TIMELINE_ELEMENT, INITIAL_TIMELINE_STATE, type TimelineElement, type TimelineState } from '../types/layers.types.ts';
import {
  acceptsAsset,
  addMarker,
  addTrack,
  detachAudio,
  duplicateElement,
  editOf,
  linkedIds,
  moveClip,
  overwriteRange,
  removeElement,
  removeTrack,
  restoreEdit,
  splitElementAt,
  toggleTrackFlag,
  trackCodes,
  trackForAsset,
  trimClip,
  unlinkElement,
  withDuration,
} from './timeline-edit.ts';
import { applyFormat } from './timeline-formats.ts';
import { clipMix, DUCKED, fadeAt } from './timeline-mix.ts';
import { beatTimes, formatTimecode, rulerStep, snapClipStart, snapClipToGrid, snapPoints } from './timeline-snap.ts';
import { detectTempo } from './timeline-tempo.ts';

function clip(id: string, overrides: Partial<TimelineElement> = {}): TimelineElement {
  return {
    ...DEFAULT_TIMELINE_ELEMENT,
    id,
    assetId: id,
    assetUrl: `https://example.test/${id}`,
    assetName: id,
    assetType: 'video',
    ...overrides,
  };
}

/** The initial tracks (video, audio, text, image) with clips put on them by index. */
function timeline(clips: Record<number, TimelineElement[]>, overrides: Partial<TimelineState> = {}): TimelineState {
  return {
    ...INITIAL_TIMELINE_STATE,
    tracks: INITIAL_TIMELINE_STATE.tracks.map((track, index) => ({ ...track, elements: clips[index] ?? [] })),
    ...overrides,
  };
}

const elementsOf = (state: TimelineState, index: number) => state.tracks[index].elements;
const spans = (state: TimelineState, index: number) =>
  [...elementsOf(state, index)].sort((a, b) => a.startTime - b.startTime).map((el) => [el.startTime, el.duration]);

/** Video track: a at 0–4, b at 4–7, c at 7–10. */
const row = (overrides: Partial<TimelineState> = {}) =>
  timeline({ 0: [clip('a', { duration: 4 }), clip('b', { startTime: 4, duration: 3 }), clip('c', { startTime: 7, duration: 3 })] }, overrides);

// ─── Cutting and copying ─────────────────────────────────────────────────────

test('split cuts at the time given, and the second part goes on from where the first stopped', () => {
  const state = timeline({ 0: [clip('a', { startTime: 2, duration: 6, trimStart: 1, speed: 2 })] });
  const [first, second] = elementsOf(splitElementAt(state, 'a', 5), 0);
  assert.deepEqual([first.startTime, first.duration, first.trimStart], [2, 3, 1]);
  // 3 s of timeline at double speed used 6 s of source.
  assert.deepEqual([second.startTime, second.duration, second.trimStart], [5, 3, 7]);
});

test('split outside the clip, or on a locked track or clip, changes nothing', () => {
  const state = timeline({ 0: [clip('a', { duration: 4 })] });
  assert.equal(splitElementAt(state, 'a', 9), state);
  const lockedTrack = toggleTrackFlag(state, state.tracks[0].id, 'locked');
  assert.equal(splitElementAt(lockedTrack, 'a', 2), lockedTrack);
  const lockedClip = timeline({ 0: [clip('a', { duration: 4, locked: true })] });
  assert.equal(splitElementAt(lockedClip, 'a', 2), lockedClip);
});

test('duplicate puts a copy straight after the clip: overwriting with ripple off, pushing the rest on with ripple on', () => {
  // Ripple off: the copy (4–8) covers b and the start of c.
  const overwrite = duplicateElement(row(), 'a');
  assert.deepEqual(spans(overwrite, 0), [[0, 4], [4, 4], [8, 2]]);
  const rippled = duplicateElement(row({ ripple: true }), 'a');
  assert.deepEqual(spans(rippled, 0), [[0, 4], [4, 4], [8, 3], [11, 3]]);
});

// ─── Ripple and overwrite ────────────────────────────────────────────────────

test('removing a clip leaves a gap with ripple off, and closes it with ripple on', () => {
  assert.deepEqual(spans(removeElement(row(), 'b'), 0), [[0, 4], [7, 3]]);
  assert.deepEqual(spans(removeElement(row({ ripple: true }), 'b'), 0), [[0, 4], [4, 3]]);
});

test('trimming a clip end moves nothing else with ripple off, and the clips after it with ripple on', () => {
  assert.deepEqual(spans(trimClip(row(), 'a', 'end', -1), 0), [[0, 3], [4, 3], [7, 3]]);
  assert.deepEqual(spans(trimClip(row({ ripple: true }), 'a', 'end', -1), 0), [[0, 3], [3, 3], [6, 3]]);
});

test('trimming a clip start moves its start with ripple off, and pulls the rest in with ripple on', () => {
  const base = row();
  const plain = trimClip(base, 'b', 'start', 1);
  assert.deepEqual(spans(plain, 0), [[0, 4], [5, 2], [7, 3]]);
  assert.equal(elementsOf(plain, 0).find((el) => el.id === 'b')?.trimStart, 1);

  const rippled = trimClip(row({ ripple: true }), 'b', 'start', 1);
  assert.deepEqual(spans(rippled, 0), [[0, 4], [4, 2], [6, 3]]);
});

test('a trim never runs past the source', () => {
  const state = timeline({ 0: [clip('a', { startTime: 3, duration: 4, trimStart: 1, sourceDuration: 6 })] });
  assert.equal(elementsOf(trimClip(state, 'a', 'end', 10), 0)[0].duration, 5);
  assert.equal(elementsOf(trimClip(state, 'a', 'start', -5), 0)[0].trimStart, 0);
});

test('with ripple off, a dropped clip overwrites what it lands on', () => {
  const moved = moveClip(row(), 'c', 2, { drop: true });
  // a is cut back to 0–2, c sits at 2–5, b keeps its tail 5–7.
  assert.deepEqual(spans(moved, 0), [[0, 2], [2, 3], [5, 2]]);
  assert.equal(elementsOf(moved, 0).find((el) => el.startTime === 5)?.trimStart, 1);
});

test('overwriting the middle of a clip cuts it around the new one', () => {
  const track = { ...INITIAL_TIMELINE_STATE.tracks[0], elements: [clip('long', { duration: 10 })] };
  const result = overwriteRange(track, 3, 5, new Set());
  assert.deepEqual(result.elements.map((el) => [el.startTime, el.duration, el.trimStart]), [[0, 3, 0], [5, 5, 5]]);
});

test('clips move only to tracks that take their kind of asset', () => {
  const state = timeline({ 0: [clip('a')] });
  const [, audio, , image] = state.tracks;
  assert.equal(elementsOf(moveClip(state, 'a', 0, { toTrackId: audio.id }), 1).length, 0);
  const moved = moveClip(state, 'a', 7, { toTrackId: image.id });
  assert.equal(elementsOf(moved, 0).length, 0);
  assert.equal(elementsOf(moved, 3)[0].startTime, 7);
});

// ─── Linked picture and sound ────────────────────────────────────────────────

test('detaching a video clip\'s audio links a silent picture to a sound clip', () => {
  const state = detachAudio(timeline({ 0: [clip('talk', { startTime: 2, duration: 5, trimStart: 1 })] }), 'talk');
  const [picture] = elementsOf(state, 0);
  const sound = state.tracks.flatMap((t) => t.elements).find((el) => el.assetType === 'audio');
  assert.equal(picture.volume, 0);
  assert.ok(sound && sound.linkId === picture.linkId);
  assert.deepEqual([sound!.startTime, sound!.duration, sound!.trimStart], [2, 5, 1]);
  assert.equal(linkedIds(state, 'talk').length, 2);
});

test('linked clips move, cut and delete together', () => {
  const linked = detachAudio(timeline({ 0: [clip('talk', { duration: 6 })] }), 'talk');
  const soundId = linkedIds(linked, 'talk').find((id) => id !== 'talk')!;

  const moved = moveClip(linked, 'talk', 3);
  assert.equal(moved.tracks.flatMap((t) => t.elements).find((el) => el.id === soundId)?.startTime, 3);

  const cut = splitElementAt(linked, 'talk', 2);
  assert.equal(cut.tracks.flatMap((t) => t.elements).length, 4);

  assert.equal(removeElement(linked, 'talk').tracks.flatMap((t) => t.elements).length, 0);
});

test('trimming one side alone makes a J/L cut; unlinking frees the parts', () => {
  const linked = detachAudio(timeline({ 0: [clip('talk', { duration: 6 })] }), 'talk');
  const soundId = linkedIds(linked, 'talk').find((id) => id !== 'talk')!;
  const lCut = trimClip(linked, 'talk', 'end', -2, { alone: true });
  const durations = lCut.tracks.flatMap((t) => t.elements).map((el) => [el.id === soundId ? 'sound' : 'picture', el.duration]);
  assert.deepEqual(durations.sort(), [['picture', 4], ['sound', 6]]);

  assert.equal(linkedIds(unlinkElement(linked, 'talk'), 'talk').length, 1);
});

// ─── Tracks ──────────────────────────────────────────────────────────────────

test('a new picture track goes on top and is numbered; a new audio track goes under the audio', () => {
  const withVideo = addTrack(INITIAL_TIMELINE_STATE, 'video');
  assert.equal(withVideo.tracks[0].label, 'Video 2');
  const withAudio = addTrack(INITIAL_TIMELINE_STATE, 'audio');
  assert.deepEqual(withAudio.tracks.map((t) => t.label), ['Video', 'Audio', 'Audio 2', 'Text', 'Image']);
});

test('tracks are coded V1 from the bottom picture layer, T1 from the bottom text, A1 from the top audio', () => {
  const state = applyFormat(INITIAL_TIMELINE_STATE, 'ad', 30);
  const codes = trackCodes(state.tracks);
  assert.deepEqual(state.tracks.map((t) => codes[t.id]), ['T1', 'V2', 'V1', 'A1', 'A2', 'A3']);
});

test('only an empty track can be removed', () => {
  const state = timeline({ 0: [clip('a')] });
  assert.equal(removeTrack(state, state.tracks[0].id), state);
  assert.equal(removeTrack(state, state.tracks[2].id).tracks.length, 3);
});

test('a song goes on the Song track even though it is locked; other assets prefer unlocked tracks', () => {
  assert.equal(acceptsAsset({ type: 'caption' }, 'text'), true);
  assert.equal(acceptsAsset({ type: 'video' }, 'audio'), false);
  const music = applyFormat(INITIAL_TIMELINE_STATE, 'music-video');
  assert.equal(trackForAsset(music, 'audio', ['song'])?.label, 'Song');
  assert.equal(trackForAsset(music, 'audio')?.label, 'Effects');
});

// ─── Undo snapshots and length ───────────────────────────────────────────────

test('restoring an edit keeps the playhead and zoom', () => {
  const before = timeline({ 0: [clip('a')] });
  const after = { ...removeElement(before, 'a'), currentTime: 12, zoomLevel: 90 };
  const restored = restoreEdit(after, editOf(before));
  assert.equal(elementsOf(restored, 0).length, 1);
  assert.deepEqual([restored.currentTime, restored.zoomLevel], [12, 90]);
});

test('the timeline is at least 60 s and runs 10 s past the last clip, marker or runtime limit', () => {
  assert.equal(withDuration(INITIAL_TIMELINE_STATE).totalDuration, 60);
  assert.equal(withDuration(timeline({ 0: [clip('a', { startTime: 70, duration: 5 })] })).totalDuration, 90);
  assert.equal(withDuration(addMarker(INITIAL_TIMELINE_STATE, 95)).totalDuration, 110);
});

// ─── Grid and snapping ───────────────────────────────────────────────────────

test('beats fall every 60/bpm seconds from the offset', () => {
  assert.deepEqual(beatTimes(120, 0.25, 2), [0.25, 0.75, 1.25, 1.75]);
});

test('timecode counts hours, minutes, seconds and frames', () => {
  assert.equal(formatTimecode(65.5, 24), '00:01:05:12');
  assert.equal(formatTimecode(3600, 30), '01:00:00:00');
});

test('ruler labels are spaced at least the given pixels apart', () => {
  assert.equal(rulerStep(40, 70), 2);
  assert.equal(rulerStep(200, 70), 0.5);
});

test('a clip snaps by whichever edge is nearer to a point', () => {
  const state = timeline({ 0: [clip('a', { duration: 4 }), clip('b', { startTime: 10, duration: 2 })] }, { currentTime: 30 });
  const points = snapPoints(state, 'b');
  assert.equal(snapClipStart(4.1, 2, points, 0.2), 4); // start meets a's end
  assert.equal(snapClipStart(27.9, 2, points, 0.2), 28); // end meets the playhead
  assert.equal(snapClipStart(15, 2, points, 0.2), 15); // nothing near
});

test('in beats mode clips snap to beats; in timecode mode to frames', () => {
  const beats = timeline({}, { bpm: 120, gridMode: 'beats' });
  assert.equal(snapClipToGrid(beats, 3.45, 1, snapPoints(beats), 0.1), 3.5);

  const timecode = timeline({}, { bpm: 120, gridMode: 'timecode', fps: 25 });
  // No beats to snap to here; 3.45 s is not on a frame at 25 fps, 3.44 is.
  assert.equal(snapClipToGrid(timecode, 3.45, 1, snapPoints(timecode), 0.01), 3.44);
});

// ─── Tempo ───────────────────────────────────────────────────────────────────

test('tempo detection finds a click track\'s tempo and first beat', () => {
  const sampleRate = 22050;
  const samples = new Float32Array(sampleRate * 20);
  const beat = 60 / 120;
  for (let t = 0.3; t < 20; t += beat) {
    const start = Math.round(t * sampleRate);
    for (let i = 0; i < 400 && start + i < samples.length; i++) samples[start + i] = Math.sin(i / 3) * (1 - i / 400);
  }
  const estimate = detectTempo(samples, sampleRate);
  assert.ok(estimate);
  assert.ok(Math.abs(estimate.bpm - 120) < 1.5, `bpm ${estimate.bpm}`);
  assert.ok(Math.abs(estimate.offset - 0.3) < 0.05, `offset ${estimate.offset}`);
});

test('silence has no tempo', () => {
  assert.equal(detectTempo(new Float32Array(22050 * 10), 22050), null);
});

// ─── Presets ─────────────────────────────────────────────────────────────────

test('a format sets the shape, tracks and switches, and keeps every clip', () => {
  const state = timeline({ 0: [clip('shot')], 1: [clip('song', { assetType: 'audio' })] });
  const music = applyFormat(state, 'music-video');
  assert.deepEqual([music.aspectRatio, music.gridMode, music.ripple], ['16:9', 'beats', false]);
  assert.deepEqual(music.tracks.map((t) => t.label), ['Overlays', 'B-roll', 'Performance 2', 'Performance 1', 'Song', 'Effects']);
  assert.equal(music.tracks.find((t) => t.label === 'Song')?.locked, true);
  const clipIds = music.tracks.flatMap((t) => t.elements.map((el) => el.id)).sort();
  assert.deepEqual(clipIds, ['shot', 'song']);

  const film = applyFormat(state, 'short-film');
  assert.deepEqual([film.gridMode, film.ripple, film.tracks.some((t) => t.locked)], ['timecode', true, false]);
});

test('an ad gets its runtime and Hook and CTA markers once', () => {
  const ad = applyFormat(INITIAL_TIMELINE_STATE, 'ad', 15);
  assert.equal(ad.runtimeLimit, 15);
  assert.deepEqual(ad.markers?.map((m) => [m.label, m.time]), [['Hook', 0], ['CTA', 12]]);
  assert.equal(applyFormat(ad, 'ad', 15).markers?.length, 2);
});

// ─── Mix ─────────────────────────────────────────────────────────────────────

test('fades rise and fall at the clip edges', () => {
  const el = clip('a', { duration: 10, fadeIn: 2, fadeOut: 4 });
  assert.deepEqual([fadeAt(el, 1), fadeAt(el, 5), fadeAt(el, 8)], [0.5, 1, 0.5]);
});

test('music is lowered while a voiceover plays, and soloing silences the others', () => {
  const ad = applyFormat(INITIAL_TIMELINE_STATE, 'ad', 30);
  const vo = ad.tracks.findIndex((t) => t.role === 'voiceover');
  const music = ad.tracks.findIndex((t) => t.role === 'music');
  const tracks = ad.tracks.map((t, i) => {
    if (i === vo) return { ...t, elements: [clip('vo', { assetType: 'audio', duration: 5 })] };
    if (i === music) return { ...t, elements: [clip('bed', { assetType: 'audio', duration: 30 })] };
    return t;
  });
  const state = { ...ad, tracks };
  const bed = tracks[music].elements[0];
  assert.equal(clipMix(state, tracks[music], bed, 2).volume, DUCKED);
  assert.equal(clipMix(state, tracks[music], bed, 10).volume, 1);

  const soloed = toggleTrackFlag(state, tracks[vo].id, 'solo');
  assert.equal(clipMix(soloed, soloed.tracks[music], bed, 10).volume, 0);
});

test('a hidden picture track is not drawn', () => {
  const state = toggleTrackFlag(timeline({ 0: [clip('a')] }), INITIAL_TIMELINE_STATE.tracks[0].id, 'muted');
  assert.equal(clipMix(state, state.tracks[0], elementsOf(state, 0)[0], 1).visible, false);
});
