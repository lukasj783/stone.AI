"use client";
/* eslint-disable @next/next/no-img-element -- images are local uploads or provider URLs; next/image adds nothing here */
import React, { useState, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { Upload, Sparkles, Box as BoxIcon, Images, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  SliderField,
  Stepper,
} from '@/components/workspace/ControlsForm';
import { generateMultipleAngle } from '@/lib/api/image-generation';
import HandoffNotice from '@/components/workspace/HandoffNotice';
import { useHandoffImage } from '@/lib/workspace/use-handoff-image';
import type { ClipInfo } from '@/lib/workspace/video-clips';
import { HistoryEmptyState, HistoryPanel, type HistoryTab } from '@/components/workspace/video/HistoryPanel';
import { ClipPreview } from '@/components/workspace/video/ClipPreview';

const ThreeScene = dynamic(() => import('./ThreeScene'), { ssr: false });

/** The Image tools offer images and albums; Video is for the Video tools. */
const IMAGE_HISTORY_TABS: readonly HistoryTab[] = ['Image', 'Album'];

const DEFAULT_PROMPT = 'Generate multiple angles of this character limit the background';

const PRESET_BUTTON =
  'absolute flex items-center justify-center rounded-full border border-zinc-700 font-bold uppercase shadow-lg transition-all';
const presetState = (active: boolean) =>
  active ? 'border-purple-400 bg-purple-500 text-white shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-white';

export default function MultipleAnglePanel() {
  const [prompt, setPrompt] = useState('');
  const [azimuth, setAzimuth] = useState(180);
  const [tilt, setTilt] = useState(15);
  const [numImages, setNumImages] = useState(4);
  // Shown in the form but not sent yet: generateMultipleAngle takes only the image and prompt.
  const [guidance, setGuidance] = useState(7.5);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  // Every angle made in this visit, newest first; the chosen one is shown large.
  const [results, setResults] = useState<ClipInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('Image');
  // The 3D angle preview shows until there are results; this brings it back afterwards.
  const [showScene, setShowScene] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // An image sent from another tool becomes the reference image.
  const handoff = useHandoffImage();
  const [appliedHandoff, setAppliedHandoff] = useState<File | null>(null);
  if (handoff.file && handoff.file !== appliedHandoff) {
    setAppliedHandoff(handoff.file);
    setUploadedFile(handoff.file);
    setUploadedImage(handoff.previewUrl);
  }

  const handleGenerate = async () => {
    if (!uploadedFile) {
      setErrorMsg('Please upload a reference image first.');
      return;
    }
    
    setIsGenerating(true);
    setProgress(0);
    setErrorMsg('');
    setShowScene(false);
    setHistoryTab('Image');
    
    // Fake progress bar while waiting for the request
    let currentProgress = 0;
    const interval = setInterval(() => {
      currentProgress += 5;
      if (currentProgress < 90) {
        setProgress(currentProgress);
      }
    }, 500);

    try {
      const response = await generateMultipleAngle(uploadedFile, prompt || DEFAULT_PROMPT);
      setProgress(100);
      const createdAt = new Date().toISOString();
      const angles: ClipInfo[] = (response.images || []).map((url) => ({
        id: crypto.randomUUID(),
        kind: 'image',
        url,
        prompt,
        model: 'multiple-angle',
        modelName: 'Multiple Angle',
        createdAt,
        beforeUrl: uploadedImage,
      }));
      setResults((previous) => [...angles, ...previous]);
      setSelectedId(angles[0]?.id ?? null);
    } catch (err) {
      setErrorMsg((err instanceof Error && err.message) || 'Generation failed');
      setProgress(0);
    } finally {
      clearInterval(interval);
      setIsGenerating(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setUploadedFile(file);
      const url = URL.createObjectURL(file);
      setUploadedImage(url);
    }
  };

  const applyPreset = (presetAzimuth: number, presetTilt: number) => {
    setAzimuth(presetAzimuth);
    setTilt(presetTilt);
  };

  /** Puts an angle's prompt back in the form; the reference image stays as it is. */
  const reuseAngle = (angle: ClipInfo) => {
    setPrompt(angle.prompt);
    document.getElementById('primary-prompt')?.focus();
  };

  const presets: { label: string; title: string; azimuth: number; tilt: number; position: string; size: string }[] = [
    { label: 'Top', title: 'Top view', azimuth: 0, tilt: 89, position: '-top-3 left-1/2 -translate-x-1/2', size: 'h-7 w-7 text-[9px]' },
    { label: 'R', title: 'Right side view', azimuth: 90, tilt: 0, position: 'top-1/2 -right-3 -translate-y-1/2', size: 'h-7 w-7 text-[9px]' },
    { label: 'Frt', title: 'Front view', azimuth: 0, tilt: 0, position: '-bottom-3 left-1/2 -translate-x-1/2', size: 'h-7 w-7 text-[9px]' },
    { label: 'L', title: 'Left side view', azimuth: 270, tilt: 0, position: 'top-1/2 -left-3 -translate-y-1/2', size: 'h-7 w-7 text-[9px]' },
    { label: 'Iso', title: 'Isometric view', azimuth: 45, tilt: 30, position: 'bottom-2 right-2 translate-x-1/2 translate-y-1/2', size: 'h-6 w-6 text-[8px]' },
  ];

  const scene = (
    <div className="relative h-full min-h-100 w-full">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,#a3a6ff_0%,transparent_60%)] opacity-20" />
      {/* Suspense is needed for r3f components that load textures */}
      <Suspense
        fallback={
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex animate-pulse flex-col items-center gap-2">
              <BoxIcon className="text-zinc-600" size={32} />
              <span className="text-xs font-bold uppercase tracking-widest text-zinc-600">Loading preview…</span>
            </div>
          </div>
        }
      >
        <ThreeScene azimuth={azimuth} tilt={tilt} imageUrl={uploadedImage} />
      </Suspense>

      {/* Angle presets around a compass, bottom centre */}
      <div className="absolute bottom-10 left-1/2 flex h-24 w-24 -translate-x-1/2 items-center justify-center rounded-full border-2 border-zinc-800 bg-black/40 shadow-[0_0_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
        <div className="absolute h-px w-full bg-zinc-800/80" />
        <div className="absolute h-full w-px bg-zinc-800/80" />
        <div className="absolute h-2.5 w-2.5 rounded-full border border-zinc-900 bg-zinc-600 shadow-inner" />
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => applyPreset(preset.azimuth, preset.tilt)}
            title={preset.title}
            aria-label={preset.title}
            className={cn(PRESET_BUTTON, preset.position, preset.size, presetState(azimuth === preset.azimuth && tilt === preset.tilt))}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );

  const hasOutput = results.length > 0 || isGenerating;

  return (
    <div className="flex flex-col lg:flex-row gap-5 h-full">
        {/* Left: every input in one container, Generate pinned in its footer */}
        <ControlsCard
          className="lg:w-80 xl:w-96 shrink-0"
          footer={
            <>
              {errorMsg && <p role="alert" className="text-xs font-semibold text-red-400">{errorMsg}</p>}
              <RunButton onClick={handleGenerate} disabled={isGenerating} ready={!!uploadedFile}>
                <Sparkles size={16} />
                {isGenerating ? 'Processing...' : 'Generate Multi-Angle'}
              </RunButton>
            </>
          }
        >
          <HandoffNotice handoff={handoff} />

          <Field label="Reference image" htmlFor="image-upload">
            <div
              className={cn(
                FIELD_BOX,
                'group relative flex h-28 cursor-pointer flex-col items-center justify-center overflow-hidden',
                !uploadedImage && 'border-dashed border-zinc-700 hover:border-purple-500/60'
              )}
              onClick={() => document.getElementById('image-upload')?.click()}
            >
              {uploadedImage && (
                <img src={uploadedImage} alt="Reference" className="absolute inset-0 h-full w-full object-contain opacity-70 transition-opacity group-hover:opacity-30" />
              )}
              <Upload className="relative z-10 mb-1.5 text-zinc-500 transition-colors group-hover:text-purple-400" size={18} aria-hidden />
              <span className="relative z-10 text-xs font-medium text-zinc-300 transition-colors group-hover:text-white">
                {uploadedImage ? 'Replace image' : 'Click to upload'}
              </span>
              <input id="image-upload" type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
            </div>
          </Field>

          <Field label="Prompt" htmlFor="primary-prompt">
            <textarea
              id="primary-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className={cn(FIELD_BOX, 'block w-full resize-none px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none')}
              placeholder="Describe the material, lighting, and cinematic mood..."
            />
          </Field>

          <FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <SliderField id="azimuth-angle" label="Azimuth" value={azimuth} display={`${azimuth}°`} min={0} max={360} onChange={setAzimuth} />
              <SliderField id="vertical-tilt" label="Tilt" value={tilt} display={`${tilt}°`} min={-45} max={90} onChange={setTilt} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Outputs" id="output-count">
                <Stepper labelledBy="output-count" value={numImages} min={1} max={8} onChange={setNumImages} />
              </Field>
              <SliderField id="guidance-scale" label="Guidance" value={guidance} min={1} max={20} step={0.5} onChange={setGuidance} />
            </div>
          </FieldGroup>
        </ControlsCard>

        {/* Right: the 3D angle preview, then what was made */}
        <HistoryPanel
          tab={historyTab}
          onTabChange={setHistoryTab}
          tabs={IMAGE_HISTORY_TABS}
          searchable={historyTab === 'Image' && results.length > 0}
        >
          {historyTab === 'Image' && (
            <>
              {hasOutput && !showScene ? (
                <ClipPreview
                  clips={results}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onDelete={(deleted) => setResults((previous) => previous.filter((item) => item.id !== deleted.id))}
                  onReuse={reuseAngle}
                  tool="multiple-angle"
                  busy={isGenerating ? { label: `Making ${numImages} angle${numImages === 1 ? '' : 's'}…`, progress } : null}
                />
              ) : (
                scene
              )}
              {results.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowScene((shown) => !shown)}
                  className="absolute right-3 top-3 z-20 flex h-7 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900/80 px-2 text-[11px] font-semibold text-zinc-200 backdrop-blur-md transition-colors hover:text-white"
                >
                  {showScene ? <Images size={12} aria-hidden /> : <BoxIcon size={12} aria-hidden />}
                  {showScene ? 'Results' : '3D preview'}
                </button>
              )}
            </>
          )}
          {historyTab === 'Album' && (
            <HistoryEmptyState icon={Layers} title="No albums yet" body="Albums for collecting your favorite images are coming soon." />
          )}
        </HistoryPanel>
      </div>
  );
}
