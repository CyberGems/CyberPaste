import { useEffect, useState } from 'react';
import { tintVars } from '../lib/tints';

export type ThemeId = 'cyberpaste' | 'dark' | 'light' | 'system';

const THEME_CLASSES = ['cyberpaste', 'dark', 'light'] as const;

/** Inline variables a tint may write; cleared before each apply so switching
 * to the neutral `dark` face never keeps the previous tint's accent. */
const TINT_VARS = ['--primary', '--primary-rgb', '--ring', '--primary-foreground'] as const;

const getSystemIsDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

// System follows the OS but keeps the app's own dark face: cyberpaste.
// Matches CyberSnap behaviour (System never adds its own material).
const resolveTheme = (theme: string): 'cyberpaste' | 'dark' | 'light' => {
  const id = (theme || 'cyberpaste') as ThemeId;
  if (id === 'dark' || id === 'light' || id === 'cyberpaste') return id;
  // 'system' (or any unknown legacy value)
  return getSystemIsDark() ? 'cyberpaste' : 'light';
};

export function useTheme(theme: string, tint?: string) {
  const [effectiveTheme, setEffectiveTheme] = useState<'cyberpaste' | 'dark' | 'light'>(() =>
    resolveTheme(theme)
  );

  useEffect(() => {
    const root = window.document.documentElement;

    const applyTheme = (t: string) => {
      const resolved = resolveTheme(t);
      root.classList.remove(...THEME_CLASSES);
      root.classList.add(resolved);
      // The tint writes the accent family on top of the class, so every window
      // that calls this hook follows the choice without its own copy. The
      // neutral face keeps the silver from the stylesheet and gets nothing.
      for (const name of TINT_VARS) root.style.removeProperty(name);
      const vars = tintVars(tint, resolved);
      if (vars) {
        for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
      }
      setEffectiveTheme(resolved);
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
