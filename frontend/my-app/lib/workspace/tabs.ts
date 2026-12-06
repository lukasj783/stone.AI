import type { ToolEntry, ToolGroup } from './types';
import { toolHref } from './resolve-tool.ts'; // extension so `node --test` can load it

export interface TabItem {
  label: string;
  href: string;
}

export interface Tab {
  label: string;
  /** One item: the tab is a plain link. Several: the tab opens a dropdown. */
  items: TabItem[];
}

/**
 * Turns a workspace's groups into the tabs its tab bar shows. Throws when a
 * group names an unknown slug or a tool is in no group or in two, so a
 * mistake in the group list fails loudly instead of hiding a tool.
 */
export function buildTabs(base: string, tools: readonly ToolEntry[], groups: readonly ToolGroup[]): Tab[] {
  const seen = new Set<string>();
  const tabs = groups.map((group) => ({
    label: group.label,
    items: group.slugs.map((slug) => {
      const tool = tools.find((t) => t.slug === slug);
      if (!tool) throw new Error(`Tab "${group.label}" names unknown tool "${slug}"`);
      if (seen.has(slug)) throw new Error(`Tool "${slug}" is in more than one tab`);
      seen.add(slug);
      return { label: tool.label, href: toolHref(base, slug) };
    }),
  }));
  const missing = tools.filter((t) => !seen.has(t.slug)).map((t) => t.slug || '(home)');
  if (missing.length) throw new Error(`Tools in no tab: ${missing.join(', ')}`);
  return tabs;
}

/** The index of the tab holding the page at `pathname`, or -1. */
export function activeTabIndex(tabs: readonly Tab[], pathname: string): number {
  return tabs.findIndex((tab) => tab.items.some((item) => item.href === pathname));
}
