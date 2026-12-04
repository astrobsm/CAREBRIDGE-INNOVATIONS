// A radio or checkbox hidden with `sr-only` is position:absolute. Unless the
// <label> around it is positioned (`relative`), the browser places it against
// some far-away ancestor, and tapping the label focuses it there: the sheet
// jumps to blank space (the prescribing safety check, December 2026). Every
// sr-only radio/checkbox must sit inside a label whose class includes `relative`.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const root = process.cwd();

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(root, dir))) {
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') out.push(...tsxFiles(p));
    } else if (name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

describe('sr-only radio and checkbox inputs', () => {
  it('sit inside a positioned label', () => {
    const offenders: string[] = [];
    for (const f of tsxFiles('src')) {
      const src = readFileSync(join(root, f), 'utf8');
      const inputRe = /<input\b[^>]*type="(?:radio|checkbox)"[^>]*\bsr-only\b[^>]*>|<input\b[^>]*\bsr-only\b[^>]*type="(?:radio|checkbox)"[^>]*>/g;
      for (const m of src.matchAll(inputRe)) {
        const before = src.slice(0, m.index);
        const open = before.lastIndexOf('<label');
        const close = before.lastIndexOf('</label>');
        const label = open > close ? before.slice(open, before.indexOf('>', open) + 1) : '';
        if (!/\brelative\b/.test(label)) {
          offenders.push(`${f}:${before.split('\n').length}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
