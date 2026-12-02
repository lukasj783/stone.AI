"use client";

import type { JSX } from 'react';
import Image from 'next/image';
import { AlertTriangle, Check, Circle, CircleDashed, Clock, ImageIcon, Loader2 } from 'lucide-react';
import type { StoryboardSceneOption } from '@/lib/storyboardSceneOverview';
import { SceneBadge, SceneCombobox, SceneNumber } from './SceneCombobox';

/** What is happening to a scene right now, when something is. */
export type SceneActivity = 'queued' | 'generating';

type SceneStatus = SceneActivity | 'done' | 'partial' | 'not-started';

function sceneStatus(scene: StoryboardSceneOption, activity: SceneActivity | undefined): SceneStatus {
  if (activity) return activity;
  if (scene.shotCount === 0) return 'not-started';
  return scene.imageCount >= scene.shotCount ? 'done' : 'partial';
}

export function formatSceneDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function sceneDetails(scene: StoryboardSceneOption): string {
  const parts = [
    scene.locationType,
    scene.location,
    scene.timeOfDay,
    formatSceneDuration(scene.durationSeconds),
    scene.shotCount > 0 ? `${scene.shotCount} ${scene.shotCount === 1 ? 'shot' : 'shots'}` : null,
  ];
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(' · ');
}

function sceneTooltip(scene: StoryboardSceneOption): string | undefined {
  const lines = [
    scene.summary?.trim() || null,
    scene.characters.length > 0 ? `Characters: ${scene.characters.join(', ')}` : null,
  ].filter(Boolean);
  return lines.length > 0 ? lines.join('\n') : undefined;
}

/** "Queued" / "Generating" while a scene is in a batch or being generated. */
export function SceneActivityBadge({ activity }: { activity: SceneActivity }): JSX.Element {
  return activity === 'queued'
    ? <SceneBadge tone="sky" icon={<Clock className="h-3 w-3" aria-hidden />}>Queued</SceneBadge>
    : <SceneBadge tone="violet" icon={<Loader2 className="h-3 w-3 animate-spin" aria-hidden />}>Generating</SceneBadge>;
}

function StatusBadge({ scene, activity }: { scene: StoryboardSceneOption; activity: SceneActivity | undefined }): JSX.Element {
  const status = sceneStatus(scene, activity);
  if (status === 'queued' || status === 'generating') return <SceneActivityBadge activity={status} />;
  if (status === 'done') {
    return <SceneBadge tone="emerald" icon={<Check className="h-3 w-3" aria-hidden />}>Done {scene.imageCount}/{scene.shotCount}</SceneBadge>;
  }
  if (status === 'partial') {
    return <SceneBadge tone="amber" icon={<CircleDashed className="h-3 w-3" aria-hidden />}>{scene.imageCount}/{scene.shotCount} images</SceneBadge>;
  }
  return <SceneBadge tone="zinc" icon={<Circle className="h-3 w-3" aria-hidden />}>Not started</SceneBadge>;
}

export function FailedBadge({ count }: { count: number }): JSX.Element | null {
  if (count <= 0) return null;
  return <SceneBadge tone="red" icon={<AlertTriangle className="h-3 w-3" aria-hidden />}>{count} failed</SceneBadge>;
}

/** The scene's first storyboard frame, or a placeholder, as a small 16:9 thumbnail. */
export function SceneThumbnail({ url }: { url: string | null | undefined }): JSX.Element {
  return (
    <span className="relative flex h-9 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-zinc-800 bg-zinc-900">
      {url ? <Image src={url} alt="" fill sizes="64px" className="object-cover" unoptimized /> : <ImageIcon className="h-4 w-4 text-zinc-700" aria-hidden />}
    </span>
  );
}

interface StoryboardSceneSelectProps {
  scenes: StoryboardSceneOption[];
  value: string | null;
  onChange: (sceneId: string) => void;
  disabled?: boolean;
  /** Scenes being generated or waiting their turn, by scene id. */
  sceneActivity?: Record<string, SceneActivity>;
}

const NO_ACTIVITY: Record<string, SceneActivity> = {};

/** Scene picker for the storyboard view: number, name, storyboard status and scene details per row. */
export function StoryboardSceneSelect({
  scenes,
  value,
  onChange,
  disabled = false,
  sceneActivity = NO_ACTIVITY,
}: StoryboardSceneSelectProps): JSX.Element {
  const doneCount = scenes.filter((scene) => scene.shotCount > 0 && scene.imageCount >= scene.shotCount).length;
  return (
    <SceneCombobox
      items={scenes}
      value={value}
      onChange={onChange}
      disabled={disabled}
      disabledTitle="Wait for the storyboard to finish generating before switching scenes"
      summary={[`${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}`, `${doneCount} of ${scenes.length} storyboarded`]}
      optionTitle={sceneTooltip}
      renderSelected={(scene) => (
        <>
          <SceneNumber number={scene.number} inTrigger />
          <span className="min-w-0 truncate text-base font-bold text-zinc-100">{scene.name}</span>
          <StatusBadge scene={scene} activity={sceneActivity[scene.id]} />
        </>
      )}
      renderOption={(scene, { selected }) => {
        const details = sceneDetails(scene);
        return (
          <>
            <SceneNumber number={scene.number} />
            <SceneThumbnail url={scene.thumbnailUrl} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className={`truncate text-sm font-semibold ${selected ? 'text-violet-200' : 'text-zinc-100'}`}>{scene.name}</span>
              </span>
              {details && <span className="mt-0.5 block truncate text-[11px] text-zinc-500">{details}</span>}
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <StatusBadge scene={scene} activity={sceneActivity[scene.id]} />
              <FailedBadge count={scene.failedCount} />
            </span>
          </>
        );
      }}
    />
  );
}
