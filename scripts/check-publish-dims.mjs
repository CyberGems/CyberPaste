import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { PUBLISH as P } from './capture-shots.mjs'

/**
 * Publish-dims gate: the app's capture script constants, the screenshots log
 * in _Website and (optionally) freshly generated WebP must agree on the
 * published dimensions. Weights are intentionally not gated: live metrics
 * make them drift on every capture, and verify-docs.mjs already checks the
 * published files against the logged weights.
 *
 * Views the capture script does not produce (clip-detail, tray-menu today)
 * are published from manual captures and carry no constant here, so they are
 * skipped instead of flagged.
 *
 * `--expect-langs` names the languages a run was asked to produce. A partial
 * capture (the workflow_dispatch input, or a local single-language run) then
 * fails when one of those files is missing, instead of passing because the
 * files it skipped were never expected.
 */

const SLUG = 'cyberpaste'
const DIMS = P
const LOG_URL = 'https://raw.githubusercontent.com/CyberGems/CyberGems.github.io/main/docs/screenshots-log.md'

/**
 * Parses the gate arguments.
 *
 * `--expect-langs` is a comma-separated list; blank entries are dropped so an
 * empty workflow input means "no expectation" rather than an error.
 */
export function parseArgs(argv) {
  const opts = { generated: null, expectLangs: [] }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--generated' && argv[i + 1]) opts.generated = argv[++i]
    else if (argv[i] === '--expect-langs' && argv[i + 1]) {
      opts.expectLangs = argv[++i]
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean)
    }
  }
  return opts
}

/** The published language codes found in the log rows. */
export function logLanguages(rows) {
  const codes = new Set()
  for (const line of rows) {
    const match = line.match(new RegExp(`public/screenshots/${SLUG}/[a-z-]+-([a-z]{2})\\.webp`))
    if (match) codes.add(match[1])
  }
  return [...codes].sort()
}

/**
 * Checks the expectations against the files actually produced.
 *
 * Returns one message per missing or unexpected file. A language that the run
 * was not asked for is not a failure by itself, but a file for a language
 * nobody asked for means the run and the report disagree, so it is reported
 * too: that catches a stale `test-results` folder reused across runs.
 *
 * `expectedFiles` (optional) is the exact `view-lang` set the run should have
 * produced. A language with only some of its views is the failure mode this
 * catches: the per-language check alone would accept a run that lost
 * `tray-menu` but kept `main`.
 */
export function expectationProblems({
  expectations,
  produced,
  available,
  expectedFiles = null,
  producedFiles = null,
}) {
  const problems = []
  const known = new Set(available)
  for (const lang of expectations) {
    if (!known.has(lang)) {
      problems.push(`--expect-langs names ${lang}, which the published log does not list`)
    }
  }
  const wanted = new Set(expectations.filter((lang) => known.has(lang)))
  if (!wanted.size) return problems
  for (const lang of wanted) {
    if (!produced.has(lang)) {
      problems.push(`no generated shots for ${lang}, which this run asked for`)
    }
  }
  for (const lang of produced) {
    if (!wanted.has(lang)) {
      problems.push(`generated shots for ${lang}, which this run did not ask for (stale output folder?)`)
    }
  }
  if (expectedFiles) {
    const wantedFiles = new Set(
      [...expectedFiles].filter((file) => wanted.has(file.slice(file.lastIndexOf('-') + 1)))
    )
    for (const file of wantedFiles) {
      if (!producedFiles?.has(file)) {
        problems.push(`no generated ${file}.webp, which this run asked for`)
      }
    }
    for (const file of producedFiles ?? []) {
      if (!wantedFiles.has(file)) {
        problems.push(`generated ${file}.webp, which this run did not ask for`)
      }
    }
  }
  return problems
}

/** Reads the (view, lang) pairs the published log lists. */
export function logEntries(rows) {
  const entries = []
  for (const line of rows) {
    const match = line.match(new RegExp(`public/screenshots/${SLUG}/([a-z-]+)-([a-z]{2})\\.webp`))
    if (!match) continue
    const [, view, lang] = match
    const dims = line.match(/\((\d+)x(\d+)\)/)
    entries.push({ view, lang, dims: dims ? { width: Number(dims[1]), height: Number(dims[2]) } : null })
  }
  return entries
}

async function logRows() {
  const response = await fetch(LOG_URL)
  if (!response.ok) throw new Error(`cannot fetch the screenshots log: ${response.status}`)
  const text = await response.text()
  return text
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .filter((line) => line.includes(`public/screenshots/${SLUG}/`))
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const rows = await logRows()
  const errors = []
  let checked = 0
  const producedLangs = new Set()

  for (const { view, lang, dims } of logEntries(rows)) {
    if (!dims) {
      errors.push(`${SLUG} ${view} (${lang}): the log row has no (WxH) size`)
      continue
    }
    const constant = DIMS[view]
    if (constant && (constant.width !== dims.width || constant.height !== dims.height)) {
      errors.push(`${SLUG} ${view} (${lang}): the capture script publishes ${constant.width}x${constant.height} but the log records ${dims.width}x${dims.height}`)
    }
    if (opts.generated) {
      const file = path.join(opts.generated, `${view}-${lang}.webp`)
      if (fs.existsSync(file)) {
        const meta = await sharp(file).metadata()
        if (meta.width !== dims.width || meta.height !== dims.height) {
          errors.push(`${SLUG} ${view} (${lang}): the generated WebP is ${meta.width}x${meta.height} but the log records ${dims.width}x${dims.height}`)
        }
        producedLangs.add(lang)
        checked += 1
      }
    } else if (constant) {
      checked += 1
    }
  }

  // Coverage is only meaningful when files were generated: without
  // `--generated` there is nothing to compare against the expectation.
  if (opts.generated && opts.expectLangs.length) {
    const entries = logEntries(rows)
    // Only the views the capture script produces. The published log also lists
    // views captured by hand (clip-detail), and demanding those would fail
    // every automated run for a file it was never supposed to make.
    const scriptFiles = entries.filter(({ view }) => Boolean(DIMS[view]))
    errors.push(
      ...expectationProblems({
        expectations: opts.expectLangs,
        produced: producedLangs,
        available: logLanguages(rows),
        // Every view the script produces for those languages is what a run must
        // deliver; losing one view while keeping the others was invisible.
        expectedFiles: new Set(scriptFiles.map(({ view, lang }) => `${view}-${lang}`)),
        producedFiles: new Set(
          scriptFiles
            .filter(({ view, lang }) => fs.existsSync(path.join(opts.generated, `${view}-${lang}.webp`)))
            .map(({ view, lang }) => `${view}-${lang}`)
        ),
      })
    )
  }

  if (errors.length) {
    for (const error of errors) console.error(error)
    process.exitCode = 1
    return
  }
  console.log(`Shots publish dims gate ok for ${SLUG} (${checked} checks)`)
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isDirectRun) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
