"use client";
import React, { useEffect, useMemo, useState } from 'react';
import {
  Video,
  Image as LucideImage,
  Layers,
  Search,
  Calendar,
  Star,
  Sparkles,
} from 'lucide-react';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { cn } from '@/lib/utils';
import {
  ControlsCard,
  DurationSlider,
  FIELD_BOX,
  isDurationAccepted,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  SliderField,
  ToggleRow,
} from '@/components/workspace/ControlsForm';
import { VideoModelCombobox } from '@/components/workspace/video/VideoModelCombobox';
import { pickOption, resolutionOptions } from '@/lib/workspace/video-options';
import { asDisplayError } from '@/lib/api/errors';
import { generateTextToVideo, type GenerateTextToVideoPayload } from '@/lib/api/video-generation';
import { ReferenceMediaField } from '@/components/workspace/video/ReferenceMediaField';
import { useReferenceMedia } from '@/components/workspace/video/useReferenceMedia';
import {
  type ReferenceLimits,
  desiredLengths,
  isBusy,
  referenceProblems,
  trimAction,
  urlsOf,
} from '@/lib/workspace/video-references';

/** `value`, once it has stopped changing for `delayMs`. */
function useSettledValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

type ModelCapabilities = {
  /** Has a "Generate audio" switch. */
  audio?: boolean;
  /** Always renders audio, with no switch for it. */
  nativeAudio?: boolean;
  resolution?: boolean;
  /** Resolutions the model takes; 720p and 1080p unless given. */
  resolutions?: readonly string[];
  /** Aspect ratios the model takes; 16:9, 9:16, 1:1 and 4:3 unless given. */
  aspectRatios?: readonly string[];
  /** Shortest clip the model renders, in seconds; 1 unless given. */
  minDuration?: number;
  /** Longest clip the model renders, in seconds; 30 unless given. */
  maxDuration?: number;
  /** The one resolution the model renders, when it offers no choice. */
  fixedResolution?: string;
  /** Reference images, videos and audio the model takes; none unless given. */
  references?: ReferenceLimits;
  cfgScale?: boolean;
  shotType?: boolean;
  promptExpansion?: boolean;
  seed?: boolean;
  multiPrompt?: boolean;
  elementList?: boolean;
};

type VideoModelOption = {
  id: string;
  name: string;
  description: string;
  tag?: string;
  capabilities: ModelCapabilities;
};

function parseLines(value: string) {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
}

const VIDEO_MODELS: VideoModelOption[] = [
  {
    id: 'alibaba/happywan/text-to-video',
    name: 'HappyWan',
    description: 'Alibaba’s Wan 4.0: one continuous 2–45s clip with audio, up to 1080p, guided by up to 50 images, 10 videos and 10 audio clips',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p'],
      aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
      minDuration: 2,
      maxDuration: 45,
      // Sent to HappyWan's reference-to-video endpoint; reference video seconds are billed on top of the clip's.
      references: {
        images: 50, videos: 10, audios: 10, tokenStyle: 'plain',
        videoClipSeconds: [2, 45], audioClipSeconds: [2, 45], maxVideoSeconds: 45, maxAudioSeconds: 45,
      },
    },
  },
  {
    id: 'sand-ai/magi-2/text-to-video',
    name: 'MAGI-2 Preview',
    description: '4–30s clips at 1080p with audio, guided by up to 10 images, 5 videos and 5 audio clips; put dialogue in quotation marks',
    tag: 'NEW',
    capabilities: {
      audio: true,
      fixedResolution: '1080p',
      aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
      minDuration: 4,
      // Sent to MAGI-2's reference-to-video endpoint. Its prompt names no references: say what each is for.
      references: {
        images: 10, videos: 5, audios: 5, tokenStyle: null,
        videoClipSeconds: [2, 30], audioClipSeconds: [2, 30], maxVideoSeconds: 30, maxAudioSeconds: 30,
      },
    },
  },
  {
    id: 'bytedance/seedance-2.5/text-to-video',
    name: 'Seedance 2.5',
    description: 'Cinematic motion with native audio, 4–30s up to 4K',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p', '4k'],
      aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
      minDuration: 4,
      references: {
        images: 30, videos: 10, audios: 10, tokenStyle: 'spaced', maxVideoSeconds: 30, maxAudioSeconds: 30,
      },
    },
  },
  {
    id: 'kwaivgi/kling-v4.0/text-to-video',
    name: 'Kling 4.0',
    description: '3–30s clips up to 4K with built-in stereo audio and 21:9 framing',
    tag: 'NEW',
    capabilities: {
      nativeAudio: true,
      resolution: true,
      resolutions: ['720p', '1080p', '4k'],
      aspectRatios: ['16:9', '9:16', '1:1', '21:9'],
      minDuration: 3,
      // Sent to Kling's reference-to-video endpoint; videos past 30s in all are trimmed, not refused.
      references: {
        images: 10, videos: 5, audios: 3, tokenStyle: 'joined', audioClipSeconds: [5, 30], keepsOriginalSound: true,
      },
    },
  },
  {
    id: 'alibaba/wan-3.0/text-to-video',
    name: 'Wan 3.0',
    description: 'Low-cost 2–30s clips with audio, prompt expansion and seed',
    tag: 'NEW',
    capabilities: {
      audio: true,
      resolution: true,
      resolutions: ['480p', '720p', '1080p'],
      minDuration: 2,
      promptExpansion: true,
      seed: true,
      // Sent to Wan's reference-to-video endpoint.
      references: {
        images: 10, videos: 5, audios: 5, tokenStyle: 'plain',
        videoClipSeconds: [1, 15], maxVideoSeconds: 15, maxAudioSeconds: 15, maxVideoPlusOutputSeconds: 30,
      },
    },
  },
  {
    id: 'kwaivgi/kling-v3.0-pro/text-to-video',
    name: 'Kling 3.0 Pro',
    description: 'The highest motion quality, and is consistent over long duration',
    capabilities: {
      audio: true,
      cfgScale: true,
      shotType: true,
      multiPrompt: true,
      elementList: true,
    },
  },
  {
    id: 'kwaivgi/kling-v2.6-std/text-to-video',
    name: 'Kling 2.6 Std',
    description: 'Optimized for high-fidelity video generation with excellent motion',
    capabilities: {},
  },
  {
    id: 'google/veo3',
    name: 'Veo 3',
    description: 'Advanced temporal consistency and artistic style control',
    tag: 'BETA',
    capabilities: {
      audio: true,
      resolution: true,
    },
  },
  {
    id: 'google/veo3.1-fast/text-to-video',
    name: 'Veo 3.1 Fast',
    description: 'High-speed generation with high fidelity',
    capabilities: {
      audio: true,
      resolution: true,
    },
  },
  {
    id: 'google/veo3.1-lite/text-to-video',
    name: 'Veo 3.1 Lite',
    description: 'Lightweight generation for fast turnarounds',
    capabilities: {
      resolution: true,
    },
  },
  {
    id: 'alibaba/wan-2.7/text-to-video',
    name: 'Wan 2.7',
    description: 'Top-tier motion consistency and image prompt expansion',
    capabilities: {
      resolution: true,
      promptExpansion: true,
      seed: true,
      // One audio track to guide the video.
      references: { images: 0, videos: 0, audios: 1, tokenStyle: null },
    },
  },
];

/** The longest clip a model takes unless its entry gives its own (the backend checks each model's limit). */
const MAX_DURATION_SECONDS = 30;

const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3'];
const RESOLUTIONS = ['720p', '1080p'];

const SHOT_TYPES = [
  { value: '', label: 'Auto' },
  { value: 'close-up', label: 'Close-up' },
  { value: 'medium', label: 'Medium' },
  { value: 'wide', label: 'Wide' },
];

export default function TextToVideoPage() {
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [activeHistoryTab, setActiveHistoryTab] = useState('Video');
  const [selectedModel, setSelectedModel] = useState('kwaivgi/kling-v2.6-std/text-to-video');
  const [prompt, setPrompt] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | Error | null>(null);
  
  // Settings States
  const [duration, setDuration] = useState(5);
  const [generateAudio, setGenerateAudio] = useState<boolean>(false);
  const [resolution, setResolution] = useState('720p');
  const [cfgScale, setCfgScale] = useState(0.5);
  const [shotType, setShotType] = useState('');
  const [enablePromptExpansion, setEnablePromptExpansion] = useState(false);
  const [seed, setSeed] = useState('');
  const [multiPromptInput, setMultiPromptInput] = useState('');
  const [elementListInput, setElementListInput] = useState('');

  const selectedModelConfig = VIDEO_MODELS.find((model) => model.id === selectedModel) ?? VIDEO_MODELS[0];
  const caps = selectedModelConfig.capabilities;
  const resolutionChoices = caps.resolutions ?? RESOLUTIONS;
  const aspectRatioChoices = caps.aspectRatios ?? ASPECT_RATIOS;
  // A choice the newly picked model doesn't offer falls back to one it does.
  const activeResolution = pickOption(resolution, resolutionChoices, '720p');
  const activeAspectRatio = pickOption(aspectRatio, aspectRatioChoices, '16:9');
  const minDuration = caps.minDuration ?? 1;
  const maxDuration = caps.maxDuration ?? MAX_DURATION_SECONDS;

  const references = useReferenceMedia();
  const [keepOriginalSound, setKeepOriginalSound] = useState(false);
  // A file being read or trimmed has no settled length yet, so it is not measured against the limits.
  const settledReferences = references.items.map((item) => (isBusy(item) ? { ...item, seconds: undefined } : item));
  const referenceIssues = referenceProblems(caps.references, settledReferences, duration, selectedModelConfig.name);
  const referencesTrimming = references.items.some((item) => item.status === 'trimming');
  const referencesBusy = references.items.some(isBusy);
  const showReferences = Boolean(caps.references) || references.items.length > 0;

  // Fit each video and audio reference to what the model takes: send it whole, ask before its
  // first cut, cut it once the user agrees; redo it when the model or (after the slider settles)
  // the duration changes the room it has.
  const trimDuration = useSettledValue(duration, 600);
  const { items: referenceItems, trim, restore, upload } = references;
  // The budget is shared, so nothing is decided until every length is known.
  const allLengthsRead = !referenceItems.some((item) => item.status === 'reading');
  const wantedLengths = useMemo(
    () => (allLengthsRead ? desiredLengths(caps.references, referenceItems, trimDuration) : new Map<string, number>()),
    [allLengthsRead, caps.references, referenceItems, trimDuration],
  );
  /** Files too long for this model, waiting for the user to allow a cut, with the length they would be cut to. */
  const trimQuestions = new Map<string, number>();
  for (const item of referenceItems) {
    if (item.kind === 'image' || (item.status !== 'pending' && item.status !== 'ready')) continue;
    const target = wantedLengths.get(item.id);
    if (target !== undefined && trimAction(item, target) === 'ask') trimQuestions.set(item.id, target);
  }

  useEffect(() => {
    if (!allLengthsRead) return;
    for (const item of referenceItems) {
      if (item.kind === 'image' || (item.status !== 'pending' && item.status !== 'ready')) continue;
      const target = wantedLengths.get(item.id);
      const action = trimAction(item, target);
      if (action === 'ask') continue; // the row asks; the file waits unsent until answered
      if (action === 'trim' && target !== undefined) trim(item.id, item.kind, target);
      else if (action === 'restore') restore(item.id, item.kind);
      else if (item.status === 'pending') upload(item.id, item.kind);
    }
  }, [allLengthsRead, referenceItems, wantedLengths, trim, restore, upload]);

  const insertToken = (token: string) => {
    setPrompt((current) => (current.trim() ? `${current.trimEnd()} ${token} ` : `${token} `));
  };

  const handleGenerate = async () => {
    if (!canCreate) return;

    const payload: GenerateTextToVideoPayload = {
      model: selectedModel,
      prompt,
      aspect_ratio: activeAspectRatio,
      duration,
    };

    if (caps.references) {
      const images = urlsOf(references.items, 'image');
      const videos = urlsOf(references.items, 'video');
      const audios = urlsOf(references.items, 'audio');
      if (images.length) payload.reference_images = images;
      if (videos.length) payload.reference_videos = videos;
      if (audios.length) payload.reference_audios = audios;
      if (videos.length && caps.references.keepsOriginalSound) payload.keep_original_sound = keepOriginalSound;
    }

    if (selectedModelConfig.capabilities.audio) {
      payload.generate_audio = generateAudio;
    }

    if (selectedModelConfig.capabilities.resolution) {
      payload.resolution = activeResolution;
    }

    if (selectedModelConfig.capabilities.cfgScale) {
      payload.cfg_scale = cfgScale;
    }

    if (selectedModelConfig.capabilities.shotType && shotType) {
      payload.shot_type = shotType;
    }

    if (selectedModelConfig.capabilities.promptExpansion) {
      payload.enable_prompt_expansion = enablePromptExpansion;
    }

    if (selectedModelConfig.capabilities.seed && seed.trim()) {
      payload.seed = Number(seed);
    }

    if (selectedModelConfig.capabilities.multiPrompt) {
      const multiPrompt = parseLines(multiPromptInput);
      if (multiPrompt.length > 0) {
        payload.multi_prompt = multiPrompt;
      }
    }

    if (selectedModelConfig.capabilities.elementList) {
      const elementList = parseLines(elementListInput);
      if (elementList.length > 0) {
        payload.element_list = elementList;
      }
    }
    
    setIsLoading(true);
    setGeneratedVideoUrl(null);
    setError(null);
    try {
      const data = await generateTextToVideo(payload);
      setGeneratedVideoUrl(data.video_url);
    } catch (err) {
      console.error(err);
      setError(asDisplayError(err, "Error generating video"));
    } finally {
      setIsLoading(false);
    }
  };

  const canCreate =
    !!prompt.trim() &&
    !isLoading &&
    isDurationAccepted(duration, maxDuration, minDuration) &&
    !referencesBusy &&
    referenceIssues.length === 0;

  return (
    <div className="flex flex-col lg:flex-row gap-5 h-full">
        {/* Left: every input in one container, Create pinned in its footer */}
        <ControlsCard
          className="w-full lg:w-96 shrink-0"
          footer={
            <>
              <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="rounded-lg" />
              <RunButton
                onClick={handleGenerate}
                disabled={!canCreate}
                ready={canCreate}
                className="bg-emerald-600 text-white hover:bg-emerald-500"
              >
                {isLoading
                  ? 'Generating...'
                  : trimQuestions.size > 0
                    ? 'Answer the trim question first'
                    : referencesTrimming ? 'Trimming references…' : referencesBusy ? 'Uploading references…' : 'Create'}
              </RunButton>
              <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                <Sparkles size={11} className="text-emerald-500" aria-hidden />
                <span className="font-semibold text-emerald-500">200 credits</span> per video
              </p>
            </>
          }
        >
          <VideoModelCombobox models={VIDEO_MODELS} value={selectedModel} onChange={setSelectedModel} />

          <Field label="Prompt" htmlFor="t2v-prompt">
            <div className={cn(FIELD_BOX, 'focus-within:border-zinc-600')}>
              <textarea
                id="t2v-prompt"
                rows={4}
                maxLength={2000}
                className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                placeholder="Describe your video. For example: A 3D image of a little girl, wearing a flight jacket, skateboarding in a park."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <div className="flex items-center justify-end px-2 pb-2">
                <span className="text-[10px] font-semibold tabular-nums text-zinc-600">{prompt.length} / 2000</span>
              </div>
            </div>
          </Field>

          {showReferences && (
            <ReferenceMediaField
              limits={caps.references}
              items={references.items}
              onAdd={references.add}
              onRemove={references.remove}
              modelName={selectedModelConfig.name}
              trimQuestions={trimQuestions}
              onUseFull={(id, kind) => references.restore(id, kind, true)}
              onTrim={references.approveTrim}
              onInsertToken={insertToken}
              problems={referenceIssues}
              keepOriginalSound={keepOriginalSound}
              onKeepOriginalSoundChange={setKeepOriginalSound}
            />
          )}

          <FieldGroup>
            <DurationSlider
              id="t2v-duration"
              value={duration}
              onChange={setDuration}
              maxAccepted={maxDuration}
              minAccepted={minDuration}
              accentClass="accent-emerald-500"
            />

            {(caps.resolution || caps.shotType) && (
              <div className={cn('grid gap-2', caps.resolution && caps.shotType && 'grid-cols-2')}>
                {caps.resolution && (
                  <Field label="Resolution" id="t2v-resolution">
                    <Segmented
                      labelledBy="t2v-resolution"
                      options={resolutionOptions(resolutionChoices)}
                      value={activeResolution}
                      onChange={setResolution}
                    />
                  </Field>
                )}
                {caps.shotType && (
                  <Field label="Shot type" htmlFor="t2v-shot">
                    <SelectField id="t2v-shot" value={shotType} onChange={setShotType} options={SHOT_TYPES} />
                  </Field>
                )}
              </div>
            )}

            <Field label="Aspect ratio" id="t2v-aspect">
              <Segmented
                labelledBy="t2v-aspect"
                options={aspectRatioChoices}
                value={activeAspectRatio}
                onChange={setAspectRatio}
              />
            </Field>

            {caps.nativeAudio && (
              <p className="text-[11px] text-zinc-500">This model always adds synchronized stereo audio.</p>
            )}

            {caps.cfgScale && (
              <SliderField
                id="t2v-cfg"
                label="CFG scale"
                value={cfgScale}
                display={cfgScale.toFixed(1)}
                min={0}
                max={1}
                step={0.1}
                onChange={setCfgScale}
                accentClass="accent-emerald-500"
              />
            )}

            {caps.seed && (
              <Field label="Seed" htmlFor="t2v-seed">
                <input
                  id="t2v-seed"
                  type="number"
                  min="0"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  placeholder="Random"
                  className={cn(FIELD_BOX, 'h-9 w-full px-3 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
                />
              </Field>
            )}

            {(caps.audio || caps.promptExpansion) && (
              <div className="space-y-2.5">
                {caps.audio && <ToggleRow label="Generate audio" checked={generateAudio} onChange={setGenerateAudio} />}
                {caps.promptExpansion && (
                  <ToggleRow label="Prompt expansion" checked={enablePromptExpansion} onChange={setEnablePromptExpansion} />
                )}
              </div>
            )}

            {caps.multiPrompt && (
              <Field label="Multi prompt" htmlFor="t2v-multi">
                <textarea
                  id="t2v-multi"
                  rows={2}
                  value={multiPromptInput}
                  onChange={(e) => setMultiPromptInput(e.target.value)}
                  placeholder="One prompt per line"
                  className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
                />
              </Field>
            )}

            {caps.elementList && (
              <Field label="Element list" htmlFor="t2v-elements">
                <textarea
                  id="t2v-elements"
                  rows={2}
                  value={elementListInput}
                  onChange={(e) => setElementListInput(e.target.value)}
                  placeholder="One element per line"
                  className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
                />
              </Field>
            )}
          </FieldGroup>
        </ControlsCard>

        {/* --- Column 3: History/Gallery Panel --- */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {/* Header & Tabs */}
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

          {/* Filtering & Search */}
          <div className="flex items-center gap-2">
             <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" size={14} />
                <input 
                  type="text" 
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

          {/* Empty State / Content */}
          <div className="flex-1 bg-zinc-950/50 border border-zinc-900 rounded-3xl flex flex-col items-center justify-center p-8 text-center space-y-6 overflow-hidden relative">
            {generatedVideoUrl ? (
              <video 
                src={generatedVideoUrl} 
                controls 
                autoPlay 
                loop 
                className="w-full h-full object-contain"
              />
            ) : (
              <>
                <div className="relative">
                    <div className="absolute inset-0 bg-blue-500/10 blur-3xl rounded-full" />
                    <img 
                       src="https://api.dicebear.com/7.x/bottts/svg?seed=magic" 
                       alt="Mascot" 
                       className="w-48 h-48 relative z-10 drop-shadow-2xl grayscale brightness-75 opacity-50 contrast-125"
                    />
                    <div className="absolute -top-4 -right-4 p-2 bg-zinc-900 border border-zinc-800 rounded-xl animate-bounce">
                       <Star className="text-yellow-500" size={16} fill="currentColor" />
                    </div>
                </div>
                
                <div className="space-y-2">
                   <h3 className="text-lg font-bold text-white uppercase tracking-wider">
                     {activeHistoryTab === 'Video' && "No Videos Found"}
                     {activeHistoryTab === 'Image' && "No Images Found"}
                     {activeHistoryTab === 'Album' && "Empty Album"}
                   </h3>
                   <p className="text-sm text-zinc-500 max-w-60 mx-auto">
                     {activeHistoryTab === 'Video' && "Start creating cinematic animations and bring your ideas to screen."}
                     {activeHistoryTab === 'Image' && "Upload or generate images to populate your creative history."}
                     {activeHistoryTab === 'Album' && "Organize your favorite generations into collaborative albums."}
                   </p>
                </div>
              </>
            )}
          </div>
          
          {/* Zoom Slider Mockup */}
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
