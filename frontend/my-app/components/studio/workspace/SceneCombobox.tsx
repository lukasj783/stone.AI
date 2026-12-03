"use client";

import type { JSX, ReactNode } from 'react';
import { RichCombobox } from '@/components/ui/RichCombobox';

interface SceneComboboxProps<T extends { id: string }> {
  items: T[];
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
  /** Shown on the trigger while it is disabled. */
  disabledTitle?: string;
  /** Left and right text above the list, such as "12 scenes" and "8 of 12 done". */
  summary: [ReactNode, ReactNode];
  /** The trigger's contents for the selected scene. */
  renderSelected: (item: T) => ReactNode;
  /** One row's contents. */
  renderOption: (item: T, state: { selected: boolean }) => ReactNode;
  optionTitle?: (item: T) => string | undefined;
}

/** The scene picker shared by the Storyboard and Voices pages: a button that opens a rich list of scenes. */
export function SceneCombobox<T extends { id: string }>({
  items,
  value,
  onChange,
  disabled = false,
  disabledTitle,
  summary,
  renderSelected,
  renderOption,
  optionTitle,
}: SceneComboboxProps<T>): JSX.Element {
  return (
    <RichCombobox
      groups={[{ id: 'scenes', items }]}
      value={value}
      onChange={onChange}
      // An unknown value shows the first scene, as the pages pick one as soon as scenes load.
      selectedItem={items.find((item) => item.id === value) ?? items[0] ?? null}
      label="Scene"
      listLabel="Scenes"
      placeholder={<span className="text-base font-bold text-zinc-400">Select a scene</span>}
      disabled={disabled}
      disabledTitle={disabledTitle}
      header={(
        <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
          <span>{summary[0]}</span>
          <span>{summary[1]}</span>
        </div>
      )}
      renderSelected={renderSelected}
      renderOption={renderOption}
      optionTitle={optionTitle}
      panelClassName="w-[34rem]"
    />
  );
}

const sceneNumberText = (number: number) => String(number).padStart(2, '0');

/** The zero-padded scene number used by both pickers ("03"). */
export function SceneNumber({ number, inTrigger = false }: { number: number; inTrigger?: boolean }): JSX.Element {
  return inTrigger ? (
    <span className="shrink-0 rounded-md bg-zinc-800 px-1.5 py-0.5 font-mono text-xs font-bold text-zinc-300">{sceneNumberText(number)}</span>
  ) : (
    <span className="w-6 shrink-0 text-right font-mono text-xs font-bold text-zinc-500">{sceneNumberText(number)}</span>
  );
}

/** A small rounded status badge, as used in the scene pickers. */
export function SceneBadge({ tone, icon, children }: {
  tone: 'sky' | 'violet' | 'emerald' | 'amber' | 'red' | 'zinc';
  icon: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const tones = {
    sky: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
    violet: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
    emerald: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    amber: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    red: 'border-red-500/35 bg-red-500/10 text-red-300',
    zinc: 'border-zinc-700 bg-zinc-800/60 text-zinc-400',
  };
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tones[tone]}`}>
      {icon}
      {children}
    </span>
  );
}
