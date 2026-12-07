import React from 'react';
import { Download, ImagePlus, RotateCcw, Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ControlsSidebar,
  Field,
  FieldGroup,
  RunButton,
  SelectField,
  SliderField,
} from '@/components/workspace/ControlsForm';
import {
  AVAILABLE_BLEND_MODES,
  BLEND_BOARD_SIZE_PRESETS,
  type BlendBoardSize,
  type BlendMode,
  type BlendableTarget,
  type ExportFormat,
} from '@/lib/types/layers.types';

interface BlendPanelProps {
  selectedTarget?: BlendableTarget | null;
  boardSize: BlendBoardSize;
  exportFormat: ExportFormat;
  layerCount: number;
  canExport: boolean;
  isExporting?: boolean;
  isSavingToAssets?: boolean;
  onBlendModeChange: (blendMode: BlendMode) => void;
  onOpacityChange: (opacity: number) => void;
  onBoardSizeChange: (size: BlendBoardSize) => void;
  onExportFormatChange: (format: ExportFormat) => void;
  onResetSelectedTarget: () => void;
  onAddImageLayer: () => void;
  onDownload: () => void;
  onSaveToAssets?: () => void;
}

const EXPORT_FORMATS: Array<{ value: ExportFormat; label: string }> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPEG' },
];

export default function BlendPanel({
  selectedTarget = null,
  boardSize,
  exportFormat,
  layerCount,
  canExport,
  isExporting = false,
  isSavingToAssets = false,
  onBlendModeChange,
  onOpacityChange,
  onBoardSizeChange,
  onExportFormatChange,
  onResetSelectedTarget,
  onAddImageLayer,
  onDownload,
  onSaveToAssets,
}: BlendPanelProps) {
  const hasSelectedTarget = Boolean(selectedTarget);
  const canSaveToAssets = Boolean(onSaveToAssets) && canExport && !isSavingToAssets;

  const smallButton =
    'flex h-8 items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <ControlsSidebar
      title="Blend Board"
      icon={<span className="h-4 w-4 rounded-sm border-2 border-dashed border-white" aria-hidden />}
      aside={`${layerCount} layers`}
      footer={
        <>
          <div className="flex gap-2">
            <div className="w-24 shrink-0">
              <SelectField
                id="blend-export-format"
                value={exportFormat}
                onChange={(value) => onExportFormatChange(value as ExportFormat)}
                options={EXPORT_FORMATS}
              />
            </div>
            <RunButton
              onClick={onDownload}
              disabled={!canExport || isExporting}
              ready={canExport && !isExporting}
              className="bg-blue-600 text-white hover:bg-blue-500"
            >
              <Download size={14} /> {isExporting ? 'Exporting' : 'Download'}
            </RunButton>
          </div>
          <button type="button" onClick={onSaveToAssets} disabled={!canSaveToAssets} className={cn(smallButton, 'w-full')}>
            <Save size={13} /> {isSavingToAssets ? 'Saving to Assets' : 'Save to Assets'}
          </button>
        </>
      }
    >
      <Field label="Board size" htmlFor="blend-board-size" aside={`${boardSize.width}×${boardSize.height}`}>
        <SelectField
          id="blend-board-size"
          value={boardSize.id}
          onChange={(id) => {
            const nextSize = BLEND_BOARD_SIZE_PRESETS.find((size) => size.id === id);
            if (nextSize) onBoardSizeChange(nextSize);
          }}
          options={BLEND_BOARD_SIZE_PRESETS.map((size) => ({ value: size.id, label: size.label }))}
        />
      </Field>

      <button type="button" onClick={onAddImageLayer} className={cn(smallButton, 'h-9 w-full text-sm')}>
        <ImagePlus size={15} />
        Add Image Layer
      </button>

      <FieldGroup>
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-400">Selected layer</span>
          <span className="font-semibold text-white">
            {selectedTarget ? selectedTarget.label : 'None'}
          </span>
        </div>
        {!selectedTarget && (
          <p className="text-[11px] leading-snug text-zinc-500">
            Select the base image or an image layer on the board to change how it blends.
          </p>
        )}
        <Field label="Blend mode" htmlFor="blend-mode">
          <SelectField
            id="blend-mode"
            value={selectedTarget?.blendMode ?? 'source-over'}
            onChange={(value) => onBlendModeChange(value as BlendMode)}
            options={AVAILABLE_BLEND_MODES}
            disabled={!hasSelectedTarget}
          />
        </Field>
        <SliderField
          id="blend-opacity"
          label="Opacity"
          value={selectedTarget?.opacity ?? 1}
          display={`${selectedTarget ? Math.round(selectedTarget.opacity * 100) : 100}%`}
          min={0.1}
          max={1}
          step={0.05}
          onChange={onOpacityChange}
          accentClass="accent-blue-500"
          disabled={!hasSelectedTarget}
        />
        <Field label="Reset" id="blend-reset">
          <div role="group" aria-labelledby="blend-reset" className="grid grid-cols-3 gap-1.5">
            <button type="button" onClick={() => onBlendModeChange('source-over')} disabled={!hasSelectedTarget} className={smallButton}>
              Blend
            </button>
            <button type="button" onClick={() => onOpacityChange(1)} disabled={!hasSelectedTarget} className={smallButton}>
              Opacity
            </button>
            <button type="button" onClick={onResetSelectedTarget} disabled={!hasSelectedTarget} className={smallButton}>
              <RotateCcw size={12} /> Both
            </button>
          </div>
        </Field>
      </FieldGroup>
    </ControlsSidebar>
  );
}
