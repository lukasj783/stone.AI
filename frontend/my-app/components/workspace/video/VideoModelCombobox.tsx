"use client";

import { useId } from 'react';
import type { ComponentType, JSX, SVGProps } from 'react';
import { Check, Clock, Cpu, Hourglass, Monitor, Volume2 } from 'lucide-react';
import { ByteDanceLogo, GoogleLogo, WaveSpeedLogo } from '@/components/brand/BrandLogos';
import { AlibabaLogo, KlingLogo } from '@/components/brand/VideoMakerLogos';
import { RichCombobox, type RichComboboxGroup } from '@/components/ui/RichCombobox';
import { cn } from '@/lib/utils';

/** Every model runs through the WaveSpeed API; none is called directly from its maker. */
const PROVIDER = 'WaveSpeed';

/** The longest clip a model takes, in seconds, unless its entry gives its own. */
const MAX_SECONDS = 30;

/** The fields of a video page's model entry that the picker shows. */
export interface VideoModelEntry {
  id: string;
  name: string;
  description: string;
  /** A short badge after the name, such as NEW or BETA. */
  tag?: string;
  capabilities: {
    /** Has an on/off audio switch. */
    audio?: boolean;
    /** Always renders audio. */
    nativeAudio?: boolean;
    resolution?: boolean;
    resolutions?: readonly string[];
    /** Shortest clip in seconds, when the model's docs give one. */
    minDuration?: number;
    /** Longest clip in seconds; 30 unless given. */
    maxDuration?: number;
    /** The one resolution the model renders, when it offers no choice: "1080p". */
    fixedResolution?: string;
  };
}

/** The company that made a model. It does not serve it: WaveSpeed does. */
interface Maker {
  name: string;
  Logo: ComponentType<SVGProps<SVGSVGElement>>;
}

/** WaveSpeed model ids start with the maker: "kwaivgi/kling-v4.0/image-to-video". */
const MAKERS: Record<string, Maker> = {
  bytedance: { name: 'ByteDance', Logo: ByteDanceLogo },
  kwaivgi: { name: 'Kuaishou', Logo: KlingLogo },
  alibaba: { name: 'Alibaba', Logo: AlibabaLogo },
  google: { name: 'Google', Logo: GoogleLogo },
  // No Sand AI logo is bundled; a plain hourglass stands in for it.
  'sand-ai': { name: 'Sand AI', Logo: Hourglass },
};

function makerOf(model: VideoModelEntry): Maker {
  return MAKERS[model.id.split('/')[0]?.toLowerCase() ?? ''] ?? { name: 'Other', Logo: Cpu };
}

/** The highest resolution the model renders, when it offers a choice or names its one: "4K", "1080p". */
function topResolution(model: VideoModelEntry): string | null {
  const { resolution, resolutions, fixedResolution } = model.capabilities;
  if (!resolution) return fixedResolution ?? null;
  const top = (resolutions ?? ['720p', '1080p']).at(-1) ?? '1080p';
  return top === '4k' ? '4K' : top;
}

function MakerTile({ model, size = 'md' }: { model: VideoModelEntry; size?: 'sm' | 'md' }): JSX.Element {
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

/** Length, resolution and audio, as a dot-separated line. */
function ModelFacts({ model }: { model: VideoModelEntry }): JSX.Element {
  const { audio, nativeAudio, minDuration, maxDuration = MAX_SECONDS } = model.capabilities;
  const resolution = topResolution(model);
  return (
    <>
      <span className="shrink-0">By {makerOf(model).name}</span>
      {minDuration !== undefined && <>
        <span aria-hidden>·</span>
        <Clock className="h-3 w-3 shrink-0" aria-hidden />
        <span className="shrink-0">{minDuration}–{maxDuration}s</span>
      </>}
      {resolution && <>
        <span aria-hidden>·</span>
        <Monitor className="h-3 w-3 shrink-0" aria-hidden />
        <span className="shrink-0">{model.capabilities.resolution ? `up to ${resolution}` : resolution}</span>
      </>}
      {(audio || nativeAudio) && <>
        <span aria-hidden>·</span>
        <Volume2 className="h-3 w-3 shrink-0" aria-hidden />
        <span className="shrink-0" title={nativeAudio ? 'Always renders audio' : 'Audio can be turned on'}>audio</span>
      </>}
    </>
  );
}

interface VideoModelComboboxProps<T extends VideoModelEntry> {
  models: readonly T[];
  value: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
  label?: string;
}

/**
 * Choose a WaveSpeed video model: grouped by the company that made it, with its logo,
 * length, top resolution and audio. Looks like the storyboard's image model picker.
 */
export function VideoModelCombobox<T extends VideoModelEntry>({
  models,
  value,
  onChange,
  disabled = false,
  label = 'Video model',
}: VideoModelComboboxProps<T>): JSX.Element {
  const triggerId = useId();
  const selected = models.find((model) => model.id === value) ?? null;

  // One group per maker, in the order the page lists its models.
  const groups: RichComboboxGroup<T>[] = Array.from(new Set(models.map((model) => makerOf(model).name))).map((name) => {
    const members = models.filter((model) => makerOf(model).name === name);
    const { Logo } = makerOf(members[0]);
    return {
      id: name,
      label: <span className="inline-flex items-center gap-1.5"><Logo className="h-3 w-3 text-zinc-200" />{name} models</span>,
      items: members,
    };
  });

  return <div className="flex min-w-0 flex-col gap-1 items-stretch">
    <div className="flex min-w-0 flex-col items-stretch gap-2 text-[11px] text-zinc-400">
      <label htmlFor={triggerId} className="flex items-center gap-2 whitespace-nowrap"><Cpu className="h-3.5 w-3.5 text-violet-400" aria-hidden />{label}</label>
      <RichCombobox<T>
        id={triggerId}
        className="w-full"
        groups={groups}
        value={value}
        selectedItem={selected}
        onChange={onChange}
        label={`${label} (${PROVIDER})`}
        valueText={selected ? `${selected.name}, made by ${makerOf(selected).name}, run on ${PROVIDER}` : undefined}
        listLabel="Video models"
        disabled={disabled || models.length === 0}
        panelAlign="start"
        panelClassName="w-[24rem]"
        triggerClassName="flex w-full min-w-0 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 py-1 pl-1 pr-2 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
        placeholder={<span className="flex min-w-0 flex-1 items-center gap-2 py-0.5 pl-1 text-[11px] font-semibold text-zinc-400">Choose a model</span>}
        header={(
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <WaveSpeedLogo className="h-3.5 w-3.5 text-zinc-100" />
              Provider: <span className="font-semibold text-zinc-100">{PROVIDER}</span>
            </span>
            <span>{models.length} models from {groups.length} makers</span>
          </div>
        )}
        optionTitle={(model) => `${model.id}\n${model.description}`}
        renderSelected={(model) => (
          <>
            <MakerTile model={model} size="sm" />
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-100">{model.name}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-zinc-400" title={`Runs on the ${PROVIDER} API`}>
              <WaveSpeedLogo className="h-3 w-3" aria-hidden />{PROVIDER}
            </span>
          </>
        )}
        renderOption={(model, { selected: isSelected }) => (
          <>
            <MakerTile model={model} />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className={cn('truncate text-sm font-semibold', isSelected ? 'text-violet-200' : 'text-zinc-100')}>{model.name}</span>
                {model.tag && (
                  <span className="shrink-0 rounded border border-zinc-700 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-zinc-300">
                    {model.tag}
                  </span>
                )}
              </span>
              <span className="mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-[11px] text-zinc-400">
                <ModelFacts model={model} />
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
        )}
      />
    </div>
    {selected && <p className="max-w-md text-[10px] leading-4 text-zinc-500">{selected.description}</p>}
  </div>;
}
