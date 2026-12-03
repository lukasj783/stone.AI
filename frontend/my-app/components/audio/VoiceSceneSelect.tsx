"use client";

import type { JSX } from 'react';
import { Check, Circle, CircleDashed, MicOff, RefreshCw, Users } from 'lucide-react';
import type { AudioSceneSummary } from '@/lib/api/audio';
import { SceneBadge, SceneCombobox, SceneNumber } from '@/components/studio/workspace/SceneCombobox';
import {
  FailedBadge,
  SceneActivityBadge,
  SceneThumbnail,
  formatSceneDuration,
  type SceneActivity,
} from '@/components/studio/workspace/StoryboardSceneSelect';

type VoiceScene = AudioSceneSummary & { number: number };

const isFullyVoiced = (scene: AudioSceneSummary) =>
  scene.line_count > 0 && scene.generated_count >= scene.line_count && scene.stale_count === 0;

function VoiceStatusBadge({ scene, activity }: { scene: AudioSceneSummary; activity: SceneActivity | undefined }): JSX.Element {
  if (activity) return <SceneActivityBadge activity={activity} />;
  if (scene.line_count === 0) return <SceneBadge tone="zinc" icon={<MicOff className="h-3 w-3" aria-hidden />}>No lines</SceneBadge>;
  if (isFullyVoiced(scene)) {
    return <SceneBadge tone="emerald" icon={<Check className="h-3 w-3" aria-hidden />}>Voiced {scene.generated_count}/{scene.line_count}</SceneBadge>;
  }
  if (scene.generated_count > 0) {
    return <SceneBadge tone="amber" icon={<CircleDashed className="h-3 w-3" aria-hidden />}>{scene.generated_count}/{scene.line_count} voiced</SceneBadge>;
  }
  return <SceneBadge tone="zinc" icon={<Circle className="h-3 w-3" aria-hidden />}>Not voiced</SceneBadge>;
}

function OutdatedBadge({ count }: { count: number }): JSX.Element | null {
  if (count <= 0) return null;
  return <SceneBadge tone="amber" icon={<RefreshCw className="h-3 w-3" aria-hidden />}>{count} outdated</SceneBadge>;
}

function sceneDetails(scene: AudioSceneSummary): string {
  const audio = formatSceneDuration(scene.audio_seconds);
  const parts = [
    scene.location_type?.toUpperCase(),
    scene.location,
    scene.time_of_day?.toUpperCase(),
    `${scene.line_count} ${scene.line_count === 1 ? 'line' : 'lines'}`,
    audio ? `${audio} audio` : null,
  ];
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(' · ');
}

function sceneTooltip(scene: AudioSceneSummary): string | undefined {
  const lines = [
    scene.summary?.trim() || null,
    scene.speakers.length > 0 ? `Speakers: ${scene.speakers.join(', ')}` : null,
    scene.stale_count > 0 ? `${scene.stale_count} clip${scene.stale_count === 1 ? '' : 's'} made from older text or another voice` : null,
  ].filter(Boolean);
  return lines.length > 0 ? lines.join('\n') : undefined;
}

interface VoiceSceneSelectProps {
  scenes: AudioSceneSummary[];
  value: string | null;
  onChange: (sceneId: string) => void;
  disabled?: boolean;
  /** First storyboard frame of each scene, by scene id. */
  thumbnails?: Record<string, string>;
  /** Scenes being spoken or waiting their turn, by scene id. */
  sceneActivity?: Record<string, SceneActivity>;
  /** Lines that failed in the last "Generate speech for all scenes at once" run, by scene id. */
  failedLines?: Record<string, number>;
}

const NONE = {};

/** Scene picker for the Voices page: number, name, who speaks, voice progress and setting per row. */
export function VoiceSceneSelect({
  scenes,
  value,
  onChange,
  disabled = false,
  thumbnails = NONE,
  sceneActivity = NONE,
  failedLines = NONE,
}: VoiceSceneSelectProps): JSX.Element {
  const items: VoiceScene[] = scenes.map((scene, index) => ({ ...scene, number: index + 1 }));
  const withLines = scenes.filter((scene) => scene.line_count > 0).length;
  const voiced = scenes.filter(isFullyVoiced).length;
  return (
    <SceneCombobox
      items={items}
      value={value}
      onChange={onChange}
      disabled={disabled}
      disabledTitle="Wait for the audio to finish generating before switching scenes"
      summary={[`${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}`, `${voiced} of ${withLines} fully voiced`]}
      optionTitle={sceneTooltip}
      renderSelected={(scene) => (
        <>
          <SceneNumber number={scene.number} inTrigger />
          <span className="min-w-0 truncate text-base font-bold text-zinc-100">{scene.title}</span>
          <VoiceStatusBadge scene={scene} activity={sceneActivity[scene.id]} />
          <OutdatedBadge count={scene.stale_count} />
        </>
      )}
      renderOption={(scene, { selected }) => (
        <>
          <SceneNumber number={scene.number} />
          <SceneThumbnail url={thumbnails[scene.id]} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm font-semibold ${selected ? 'text-violet-200' : 'text-zinc-100'}`}>{scene.title}</span>
            <span className="mt-0.5 block truncate text-[11px] text-zinc-500">{sceneDetails(scene)}</span>
            {scene.speakers.length > 0 && (
              <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-zinc-400">
                <Users className="h-3 w-3 shrink-0 text-zinc-600" aria-hidden />
                <span className="truncate">{scene.speakers.join(', ')}</span>
              </span>
            )}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <VoiceStatusBadge scene={scene} activity={sceneActivity[scene.id]} />
            <OutdatedBadge count={scene.stale_count} />
            <FailedBadge count={failedLines[scene.id] ?? 0} />
          </span>
        </>
      )}
    />
  );
}
