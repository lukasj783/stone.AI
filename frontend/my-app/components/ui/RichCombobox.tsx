"use client";

import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, ReactNode } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface RichComboboxGroup<T> {
  id: string;
  /** Small header above the group's rows; leave it out for an untitled group. */
  label?: ReactNode;
  items: T[];
}

export interface RichComboboxSearch {
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  /** Accessible name of the search field. */
  label: string;
}

interface RichComboboxProps<T extends { id: string }> {
  groups: RichComboboxGroup<T>[];
  value: string | null;
  onChange: (id: string) => void;
  /** Accessible name of the trigger, such as "Scene" or "Voice for Amani". */
  label: string;
  /** Read after the label, so screen readers hear the current choice ("Voice for Amani: Rachel"). */
  valueText?: string;
  /** Accessible name of the list. */
  listLabel: string;
  /** Trigger contents when nothing is chosen. */
  placeholder: ReactNode;
  /** The chosen item, when the caller knows it better than the (possibly filtered) groups do. */
  selectedItem?: T | null;
  disabled?: boolean;
  /** Shown on the trigger while it is disabled. */
  disabledTitle?: string;
  id?: string;
  /** Shown between the search field and the list: a summary, filters... */
  header?: ReactNode;
  /** Adds a search field to the open list. The caller filters `groups` by the query. */
  search?: RichComboboxSearch;
  /** Shown when no group has any item. */
  emptyText?: ReactNode;
  renderSelected: (item: T) => ReactNode;
  renderOption: (item: T, state: { selected: boolean }) => ReactNode;
  optionTitle?: (item: T) => string | undefined;
  className?: string;
  triggerClassName?: string;
  /** Width of the open list, such as "w-[34rem]". */
  panelClassName?: string;
  /** Which edge of the trigger the open list lines up with; "end" for pickers on the right of a toolbar. */
  panelAlign?: 'start' | 'end';
}

const LIST_MAX_HEIGHT = 416;
const PANEL_CHROME = 120;

/**
 * A button that opens a rich list (pictures, badges, several lines per row), with the listbox keyboard
 * behaviour: arrows, Home/End, Enter/Space, Escape, Tab. With `search`, focus moves to a search field and
 * typing on the closed trigger starts a search.
 */
export function RichCombobox<T extends { id: string }>({
  groups,
  value,
  onChange,
  label,
  valueText,
  listLabel,
  placeholder,
  selectedItem,
  disabled = false,
  disabledTitle,
  id,
  header,
  search,
  emptyText,
  renderSelected,
  renderOption,
  optionTitle,
  className,
  triggerClassName,
  panelClassName = 'w-[34rem]',
  panelAlign = 'start',
}: RichComboboxProps<T>): JSX.Element {
  const [openRequested, setOpen] = useState(false);
  // The list is never shown while the picker is locked (for example while it saves).
  const open = openRequested && !disabled;
  const [highlighted, setHighlighted] = useState(0);
  const [placement, setPlacement] = useState<{ above: boolean; maxHeight: number }>({ above: false, maxHeight: LIST_MAX_HEIGHT });
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const spacePickedRef = useRef(false);
  const listId = useId();

  const flat = groups.flatMap((group) => group.items);
  const last = flat.length - 1;
  const active = Math.min(highlighted, Math.max(0, last));
  const selected = selectedItem !== undefined ? selectedItem : flat.find((item) => item.id === value) ?? null;
  const optionId = (index: number) => `${listId}-option-${index}`;
  const activeId = open && flat.length > 0 ? optionId(active) : undefined;

  const close = () => {
    setOpen(false);
    search?.onQueryChange('');
  };

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      search?.onQueryChange('');
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, [open, search]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  // The search field takes focus when the list opens, with the caret after anything already typed.
  useEffect(() => {
    if (!open || !searchRef.current) return;
    const field = searchRef.current;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [open]);

  const openList = (initialQuery = '') => {
    if (disabled || (!search && flat.length === 0)) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const below = window.innerHeight - rect.bottom;
      const above = below < 360 && rect.top > below;
      const room = (above ? rect.top : below) - PANEL_CHROME - (search ? 44 : 0);
      setPlacement({ above, maxHeight: Math.max(160, Math.min(LIST_MAX_HEIGHT, room)) });
    }
    const selectedIndex = flat.findIndex((item) => item.id === value);
    setHighlighted(initialQuery || selectedIndex < 0 ? 0 : selectedIndex);
    if (initialQuery) search?.onQueryChange(initialQuery);
    setOpen(true);
  };

  const choose = (index: number) => {
    const item = flat[index];
    if (!item) return;
    close();
    triggerRef.current?.focus();
    if (item.id !== value) onChange(item.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    const inSearch = event.target === searchRef.current;
    if (!open) {
      // Enter and Space open the list through the button's own click.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openList();
      } else if (search && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        openList(event.key);
      }
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setHighlighted(Math.min(last, active + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setHighlighted(Math.max(0, active - 1));
        break;
      case 'Home':
      case 'End':
        if (inSearch) return; // they move the caret in the search field
        event.preventDefault();
        setHighlighted(event.key === 'Home' ? 0 : last);
        break;
      case 'Enter':
        event.preventDefault();
        choose(active);
        break;
      case ' ':
        if (inSearch) return; // a space in the search text
        event.preventDefault();
        spacePickedRef.current = true;
        choose(active);
        break;
      case 'Escape':
        event.preventDefault();
        // The first Escape clears a search; the next one closes the list.
        if (inSearch && search?.query) {
          search.onQueryChange('');
          setHighlighted(0);
        } else {
          close();
          triggerRef.current?.focus();
        }
        break;
      case 'Tab':
        close();
        break;
    }
  };

  // Each group's first row number in the flat list, which the keyboard moves through.
  const sections = groups.filter((group) => group.items.length > 0).reduce<{ group: RichComboboxGroup<T>; start: number }[]>(
    (done, group) => {
      const previous = done[done.length - 1];
      return [...done, { group, start: previous ? previous.start + previous.group.items.length : 0 }];
    },
    [],
  );

  const renderItem = (item: T, index: number) => {
    const isSelected = item.id === value;
    return (
      <li
        key={item.id}
        id={optionId(index)}
        data-index={index}
        role="option"
        aria-selected={isSelected}
        title={optionTitle?.(item)}
        onMouseEnter={() => setHighlighted(index)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(index)}
        className={cn(
          'flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors',
          index === active && 'bg-zinc-800/80',
          isSelected && 'ring-1 ring-inset ring-violet-500/50',
        )}
      >
        {renderOption(item, { selected: isSelected })}
      </li>
    );
  };

  return (
    <div
      ref={rootRef}
      className={cn('relative min-w-0', className)}
      onKeyDown={handleKeyDown}
      // Space picks the highlighted row on key down; stop the button's key-up click from reopening the list.
      onKeyUp={(event) => {
        if (event.key === ' ' && spacePickedRef.current) {
          spacePickedRef.current = false;
          event.preventDefault();
        }
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        // With a search field, that field is the combobox and this button only opens it.
        role={search ? undefined : 'combobox'}
        aria-label={valueText ? `${label}: ${valueText}` : label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={search ? undefined : activeId}
        disabled={disabled || (!search && flat.length === 0)}
        title={disabled ? disabledTitle : undefined}
        onClick={() => (open ? close() : openList())}
        className={triggerClassName ?? 'flex min-w-0 max-w-full items-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-900/90 py-1.5 pl-2 pr-2.5 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-60'}
      >
        {selected ? renderSelected(selected) : placeholder}
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-zinc-400 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div className={cn(
          'absolute z-40 max-w-[calc(100vw-2rem)]',
          panelAlign === 'end' ? 'right-0' : 'left-0',
          ' overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl shadow-black/60',
          placement.above ? 'bottom-full mb-2' : 'top-full mt-2',
          panelClassName,
        )}>
          {search && (
            <div className="flex items-center gap-2 border-b border-zinc-800 px-3">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden />
              <input
                ref={searchRef}
                type="text"
                role="combobox"
                aria-label={search.label}
                aria-autocomplete="list"
                aria-expanded
                aria-controls={listId}
                aria-activedescendant={activeId}
                value={search.query}
                placeholder={search.placeholder}
                onChange={(event) => { search.onQueryChange(event.target.value); setHighlighted(0); }}
                className="h-10 min-w-0 flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
          )}
          {header}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={listLabel}
            className="scrollbar-visible overflow-y-auto p-1.5"
            style={{ maxHeight: placement.maxHeight }}
          >
            {sections.length === 0 && emptyText && <li role="presentation" className="px-3 py-6 text-center text-xs text-zinc-400">{emptyText}</li>}
            {sections.map(({ group, start }) => (group.label ? (
              <li key={group.id} role="presentation">
                <div id={`${listId}-group-${group.id}`} className="px-2 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400">{group.label}</div>
                <ul role="group" aria-labelledby={`${listId}-group-${group.id}`}>
                  {group.items.map((item, index) => renderItem(item, start + index))}
                </ul>
              </li>
            ) : group.items.map((item, index) => renderItem(item, start + index))))}
          </ul>
        </div>
      )}
    </div>
  );
}
