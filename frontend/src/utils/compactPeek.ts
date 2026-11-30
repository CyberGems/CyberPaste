/** Keep the overflow measurement identical to the single-line row rendering. */
export const formatCompactText = (text: string): string => text.replace(/[\n\r\t]+/g, ' ');

/** Measure complete content with the row's current font and available text width. */
export function textOverflowsCompactRow(row: Element, text: string): boolean {
  const preview = row.querySelector<HTMLElement>('[data-el="compact-clip-text"]');
  if (!preview?.isConnected || preview.clientWidth <= 0) return false;
  const available = preview.clientWidth;
  const measure = preview.cloneNode(false) as HTMLElement;
  measure.removeAttribute('data-el');
  measure.textContent = formatCompactText(text);
  measure.setAttribute('aria-hidden', 'true');
  Object.assign(measure.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    display: 'inline-block',
    width: 'max-content',
    minWidth: '0',
    maxWidth: 'none',
    flex: 'none',
    overflow: 'visible',
    textOverflow: 'clip',
  });
  preview.parentElement!.appendChild(measure);
  try {
    // Allow the same one-pixel rounding tolerance as Full at fractional DPI scales.
    return measure.getBoundingClientRect().width > available + 1;
  } finally {
    measure.remove();
  }
}
