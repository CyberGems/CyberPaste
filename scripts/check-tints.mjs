#!/usr/bin/env node
/**
 * Checks the tint table the way the windows consume it.
 *
 * `check-light-theme.mjs` measures the colours; this one checks the wiring,
 * because the accent is applied by a hook that every window calls and a wrong
 * face resolution would paint the dark cyan on the pale card without any
 * colour being wrong on its own.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const source = readFileSync(path.join(root, 'frontend/src/lib/tints.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  fileName: 'tints.ts',
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
const { TINTS, DEFAULT_TINT, normalizeTintId, tintFaceOf, tintVars } = await import(moduleUrl);

const results = {
  defaultTint: DEFAULT_TINT,
  ids: TINTS.map((tint) => tint.id),
  fallbacks: [undefined, null, '', 'magenta', 7].map((value) => normalizeTintId(value)),
  systemLight: tintFaceOf('system', false),
  systemDark: tintFaceOf('system', true),
  unknown: tintFaceOf('nonsense', true),
  darkTint: tintVars('violet', 'dark'),
  pasteVars: tintVars('violet', 'cyberpaste'),
  lightVars: tintVars('violet', 'light'),
};

assert.equal(results.defaultTint, 'cyan', 'the default tint is not cyan');
assert.equal(results.ids.length, 7, 'expected 7 tint presets');
assert.equal(results.ids[0], 'cyan', 'cyan must be the first tint preset');
assert.equal(results.ids.at(-1), 'silver', 'silver must be the last tint preset');
assert.deepEqual(results.fallbacks, Array(5).fill('cyan'), 'an unknown tint does not fall back to cyan');
assert.equal(results.systemLight, 'light', 'system on a light desktop does not resolve to the light face');
assert.equal(results.systemDark, 'cyberpaste', 'system on a dark desktop does not resolve to the app face');
assert.equal(results.unknown, 'cyberpaste', 'an unknown theme does not resolve to the app face');

// Gray (`dark`) honors the active tint just like `cyberpaste`; Silver restores monochrome gray.
assert.ok(results.darkTint, 'the gray face received no tint');
assert.ok(results.pasteVars, 'the app face received no tint');
assert.ok(results.lightVars, 'the light face received no tint');
assert.deepEqual(results.darkTint, results.pasteVars, 'gray face tint differs from dark face tint');

const silverDark = tintVars('silver', 'dark');
const silverLight = tintVars('silver', 'light');
assert.equal(silverDark['--primary'], '214 11% 75%');
assert.equal(silverDark['--primary-rgb'], '184, 190, 198');
assert.equal(silverLight['--primary'], '214 10% 34%');
assert.equal(silverLight['--primary-rgb'], '78, 86, 95');

// The two faces must not paint the same value, or one of them is unreadable.
assert.notEqual(
  results.pasteVars['--primary'],
  results.lightVars['--primary'],
  'both faces paint the same accent',
);
for (const key of ['--primary', '--primary-rgb', '--ring', '--primary-foreground']) {
  assert.ok(results.pasteVars[key], `the app face has no ${key}`);
  assert.ok(results.lightVars[key], `the light face has no ${key}`);
}

// Every window that paints a face has to pass the tint to the hook, or it
// keeps the CSS default while the main window changes.
const read = (file) => readFileSync(path.join(root, file), 'utf8');
for (const file of [
  'frontend/src/App.tsx',
  'frontend/src/components/SettingsPanel.tsx',
  'frontend/src/windows/OnboardingWindow.tsx',
  'frontend/src/windows/AboutWindow.tsx',
  'frontend/src/windows/SettingsWindow.tsx',
  'frontend/src/windows/TrayPinTipWindow.tsx',
]) {
  const source = read(file);
  assert.match(source, /useTheme\([^)]*tint/, `${file} calls useTheme without the tint`);
}

const trayMenuSource = read('frontend/src/windows/TrayMenuWindow.tsx');
assert.match(trayMenuSource, /tintVars\(/, 'TrayMenuWindow does not apply tintVars');
assert.match(trayMenuSource, /--brand-accent/, 'TrayMenuWindow wordmark does not lock --brand-accent');
const aboutSource = read('frontend/src/windows/AboutWindow.tsx');
assert.match(aboutSource, /--brand-accent-rgb/, 'AboutWindow logo glow does not lock --brand-accent-rgb');

// The onboarding is a separate window with its own Rust draft, so it has to
// carry the tint through that struct: a choice made there must survive the
// restart that finishing onboarding performs.
const onboardingTs = read('frontend/src/windows/OnboardingWindow.tsx');
const onboardingRs = read('src-tauri/src/onboarding.rs');
assert.match(onboardingTs, /tint: settings\.tint/, 'the onboarding draft does not seed the tint');
assert.match(onboardingTs, /update\(\{ tint:/, 'the onboarding has no tint control');
assert.match(onboardingRs, /pub tint: String/, 'the Rust draft has no tint field');
assert.match(onboardingRs, /settings\.tint = self\.tint\.clone\(\)/, 'the draft does not apply the tint');

console.log(
  `Tint wiring passed (${results.ids.length} tints, ${results.defaultTint} by default, every window and the onboarding follow it)`,
);
