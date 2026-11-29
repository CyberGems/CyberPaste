export interface MarqueeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Select against content coordinates, including rows outside the virtual DOM. */
export function compactMarqueeIds(
  ids: readonly string[],
  rowHeight: number,
  rect: MarqueeRect,
  rowLeft: number,
  rowRight: number,
  initial: ReadonlySet<string> = new Set()
): Set<string> {
  const selected = new Set(initial);
  if (rowHeight <= 2 || rect.right < rowLeft || rect.left > rowRight) return selected;
  const first = Math.max(0, Math.floor(rect.top / rowHeight));
  const last = Math.min(ids.length - 1, Math.floor(rect.bottom / rowHeight));
  for (let index = first; index <= last; index++) {
    if (rect.bottom >= index * rowHeight + 1 && rect.top <= (index + 1) * rowHeight - 1) {
      selected.add(ids[index]);
    }
  }
  return selected;
}

export function sameSelection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/** Match card faces in a virtual grid, retaining clips scrolled out of the DOM. */
export function gridMarqueeIds(
  ids: readonly string[],
  columns: number,
  columnWidth: number,
  rowHeight: number,
  offsetX: number,
  rect: MarqueeRect,
  initial: ReadonlySet<string> = new Set()
): Set<string> {
  const selected = new Set(initial);
  if (columns < 1 || columnWidth <= 16 || rowHeight <= 16) return selected;
  const cardWidth = Math.min(600, columnWidth - 16);
  const insetX = (columnWidth - cardWidth) / 2;
  ids.forEach((id, index) => {
    const left = offsetX + (index % columns) * columnWidth + insetX;
    const top = Math.floor(index / columns) * rowHeight + 8;
    if (
      rect.right >= left &&
      rect.left <= left + cardWidth &&
      rect.bottom >= top &&
      rect.top <= top + rowHeight - 16
    )
      selected.add(id);
  });
  return selected;
}
