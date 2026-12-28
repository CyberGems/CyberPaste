import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync('frontend/src/utils/peekTarget.ts', 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { isPreviewPeekTarget } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

// Minimal fake element: a chain of selectors that match `closest`.
const el = (...matched) => ({
  closest: (selector) =>
    selector
      .split(',')
      .map((part) => part.trim())
      .some((part) => matched.includes(part))
      ? {}
      : null,
});

const PREVIEW = '[data-el="clip-card-content"]';
const controls = [
  '[data-el="clip-card-header"]',
  '[data-el="clip-card-footer"]',
  '[data-el="clip-card-hover-actions"]',
  '[data-el="clip-card-bulk-check"]',
  'button',
  'a',
  'input',
  'select',
  'textarea',
  '[role="button"]',
];

assert.equal(isPreviewPeekTarget(el(PREVIEW)), true, 'Preview text opens the peek');
assert.equal(
  isPreviewPeekTarget(el('img', PREVIEW)),
  true,
  'Images inside the preview open the peek'
);
assert.equal(isPreviewPeekTarget(null), false, 'No target never opens the peek');
assert.equal(
  isPreviewPeekTarget(el('div')),
  false,
  'A card element outside the preview never opens it'
);
for (const control of controls) {
  assert.equal(
    isPreviewPeekTarget(el(PREVIEW, control)),
    false,
    `Pointer over ${control} never opens the peek`
  );
}

// Regression guards for the source: focus/selection must not arm the peek,
// and the peek text must be larger than the card text.
const clipList = fs.readFileSync('frontend/src/components/ClipList.tsx', 'utf8');
assert.ok(!/armPeekForCardFocus/.test(clipList), 'Focus must not arm the peek');
const focusHandler = clipList.match(/const handleCardFocus = useCallback\(([\s\S]*?)\n  \);/);
assert.ok(focusHandler, 'handleCardFocus exists');
assert.ok(!/peek|Peek/.test(focusHandler[1]), 'handleCardFocus must not touch the peek');

const peekTextSize = Number(
  fs
    .readFileSync('frontend/src/components/FullPeek.tsx', 'utf8')
    .match(/data-el="full-peek-text"[\s\S]*?text-\[([\d.]+)px\]/)?.[1]
);
const cardTextSize = Number(
  fs
    .readFileSync('frontend/src/components/ClipCard.tsx', 'utf8')
    .match(/data-el="clip-card-text"[\s\S]*?text-\[([\d.]+)px\]/)?.[1]
);
assert.ok(cardTextSize > 0, 'Card text size found');
assert.ok(
  peekTextSize > cardTextSize,
  `Peek text (${peekTextSize}px) is larger than card text (${cardTextSize}px)`
);

console.log(
  'Peek target checks passed (preview-only hover, focus does not peek, larger peek text)'
);
