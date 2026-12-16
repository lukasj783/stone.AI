"use client";

import { cn } from '@/lib/utils';

interface EditableTextProps {
  label: string;
  hideLabel?: boolean;
  value: string;
  rows: number;
  disabled: boolean;
  placeholder?: string;
  /** Lets the text be emptied; otherwise it goes back to what it was. */
  canBeEmpty?: boolean;
  onSave: (value: string) => void;
}

/** A text that saves when it is left. */
export function EditableText({ label, hideLabel = false, value, rows, disabled, placeholder, canBeEmpty = false, onSave }: EditableTextProps) {
  return (
    <label className="block text-xs font-medium text-zinc-400">
      <span className={hideLabel ? 'sr-only' : undefined}>{label}</span>
      <textarea
        key={value}
        defaultValue={value}
        rows={rows}
        maxLength={2000}
        readOnly={disabled}
        placeholder={placeholder}
        onBlur={(event) => {
          const text = event.target.value.trim();
          if (!text && !canBeEmpty) event.target.value = value;
          else if (text !== value) onSave(text);
        }}
        className={cn('w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm font-normal leading-6 text-zinc-200 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none', !hideLabel && 'mt-1')}
      />
    </label>
  );
}
