#!/usr/bin/env node
/**
 * Which catalog keys a source tree can reach, for react-i18next usage.
 *
 * CyberPaste calls `t('key')` as a function, so the questions are different from
 * CyberFeeds' typed-catalog access. What a key needs is an argument, a table
 * entry, or a template that can produce it. The previous scan answered that with
 * a regex over the concatenated sources, and it was wrong in both directions:
 *
 *   - backticks pair across file boundaries, so a template in one file could be
 *     swallowed by one in another and never seen;
 *   - to compensate for the constructions it could not follow, it also accepted
 *     any key whose last segment appeared as a runtime suffix, so `.title` kept
 *     every `*.title` key alive, including two that no window read.
 *
 * Parsing each file fixes the first. Deriving wildcard patterns from the
 * templates that actually exist (`settings.achievement.${id}.title`) fixes the
 * second: a key matches when its text fits a real construction, not when a
 * fragment of it appears somewhere.
 */
const fs = require('node:fs');
const path = require('node:path');

/** Files the scan reads. A `.d.ts` declares types, not usage. */
const SOURCE_EXTENSIONS = ['.ts', '.tsx'];
/** Folders whose files never call the translator. */
const SKIP_DIRS = new Set(['node_modules', 'locales', 'dist', 'out']);

/** Functions that take a catalog key as their first argument. */
const TRANSLATOR_NAMES = new Set(['t', 'i18n.t', 'translate']);
/** Object properties that store a catalog key for later use. */
const KEY_PROPERTIES = new Set([
  'labelKey',
  'descKey',
  'sectionKey',
  'titleKey',
  'hintKey',
  'actionKey',
  'nameKey'
]);

/** Source files under `dir`, honouring the skip list. */
function sourceFiles(dir) {
  const files = [];
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full);
      } else if (
        SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension)) &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.includes('.test.')
      ) {
        files.push(full);
      }
    }
  };
  walk(dir);
  return files;
}

/** True when `text` looks like a catalog key path: `a.b` or `a`. */
function looksLikeKey(text) {
  return typeof text === 'string' && /^[A-Za-z][\w.-]*$/.test(text);
}

/**
 * `a.b.${x}.c` becomes a matcher for `a.b.<anything>.c`.
 *
 * A template with no static text before its first hole is not a key pattern:
 * `${prefix}` could be anything, so treating it as one would excuse the whole
 * catalog.
 */
function patternFromTemplate(quasis) {
  const parts = quasis.map((quasi) => quasi.text);
  if (!parts[0]) return null;
  if (!/^[A-Za-z][\w.-]*$/.test(parts[0])) return null;
  // A hole can sit between any two segments, so join with a wildcard between.
  const source = '^' + parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

/** Every key one file names, plus the wildcard patterns its templates allow. */
function collectFromFile(file, ts, exact, patterns) {
  const text = fs.readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

  const isTranslator = (node) => {
    if (ts.isIdentifier(node)) return TRANSLATOR_NAMES.has(node.text);
    if (ts.isPropertyAccessExpression(node)) {
      const callee = node.getText(sourceFile);
      return TRANSLATOR_NAMES.has(callee);
    }
    return false;
  };

  const visit = (node) => {
    // `t('key')`, `t("key")`, `t('key', { ... })`
    if (ts.isCallExpression(node) && isTranslator(node.expression)) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteral(first) && looksLikeKey(first.text)) {
        exact.add(first.text);
      }
      if (first && ts.isNoSubstitutionTemplateLiteral(first) && looksLikeKey(first.text)) {
        exact.add(first.text);
      }
      if (first && ts.isTemplateExpression(first)) {
        const pattern = patternFromTemplate([first.head, ...first.templateSpans.map((s) => s.literal)]);
        if (pattern) patterns.push(pattern);
      }
    }

    // Data tables: `{ labelKey: 'compact.filterAll' }`
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
      if (KEY_PROPERTIES.has(node.name.text)) {
        const value = node.initializer;
        if (ts.isStringLiteral(value) && looksLikeKey(value.text)) exact.add(value.text);
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  // A bare string that spells a key is a reference in its own right: helpers
  // such as `suiteShortKey` build one and hand it to `t()` in another file.
  for (const match of text.matchAll(/(['"])([A-Za-z][\w.-]*(?:\.[\w-]+)+)\1/g)) {
    if (looksLikeKey(match[2])) exact.add(match[2]);
  }

  // A module-level template that returns a key (`return \`suite.${slug}.short\``)
  // is a construction too, even when no `t()` wraps it.
  for (const node of sourceFile.statements) {
    const walk = (current) => {
      if (ts.isTemplateExpression(current) && ts.isReturnStatement(current.parent)) {
        const pattern = patternFromTemplate([
          current.head,
          ...current.templateSpans.map((span) => span.literal)
        ]);
        if (pattern) patterns.push(pattern);
      }
      ts.forEachChild(current, walk);
    };
    walk(node);
  }
}

/**
 * Keys in `catalog` (a flat `key -> value` Map) that no file under `dir` reaches.
 *
 * `allow` excuses keys on purpose; each entry carries a reason the caller reads
 * from `scripts/unused-keys.json`.
 */
function findUnreachableKeys({ dir, catalog, allow = new Set(), ts }) {
  const files = sourceFiles(dir);
  if (files.length === 0) {
    throw new Error('no source file under the translator directory; the scan would check nothing');
  }

  const exact = new Set();
  const patterns = [];
  for (const file of files) collectFromFile(file, ts, exact, patterns);

  const unreachable = [];
  for (const key of catalog.keys()) {
    if (allow.has(key)) continue;
    if (exact.has(key)) continue;
    const base = key.replace(/_(zero|one|two|few|many|other)$/, '');
    if (base !== key && exact.has(base)) continue;
    if (patterns.some((pattern) => pattern.test(key))) continue;
    unreachable.push(key);
  }
  return { unreachable: unreachable.sort(), exact, patterns, files: files.length };
}

/**
 * Read `scripts/unused-keys.json`.
 *
 * Every entry needs a reason: an unexplained exception is how a guard rots, and
 * the file is the only place a reviewer can see why a key stayed.
 */
function readAllowList(root) {
  const file = path.join(root, 'scripts', 'unused-keys.json');
  if (!fs.existsSync(file)) return { allow: new Set(), problems: [] };
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { allow: new Set(), problems: [`unused-keys.json is not valid JSON: ${error.message}`] };
  }
  const entries = parsed?.allowUnusedKeys;
  if (!Array.isArray(entries)) {
    return { allow: new Set(), problems: ['unused-keys.json has no allowUnusedKeys array'] };
  }
  const allow = new Set();
  const problems = [];
  for (const entry of entries) {
    const key = typeof entry === 'string' ? entry : entry?.key;
    const reason = typeof entry === 'string' ? '' : String(entry?.reason ?? '').trim();
    if (!key) {
      problems.push('unused-keys.json has an entry without a key');
      continue;
    }
    if (!reason) problems.push(`${key} is allowed without a reason`);
    allow.add(key);
  }
  return { allow, problems };
}

module.exports = {
  findUnreachableKeys,
  readAllowList,
  sourceFiles,
  patternFromTemplate,
  looksLikeKey
};
