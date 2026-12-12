"use client";

import React, { useRef, useState } from 'react';
import Image from 'next/image';
import {
  Expand,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { generateInpaintImage } from '@/lib/api/image-generation';
import { cn } from '@/lib/utils';
import type { InpaintModel } from '@/lib/types/image-generation';
import type { InpaintExportResult } from '@/lib/types/layers.types';
import type { ImageModelChoice } from '@/lib/workspace/image-models';
import ImageModelPicker from '@/components/workspace/image/ImageModelPicker';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import ImagePreviewModal from '@/components/ui/ImagePreviewModal';
import { aspectRatioValue } from '@/lib/workspace/image-files';
import { providerName } from '@/lib/workspace/image-models';
import {
  ControlsSidebar,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  Stepper,
} from '@/components/workspace/ControlsForm';

interface InpaintPanelProps {
  imageSrc: string | null;
  hasMask: boolean;
  results: string[];
  onBaseImageUpload: (src: string) => void;
  onResultsGenerated: (urls: string[]) => void;
  onResultSelect: (src: string) => void;
  onExportInpaintInputs: () => Promise<InpaintExportResult | null>;
}

const inpaintModels: ImageModelChoice<InpaintModel>[] = [
  { id: 'wavespeed-ai/flux-fill-dev', name: 'FLUX Fill Dev', maker: 'Black Forest Labs', provider: 'wavespeed', description: 'Best for strict brush-mask edits.' },
  { id: 'google/nano-banana-pro/edit', name: 'Nano Banana Pro', maker: 'Google', provider: 'wavespeed', description: 'Best for high-quality guided edits.' },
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
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [numImages, setNumImages] = useState(1);
  const [sizePreset, setSizePreset] = useState('Square (1:1)');
  const [resolution, setResolution] = useState('1K');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | Error>('');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // What the latest results were made from, for before/after in the viewer.
  const [resultSource, setResultSource] = useState<{ base: string; prompt: string; model: ImageModelChoice<InpaintModel> } | null>(null);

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
      formData.append('model', selectedModel.id);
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
      if (imageSrc) setResultSource({ base: imageSrc, prompt, model: selectedModel });
      onResultsGenerated(response.images);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error : 'Inpaint generation failed');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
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
      <ImageModelPicker
        models={inpaintModels}
        value={selectedModel.id}
        onChange={(id) => setSelectedModel(inpaintModels.find((model) => model.id === id) ?? defaultModel)}
        disabled={isGenerating}
      />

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
        {selectedModel.id === 'google/nano-banana-pro/edit' && (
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
                <div
                  key={`${url}-${index}`}
                  className="group relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 transition-colors hover:border-blue-500"
                  style={{ aspectRatio: aspectRatioValue(sizePreset) }}
                >
                  <button
                    type="button"
                    onClick={() => onResultSelect(url)}
                    aria-label={`Use inpaint result ${index + 1} as the base image`}
                    className="absolute inset-0 text-left"
                  >
                    <Image
                      src={url}
                      alt={`Inpaint result ${index + 1}`}
                      fill
                      sizes="128px"
                      className="object-contain"
                      unoptimized
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-black/70 px-2 py-1 text-[10px] font-semibold text-zinc-200 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      Replace base
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewerIndex(index)}
                    aria-label={`Open inpaint result ${index + 1} full size`}
                    title="Open"
                    className="absolute right-1 top-1 rounded-md bg-black/70 p-1 text-white opacity-0 transition-opacity hover:bg-black group-hover:opacity-100 focus:opacity-100"
                  >
                    <Expand size={12} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-center text-xs text-zinc-600">
              Generated edits will appear here.
            </p>
          )}
        </Field>
      </FieldGroup>
      <ImagePreviewModal
        isOpen={viewerIndex !== null}
        onClose={() => setViewerIndex(null)}
        images={results.map((url, index) => ({
          id: `inpaint-${index}`,
          url,
          prompt: resultSource?.prompt || 'Inpaint',
          model: (resultSource?.model ?? selectedModel).name,
          provider: providerName((resultSource?.model ?? selectedModel).provider),
          beforeUrl: resultSource?.base,
        }))}
        selectedIndex={viewerIndex ?? 0}
        onNavigate={setViewerIndex}
        showToolActions
        tool="inpaint"
      />
    </ControlsSidebar>
  );
}
