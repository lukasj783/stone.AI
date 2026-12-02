"use client";

import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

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

/**
 * The scene picker shared by the Storyboard and Voices pages: a button that opens a rich list,
 * with the listbox keyboard behaviour (arrows, Home/End, Enter/Space, Escape, Tab).
 */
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
  const [openRequested, setOpen] = useState(false);
  // The list is never shown while the picker is locked (for example during generation).
  const open = openRequested && !disabled;
  const [highlighted, setHighlighted] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const spacePickedRef = useRef(false);
  const listId = useId();

  const selectedIndex = Math.max(0, items.findIndex((item) => item.id === value));
  const selected = items[selectedIndex] ?? null;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlighted}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, highlighted]);

  const openList = () => {
    if (disabled || items.length === 0) return;
    setHighlighted(selectedIndex);
    setOpen(true);
  };

  const choose = (index: number) => {
    const item = items[index];
    if (!item) return;
    setOpen(false);
    triggerRef.current?.focus();
    if (item.id !== value) onChange(item.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      // Enter and Space open the list through the button's own click.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openList();
      }
      return;
    }
    const last = items.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setHighlighted((index) => Math.min(last, index + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setHighlighted((index) => Math.max(0, index - 1));
        break;
      case 'Home':
        event.preventDefault();
        setHighlighted(0);
        break;
      case 'End':
        event.preventDefault();
        setHighlighted(last);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        spacePickedRef.current = event.key === ' ';
        choose(highlighted);
        break;
      case 'Escape':
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  return (
    <div
      ref={rootRef}
      className="relative min-w-0"
      onKeyDown={handleKeyDown}
      // Space picks the highlighted scene on key down; stop the button's key-up click from reopening the list.
      onKeyUp={(event) => {
        if (event.key === ' ' && spacePickedRef.current) {
          spacePickedRef.current = false;
          event.preventDefault();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label="Scene"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-option-${highlighted}` : undefined}
        disabled={disabled || items.length === 0}
        title={disabled ? disabledTitle : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        className="flex min-w-0 max-w-full items-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-900/90 py-1.5 pl-2 pr-2.5 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {selected ? renderSelected(selected) : <span className="text-base font-bold text-zinc-400">Select a scene</span>}
        <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-2 w-[34rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl shadow-black/60">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-500">
            <span>{summary[0]}</span>
            <span>{summary[1]}</span>
          </div>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Scenes"
            className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5"
            style={{ scrollbarColor: '#3f3f46 transparent', scrollbarWidth: 'thin' }}
          >
            {items.map((item, index) => {
              const isSelected = item.id === value;
              return (
                <li
                  key={item.id}
                  id={`${listId}-option-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={isSelected}
                  title={optionTitle?.(item)}
                  onMouseEnter={() => setHighlighted(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors ${
                    index === highlighted ? 'bg-zinc-800/80' : ''
                  } ${isSelected ? 'ring-1 ring-inset ring-violet-500/50' : ''}`}
                >
                  {renderOption(item, { selected: isSelected })}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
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
