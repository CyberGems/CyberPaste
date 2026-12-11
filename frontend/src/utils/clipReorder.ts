type ReorderClip = { id: string; is_pinned?: boolean };

export function isReorderTargetBlocked(
  clips: ReorderClip[],
  draggedId: string | null,
  targetId: string,
  position: 'before' | 'after',
  isMainList: boolean,
  isCrossFolder: boolean
): boolean {
  const target = clips.find((clip) => clip.id === targetId);
  const dragged = clips.find((clip) => clip.id === draggedId);
  if (!target || (!isCrossFolder && !dragged)) return true;

  // A destination copy is unpinned, even if its source was pinned.
  const draggedPinned = !isCrossFolder && !!dragged?.is_pinned;
  if (!draggedPinned && target.is_pinned) return true;

  // The main list reserves slot 1 for the live clipboard, never a pin anchor.
  return draggedPinned && isMainList && clips[0]?.id === targetId && position === 'before';
}
