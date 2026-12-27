import { useEffect, useState } from 'react';
import { TINT_VAR_NAMES, tintVars } from '../lib/tints';

export type ThemeId = 'cyberpaste' | 'dark' | 'light' | 'system';

const THEME_CLASSES = ['cyberpaste', 'dark', 'light'] as const;

const getSystemIsDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

// System follows the OS but keeps the app's own dark face: cyberpaste.
// Matches CyberSnap behaviour (System never adds its own material).
const resolveTheme = (theme: string): 'cyberpaste' | 'dark' | 'light' => {
  const id = (theme || 'cyberpaste') as ThemeId;
  if (id === 'dark' || id === 'light' || id === 'cyberpaste') return id;
  // 'system' (or any unknown legacy value)
  return getSystemIsDark() ? 'cyberpaste' : 'light';
};

/**
 * Apply a stored theme and tint to the document. Exported so a window entry
 * (the window preloader) can paint the right face on its first frame instead
 * of waiting for the hook effect after mount.
 */
export function applyThemeToDocument(
  theme: string,
  tint?: string
): 'cyberpaste' | 'dark' | 'light' {
  const root = window.document.documentElement;
  const resolved = resolveTheme(theme);
  root.classList.remove(...THEME_CLASSES);
  root.classList.add(resolved);
  // Apply the active accent tint across every resolved face (`cyberpaste`,
  // `dark` Gray, and `light`) so secondary windows stay in sync.
  for (const name of TINT_VAR_NAMES) root.style.removeProperty(name);
  const vars = tintVars(tint, resolved);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  return resolved;
}

export function useTheme(theme: string, tint?: string) {
  const [effectiveTheme, setEffectiveTheme] = useState<'cyberpaste' | 'dark' | 'light'>(() =>
    resolveTheme(theme)
  );

  useEffect(() => {
    const applyTheme = (t: string) => {
      setEffectiveTheme(applyThemeToDocument(t, tint));
    };

    applyTheme(theme);

    // Re-resolve when the OS theme changes while "system" is selected
    if ((theme || 'cyberpaste') === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleChange = () => applyTheme('system');

      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
  }, [theme, tint]);

  return effectiveTheme;
}
