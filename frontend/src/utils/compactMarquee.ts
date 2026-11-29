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
