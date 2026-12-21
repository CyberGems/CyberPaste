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
  return {
    '--primary': colors.hsl,
    '--primary-rgb': colors.rgb,
    '--ring': colors.hsl,
    '--primary-foreground': colors.onAccent,
  };
}
