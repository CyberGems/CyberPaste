/**
 * Accent tints.
 *
 * Every theme of the app carries a primary colour, written as the `H S% L%`
 * triplet Tailwind's tokens use. A single colour cannot serve both faces: the
 * neon cyan that fills a dark card disappears on a pale one, and the pale one's
 * darkened cyan disappears on a dark card. Each tint therefore carries one
 * triplet per face, plus the RGB triplet the translucent borders and glows read.
 *
 * CyberPaste ships four theme modes; all of them honor the active accent tint:
 *
 * - `cyberpaste` is the app's own dark face.
 * - `dark` is the neutral gray face (monochrome when Silver is chosen).
 * - `light` is the pale face.
 * - `system` resolves to `cyberpaste` or `light`, so it follows whichever one
 *   the OS chose.
 *
 * The values are measured in `scripts/check-light-theme.mjs`. The ten ids are
 * the suite standard (SUITE-TINTS.md).
 */

export const TINT_IDS = [
  'cyan',
  'blue',
  'violet',
  'pink',
  'rose',
  'red',
  'coral',
  'amber',
  'green',
  'silver',
] as const;

export type TintId = (typeof TINT_IDS)[number];

/** A resolved face a tint can paint (`cyberpaste`, `dark` Gray, or `light`). */
export type TintFace = 'cyberpaste' | 'dark' | 'light';

export interface TintColors {
  /** `H S% L%`, the form the Tailwind tokens are written in. */
  hsl: string;
  /** The same colour as `R, G, B`, for the alpha-based borders. */
  rgb: string;
  /** The colour the label on a filled button takes. */
  onAccent: string;
}

export interface Tint {
  id: TintId;
  cyberpaste: TintColors;
  light: TintColors;
}

export const TINTS: readonly Tint[] = [
  {
    id: 'cyan',
    cyberpaste: { hsl: '180 100% 50%', rgb: '0, 255, 255', onAccent: '228 28% 7%' },
    light: { hsl: '193 85% 28%', rgb: '11, 106, 132', onAccent: '0 0% 98%' },
  },
  {
    id: 'blue',
    cyberpaste: { hsl: '210 100% 62%', rgb: '61, 158, 255', onAccent: '228 28% 7%' },
    light: { hsl: '212 85% 34%', rgb: '13, 84, 160', onAccent: '0 0% 98%' },
  },
  {
    id: 'violet',
    cyberpaste: { hsl: '259 100% 73%', rgb: '161, 118, 255', onAccent: '228 28% 7%' },
    light: { hsl: '258 65% 47%', rgb: '104, 42, 197', onAccent: '0 0% 98%' },
  },
  {
    id: 'pink',
    cyberpaste: { hsl: '320 100% 61%', rgb: '255, 56, 189', onAccent: '228 28% 7%' },
    light: { hsl: '320 80% 40%', rgb: '184, 20, 129', onAccent: '0 0% 98%' },
  },
  {
    id: 'rose',
    cyberpaste: { hsl: '340 100% 65%', rgb: '255, 77, 136', onAccent: '228 28% 7%' },
    light: { hsl: '340 75% 38%', rgb: '170, 24, 74', onAccent: '0 0% 98%' },
  },
  {
    id: 'red',
    cyberpaste: { hsl: '0 100% 66%', rgb: '255, 82, 82', onAccent: '228 28% 7%' },
    light: { hsl: '355 90% 26%', rgb: '126, 7, 17', onAccent: '0 0% 98%' },
  },
  {
    id: 'coral',
    cyberpaste: { hsl: '14 100% 56%', rgb: '255, 83, 31', onAccent: '228 28% 7%' },
    light: { hsl: '14 95% 37%', rgb: '184, 47, 5', onAccent: '0 0% 98%' },
  },
  {
    id: 'amber',
    cyberpaste: { hsl: '38 100% 56%', rgb: '255, 176, 31', onAccent: '228 28% 7%' },
    light: { hsl: '32 85% 30%', rgb: '142, 70, 11', onAccent: '0 0% 98%' },
  },
  {
    id: 'green',
    cyberpaste: { hsl: '145 90% 55%', rgb: '44, 242, 136', onAccent: '228 28% 7%' },
    light: { hsl: '147 70% 26%', rgb: '20, 112, 61', onAccent: '0 0% 98%' },
  },
  {
    id: 'silver',
    cyberpaste: { hsl: '214 11% 75%', rgb: '184, 190, 198', onAccent: '216 11% 9%' },
    light: { hsl: '214 10% 34%', rgb: '78, 86, 95', onAccent: '0 0% 98%' },
  },
];

export const DEFAULT_TINT: TintId = 'cyan';

/**
 * Read a stored tint.
 *
 * Profiles written before the tints existed have no value at all, and a
 * profile can be edited by hand, so anything that is not a known id falls back
 * to the default instead of leaving the app without an accent.
 */
export function normalizeTintId(value: unknown): TintId {
  return TINTS.some((tint) => tint.id === value) ? (value as TintId) : DEFAULT_TINT;
}

export function getTint(id: unknown): Tint {
  const normalized = normalizeTintId(id);
  return TINTS.find((tint) => tint.id === normalized)!;
}

/**
 * Resolves `system` to the face it landed on, the same way `useTheme` does.
 * Kept here so the tint and the theme never disagree about which face is up.
 */
export function tintFaceOf(theme: string, systemIsDark: boolean): 'cyberpaste' | 'dark' | 'light' {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  if (theme === 'system') return systemIsDark ? 'cyberpaste' : 'light';
  return 'cyberpaste';
}

export interface BrandIconPalette {
  base: string;
  mid: string;
  bright: string;
  tab: string;
  line: string;
}

/**
 * Calibrated icon color tokens mirrored from `C:/CyberGems/_Branding/palette.json`.
 * Decoupled from UI `--primary` so dark-bodied icons keep strong contrast on
 * every face (especially Light + Silver, where UI accents darken for text).
 */
export const BRAND_ICON_PALETTES: Record<TintFace, Record<TintId, BrandIconPalette>> = {
  cyberpaste: {
    cyan: { base: '#11161f', mid: '#249bb3', bright: '#5fd4e8', tab: '#7bc6d4', line: '#e6e8ec' },
    blue: { base: '#11161f', mid: '#4b83d6', bright: '#7caef5', tab: '#9fc2f5', line: '#e6e8ec' },
    violet: { base: '#11161f', mid: '#8c6dc7', bright: '#b89ced', tab: '#cab5f2', line: '#e6e8ec' },
    pink: { base: '#11161f', mid: '#c45b8f', bright: '#e88cb8', tab: '#f0b0ce', line: '#e6e8ec' },
    rose: { base: '#11161f', mid: '#c2526b', bright: '#e88298', tab: '#f0a8b8', line: '#e6e8ec' },
    red: { base: '#11161f', mid: '#c45454', bright: '#eb8383', tab: '#f2a8a8', line: '#e6e8ec' },
    coral: { base: '#11161f', mid: '#c76d50', bright: '#eb977a', tab: '#f2b8a2', line: '#e6e8ec' },
    amber: { base: '#11161f', mid: '#bf8b38', bright: '#e5b865', tab: '#edd093', line: '#e6e8ec' },
    green: { base: '#11161f', mid: '#439c68', bright: '#76cc98', tab: '#9fd9b6', line: '#e6e8ec' },
    silver: { base: '#11161f', mid: '#87919e', bright: '#bcc5d1', tab: '#d2d8e0', line: '#e6e8ec' },
  },
  dark: {
    cyan: { base: '#1c1c20', mid: '#249bb3', bright: '#5fd4e8', tab: '#7bc6d4', line: '#e2e2e6' },
    blue: { base: '#1c1c20', mid: '#4b83d6', bright: '#7caef5', tab: '#9fc2f5', line: '#e2e2e6' },
    violet: { base: '#1c1c20', mid: '#8c6dc7', bright: '#b89ced', tab: '#cab5f2', line: '#e2e2e6' },
    pink: { base: '#1c1c20', mid: '#c45b8f', bright: '#e88cb8', tab: '#f0b0ce', line: '#e2e2e6' },
    rose: { base: '#1c1c20', mid: '#c2526b', bright: '#e88298', tab: '#f0a8b8', line: '#e2e2e6' },
    red: { base: '#1c1c20', mid: '#c45454', bright: '#eb8383', tab: '#f2a8a8', line: '#e2e2e6' },
    coral: { base: '#1c1c20', mid: '#c76d50', bright: '#eb977a', tab: '#f2b8a2', line: '#e2e2e6' },
    amber: { base: '#1c1c20', mid: '#bf8b38', bright: '#e5b865', tab: '#edd093', line: '#e2e2e6' },
    green: { base: '#1c1c20', mid: '#439c68', bright: '#76cc98', tab: '#9fd9b6', line: '#e2e2e6' },
    silver: { base: '#1c1c1c', mid: '#8e8e8e', bright: '#c2c2c2', tab: '#d6d6d6', line: '#e2e2e2' },
  },
  light: {
    cyan: { base: '#1a2430', mid: '#1f8499', bright: '#1993ad', tab: '#5cb3c4', line: '#f0f3f7' },
    blue: { base: '#19202e', mid: '#3b6fc2', bright: '#3f78d1', tab: '#7fa6e0', line: '#f0f4fa' },
    violet: { base: '#1e1a2b', mid: '#7658b5', bright: '#7e5ec2', tab: '#a892d6', line: '#f4f1fa' },
    pink: { base: '#241821', mid: '#b0487c', bright: '#bd4d85', tab: '#d689b0', line: '#f8f0f5' },
    rose: { base: '#24181e', mid: '#b0405a', bright: '#bd4560', tab: '#d68396', line: '#f8f0f3' },
    red: { base: '#241818', mid: '#b04545', bright: '#bd4a4a', tab: '#d68989', line: '#f8f1f1' },
    coral: { base: '#211c1e', mid: '#b55b3e', bright: '#c46243', tab: '#d99882', line: '#f5f2f0' },
    amber: { base: '#241e16', mid: '#a67326', bright: '#b87e28', tab: '#cfa96b', line: '#f8f5ee' },
    green: { base: '#18241e', mid: '#338556', bright: '#37945e', tab: '#76b891', line: '#f0f7f2' },
    silver: { base: '#1f242c', mid: '#7a8391', bright: '#626c7a', tab: '#a5adb8', line: '#f1f3f6' },
  },
};

export const TINT_VAR_NAMES = [
  '--primary',
  '--primary-rgb',
  '--ring',
  '--primary-foreground',
  '--brand-base',
  '--brand-mid',
  '--brand-bright',
  '--brand-tab',
  '--brand-line',
  '--brand-wordmark-suffix',
] as const;

export function getBrandPalette(id: unknown, face: TintFace): BrandIconPalette {
  const normalized = normalizeTintId(id);
  return BRAND_ICON_PALETTES[face][normalized];
}

/**
 * The colour variables a tint writes for the active face.
 *
 * All three faces (`cyberpaste`, `dark` Gray, and `light`) honor the chosen tint;
 * choosing `silver` on `dark` restores the monochrome silver accent.
 */
export function tintVars(
  id: unknown,
  face: 'cyberpaste' | 'dark' | 'light'
): Record<string, string> {
  const tint = getTint(id);
  const colors = face === 'light' ? tint.light : tint.cyberpaste;
  const brand = getBrandPalette(id, face);
  return {
    '--primary': colors.hsl,
    '--primary-rgb': colors.rgb,
    '--ring': colors.hsl,
    '--primary-foreground': colors.onAccent,
    '--brand-base': brand.base,
    '--brand-mid': brand.mid,
    '--brand-bright': brand.bright,
    '--brand-tab': brand.tab,
    '--brand-line': brand.line,
    '--brand-wordmark-suffix': `color-mix(in srgb, ${brand.bright} 55%, hsl(var(--foreground)))`,
  };
}
