"use client";

import { useEffect, useId, useState } from 'react';
import type { ComponentType, JSX, SVGProps } from 'react';
import { AlertTriangle, Check, Cpu, Images, Star } from 'lucide-react';
import { listStoryboardModels } from '@/lib/api/image-generation';
import { StoryboardModelOption } from '@/lib/types/image-generation';
import { ByteDanceLogo, GoogleLogo, OpenAILogo, WaveSpeedLogo } from '@/components/brand/BrandLogos';
import { RichCombobox, type RichComboboxGroup } from '@/components/ui/RichCombobox';
import { cn } from '@/lib/utils';

export const DEFAULT_STORYBOARD_MODEL = 'google/nano-banana-2/edit';

/** Every model runs through the WaveSpeed API; none is called directly from its maker. */
const PROVIDER = 'WaveSpeed';

/** The company that made a model. It does not serve it: WaveSpeed does. */
interface Maker {
  name: string;
  Logo: ComponentType<SVGProps<SVGSVGElement>>;
}

/** WaveSpeed model ids start with the maker: "google/nano-banana-2/edit". */
const MAKERS: Record<string, Maker> = {
  google: { name: 'Google', Logo: GoogleLogo },
  openai: { name: 'OpenAI', Logo: OpenAILogo },
  bytedance: { name: 'ByteDance', Logo: ByteDanceLogo },
};

function makerOf(model: StoryboardModelOption): Maker {
  const known = MAKERS[model.id.split('/')[0]?.toLowerCase() ?? ''];
  return known ?? { name: model.family.split(' ')[0] || 'Other', Logo: Cpu };
}

/** The model's name without the " Edit" every storyboard model shares. */
const modelName = (model: StoryboardModelOption) => model.label.replace(/\s+Edit$/i, '');

function MakerTile({ model, size = 'md' }: { model: StoryboardModelOption; size?: 'sm' | 'md' }): JSX.Element {
  const { Logo } = makerOf(model);
  return (
    <span aria-hidden className={cn(
      'flex shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white ring-1 ring-inset ring-zinc-700/70',
      size === 'sm' ? 'h-6 w-6 rounded-md' : 'h-9 w-9',
    )}>
      <Logo className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
    </span>
  );
}

interface StoryboardModelPickerProps {
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
  /** Shown before the dropdown, e.g. "Character model". */
  label?: string;
  /** "end" right-aligns (storyboard toolbar); "start" stacks under a form label. */
  align?: 'start' | 'end';
}

/**
 * Choose a WaveSpeed image-edit model. Storyboard frames use it to render each shot from its
 * character, location and prop references; character sheets use the same list.
 */
export function StoryboardModelPicker({ value, onChange, disabled = false, label = 'Storyboard model', align = 'end' }: StoryboardModelPickerProps) {
  const [models, setModels] = useState<StoryboardModelOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const triggerId = useId();

  useEffect(() => {
    let active = true;
    listStoryboardModels()
      .then((loaded) => { if (active) { setModels(loaded); setLoadError(null); } })
      .catch((reason) => { if (active) setLoadError(reason instanceof Error ? reason.message : 'Could not load models.'); });
    return () => { active = false; };
  }, []);

  // A remembered choice that the server no longer offers falls back to the default.
  useEffect(() => {
    if (models.length && !models.some((model) => model.id === value)) {
      onChange(models.find((model) => model.is_default)?.id ?? models[0].id);
    }
  }, [models, value, onChange]);

  const selected = models.find((model) => model.id === value) ?? null;
  // One group per model maker, in the order the server lists them.
  const groups: RichComboboxGroup<StoryboardModelOption>[] = Array.from(new Set(models.map((model) => makerOf(model).name))).map((name) => {
    const members = models.filter((model) => makerOf(model).name === name);
    const { Logo } = makerOf(members[0]);
    return {
      id: name,
      label: <span className="inline-flex items-center gap-1.5"><Logo className="h-3 w-3 text-zinc-200" />{name} models</span>,
      items: members,
    };
  });

  const start = align === 'start';
  return <div className={cn('flex min-w-0 flex-col gap-1', start ? 'items-stretch' : 'items-end')}>
    <div className={cn('flex min-w-0 gap-2 text-[11px] text-zinc-400', start ? 'flex-col items-stretch' : 'items-center')}>
      <label htmlFor={triggerId} className="flex items-center gap-2 whitespace-nowrap"><Cpu className="h-3.5 w-3.5 text-violet-400" aria-hidden />{label}</label>
      <RichCombobox<StoryboardModelOption>
        id={triggerId}
        className={start ? 'w-full' : 'max-w-72'}
        groups={groups}
        value={value}
        selectedItem={selected}
        onChange={onChange}
        label={`${label} (${PROVIDER})`}
        valueText={selected ? `${modelName(selected)}, made by ${makerOf(selected).name}, run on ${PROVIDER}` : undefined}
        listLabel="Image models"
        disabled={disabled || models.length === 0}
        panelAlign={start ? 'start' : 'end'}
        panelClassName="w-[24rem]"
        triggerClassName={cn(
          'flex min-w-0 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 py-1 pl-1 pr-2 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50',
          start ? 'w-full' : 'max-w-72',
        )}
        placeholder={(
          <span className="flex min-w-0 flex-1 items-center gap-2 py-0.5 pl-1 text-[11px] font-semibold text-zinc-400">
            {loadError ? `Default model (${PROVIDER})` : 'Loading models...'}
          </span>
        )}
        header={(
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <WaveSpeedLogo className="h-3.5 w-3.5 text-zinc-100" />
              Provider: <span className="font-semibold text-zinc-100">{PROVIDER}</span>
            </span>
            <span>{models.length} models from {groups.length} makers</span>
          </div>
        )}
        optionTitle={(model) => [model.id, model.notes].filter(Boolean).join('\n')}
        renderSelected={(model) => (
          <>
            <MakerTile model={model} size="sm" />
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-100">{modelName(model)}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-zinc-400" title={`Runs on the ${PROVIDER} API`}>
              <WaveSpeedLogo className="h-3 w-3" aria-hidden />{PROVIDER}
            </span>
          </>
        )}
        renderOption={(model, { selected: isSelected }) => {
          return (
            <>
              <MakerTile model={model} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={cn('truncate text-sm font-semibold', isSelected ? 'text-violet-200' : 'text-zinc-100')}>{modelName(model)}</span>
                  {model.is_default && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-700 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-zinc-300">
                      <Star className="h-2.5 w-2.5" aria-hidden />Default
                    </span>
                  )}
                  {!model.verified && (
                    <span title="Settings not confirmed against WaveSpeed's docs" className="shrink-0 rounded border border-amber-500/40 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-amber-300">
                      Unverified
                    </span>
                  )}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-zinc-400">
                  <span className="truncate">By {makerOf(model).name}</span>
                  <span aria-hidden>·</span>
                  <Images className="h-3 w-3 shrink-0" aria-hidden />
                  <span className="shrink-0">up to {model.max_images} references</span>
                </span>
              </span>
              {/* The mark for the chosen model: a filled check, not just colour, so it reads without the ring. */}
              <span aria-hidden className={cn(
                'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                isSelected ? 'border-violet-400 bg-violet-500 text-white' : 'border-zinc-700 text-transparent',
              )}>
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            </>
          );
        }}
      />
    </div>
    {selected && !selected.verified && <p className={cn('max-w-md text-[10px] leading-4', start ? 'text-left' : 'text-right')}>
      <span className="inline-flex items-center gap-1 text-amber-300"><AlertTriangle className="h-3 w-3" aria-hidden />Settings not confirmed against WaveSpeed docs</span>
    </p>}
    {loadError && <p className="text-[10px] text-red-300">{loadError}</p>}
  </div>;
}
