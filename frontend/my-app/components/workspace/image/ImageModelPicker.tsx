"use client";

import { Cpu } from 'lucide-react';
import { groupByMaker, optionLabel, providerName, type ImageModelChoice } from '@/lib/workspace/image-models';

interface ImageModelPickerProps<Id extends string> {
  models: readonly ImageModelChoice<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  disabled?: boolean;
  /** Shown above the dropdown. */
  label?: string;
}

/**
 * Choose the model an image tool runs, in the storyboard model picker's style:
 * one dropdown grouped by maker, with the chosen model's ID and provider under it.
 */
export default function ImageModelPicker<Id extends string>({
  models,
  value,
  onChange,
  disabled = false,
  label = 'Model',
}: ImageModelPickerProps<Id>) {
  const selected = models.find((model) => model.id === value);

  return (
    <div className="flex min-w-0 flex-col items-stretch gap-1">
      <label className="flex flex-col items-stretch gap-2 text-[11px] text-zinc-400">
        <span className="flex items-center gap-2 whitespace-nowrap"><Cpu className="h-3.5 w-3.5 text-violet-400" />{label}</span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value as Id)}
          disabled={disabled || models.length === 0}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] font-semibold text-zinc-200 outline-none focus:border-violet-400 disabled:opacity-50"
        >
          {groupByMaker(models).map((group) => (
            <optgroup key={group.maker} label={group.maker}>
              {group.models.map((model) => (
                <option key={model.id} value={model.id}>{optionLabel(model, models)}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {selected && (
        <p className="text-[10px] leading-4 text-zinc-500">
          <span className="font-mono text-zinc-400">{selected.id}</span> · {providerName(selected.provider)}
        </p>
      )}
    </div>
  );
}
