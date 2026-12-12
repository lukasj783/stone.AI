"use client";
/* eslint-disable @next/next/no-img-element -- images are local uploads or provider URLs; next/image adds nothing here */
import { readApiError } from '@/lib/api/errors';
import React, { useState, useRef } from 'react';
import { Upload, Loader, Download, Maximize2, UserCircle, Info, Trash2 } from 'lucide-react';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { cn } from '@/lib/utils';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  ModelRow,
  RunButton,
  SliderField,
  ToggleRow,
} from '@/components/workspace/ControlsForm';
import HandoffNotice from '@/components/workspace/HandoffNotice';
import { useHandoffImage } from '@/lib/workspace/use-handoff-image';
import ImagePreviewModal from '@/components/ui/ImagePreviewModal';
import { ResultSkeleton } from '@/components/workspace/image/ResultTile';
import { downloadFileName, downloadImage } from '@/lib/workspace/image-files';

export default function FaceSwapPanel() {
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referencePreview, setReferencePreview] = useState<string | null>(null);

  const [targetFile, setTargetFile] = useState<File | null>(null);
  const [targetPreview, setTargetPreview] = useState<string | null>(null);

  // An image sent from another tool becomes the target (the picture the face goes onto).
  const handoff = useHandoffImage();
  const [appliedHandoff, setAppliedHandoff] = useState<File | null>(null);
  if (handoff.file && handoff.file !== appliedHandoff) {
    setAppliedHandoff(handoff.file);
    setTargetFile(handoff.file);
    setTargetPreview(handoff.previewUrl);
  }

  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);

  const refInputRef = useRef<HTMLInputElement>(null);
  const targetInputRef = useRef<HTMLInputElement>(null);

  // Settings
  const [seed, setSeed] = useState(0);
  const [randomizeSeed, setRandomizeSeed] = useState(true);
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [inferenceSteps, setInferenceSteps] = useState(4);
  const [guidanceScale, setGuidanceScale] = useState(1.0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, isReference: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const preview = URL.createObjectURL(file);
    if (isReference) {
      setReferenceFile(file);
      setReferencePreview(preview);
    } else {
      setTargetFile(file);
      setTargetPreview(preview);
    }
  };

  const handleGenerate = async () => {
    if (!referenceFile || !targetFile) {
      setError("Please provide both the Reference Face and Target Image (Body/Scene).");
      return;
    }
    
    setIsLoading(true);
    setError(null);

    const formData = new FormData();
    formData.append("reference_image", referenceFile);
    formData.append("target_image", targetFile);
    formData.append("seed", seed.toString());
    formData.append("randomize_seed", randomizeSeed ? "true" : "false");
    formData.append("width", width.toString());
    formData.append("height", height.toString());
    formData.append("inference_steps", inferenceSteps.toString());
    formData.append("guidance_scale", guidanceScale.toString());

    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await fetch(`${apiUrl}/api/image/face-swap`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) await readApiError(response, "Swap process failed");

      const data = await response.json();
      if (data.images && data.images.length > 0) {
        setGeneratedUrl(data.images[0]);
      } else {
        throw new Error("No image returned from server.");
      }
    } catch (err) {
      setError(err instanceof Error ? err : "An unexpected error occurred");
    } finally {
      setIsLoading(false);
    }
  };

  const uploadTile = (
    kind: 'reference' | 'target',
    preview: string | null,
    inputRef: React.RefObject<HTMLInputElement | null>,
    clear: () => void,
  ) => {
    const isReference = kind === 'reference';
    const title = isReference ? 'Reference face' : 'Target image';
    return (
      <Field label={title} htmlFor={`faceswap-${kind}`}>
        <div
          className={cn(
            FIELD_BOX,
            'group relative flex aspect-square flex-col items-center justify-center overflow-hidden p-3 text-center',
            !preview && 'cursor-pointer border-dashed border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800/60'
          )}
          onClick={() => !preview && inputRef.current?.click()}
        >
          {preview ? (
            <>
              <img src={preview} className="absolute inset-0 h-full w-full object-cover" alt={title} />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  clear();
                  if (inputRef.current) inputRef.current.value = '';
                }}
                className="absolute top-1.5 right-1.5 rounded-md bg-red-500/80 p-1.5 text-white opacity-0 shadow-xl transition-opacity group-hover:opacity-100 hover:bg-red-500 focus-visible:opacity-100"
                title="Remove image"
                aria-label={`Remove ${title.toLowerCase()}`}
              >
                <Trash2 size={14} />
              </button>
            </>
          ) : (
            <>
              <Upload size={20} className={cn('mb-1.5 text-zinc-500 transition-colors', isReference ? 'group-hover:text-amber-500' : 'group-hover:text-blue-500')} aria-hidden />
              <p className="text-xs font-medium text-zinc-300">{isReference ? 'The face to use' : 'The body or scene'}</p>
              <p className="mt-0.5 text-[10px] text-zinc-500">PNG/JPG, max 10MB</p>
            </>
          )}
          <input
            id={`faceswap-${kind}`}
            type="file"
            className="hidden"
            accept="image/*"
            ref={inputRef}
            onChange={(e) => handleFileChange(e, isReference)}
          />
        </div>
      </Field>
    );
  };

  return (
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {/* Header Row */}
          <div className="flex items-center gap-2">
            <UserCircle className="text-zinc-400" size={20} />
            <h1 className="text-lg font-bold text-white">Face Swap</h1>
            <Info size={14} className="text-zinc-500 cursor-pointer hover:text-zinc-300" />
          </div>

          <HandoffNotice handoff={handoff} />

          <div className="flex flex-col lg:flex-row gap-5">
            {/* Left: every input in one container, Run pinned in its footer */}
            <ControlsCard
              className="lg:w-80 xl:w-96 shrink-0"
              footer={
                <>
                  <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="rounded-lg" />
                  <RunButton
                    onClick={handleGenerate}
                    disabled={isLoading || !referenceFile || !targetFile}
                    ready={!!referenceFile && !!targetFile}
                    className="bg-orange-600 text-white shadow-lg shadow-orange-900/20 hover:bg-orange-500"
                  >
                    {isLoading ? (
                      <>
                        <Loader size={16} className="animate-spin" />
                        Swapping...
                      </>
                    ) : (
                      'Run Face Swap'
                    )}
                  </RunButton>
                </>
              }
            >
              <Field label="Model">
                <ModelRow name="FLUX.2 Klein 9B" creator="Black Forest Labs" thumbnail="from-blue-600 via-sky-500 to-cyan-400" />
              </Field>

              <div className="grid grid-cols-2 gap-2">
                {uploadTile('reference', referencePreview, refInputRef, () => {
                  setReferenceFile(null);
                  setReferencePreview(null);
                })}
                {uploadTile('target', targetPreview, targetInputRef, () => {
                  setTargetFile(null);
                  setTargetPreview(null);
                })}
              </div>

              <FieldGroup>
                <Field label="Seed" htmlFor="faceswap-seed">
                  <div className="flex items-center gap-2">
                    <input
                      id="faceswap-seed"
                      type="number"
                      min={0}
                      value={seed}
                      disabled={randomizeSeed}
                      onChange={(e) => setSeed(Number(e.target.value))}
                      className={cn(FIELD_BOX, 'h-9 min-w-0 flex-1 px-3 text-sm text-zinc-200 focus:border-zinc-600 focus:outline-none disabled:text-zinc-600')}
                    />
                    <div className="w-32 shrink-0">
                      <ToggleRow label="Random" checked={randomizeSeed} onChange={setRandomizeSeed} />
                    </div>
                  </div>
                </Field>
                <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                  <SliderField id="faceswap-width" label="Width" value={width} display={`${width}px`} min={256} max={1024} step={64} onChange={setWidth} accentClass="accent-orange-500" />
                  <SliderField id="faceswap-height" label="Height" value={height} display={`${height}px`} min={256} max={1024} step={64} onChange={setHeight} accentClass="accent-orange-500" />
                  <SliderField id="faceswap-steps" label="Steps" value={inferenceSteps} min={1} max={20} onChange={setInferenceSteps} accentClass="accent-orange-500" />
                  <SliderField id="faceswap-guidance" label="Guidance" value={guidanceScale} min={0} max={5} step={0.1} onChange={setGuidanceScale} accentClass="accent-orange-500" />
                </div>
              </FieldGroup>
            </ControlsCard>

            {/* Right Column - Output */}
            <div className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-xl min-h-[600px] flex flex-col relative overflow-hidden group">
              {/* Output Header */}
              <div className="h-12 border-b border-zinc-800 flex items-center justify-between px-4 shrink-0 bg-zinc-900/50">
                <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Output Result</h3>
                {generatedUrl && (
                   <button
                     onClick={() => void downloadImage(generatedUrl, downloadFileName({ tool: 'face-swap', url: generatedUrl, index: 0 }))}
                     className="p-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-zinc-300 transition-colors"
                     title="Download Image"
                   >
                     <Download size={14} />
                   </button>
                )}
              </div>

              <div className="flex-1 flex items-center justify-center p-4 bg-zinc-950">
                 {!generatedUrl && !isLoading && (
                   <div className="text-center text-zinc-600">
                     <Maximize2 size={48} className="mx-auto mb-4 opacity-50" />
                     <p className="font-medium text-sm">Your swapped image will appear here</p>
                   </div>
                 )}
                 {isLoading && (
                   <ResultSkeleton
                     ratio={width / height}
                     label="Running Face Swap model... this may take up to a minute."
                     className="max-h-full w-full max-w-md"
                   />
                 )}
                 {generatedUrl && !isLoading && (
                   <button
                     type="button"
                     onClick={() => setViewerOpen(true)}
                     aria-label="Open the swapped image full size"
                     className="h-full w-full rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                   >
                     <img
                       src={generatedUrl}
                       className="w-full h-full object-contain rounded-lg"
                       alt="Face swap result"
                     />
                   </button>
                 )}
              </div>
            </div>
          </div>

          <ImagePreviewModal
            isOpen={viewerOpen}
            onClose={() => setViewerOpen(false)}
            images={generatedUrl ? [{
              id: 'face-swap-result',
              url: generatedUrl,
              prompt: 'Face swap',
              model: 'Face Swap',
              width,
              height,
              beforeUrl: targetPreview ?? undefined,
            }] : []}
            selectedIndex={0}
            onNavigate={() => {}}
            showToolActions
            tool="face-swap"
          />
        </div>
  );
}
