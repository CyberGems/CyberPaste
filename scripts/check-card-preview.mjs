import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpaste-card-preview-'));
try {
  const executable = path.join(scratch, process.platform === 'win32' ? 'card-preview.exe' : 'card-preview');
  execFileSync('rustc', ['--edition=2021', '--test', 'src-tauri/src/card_preview.rs', '-o', executable], { stdio: 'inherit' });
  execFileSync(executable, [], { stdio: 'inherit' });
} finally {
  if (path.dirname(path.resolve(scratch)) !== path.resolve(os.tmpdir())) throw new Error('Unexpected test directory');
  fs.rmSync(scratch, { recursive: true, force: true });
}
const source = fs.readFileSync('frontend/src/utils/cardPreview.ts', 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } });
const { cardText } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const body = '# Ideas\n\n' + 'Keep this task visible.\n'.repeat(40);
for (const clip_type of ['text', 'rtf', 'code', 'url']) {
  const clip = { clip_type, preview: 'Short title', card_preview: body, content: '' };
  assert.equal(cardText(clip), body, 'Cards render the body, beyond the former 300-character cap');
  assert.equal(clip.preview, 'Short title', 'Compact keeps its existing row label');
  assert.equal(cardText({ ...clip, card_preview: undefined, content: body }), body, 'Detail/edit items render their full body');
  assert.equal(cardText({ ...clip, card_preview: undefined }), 'Short title', 'Older payloads remain readable');
}
assert.equal(cardText({ preview: 'A label', content: '', card_preview: '' }), '', 'An intentionally empty body is not replaced with a title');
console.log('Card preview checks passed (multiline bodies, Unicode, payload budget, labels and full-content fallback)');
