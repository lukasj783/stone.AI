"use client";

import React, { useRef, useState } from 'react';
import Image from 'next/image';
import {
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { generateInpaintImage } from '@/lib/api/image-generation';
import { cn } from '@/lib/utils';
import type { InpaintModel } from '@/lib/types/image-generation';
import type { InpaintExportResult } from '@/lib/types/layers.types';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  ControlsSidebar,
  FIELD_BOX,
  Field,
  FieldGroup,
  ModelRow,
  RunButton,
  Segmented,
  SelectField,
  Stepper,
} from '@/components/workspace/ControlsForm';

type GenerationModel = {
  id: number;
  apiModel: InpaintModel;
  name: string;
  creator: string;
  tags: string[];
  thumbnail: string;
  description: string;
};

interface InpaintPanelProps {
  imageSrc: string | null;
  hasMask: boolean;
  results: string[];
  onBaseImageUpload: (src: string) => void;
  onResultsGenerated: (urls: string[]) => void;
  onResultSelect: (src: string) => void;
  onExportInpaintInputs: () => Promise<InpaintExportResult | null>;
}

const inpaintModels: GenerationModel[] = [
  {
    id: 1,
    apiModel: 'wavespeed-ai/flux-fill-dev',
    name: 'FLUX Fill Dev',
    creator: 'Black Forest Labs',
    tags: ['Precise', 'Mask'],
    thumbnail: 'from-cyan-800 via-blue-700 to-emerald-600',
    description: 'Best for strict brush-mask edits.',
  },
  {
    id: 2,
    apiModel: 'google/nano-banana-pro/edit',
    name: 'Nano Banana Pro',
    creator: 'Google',
    tags: ['Semantic', 'Pro'],
    thumbnail: 'from-yellow-800 via-orange-700 to-fuchsia-700',
    description: 'Best for high-quality guided edits.',
  },
];

const sizePresets = [
  'Square (1:1)',
  'Classic (4:3)',
  'Portrait (3:4)',
  'Landscape (16:9)',
  'Panoramic (21:9)',
];

const sizePresetToAspectRatio: Record<string, string> = {
  'Square (1:1)': '1:1',
  'Classic (4:3)': '4:3',
  'Portrait (3:4)': '3:4',
  'Landscape (16:9)': '16:9',
  'Panoramic (21:9)': '21:9',
};

const defaultModel = inpaintModels[0];

export default function InpaintPanel({
  imageSrc,
  hasMask,
  results,
  onBaseImageUpload,
  onResultsGenerated,
  onResultSelect,
  onExportInpaintInputs,
}: InpaintPanelProps) {
  const baseImageInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState<GenerationModel>(defaultModel);
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [numImages, setNumImages] = useState(1);
  const [sizePreset, setSizePreset] = useState('Square (1:1)');
  const [resolution, setResolution] = useState('1K');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | Error>('');

  const canCreate = Boolean(imageSrc && prompt.trim() && hasMask && !isGenerating);

  const handleBaseImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';

    if (!file?.type.startsWith('image/')) {
      return;
    }

    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const result = loadEvent.target?.result;
      if (typeof result === 'string') {
        onBaseImageUpload(result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreate = async () => {
    if (!canCreate) {
      return;
    }

    setErrorMessage('');
    setIsGenerating(true);

    try {
      const exportResult = await onExportInpaintInputs();
      if (!exportResult) {
        throw new Error('Draw a mask on the image before creating an inpaint edit.');
      }

      const formData = new FormData();
      formData.append('model', selectedModel.apiModel);
      formData.append('prompt', prompt.trim());
      formData.append('base_image', exportResult.baseFile);
      formData.append('mask_image', exportResult.maskFile);
      formData.append('aspect_ratio', sizePresetToAspectRatio[sizePreset] ?? '1:1');
      formData.append('resolution', resolution.toLowerCase());
      formData.append('output_format', 'png');
      formData.append('num_images', String(numImages));
      formData.append('source_width', String(exportResult.width));
      formData.append('source_height', String(exportResult.height));

      const response = await generateInpaintImage(formData);
      onResultsGenerated(response.images);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error : 'Inpaint generation failed');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <>
    <ControlsSidebar
      title="Inpaint"
      icon={<Sparkles size={16} className="text-zinc-400" />}
      footer={
        <>
          <ErrorBanner error={errorMessage} onDismiss={() => setErrorMessage('')} compact className="rounded-lg leading-5" />
          {!hasMask && imageSrc && (
            <p className="text-[11px] text-zinc-500">Brush over the area to change, then create.</p>
          )}
          <RunButton
            onClick={handleCreate}
            disabled={!canCreate}
            ready={canCreate}
            className="bg-blue-600 text-white hover:bg-blue-500"
          >
            {isGenerating && <Loader2 size={16} className="animate-spin" />}
            {isGenerating ? 'Creating' : 'Create'}
          </RunButton>
        </>
      }
    >
      <Field label="Model">
        <ModelRow
          name={selectedModel.name}
          creator={selectedModel.creator}
          provider="wavespeed"
          thumbnail={selectedModel.thumbnail}
          onClick={() => setIsModelSelectorOpen(true)}
        />
      </Field>

      <Field label="Base image" htmlFor="inpaint-base-image">
        <button
          type="button"
          onClick={() => baseImageInputRef.current?.click()}
          className={cn(FIELD_BOX, 'group flex w-full items-center gap-2.5 p-1.5 pr-2.5 text-left hover:border-zinc-600')}
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-950">
            {imageSrc ? (
              <Image src={imageSrc} alt="Base image" fill sizes="32px" className="object-cover" unoptimized />
            ) : (
              <ImageIcon size={14} className="text-zinc-600" />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-200">
            {imageSrc ? 'Replace base image' : 'Upload base image'}
          </span>
          <Upload size={14} className="shrink-0 text-zinc-500 transition-colors group-hover:text-blue-400" aria-hidden />
        </button>
        <input
          id="inpaint-base-image"
          ref={baseImageInputRef}
          type="file"
          accept="image/*"
          onChange={handleBaseImageFileChange}
          className="hidden"
        />
      </Field>

      <Field label="Prompt" htmlFor="inpaint-prompt">
        <textarea
          id="inpaint-prompt"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          rows={3}
          className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
          placeholder="What do you want to generate in the selected area?"
        />
      </Field>

      <FieldGroup>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Size" htmlFor="inpaint-size-preset">
            <SelectField id="inpaint-size-preset" value={sizePreset} onChange={setSizePreset} options={sizePresets} />
          </Field>
          <Field label="Images" id="inpaint-num-images">
            <Stepper labelledBy="inpaint-num-images" value={numImages} min={1} max={4} onChange={setNumImages} />
          </Field>
        </div>
        {selectedModel.apiModel === 'google/nano-banana-pro/edit' && (
          <Field label="Resolution" id="inpaint-resolution">
            <Segmented labelledBy="inpaint-resolution" options={['1K', '2K', '4K']} value={resolution} onChange={setResolution} />
          </Field>
        )}
      </FieldGroup>

      <FieldGroup>
        <Field label="Results" aside={results.length || undefined}>
          {results.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {results.map((url, index) => (
                <button
                  key={`${url}-${index}`}
                  type="button"
                  onClick={() => onResultSelect(url)}
                  className="group relative aspect-square overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 text-left transition-colors hover:border-blue-500"
                >
                  <Image
                    src={url}
                    alt={`Inpaint result ${index + 1}`}
                    fill
                    sizes="128px"
                    className="object-cover"
                    unoptimized
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-black/70 px-2 py-1 text-[10px] font-semibold text-zinc-200 opacity-0 transition-opacity group-hover:opacity-100">
                    Replace base
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-center text-xs text-zinc-600">
              Generated edits will appear here.
            </p>
          )}
        </Field>
      </FieldGroup>
    </ControlsSidebar>

      <AnimatePresence>
        {isModelSelectorOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsModelSelectorOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: 20, scale: 0.97 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 20, scale: 0.97 }}
              transition={{ duration: 0.2 }}
              onClick={(event) => event.stopPropagation()}
              className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 px-5 py-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <ImageIcon size={16} className="text-zinc-400" />
                  Select Inpaint Model
                </div>
                <button
                  type="button"
                  title="Close"
                  aria-label="Close model selector"
                  onClick={() => setIsModelSelectorOpen(false)}
                  className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-200"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="grid gap-4 p-5 sm:grid-cols-2">
                {inpaintModels.map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => {
                      setSelectedModel(model);
                      setIsModelSelectorOpen(false);
                    }}
                    className={cn(
                      'group overflow-hidden rounded-lg border bg-zinc-900 text-left transition-all hover:-translate-y-1 hover:border-zinc-700',
                      selectedModel.id === model.id ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-zinc-800'
                    )}
                  >
                    <div className={cn('aspect-4/3 bg-linear-to-br flex items-center justify-center relative', model.thumbnail)}>
                      <ImageIcon size={32} className="text-white/25" />
                      <div className="absolute left-2 top-2 flex flex-wrap gap-1 pr-2">
                        {model.tags.map((tag) => (
                          <span key={tag} className="rounded bg-black/60 px-2 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1 p-3">
                      <h3 className="truncate text-sm font-bold text-white">{model.name}</h3>
                      <p className="truncate text-xs text-zinc-500">{model.creator}</p>
                      <p className="text-xs leading-5 text-zinc-400">{model.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
