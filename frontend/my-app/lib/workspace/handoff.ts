/**
 * Sending an image from one tool to another. The image's address rides in the
 * link (`/image/upscale?image=<url>`), so it works from any screen and
 * survives a reload; the receiving tool loads it with useHandoffImage.
 */

export const HANDOFF_PARAM = 'image';

/** The tools the image viewer can send an image to, in button order. */
export const HANDOFF_TOOLS: readonly { label: string; href: string }[] = [
  { label: 'Edit', href: '/image/edit' },
  { label: 'Upscale', href: '/image/upscale' },
  { label: 'Face Swap', href: '/image/face-swap' },
  { label: 'Multiple Angle', href: '/image/multiple-angle' },
];

export function withImage(href: string, imageUrl: string): string {
  return `${href}?${HANDOFF_PARAM}=${encodeURIComponent(imageUrl)}`;
}

/**
 * The image address from the link, or null when there is none or it is not
 * an http(s) address or a path on this site. Anything else (javascript:,
 * data:, //other-site) is ignored rather than loaded.
 */
export function readHandoffUrl(value: string | null): string | null {
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

/** A file name for the downloaded image: the address's last segment, or "image", given an extension from its type. */
export function fileNameFromUrl(imageUrl: string, mimeType: string): string {
  const path = imageUrl.split(/[?#]/)[0];
  const last = decodeURIComponent(path.split('/').pop() ?? '');
  const ext = mimeType.startsWith('image/') ? mimeType.slice('image/'.length) : '';
  const base = last || 'image';
  return /\.[a-z0-9]+$/i.test(base) || !ext ? base : `${base}.${ext}`;
}
