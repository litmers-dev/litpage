import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const DEFAULT_SOURCE_DIR = join(root, 'apps/web/src');
export const DEFAULT_CATALOG_PATH = join(root, 'apps/web/src/features/shell/i18n.ko-KR.json');

const SOURCE_EXTENSIONS = /\.(?:ts|tsx|js|jsx|mts|mjs)$/;
const T_CALL_RE = /(?<![\w.$])(?:t|tParts|tRich)\s*\(\s*(['"])(lp\.[^'"\\\n]+)\1/g;
const T_IN_CALL_RE = /(?<![\w.$])tIn\s*\(\s*[^,]+,\s*(['"])(lp\.[^'"\\\n]+)\1/g;

/**
 * Replaces JS/TS line and block comments with spaces while preserving line
 * numbers and string/template contents, so commented-out examples are ignored.
 */
export function stripComments(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < source.length) {
        const c = source[i];
        out += c;
        if (c === '\\' && i + 1 < source.length) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out += '  ';
          i += 2;
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

/** Collects static `lp.*` translation ids from a single JS/TS source string. */
export function extractIdsFromSource(source, fileLabel = '<memory>') {
  const cleaned = stripComments(source);
  const found = [];
  for (const re of [T_CALL_RE, T_IN_CALL_RE]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(cleaned))) {
      found.push({
        id: match[2],
        file: fileLabel,
        line: lineNumberAt(cleaned, match.index),
      });
    }
  }
  return found;
}

async function listSourceFiles(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await listSourceFiles(full, out);
    } else if (SOURCE_EXTENSIONS.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export async function checkTranslations({
  sourceDir = DEFAULT_SOURCE_DIR,
  catalogPath = DEFAULT_CATALOG_PATH,
  baseDir = root,
} = {}) {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  const files = await listSourceFiles(sourceDir);
  const references = new Map();

  for (const file of files) {
    const rel = relative(baseDir, file).replace(/\\/g, '/');
    const source = await readFile(file, 'utf8');
    for (const hit of extractIdsFromSource(source, rel)) {
      if (!references.has(hit.id)) references.set(hit.id, []);
      references.get(hit.id).push(`${hit.file}:${hit.line}`);
    }
  }

  const missing = [];
  for (const [id, locations] of [...references.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!Object.hasOwn(catalog, id) || typeof catalog[id] !== 'string' || catalog[id].length === 0) {
      missing.push({ id, locations });
    }
  }

  return { checkedCount: references.size, missing };
}

export function formatMissingReport(missing, catalogPath = 'apps/web/src/features/shell/i18n.ko-KR.json') {
  const lines = [`Missing Korean translations (${missing.length}) in ${catalogPath}:`];
  for (const { id, locations } of missing) {
    lines.push(`  - ${id} (${locations.join(', ')})`);
  }
  return lines.join('\n');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  try {
    const { checkedCount, missing } = await checkTranslations();
    if (missing.length > 0) {
      console.error(formatMissingReport(missing));
      process.exitCode = 1;
    } else {
      console.log(`Checked ${checkedCount} Korean translation keys: all present.`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
