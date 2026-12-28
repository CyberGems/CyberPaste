type ClosestTarget = { closest(selector: string): unknown } | null | undefined;

const PREVIEW_SELECTOR = '[data-el="clip-card-content"]';
const EXCLUDED_SELECTOR = [
  '[data-el="clip-card-header"]',
  '[data-el="clip-card-footer"]',
  '[data-el="clip-card-hover-actions"]',
  '[data-el="clip-card-bulk-check"]',
  'button',
  'a',
  'input',
  'select',
  'textarea',
  '[role="button"]',
].join(', ');

/** The full peek opens only over the preview area, never over card controls or chrome. */
export function isPreviewPeekTarget(target: ClosestTarget): boolean {
  if (!target) return false;
  if (!target.closest(PREVIEW_SELECTOR)) return false;
  return !target.closest(EXCLUDED_SELECTOR);
}
