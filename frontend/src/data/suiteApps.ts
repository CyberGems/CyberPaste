export interface SuiteApp {
  slug: string;
  name: string;
  site: string;
  icon: string;
}

// Local catalog, adapted from CyberNotes' CyberGems suite recommendations.
// Keeping it in the bundle avoids network requests while rendering About/tray.
// The blurbs are not here: they live in the translation catalog under
// `suite.<slug>.short` and `suite.<slug>.tagline`, so every shipped language
// gets the same copy instead of an English/Spanish pair.
export const SUITE_APPS: SuiteApp[] = [
  {
    slug: 'cyberclock',
    name: 'CyberClock',
    site: 'https://cybergems.org/apps/cyberclock/',
    icon: '/suite/cyberclock.png',
  },
  {
    slug: 'cyberfeeds',
    name: 'CyberFeeds',
    site: 'https://cybergems.org/apps/cyberfeeds/',
    icon: '/suite/cyberfeeds.png',
  },
  {
    slug: 'cyberlauncher',
    name: 'CyberLauncher',
    site: 'https://cybergems.org/apps/cyberlauncher/',
    icon: '/suite/cyberlauncher.png',
  },
  {
    slug: 'cybermanager',
    name: 'CyberManager',
    site: 'https://cybergems.org/apps/cybermanager/',
    icon: '/suite/cybermanager.png',
  },
  {
    slug: 'cybernotes',
    name: 'CyberNotes',
    site: 'https://cybergems.org/apps/cybernotes/',
    icon: '/suite/cybernotes.png',
  },
  {
    slug: 'cyberpaste',
    name: 'CyberPaste',
    site: 'https://cybergems.org/apps/cyberpaste/',
    icon: '/suite/cyberpaste.png',
  },
  {
    slug: 'cybersnap',
    name: 'CyberSnap',
    site: 'https://cybergems.org/apps/cybersnap/',
    icon: '/suite/cybersnap.png',
  },
  {
    slug: 'cybertray',
    name: 'CyberTray',
    site: 'https://cybergems.org/apps/cybertray/',
    icon: '/suite/cybertray.png',
  },
  {
    slug: 'cyberviewer',
    name: 'CyberViewer',
    site: 'https://cybergems.org/apps/cyberviewer/',
    icon: '/suite/cyberviewer.png',
  },
  {
    slug: 'cyberwall',
    name: 'CyberWall',
    site: 'https://cybergems.org/apps/cyberwall/',
    icon: '/suite/cyberwall.png',
  },
];

export const RECOMMENDED_SUITE_APPS = SUITE_APPS.filter((app) => app.slug !== 'cyberpaste');

/** Translation key for an app's one-line description. */
export function suiteShortKey(slug: string): string {
  return `suite.${slug}.short`;
}

/** Translation key for an app's tagline. */
export function suiteTaglineKey(slug: string): string {
  return `suite.${slug}.tagline`;
}

export function suiteInitial(name: string): string {
  return name.replace(/^Cyber/, '').slice(0, 1) || name.slice(0, 1);
}
