"use client";
/* eslint-disable @next/next/no-img-element -- images are local uploads or provider URLs; next/image adds nothing here */
import React, { useState, Suspense } from 'react';
import dynamic from 'next/dynamic';
import {
  Upload,
  Sparkles,
  Box as BoxIcon,
  Download,
  StopCircle,
  Camera
} from 'lucide-react';
import { motion } from 'framer-motion';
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
import ImagePreviewModal from '@/components/ui/ImagePreviewModal';
import { ResultTile } from '@/components/workspace/image/ResultTile';
import { downloadFileName, downloadImage } from '@/lib/workspace/image-files';

const ThreeScene = dynamic(() => import('./ThreeScene'), { ssr: false });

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
  const [results, setResults] = useState<string[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const saveResult = (url: string, index: number) =>
    downloadImage(url, downloadFileName({ tool: 'multiple-angle', url, index }));
  const saveAll = async () => {
    // One after another, so the browser treats them as separate downloads.
    for (const [index, url] of results.entries()) await saveResult(url, index);
  };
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
    setResults([]);
    setErrorMsg('');
    
    // Fake progress bar while waiting for the request
    let currentProgress = 0;
    const interval = setInterval(() => {
      currentProgress += 5;
      if (currentProgress < 90) {
        setProgress(currentProgress);
      }
    }, 500);

    try {
      const response = await generateMultipleAngle(uploadedFile, prompt || "Generate multiple angles of this character limit the background");
      setProgress(100);
      setResults(response.images || []);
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
          <div className="flex items-center gap-2">
            <Camera className="text-purple-400" size={16} />
            <h2 className="text-sm font-bold text-white">Multi-Angle Generator</h2>
          </div>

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

        {/* Right Column: 3D Preview & Results */}
        <div className="flex flex-col flex-1 min-w-0 bg-zinc-950/50 rounded-2xl border border-zinc-800/40 relative overflow-hidden h-200 lg:h-auto">
          {/* Main 3D Canvas Area */}
          <div className="flex-1 relative w-full h-full min-h-100">
            {/* Background texture concept */}
            <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10 pointer-events-none mix-blend-overlay"></div>
            <div className="absolute inset-0 opacity-20 pointer-events-none bg-[radial-gradient(circle_at_50%_50%,#a3a6ff_0%,transparent_60%)]"></div>

            {/* Suspense is needed for r3f components that load textures */}
            <Suspense fallback={
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="animate-pulse flex flex-col items-center gap-2">
                  <BoxIcon className="text-zinc-600" size={32} />
                  <span className="text-xs uppercase tracking-widest text-zinc-600 font-bold">Loading Engine...</span>
                </div>
              </div>
            }>
              <ThreeScene azimuth={azimuth} tilt={tilt} imageUrl={uploadedImage} />
            </Suspense>

            {/* Overlays */}
            <div className="absolute top-6 left-6 pointer-events-none">
              <div className="bg-black/40 backdrop-blur-md px-4 py-2 border border-zinc-700/50 rounded-lg inline-flex items-center gap-3">
                <span className={`w-2 h-2 rounded-full ${isGenerating ? 'bg-yellow-400 animate-pulse' : 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]'}`}></span>
                <span className="text-[10px] font-bold text-white uppercase tracking-widest">
                  {isGenerating ? 'Active Inference' : 'Preview Engine V2'}
                </span>
              </div>
            </div>

            <div className="absolute top-6 right-6 flex flex-col gap-4">
              <div className="bg-black/40 backdrop-blur-md p-4 border border-zinc-700/50 rounded-xl flex flex-col gap-4 min-w-30">
                <div>
                  <div className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest mb-1">VRAM</div>
                  <div className="text-lg font-mono font-bold text-white">2.4 GB</div>
                </div>
              </div>
            </div>

            {/* Perspective Compass Rotator (Bottom Center floating) */}
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 w-24 h-24 bg-black/40 backdrop-blur-md rounded-full border-2 border-zinc-800 shadow-[0_0_30px_rgba(0,0,0,0.5)] flex items-center justify-center">
              
              {/* Compass Crosshairs & Center Axis */}
              <div className="absolute w-full h-px bg-zinc-800/80"></div>
              <div className="absolute h-full w-px bg-zinc-800/80"></div>
              <div className="absolute w-2.5 h-2.5 rounded-full bg-zinc-600 border border-zinc-900 shadow-inner"></div>

              {/* 12 o'clock (Top / North) */}
              <button 
                onClick={() => applyPreset(0, 89)} 
                className={`absolute -top-3 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full border border-zinc-700 flex items-center justify-center text-[9px] font-bold uppercase transition-all shadow-lg ${azimuth===0 && tilt===89 ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                title="Top View"
              >
                Top
              </button>

              {/* 3 o'clock (Right Side / East) */}
              <button 
                onClick={() => applyPreset(90, 0)} 
                className={`absolute top-1/2 -right-3 -translate-y-1/2 w-7 h-7 rounded-full border border-zinc-700 flex items-center justify-center text-[9px] font-bold uppercase transition-all shadow-lg ${azimuth===90 && tilt===0 ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                title="Right Side View"
              >
                R
              </button>

              {/* 6 o'clock (Front / South) */}
              <button 
                onClick={() => applyPreset(0, 0)} 
                className={`absolute -bottom-3 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full border border-zinc-700 flex items-center justify-center text-[9px] font-bold uppercase transition-all shadow-lg ${azimuth===0 && tilt===0 ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                title="Front View"
              >
                Frt
              </button>

              {/* 9 o'clock (Left Side / West) */}
              <button 
                onClick={() => applyPreset(270, 0)} 
                className={`absolute top-1/2 -left-3 -translate-y-1/2 w-7 h-7 rounded-full border border-zinc-700 flex items-center justify-center text-[9px] font-bold uppercase transition-all shadow-lg ${azimuth===270 && tilt===0 ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                title="Left Side View"
              >
                L
              </button>

              {/* Iso (Diagonal / South-East) */}
              <button 
                onClick={() => applyPreset(45, 30)} 
                className={`absolute bottom-2 right-2 translate-x-1/2 translate-y-1/2 w-6 h-6 rounded-full border border-zinc-700 flex items-center justify-center text-[8px] font-bold uppercase transition-all shadow-lg ${azimuth===45 && tilt===30 ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_15px_#a855f7]' : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                title="Isometric View"
              >
                Iso
              </button>
            </div>
          </div>

          {/* Bottom Generation Dock */}
          {isGenerating || results.length > 0 ? (
            <div className="h-auto min-h-35 bg-zinc-950 border-t border-zinc-800/60 p-6 flex flex-col gap-4 animate-in slide-in-from-bottom-8">
              {isGenerating ? (
                <div className="space-y-4 w-full max-w-2xl mx-auto flex flex-col items-center justify-center h-full">
                  <div className="flex justify-between items-center w-full">
                    <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest">Batch Process: {numImages} Angles</span>
                    <span className="text-[10px] text-purple-400 font-bold">{progress}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }}
                      animate={{ width: `${progress}%` }}
                      className="h-full bg-linear-to-r from-purple-600 to-cyan-500 rounded-full"
                    />
                  </div>
                  <button onClick={() => setIsGenerating(false)} className="text-zinc-500 hover:text-red-400 transition-colors flex items-center gap-2 mt-2">
                    <StopCircle size={14} />
                    <span className="text-[10px] font-bold uppercase tracking-widest">Abort</span>
                  </button>
                </div>
              ) : (
                <div className="w-full">
                  <div className="flex justify-between items-center mb-4">
                    <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest">Generated Results ({results.length})</span>
                    <button type="button" onClick={() => void saveAll()} className="text-purple-400 hover:text-purple-300 text-xs font-bold uppercase tracking-wider flex items-center gap-1">
                      <Download size={14} /> Save All
                    </button>
                  </div>
                  <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-none">
                    {results.map((url, idx) => (
                      <ResultTile
                        key={`${url}-${idx}`}
                        url={url}
                        alt={`Generated angle ${idx + 1}`}
                        onOpen={() => setViewerIndex(idx)}
                        onDownload={() => void saveResult(url, idx)}
                        className="h-32 shrink-0"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <ImagePreviewModal
          isOpen={viewerIndex !== null}
          onClose={() => setViewerIndex(null)}
          images={results.map((url, idx) => ({
            id: `angle-${idx}`,
            url,
            prompt: prompt || 'Multiple angles of the uploaded image',
            model: 'Multiple Angle',
            beforeUrl: uploadedImage ?? undefined,
          }))}
          selectedIndex={viewerIndex ?? 0}
          onNavigate={setViewerIndex}
          showToolActions
          tool="multiple-angle"
        />
      </div>
  );
}
