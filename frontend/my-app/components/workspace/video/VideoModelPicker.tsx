"use client";
import React, { useId, useState } from 'react';
import { Check, ChevronDown, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD_BOX, FIELD_LABEL } from '@/components/workspace/ControlsForm';

export interface VideoModelChoice<Id extends string = string> {
  id: Id;
  name: string;
  description: string;
  /** Tailwind background class for the model's dot, e.g. "bg-emerald-500". */
  color: string;
  tag?: string;
  tagColor?: string;
  hasAudio?: boolean;
}

/**
 * The chosen video model as one compact row; clicking it opens the full list
 * in place, inside the controls form, rather than in a separate box.
 */
export default function VideoModelPicker<Id extends string>({
  models,
  value,
  onChange,
}: {
  models: readonly VideoModelChoice<Id>[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const selected = models.find((model) => model.id === value) ?? models[0];

  const tagChip = (model: VideoModelChoice<Id>) =>
    model.tag && (
      <span className={cn('rounded px-1 py-0.5 text-[8px] font-black tracking-widest text-white', model.tagColor ?? 'bg-zinc-700')}>
        {model.tag}
      </span>
    );

  return (
    <div className="space-y-1.5">
      <span className={FIELD_LABEL}>Model</span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
        className={cn(FIELD_BOX, 'flex h-11 w-full items-center gap-2.5 px-3 text-left hover:border-zinc-700')}
      >
        <span className={cn('h-2 w-2 shrink-0 rounded-full', selected?.color)} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{selected?.name}</span>
        {selected && tagChip(selected)}
        {selected?.hasAudio && <Volume2 size={12} className="shrink-0 text-blue-400" aria-label="Has audio" />}
        <ChevronDown size={14} className={cn('shrink-0 text-zinc-500 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <ul
          id={listId}
          className={cn(FIELD_BOX, 'max-h-72 divide-y divide-zinc-800/70 overflow-y-auto p-0')}
        >
          {models.map((model) => {
            const isSelected = model.id === value;
            return (
              <li key={model.id}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChange(model.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors',
                    isSelected ? 'bg-zinc-800/80' : 'hover:bg-zinc-800/50'
                  )}
                >
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', model.color)} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className={cn('truncate text-xs font-bold', isSelected ? 'text-white' : 'text-zinc-300')}>{model.name}</span>
                      {tagChip(model)}
                      {model.hasAudio && <Volume2 size={11} className="shrink-0 text-blue-400" aria-label="Has audio" />}
                    </span>
                    <span className="block truncate text-[11px] text-zinc-500">{model.description}</span>
                  </span>
                  {isSelected && <Check size={14} className="mt-0.5 shrink-0 text-blue-400" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
