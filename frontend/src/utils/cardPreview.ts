import type { ClipboardItem } from '../types';

/** Card bodies and Compact labels have different jobs, especially for samples. */
export function cardText(clip: ClipboardItem): string {
  return clip.card_preview ?? (clip.content || clip.preview);
}
