"use client";
import { useEffect, useEffectEvent } from 'react';
import HandoffNotice from '@/components/workspace/HandoffNotice';
import { useHandoffImage } from '@/lib/workspace/use-handoff-image';

/**
 * Loads an image sent to the editor from another tool and hands it over as a
 * data URL, the same form the editor's own upload produces. Shows a notice
 * over the canvas while loading or on failure. Render it under Suspense.
 */
export default function EditHandoff({ onImage }: { onImage: (dataUrl: string) => void }) {
  const handoff = useHandoffImage();
  const applyImage = useEffectEvent(onImage);

  useEffect(() => {
    if (!handoff.file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') applyImage(reader.result);
    };
    reader.readAsDataURL(handoff.file);
    return () => reader.abort();
  }, [handoff.file]);

  if (!handoff.loading && !handoff.error) return null;
  return (
    <div className="absolute left-1/2 top-16 z-30 -translate-x-1/2">
      <HandoffNotice handoff={handoff} className="shadow-xl shadow-black/50" />
    </div>
  );
}
