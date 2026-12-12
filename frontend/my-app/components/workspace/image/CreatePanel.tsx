"use client";
import React, { useState } from 'react';
import {
  Maximize2,
  Search,
  SlidersHorizontal,
  Star,
  LayoutTemplate,
  FolderOpen,
  Clock,
  Layers,
  Zap,
  Image as ImageIcon,
  CheckCircle2,
  Loader,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { generateImage } from '@/lib/api/image-generation';
import type { CreateImageRequest } from '@/lib/types/image-generation';
import type { ImageModelChoice } from '@/lib/workspace/image-models';
import ImageModelPicker from '@/components/workspace/image/ImageModelPicker';
import ImagePreviewModal, { ImagePreview } from '@/components/ui/ImagePreviewModal';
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

const galleryTabs = [
  { label: 'Generation', icon: LayoutTemplate },
  { label: 'Albums', icon: FolderOpen },
  { label: 'Editing History', icon: Clock },
  { label: 'Bulk Create', icon: Layers },
];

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
  const [activeGalleryTab, setActiveGalleryTab] = useState('Generation');
  const [customSettings, setCustomSettings] = useState('None');
  const [isGenerating, setIsGenerating] = useState(false);
  const [sizePreset, setSizePreset] = useState('Classic (4:3)');
  const [resolution, setResolution] = useState('1K');
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [selectedModel, setSelectedModel] = useState(createModels[0]);
  const [generatedImages, setGeneratedImages] = useState<ImagePreview[]>([]);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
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

      const newImages = response.images.map((url) => ({
        id: crypto.randomUUID(),
        url,
        prompt,
        model: selectedModel.name,
        aspect_ratio: sizePreset,
        width: 0, // Placeholder
        height: 0 // Placeholder
      }));

      setGeneratedImages(newImages);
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

        {/* ── Right Panel: Gallery ── */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* Gallery Tabs */}
          <div className="flex items-center gap-1 border-b border-zinc-800 overflow-x-auto scrollbar-none">
            {galleryTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeGalleryTab === tab.label;
              return (
                <button
                  key={tab.label}
                  onClick={() => setActiveGalleryTab(tab.label)}
                  className={cn(
                    'flex items-center gap-2 px-4 py-3 text-sm font-semibold whitespace-nowrap border-b-2 transition-all',
                    isActive
                      ? 'border-blue-500 text-white'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                  )}
                >
                  <Icon size={14} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search + Filters */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                placeholder="Search image by prompt and similarity"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl py-2.5 pl-9 pr-4 text-sm text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors"
              />
            </div>
            <button className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 hover:border-zinc-600 text-zinc-400 hover:text-zinc-200 text-sm font-semibold px-4 py-2.5 rounded-xl transition-all shrink-0">
              <SlidersHorizontal size={14} />
              Filters
            </button>
            <button title="Starred" aria-label="Starred" className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-500 hover:text-yellow-400 hover:border-zinc-600 transition-all shrink-0">
              <Star size={16} />
            </button>
          </div>

          {/* Private creations banner */}
          <div className="flex items-center justify-between gap-4 bg-emerald-950/50 border border-emerald-800/50 rounded-xl px-4 py-3">
            <div className="flex items-start gap-3 min-w-0">
              <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-sm text-zinc-300">
                Your private creations will be stored for{' '}
                <span className="font-bold text-white">7 days</span>.{' '}
                Upgrade now to unlock unlimited private history.
              </p>
            </div>
            <button className="shrink-0 bg-white text-black text-xs font-bold px-4 py-2 rounded-lg hover:bg-zinc-200 transition-colors whitespace-nowrap">
              Upgrade Now
            </button>
          </div>

          {/* Image Gallery */}
          <AnimatePresence mode="wait">
            {activeGalleryTab === 'Generation' && (
              <motion.div
                key="generation"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
              >
                {generatedImages.length > 0
                  ? generatedImages.map((image, index) => (
                      <motion.div
                        key={`${image.id}-${index}`}
                        whileHover={{ scale: 1.03, zIndex: 10 }}
                        className="aspect-square rounded-xl bg-zinc-900 cursor-pointer overflow-hidden group relative border border-zinc-800/50"
                        onClick={() => setPreviewIndex(index)}
                      >
                        <img
                          src={image.url}
                          alt={`Generated image ${index + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2 gap-1">
                          <button
                            title="Save image"
                            aria-label="Save image"
                            className="text-zinc-300 hover:text-white transition-colors p-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              // handleSave logic here
                            }}
                          >
                            <Star size={14} />
                          </button>
                        </div>
                      </motion.div>
                    ))
                  : !isGenerating && (
                      <div className="col-span-full flex flex-col items-center justify-center py-16 text-zinc-600 border border-zinc-800 rounded-xl bg-zinc-900/30">
                        <ImageIcon size={36} strokeWidth={1.5} className="mb-3" />
                        <p className="text-sm font-semibold">No generated images yet</p>
                        <p className="text-xs mt-1">Create an image to see results here.</p>
                      </div>
                    )}

                {/* Loading skeleton if generating */}
                {isGenerating &&
                  Array.from({ length: numImages }).map((_, i) => (
                    <div
                      key={`skeleton-${i}`}
                      className="aspect-square rounded-xl bg-zinc-900 border border-zinc-800 animate-pulse flex items-center justify-center"
                    >
                      <motion.span
                        animate={{ rotate: 360 }}
                        transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }}
                        className="inline-block w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full"
                      />
                    </div>
                  ))}
              </motion.div>
            )}

            {activeGalleryTab === 'Albums' && (
              <motion.div
                key="albums"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                {albums.length > 0 ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-bold text-white">My Albums</h3>
                      <button
                        onClick={() => setCreateAlbumOpen(true)}
                        className="flex items-center gap-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
                      >
                        <FolderOpen size={14} />
                        New Album
                      </button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {albums.map((album) => (
                        <motion.div
                          key={album.id}
                          whileHover={{ y: -4 }}
                          className="group cursor-pointer rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden hover:border-zinc-700 transition-all p-4"
                        >
                          <div className="aspect-square rounded-lg bg-zinc-800 flex items-center justify-center mb-3">
                            <FolderOpen size={32} className="text-zinc-600" />
                          </div>
                          <h4 className="text-sm font-bold text-white truncate">{album.name}</h4>
                          {album.description && (
                            <p className="text-xs text-zinc-500 mt-1 truncate">{album.description}</p>
                          )}
                          <p className="text-xs text-zinc-600 mt-2">{album.imageCount} images</p>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-zinc-600">
                    <FolderOpen size={48} strokeWidth={1} className="mb-4" />
                    <p className="text-base font-semibold">No Albums Yet</p>
                    <p className="text-sm mt-1 mb-4">Create your first album to organize images.</p>
                    <button
                      onClick={() => setCreateAlbumOpen(true)}
                      className="flex items-center gap-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors"
                    >
                      <FolderOpen size={14} />
                      Create Album
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {activeGalleryTab !== 'Generation' && activeGalleryTab !== 'Albums' && (
              <motion.div
                key={activeGalleryTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col items-center justify-center py-20 text-zinc-600"
              >
                <FolderOpen size={48} strokeWidth={1} className="mb-4" />
                <p className="text-base font-semibold">No {activeGalleryTab} found</p>
                <p className="text-sm mt-1">Items will appear here once created.</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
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

      <ImagePreviewModal
        isOpen={previewIndex !== null}
        onClose={() => setPreviewIndex(null)}
        images={generatedImages}
        selectedIndex={previewIndex ?? 0}
        onNavigate={setPreviewIndex}
        showToolActions
      />
    </>
  );
}
