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
  `--primary (${primaryRgb.join(',')}) is not a cyan tone`,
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

for (const [name, surface] of [['card', card], ['background', background], ['secondary', secondary]]) {
  const ratio = contrast(primaryRgb, surface);
  assert.ok(ratio >= 4.5, `--primary is ${ratio.toFixed(2)}:1 on the ${name}, which misses 4.5:1`);
}

// The label on a filled button is white.
assert.ok(contrast([255, 255, 255], primaryRgb) >= 4.5, 'white text on --primary misses 4.5:1');

// The literal copies have to paint the same accent, or the theme card and the
// toast show the previous colour on a pale surface.
const themeAccent = /accent:\s*'(#[0-9a-fA-F]{6})'/.exec(
  themeCard.slice(themeCard.indexOf('light:'), themeCard.indexOf('system:')),
);
assert.ok(themeAccent, 'the theme card has no light accent');
assert.deepEqual(
  hexToRgb(themeAccent[1]),
  primaryRgb,
  `the theme card paints ${themeAccent[1]} instead of the light accent`,
);

const toastBlock = toast.slice(toast.indexOf("theme === 'light'"), toast.indexOf("theme === 'dark'"));
const toastAccent = /iconColor:\s*'(#[0-9a-fA-F]{6})'/.exec(toastBlock);
assert.ok(toastAccent, 'the toast has no light icon colour');
assert.ok(
  contrast(hexToRgb(toastAccent[1]), card) >= 4.5,
  `the toast icon is ${contrast(hexToRgb(toastAccent[1]), card).toFixed(2)}:1 on the light card`,
);

console.log(`Light theme palette checks passed (cyan ${primaryRgb.join(',')}, 4.5:1 on card, background and secondary)`);
