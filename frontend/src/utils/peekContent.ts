import type { ClipboardItem } from '../types';

type ReadClip = (id: string) => Promise<ClipboardItem>;

/** Load text bodies on demand; image thumbnails and file previews keep their existing path. */
export async function loadPeekContent(clip: ClipboardItem, read: ReadClip): Promise<ClipboardItem> {
  if (!['text', 'code', 'url', 'rtf'].includes(clip.clip_type)) return clip;
  if (clip.content && Array.from(clip.content).length >= clip.content_length) return clip;
  return read(clip.id);
}

/** Prevent a late response from reopening a dismissed peek or replacing a newer clip. */
export function createPeekContentLoader(read: ReadClip) {
  let generation = 0;
  return {
    cancel() {
      generation++;
    },
    async load(
      clip: ClipboardItem,
      accepts?: (complete: ClipboardItem) => boolean
    ): Promise<ClipboardItem | null> {
      const request = ++generation;
      const complete = await loadPeekContent(clip, read);
      if (request !== generation) return null;
      return !accepts || accepts(complete) ? complete : null;
    },
  };
}
