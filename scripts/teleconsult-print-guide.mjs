#!/usr/bin/env node
/**
 * Makes the printable staff quick guide:
 *   node scripts/teleconsult-print-guide.mjs
 * reads  docs/TELECONSULT_QUICK_GUIDE.md
 * writes docs/TELECONSULT_QUICK_GUIDE.html (one role per A4 page, tick boxes).
 * Open the HTML in a browser and print it (A4, margins "Default"). Run this
 * again after changing the .md; a test fails if the two are out of step.
 *   node scripts/teleconsult-print-guide.mjs <in.md> <out.html>   any other guide
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGuide, splitRoles } from './lib/printGuide.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2] ?? join(root, 'docs', 'TELECONSULT_QUICK_GUIDE.md');
const output = process.argv[3] ?? join(root, 'docs', 'TELECONSULT_QUICK_GUIDE.html');

const md = readFileSync(input, 'utf8');
writeFileSync(output, renderGuide(md));
const roles = splitRoles(md);
console.log(`Wrote ${output}: ${roles.length} page${roles.length === 1 ? '' : 's'} (${roles.map(r => r.title).join(', ')}).`);
