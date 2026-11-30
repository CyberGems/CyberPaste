interface Point {
  x: number;
  y: number;
}

interface PeekBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A peek gets one appearance per physical visit, regardless of overlay DOM events. */
export function createPeekReentryGate() {
  let shown: { id: string; bounds: () => PeekBounds | null } | null = null;
  const observePointer = (point: Point) => {
    const rect = shown?.bounds();
    if (
      !rect ||
      point.x < rect.left ||
      point.x >= rect.right ||
      point.y < rect.top ||
      point.y >= rect.bottom
    )
      shown = null;
  };
  return {
    shown(id: string, bounds: () => PeekBounds | null) {
      shown = { id, bounds };
    },
    observePointer,
    canOpen(id: string, point: Point) {
      observePointer(point);
      return shown?.id !== id;
    },
    reset() {
      shown = null;
    },
  };
}

/** Images remain transient; text can be entered and scrolled without dismissing it. */
export function keepsPeekOpen(clipType: string, overPeek: boolean): boolean {
  return clipType !== 'image' && overPeek;
}

export function dismissPeekOnMove(
  clipType: string,
  origin: Point | null,
  pointer: Point,
  overPeek: boolean
): boolean {
  if (keepsPeekOpen(clipType, overPeek)) return false;
  return !origin || Math.hypot(pointer.x - origin.x, pointer.y - origin.y) > 18;
}
