/** Measure the complete text with the exact card font, wrapping and content width. */
export function textOverflowsCard(content: HTMLElement, text: string): boolean {
  const preview = content.querySelector('pre');
  const viewport = preview?.parentElement;
  if (!preview || !viewport || !viewport.clientWidth || !viewport.clientHeight) return false;
  const measure = preview.cloneNode(false) as HTMLElement;
  measure.textContent = text;
  Object.assign(measure.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    width: `${preview.clientWidth}px`,
    height: 'auto',
    maxHeight: 'none',
  });
  measure.setAttribute('aria-hidden', 'true');
  viewport.appendChild(measure);
  try {
    return (
      measure.scrollHeight > viewport.clientHeight + 1 ||
      measure.scrollWidth > viewport.clientWidth + 1
    );
  } finally {
    measure.remove();
  }
}
