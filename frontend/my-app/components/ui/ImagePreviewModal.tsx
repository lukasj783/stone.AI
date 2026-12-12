"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Lightbox, { IconButton, type Slide } from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails";
import Counter from "yet-another-react-lightbox/plugins/counter";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/thumbnails.css";
import "yet-another-react-lightbox/plugins/counter.css";
import { ReactCompareSlider, ReactCompareSliderImage } from "react-compare-slider";
import {
  Check,
  Columns2,
  Copy,
  Download,
  Info,
  Maximize2,
  PenLine,
  Rotate3d,
  ScanFace,
  Share2,
  type LucideIcon,
} from "lucide-react";
import { HANDOFF_TOOLS, withImage } from "@/lib/workspace/handoff";
import { downloadFileName, downloadImage, shareImage } from "@/lib/workspace/image-files";

// Labels of the viewer's own toolbar buttons, which the lightbox only accepts once declared.
declare module "yet-another-react-lightbox" {
  interface Labels {
    "Compare before and after"?: string;
    "Hide before and after"?: string;
    Download?: string;
    Share?: string;
    "Show details"?: string;
    "Hide details"?: string;
  }
}

const TOOL_ICONS: Record<string, LucideIcon> = {
  "/image/edit": PenLine,
  "/image/upscale": Maximize2,
  "/image/face-swap": ScanFace,
  "/image/multiple-angle": Rotate3d,
};

export interface ImagePreview {
  id: string;
  url: string;
  prompt: string;
  width?: number;
  height?: number;
  aspect_ratio?: string;
  model: string;
  /** Who ran the model, e.g. "WaveSpeed". */
  provider?: string;
  /** The image this one was made from; the viewer then offers a before/after slider. */
  beforeUrl?: string;
}

interface ImagePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  images: ImagePreview[];
  selectedIndex: number;
  onNavigate: (index: number) => void;
  /** Show buttons that open the image in Edit, Upscale, Face Swap or Multiple Angle. */
  showToolActions?: boolean;
  /** Names downloads, e.g. "create" gives "create-nano-banana-2-20261212-1430-1.png". */
  tool?: string;
}

/** The real pixel size of an image, once it has loaded. */
function useNaturalSize(url: string | undefined): { width: number; height: number } | null {
  const [size, setSize] = useState<{ url: string; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    const probe = new window.Image();
    probe.onload = () => { if (active) setSize({ url, width: probe.naturalWidth, height: probe.naturalHeight }); };
    probe.src = url;
    return () => { active = false; };
  }, [url]);
  return size && size.url === url ? size : null;
}

const iconClass = "yarl__icon";

/**
 * Full-screen viewer for generated images, shared by every image tool: zoom (wheel, double-click,
 * pinch), swipe and arrow keys, thumbnails, a details panel with the prompt and real resolution,
 * working download and share, and a before/after slider when an image has a `beforeUrl`.
 */
export default function ImagePreviewModal({
  isOpen,
  onClose,
  images,
  selectedIndex,
  onNavigate,
  showToolActions = false,
  tool = "image",
}: ImagePreviewModalProps) {
  const current = images[selectedIndex];
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [status, setStatus] = useState("");
  const naturalSize = useNaturalSize(isOpen ? current?.url : undefined);
  const [wide, setWide] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  if (!current) return null;

  const canCompare = Boolean(current.beforeUrl);
  const showCompare = comparing && canCompare;
  const panelOpen = detailsOpen && wide;
  const width = current.width || naturalSize?.width;
  const height = current.height || naturalSize?.height;

  const say = (message: string) => {
    setStatus(message);
    window.setTimeout(() => setStatus((now) => (now === message ? "" : now)), 2500);
  };

  const download = () => {
    void downloadImage(current.url, downloadFileName({ tool, model: current.model, url: current.url, index: selectedIndex }));
  };

  const share = async () => {
    try {
      const result = await shareImage(current.url, current.prompt || "Generated image");
      if (result === "copied") say("Link copied");
      if (result === "unavailable") say("This image has no link to share yet; download it instead");
    } catch {
      say("Could not share this image");
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(current.prompt);
      say("Prompt copied");
    } catch {
      say("Could not copy the prompt");
    }
  };

  const slides: Slide[] = images.map((image) => ({
    src: image.url,
    alt: image.prompt || "Generated image",
    width: image.width || undefined,
    height: image.height || undefined,
  }));

  return (
    <Lightbox
      open={isOpen}
      close={onClose}
      index={selectedIndex}
      slides={slides}
      on={{ view: ({ index }) => { if (index !== selectedIndex) onNavigate(index); } }}
      plugins={images.length > 1 ? [Zoom, Thumbnails, Counter] : [Zoom]}
      carousel={{ finite: images.length <= 1, preload: 2 }}
      controller={{ closeOnBackdropClick: true }}
      zoom={{ scrollToZoom: true, maxZoomPixelRatio: 2 }}
      thumbnails={{ width: 72, height: 54, border: 1, borderRadius: 8, padding: 0, gap: 8, imageFit: "cover", vignette: false }}
      labels={{ Close: "Close viewer" }}
      styles={{
        root: { "--yarl__color_backdrop": "rgba(9, 9, 11, 0.96)" },
        // Leave room for the details panel on wide screens.
        slide: panelOpen ? { paddingRight: "calc(22rem + 16px)" } : undefined,
        thumbnailsContainer: { backgroundColor: "rgba(9, 9, 11, 0.9)" },
      }}
      toolbar={{
        buttons: [
          canCompare && (
            <IconButton
              key="compare"
              label={showCompare ? "Hide before and after" : "Compare before and after"}
              icon={() => <Columns2 className={iconClass} aria-hidden />}
              onClick={() => setComparing((on) => !on)}
              style={showCompare ? { color: "#a78bfa" } : undefined}
            />
          ),
          <IconButton key="download" label="Download" icon={() => <Download className={iconClass} aria-hidden />} onClick={download} />,
          <IconButton key="share" label="Share" icon={() => <Share2 className={iconClass} aria-hidden />} onClick={() => void share()} />,
          <IconButton
            key="details"
            label={detailsOpen ? "Hide details" : "Show details"}
            icon={() => <Info className={iconClass} aria-hidden />}
            onClick={() => setDetailsOpen((open) => !open)}
            style={detailsOpen ? { color: "#a78bfa" } : undefined}
          />,
          "close",
        ].filter(Boolean) as React.ReactNode[],
      }}
      render={{
        // The before/after slider replaces the picture while comparing; zoom applies to the picture only.
        slide: ({ slide, rect }) => {
          const image = images.find((candidate) => candidate.url === slide.src);
          if (!showCompare || !image?.beforeUrl || image !== current) return undefined;
          return (
            <div style={{ width: rect.width, height: rect.height }} className="flex items-center justify-center">
              <ReactCompareSlider
                style={{ width: "100%", height: "100%" }}
                itemOne={<ReactCompareSliderImage src={image.beforeUrl} alt="Before" style={{ objectFit: "contain" }} />}
                itemTwo={<ReactCompareSliderImage src={image.url} alt="After" style={{ objectFit: "contain" }} />}
              />
            </div>
          );
        },
        controls: () => (
          <>
            {showCompare && (
              <div className="pointer-events-none absolute left-4 top-4 flex gap-2 text-[11px] font-bold uppercase tracking-wider">
                <span className="rounded bg-black/70 px-2 py-1 text-zinc-300">Before</span>
                <span className="rounded bg-black/70 px-2 py-1 text-zinc-300">← drag →</span>
                <span className="rounded bg-violet-600/80 px-2 py-1 text-white">After</span>
              </div>
            )}
            {/* Announces copy, share and download results to screen readers and on screen. */}
            <p role="status" aria-live="polite" className={status ? "absolute bottom-24 left-1/2 -translate-x-1/2 rounded-lg bg-zinc-800 px-3 py-2 text-sm text-white shadow-lg" : "sr-only"}>
              {status}
            </p>
            {detailsOpen && (
              <aside
                aria-label="Image details"
                className="absolute bottom-0 right-0 top-16 z-10 w-full overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-5 text-left md:w-88"
              >
                <div className="space-y-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Prompt</h3>
                      {current.prompt && (
                        <button type="button" onClick={() => void copyPrompt()} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white">
                          {status === "Prompt copied" ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />} Copy
                        </button>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">{current.prompt || "No prompt"}</p>
                  </div>

                  <dl className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <dt className="mb-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Model</dt>
                      <dd className="text-zinc-200">{current.model}</dd>
                    </div>
                    {current.provider && (
                      <div>
                        <dt className="mb-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Provider</dt>
                        <dd className="text-zinc-200">{current.provider}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="mb-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Resolution</dt>
                      <dd className="text-zinc-200">{width && height ? `${width} × ${height}` : "Loading…"}</dd>
                    </div>
                    {current.aspect_ratio && (
                      <div>
                        <dt className="mb-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Requested size</dt>
                        <dd className="text-zinc-200">{current.aspect_ratio}</dd>
                      </div>
                    )}
                  </dl>

                  {showToolActions && (
                    <div className="border-t border-zinc-800 pt-5">
                      <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-500">Use this image in</h3>
                      <div className="grid grid-cols-2 gap-2">
                        {HANDOFF_TOOLS.map((handoff) => {
                          const Icon = TOOL_ICONS[handoff.href];
                          return (
                            <Link
                              key={handoff.href}
                              href={withImage(handoff.href, current.url)}
                              onClick={onClose}
                              className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
                            >
                              {Icon && <Icon size={16} aria-hidden className="text-zinc-400" />}
                              {handoff.label}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-3 border-t border-zinc-800 pt-5">
                    <button type="button" onClick={download} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 font-medium text-black transition-colors hover:bg-zinc-200">
                      <Download size={18} aria-hidden /> Download
                    </button>
                    <button type="button" onClick={() => void share()} aria-label="Share image" className="flex items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 p-2.5 text-white transition-colors hover:bg-zinc-700">
                      <Share2 size={18} aria-hidden />
                    </button>
                  </div>
                </div>
              </aside>
            )}
          </>
        ),
      }}
    />
  );
}
