"use client";

import { useState } from 'react';
import type { JSX, ReactNode } from 'react';
import { BadgeCheck, Check, CircleDashed, Copy, Gem, Languages, Play, RefreshCw, Sparkles, Square, Users } from 'lucide-react';
import type { VoiceOption } from '@/lib/api/audio';
import { RichCombobox, type RichComboboxGroup } from '@/components/ui/RichCombobox';
import { LANGUAGES, categoryLabel } from '@/components/audio/shared';
import type { VoicePreviewPlayer } from '@/components/audio/useVoicePreview';
import {
  VOICE_SOURCE_GROUPS,
  type VoiceFit,
  matchesQuery,
  newestFirst,
  speaksLanguage,
  suggestVoices,
  voiceDescription,
  voiceGender,
  voiceSearchText,
  voiceSource,
  voiceTags,
} from '@/components/audio/voiceCatalog';
import { cn } from '@/lib/utils';

/** One row: a voice, "no voice" (id ''), or a saved voice that is not in the account's list (voice null). */
interface VoiceItem {
  id: string;
  voice: VoiceOption | null;
  name: string;
}

type GenderFilter = 'all' | 'female' | 'male';
const GENDER_FILTERS: { value: GenderFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
];

const NO_USERS: Record<string, string[]> = {};
const NO_VOICE_ID = '';

const languageName = (code: string) => LANGUAGES.find((language) => language.code === code)?.label ?? code.toUpperCase();

interface VoiceComboboxProps {
  voices: VoiceOption[];
  voiceId: string | null;
  /** Saved name of the voice, shown when it is not in `voices`. */
  voiceName: string | null;
  onChange: (voice: VoiceOption | null) => void;
  /** Shared sample player, so one sample plays at a time on the page. */
  preview: VoicePreviewPlayer;
  /** Accessible name, such as "Voice for Amani". */
  label: string;
  id?: string;
  disabled?: boolean;
  /** Shows a spinner while the choice is being saved. */
  saving?: boolean;
  emptyLabel?: string;
  /** Lets the person pick "no voice". */
  allowEmpty?: boolean;
  /** Who the voice is for: its best matches are listed first. */
  fit?: VoiceFit & { name: string };
  /** Who else already speaks with each voice, by voice id. */
  usedBy?: Record<string, string[]>;
  /** The language the lines are spoken in ("sw"): voices verified for it get a mark and a filter. */
  languageCode?: string | null;
  size?: 'sm' | 'md';
}

/** A voice picker that shows who each voice is, lets you hear it, and suggests the ones that fit. */
export function VoiceCombobox({
  voices,
  voiceId,
  voiceName,
  onChange,
  preview,
  label,
  id,
  disabled = false,
  saving = false,
  emptyLabel = 'No voice',
  allowEmpty = true,
  fit,
  usedBy = NO_USERS,
  languageCode = null,
  size = 'sm',
}: VoiceComboboxProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [gender, setGender] = useState<GenderFilter>('all');
  const [onlyLanguage, setOnlyLanguage] = useState(false);
  const language = languageCode?.trim() ? languageCode.trim().toLowerCase() : null;
  const languageOnly = onlyLanguage && language !== null;

  const toItem = (voice: VoiceOption): VoiceItem => ({ id: voice.voice_id, voice, name: voice.name });
  const selectedVoice = voices.find((voice) => voice.voice_id === voiceId) ?? null;
  const missingItem: VoiceItem | null = voiceId && !selectedVoice
    ? { id: voiceId, voice: null, name: voiceName ?? 'Voice not in your list' }
    : null;
  const selectedItem = selectedVoice ? toItem(selectedVoice) : missingItem;

  const filtering = query.trim() !== '' || gender !== 'all' || languageOnly;
  const visible = (voice: VoiceOption) => (gender === 'all' || voiceGender(voice) === gender)
    && (!languageOnly || speaksLanguage(voice, language))
    && matchesQuery(voiceSearchText(voice, usedBy[voice.voice_id]), query);
  const suggested = fit ? suggestVoices(voices, { ...fit, languageCode: language }) : [];
  const suggestedIds = new Set(suggested.map((voice) => voice.voice_id));

  const groups: RichComboboxGroup<VoiceItem>[] = [];
  if (allowEmpty && !filtering) groups.push({ id: 'none', items: [{ id: NO_VOICE_ID, voice: null, name: emptyLabel }] });
  if (missingItem && !filtering) groups.push({ id: 'current', label: 'Current voice', items: [missingItem] });
  if (fit) groups.push({ id: 'suggested', label: `Suggested for ${fit.name}`, items: suggested.filter(visible).map(toItem) });
  for (const { source, label: groupLabel } of VOICE_SOURCE_GROUPS) {
    const members = voices.filter((voice) => voiceSource(voice) === source && !suggestedIds.has(voice.voice_id) && visible(voice));
    groups.push({
      id: source,
      label: groupLabel,
      // The voices you made most recently are usually the ones you are looking for.
      items: (source === 'yours' ? newestFirst(members) : members).map(toItem),
    });
  }
  const shown = voices.filter(visible).length;

  const large = size === 'md';
  const spinner = saving ? <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-zinc-400" aria-label="Saving" /> : null;

  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <RichCombobox<VoiceItem>
        id={id}
        className="flex-1"
        groups={groups}
        value={voiceId ?? NO_VOICE_ID}
        selectedItem={selectedItem}
        onChange={(chosen) => onChange(chosen === NO_VOICE_ID ? null : voices.find((voice) => voice.voice_id === chosen) ?? null)}
        label={label}
        valueText={selectedItem?.name ?? emptyLabel}
        listLabel="Voices"
        disabled={disabled}
        search={{ query, onQueryChange: setQuery, placeholder: 'Search name, accent, style or character', label: 'Search voices' }}
        header={(
          <div className="flex items-center gap-1.5 border-b border-zinc-800 px-3 py-2">
            {GENDER_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                tabIndex={-1}
                aria-pressed={gender === filter.value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setGender(filter.value)}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors',
                  gender === filter.value ? 'border-violet-500/50 bg-violet-500/15 text-violet-200' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                )}
              >
                {filter.label}
              </button>
            ))}
            {language && (
              <button
                type="button"
                tabIndex={-1}
                aria-pressed={onlyLanguage}
                title={`Only voices ElevenLabs has verified in ${languageName(language)}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setOnlyLanguage((current) => !current)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors',
                  onlyLanguage ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200' : 'border-zinc-700 text-zinc-400 hover:text-zinc-200',
                )}
              >
                <Languages className="h-3 w-3" aria-hidden />Speaks {languageName(language)}
              </button>
            )}
            <span className="ml-auto text-[11px] tabular-nums text-zinc-400">{filtering ? `${shown} of ${voices.length}` : `${voices.length}`} voices</span>
          </div>
        )}
        emptyText={voices.length === 0 ? 'No voices yet.' : 'No voice matches. Clear the search or the filter.'}
        optionTitle={(item) => item.voice?.description ?? undefined}
        triggerClassName={cn(
          'flex w-full min-w-0 items-center gap-2 border border-zinc-700 bg-zinc-950 text-left text-zinc-200 transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50',
          large ? 'h-10 rounded-lg px-3 text-sm' : 'h-8 rounded-md px-2 text-xs',
        )}
        panelClassName="w-[26rem]"
        placeholder={(
          <>
            <CircleDashed className={cn('shrink-0 text-zinc-500', large ? 'h-5 w-5' : 'h-4 w-4')} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-zinc-400">{emptyLabel}</span>
            {spinner}
          </>
        )}
        renderSelected={(item) => (
          <>
            <VoiceAvatar voice={item.voice} name={item.name} size={large ? 'md' : 'sm'} playing={preview.playingId === item.id} />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold text-zinc-100">{item.name}</span>
              {item.voice && voiceTags(item.voice).length > 0 && <span className="text-zinc-400"> · {voiceTags(item.voice).slice(0, 3).join(' · ')}</span>}
            </span>
            {spinner}
          </>
        )}
        renderOption={(item, { selected }) => (item.voice
          ? <VoiceRow voice={item.voice} selected={selected} usedBy={usedBy[item.voice.voice_id]} preview={preview} language={language} />
          : <PlainRow item={item} selected={selected} />)}
      />
      <PreviewButton voice={selectedVoice} preview={preview} className={large ? 'h-10 w-10 rounded-lg' : 'h-8 w-8'} />
    </div>
  );
}

function VoiceRow({ voice, selected, usedBy, preview, language }: {
  voice: VoiceOption;
  selected: boolean;
  usedBy: string[] | undefined;
  preview: VoicePreviewPlayer;
  language: string | null;
}): JSX.Element {
  const tags = voiceTags(voice);
  const description = voiceDescription(voice);
  return (
    <>
      <VoiceAvatar voice={voice} name={voice.name} playing={preview.playingId === voice.voice_id} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn('truncate text-sm font-semibold', selected ? 'text-violet-200' : 'text-zinc-100')}>{voice.name}</span>
          {voiceSource(voice) === 'yours' && <SourceBadge>{categoryLabel(voice.category)}</SourceBadge>}
          {language && speaksLanguage(voice, language) && (
            <span title={`ElevenLabs has verified this voice in ${languageName(language)}`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded border border-emerald-500/40 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-emerald-300">
              <Check className="h-2.5 w-2.5" aria-hidden />{language}
            </span>
          )}
          {selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-300" aria-hidden />}
        </span>
        {tags.length > 0 && <span className="mt-0.5 block truncate text-[11px] text-zinc-400">{tags.join(' · ')}</span>}
        {description && <span className="mt-0.5 block truncate text-[11px] italic text-zinc-400">{description}</span>}
        {usedBy && usedBy.length > 0 && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-amber-300">
            <Users className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">Used by {usedBy.join(', ')}</span>
          </span>
        )}
      </span>
      {voice.preview_url
        ? <PreviewButton voice={voice} preview={preview} inList className="h-7 w-7" />
        : <span className="shrink-0 text-[10px] text-zinc-400">No sample</span>}
    </>
  );
}

/** "No voice", or a saved voice the account no longer lists. */
function PlainRow({ item, selected }: { item: VoiceItem; selected: boolean }): JSX.Element {
  const missing = item.id !== NO_VOICE_ID;
  return (
    <>
      {missing
        ? <VoiceAvatar voice={null} name={item.name} />
        : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-zinc-600"><CircleDashed className="h-3.5 w-3.5 text-zinc-500" aria-hidden /></span>}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm', missing ? 'font-semibold text-zinc-100' : 'text-zinc-300')}>{item.name}</span>
        {missing && <span className="mt-0.5 block truncate text-[11px] text-zinc-400">Saved earlier; not in this account&apos;s voices any more</span>}
      </span>
      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-300" aria-hidden />}
    </>
  );
}

function SourceBadge({ children }: { children: ReactNode }): JSX.Element {
  return <span className="shrink-0 rounded border border-zinc-700 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-zinc-400">{children}</span>;
}

function PreviewButton({ voice, preview, inList = false, className }: {
  voice: VoiceOption | null;
  preview: VoicePreviewPlayer;
  /** Inside a list row: kept out of the tab order and does not pick the row. */
  inList?: boolean;
  className?: string;
}): JSX.Element {
  const playing = voice !== null && preview.playingId === voice.voice_id;
  const title = !voice ? 'Choose a voice to hear it'
    : !voice.preview_url ? `${voice.name} has no sample to play`
      : playing ? `Stop the sample of ${voice.name}` : `Play a sample of ${voice.name}`;
  return (
    <button
      type="button"
      tabIndex={inList ? -1 : undefined}
      disabled={!voice?.preview_url}
      title={title}
      aria-label={title}
      onMouseDown={inList ? (event) => event.preventDefault() : undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (voice) preview.toggle(voice);
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border transition-colors disabled:opacity-40',
        playing ? 'border-violet-500/50 bg-violet-500/15 text-violet-200' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-100',
        className,
      )}
    >
      {playing ? <Square className="h-3 w-3" aria-hidden /> : <Play className="h-3 w-3" aria-hidden />}
    </button>
  );
}

const AVATAR_TONES = [
  'bg-sky-500/15 text-sky-300',
  'bg-violet-500/15 text-violet-300',
  'bg-emerald-500/15 text-emerald-300',
  'bg-amber-500/15 text-amber-300',
  'bg-rose-500/15 text-rose-300',
  'bg-teal-500/15 text-teal-300',
  'bg-indigo-500/15 text-indigo-300',
  'bg-fuchsia-500/15 text-fuchsia-300',
];

const CATEGORY_ICONS: Record<string, typeof Copy> = {
  cloned: Copy,
  generated: Sparkles,
  professional: BadgeCheck,
  gemini: Gem,
};

function hashText(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return Math.abs(hash);
}

/** "Rachel" → "Ra", "Mama Wanjiru" → "MW". */
export function voiceInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  const word = parts[0] ?? '?';
  return word.slice(0, 1).toUpperCase() + word.slice(1, 2).toLowerCase();
}

/** A voice's picture: its initials on a colour that stays the same for the voice, and a mark for how it was made. */
export function VoiceAvatar({ voice, name, size = 'md', playing = false }: {
  voice: VoiceOption | null;
  name: string;
  size?: 'sm' | 'md';
  playing?: boolean;
}): JSX.Element {
  const Mark = voice ? CATEGORY_ICONS[voice.category ?? ''] : undefined;
  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-1 ring-inset',
        size === 'sm' ? 'h-5 w-5 text-[9px]' : 'h-8 w-8 text-[11px]',
        voice ? AVATAR_TONES[hashText(voice.voice_id) % AVATAR_TONES.length] : 'bg-zinc-800 text-zinc-400',
        playing ? 'animate-pulse ring-violet-400' : 'ring-white/10',
      )}
    >
      {voiceInitials(name)}
      {Mark && size === 'md' && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-zinc-950 bg-zinc-800 text-zinc-300">
          <Mark className="h-2 w-2" />
        </span>
      )}
    </span>
  );
}
