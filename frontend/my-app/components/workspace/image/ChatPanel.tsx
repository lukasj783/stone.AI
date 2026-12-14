"use client";
/* eslint-disable @next/next/no-img-element -- images are local uploads or provider URLs; next/image adds nothing here */
import { readApiError } from '@/lib/api/errors';
import React, { useEffect, useState, useRef } from 'react';
import { HighlightTextarea } from "@/components/ui/HighlightTextarea";
import { Upload, Image as ImageIcon, Sparkles, Plus, X, Loader, Layers, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { listStoryboardModels } from '@/lib/api/image-generation';
import { providerName, storyboardChoices, type ImageModelChoice } from '@/lib/workspace/image-models';
import type { ClipInfo } from '@/lib/workspace/video-clips';
import { HistoryEmptyState, HistoryPanel, type HistoryTab } from '@/components/workspace/video/HistoryPanel';
import { ClipPreview } from '@/components/workspace/video/ClipPreview';
import ImageModelPicker from '@/components/workspace/image/ImageModelPicker';
import { supabase } from '@/lib/supabaseClient';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  Stepper,
} from '@/components/workspace/ControlsForm';

// Chat to Edit's own models; the storyboard's edit models are added after these once loaded.
const chatModels: ImageModelChoice[] = [
  { id: 'nanobanana', name: 'Nano Banana Pro', maker: 'Google', provider: 'replicate' },
  { id: 'nanobanana2', name: 'Nano Banana 2', maker: 'Google', provider: 'replicate', tag: 'New' },
  { id: 'google/nano-banana-pro/edit-multi', name: 'Nano Banana Pro Edit Multi', maker: 'Google', provider: 'wavespeed' },
  { id: 'google/nano-banana/edit', name: 'Nano Banana Edit', maker: 'Google', provider: 'wavespeed' },
  { id: 'google/nano-banana-pro/edit', name: 'Nano Banana Pro Edit', maker: 'Google', provider: 'wavespeed' },
  { id: 'seedream45', name: 'Seedream 4.5', maker: 'ByteDance', provider: 'replicate' },
  { id: 'bytedance/seedream-v4.5/edit', name: 'Seedream 4.5 Edit', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'bytedance/seedream-v5.0-lite/edit-sequential', name: 'Seedream 5.0 Lite Sequential', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'flux-klein', name: 'FLUX.2 [klein] 9B', maker: 'Black Forest Labs', provider: 'replicate' },
];
const CHAT_MODEL_IDS = new Set(chatModels.map((model) => model.id));
const DEFAULT_CHAT_MODEL = chatModels[1]; // Nano Banana 2 on Replicate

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

export default function ChatPanel() {
  const fileInputRef = useRef<HTMLInputElement>(null);


  // State management
  const [message, setMessage] = useState('');
  const [selectedModel, setSelectedModel] = useState<ImageModelChoice>(DEFAULT_CHAT_MODEL);
  const [storyboardModels, setStoryboardModels] = useState<ImageModelChoice[]>([]);
  const models = [...chatModels, ...storyboardModels];
  const [numImages, setNumImages] = useState(1);
  const [sizePreset, setSizePreset] = useState('Classic (4:3)');
  const [resolution, setResolution] = useState('1K');
  const [uploadedImages, setUploadedImages] = useState<Array<{url: string, file: File | null, tag: string, supabaseUrl?: string}>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);
  // Every edit made in this visit, newest first; the chosen one is shown large.
  const [results, setResults] = useState<ClipInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('Image');

  // Add the storyboard's edit models. If the list can't load, the panel's own models still work.
  useEffect(() => {
    let active = true;
    listStoryboardModels()
      .then((options) => { if (active) setStoryboardModels(storyboardChoices(options, CHAT_MODEL_IDS)); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  /** Puts an edit's model, prompt and size back in the form; the input images stay as they are. */
  const reuseEdit = (edit: ClipInfo) => {
    const model = models.find((entry) => entry.id === edit.model);
    if (model) setSelectedModel(model);
    setMessage(edit.prompt);
    const preset = Object.keys(sizePresetToAspectRatio).find((label) => sizePresetToAspectRatio[label] === edit.aspectRatio);
    if (preset) setSizePreset(preset);
    if (edit.resolution) setResolution(edit.resolution);
    document.getElementById('chat-prompt')?.focus();
  };

  // Handle file upload
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length > 0) {
      const validFiles = files.filter(f => f.type.startsWith('image/'));
      
      if (validFiles.length === 0) {
        setError('Please select valid image files');
        return;
      }

      validFiles.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
          setUploadedImages(prev => {
            const newTag = `image${prev.length + 1}`;
            return [...prev, { url: e.target?.result as string, file, tag: newTag }];
          });
          setError(null);
        };
        reader.readAsDataURL(file);
      });
    }
  };

  // Generate image with backend
  const handleGenerateImage = async () => {
    if (!message.trim() || uploadedImages.length === 0) {
      setError('Please provide both a prompt and at least one image');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const uploadedMap: Record<string, string> = {};

      for (const img of uploadedImages) {
        if (img.file && !img.supabaseUrl) {
          const fileExt = img.file.name.split('.').pop();
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
          const filePath = `${fileName}`;

          const { error: uploadError } = await supabase.storage
            .from('user-images')
            .upload(filePath, img.file);

          if (uploadError) throw uploadError;

          const { data: publicUrlData } = supabase.storage
            .from('user-images')
            .getPublicUrl(filePath);

          uploadedMap[img.tag] = publicUrlData.publicUrl;
        } else if (img.supabaseUrl) {
          uploadedMap[img.tag] = img.supabaseUrl;
        } else if (!img.file && !img.supabaseUrl) {
           uploadedMap[img.tag] = img.url; // Use standard url if both file and supabaseUrl are missing
        }
      }

      const payload = {
        model: selectedModel.id,
        provider: selectedModel.provider,
        prompt: message,
        aspect_ratio: sizePresetToAspectRatio[sizePreset] ?? '4:3',
        num_images: numImages,
        image_mapping: uploadedMap,
        ...(selectedModel.id === 'nanobanana2' && { resolution: resolution })
      };

      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/image/generate-with-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) await readApiError(response, 'Failed to generate image');

      const data = await response.json();
      const imageUrls = data.images || (Array.isArray(data) ? data : []);
      if (imageUrls.length > 0) {
        const createdAt = new Date().toISOString();
        const edits: ClipInfo[] = (imageUrls as string[]).map((url) => ({
          id: crypto.randomUUID(),
          kind: 'image',
          url,
          prompt: message,
          model: selectedModel.id,
          modelName: selectedModel.name,
          maker: selectedModel.maker,
          provider: providerName(selectedModel.provider),
          resolution: payload.resolution ?? null,
          aspectRatio: payload.aspect_ratio,
          createdAt,
          beforeUrl: uploadedImages[0]?.url,
        }));
        setResults((previous) => [...edits, ...previous]);
        setSelectedId(edits[0]?.id ?? null);
        setHistoryTab('Image');
        setMessage('');
      } else {
        throw new Error('No images generated');
      }
    } catch (err) {
      setError(err instanceof Error ? err : 'An error occurred');
      console.error('Generation error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {/* Main Content Grid */}
          <div className="flex flex-col lg:flex-row gap-5 flex-1 min-h-0">
            {/* Left Panel: every input in one container, Generate pinned in its footer */}
            <ControlsCard
              className="lg:w-80 xl:w-96 shrink-0"
              footer={
                <>
                  <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="rounded-lg" />
                  <RunButton
                    onClick={handleGenerateImage}
                    disabled={isLoading || uploadedImages.length === 0 || !message.trim()}
                    ready={uploadedImages.length > 0 && !!message.trim()}
                    className="bg-blue-600 text-white hover:bg-blue-500"
                  >
                    {isLoading ? (
                      <>
                        <Loader size={16} className="animate-spin" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles size={16} />
                        Generate
                      </>
                    )}
                  </RunButton>
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                    <Zap size={11} className="text-amber-400" aria-hidden />
                    <span className="font-semibold text-amber-400">40 credits</span> per image
                  </p>
                </>
              }
            >
              <ImageModelPicker
                models={models}
                value={selectedModel.id}
                onChange={(id) => setSelectedModel(models.find((model) => model.id === id) ?? DEFAULT_CHAT_MODEL)}
                disabled={isLoading}
              />

              {/* Input images */}
              <Field label="Input images" htmlFor="chat-upload">
                <div
                  className={cn(
                    FIELD_BOX,
                    'relative flex flex-col items-center justify-center text-center',
                    uploadedImages.length > 0 ? 'p-2' : 'cursor-pointer border-dashed border-zinc-700 py-5 hover:border-blue-500'
                  )}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadedImages.length > 0 ? (
                    <div className="grid w-full grid-cols-3 gap-2">
                      {uploadedImages.map((img, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            'group relative flex aspect-square w-full items-center justify-center rounded-md border bg-zinc-950 transition-all duration-200',
                            message.includes(`[${img.tag}]`) ? 'border-blue-500 bg-blue-900/10 ring-2 ring-blue-500/50' : 'border-zinc-800'
                          )}
                        >
                          <img src={img.url} className="max-h-full max-w-full rounded object-contain" alt={`Uploaded ${idx + 1}`} />
                          <button
                            type="button"
                            aria-label="Remove image"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUploadedImages(prev => prev.filter((_, i) => i !== idx));
                            }}
                            className="absolute top-1 right-1 rounded-full bg-red-500/80 p-1 opacity-0 transition-colors group-hover:opacity-100 hover:bg-red-600"
                          >
                            <X size={10} className="text-white" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMessage(prev => prev ? `${prev} [${img.tag}] ` : `[${img.tag}] `);
                            }}
                            className="absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded border border-zinc-700 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-blue-400 shadow-lg transition-colors hover:border-blue-500 hover:text-white"
                            title="Click to insert into prompt"
                          >
                            +{img.tag}
                          </button>
                        </div>
                      ))}
                      <div className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-zinc-700 text-zinc-500 transition-colors hover:border-blue-500 hover:text-zinc-300">
                        <Plus size={16} aria-hidden />
                        <span className="text-[10px] font-semibold">Add</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Upload size={18} className="mb-1.5 text-zinc-500" aria-hidden />
                      <span className="text-sm font-medium text-zinc-300">Click to upload image(s)</span>
                    </>
                  )}
                </div>
                <input
                  id="chat-upload"
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </Field>

              <Field label="Prompt">
                <div className={cn(FIELD_BOX, 'h-28 overflow-hidden focus-within:border-zinc-600')}>
                  <HighlightTextarea
                    id="chat-prompt"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    tags={uploadedImages.map((img) => img.tag)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        handleGenerateImage();
                      }
                    }}
                    title="Prompt"
                    aria-label="Prompt"
                    placeholder="Describe how you want this image edited. For example: remove the background..."
                    rows={4}
                    className="h-full w-full"
                  />
                </div>
              </Field>

              <FieldGroup>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Size" htmlFor="chat-size">
                    <SelectField
                      id="chat-size"
                      value={sizePreset}
                      onChange={setSizePreset}
                      options={Object.keys(sizePresetToAspectRatio)}
                    />
                  </Field>
                  <Field label="Images" id="chat-count">
                    <Stepper labelledBy="chat-count" value={numImages} min={1} max={8} onChange={setNumImages} />
                  </Field>
                </div>
                {selectedModel.id === 'nanobanana2' && (
                  <Field label="Resolution" id="chat-resolution">
                    <Segmented labelledBy="chat-resolution" options={['1K', '2K', '4K']} value={resolution} onChange={setResolution} />
                  </Field>
                )}
              </FieldGroup>
            </ControlsCard>

            {/* Right Panel: what was made, or where it will appear */}
            <HistoryPanel
              tab={historyTab}
              onTabChange={setHistoryTab}
              tabs={IMAGE_HISTORY_TABS}
              searchable={historyTab === 'Image' && results.length > 0}
            >
              {historyTab === 'Image' &&
                (results.length > 0 || isLoading ? (
                  <ClipPreview
                    clips={results}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onDelete={(deleted) => setResults((previous) => previous.filter((item) => item.id !== deleted.id))}
                    onReuse={reuseEdit}
                    tool="chat-edit"
                    busy={isLoading ? { label: `Editing with ${selectedModel.name}…` } : null}
                  />
                ) : (
                  <HistoryEmptyState
                    icon={ImageIcon}
                    title="No edits yet"
                    body="Upload an image and say how to change it. The result will appear here, try now."
                    action={{ label: 'Upload an image', onClick: () => fileInputRef.current?.click() }}
                  />
                ))}
              {historyTab === 'Album' && (
                <HistoryEmptyState icon={Layers} title="No albums yet" body="Albums for collecting your favorite images are coming soon." />
              )}
            </HistoryPanel>
          </div>
    </div>
      </div>
  );
}
