#!/usr/bin/env node
/**
 * Static guard for the CyberPaste search-field highlight standard.
 *
 * Every search surface shares the suite .search-field rules in index.css: the
 * border leans toward the primary accent, the surface lifts, the icon and
 * caret take the accent and a 2px underline opens from the centre while
 * focused. The lock screen keeps .lock-field as an alias of the same rules.
 * The guard pins the shared CSS and each surface's markup so a later edit
 * cannot drop back to a one-off focus ring.
 */
import fs from 'node:fs';

const failures = [];
const fail = (message) => failures.push(message);
const read = (file) => fs.readFileSync(file, 'utf8');
const count = (source, needle) => source.split(needle).length - 1;
const requireFragments = (file, fragments) => {
  const source = read(file);
  for (const fragment of fragments) {
    if (!source.includes(fragment)) fail(`${file} lost ${fragment}`);
  }
  return source;
};
const forbidFragments = (file, fragments) => {
  const source = read(file);
  for (const fragment of fragments) {
    if (source.includes(fragment)) fail(`${file} still carries ${fragment}`);
  }
};

// Shared rules in index.css.
const css = requireFragments('frontend/src/index.css', [
  '.search-field,',
  '.lock-field {',
  'min-inline-size: min(140px, 100%);',
  'border: 1px solid var(--search-line, hsl(var(--border)));',
  'background-color: var(--search-bg, hsl(var(--input)));',
  '.search-field--popover {',
  '--search-bg: hsl(var(--popover));',
  '.search-field:hover,',
  '.lock-field:hover {',
  'hsl(var(--primary)) 30%, hsl(var(--border))',
  '.search-field:focus-within,',
  '.lock-field:focus-within {',
  'hsl(var(--primary)) 45%, hsl(var(--border))',
  'box-shadow: inset 0 1px 0 color-mix(in srgb, hsl(var(--primary)) 14%, transparent);',
  '.lock-field.has-error {',
  '.search-field .search-icon {',
  '.search-field:focus-within .search-icon {',
  'color: hsl(var(--primary));',
  '.search-field input,',
  '.lock-field input {',
  'caret-color: hsl(var(--primary));',
  'outline: none;',
  'user-select: text;',
  '.search-field input::-webkit-search-cancel-button,',
  '.search-underline,',
  '.lock-underline {',
  'background: linear-gradient(',
  'hsl(var(--primary)) 14%,',
  'hsl(var(--primary)) 86%,',
  'opacity: 0;',
  'transform: scaleX(0);',
  '.search-field:focus-within .search-underline,',
  '.lock-field:focus-within .lock-underline {',
  'opacity: 1;',
  'transform: scaleX(1);',
  'prefers-reduced-motion: reduce',
]);
for (const old of [
  '.lock-field input {\n      flex: 1;\n      width: 100%;\n      min-width: 0;\n      background: transparent;\n      border: 0;\n      border-radius: 0.5rem;',
]) {
  if (css.includes(old)) fail('index.css reintroduced the standalone lock-field input rule');
}

// ControlBar overlay search.
requireFragments('frontend/src/components/ControlBar.tsx', [
  'search-field search-field--popover flex h-8 flex-1 items-center gap-2 rounded-lg px-4 backdrop-blur-md',
  '<Search size={14} className="search-icon" aria-hidden="true" />',
  '<span className="search-underline" aria-hidden="true" />',
]);

// CompactView vertical and horizontal search bars.
const compactView = requireFragments('frontend/src/components/CompactView.tsx', [
  'className="search-field group relative flex min-w-0 flex-1 items-center rounded-lg"',
  'className="search-icon ml-2.5"',
  'className="search-underline" aria-hidden="true"',
  'onMouseDown={(e) => e.preventDefault()}',
]);
const compactWrappers = count(
  compactView,
  'className="search-field group relative flex min-w-0 flex-1 items-center rounded-lg"'
);
if (compactWrappers !== 2)
  fail(`CompactView.tsx expected 2 search wrappers, found ${compactWrappers}`);
const compactUnderlines = count(compactView, 'className="search-underline" aria-hidden="true"');
if (compactUnderlines !== 2)
  fail(`CompactView.tsx expected 2 search underlines, found ${compactUnderlines}`);
const compactIcons = count(compactView, 'className="search-icon ml-2.5"');
if (compactIcons !== 2) fail(`CompactView.tsx expected 2 search icons, found ${compactIcons}`);
const compactClears = count(compactView, 'onMouseDown={(e) => e.preventDefault()}');
if (compactClears < 2)
  fail(`CompactView.tsx expected both clear buttons to keep focus, found ${compactClears}`);

// App filter dropdown popover search.
requireFragments('frontend/src/components/AppFilterDropdown.tsx', [
  'search-field search-field--popover flex h-6 items-center rounded',
  '<Search size={11} className="search-icon ml-2" aria-hidden="true" />',
  '<span className="search-underline" aria-hidden="true" />',
]);
forbidFragments('frontend/src/components/AppFilterDropdown.tsx', [
  'absolute left-2 text-muted-foreground/60',
  'focus:border-primary/50 focus:outline-none',
]);

// Settings sidebar search.
requireFragments('frontend/src/components/SettingsPanel.tsx', [
  'className="search-field flex items-center"',
  '<Search size={13} className="search-icon ml-2.5" aria-hidden="true" />',
  '<span className="search-underline" aria-hidden="true" />',
  'onMouseDown={(e) => e.preventDefault()}',
]);
forbidFragments('frontend/src/components/SettingsPanel.tsx', [
  'rounded-lg border border-border bg-input py-1.5 pl-8',
]);

// Keyboard shortcuts sheet search.
requireFragments('frontend/src/components/ShortcutsModal.tsx', [
  'role="search"',
  'search-field flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5',
  '<Search size={14} className="search-icon" aria-hidden="true" />',
  '<span className="search-underline" aria-hidden="true" />',
  'onMouseDown={(event) => event.preventDefault()}',
  'useTextFieldContextMenu(searchInputRef',
  'onContextMenu={onContextMenu}',
]);
forbidFragments('frontend/src/components/ShortcutsModal.tsx', [
  'placeholder:text-muted-foreground/60',
  '[&::-webkit-search-cancel-button]:hidden',
]);

// Lock screen keeps the alias of the shared rules.
const lockScreen = requireFragments('frontend/src/components/AppLockScreen.tsx', [
  'className="lock-field"',
  "className={`lock-field mt-2 ${secretMismatch ? 'has-error' : ''}`}",
  'className="lock-underline"',
]);
const lockFields = (lockScreen.match(/className=(?:"lock-field|\{`lock-field)/g) ?? []).length;
if (lockFields !== 4) fail(`AppLockScreen.tsx expected 4 lock fields, found ${lockFields}`);
const lockUnderlines = count(lockScreen, 'className="lock-underline"');
if (lockUnderlines !== 4)
  fail(`AppLockScreen.tsx expected 4 lock underlines, found ${lockUnderlines}`);

// No surface keeps a one-off focus ring for its search input.
for (const file of [
  'frontend/src/components/ControlBar.tsx',
  'frontend/src/components/CompactView.tsx',
  'frontend/src/components/AppFilterDropdown.tsx',
  'frontend/src/components/SettingsPanel.tsx',
  'frontend/src/components/ShortcutsModal.tsx',
]) {
  forbidFragments(file, [
    'focus-within:border-primary/50',
    'focus:border-primary/50',
    'focus-within:bg-background',
  ]);
}

if (failures.length) {
  console.error('SEARCH HIGHLIGHT FAIL:');
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('SEARCH HIGHLIGHT PASS: shared .search-field rules and 5 surfaces pinned');
