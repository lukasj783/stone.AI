/** The part of browser storage the guide strip needs; tests pass a stand-in. */
export type GuideStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Where a tool's "guide hidden" flag is kept. */
export function guideHiddenKey(slug: string): string {
  return `tool-guide-hidden:${slug}`;
}

/** True once the person has hidden this tool's guide. Blocked or missing storage means "shown". */
export function isGuideHidden(storage: GuideStorage | null | undefined, slug: string): boolean {
  try {
    return storage?.getItem(guideHiddenKey(slug)) === '1';
  } catch {
    return false;
  }
}

/** Remembers that the guide is hidden; does nothing when storage is blocked or missing. */
export function hideGuide(storage: GuideStorage | null | undefined, slug: string): void {
  try {
    storage?.setItem(guideHiddenKey(slug), '1');
  } catch {
    // Storage blocked (private mode, site data off): the guide stays hidden for this visit only.
  }
}
