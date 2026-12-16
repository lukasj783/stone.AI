/** Which shots of a music video still need their clip, and what rendering them costs. */

export type RenderMethod = 'lip_sync' | 'dance' | 'animate';
export type VideoResolution = '480p' | '720p' | '1080p';
export type ShotVideoStatus = 'no_frame' | 'ready' | 'queued' | 'rendering' | 'complete' | 'outdated' | 'failed';
export type RenderPrices = Record<RenderMethod, Record<VideoResolution, number>>;

interface Renderable {
  status: ShotVideoStatus;
  method: RenderMethod;
  seconds: number;
}

export const isRenderingStatus = (status: ShotVideoStatus) => status === 'queued' || status === 'rendering';

/** A shot that was drawn but has no clip that fits it. The same rule as the backend's `start_render`. */
export const needsRender = (shot: Pick<Renderable, 'status'>) => ['ready', 'outdated', 'failed'].includes(shot.status);

export function renderCost(shots: readonly Renderable[], prices: RenderPrices, resolution: VideoResolution): number {
  return shots.reduce((sum, shot) => sum + shot.seconds * prices[shot.method][resolution], 0);
}

/** Dollars, rounded up to the cent so the estimate is never below the bill. */
export function formatCost(dollars: number): string {
  return `$${(Math.ceil(dollars * 100 - 1e-6) / 100).toFixed(2)}`;
}
