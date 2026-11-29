import { ClipboardItem } from '../types';
import catalog from '../data/sampleClips.json';
import sampleImage from '../assets/sample-collection.png';

export function generateDemoClips(language = 'en', hotkey = 'Ctrl+Shift+V'): ClipboardItem[] {
  const locale =
    catalog.locales[language.split(/[-_]/)[0] as keyof typeof catalog.locales] ||
    catalog.locales.en;
  const now = new Date().toISOString();
  const samples = [
    {
      clip_type: 'text',
      content: locale.welcome.replace('{hotkey}', hotkey),
      preview: locale.welcomeTitle,
    },
    {
      clip_type: 'image',
      content: new URL(sampleImage, window.location.href).href,
      preview: locale.imageTitle,
    },
    {
      clip_type: 'code',
      content: `${locale.codeTitle}\n${catalog.code}`,
      preview: locale.codeTitle,
    },
    { clip_type: 'url', content: catalog.url, preview: catalog.url },
    { clip_type: 'text', content: locale.notes, preview: locale.notesTitle },
  ];
  return samples.map((clip, index) => ({
    ...clip,
    id: `demo-${index + 1}`,
    content_length: clip.clip_type === 'image' ? 0 : clip.content.length,
    folder_id: null,
    created_at: now,
    source_app: 'CyberPaste.exe',
    source_icon: null,
    metadata: clip.clip_type === 'image' ? JSON.stringify(catalog.image) : null,
    image_path: null,
    is_pinned: false,
  })) as ClipboardItem[];
}
