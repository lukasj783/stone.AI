"use client";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AssetCard from '@/components/assets/AssetCard';
import {
  Video,
  Image as LucideImage,
  Layers,
  Plus,
  Search,
  Calendar,
  Star,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { generateImageToVideo } from '@/lib/api/video-generation';
import { ImageToVideoModel, VideoGenerationHistoryItem } from '@/lib/types/video-generation';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { cn } from '@/lib/utils';
import {
  ControlsCard,
  DurationSlider,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SliderField,
  ToggleRow,
  isDurationAccepted,
} from '@/components/workspace/ControlsForm';
import { VideoModelCombobox } from '@/components/workspace/video/VideoModelCombobox';
import { pickOption, resolutionOptions } from '@/lib/workspace/video-options';

type ModelCapabilities = {
  /** Has a "Generate audio" switch. */
  audio?: boolean;
  /** Always renders audio, with no switch for it. */
  nativeAudio?: boolean;
  resolution?: boolean;
  /** Resolutions the model takes; 720p and 1080p unless given. */
  resolutions?: readonly string[];
  /** Aspect ratios the model takes; null when the output follows the input image. */
  aspectRatios?: readonly string[] | null;
  /** Shortest clip the model renders, in seconds; 1 unless given. */
  minDuration?: number;
  /** Longest clip the model renders, in seconds; 30 unless given. */
  maxDuration?: number;
  /** The one resolution the model renders, when it offers no choice. */
  fixedResolution?: string;
  cfgScale?: boolean;
  shotType?: boolean;
  promptExpansion?: boolean;
  seed?: boolean;
  multiPrompt?: boolean;
  elementList?: boolean;
};

type VideoModelOption = {
  id: ImageToVideoModel;
  name: string;
  description: string;
  tag?: string;
  capabilities: ModelCapabilities;
};

const VIDEO_MODELS: VideoModelOption[] = [
  {
    id: 'alibaba/happywan/image-to-video',
    name: 'HappyWan',
    description: 'Alibaba’s Wan 4.0: one continuous 2–45s clip with audio, up to 1080p. Keeps the image’s aspect ratio.',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p'],
      aspectRatios: null,
      minDuration: 2,
      maxDuration: 45,
    },
  },
  {
    id: 'sand-ai/magi-2/image-to-video',
    name: 'MAGI-2 Preview',
    description: '4–30s clips at 1080p with audio. Keeps the image’s aspect ratio.',
    tag: 'NEW',
    capabilities: {
      audio: true,
      fixedResolution: '1080p',
      aspectRatios: null,
      minDuration: 4,
    },
  },
  {
    id: 'bytedance/seedance-2.5/image-to-video',
    name: 'Seedance 2.5',
    description: 'Cinematic motion with native audio, 4–30s up to 4K. Keeps the image’s aspect ratio.',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p', '4k'],
      aspectRatios: null,
      minDuration: 4,
    },
  },
  {
    id: 'kwaivgi/kling-v4.0/image-to-video',
    name: 'Kling 4.0',
    description: '3–30s clips up to 4K with built-in stereo audio and 21:9 framing.',
    tag: 'NEW',
    capabilities: {
      nativeAudio: true,
      resolution: true,
      resolutions: ['720p', '1080p', '4k'],
      aspectRatios: ['16:9', '9:16', '1:1', '21:9'],
      minDuration: 3,
    },
  },
  {
    id: 'alibaba/wan-3.0/image-to-video',
    name: 'Wan 3.0',
    description: 'Low-cost 2–30s clips with audio, prompt expansion and seed. Keeps the image’s aspect ratio.',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p'],
      aspectRatios: null,
      minDuration: 2,
      promptExpansion: true,
      seed: true,
    },
  },
  {
    id: 'kwaivgi/kling-v3.0-std/image-to-video',
    name: 'Kling 3',
    description: 'Backend-supported Kling image-to-video with shot and CFG controls.',
    capabilities: {
      cfgScale: true,
      shotType: true,
      multiPrompt: true,
      elementList: true,
    },
  },
  {
    id: 'google/veo3.1/image-to-video',
    name: 'Veo 3.1',
    description: 'Backend-supported Veo image-to-video with optional audio and 1080p.',
    capabilities: {
      audio: true,
      resolution: true,
    },
  },
  {
    id: 'bytedance/seedance-2.0/image-to-video',
    name: 'Seedance 2.0',
    description: 'Backend-supported Seedance image-to-video with cinematic motion.',
    capabilities: {
      resolution: true,
      aspectRatios: null,
    },
  },
  {
    id: 'alibaba/wan-2.7/image-to-video',
    name: 'Wan 2.7',
    description: 'Backend-supported Wan image-to-video with prompt expansion and seed.',
    capabilities: {
      resolution: true,
      aspectRatios: null,
      promptExpansion: true,
      seed: true,
    },
  },
];

/** The longest clip a model takes unless its entry gives its own (the backend checks each model's limit). */
const MAX_DURATION_SECONDS = 30;

const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3'];
const RESOLUTIONS = ['720p', '1080p'];

export default function ImageToVideoPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [activeHistoryTab, setActiveHistoryTab] = useState('Video');
  const [selectedModel, setSelectedModel] = useState<ImageToVideoModel>('kwaivgi/kling-v3.0-std/image-to-video');
  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState(5);
  const [generateAudio, setGenerateAudio] = useState(false);
  const [resolution, setResolution] = useState('720p');
  const [cfgScale, setCfgScale] = useState('0.5');
  const [shotType, setShotType] = useState('customize');
  const [enablePromptExpansion, setEnablePromptExpansion] = useState(false);
  const [seed, setSeed] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<VideoGenerationHistoryItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [generationError, setGenerationError] = useState<string | Error | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const selectedModelConfig = useMemo(
    () => VIDEO_MODELS.find((model) => model.id === selectedModel) ?? VIDEO_MODELS[0],
    [selectedModel]
  );
  const caps = selectedModelConfig.capabilities;
  const resolutionChoices = caps.resolutions ?? RESOLUTIONS;
  const aspectRatioOptions = caps.aspectRatios === undefined ? ASPECT_RATIOS : caps.aspectRatios;
  // A choice the newly picked model doesn't offer falls back to one it does.
  const activeResolution = pickOption(resolution, resolutionChoices, '720p');
  const activeAspectRatio = aspectRatioOptions ? pickOption(aspectRatio, aspectRatioOptions, '16:9') : aspectRatio;
  const minDuration = caps.minDuration ?? 1;
  const maxDuration = caps.maxDuration ?? MAX_DURATION_SECONDS;

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(imageFile);
    setImagePreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [imageFile]);

  useEffect(() => {
    async function fetchHistory() {
      setIsHistoryLoading(true);
      setHistoryError(null);
      try {
        const { data, error } = await supabase
          .from('video_generations')
          .select('id, generation_type, model, prompt, result_video_url, created_at')
          .eq('generation_type', 'image-to-video')
          .order('created_at', { ascending: false })
          .limit(12);

        if (error) {
          throw error;
        }

        setHistoryItems((data ?? []) as VideoGenerationHistoryItem[]);
      } catch (error) {
        // Supabase errors are plain objects with a message, not Error instances.
        const message = (error as { message?: string } | null)?.message;
        console.error('Failed to load image-to-video history:', message || JSON.stringify(error) || error);
        setHistoryError('Unable to load image-to-video history. Apply the updated SQL if the new generation_type column is missing.');
      } finally {
        setIsHistoryLoading(false);
      }
    }

    fetchHistory();
  }, []);

  const handleSelectImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0] ?? null;
    setImageFile(nextFile);
    setGenerationError(null);
  };

  const handleGenerate = async () => {
    if (!imageFile || !prompt.trim() || isGenerating) {
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);
    setGeneratedVideoUrl(null);

    try {
      const payload = {
        model: selectedModel,
        prompt,
        image: imageFile,
        aspect_ratio: activeAspectRatio,
        duration,
        ...(selectedModelConfig.capabilities.audio ? { generate_audio: generateAudio } : {}),
        ...(selectedModelConfig.capabilities.resolution ? { resolution: activeResolution } : {}),
        ...(selectedModelConfig.capabilities.cfgScale && cfgScale.trim() ? { cfg_scale: Number(cfgScale) } : {}),
        ...(selectedModelConfig.capabilities.shotType && shotType.trim() ? { shot_type: shotType } : {}),
        ...(selectedModelConfig.capabilities.promptExpansion ? { enable_prompt_expansion: enablePromptExpansion } : {}),
        ...(selectedModelConfig.capabilities.seed && seed.trim() ? { seed: Number(seed) } : {}),
      };

      const response = await generateImageToVideo(payload);
      setGeneratedVideoUrl(response.video_url);
      setActiveHistoryTab('Video');
      setHistoryItems((current) => [
        {
          id: Date.now(),
          generation_type: 'image-to-video',
          model: response.model,
          prompt,
          result_video_url: response.video_url,
          created_at: new Date().toISOString(),
        },
        ...current,
      ]);
    } catch (error) {
      console.error(error);
      setGenerationError(error instanceof Error ? error : 'Image to video generation failed');
    } finally {
      setIsGenerating(false);
    }
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  const canGenerate =
    Boolean(imageFile && prompt.trim()) &&
    !isGenerating &&
    isDurationAccepted(duration, maxDuration, minDuration);

  return (
    <div className="flex flex-col lg:flex-row gap-5 h-full">
        {/* Left: every input in one container, Create pinned in its footer */}
        <div className="w-full lg:w-96 shrink-0 space-y-4">
          <ControlsCard
            className="w-full"
            footer={
              <>
                <ErrorBanner error={generationError} onDismiss={() => setGenerationError(null)} compact className="rounded-lg" />
                <RunButton
                  onClick={handleGenerate}
                  disabled={!canGenerate}
                  ready={canGenerate}
                  className="bg-blue-600 text-white hover:bg-blue-500"
                >
                  {isGenerating ? 'Generating Video...' : 'Create'}
                </RunButton>
                <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                  <span className="font-semibold text-zinc-400">200 credits</span> per video
                </p>
              </>
            }
          >
            <VideoModelCombobox
              models={VIDEO_MODELS}
              value={selectedModel}
              onChange={(id) => setSelectedModel(id as ImageToVideoModel)}
            />

            <input
              ref={fileInputRef}
              id="i2v-image"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleSelectImage}
            />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start frame" htmlFor="i2v-image">
                <button
                  type="button"
                  onClick={openFilePicker}
                  className={cn(
                    FIELD_BOX,
                    'group relative flex aspect-4/3 w-full flex-col items-center justify-center overflow-hidden text-center',
                    !imagePreviewUrl && 'border-dashed border-zinc-700 hover:border-blue-500/60'
                  )}
                >
                  {imagePreviewUrl ? (
                    <>
                      <img src={imagePreviewUrl} alt="Start frame" className="absolute inset-0 h-full w-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-2 py-1 text-[10px] font-semibold text-zinc-200 opacity-0 transition-opacity group-hover:opacity-100">
                        Replace {imageFile?.name}
                      </span>
                    </>
                  ) : (
                    <>
                      <LucideImage size={18} className="mb-1 text-zinc-500 transition-colors group-hover:text-blue-400" aria-hidden />
                      <span className="text-xs font-medium text-zinc-300">Upload image</span>
                      <span className="text-[10px] text-zinc-500">PNG, JPG, WEBP</span>
                    </>
                  )}
                </button>
              </Field>
              <Field label="End frame">
                <div
                  className={cn(FIELD_BOX, 'flex aspect-4/3 w-full cursor-not-allowed flex-col items-center justify-center border-dashed text-center opacity-40')}
                  title="End frames are not supported yet"
                >
                  <Plus size={16} className="mb-1 text-zinc-600" aria-hidden />
                  <span className="text-[10px] font-semibold text-zinc-500">Optional · soon</span>
                </div>
              </Field>
            </div>

            <Field label="Prompt" htmlFor="i2v-prompt">
              <textarea
                id="i2v-prompt"
                rows={3}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Describe the motion, camera movement, and scene changes you want from this image."
                className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
              />
            </Field>

            <FieldGroup>
              <DurationSlider
                id="i2v-duration"
                value={duration}
                onChange={setDuration}
                maxAccepted={maxDuration}
                minAccepted={minDuration}
                accentClass="accent-blue-500"
              />

              {(caps.resolution || caps.shotType) && (
                <div className={cn('grid gap-2', caps.resolution && caps.shotType && 'grid-cols-2')}>
                  {caps.resolution && (
                    <Field label="Resolution" id="i2v-resolution">
                      <Segmented
                        labelledBy="i2v-resolution"
                        options={resolutionOptions(resolutionChoices)}
                        value={activeResolution}
                        onChange={setResolution}
                      />
                    </Field>
                  )}
                  {caps.shotType && (
                    <Field label="Shot type" htmlFor="i2v-shot">
                      <input
                        id="i2v-shot"
                        value={shotType}
                        onChange={(event) => setShotType(event.target.value)}
                        placeholder="customize"
                        className={cn(FIELD_BOX, 'h-9 w-full px-3 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
                      />
                    </Field>
                  )}
                </div>
              )}

              {aspectRatioOptions ? (
                <Field label="Aspect ratio" id="i2v-aspect">
                  <Segmented
                    labelledBy="i2v-aspect"
                    options={aspectRatioOptions}
                    value={activeAspectRatio}
                    onChange={setAspectRatio}
                  />
                </Field>
              ) : (
                <p className="text-[11px] text-zinc-500">Aspect ratio follows your start frame.</p>
              )}

              {caps.cfgScale && (
                <SliderField
                  id="i2v-cfg"
                  label="CFG scale"
                  value={Number(cfgScale) || 0}
                  display={(Number(cfgScale) || 0).toFixed(1)}
                  min={0}
                  max={1}
                  step={0.1}
                  onChange={(value) => setCfgScale(String(value))}
                  accentClass="accent-blue-500"
                />
              )}

              {caps.seed && (
                <Field label="Seed" htmlFor="i2v-seed">
                  <input
                    id="i2v-seed"
                    type="number"
                    min="0"
                    value={seed}
                    onChange={(event) => setSeed(event.target.value)}
                    placeholder="Random"
                    className={cn(FIELD_BOX, 'h-9 w-full px-3 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
                  />
                </Field>
              )}

              {caps.nativeAudio && (
                <p className="text-[11px] text-zinc-500">This model always adds synchronized stereo audio.</p>
              )}

              {(caps.audio || caps.promptExpansion) && (
                <div className="space-y-2.5">
                  {caps.audio && <ToggleRow label="Generate audio" checked={generateAudio} onChange={setGenerateAudio} />}
                  {caps.promptExpansion && (
                    <ToggleRow label="Prompt expansion" checked={enablePromptExpansion} onChange={setEnablePromptExpansion} />
                  )}
                </div>
              )}
            </FieldGroup>
          </ControlsCard>

          {generatedVideoUrl && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
              <video src={generatedVideoUrl} controls className="w-full rounded-xl border border-zinc-800" />
            </div>
          )}
        </div>

        {/* --- Column 3: History/Gallery Panel --- */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
            <div className="flex gap-6">
               <button 
                  onClick={() => setActiveHistoryTab('Video')}
                  className={`text-sm font-bold relative pb-2 transition-colors flex items-center gap-1.5 ${
                    activeHistoryTab === 'Video' ? "text-white border-b-2 border-blue-500" : "text-zinc-500 hover:text-zinc-300"
                  }`}
               >
                  <Video size={14} />
                  Video
               </button>
               <button 
                  onClick={() => setActiveHistoryTab('Image')}
                  className={`text-sm font-bold relative pb-2 transition-colors flex items-center gap-1.5 ${
                    activeHistoryTab === 'Image' ? "text-white border-b-2 border-blue-500" : "text-zinc-500 hover:text-zinc-300"
                  }`}
               >
                  <LucideImage size={14} />
                  Image
               </button>
               <button 
                  onClick={() => setActiveHistoryTab('Album')}
                  className={`text-sm font-bold relative pb-2 transition-colors flex items-center gap-1.5 ${
                    activeHistoryTab === 'Album' ? "text-white border-b-2 border-blue-500" : "text-zinc-500 hover:text-zinc-300"
                  }`}
               >
                  <Layers size={14} />
                  Album
               </button>
            </div>
            <button className="text-[11px] font-bold text-zinc-400 hover:text-white flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 px-3 py-1 rounded-lg transition-colors group">
               <Sparkles size={12} className="text-zinc-600 group-hover:text-zinc-400" />
               Feedback
            </button>
          </div>

          <div className="flex items-center gap-2">
             <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" size={14} />
                <input 
                  type="text" 
                  aria-label={`Search ${activeHistoryTab} assets`}
                  placeholder={`Search ${activeHistoryTab} assets...`}
                  className="w-full bg-zinc-900/50 border border-zinc-800 rounded-xl pl-9 pr-4 py-2 text-xs text-zinc-400 focus:outline-none focus:border-zinc-700"
                />
             </div>
             <button type="button" title="Filter by date" className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-all">
                <Calendar size={16} />
             </button>
             <button type="button" title="Filter by favorites" className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-all">
                <Star size={16} />
             </button>
          </div>

          <div className="flex-1 bg-zinc-950/50 border border-zinc-900 rounded-3xl p-6 overflow-hidden">
            {activeHistoryTab === 'Video' && (
              <div className="h-full flex flex-col gap-4">
                <ErrorBanner error={historyError} className="rounded-xl text-red-200" />

                {isHistoryLoading ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">Loading recent videos...</div>
                ) : historyItems.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto pr-1">
                    {historyItems.map((item) => (
                      item.result_video_url ? <AssetCard key={item.id} id={item.id} type="video" url={item.result_video_url} /> : null
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3">
                    <h3 className="text-lg font-bold text-white uppercase tracking-wider">No Videos Found</h3>
                    <p className="text-sm text-zinc-500 max-w-60">Generate your first image-to-video clip and it will appear here.</p>
                  </div>
                )}
              </div>
            )}

            {activeHistoryTab === 'Image' && (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-4">
                {imagePreviewUrl ? (
                  <>
                    <img src={imagePreviewUrl} alt="Current source" className="max-h-80 w-full object-contain rounded-2xl border border-zinc-800 bg-black" />
                    <p className="text-sm text-zinc-400">Current source image preview</p>
                  </>
                ) : (
                  <>
                    <div className="w-20 h-20 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-600">
                      <LucideImage size={28} />
                    </div>
                    <p className="text-sm text-zinc-500 max-w-60">Upload an image to preview the source frame here before generation.</p>
                  </>
                )}
              </div>
            )}

            {activeHistoryTab === 'Album' && (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-3">
                <h3 className="text-lg font-bold text-white uppercase tracking-wider">Empty Album</h3>
                <p className="text-sm text-zinc-500 max-w-60">Album support is not wired into image-to-video yet.</p>
              </div>
            )}
          </div>
          
          <div className="flex items-center gap-4 px-2">
             <Search size={14} className="text-zinc-600" />
             <div className="flex-1 h-1 bg-zinc-900 rounded-full relative">
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 bg-zinc-700 rounded-full border-2 border-black" />
             </div>
          </div>
        </div>
      </div>
  );
}
