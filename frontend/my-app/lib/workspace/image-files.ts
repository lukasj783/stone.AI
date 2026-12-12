/** Saving, sharing and sizing generated images: shared by every image tool and the image viewer. */

const EXTENSIONS: Record<string, string> = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', avif: 'avif' };

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function extensionOf(url: string): string {
  const dataType = /^data:image\/([a-z0-9+.-]+)[;,]/i.exec(url)?.[1];
  const pathType = dataType ? undefined : /\.([a-z0-9]+)$/i.exec(url.split(/[?#]/)[0])?.[1];
  return EXTENSIONS[(dataType ?? pathType ?? '').toLowerCase()] ?? 'png';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "create-nano-banana-2-20261212-1430-1.png": tool, model, local time and 1-based position. */
export function downloadFileName({ tool, model, url, index, date = new Date() }: {
  tool: string;
  model?: string;
  url: string;
  index: number;
  date?: Date;
}): string {
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return [slug(tool), model ? slug(model) : '', stamp, String(index + 1)].filter(Boolean).join('-') + `.${extensionOf(url)}`;
}

/** Width over height from "16:9", or from a preset label like "Classic (4:3)"; square when unreadable. */
export function aspectRatioValue(ratio: string | undefined): number {
  const match = /(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)/.exec(ratio ?? '');
  const value = match ? Number(match[1]) / Number(match[2]) : NaN;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Save an image under `fileName`. The image is fetched first because browsers ignore the
 * download name for other sites' addresses; if that fetch is refused, the image opens in a new tab.
 */
export async function downloadImage(url: string, fileName: string): Promise<void> {
  let href = url;
  let revoke = false;
  if (!url.startsWith('data:') && !url.startsWith('blob:')) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      href = URL.createObjectURL(await response.blob());
      revoke = true;
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
  }
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (revoke) setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/**
 * Share an image's address: the system share sheet where there is one (phones), otherwise the
 * address is copied. Says which happened, or 'unavailable' for local images with no address to share.
 */
export async function shareImage(url: string, title: string): Promise<'shared' | 'copied' | 'unavailable'> {
  if (!/^https?:/i.test(url)) return 'unavailable';
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'shared';
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}
