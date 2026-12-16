#!/usr/bin/env node
/**
 * Guards the light theme palette.
 *
 * The light face is built on cyan and lives in two places: the HSL tokens in
 * `frontend/src/index.css` and the literal copies the theme card and the toast
 * paint, because neither has the document class applied when it draws. When
 * the accent moved from the Windows blue to cyan, every copy had to move with
 * it. This check fails when one of them drifts or when the ink stops clearing
 * 4.5:1 on the surfaces it is painted on.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8');
const css = read('frontend/src/index.css');
const themeCard = read('frontend/src/components/ThemeCard.tsx');
const toast = read('frontend/src/windows/ToastWindow.tsx');

/** The `:root` block is the light theme: the others are class-scoped. */
const lightBlock = css.slice(css.indexOf('@layer base'), css.indexOf('  .dark {'));

// --primary is `H S% L%`: hue, saturation and lightness read from one
// declaration, the same way every other token in this block is written.
const mainToken = /--primary:\s*(\d+)\s+(\d+)%\s+(\d+)%/.exec(lightBlock);
assert.ok(mainToken, 'the light theme has no --primary');
const hue = Number(mainToken[1]);

const hexToRgb = (hex) => {
  const value = hex.replace('#', '');
  return [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16));
};
const hslToRgb = (hue, saturation, lightness) => {
  const h = Number(hue) / 360;
  const s = Number(saturation) / 100;
  const l = Number(lightness) / 100;
  const channel = (n) => {
    const k = (n + h * 12) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4)];
};
const luminance = (rgb) => {
  const linear = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};
const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

// --primary is `H S% L%`: the three numbers are read from the declaration
// itself, because the token is written as one value, not as named parts.
const primaryDecl = /--primary:\s*(\d+)\s+(\d+)%\s+(\d+)%/.exec(lightBlock);
assert.ok(primaryDecl, 'the light theme has no --primary');
const [, primaryHue, primarySat, primaryLight] = primaryDecl;
const primaryRgb = hslToRgb(primaryHue, primarySat, primaryLight);

// Cyan, not blue: the green channel carries it and the red one is the lowest.
assert.ok(
  primaryRgb[2] > primaryRgb[0] && primaryRgb[1] > primaryRgb[0],
  `--primary (${primaryRgb.join(',')}) is not a cyan tone`
);

// The surfaces the theme defines, in the order the declaration lists them.
const surfaceToken = (name) => {
  const decl = new RegExp(`--${name}:\\s*(\\d+)\\s+(\\d+)%\\s+(\\d+)%`).exec(lightBlock);
  assert.ok(decl, `the light theme has no --${name}`);
  return hslToRgb(decl[1], decl[2], decl[3]);
};
const card = surfaceToken('card');
const background = surfaceToken('background');
const secondary = surfaceToken('secondary');

for (const [name, surface] of [
  ['card', card],
  ['background', background],
  ['secondary', secondary],
]) {
  const ratio = contrast(primaryRgb, surface);
  assert.ok(ratio >= 4.5, `--primary is ${ratio.toFixed(2)}:1 on the ${name}, which misses 4.5:1`);
}

// The label on a filled button is white.
assert.ok(contrast([255, 255, 255], primaryRgb) >= 4.5, 'white text on --primary misses 4.5:1');

// The literal copies have to paint the same accent, or the theme card and the
// toast show the previous colour on a pale surface.
const themeAccent = /accent:\s*'(#[0-9a-fA-F]{6})'/.exec(
  themeCard.slice(themeCard.indexOf('light:'), themeCard.indexOf('system:'))
);
assert.ok(themeAccent, 'the theme card has no light accent');
assert.deepEqual(
  hexToRgb(themeAccent[1]),
  primaryRgb,
  `the theme card paints ${themeAccent[1]} instead of the light accent`
);

// The toast window paints from theme tokens now: it resolves the face and
// tint through the shared useTheme hook, so its icon colour is --primary —
// already asserted at 4.5:1 on the light card above.
assert.ok(
  /useTheme\(settings\?\.theme/.test(toast),
  'the toast does not resolve its theme through useTheme'
);
assert.ok(
  /iconColor:\s*'hsl\(var\(--primary\)\)'/.test(toast),
  'the toast icon colour is not the --primary token'
);
assert.ok(/bg-card/.test(toast), 'the toast container is not on the card token');

// The in-app toasts keep Sonner's own rich colours unless the theme replaces
// them. On the light face those measured 3.08:1 for a warning and 4.26:1 for
// a success, so a line such as "Copied to folder <name>" was hard to read.
const sonnerLight = css.slice(css.indexOf('.light [data-sonner-toaster]'));
const sonnerBlock = sonnerLight.slice(0, sonnerLight.indexOf('}'));
const toastPairs = ['success', 'info', 'warning', 'error', 'normal'].map((kind) => {
  const bg = new RegExp(`--${kind}-bg:\\s*(#[0-9a-fA-F]{6})`).exec(sonnerBlock);
  const ink = new RegExp(`--${kind}-text:\\s*(#[0-9a-fA-F]{6})`).exec(sonnerBlock);
  if (kind === 'normal') {
    assert.ok(bg && ink, 'the plain toast has no light colours');
    return { kind, bg: bg[1], ink: ink[1] };
  }
  assert.ok(bg && ink, `the ${kind} toast has no light colours`);
  return { kind, bg: bg[1], ink: ink[1] };
});
for (const { kind, bg, ink } of toastPairs) {
  const ratio = contrast(hexToRgb(bg), hexToRgb(ink));
  assert.ok(ratio >= 4.5, `the ${kind} toast is ${ratio.toFixed(2)}:1 on the light face`);
}

// The Toaster has to be told the resolved theme. Reading the stored
// preference painted the dark toast over the light face whenever the user
// chose "system" on a light desktop.
const toaster = /theme=\{[^}]*effectiveTheme[^}]*\}/.test(read('frontend/src/App.tsx'));
assert.ok(toaster, 'the Toaster reads the stored theme instead of the resolved one');

console.log(
  `Light theme palette checks passed (cyan ${primaryRgb.join(',')}, 4.5:1 on card, background, secondary and five toast types)`
);

// The dark faces get the same treatment: secondary text and the semantic
// colours must clear 4.5:1 on every surface they are painted on, and a
// filled destructive button must keep its label readable.
const themeBlock = (selector) => {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `no ${selector} theme block`);
  const end = css.indexOf('\n  }', start);
  return css.slice(start, end);
};
const tokenRgb = (block, name) => {
  const decl = new RegExp(
    `--${name}:\\s*(\\d+)\\s+(\\d+(?:\\.\\d+)?)%\\s+(\\d+(?:\\.\\d+)?)%`
  ).exec(block);
  assert.ok(decl, `a theme block has no --${name}`);
  return hslToRgb(decl[1], decl[2], decl[3]);
};
for (const [face, block] of [
  ['light', lightBlock],
  ['dark', themeBlock('  .dark {')],
  ['cyberpaste', themeBlock('  .cyberpaste {')],
]) {
  const muted = tokenRgb(block, 'muted-foreground');
  for (const surface of ['card', 'background', 'muted', 'secondary']) {
    const ratio = contrast(muted, tokenRgb(block, surface));
    assert.ok(ratio >= 4.5, `${face} muted-foreground is ${ratio.toFixed(2)}:1 on ${surface}`);
  }
  const destructive = tokenRgb(block, 'destructive');
  const destructiveRatio = contrast(tokenRgb(block, 'destructive-foreground'), destructive);
  assert.ok(
    destructiveRatio >= 4.5,
    `${face} destructive label is ${destructiveRatio.toFixed(2)}:1`
  );
  for (const kind of ['success', 'warning', 'info']) {
    const ink = tokenRgb(block, kind);
    const onCard = contrast(ink, tokenRgb(block, 'card'));
    assert.ok(onCard >= 4.5, `${face} ${kind} text is ${onCard.toFixed(2)}:1 on the card`);
    const onItself = contrast(tokenRgb(block, `${kind}-foreground`), ink);
    assert.ok(onItself >= 4.5, `${face} ${kind} label is ${onItself.toFixed(2)}:1 on its own fill`);
  }
}
console.log(
  'Dark-face palette checks passed (muted, semantic and destructive pairs clear 4.5:1 on every face)'
);

// The destination name in "Copied to folder <name>" is read from the list the
// load call returns. Looking it up in the `folders` state found the array of
// the render that created the handler, so the name never appeared, whatever
// the theme. This guards the shape: a copy handler must not resolve a folder
// name from the state snapshot.
const app = read('frontend/src/App.tsx');
const staleLookups = [...app.matchAll(/folderName\s*=\s*[^;]*?\bfolders\.find\(/g)];
assert.equal(
  staleLookups.length,
  0,
  'a copy handler reads the folder name from the state snapshot instead of the list loadFolders returned'
);
assert.match(app, /await loadFolders\(\)/, 'loadFolders is not awaited anywhere');

// The pin tip's "do not show again" box ships checked, as in the rest of the
// suite: dismissing the tip is meant to be the last time it appears. Both the
// state and the ref start on, because the ref is what dismiss() reads.
const pinTip = read('frontend/src/windows/TrayPinTipWindow.tsx');
assert.match(
  pinTip,
  /useState\(true\);\s*\n\s*const dontShowAgainRef = useRef\(true\);/,
  'the pin tip does not start with "do not show again" checked'
);

// ── Accent tints ──────────────────────────────────────────────────────────
// The tint table is the accent the app paints, per face. Every entry is set as
// text on its face and, on the pale one, also carries a white label, so both
// directions are measured. A new tint cannot ship without clearing 4.5:1.
const tintsSource = read('frontend/src/lib/tints.ts');
const tints = [];
const tintEntry =
  /id: '([a-z]+)',\s*cyberpaste: \{ hsl: '([\d.]+) ([\d.]+)% ([\d.]+)%', rgb: '([\d, ]+)', onAccent: '[^']+' \},\s*light: \{ hsl: '([\d.]+) ([\d.]+)% ([\d.]+)%', rgb: '([\d, ]+)', onAccent: '[^']+' \}/g;
for (const match of tintsSource.matchAll(tintEntry)) {
  tints.push({
    id: match[1],
    dark: hslToRgb(match[2], match[3], match[4]),
    darkRgb: match[5],
    light: hslToRgb(match[6], match[7], match[8]),
    lightRgb: match[9],
  });
}
assert.ok(
  tints.length >= 7,
  `expected at least 7 tints in frontend/src/lib/tints.ts, found ${tints.length}`
);
assert.equal(tints.at(-1)?.id, 'silver', 'silver must be the last tint preset');

const PASTE_DARK_SURFACES = [
  '#0D0F17', '#171A28', '#21263A', '#15181C',
  '#141619', '#1D2024', '#1F2226', '#212529',
].map(hexToRgb);
const PASTE_LIGHT_SURFACES = ['#E0E9EB', '#EEF5F7', '#D7E2E5', '#DEE6E8', '#ffffff'].map(hexToRgb);
const worstOn = (color, surfaces) =>
  Math.min(...surfaces.map((surface) => contrast(color, surface)));

for (const tint of tints) {
  const darkMin = worstOn(tint.dark, PASTE_DARK_SURFACES);
  assert.ok(darkMin >= 4.5, `tint ${tint.id} is ${darkMin.toFixed(2)}:1 as text on the dark face`);
  const lightMin = worstOn(tint.light, PASTE_LIGHT_SURFACES);
  assert.ok(
    lightMin >= 4.5,
    `tint ${tint.id} is ${lightMin.toFixed(2)}:1 as text on the pale face`
  );
  assert.ok(
    contrast([255, 255, 255], tint.light) >= 4.5,
    `white on the pale ${tint.id} fill misses 4.5:1`
  );
}

// The default has to be the one the CSS ships, or every window flashes the
// other colour before the hook runs.
const defaultTint = /DEFAULT_TINT: TintId = '([a-z]+)'/.exec(tintsSource);
assert.ok(defaultTint, 'the tint table has no default');
const firstTint = tints[0];
assert.equal(defaultTint[1], firstTint.id, 'the default tint is not the first entry');
assert.deepEqual(firstTint.light, primaryRgb, 'the default light tint is not the light --primary');

console.log(
  `Accent tint checks passed (${tints.length} tints, ${firstTint.id} by default, 4.5:1 on both faces)`
);
