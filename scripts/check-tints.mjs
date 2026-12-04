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
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const run = (code) =>
  execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', code], {
    cwd: root,
    encoding: 'utf8',
  });

const moduleUrl = pathToFileURL(path.join(root, 'frontend/src/lib/tints.ts')).href
const output = run(`
  import { TINTS, DEFAULT_TINT, normalizeTintId, tintFaceOf, tintVars } from ${JSON.stringify(moduleUrl)};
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
  console.log(JSON.stringify(results));
`);

const results = JSON.parse(output);

assert.equal(results.defaultTint, 'cyan', 'the default tint is not cyan');
assert.deepEqual(results.fallbacks, Array(5).fill('cyan'), 'an unknown tint does not fall back to cyan');
assert.equal(results.systemLight, 'light', 'system on a light desktop does not resolve to the light face');
assert.equal(results.systemDark, 'cyberpaste', 'system on a dark desktop does not resolve to the app face');
assert.equal(results.unknown, 'cyberpaste', 'an unknown theme does not resolve to the app face');

// The neutral face is silver by design: a tint must leave it alone.
assert.equal(results.darkTint, null, 'the gray face received a tint');
assert.ok(results.pasteVars, 'the app face received no tint');
assert.ok(results.lightVars, 'the light face received no tint');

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
const { readFileSync } = await import('node:fs');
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
