"use client";
import React, { useState } from 'react';
import {
  Video,
  Image as LucideImage,
  Layers,
  PlayCircle,
  Volume2,
  Search,
  Calendar,
  Star,
  Loader,
} from 'lucide-react';
import Image from 'next/image';
import VideoTrimmerModal from '@/components/ui/VideoTrimmerModal';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { asDisplayError, readApiError } from '@/lib/api/errors';
import { cn } from '@/lib/utils';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SliderField,
} from '@/components/workspace/ControlsForm';
import VideoModelPicker from '@/components/workspace/video/VideoModelPicker';

const checkVideoDuration = (file: File): Promise<number> => {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      window.URL.revokeObjectURL(video.src);
      resolve(video.duration);
    };
    video.onerror = () => reject('Failed to load video metadata');
    video.src = URL.createObjectURL(file);
  });
};

/** Classes for an upload tile: dashed while empty, a framed preview once filled. */
const mediaTile = (filled: boolean, aspect: string) =>
  cn(
    FIELD_BOX,
    'group relative flex w-full cursor-pointer flex-col items-center justify-center overflow-hidden text-center',
    aspect,
    !filled && 'border-dashed border-zinc-700 hover:border-zinc-500'
  );

function EmptyTile({ icon, title, hint }: { icon: React.ReactNode; title: string; hint?: string }) {
  return (
    <span className="flex flex-col items-center gap-1 p-2 text-zinc-500 transition-colors group-hover:text-zinc-300">
      {icon}
      <span className="text-xs font-medium text-zinc-300">{title}</span>
      {hint && <span className="text-[10px] text-zinc-500">{hint}</span>}
    </span>
  );
}

function ChangeHint({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute top-1.5 right-1.5 rounded-md bg-black/70 px-2 py-1 text-[10px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100">
      {children}
    </span>
  );
}

function AudioField({ label, file, onChange }: { label: string; file: File | null; onChange: (file: File | null) => void }) {
  return (
    <Field label={label}>
      <label className={cn(mediaTile(!!file, ''), 'min-h-14 gap-1 px-2 py-2')}>
        <input type="file" accept="audio/mp3,audio/wav,audio/mpeg" className="hidden" onChange={(e) => onChange(e.target.files?.[0] || null)} />
        {file ? (
          <span className="w-full" onClick={(e) => e.preventDefault()}>
            <audio controls src={URL.createObjectURL(file)} className="h-8 w-full" />
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 group-hover:text-zinc-200">
            <Volume2 size={14} aria-hidden />
            Upload audio
          </span>
        )}
      </label>
    </Field>
  );
}

export default function VideoToVideoPage() {
  const [activeHistoryTab, setActiveHistoryTab] = useState('Video');
  const [selectedModel, setSelectedModel] = useState('kwaivgi/kling-v3.0-std/motion-control');
  const [activeFeatureTab, setActiveFeatureTab] = useState<'Motion Transfer' | 'Lip Sync'>('Motion Transfer');
  // Shown in the form but not sent yet: neither endpoint takes these.
  const [styleStrength, setStyleStrength] = useState(70);
  const [preserveContent, setPreserveContent] = useState(30);
  const [prompt, setPrompt] = useState("");
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [referenceVideo, setReferenceVideo] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [leftAudio, setLeftAudio] = useState<File | null>(null);
  const [rightAudio, setRightAudio] = useState<File | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [untrimmedVideo, setUntrimmedVideo] = useState<File | null>(null);
  const [generatedVideos, setGeneratedVideos] = useState<string[]>([]);
  const [error, setError] = useState<string | Error | null>(null);
  const [selectedVideoIndex, setSelectedVideoIndex] = useState(0);

  const getMaxDuration = () => {
    if (selectedModel.includes('kling')) return 30;
    if (selectedModel.includes('wan') || selectedModel.includes('animate')) return 120;
    return 60;
  };

  const getMinDuration = () => {
    return 3;
  };

  const isReadyToGenerate = activeFeatureTab === 'Motion Transfer' 
    ? sourceImage && referenceVideo
    : true; // Lipsync validation happens inside the handler

  const handleGenerate = async () => {
    if (!selectedModel) return;
    setError(null);

    if (activeFeatureTab === 'Motion Transfer' && (!sourceImage || !referenceVideo)) {
      setError('Please upload both an image and a video for motion transfer.');
      return;
    }

    if (activeFeatureTab === 'Lip Sync') {
      const isMulti = selectedModel.includes('multi');
      const isVideo = selectedModel.includes('video');
      
      if (isVideo && !referenceVideo) return setError('Video is required.');
      if (!isVideo && !sourceImage) return setError('Image is required.');
      if (isMulti && (!leftAudio || !rightAudio)) return setError('Both left and right audio files are required.');
      if (!isMulti && !audio) return setError('Audio file is required.');
    }

    if (referenceVideo) {
      try {
        const duration = await checkVideoDuration(referenceVideo);
        const maxDur = getMaxDuration();
        if (duration > maxDur) {
          const modelName = models.find(m => m.id === selectedModel)?.name || 'the selected model';
          setError(`The selected video exceeds the maximum allowed duration of ${maxDur} seconds for ${modelName}. Please select a shorter video or trim it.`);
          return;
        }
      } catch (e) {
        console.error('Duration check failed:', e);
      }
    }

    setIsGenerating(true);
    try {
      const formData = new FormData();
      formData.append('model', selectedModel);
      if (prompt) formData.append('prompt', prompt);

      let url = 'http://127.0.0.1:8000/video/motion-transfer';

      if (activeFeatureTab === 'Motion Transfer') {
        if (referenceVideo) formData.append('video', referenceVideo);
        if (sourceImage) formData.append('image', sourceImage);
      } else {
        url = 'http://127.0.0.1:8000/video/lipsync';
        if (sourceImage) formData.append('image', sourceImage);
        if (referenceVideo) formData.append('video', referenceVideo);
        if (audio) formData.append('audio', audio);
        if (leftAudio) formData.append('left_audio', leftAudio);
        if (rightAudio) formData.append('right_audio', rightAudio);
      }

      // Modify this URL if your FastAPI backend runs on a different port/route
      const response = await fetch(url, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) await readApiError(response, 'Generation failed');

      const data = await response.json();
      console.log('Generation started:', data);
      
      const newVideoUrl = data.video_url || data.url || data.output_url || data.output || data.result;
      if (newVideoUrl) {
        setGeneratedVideos((prev) => [newVideoUrl, ...prev]);
        setSelectedVideoIndex(0);
        setActiveHistoryTab('Video');
      }
      
      alert('Generation request was sent successfully!');
    } catch (error: unknown) {
      console.error('Error starting generation:', error);
      setError(asDisplayError(error, 'Failed to start generation. Check the console and make sure the backend is running.'));
    } finally {
      setIsGenerating(false);
    }
  };
  
  const models = [
    { 
      id: 'kwaivgi/kling-v3.0-std/motion-control', 
      name: 'Kling 3 Motion Control', 
      description: 'Advanced motion mapping from a reference video to a source image',
      tag: 'NEW',
      tagColor: 'bg-emerald-500',
      hasAudio: true,
      color: 'bg-emerald-500',
      type: 'motion-transfer'
    },
    { 
      id: 'wavespeed-ai/wan-2.2/animate', 
      name: 'Wan Animate', 
      description: 'High-fidelity temporal consistency mapping for animation',
      color: 'bg-blue-500',
      type: 'motion-transfer'
    },
    { 
      id: 'wavespeed-ai/steady-dancer', 
      name: 'Steady Dance', 
      description: 'Optimized specifically for full body dance motion transfer',
      color: 'bg-purple-500',
      type: 'motion-transfer'
    },
    { 
      id: 'wavespeed-ai/infinitetalk-fast', 
      name: 'InfiniteTalk Fast', 
      description: 'Audio + Image lip sync',
      color: 'bg-emerald-500',
      type: 'lip-sync'
    },
    { 
      id: 'wavespeed-ai/infinitetalk-fast/multi', 
      name: 'InfiniteTalk Fast Multi', 
      description: 'Dual Audio + Image lip sync',
      color: 'bg-blue-500',
      type: 'lip-sync'
    },
    { 
      id: 'wavespeed-ai/infinitetalk-fast/video-to-video', 
      name: 'InfiniteTalk Video-to-Video', 
      description: 'Audio + Video lip sync',
      color: 'bg-purple-500',
      type: 'lip-sync'
    },
    { 
      id: 'wavespeed-ai/infinitetalk/video-to-video-multi', 
      name: 'InfiniteTalk Video Multi', 
      description: 'Dual Audio + Video lip sync',
      color: 'bg-orange-500',
      type: 'lip-sync'
    },
    { 
      id: 'wavespeed-ai/longcat-avatar', 
      name: 'Longcat Avatar', 
      description: 'Audio + Image avatar generation',
      color: 'bg-teal-500',
      type: 'lip-sync'
    }
  ];

  const modelsForTab = (tab: typeof activeFeatureTab) =>
    models.filter((m) => m.type === (tab === 'Motion Transfer' ? 'motion-transfer' : 'lip-sync'));
  const visibleModels = modelsForTab(activeFeatureTab);

  // Switching mode also switches to a model of that mode, so the picker never shows one from the other list.
  const changeFeatureTab = (tab: typeof activeFeatureTab) => {
    setActiveFeatureTab(tab);
    const next = modelsForTab(tab);
    if (!next.some((m) => m.id === selectedModel)) setSelectedModel(next[0].id);
  };

  return (
    <div className="flex flex-col lg:flex-row gap-5 h-full relative">
        {/* Left: every input in one container, Generate pinned in its footer */}
        <ControlsCard
          className="w-full lg:w-96 shrink-0"
          footer={
            <>
              <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="rounded-lg" />
              <RunButton
                onClick={handleGenerate}
                disabled={!isReadyToGenerate || isGenerating}
                ready={!!isReadyToGenerate && !isGenerating}
                className="bg-white text-black shadow-lg shadow-white/10 hover:bg-zinc-200"
              >
                {isGenerating ? (
                  <>
                    <Loader size={16} className="animate-spin" />
                    Generating...
                  </>
                ) : (
                  'Generate New Styles'
                )}
              </RunButton>
            </>
          }
        >
          <Field label="Mode" id="v2v-mode">
            <Segmented
              labelledBy="v2v-mode"
              options={['Motion Transfer', 'Lip Sync']}
              value={activeFeatureTab}
              onChange={changeFeatureTab}
            />
          </Field>

          <VideoModelPicker models={visibleModels} value={selectedModel} onChange={setSelectedModel} />

          <Field label="Prompt (optional)" htmlFor="v2v-prompt">
            <textarea
              id="v2v-prompt"
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A beautiful cinematic motion..."
              className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
            />
          </Field>

          {activeFeatureTab === 'Motion Transfer' && (
            <>
              {untrimmedVideo && (
                <VideoTrimmerModal
                  file={untrimmedVideo}
                  maxDuration={getMaxDuration()}
                  minDuration={getMinDuration()}
                  onClose={() => setUntrimmedVideo(null)}
                  onTrim={(trimmedFile) => {
                    setReferenceVideo(trimmedFile);
                    setUntrimmedVideo(null);
                  }}
                />
              )}
              <div className="grid grid-cols-2 gap-2">
                <Field label="Source image">
                  <label className={mediaTile(!!sourceImage, 'aspect-4/3')}>
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setSourceImage(e.target.files?.[0] || null)} />
                    {sourceImage ? (
                      <>
                        <Image src={URL.createObjectURL(sourceImage)} alt="Source" fill className="object-cover" unoptimized />
                        <ChangeHint>Change image</ChangeHint>
                      </>
                    ) : (
                      <EmptyTile icon={<LucideImage size={18} />} title="Upload image" hint="JPG, PNG, WEBP" />
                    )}
                  </label>
                </Field>
                <Field label="Reference video">
                  <label className={mediaTile(!!referenceVideo, 'aspect-4/3')}>
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => setUntrimmedVideo(e.target.files?.[0] || null)} />
                    {referenceVideo ? (
                      <>
                        <video src={URL.createObjectURL(referenceVideo)} className="h-full w-full object-cover" autoPlay muted loop playsInline />
                        <ChangeHint>Change video</ChangeHint>
                      </>
                    ) : (
                      <EmptyTile icon={<Video size={18} />} title="Upload video" hint="Max 60s, 500MB" />
                    )}
                  </label>
                </Field>
              </div>
            </>
          )}

          {activeFeatureTab === 'Lip Sync' && (
            <>
              {selectedModel.includes('video') ? (
                <Field label="Video">
                  <label className={mediaTile(!!referenceVideo, 'h-32')}>
                    <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => setReferenceVideo(e.target.files?.[0] || null)} />
                    {referenceVideo ? (
                      <>
                        <video src={URL.createObjectURL(referenceVideo)} className="h-full w-full bg-black object-contain" autoPlay muted loop playsInline controls />
                        <ChangeHint>Change video</ChangeHint>
                      </>
                    ) : (
                      <EmptyTile icon={<Video size={18} />} title="Upload video" />
                    )}
                  </label>
                </Field>
              ) : (
                <Field label="Avatar image">
                  <label className={mediaTile(!!sourceImage, 'h-32')}>
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setSourceImage(e.target.files?.[0] || null)} />
                    {sourceImage ? (
                      <>
                        <Image src={URL.createObjectURL(sourceImage)} alt="Source Image Preview for Lipsync" fill className="bg-black object-contain" unoptimized />
                        <ChangeHint>Change image</ChangeHint>
                      </>
                    ) : (
                      <EmptyTile icon={<LucideImage size={18} />} title="Upload avatar or source image" />
                    )}
                  </label>
                </Field>
              )}

              {selectedModel.includes('multi') ? (
                <div className="grid grid-cols-2 gap-2">
                  <AudioField label="Left audio" file={leftAudio} onChange={setLeftAudio} />
                  <AudioField label="Right audio" file={rightAudio} onChange={setRightAudio} />
                </div>
              ) : (
                <AudioField label="Speech audio" file={audio} onChange={setAudio} />
              )}
            </>
          )}

          <FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <SliderField id="v2v-style" label="Style strength" value={styleStrength} display={`${styleStrength}%`} min={0} max={100} onChange={setStyleStrength} accentClass="accent-zinc-400" />
              <SliderField id="v2v-preserve" label="Preserve content" value={preserveContent} display={`${preserveContent}%`} min={0} max={100} onChange={setPreserveContent} accentClass="accent-blue-500" />
            </div>
          </FieldGroup>
        </ControlsCard>

        {/* --- History/Right Panel --- */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
            <div className="flex gap-6">
               <button 
                onClick={() => setActiveHistoryTab('Video')}
                className={`text-sm font-bold transition-colors pb-2 flex items-center gap-2 ${activeHistoryTab === 'Video' ? 'text-white border-b-2 border-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}
               >
                <Video size={14} />
                Video
               </button>
               <button 
                onClick={() => setActiveHistoryTab('Image')}
                className={`text-sm font-bold transition-colors pb-2 flex items-center gap-2 ${activeHistoryTab === 'Image' ? 'text-white border-b-2 border-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}
               >
                <LucideImage size={14} />
                Image
               </button>
               <button 
                onClick={() => setActiveHistoryTab('Album')}
                className={`text-sm font-bold transition-colors pb-2 flex items-center gap-2 ${activeHistoryTab === 'Album' ? 'text-white border-b-2 border-blue-500' : 'text-zinc-500 hover:text-zinc-300'}`}
               >
                <Layers size={14} />
                Album
               </button>
            </div>
            <button className="text-[11px] font-bold text-zinc-400 hover:text-white flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 px-3 py-1 rounded-lg transition-colors">
               Feedback
            </button>
          </div>

          <div className="flex items-center gap-2">
             <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" size={14} />
                <input 
                  type="text" 
                  placeholder="Search assets..." 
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

          <div className={`flex-1 bg-zinc-950/50 border border-zinc-900 rounded-3xl flex flex-col overflow-hidden relative ${activeHistoryTab === 'Video' && generatedVideos.length > 0 ? 'p-5' : 'items-center justify-center p-8 text-center space-y-6'}`}>
             {activeHistoryTab === 'Video' && (
                generatedVideos.length > 0 ? (
                  <div className="w-full h-full flex flex-col gap-4 overflow-hidden">
                    {/* Main Preview Player */}
                    <div className="relative w-full aspect-video bg-black rounded-2xl border border-zinc-800 overflow-hidden shadow-2xl shrink-0 group">
                      <video 
                        key={generatedVideos[selectedVideoIndex]}
                        src={generatedVideos[selectedVideoIndex]} 
                        className="w-full h-full object-contain" 
                        controls 
                        autoPlay 
                        loop 
                        muted 
                        playsInline
                      />
                      <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/10 flex items-center gap-2 pointer-events-none transition-opacity duration-500 group-hover:opacity-0 delay-1000">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_10px_#10b981]"></span>
                        <span className="text-[10px] font-bold text-white uppercase tracking-widest drop-shadow-md">Active Preview</span>
                      </div>
                    </div>
                    
                    {/* Thumbnails Grid */}
                    <div className="w-full grid grid-cols-3 gap-3 overflow-y-auto pb-4 pr-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent">
                      {generatedVideos.map((videoUrl, idx) => (
                        <div 
                          key={idx} 
                          onClick={() => setSelectedVideoIndex(idx)}
                          className={`relative aspect-video rounded-xl overflow-hidden cursor-pointer group transition-all duration-300 border-2 ${selectedVideoIndex === idx ? 'border-blue-500 scale-[0.98]' : 'border-zinc-800 hover:border-zinc-600 hover:scale-[1.02]'}`}
                        >
                          <video 
                            src={videoUrl} 
                            className={`w-full h-full object-cover transition-opacity duration-300 ${selectedVideoIndex === idx ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'}`} 
                            muted 
                            playsInline 
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="opacity-10 grayscale brightness-75 bg-linear-to-b from-transparent via-zinc-800/20 to-transparent p-12 rounded-full">
                        <PlayCircle size={80} className="text-zinc-500" />
                    </div>
                    <div className="space-y-1">
                        <p className="text-sm font-bold text-zinc-400">Transform your videos</p>
                        <p className="text-xs text-zinc-600 max-w-50 font-medium leading-relaxed">Your transformed video assets will appear here.</p>
                    </div>
                  </>
                )
             )}
             {activeHistoryTab === 'Image' && (
                <>
                  <div className="opacity-10 grayscale brightness-75 bg-linear-to-b from-transparent via-zinc-800/20 to-transparent p-12 rounded-full">
                      <LucideImage size={80} className="text-zinc-500" />
                  </div>
                  <div className="space-y-1">
                      <p className="text-sm font-bold text-zinc-400">No Image Assets</p>
                      <p className="text-xs text-zinc-600 max-w-50 font-medium leading-relaxed">Images used for video generation will appear here.</p>
                  </div>
                 </>
             )}
             {activeHistoryTab === 'Album' && (
                <>
                  <div className="opacity-10 grayscale brightness-75 bg-linear-to-b from-transparent via-zinc-800/20 to-transparent p-12 rounded-full">
                      <Layers size={80} className="text-zinc-500" />
                  </div>
                  <div className="space-y-1">
                      <p className="text-sm font-bold text-zinc-400">Empty Album</p>
                      <p className="text-xs text-zinc-600 max-w-50 font-medium leading-relaxed">Your collection of generated assets.</p>
                  </div>
                 </>
             )}
          </div>
        </div>
      </div>
  );
}
