import { toolHref } from './resolve-tool.ts'; // extension so `node --test` can load it

/** Names of the icons a guide shows; the components map them to lucide icons. */
export type GuideIcon =
  | 'home'
  | 'create'
  | 'edit'
  | 'chat'
  | 'face-swap'
  | 'multiple-angle'
  | 'upscale'
  | 'character'
  | 'train'
  | 'text-to-video'
  | 'image-to-video'
  | 'video-to-video';

/** A guide's example: a picture, and optionally a before picture and a short looping clip. */
export interface GuideExampleMedia {
  /** The example picture; also the clip's poster and fallback. Under /images/tools/. */
  after: string;
  before?: string;
  /** A silent looping MP4 under /videos/tools/. */
  clip?: string;
}

/** What a tool does, what it needs and what it gives, shown before someone creates anything. */
export interface ToolGuide {
  icon: GuideIcon;
  summary: string;
  needs: readonly string[];
  gives: string;
  tips: readonly string[];
  example?: GuideExampleMedia;
  /** Set while the tool's screen exists but it does not produce real results yet. */
  preview?: string;
}

/**
 * One guide per Image tool, keyed by slug ('' is Home). Plain data so tests can
 * load it. No times, prices or model names: only what the tools really do.
 */
export const IMAGE_TOOL_GUIDES: Readonly<Record<string, ToolGuide>> = {
  '': {
    icon: 'home',
    summary: 'Start here: every Image tool in one place, and your latest images.',
    needs: ['Nothing yet: pick a tool to begin'],
    gives: 'Shortcuts to each tool and your most recent images',
    tips: ['Hover a tab to see what that tool needs before you open it.'],
  },
  create: {
    icon: 'create',
    summary: 'Make new images from a written description.',
    needs: ['A prompt describing the picture'],
    gives: 'Up to 8 images at the size you choose',
    tips: [
      'Say what the subject is, then the setting, light and style.',
      "Pick the size before you generate; it can't be changed afterwards.",
    ],
    example: { after: '/images/tools/create-image.jpg' },
  },
  edit: {
    icon: 'edit',
    summary: 'Change part of an image: paint over an area and describe what goes there.',
    needs: ['An image to edit', 'A brushed area over the part to change', 'A prompt for the new content'],
    gives: 'Edited versions you can place back on the canvas',
    tips: [
      'Brush a little past the edges of what you want to change.',
      'Describe the new content ("a red scarf"), not the action ("add a scarf").',
    ],
    example: { after: '/images/tools/edit-image.jpg' },
  },
  chat: {
    icon: 'chat',
    summary: 'Edit an image by describing the change in plain words.',
    needs: ['One or more images', 'A prompt describing the change'],
    gives: 'Edited images you can compare with the original',
    tips: [
      'Say what should stay the same as well as what should change.',
      'Make one change per message for the most control.',
    ],
    example: { after: '/images/tools/chat-image.jpg' },
  },
  'face-swap': {
    icon: 'face-swap',
    summary: 'Put the face from one photo onto the person in another.',
    needs: ['A photo with the face to use', 'A target photo to put it on'],
    gives: 'One image: the target photo with the new face',
    tips: ['Use a clear, front-facing face in even light.', 'Faces at a similar angle in both photos swap best.'],
  },
  'multiple-angle': {
    icon: 'multiple-angle',
    summary: 'See your subject from other camera angles.',
    needs: ['A reference image of the subject', 'Optional: a prompt'],
    gives: 'A set of images from different viewpoints',
    tips: ['A plain background keeps the subject consistent.', 'Use the prompt to ask for the views you want.'],
    preview: "The angle controls aren't connected yet: results follow your image and prompt.",
  },
  upscale: {
    icon: 'upscale',
    summary: 'Make an image larger and sharper.',
    needs: ['One JPG, PNG or WEBP image, up to 10 MB'],
    gives: 'The image at 2x or 4x its size, with a before/after view',
    tips: ['For portraits, keep face enhancement on and start at 2x.', 'Use 4x when the source is already sharp.'],
    preview: "Upscaling isn't connected yet: results are your original image.",
  },
  character: {
    icon: 'character',
    summary: 'Design a character once and keep them consistent across images.',
    needs: ['A description, or reference images with a prompt'],
    gives: 'A character sheet you review, then save to reuse',
    tips: ['Describe fixed features (face, hair, outfit) rather than poses.'],
  },
  train: {
    icon: 'train',
    summary: 'Train a custom model on your own images.',
    needs: ['A set of images of one subject or style'],
    gives: 'A model trained on your images',
    tips: ['Use images with the same subject in varied poses and light.'],
    preview: "Training isn't connected yet.",
  },
};

/** One guide per Video tool, keyed by slug ('' is Video Home). Same rules as the Image guides. */
export const VIDEO_TOOL_GUIDES: Readonly<Record<string, ToolGuide>> = {
  '': {
    icon: 'home',
    summary: 'Start here: every Video tool in one place.',
    needs: ['Nothing yet: pick a tool to begin'],
    gives: 'Shortcuts to each video tool',
    tips: ['Hover a tab to see what that tool needs before you open it.'],
    example: { after: '/images/tools/video-home.jpg', clip: '/videos/tools/video-home.mp4' },
  },
  'text-to-video': {
    icon: 'text-to-video',
    summary: 'Make a video clip from a written description.',
    needs: ['A prompt describing the scene', 'Optional: reference images, clips or audio, where the model takes them'],
    gives: 'One video clip at the length and size you choose',
    tips: [
      'Describe the motion and the camera, not only the scene.',
      'One clear action per clip gives steadier results.',
    ],
    example: { after: '/images/tools/text-to-video.jpg', clip: '/videos/tools/text-to-video.mp4' },
  },
  'image-to-video': {
    icon: 'image-to-video',
    summary: 'Bring a still image to life as a video clip.',
    needs: ['A start frame (JPG, PNG or WEBP)', 'A prompt describing the motion', 'Optional: an end frame'],
    gives: 'One video clip that starts from your image',
    tips: [
      'Describe what moves and how; the image already sets the look.',
      'Add an end frame to control where the clip lands.',
    ],
    example: { after: '/images/tools/image-to-video.jpg', clip: '/videos/tools/image-to-video.mp4' },
  },
  'video-to-video': {
    icon: 'video-to-video',
    summary: 'Move an image with the motion of a video, or sync a face to speech.',
    needs: ['Motion Transfer: a source image and a reference video', 'Lip Sync: an avatar image and speech audio'],
    gives: 'One video clip',
    tips: [
      'Pick a reference video whose framing matches your image.',
      'Clean speech without music gives the best lip sync.',
    ],
    example: { after: '/images/tools/video-to-video.jpg', clip: '/videos/tools/video-to-video.mp4' },
  },
};

/** The same guides keyed by the address each tool's tab links to. */
export function guidesByHref(base: string, guides: Readonly<Record<string, ToolGuide>>): Record<string, ToolGuide> {
  return Object.fromEntries(Object.entries(guides).map(([slug, guide]) => [toolHref(base, slug), guide]));
}

/** A clip plays only when there is one, its card is showing, it is on screen, motion is allowed and it loaded. */
export function shouldPlayClip(state: {
  hasClip: boolean;
  active: boolean;
  inView: boolean;
  reducedMotion: boolean;
  failed: boolean;
}): boolean {
  return state.hasClip && state.active && state.inView && !state.reducedMotion && !state.failed;
}
