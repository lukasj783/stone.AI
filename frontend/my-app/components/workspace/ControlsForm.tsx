"use client";
import React from 'react';
import { ChevronDown, Image as ImageIcon, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The building blocks of a tool's controls form: one container holding every
 * input as a small label over a flat 36px field, with the run button pinned in
 * its footer. Shared by the Image tools so they all read the same way.
 */

export const FIELD_LABEL = 'block text-xs font-medium text-zinc-400';
export const FIELD_BOX = 'rounded-lg border border-zinc-800 bg-zinc-900 transition-colors';

/** The single container. `footer` stays pinned to the bottom of the screen while the fields scroll. */
export function ControlsCard({
  children,
  footer,
  className,
}: {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('self-start rounded-2xl border border-zinc-800 bg-zinc-950', className)}>
      <div className="space-y-4 p-3">{children}</div>
      {footer && (
        <div className="sticky bottom-0 z-10 space-y-2 rounded-b-2xl border-t border-zinc-800 bg-zinc-950 p-3 shadow-[0_-12px_16px_-12px_rgba(0,0,0,0.9)]">
          {footer}
        </div>
      )}
    </div>
  );
}

/**
 * The same form as a full-height side panel (the image editor's right rail):
 * a title bar, the fields scrolling in the middle, and `footer` fixed at the bottom.
 */
export function ControlsSidebar({
  title,
  icon,
  aside,
  children,
  footer,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950 text-zinc-300">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          {icon}
          {title}
        </h2>
        {aside && <span className="text-xs text-zinc-500">{aside}</span>}
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3">{children}</div>
      {footer && <div className="shrink-0 space-y-2 border-t border-zinc-800 p-3">{footer}</div>}
    </aside>
  );
}

/** A labelled field. Give `htmlFor` for a single input, or `id` to label a group with aria-labelledby. */
export function Field({
  label,
  htmlFor,
  id,
  aside,
  children,
  className,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  id?: string;
  /** Shown at the right end of the label row, e.g. the current value of a slider. */
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const LabelTag = htmlFor ? 'label' : 'span';
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <LabelTag id={id} htmlFor={htmlFor} className={FIELD_LABEL}>
          {label}
        </LabelTag>
        {aside && <span className="text-xs font-medium tabular-nums text-zinc-300">{aside}</span>}
      </div>
      {children}
    </div>
  );
}

/** A thin rule that opens a new group of fields (settings after the prompt, for example). */
export function FieldGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('space-y-3 border-t border-zinc-800/80 pt-3', className)}>{children}</div>;
}

export function SelectField({
  id,
  value,
  onChange,
  options,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[] | readonly { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cn(FIELD_BOX, 'h-9 w-full cursor-pointer appearance-none pl-3 pr-8 text-sm text-zinc-300 focus:border-zinc-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50')}
      >
        {options.map((option) => {
          const { value: v, label } = typeof option === 'string' ? { value: option, label: option } : option;
          return (
            <option key={v} value={v}>
              {label}
            </option>
          );
        })}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
    </div>
  );
}

/** A one-of-many switch drawn as one field with a highlighted segment. */
export function Segmented<T extends string>({
  labelledBy,
  options,
  value,
  onChange,
  disabled,
}: {
  labelledBy: string;
  options: readonly T[] | readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className={cn(FIELD_BOX, 'grid h-9 auto-cols-fr grid-flow-col p-0.5', disabled && 'opacity-50')}
    >
      {options.map((option) => {
        const { value: v, label } = typeof option === 'string' ? { value: option, label: option } : option;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            disabled={disabled}
            onClick={() => onChange(v)}
            className={cn(
              'rounded-md text-xs font-bold transition-colors disabled:cursor-not-allowed',
              value === v ? 'bg-zinc-700 text-white' : 'text-zinc-500 hover:text-zinc-300'
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function Stepper({
  labelledBy,
  value,
  min,
  max,
  onChange,
}: {
  labelledBy: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const stepClass =
    'flex h-full w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white disabled:pointer-events-none disabled:opacity-30';
  return (
    <div role="group" aria-labelledby={labelledBy} className={cn(FIELD_BOX, 'flex h-9 items-center justify-between p-0.5')}>
      <button type="button" aria-label="Decrease" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className={stepClass}>
        <Minus size={14} />
      </button>
      <output aria-live="polite" className="text-sm font-semibold tabular-nums text-white">
        {value}
      </output>
      <button type="button" aria-label="Increase" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={stepClass}>
        <Plus size={14} />
      </button>
    </div>
  );
}

/** A slider in a field row, its value shown at the end of the label. */
export function SliderField({
  id,
  label,
  value,
  display,
  min,
  max,
  step = 1,
  onChange,
  accentClass = 'accent-purple-500',
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  display?: React.ReactNode;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  accentClass?: string;
  disabled?: boolean;
}) {
  return (
    <Field label={label} htmlFor={id} aside={display ?? value}>
      {/* h-9 keeps the slider level with the 36px fields beside it */}
      <div className="flex h-9 items-center">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className={cn('block w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50', accentClass)}
        />
      </div>
    </Field>
  );
}

/** The duration slider's full range, in seconds. */
export const DURATION_MIN = 0;
export const DURATION_MAX = 30;

/** Whether the model takes this duration: from `minAccepted` (1s unless given) to `maxAccepted`. */
export function isDurationAccepted(seconds: number, maxAccepted: number, minAccepted = 1): boolean {
  return seconds >= minAccepted && seconds <= maxAccepted;
}

/**
 * A 0–30s duration slider, running further when the model takes longer clips. When the
 * value is outside what the model takes (`minAccepted` to `maxAccepted`), it says so
 * under the slider; the page keeps its run button disabled with isDurationAccepted.
 */
export function DurationSlider({
  id,
  value,
  onChange,
  maxAccepted,
  minAccepted = 1,
  accentClass,
}: {
  id: string;
  value: number;
  onChange: (seconds: number) => void;
  maxAccepted: number;
  minAccepted?: number;
  accentClass?: string;
}) {
  const accepted = isDurationAccepted(value, maxAccepted, minAccepted);
  const rangeMax = Math.max(DURATION_MAX, maxAccepted);
  return (
    <div className="space-y-1">
      <SliderField
        id={id}
        label="Duration"
        value={value}
        display={`${value}s`}
        min={DURATION_MIN}
        max={rangeMax}
        onChange={onChange}
        accentClass={accentClass}
      />
      <div className="flex justify-between text-[10px] tabular-nums text-zinc-600" aria-hidden>
        <span>{DURATION_MIN}s</span>
        <span>{rangeMax}s</span>
      </div>
      {!accepted && (
        <p role="alert" className="text-[11px] font-medium text-amber-400">
          {value < minAccepted
            ? `Pick at least ${minAccepted} second${minAccepted === 1 ? '' : 's'}.`
            : `This tool takes up to ${maxAccepted} seconds.`}
        </p>
      )}
    </div>
  );
}

/** A labelled on/off row. */
export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3', disabled && 'opacity-50')}>
      <div className="min-w-0">
        <span className="block text-xs font-medium text-zinc-300">{label}</span>
        {description && <span className="block text-[11px] leading-snug text-zinc-500">{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed',
          checked ? 'bg-blue-600' : 'bg-zinc-800'
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0 bg-zinc-400'
          )}
        />
      </button>
    </div>
  );
}

/** The chosen model as one compact row; clicking it opens the model picker. */
export function ModelRow({
  name,
  creator,
  provider,
  thumbnail,
  badge,
  onClick,
}: {
  name: string;
  creator?: string;
  provider?: string;
  /** Tailwind gradient stops for the thumbnail, e.g. "from-blue-900 to-purple-900". */
  thumbnail?: string;
  badge?: React.ReactNode;
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={cn(FIELD_BOX, 'flex w-full items-center gap-2.5 p-1.5 pr-2.5 text-left', onClick && 'hover:border-zinc-700')}
    >
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-linear-to-br', thumbnail ?? 'from-zinc-700 to-zinc-800')}>
        <ImageIcon size={14} className="text-white/60" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">{name}</span>
        {creator && <span className="block truncate text-[11px] text-zinc-500">{creator}</span>}
      </span>
      {badge}
      {provider && (
        <span
          className={cn(
            'shrink-0 rounded-sm px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider',
            provider === 'wavespeed' ? 'bg-cyan-900/50 text-cyan-400' : 'bg-purple-900/50 text-purple-400'
          )}
        >
          {provider}
        </span>
      )}
      {onClick && <ChevronDown size={14} className="shrink-0 text-zinc-500" aria-hidden />}
    </Tag>
  );
}

/** The run button for the footer. */
export function RunButton({
  children,
  onClick,
  disabled,
  ready,
  className,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** When false the button looks inactive (nothing to run yet) but stays clickable unless `disabled`. */
  ready: boolean;
  /** Colour classes for the ready state; defaults to the purple gradient. */
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-bold transition-all disabled:cursor-not-allowed',
        ready
          ? className ?? 'bg-linear-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-500/20 hover:from-purple-500 hover:to-indigo-500'
          : 'cursor-not-allowed bg-zinc-800 text-zinc-600'
      )}
    >
      {children}
    </button>
  );
}
