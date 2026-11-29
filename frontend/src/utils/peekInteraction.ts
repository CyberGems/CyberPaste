interface Point {
  x: number;
  y: number;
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
