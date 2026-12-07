import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ImageToolPanel from '@/components/workspace/image/ImageToolPanel';
import { IMAGE_TOOLS } from '@/lib/workspace/image-tools';
import { resolveTool } from '@/lib/workspace/resolve-tool';

type Props = { params: Promise<{ tool?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const entry = resolveTool(IMAGE_TOOLS, (await params).tool);
  if (!entry) return {};
  return { title: entry.slug ? entry.label : 'Image' };
}

export default async function ImageToolPage({ params }: Props) {
  const entry = resolveTool(IMAGE_TOOLS, (await params).tool);
  if (!entry) notFound();
  return <ImageToolPanel slug={entry.slug} />;
}
