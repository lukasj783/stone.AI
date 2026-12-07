"use client";

import React, { useState } from 'react';
import {
  Upload,
  Sparkles,
  Image as ImageIcon,
  Download,
  Save,
  RotateCcw,
  Wand2,
  Clock,
} from 'lucide-react';
import HandoffNotice from '@/components/workspace/HandoffNotice';
import {
  ControlsCard,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  SliderField,
  ToggleRow,
} from '@/components/workspace/ControlsForm';
import { useHandoffImage } from '@/lib/workspace/use-handoff-image';

type UpscaleFactor = '2x' | '4x';
type OutputFormat = 'PNG' | 'JPG' | 'WEBP';
type JobState = 'idle' | 'processing' | 'done';

export default function UpscalePanel() {
  const [hasImage, setHasImage] = useState(false);
  const [factor, setFactor] = useState<UpscaleFactor>('2x');
  const [format, setFormat] = useState<OutputFormat>('PNG');
  const [quality, setQuality] = useState(90);
  const [faceEnhancement, setFaceEnhancement] = useState(true);
  const [stylePreservation, setStylePreservation] = useState(true);
  const [jobState, setJobState] = useState<JobState>('idle');
  const [progress, setProgress] = useState(0);

  // An image sent from another tool is shown as the source. (Upscaling itself is still simulated.)
  const handoff = useHandoffImage();
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [appliedHandoff, setAppliedHandoff] = useState<File | null>(null);
  if (handoff.file && handoff.file !== appliedHandoff) {
    setAppliedHandoff(handoff.file);
    setSourceUrl(handoff.previewUrl);
    setHasImage(true);
    setJobState('idle');
    setProgress(0);
  }

  const isProcessing = jobState === 'processing';
  const hasResult = jobState === 'done';

  const startUpscale = () => {
    if (!hasImage || isProcessing) return;

    setJobState('processing');
    setProgress(0);

    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + 10;
        if (next >= 100) {
          window.clearInterval(timer);
          setJobState('done');
          return 100;
        }
        return next;
      });
    }, 250);
  };

  const startNew = () => {
    setHasImage(false);
    setSourceUrl(null);
    setJobState('idle');
    setProgress(0);
  };

  const secondaryButton =
    'flex h-8 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 text-xs font-bold text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40';

  return (
        <div className="flex-1 min-w-0 flex flex-col lg:flex-row gap-5">
          {/* Left: every setting in one container, Upscale pinned in its footer */}
          <ControlsCard
            className="lg:w-80 xl:w-96 shrink-0"
            footer={
              <>
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Output <span className="font-bold text-zinc-300">{factor === '2x' ? '2048×2048' : '4096×4096'}</span></span>
                  <span>~<span className="font-bold text-zinc-300">{factor === '2x' ? '5.8' : '12.6'} MB</span> {format}</span>
                </div>
                <RunButton
                  onClick={startUpscale}
                  disabled={!hasImage || isProcessing}
                  ready={hasImage && !isProcessing}
                  className="bg-blue-600 text-white hover:bg-blue-500"
                >
                  {isProcessing ? 'Upscaling...' : 'Upscale Image'}
                </RunButton>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" disabled={!hasResult} className={secondaryButton}>
                    <Download size={13} />
                    Download
                  </button>
                  <button type="button" disabled={!hasResult} className={secondaryButton}>
                    <Save size={13} />
                    Save
                  </button>
                  <button type="button" onClick={startNew} className={secondaryButton}>
                    <RotateCcw size={13} />
                    New
                  </button>
                </div>
              </>
            }
          >
            <div className="flex items-center gap-2">
              <Wand2 size={16} className="text-blue-400" />
              <h2 className="text-sm font-bold text-white">Upscale Settings</h2>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Field label="Factor" id="upscale-factor">
                <Segmented
                  labelledBy="upscale-factor"
                  options={['2x', '4x'] as const}
                  value={factor}
                  onChange={setFactor}
                  disabled={isProcessing}
                />
              </Field>
              <Field label="Format" htmlFor="output-format">
                <SelectField
                  id="output-format"
                  value={format}
                  onChange={(value) => setFormat(value as OutputFormat)}
                  options={['PNG', 'JPG', 'WEBP']}
                  disabled={isProcessing}
                />
              </Field>
            </div>

            <SliderField
              id="quality"
              label="Quality"
              value={quality}
              display={`${quality}%`}
              min={60}
              max={100}
              onChange={setQuality}
              accentClass="accent-blue-500"
              disabled={isProcessing}
            />

            <FieldGroup>
              <ToggleRow label="Face enhancement" checked={faceEnhancement} onChange={setFaceEnhancement} disabled={isProcessing} />
              <ToggleRow label="Style preservation" checked={stylePreservation} onChange={setStylePreservation} disabled={isProcessing} />
              <p className="flex gap-1.5 text-[11px] leading-snug text-zinc-500">
                <Sparkles size={12} className="mt-px shrink-0 text-blue-400" aria-hidden />
                For portraits, keep face enhancement on and start at 2x. Use 4x when the source is already sharp.
              </p>
            </FieldGroup>
          </ControlsCard>

          <div className="flex-1 min-w-0 space-y-4">
              <HandoffNotice handoff={handoff} />
              {!hasImage ? (
                <div className="bg-zinc-900/40 border-2 border-dashed border-zinc-700 rounded-2xl p-12 min-h-105 flex flex-col items-center justify-center text-center space-y-4">
                  <div className="w-18 h-18 rounded-full bg-blue-500/10 flex items-center justify-center">
                    <Upload className="text-blue-400" size={30} />
                  </div>
                  <h2 className="text-white font-bold text-xl">Upload image to upscale</h2>
                  <p className="text-zinc-500 text-sm">Supports JPG, PNG, WEBP • max 10MB</p>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setHasImage(true);
                        setJobState('idle');
                        setProgress(0);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold transition-colors flex items-center gap-2"
                    >
                      <Upload size={16} />
                      Upload Image
                    </button>
                    <button type="button" className="px-5 py-2.5 rounded-xl border border-zinc-700 text-zinc-300 hover:text-white hover:bg-zinc-800/60 text-sm font-bold transition-colors flex items-center gap-2">
                      <Clock size={16} />
                      Select from History
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-4 md:p-6 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950">
                      <div className="px-3 py-2 border-b border-zinc-800 text-xs font-bold text-zinc-400">Before • 1024 x 1024</div>
                      <div className="aspect-square flex items-center justify-center relative">
                        <img
                          src={sourceUrl ?? "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80"}
                          alt="Source image"
                          className={sourceUrl ? 'w-full h-full object-contain' : 'w-full h-full object-cover opacity-90'}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950">
                      <div className="px-3 py-2 border-b border-zinc-800 text-xs font-bold text-zinc-400">After • {factor === '2x' ? '2048 x 2048' : '4096 x 4096'}</div>
                      <div className="aspect-square flex items-center justify-center relative">
                        {hasResult ? (
                          <img
                            src="https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=1400&q=95"
                            alt="Upscaled image"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 gap-2">
                            <ImageIcon size={28} />
                            <span className="text-xs">Result preview appears here</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-400">
                      <span>Upscale Progress</span>
                      <span>{progress}%</span>
                    </div>
                    <progress
                      value={progress}
                      max={100}
                      className="w-full h-2 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-zinc-800 [&::-webkit-progress-value]:bg-blue-500 [&::-moz-progress-bar]:bg-blue-500"
                    />
                  </div>
                </div>
              )}
          </div>
        </div>
  );
}
