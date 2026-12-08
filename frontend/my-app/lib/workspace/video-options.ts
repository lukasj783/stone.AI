/**
 * Helpers for video settings whose choices depend on the selected model.
 */

/**
 * `value` when `options` has it, otherwise `preferred` when offered, otherwise
 * the first option. Keeps a setting valid after switching to a model that does
 * not offer the current choice (for example 4K, then a model that tops out at 1080p).
 */
export function pickOption(value: string, options: readonly string[], preferred: string): string {
  if (options.includes(value)) return value;
  return options.includes(preferred) ? preferred : (options[0] ?? preferred);
}

/** Segmented-control options for resolutions, showing WaveSpeed's `4k` as "4K". */
export function resolutionOptions(values: readonly string[]): { value: string; label: string }[] {
  return values.map((value) => ({ value, label: value === '4k' ? '4K' : value }));
}
