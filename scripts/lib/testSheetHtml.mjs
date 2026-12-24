/**
 * Turn docs/TELECONSULT_MANUAL_TEST_SHEET.md into a print-ready HTML checklist.
 *
 * Only the Markdown the sheet uses is understood: # / ## headings, paragraphs,
 * "-" and "1." lists (with wrapped lines), tables, **bold**, `code` and links.
 * Every step table becomes a tick-box table: #, step, expected, Pass, Fail,
 * device and notes. A header block asks for the tester's name, the date and
 * the devices. No dependencies; the output is one self-contained file.
 */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline Markdown: `code`, **bold**, [text](url) and bare https links. */
export function inline(text) {
  const parts = text.split(/(`[^`]*`)/g);
  return parts.map((p) => {
    if (p.startsWith('`') && p.endsWith('`') && p.length >= 2) return `<code>${esc(p.slice(1, -1))}</code>`;
    let h = esc(p);
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    h = h.replace(/(^|[\s(])(https?:\/\/[^\s)<]+)/g, '$1<a href="$2">$2</a>');
    return h;
  }).join('');
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isRule = (line) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line.trim());

/** Parse the sheet into blocks. Exported for tests. */
export function parseSheet(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { blocks.push({ type: 'h', level: m[1].length, text: m[2].trim() }); i++; continue; }
    if (line.trim().startsWith('|') && i + 1 < lines.length && isRule(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++; }
      blocks.push({ type: 'table', head, rows });
      continue;
    }
    if ((m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line))) {
      const ordered = /\d+\./.test(m[2]);
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        const mm = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(l);
        if (mm) {
          items.push({ depth: mm[1].length >= 2 ? 1 : 0, text: mm[3], n: /\d+\./.test(mm[2]) ? Number(mm[2].slice(0, -1)) : null });
          i++;
        } else if (l.trim() && /^\s+/.test(l) && items.length) {
          items[items.length - 1].text += ' ' + l.trim();
          i++;
        } else break;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\s*([-*]|\d+\.)\s|\|)/.test(lines[i])) { para.push(lines[i].trim()); i++; }
    blocks.push({ type: 'p', text: para.join(' ') });
  }
  return blocks;
}

function renderList(b) {
  const tag = b.ordered ? 'ol' : 'ul';
  let out = '';
  let open = false;
  const first = b.items[0]?.n;
  out += b.ordered && first && first !== 1 ? `<${tag} start="${first}">` : `<${tag}>`;
  for (const it of b.items) {
    if (it.depth === 1 && !open) { out = out.replace(/<\/li>$/, ''); out += '<ul>'; open = true; }
    if (it.depth === 0 && open) { out += '</ul></li>'; open = false; }
    out += `<li>${inline(it.text)}</li>`;
  }
  if (open) out += '</ul></li>';
  return out + `</${tag}>`;
}

/** A step table: its first column is the step number. */
const isStepTable = (b) => b.head.length >= 3 && b.head[0] === '#' && b.rows.every((r) => /^[A-Z]?\d+$/.test(r[0]));

function renderTable(b) {
  if (isStepTable(b)) {
    const rows = b.rows.map((r) => `<tr><td class="n">${esc(r[0])}</td><td>${inline(r[1] ?? '')}</td><td>${inline(r[2] ?? '')}</td>`
      + '<td class="box"><span class="tick"></span></td><td class="box"><span class="tick"></span></td>'
      + '<td class="dev"></td><td class="notes"></td></tr>').join('\n');
    return '<table class="steps"><colgroup><col class="c-n"><col class="c-step"><col class="c-exp"><col class="c-box"><col class="c-box"><col class="c-dev"><col class="c-notes"></colgroup>'
      + '<thead><tr><th>#</th><th>Do</th><th>Expect</th><th>Pass</th><th>Fail</th><th>Device</th><th>Notes</th></tr></thead>'
      + `<tbody>\n${rows}\n</tbody></table>`;
  }
  return `<table><thead><tr>${b.head.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>`
    + b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
}

const CSS = `
@page { size: A4; margin: 12mm 10mm; }
* { box-sizing: border-box; }
body { font: 10.5pt/1.4 Arial, Helvetica, sans-serif; color: #111; margin: 0 auto; max-width: 1100px; padding: 12px; }
h1 { font-size: 17pt; margin: 0 0 6px; }
h2 { font-size: 13pt; margin: 18px 0 6px; padding-top: 4px; border-top: 2px solid #333; break-after: avoid; page-break-after: avoid; }
h3 { font-size: 11pt; margin: 12px 0 4px; break-after: avoid; }
p, li { margin: 3px 0; }
code { font: 9.5pt Consolas, "Courier New", monospace; background: #f1f1f1; padding: 0 2px; }
a { color: #0b4f9c; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; }
th, td { border: 1px solid #555; padding: 4px 5px; vertical-align: top; text-align: left; }
thead { display: table-header-group; }
th { background: #e8e8e8; font-size: 9.5pt; }
tr { break-inside: avoid; page-break-inside: avoid; }
table.steps { table-layout: fixed; }
col.c-n { width: 4%; } col.c-step { width: 30%; } col.c-exp { width: 33%; } col.c-box { width: 5%; } col.c-dev { width: 9%; } col.c-notes { width: 14%; }
td.n { font-weight: bold; text-align: center; }
td.box { text-align: center; vertical-align: middle; }
.tick { display: inline-block; width: 16px; height: 16px; border: 1.5px solid #111; }
.tester { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 18px; margin: 10px 0 14px; padding: 8px 10px; border: 1.5px solid #111; }
.tester div { display: flex; gap: 6px; align-items: flex-end; }
.tester span.line { flex: 1; border-bottom: 1px solid #111; min-height: 18px; }
.generated { color: #555; font-size: 9pt; }
@media screen and (max-width: 700px) { .tester { grid-template-columns: 1fr; } table.steps { table-layout: auto; } }
@media print { a { color: #111; text-decoration: none; } body { padding: 0; } }
`;

/** The whole HTML page. `source` is the Markdown file name shown at the foot. */
export function buildTestSheetHtml(md, { source = 'docs/TELECONSULT_MANUAL_TEST_SHEET.md' } = {}) {
  const blocks = parseSheet(md);
  const title = blocks.find((b) => b.type === 'h' && b.level === 1)?.text ?? 'Manual test sheet';
  const body = [];
  let headerDone = false;
  for (const b of blocks) {
    if (b.type === 'h') {
      body.push(`<h${b.level}>${inline(b.text)}</h${b.level}>`);
      if (b.level === 1 && !headerDone) {
        headerDone = true;
        body.push('<div class="tester" role="group" aria-label="Tester">'
          + ['Tester name', 'Date', 'Patient-side device and browser', 'Clinician-side device and browser', 'Network (mobile data / Wi-Fi)', 'Signed']
            .map((l) => `<div><strong>${l}:</strong><span class="line"></span></div>`).join('')
          + '</div>');
      }
    } else if (b.type === 'p') body.push(`<p>${inline(b.text)}</p>`);
    else if (b.type === 'list') body.push(renderList(b));
    else body.push(renderTable(b));
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
${body.join('\n')}
<p class="generated">Printed from ${esc(source)}. Generated by scripts/build-teleconsult-test-sheet.mjs: edit the Markdown, then run the script again.</p>
</main>
</body>
</html>
`;
}
