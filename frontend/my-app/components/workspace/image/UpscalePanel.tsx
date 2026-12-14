"use client";
/* eslint-disable @next/next/no-img-element -- the source is a local upload or a handed-off image */

import React, { useRef, useState } from 'react';
import { Upload, Sparkles, Trash2, Wand2, Layers } from 'lucide-react';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import HandoffNotice from '@/components/workspace/HandoffNotice';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  SliderField,
  ToggleRow,
} from '@/components/workspace/ControlsForm';
import { HistoryEmptyState, HistoryPanel, type HistoryTab } from '@/components/workspace/video/HistoryPanel';
import { ClipPreview } from '@/components/workspace/video/ClipPreview';
import { cn } from '@/lib/utils';
import type { ClipInfo } from '@/lib/workspace/video-clips';
import { useHandoffImage } from '@/lib/workspace/use-handoff-image';

type UpscaleFactor = '2x' | '4x';
type OutputFormat = 'PNG' | 'JPG' | 'WEBP';

/** The Image tools offer images and albums; Video is for the Video tools. */
const IMAGE_HISTORY_TABS: readonly HistoryTab[] = ['Image', 'Album'];

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const sizeLabel = (size: { width: number; height: number } | null, scale = 1) =>
  size ? `${size.width * scale} × ${size.height * scale}` : '…';

export default function UpscalePanel() {
  const [factor, setFactor] = useState<UpscaleFactor>('2x');
  const [format, setFormat] = useState<OutputFormat>('PNG');
  const [quality, setQuality] = useState(90);
  const [faceEnhancement, setFaceEnhancement] = useState(true);
  const [stylePreservation, setStylePreservation] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  // Every upscale made in this visit, newest first; the chosen one is shown large.
  const [results, setResults] = useState<ClipInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('Image');

  // The size of the source as loaded; the output is that times the factor.
  const [sourceSize, setSourceSize] = useState<{ width: number; height: number } | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scale = factor === '2x' ? 2 : 4;

  // An image sent from another tool becomes the source. (Upscaling itself is still simulated.)
  const handoff = useHandoffImage();
  const [appliedHandoff, setAppliedHandoff] = useState<File | null>(null);
  if (handoff.file && handoff.file !== appliedHandoff) {
    setAppliedHandoff(handoff.file);
    setSourceUrl(handoff.previewUrl);
    setSourceSize(null);
    setProgress(0);
  }

  const handleUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Choose a JPG, PNG or WEBP image.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('That image is over 10 MB.');
      return;
    }
    setUploadError(null);
    setSourceUrl(URL.createObjectURL(file));
    setSourceSize(null);
    setProgress(0);
  };

  const clearSource = () => {
    setSourceUrl(null);
    setSourceSize(null);
    setProgress(0);
  };

  const startUpscale = () => {
    if (!sourceUrl || isProcessing) return;
    const source = sourceUrl;
    const label = `${factor} · ${format}`;

    setIsProcessing(true);
    setProgress(0);
    setHistoryTab('Image');

    // The step count lives here, not in a state updater, so the result is added exactly once.
    let step = 0;
    const timer = window.setInterval(() => {
      step += 1;
      setProgress(Math.min(step * 10, 100));
      if (step < 10) return;
      window.clearInterval(timer);
      setIsProcessing(false);
      const result: ClipInfo = {
        id: crypto.randomUUID(),
        kind: 'image',
        url: source,
        prompt: '',
        model: 'upscale',
        modelName: 'Upscale',
        mode: label,
        createdAt: new Date().toISOString(),
        beforeUrl: source,
      };
      setResults((previous) => [result, ...previous]);
      setSelectedId(result.id);
    }, 250);
  };

  return (
    <div className="flex flex-col gap-4">
      <HandoffNotice handoff={handoff} />
      <div className="flex min-w-0 flex-1 flex-col gap-5 lg:flex-row">
        {/* Left: the source and every setting in one container, Upscale pinned in its footer */}
        <ControlsCard
          className="lg:w-80 xl:w-96 shrink-0"
          footer={
            <>
              <ErrorBanner error={uploadError} onDismiss={() => setUploadError(null)} compact className="rounded-lg" />
              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                <span>Output <span className="font-bold text-zinc-300">{sourceUrl ? sizeLabel(sourceSize, scale) : '—'}</span></span>
                <span className="font-bold text-zinc-300">{format}</span>
              </div>
              <RunButton
                onClick={startUpscale}
                disabled={!sourceUrl || isProcessing}
                ready={!!sourceUrl && !isProcessing}
                className="bg-blue-600 text-white hover:bg-blue-500"
              >
                <Wand2 size={16} aria-hidden />
                {isProcessing ? 'Upscaling...' : 'Upscale Image'}
              </RunButton>
            </>
          }
        >
          <Field label="Source image" htmlFor="upscale-upload">
            <div
              className={cn(
                FIELD_BOX,
                'group relative flex h-36 flex-col items-center justify-center overflow-hidden text-center',
                !sourceUrl && 'cursor-pointer border-dashed border-zinc-700 hover:border-blue-500/60',
              )}
              onClick={() => !sourceUrl && fileInputRef.current?.click()}
            >
              {sourceUrl ? (
                <>
                  <img
                    src={sourceUrl}
                    alt="Source"
                    onLoad={(event) => {
                      const { naturalWidth, naturalHeight } = event.currentTarget;
                      if (naturalWidth && naturalHeight) setSourceSize({ width: naturalWidth, height: naturalHeight });
                    }}
                    className="absolute inset-0 h-full w-full object-contain"
                  />
                  <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
                    {sizeLabel(sourceSize)}
                  </span>
                  <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-md bg-zinc-900/90 px-2 py-1 text-[10px] font-semibold text-zinc-200 hover:text-white"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={clearSource}
                      aria-label="Remove the source image"
                      title="Remove image"
                      className="rounded-md bg-red-500/80 p-1 text-white hover:bg-red-500"
                    >
                      <Trash2 size={12} aria-hidden />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <Upload size={18} className="mb-1.5 text-zinc-500 transition-colors group-hover:text-blue-400" aria-hidden />
                  <span className="text-xs font-medium text-zinc-300">Upload image to upscale</span>
                  <span className="mt-0.5 text-[10px] text-zinc-500">JPG, PNG, WEBP · max 10 MB</span>
                </>
              )}
              <input
                id="upscale-upload"
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleUpload}
              />
            </div>
          </Field>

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

        {/* Right: what was made, or where it will appear */}
        <HistoryPanel
          tab={historyTab}
          onTabChange={setHistoryTab}
          tabs={IMAGE_HISTORY_TABS}
          searchable={historyTab === 'Image' && results.length > 0}
        >
          {historyTab === 'Image' &&
            (results.length > 0 || isProcessing ? (
              <ClipPreview
                clips={results}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onDelete={(deleted) => setResults((previous) => previous.filter((item) => item.id !== deleted.id))}
                tool="upscale"
                busy={isProcessing ? { label: `Upscaling ${factor}…`, progress } : null}
              />
            ) : (
              <HistoryEmptyState
                icon={Wand2}
                title={sourceUrl ? 'Ready to upscale' : 'No upscales yet'}
                body={
                  sourceUrl
                    ? 'Choose a factor and press Upscale Image. The result will appear here, with the original to compare.'
                    : 'Upload an image on the left. The upscaled result will appear here, with the original to compare.'
                }
                action={sourceUrl ? undefined : { label: 'Upload an image', onClick: () => fileInputRef.current?.click() }}
              />
            ))}
          {historyTab === 'Album' && (
            <HistoryEmptyState icon={Layers} title="No albums yet" body="Albums for collecting your favorite images are coming soon." />
          )}
        </HistoryPanel>
      </div>
    </div>
  );
}
