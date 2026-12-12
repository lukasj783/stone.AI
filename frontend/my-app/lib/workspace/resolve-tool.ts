import type { ToolEntry } from './types';

/**
 * The tool a workspace route should render for its catch-all segments, or
 * null when the address is not one of its tools (the route then 404s).
 */
export function resolveTool(tools: readonly ToolEntry[], segments: string[] | undefined): ToolEntry | null {
  if (segments && segments.length > 1) return null;
  const slug = segments?.[0] ?? '';
  const entry = tools.find((t) => t.slug === slug);
  return entry && entry.hasPanel ? entry : null;
}

export function toolHref(base: string, slug: string): string {
  return slug ? `${base}/${slug}` : base;
}

/** Addresses of the `full` tools, on which the workspace frame hides its tab bar. */
export function fullLayoutHrefs(base: string, tools: readonly ToolEntry[]): string[] {
  return tools.filter((t) => t.layout === 'full').map((t) => toolHref(base, t.slug));
}
