"use client";

import { useId } from 'react';
import type { ComponentType, JSX, SVGProps } from 'react';
import { Check, Cpu, Images, Server } from 'lucide-react';
import { ByteDanceLogo, GoogleLogo, OpenAILogo, WaveSpeedLogo } from '@/components/brand/BrandLogos';
import { AlibabaLogo } from '@/components/brand/VideoMakerLogos';
import { RichCombobox, type RichComboboxGroup } from '@/components/ui/RichCombobox';
import { cn } from '@/lib/utils';
import {
  groupByMaker,
  optionLabel,
  providerName,
  type ImageModelChoice,
  type ImageProvider,
} from '@/lib/workspace/image-models';

type Logo = ComponentType<SVGProps<SVGSVGElement>>;

/** Logos by maker name. Qwen is Alibaba's model line. Makers without a logo get a chip icon. */
const MAKER_LOGOS: Record<string, Logo> = {
  Google: GoogleLogo,
  OpenAI: OpenAILogo,
  ByteDance: ByteDanceLogo,
  Qwen: AlibabaLogo,
};

/** WaveSpeed has a logo; Replicate is shown with a generic server icon. */
const PROVIDER_LOGOS: Record<ImageProvider, Logo> = {
  wavespeed: WaveSpeedLogo,
  replicate: Server,
};

function MakerTile({ maker, size = 'md' }: { maker: string; size?: 'sm' | 'md' }): JSX.Element {
  const Logo = MAKER_LOGOS[maker] ?? Cpu;
  return (
    <span aria-hidden className={cn(
      'flex shrink-0 items-center justify-center bg-zinc-900 text-white ring-1 ring-inset ring-zinc-700/70',
      size === 'sm' ? 'h-6 w-6 rounded-md' : 'h-9 w-9 rounded-lg',
    )}>
      <Logo className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
    </span>
  );
}

function ProviderMark({ provider }: { provider: ImageProvider }): JSX.Element {
  const Logo = PROVIDER_LOGOS[provider];
  return (
    <span className="inline-flex shrink-0 items-center gap-1" title={`Runs on ${providerName(provider)}`}>
      <Logo className="h-3 w-3" aria-hidden />{providerName(provider)}
    </span>
  );
}

/** Maker, provider and reference-image limit, as a dot-separated line. */
function ModelFacts({ model }: { model: ImageModelChoice }): JSX.Element {
  return (
    <>
      <span className="shrink-0">By {model.maker}</span>
      <span aria-hidden>·</span>
      <ProviderMark provider={model.provider} />
      {model.maxImages !== undefined && <>
        <span aria-hidden>·</span>
        <Images className="h-3 w-3 shrink-0" aria-hidden />
        <span className="shrink-0">up to {model.maxImages} references</span>
      </>}
    </>
  );
}

interface ImageModelPickerProps<Id extends string> {
  models: readonly ImageModelChoice<Id>[];
  value: Id;
  onChange: (id: Id) => void;
  disabled?: boolean;
  /** Shown above the picker. */
  label?: string;
}

/**
 * Choose the model an image tool runs: grouped by the company that made it, with its logo,
 * provider and limits. Looks like the video and storyboard model pickers.
 */
export default function ImageModelPicker<Id extends string>({
  models,
  value,
  onChange,
  disabled = false,
  label = 'Model',
}: ImageModelPickerProps<Id>): JSX.Element {
  const triggerId = useId();
  const selected = models.find((model) => model.id === value) ?? null;
  const providers = Array.from(new Set(models.map((model) => model.provider)));

  const groups: RichComboboxGroup<ImageModelChoice<Id>>[] = groupByMaker(models).map(({ maker, models: members }) => {
    const Logo = MAKER_LOGOS[maker] ?? Cpu;
    return {
      id: maker,
      label: <span className="inline-flex items-center gap-1.5"><Logo className="h-3 w-3 text-zinc-200" />{maker} models</span>,
      items: members,
    };
  });

  return (
    <div className="flex min-w-0 flex-col items-stretch gap-1">
      <div className="flex min-w-0 flex-col items-stretch gap-2 text-[11px] text-zinc-400">
        <label htmlFor={triggerId} className="flex items-center gap-2 whitespace-nowrap">
          <Cpu className="h-3.5 w-3.5 text-violet-400" aria-hidden />{label}
        </label>
        <RichCombobox<ImageModelChoice<Id>>
          id={triggerId}
          className="w-full"
          groups={groups}
          value={value}
          selectedItem={selected}
          onChange={(id) => onChange(id as Id)}
          label={label}
          valueText={selected ? `${optionLabel(selected, models)}, made by ${selected.maker}` : undefined}
          listLabel="Image models"
          disabled={disabled || models.length === 0}
          panelAlign="start"
          panelClassName="w-[24rem]"
          triggerClassName="flex w-full min-w-0 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 py-1 pl-1 pr-2 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          placeholder={<span className="flex min-w-0 flex-1 items-center gap-2 py-0.5 pl-1 text-[11px] font-semibold text-zinc-400">Choose a model</span>}
          header={(
            <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                Provider{providers.length > 1 ? 's' : ''}:
                {providers.map((provider) => (
                  <span key={provider} className="font-semibold text-zinc-100"><ProviderMark provider={provider} /></span>
                ))}
              </span>
              <span>{models.length} models from {groups.length} makers</span>
            </div>
          )}
          optionTitle={(model) => [model.id, model.description].filter(Boolean).join('\n')}
          renderSelected={(model) => (
            <>
              <MakerTile maker={model.maker} size="sm" />
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-100">{model.name}</span>
              <span className="text-[10px] text-zinc-400"><ProviderMark provider={model.provider} /></span>
            </>
          )}
          renderOption={(model, { selected: isSelected }) => (
            <>
              <MakerTile maker={model.maker} />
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
      {selected && (
        <p className="text-[10px] leading-4 text-zinc-500">
          {selected.description ?? <span className="font-mono text-zinc-400">{selected.id}</span>}
        </p>
      )}
    </div>
  );
}
