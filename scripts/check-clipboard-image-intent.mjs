import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpaste-image-intent-'));
try {
  const executable = path.join(scratch, process.platform === 'win32' ? 'intent-check.exe' : 'intent-check');
  execFileSync('rustc', ['--edition=2021', '--test', 'src-tauri/src/clipboard_image_intent.rs', '-o', executable], { stdio: 'inherit' });
  execFileSync(executable, [], { stdio: 'inherit' });
} finally {
  if (path.dirname(path.resolve(scratch)) !== path.resolve(os.tmpdir())) throw new Error('Unexpected test directory');
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log('Clipboard image intent checks passed (owner loss, file copies, cuts and legacy compatibility)');
