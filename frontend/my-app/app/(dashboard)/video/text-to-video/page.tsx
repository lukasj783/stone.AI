"use client";
import React, { useState } from 'react';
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
import VideoModelPicker from '@/components/workspace/video/VideoModelPicker';
import { asDisplayError, readApiError } from '@/lib/api/errors';

type ModelCapabilities = {
  audio?: boolean;
  resolution?: boolean;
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
  color: string;
  tag?: string;
  tagColor?: string;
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
    id: 'kwaivgi/kling-v3.0-pro/text-to-video',
    name: 'Kling 3.0 Pro',
    description: 'The highest motion quality, and is consistent over long duration',
    tag: 'NEW',
    tagColor: 'bg-orange-500',
    color: 'bg-orange-500',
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
    color: 'bg-emerald-500',
    capabilities: {},
  },
  {
    id: 'google/veo3',
    name: 'Veo 3',
    description: 'Advanced temporal consistency and artistic style control',
    tag: 'BETA',
    tagColor: 'bg-blue-500',
    color: 'bg-blue-500',
    capabilities: {
      audio: true,
      resolution: true,
    },
  },
  {
    id: 'google/veo3.1-fast/text-to-video',
    name: 'Veo 3.1 Fast',
    description: 'High-speed generation with high fidelity',
    color: 'bg-indigo-500',
    capabilities: {
      audio: true,
      resolution: true,
    },
  },
  {
    id: 'google/veo3.1-lite/text-to-video',
    name: 'Veo 3.1 Lite',
    description: 'Lightweight generation for fast turnarounds',
    color: 'bg-indigo-400',
    capabilities: {
      resolution: true,
    },
  },
  {
    id: 'alibaba/wan-2.7/text-to-video',
    name: 'Wan 2.7',
    description: 'Top-tier motion consistency and image prompt expansion',
    color: 'bg-yellow-500',
    capabilities: {
      resolution: true,
      promptExpansion: true,
      seed: true,
    },
  },
];

/** The longest duration the backend accepts for text-to-video (CreateVideoRequest.duration, le=30). */
const MAX_DURATION_SECONDS = 30;

const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3'];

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

  const handleGenerate = async () => {
    if (!prompt.trim() || isLoading) return;

    const payload: Record<string, unknown> = {
      model: selectedModel,
      prompt,
      aspect_ratio: aspectRatio,
      duration,
    };

    if (selectedModelConfig.capabilities.audio) {
      payload.generate_audio = generateAudio;
    }

    if (selectedModelConfig.capabilities.resolution) {
      payload.resolution = resolution;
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
      const res = await fetch("http://localhost:8000/video/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });
      
      if (!res.ok) await readApiError(res, "Failed to generate video");
      const data = await res.json();
      setGeneratedVideoUrl(data.video_url);
    } catch (err) {
      console.error(err);
      setError(asDisplayError(err, "Error generating video"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      
      const res = await fetch("http://localhost:8000/video/upload-input", {
        method: "POST",
        body: formData
      });
      if (!res.ok) await readApiError(res, "Upload failed");
      const data = await res.json();
      alert("File uploaded successfully to Supabase input-videos: " + data.url);
    } catch (err) {
      console.error(err);
      setError(asDisplayError(err, "Error uploading file"));
    }
  };

  const caps = selectedModelConfig.capabilities;
  const canCreate = !!prompt.trim() && !isLoading && isDurationAccepted(duration, MAX_DURATION_SECONDS);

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
                {isLoading ? 'Generating...' : 'Create'}
              </RunButton>
              <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                <Sparkles size={11} className="text-emerald-500" aria-hidden />
                <span className="font-semibold text-emerald-500">200 credits</span> per video
              </p>
            </>
          }
        >
          <VideoModelPicker
            models={VIDEO_MODELS.map((model) => ({ ...model, hasAudio: model.capabilities.audio }))}
            value={selectedModel}
            onChange={setSelectedModel}
          />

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
              <div className="flex items-center justify-between px-2 pb-2">
                <label className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-semibold text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300">
                  <Video size={12} aria-hidden />
                  Attach media
                  <input type="file" accept="video/*,image/*" className="hidden" onChange={handleFileUpload} />
                </label>
                <span className="text-[10px] font-semibold tabular-nums text-zinc-600">{prompt.length} / 2000</span>
              </div>
            </div>
          </Field>

          <FieldGroup>
            <DurationSlider
              id="t2v-duration"
              value={duration}
              onChange={setDuration}
              maxAccepted={MAX_DURATION_SECONDS}
              accentClass="accent-emerald-500"
            />

            {(caps.resolution || caps.shotType) && (
              <div className="grid grid-cols-2 gap-2">
                {caps.resolution && (
                  <Field label="Resolution" id="t2v-resolution">
                    <Segmented labelledBy="t2v-resolution" options={['720p', '1080p']} value={resolution} onChange={setResolution} />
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
              <Segmented labelledBy="t2v-aspect" options={ASPECT_RATIOS} value={aspectRatio} onChange={setAspectRatio} />
            </Field>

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
