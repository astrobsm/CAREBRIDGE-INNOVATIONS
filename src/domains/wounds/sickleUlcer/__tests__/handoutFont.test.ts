/**
 * The embedded handout font (~210 KB of base64) must load only when a handout
 * PDF is printed: imported by handoutPdf.ts alone, and handoutPdf.ts reached
 * only through a dynamic import(). The review PDF and the boot path never
 * import it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = join(process.cwd(), 'src');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== '__tests__' && name !== 'node_modules') out.push(...files(p)); }
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const all = files(SRC).map(p => ({ rel: relative(SRC, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));

describe('handout font loading', () => {
  it('only handoutPdf.ts imports the font module', () => {
    const importers = all.filter(f => /from\s+['"][^'"]*fonts\/notoSansSubset['"]|import\(\s*['"][^'"]*fonts\/notoSansSubset['"]/.test(f.text)).map(f => f.rel);
    expect(importers).toEqual(['domains/wounds/sickleUlcer/handoutPdf.ts']);
  });

  it('handoutPdf.ts is only ever loaded with a dynamic import()', () => {
    const staticImporters = all.filter(f => /from\s+['"][^'"]*\/handoutPdf['"]/.test(f.text)).map(f => f.rel);
    expect(staticImporters).toEqual([]);
    const dynamic = all.filter(f => /import\(\s*['"][^'"]*\/handoutPdf['"]\s*\)/.test(f.text)).map(f => f.rel);
    expect(dynamic.sort()).toEqual([
      'domains/clinical/components/procedureReview/ConditionHandoutPanel.tsx',
      'domains/wounds/sickleUlcer/SickleUlcerHandoutPanel.tsx',
    ]);
  });

  it('the review PDF does not touch the handout font', () => {
    const scuPdf = all.find(f => f.rel === 'domains/wounds/sickleUlcer/scuPdf.ts');
    expect(scuPdf).toBeTruthy();
    expect(scuPdf!.text).not.toMatch(/notoSansSubset|handoutPdf/);
  });
});
