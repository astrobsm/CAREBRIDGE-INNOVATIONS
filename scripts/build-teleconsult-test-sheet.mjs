#!/usr/bin/env node
/**
 * Build docs/TELECONSULT_MANUAL_TEST_SHEET.html, the printable tick-box
 * version of docs/TELECONSULT_MANUAL_TEST_SHEET.md (open it in a browser and
 * print, or "Save as PDF").
 *
 *   node scripts/build-teleconsult-test-sheet.mjs          write the HTML
 *   node scripts/build-teleconsult-test-sheet.mjs --check  exit 1 if it is out of date
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTestSheetHtml } from './lib/testSheetHtml.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'docs', 'TELECONSULT_MANUAL_TEST_SHEET.md');
const OUT = join(ROOT, 'docs', 'TELECONSULT_MANUAL_TEST_SHEET.html');

const html = buildTestSheetHtml(readFileSync(SRC, 'utf8'));
if (process.argv.includes('--check')) {
  const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (now !== html) {
    console.error('docs/TELECONSULT_MANUAL_TEST_SHEET.html is out of date: run node scripts/build-teleconsult-test-sheet.mjs');
    process.exit(1);
  }
  console.log('docs/TELECONSULT_MANUAL_TEST_SHEET.html is up to date');
} else {
  writeFileSync(OUT, html);
  console.log(`wrote ${OUT}`);
}
