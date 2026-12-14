"use client";
import React, { useState } from 'react';
import { Maximize2, FolderOpen, Zap, Image as ImageIcon, Loader } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { generateImage } from '@/lib/api/image-generation';
import type { CreateImageRequest } from '@/lib/types/image-generation';
import { providerName, type ImageModelChoice } from '@/lib/workspace/image-models';
import type { ClipInfo } from '@/lib/workspace/video-clips';
import ImageModelPicker from '@/components/workspace/image/ImageModelPicker';
import { HistoryEmptyState, HistoryPanel, type HistoryTab } from '@/components/workspace/video/HistoryPanel';
import { ClipPreview } from '@/components/workspace/video/ClipPreview';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  Stepper,
  ToggleRow,
} from '@/components/workspace/ControlsForm';

// Text-to-image models, in the order the picker lists them; the first is the default.
const createModels: ImageModelChoice[] = [
  { id: 'nanobanana', name: 'Nano Banana Pro', maker: 'Google', provider: 'replicate' },
  { id: 'google/nano-banana-pro/text-to-image-multi', name: 'Nano Banana Pro Multi', maker: 'Google', provider: 'wavespeed' },
  { id: 'nanobanana2', name: 'Nano Banana 2', maker: 'Google', provider: 'replicate' },
  { id: 'google/nano-banana-2/text-to-image', name: 'Nano Banana 2', maker: 'Google', provider: 'wavespeed' },
  { id: 'google/nano-banana-2.1/text-to-image', name: 'Nano Banana 2.1', maker: 'Google', provider: 'wavespeed', tag: 'New' },
  { id: 'seedream45', name: 'Seedream 4.5', maker: 'ByteDance', provider: 'replicate' },
  { id: 'bytedance/seedream-v4.5', name: 'Seedream 4.5', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'bytedance/seedream-v5.0-lite', name: 'Seedream 5.0 Lite', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'qwen', name: 'Qwen Image 2512', maker: 'Qwen', provider: 'replicate' },
  { id: 'z-image', name: 'Z-Image Turbo', maker: 'Pruna AI', provider: 'replicate' },
  { id: 'flux-klein', name: 'FLUX.2 [klein] 9B', maker: 'Black Forest Labs', provider: 'replicate' },
];

// Models that take the resolution picker and the image/web search switches.
const NANO_BANANA_2_MODELS = new Set([
  'nanobanana2',
  'google/nano-banana-2/text-to-image',
  'google/nano-banana-2.1/text-to-image',
]);

/** The Image tools offer images and albums; Video is for the Video tools. */
const IMAGE_HISTORY_TABS: readonly HistoryTab[] = ['Image', 'Album'];

const sizePresetToAspectRatio: Record<string, string> = {
  'Classic (4:3)': '4:3',
  'Square (1:1)': '1:1',
  'Portrait (3:4)': '3:4',
  'Landscape (16:9)': '16:9',
  'Panoramic (21:9)': '21:9',
  'Cinematic (2.39:1)': '2.39:1',
};

export default function CreatePanel() {
  const [prompt, setPrompt] = useState('');
  const [numImages, setNumImages] = useState(1);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('Image');
  const [customSettings, setCustomSettings] = useState('None');
  const [isGenerating, setIsGenerating] = useState(false);
  const [sizePreset, setSizePreset] = useState('Classic (4:3)');
  const [resolution, setResolution] = useState('1K');
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [selectedModel, setSelectedModel] = useState(createModels[0]);
  // Everything made in this visit, newest first; the chosen one is shown large.
  const [results, setResults] = useState<ClipInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState('');
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [albumName, setAlbumName] = useState('');
  const [albumDescription, setAlbumDescription] = useState('');
  const [albums, setAlbums] = useState<Array<{ id: number; name: string; description: string; imageCount: number }>>([]);

  const handleCreateAlbum = () => {
    if (!albumName.trim()) return;
    const newAlbum = {
      id: Date.now(),
      name: albumName,
      description: albumDescription,
      imageCount: 0,
    };
    setAlbums([...albums, newAlbum]);
    setAlbumName('');
    setAlbumDescription('');
    setCreateAlbumOpen(false);
  };

  /** Puts an image's model, prompt, size and resolution back in the form. */
  const reuseImage = (image: ClipInfo) => {
    const model = createModels.find((entry) => entry.id === image.model);
    if (model) setSelectedModel(model);
    setPrompt(image.prompt);
    const preset = Object.keys(sizePresetToAspectRatio).find((label) => sizePresetToAspectRatio[label] === image.aspectRatio);
    if (preset) setSizePreset(preset);
    if (image.resolution) setResolution(image.resolution);
    document.getElementById('create-prompt')?.focus();
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) return;

    setGenerationError('');
    setIsGenerating(true);
    try {
      const payload: CreateImageRequest = {
        model: selectedModel.id,
        provider: selectedModel.provider,
        prompt,
        aspect_ratio: sizePresetToAspectRatio[sizePreset] ?? '1:1',
        num_images: numImages,
      };

      if (NANO_BANANA_2_MODELS.has(selectedModel.id)) {
        payload.resolution = resolution.toLowerCase();
        payload.image_search = true;
        payload.google_search = true;
        payload.output_format = 'jpg';
      }

      const response = await generateImage(payload);

      const createdAt = new Date().toISOString();
      const newImages: ClipInfo[] = response.images.map((url) => ({
        id: crypto.randomUUID(),
        kind: 'image',
        url,
        prompt,
        model: selectedModel.id,
        modelName: selectedModel.name,
        maker: selectedModel.maker,
        provider: providerName(selectedModel.provider),
        resolution: payload.resolution ? resolution : null,
        aspectRatio: payload.aspect_ratio,
        createdAt,
      }));

      setResults((previous) => [...newImages, ...previous]);
      setSelectedId(newImages[0]?.id ?? null);
      setHistoryTab('Image');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Image generation failed';
      setGenerationError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <>
      <div className="flex flex-col lg:flex-row gap-5">
        {/* ── Middle Panel: Controls ── */}
        {/* One container holds every input: model, prompt, settings, and the Create footer. */}
        <ControlsCard
          className="lg:w-80 xl:w-96 shrink-0"
          footer={
            <>
              {generationError && (
                <p role="alert" className="text-xs font-semibold text-red-400">{generationError}</p>
              )}
              <RunButton onClick={handleGenerate} disabled={isGenerating} ready={!!prompt.trim()}>
                {isGenerating ? (
                  <>
                    <Loader size={16} className="animate-spin" />
                    Generating...
                  </>
                ) : (
                  'Create'
                )}
              </RunButton>
              <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                <Zap size={11} className="text-emerald-400" aria-hidden />
                <span className="font-semibold text-emerald-400">40 credits</span>
                <span aria-hidden>·</span>
                <span>
                  <span className="cursor-pointer text-zinc-400 underline transition-colors hover:text-white">Upgrade</span> for speed boost
                </span>
              </p>
            </>
          }
        >
          <ImageModelPicker
            models={createModels}
            value={selectedModel.id}
            onChange={(id) => setSelectedModel(createModels.find((model) => model.id === id) ?? createModels[0])}
            disabled={isGenerating}
          />

          <Field label="Prompt" htmlFor="create-prompt">
            <div className={cn(FIELD_BOX, 'focus-within:border-zinc-600')}>
              <textarea
                id="create-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. A cat is sitting on a table. We support all languages."
                rows={4}
                className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
              />
              <div className="flex items-center justify-between px-2 pb-2">
                <button type="button" className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300">
                  <ImageIcon size={12} aria-hidden />
                  Image to Prompt
                </button>
                <button
                  type="button"
                  title="Expand prompt"
                  aria-label="Expand prompt"
                  onClick={() => setPromptExpanded(true)}
                  className="rounded-md p-1 text-zinc-600 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                >
                  <Maximize2 size={14} />
                </button>
              </div>
            </div>
          </Field>

          <FieldGroup>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Style" htmlFor="create-style">
                <SelectField
                  id="create-style"
                  value={customSettings}
                  onChange={setCustomSettings}
                  options={['None', 'Cinematic', 'Portrait', 'Landscape']}
                />
              </Field>
              <Field label="Size" htmlFor="create-size">
                <SelectField
                  id="create-size"
                  value={sizePreset}
                  onChange={setSizePreset}
                  options={Object.keys(sizePresetToAspectRatio)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Resolution" id="create-resolution">
                <Segmented labelledBy="create-resolution" options={['1K', '2K', '4K']} value={resolution} onChange={setResolution} />
              </Field>
              <Field label="Images" id="create-count">
                <Stepper labelledBy="create-count" value={numImages} min={1} max={8} onChange={setNumImages} />
              </Field>
            </div>
            <ToggleRow label="Batch mode" checked={false} disabled />
          </FieldGroup>
        </ControlsCard>

        {/* ── Right Panel: what was made, or where it will appear ── */}
        <HistoryPanel
          tab={historyTab}
          onTabChange={setHistoryTab}
          tabs={IMAGE_HISTORY_TABS}
          searchable={historyTab === 'Image' ? results.length > 0 : albums.length > 0}
        >
          {historyTab === 'Image' &&
            (results.length > 0 || isGenerating ? (
              <ClipPreview
                clips={results}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onDelete={(deleted) => setResults((previous) => previous.filter((item) => item.id !== deleted.id))}
                onReuse={reuseImage}
                tool="create"
                busy={isGenerating ? { label: `Creating ${numImages} image${numImages === 1 ? '' : 's'} with ${selectedModel.name}…` } : null}
              />
            ) : (
              <HistoryEmptyState
                icon={ImageIcon}
                title="No images yet"
                body="Describe an image and press Create. It will appear here, large, with its details."
                action={{ label: 'Write a prompt', onClick: () => document.getElementById('create-prompt')?.focus() }}
              />
            ))}

          {historyTab === 'Album' &&
            (albums.length > 0 ? (
              <div className="space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-zinc-200">My albums</h3>
                  <button
                    type="button"
                    onClick={() => setCreateAlbumOpen(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white"
                  >
                    <FolderOpen size={13} aria-hidden />
                    New album
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {albums.map((album) => (
                    <motion.div
                      key={album.id}
                      whileHover={{ y: -4 }}
                      className="group cursor-pointer overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 p-4 transition-all hover:border-zinc-700"
                    >
                      <div className="mb-3 flex aspect-square items-center justify-center rounded-lg bg-zinc-800">
                        <FolderOpen size={32} className="text-zinc-600" />
                      </div>
                      <h4 className="truncate text-sm font-bold text-white">{album.name}</h4>
                      {album.description && <p className="mt-1 truncate text-xs text-zinc-500">{album.description}</p>}
                      <p className="mt-2 text-xs text-zinc-600">{album.imageCount} images</p>
                    </motion.div>
                  ))}
                </div>
              </div>
            ) : (
              <HistoryEmptyState
                icon={FolderOpen}
                title="No albums yet"
                body="Create an album to keep your favorite images together."
                action={{ label: 'Create album', onClick: () => setCreateAlbumOpen(true) }}
              />
            ))}
        </HistoryPanel>
      </div>

      <AnimatePresence>
        {promptExpanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPromptExpanded(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: 20, scale: 0.98 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 20, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              onClick={(event) => event.stopPropagation()}
              className="w-[min(780px,92vw)] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-900">
                <div className="text-sm font-semibold text-white">Expanded Prompt</div>
                <button
                  title="Close"
                  aria-label="Close"
                  onClick={() => setPromptExpanded(false)}
                  className="text-zinc-500 hover:text-zinc-200"
                >
                  ✕
                </button>
              </div>
              <div className="p-5 space-y-4">
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe what you want to generate..."
                  rows={10}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-zinc-200 placeholder:text-zinc-600 resize-none focus:outline-none focus:border-zinc-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => setPromptExpanded(false)}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create Album Modal */}
      <AnimatePresence>
        {createAlbumOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCreateAlbumOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: 20, scale: 0.98 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 20, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-[min(500px,92vw)] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-900">
                <div className="flex items-center gap-2">
                  <FolderOpen size={18} className="text-purple-500" />
                  <div className="text-sm font-semibold text-white">Create New Album</div>
                </div>
                <button
                  title="Close"
                  aria-label="Close"
                  onClick={() => setCreateAlbumOpen(false)}
                  className="text-zinc-500 hover:text-zinc-200"
                >
                  ✕
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="space-y-2">
                  <label htmlFor="albumName" className="text-sm font-semibold text-zinc-300">
                    Album Name
                  </label>
                  <input
                    id="albumName"
                    type="text"
                    value={albumName}
                    onChange={(e) => setAlbumName(e.target.value)}
                    placeholder="e.g. My Best Creations"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                    autoFocus
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="albumDescription" className="text-sm font-semibold text-zinc-300">
                    Description (Optional)
                  </label>
                  <textarea
                    id="albumDescription"
                    value={albumDescription}
                    onChange={(e) => setAlbumDescription(e.target.value)}
                    placeholder="Add a description for your album..."
                    rows={3}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-zinc-200 placeholder:text-zinc-600 resize-none focus:outline-none focus:border-zinc-600"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    onClick={() => setCreateAlbumOpen(false)}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleCreateAlbum}
                    disabled={!albumName.trim()}
                    className={cn(
                      'px-4 py-2 rounded-lg text-sm font-semibold transition-colors',
                      albumName.trim()
                        ? 'bg-purple-600 hover:bg-purple-500 text-white'
                        : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
                    )}
                  >
                    Create Album
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </>
  );
}
