import type { PanelLoader } from './types';

/**
 * Lazy loaders for the Image tools served by the workspace route, keyed by
 * slug. Client-only: the server route validates slugs with IMAGE_TOOLS and
 * never imports this file.
 */
export const IMAGE_PANEL_LOADERS: Record<string, PanelLoader> = {
  '': () => import('@/components/workspace/image/HomePanel'),
  create: () => import('@/components/workspace/image/CreatePanel'),
  edit: () => import('@/components/workspace/image/EditPanel'),
  chat: () => import('@/components/workspace/image/ChatPanel'),
  'face-swap': () => import('@/components/workspace/image/FaceSwapPanel'),
  character: () => import('@/components/workspace/image/CharacterPanel'),
  'multiple-angle': () => import('@/components/workspace/image/MultipleAnglePanel'),
  upscale: () => import('@/components/workspace/image/UpscalePanel'),
  train: () => import('@/components/workspace/image/TrainPanel'),
};
