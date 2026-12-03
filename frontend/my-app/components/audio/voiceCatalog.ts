import type { VoiceOption } from '@/lib/api/audio';

/** Where a voice comes from, which is how the voice picker groups them. */
export type VoiceSource = 'yours' | 'library' | 'gemini' | 'other';

export const VOICE_SOURCE_GROUPS: { source: VoiceSource; label: string }[] = [
  { source: 'yours', label: 'Your voices' },
  { source: 'library', label: 'ElevenLabs ready-made' },
  { source: 'gemini', label: 'Gemini voices' },
  { source: 'other', label: 'Other voices' },
];

export function voiceSource(voice: VoiceOption): VoiceSource {
  switch (voice.category) {
    case 'cloned':
    case 'generated':
    case 'professional':
      return 'yours';
    case 'premade':
      return 'library';
    case 'gemini':
      return 'gemini';
    default:
      return 'other';
  }
}

// ElevenLabs labels, in the order people read them; Gemini presets only have a style ("Firm").
const TAG_KEYS = ['gender', 'age', 'accent', 'descriptive', 'use_case', 'style', 'language'];

const readable = (value: string) => value.replace(/[_-]+/g, ' ').trim().toLowerCase();

/** Short descriptive words for a voice: "female · young · american · calm". */
export function voiceTags(voice: VoiceOption): string[] {
  const tags = TAG_KEYS.map((key) => voice.labels[key]).filter((value): value is string => Boolean(value?.trim())).map(readable);
  return [...new Set(tags)];
}

/** The voice's own description, unless it only repeats a tag (Gemini styles do). */
export function voiceDescription(voice: VoiceOption): string | null {
  const description = voice.description?.trim();
  if (!description) return null;
  return voiceTags(voice).includes(readable(description)) ? null : description;
}

export function voiceGender(voice: VoiceOption): 'female' | 'male' | null {
  const gender = voice.labels.gender?.toLowerCase();
  return gender === 'female' || gender === 'male' ? gender : null;
}

/** Everything the picker's search looks through, including who already uses the voice. */
export function voiceSearchText(voice: VoiceOption, usedBy: string[] = []): string {
  return [voice.name, voice.category ?? '', ...Object.values(voice.labels), voice.description ?? '', ...usedBy]
    .join(' ').replace(/_/g, ' ').toLowerCase();
}

/** True when every word of the query appears somewhere in the text. */
export function matchesQuery(text: string, query: string): boolean {
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

/** What the script says about a speaker, used to suggest voices. */
export interface VoiceFit {
  /** The character's voice profile: tone, accent, pace, pitch, delivery. */
  profile?: Record<string, string>;
  /** From the character profile; wins over gender words in the voice profile. */
  gender?: string | null;
  /** Age in years from the character profile; wins over age words in the voice profile. */
  age?: number | null;
  /** The project's language ("sw"): voices verified for it rank higher. */
  languageCode?: string | null;
  /** Prefer voices made for narration and audiobooks. */
  narrator?: boolean;
}

/** True when ElevenLabs has verified the voice in this language ("sw", or a locale such as "sw-KE"). */
export function speaksLanguage(voice: VoiceOption, languageCode: string | null | undefined): boolean {
  const wanted = languageCode?.trim().toLowerCase().split('-')[0];
  return Boolean(wanted) && (voice.verified_languages ?? []).some((code) => code.toLowerCase().split('-')[0] === wanted);
}

/** Newest first; voices without a date keep their order after the dated ones. */
export function newestFirst(voices: VoiceOption[]): VoiceOption[] {
  return voices
    .map((voice, index) => ({ voice, index }))
    .sort((a, b) => (b.voice.created_at_unix ?? -1) - (a.voice.created_at_unix ?? -1) || a.index - b.index)
    .map((entry) => entry.voice);
}

const FEMALE = /\b(female|woman|women|girl|feminine|lady|mother|grandmother|she|her)\b/;
const MALE = /\b(male|man|men|boy|masculine|gentleman|father|grandfather|he|him|his)\b/;
const MIDDLE_AGED = /\bmiddle[\s-]?aged?\b/;
const OLD = /\b(old|older|elderly|aged|senior|ageing|aging|grandmother|grandfather)\b/;
const YOUNG = /\b(young|younger|youthful|teen|teenage|teenager|child|childlike|kid|boyish|girlish)\b/;
const NARRATION = /narrat|audiobook|storytell|documentary/;
const STOP_WORDS = new Set(['with', 'that', 'this', 'from', 'when', 'very', 'slightly', 'voice', 'speaks', 'speaking', 'tone', 'pace', 'accent', 'delivery']);

function profileGender(text: string): 'female' | 'male' | null {
  const female = FEMALE.test(text);
  const male = MALE.test(text);
  return female === male ? null : female ? 'female' : 'male';
}

type AgeGroup = 'young' | 'middle aged' | 'old';

/** ElevenLabs' three age labels, from an age in years. */
export function ageGroup(age: number): AgeGroup {
  if (age < 35) return 'young';
  return age < 60 ? 'middle aged' : 'old';
}

function profileAge(text: string): AgeGroup | null {
  if (MIDDLE_AGED.test(text)) return 'middle aged';
  if (OLD.test(text)) return 'old';
  if (YOUNG.test(text)) return 'young';
  return null;
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4 && !STOP_WORDS.has(word));

/** How well a voice fits the speaker; null rules it out (the wrong gender). */
export function voiceFitScore(voice: VoiceOption, fit: VoiceFit): number | null {
  const text = Object.values(fit.profile ?? {}).join(' ').toLowerCase();
  let score = 0;

  const gender = profileGender(fit.gender?.toLowerCase() ?? '') ?? profileGender(text);
  const ownGender = voiceGender(voice);
  if (gender && ownGender) {
    if (gender !== ownGender) return null;
    score += 2; // not enough alone: a suggestion must match more than the gender
  }

  const age = typeof fit.age === 'number' && fit.age > 0 ? ageGroup(fit.age) : profileAge(text);
  if (age && voice.labels.age && readable(voice.labels.age) === age) score += 2;

  const accent = words(voice.labels.accent ?? '');
  if (accent.some((word) => text.includes(word))) score += 3;

  const character = new Set(words([voice.labels.descriptive, voice.labels.style, voice.labels.use_case, voice.description].filter(Boolean).join(' ')));
  score += Math.min(3, words(text).filter((word) => character.has(word)).length);

  if (speaksLanguage(voice, fit.languageCode)) score += 2;
  if (fit.narrator && NARRATION.test(`${voice.labels.use_case ?? ''} ${voice.description ?? ''}`.toLowerCase())) score += 3;
  return score;
}

const MIN_FIT_SCORE = 3;

/** The voices that best match what the script says about the speaker, best first. */
export function suggestVoices(voices: VoiceOption[], fit: VoiceFit, limit = 3): VoiceOption[] {
  return voices
    .map((voice) => ({ voice, score: voiceFitScore(voice, fit) }))
    .filter((entry): entry is { voice: VoiceOption; score: number } => entry.score !== null && entry.score >= MIN_FIT_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.voice);
}
