/**
 * The printable manual test sheet (docs/TELECONSULT_MANUAL_TEST_SHEET.html),
 * built from the Markdown by scripts/build-teleconsult-test-sheet.mjs.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(__dirname, '../../../..');
const MD = readFileSync(join(ROOT, 'docs/TELECONSULT_MANUAL_TEST_SHEET.md'), 'utf8');
const HTML_FILE = readFileSync(join(ROOT, 'docs/TELECONSULT_MANUAL_TEST_SHEET.html'), 'utf8').replace(/\r\n/g, '\n');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (): Promise<any> => import(/* @vite-ignore */ pathToFileURL(join(ROOT, 'scripts/lib/testSheetHtml.mjs')).href);

describe('the printable test sheet', () => {
  it('is up to date with the Markdown (run node scripts/build-teleconsult-test-sheet.mjs)', async () => {
    const { buildTestSheetHtml } = await load();
    expect(HTML_FILE).toBe(buildTestSheetHtml(MD));
  });

  it('has every numbered step once, in order, each with Pass and Fail boxes', async () => {
    const steps = [...HTML_FILE.matchAll(/<td class="n">(\d+)<\/td>/g)].map(m => Number(m[1]));
    const inMd = [...MD.matchAll(/^\| (\d+) \|/gm)].map(m => Number(m[1]));
    expect(steps).toEqual(inMd);
    expect(steps.length).toBeGreaterThanOrEqual(77);
    expect(steps).toEqual(steps.map((_, i) => i + 1));
    const rows = HTML_FILE.split('<td class="n">').slice(1);
    for (const r of rows) expect((r.split('</tr>')[0].match(/class="tick"/g) ?? []).length).toBe(2);
  });

  it('asks for the tester, the date and the devices', () => {
    for (const l of ['Tester name', 'Date', 'Patient-side device and browser', 'Clinician-side device and browser', 'Signed']) {
      expect(HTML_FILE).toContain(`<strong>${l}:</strong>`);
    }
  });

  it('prints on A4, repeats table headers and keeps a step on one page', () => {
    expect(HTML_FILE).toContain('@page { size: A4;');
    expect(HTML_FILE).toContain('thead { display: table-header-group; }');
    expect(HTML_FILE).toMatch(/tr \{ break-inside: avoid;/);
  });

  it('escapes text and keeps bold, code and links', async () => {
    const { inline } = await load();
    expect(inline('a <b> & "c"')).toBe('a &lt;b&gt; &amp; &quot;c&quot;');
    expect(inline('**Join** now')).toBe('<strong>Join</strong> now');
    expect(inline('set `LIVEKIT_URL` <x>')).toBe('set <code>LIVEKIT_URL</code> &lt;x&gt;');
    expect(inline('`a <b>`')).toBe('<code>a &lt;b&gt;</code>');
    expect(inline('see https://cloud.livekit.io)')).toBe('see <a href="https://cloud.livekit.io">https://cloud.livekit.io</a>)');
  });

  it('turns a step table into tick boxes and leaves other tables as they are', async () => {
    const { buildTestSheetHtml } = await load();
    const html: string = buildTestSheetHtml('# T\n\n| # | Do | Expect | OK? |\n|---|---|---|---|\n| 1 | Press | Works | |\n\n| Name | Value |\n|---|---|\n| a | b |\n');
    expect(html).toContain('<th>Pass</th><th>Fail</th><th>Device</th><th>Notes</th>');
    expect(html).toContain('<td class="n">1</td><td>Press</td><td>Works</td>');
    expect(html).toContain('<thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody>');
  });

  it('carries numbered lists that start part-way (set-up steps 7 to 9)', async () => {
    const { buildTestSheetHtml } = await load();
    expect(buildTestSheetHtml('# T\n\n7. one\n8. two\n')).toContain('<ol start="7"><li>one</li><li>two</li></ol>');
    expect(buildTestSheetHtml('# T\n\n- a\n  continued\n- b\n')).toContain('<ul><li>a continued</li><li>b</li></ul>');
  });
});
