import suiteManifest from './suite.json';

export interface SuiteApp {
  slug: string;
  name: string;
  site: string;
  icon: string;
}

interface SuiteManifestApp {
  slug: string;
  name: string;
  site: string;
}

interface SuiteManifest {
  apps: SuiteManifestApp[];
}

// Local catalog derived from the canonical suite.json manifest (kept in sync
// with CyberLauncher/public/assets/suite/suite.json). Keeping it in the bundle
// avoids network requests while rendering About/tray. The blurbs are not
// here: they live in the translation catalog under `suite.<slug>.short` and
// `suite.<slug>.tagline`, so every shipped language gets the same copy
// instead of an English/Spanish pair. Only slug, name and site come from the
// manifest; the icon path is derived from the slug.
export const SUITE_APPS: SuiteApp[] = (suiteManifest as SuiteManifest).apps.map((app) => ({
  slug: app.slug,
  name: app.name,
  site: app.site,
  icon: `/suite/${app.slug}.png`,
}));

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
