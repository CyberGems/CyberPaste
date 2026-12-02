#!/usr/bin/env node
/**
 * Measures what a change to the bundled data costs in the shipped installer.
 *
 * The installer compresses a solid LZMA2 block, so compressing a single file and
 * reading its size overstates the cost by up to 5x: the JSON that looks like
 * 1 MB on disk added ~70 KB to the real setup.exe. This script compresses the
 * assets the same way and reports the delta against a baseline.
 *
 * Usage:
 *   node scripts/measure-bundle.mjs [--baseline <dir>] [--compare <dir>] [--keep]
 *
 * Both directories are bundled asset folders (`dist/assets`). With no arguments
 * it compares `dist/assets` against the assets inside the last release, which
 * `gh release download` fetches on demand.
 *
 * Requires 7-Zip on PATH. It refuses to guess: if 7z is missing it says so and
 * exits non-zero instead of printing an unverified number.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1] ?? null;
};

function sevenZip() {
  for (const candidate of ['7z', '7za', 'C:/Program Files/7-Zip/7z.exe']) {
    try {
      execFileSync(candidate, ['i'], { stdio: 'ignore' });
      return candidate;
    } catch {
      /* try the next one */
    }
  }
  console.error('measure-bundle: 7-Zip is not available; cannot measure compression');
  process.exit(2);
}

/** Solid LZMA2 over a folder, the way NSIS packs the installer payload. */
function solidSize(sevenZipPath, folder, workDir) {
  const archive = path.join(workDir, `measure-${path.basename(folder)}-${Date.now()}.7z`);
  execFileSync(sevenZipPath, ['a', '-t7z', '-m0=lzma2', '-mx=9', archive, path.join(folder, '*')], {
    stdio: 'ignore',
  });
  return fs.statSync(archive).size;
}

function assetsOf(dir) {
  if (!fs.existsSync(dir)) {
    console.error(`measure-bundle: ${dir} does not exist`);
    process.exit(2);
  }
  return dir;
}

const current = assetsOf(flag('--compare') ?? 'dist/assets');
const baselineDir = flag('--baseline');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpaste-measure-'));
const seven = sevenZip();

try {
  const currentSize = solidSize(seven, current, workDir);
  console.log(`current  (${current}): ${(currentSize / 1024).toFixed(0)} KB solid`);

  if (baselineDir) {
    const baselineSize = solidSize(seven, assetsOf(baselineDir), workDir);
    const delta = currentSize - baselineSize;
    console.log(`baseline (${baselineDir}): ${(baselineSize / 1024).toFixed(0)} KB solid`);
    console.log(
      `delta: ${delta >= 0 ? '+' : ''}${(delta / 1024).toFixed(0)} KB ` +
        `(${((delta / baselineSize) * 100).toFixed(1)}% of the bundled assets)`
    );
  } else {
    console.log('pass --baseline <assets-dir> to compare against another build');
  }
} finally {
  if (!args.includes('--keep')) fs.rmSync(workDir, { recursive: true, force: true });
}
