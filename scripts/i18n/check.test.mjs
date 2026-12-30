import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkTranslations, extractIdsFromSource, formatMissingReport } from './check.mjs';

test('extractIdsFromSource collects lp.* ids from calls, helpers and lookup tables and ignores comments', () => {
  const source = [
    "// t('lp.comment.only', 'Ignored')",
    "/* t('lp.block.comment', 'Ignored') */",
    "const a = t('lp.shell.save', 'Save');",
    'const b = tParts("lp.shell.close", "Close");',
    "const c = tRich('lp.shell.rich', 'Rich');",
    "const d = tIn('ko-KR', 'lp.shell.preview', 'Preview');",
    "const e = msg('lp.shell.helper', 'Helper');",
    "const LABELS = { on: ['lp.shell.on', 'On'] };",
    "const f = t('non_lp_local_id', 'Ignored');",
  ].join('\n');

  const ids = extractIdsFromSource(source, 'sample.tsx');
  assert.deepEqual(ids, [
    { id: 'lp.shell.save', file: 'sample.tsx', line: 3 },
    { id: 'lp.shell.close', file: 'sample.tsx', line: 4 },
    { id: 'lp.shell.rich', file: 'sample.tsx', line: 5 },
    { id: 'lp.shell.preview', file: 'sample.tsx', line: 6 },
    { id: 'lp.shell.helper', file: 'sample.tsx', line: 7 },
    { id: 'lp.shell.on', file: 'sample.tsx', line: 8 },
  ]);
});

test('checkTranslations reports missing Korean ids with file and line locations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'litpage-i18n-check-'));
  try {
    const srcFile = join(dir, 'Sample.tsx');
    const catalogFile = join(dir, 'i18n.ko-KR.json');
    await writeFile(
      srcFile,
      [
        "export const a = t('lp.demo.present', 'Present');",
        "export const b = t('lp.demo.missing_label', 'Missing label');",
        "export const c = t('lp.demo.empty_value', 'Empty');",
      ].join('\n'),
    );
    await writeFile(
      catalogFile,
      JSON.stringify({
        'lp.demo.present': '존재함',
        'lp.demo.empty_value': '',
      }),
    );

    const result = await checkTranslations({ sourceDir: dir, catalogPath: catalogFile, baseDir: dir });
    assert.equal(result.checkedCount, 3);
    assert.deepEqual(result.missing, [
      { id: 'lp.demo.empty_value', locations: ['Sample.tsx:3'] },
      { id: 'lp.demo.missing_label', locations: ['Sample.tsx:2'] },
    ]);
    const report = formatMissingReport(result.missing);
    assert.match(report, /lp\.demo\.missing_label \(Sample\.tsx:2\)/);
    assert.match(report, /lp\.demo\.empty_value \(Sample\.tsx:3\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('checkTranslations does not follow symlinks', { skip: process.platform === 'win32' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'litpage-i18n-check-'));
  try {
    await writeFile(join(dir, 'outside.txt'), "t('lp.demo.outside', 'Outside')");
    await symlink(join(dir, 'outside.txt'), join(dir, 'Linked.ts'));
    await writeFile(join(dir, 'catalog.json'), '{}');
    const result = await checkTranslations({ sourceDir: dir, catalogPath: join(dir, 'catalog.json'), baseDir: dir });
    assert.deepEqual(result, { checkedCount: 0, missing: [] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('all lp.* interface strings in apps/web/src have Korean translations', async () => {
  const result = await checkTranslations();
  assert.ok(result.checkedCount > 0);
  assert.deepEqual(result.missing, []);
});
