/**
 * Turns a short markdown guide into one print-ready HTML page per role (A4).
 * Used for docs/TELECONSULT_QUICK_GUIDE.md -> docs/TELECONSULT_QUICK_GUIDE.html
 * by scripts/teleconsult-print-guide.mjs. No dependencies.
 *
 * The markdown it understands (nothing else is needed for the guide):
 *   # Title                 the document title, on every page
 *   text before the first ##  a small note on every page (e.g. DRAFT)
 *   ## Role                  starts a new page
 *   ### Task                 a heading inside the page
 *   - item  /  1. item       a step with a tick box
 *   > text                   a highlighted note
 *   **bold**, `code`         inline
 * Everything is HTML-escaped first, so the text cannot inject markup.
 */

const esc = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const inline = s => esc(s)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/`([^`]+)`/g, '<code>$1</code>');

/** Splits the markdown into its title, the note before the first role, and the roles. */
export function splitRoles(md) {
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  let title = '';
  const note = [];
  const roles = [];
  for (const line of lines) {
    if (!title && /^# /.test(line)) { title = line.slice(2).trim(); continue; }
    if (/^## /.test(line)) { roles.push({ title: line.slice(3).trim(), lines: [] }); continue; }
    if (roles.length) roles[roles.length - 1].lines.push(line);
    else if (title) note.push(line);
  }
  return Object.assign(roles.map(r => ({ title: r.title, body: r.lines.join('\n') })), { docTitle: title, note: note.join('\n').trim() });
}

function blocks(body) {
  const out = [];
  let list = null; // { tag, items }
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => {
    if (list) {
      out.push(`<${list.tag} class="steps">${list.items.map(i => `<li><span class="tick" aria-hidden="true"></span><span>${inline(i)}</span></li>`).join('')}</${list.tag}>`);
      list = null;
    }
  };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^### (.+)$/.exec(line))) { flushPara(); flushList(); out.push(`<h3>${inline(m[1])}</h3>`); continue; }
    if ((m = /^> ?(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<p class="note">${inline(m[1])}</p>`); continue; }
    if ((m = /^\s*(?:[-*]|\d+\.) (?:\[ \] )?(.+)$/.exec(line))) {
      flushPara();
      const tag = /^\s*\d+\./.test(line) ? 'ol' : 'ul';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push(m[1]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ` ${line.trim()}`; continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join('\n');
}

const CSS = `
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 13pt; line-height: 1.35; color: #111; }
.role { page-break-after: always; break-after: page; padding: 0 0 8mm; }
.role:last-child { page-break-after: auto; break-after: auto; }
header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0f766e; margin-bottom: 4mm; padding-bottom: 2mm; }
header .doc { font-size: 10pt; color: #333; }
header .draft { font-size: 9.5pt; font-weight: bold; color: #9a3412; }
h2 { font-size: 20pt; margin: 0 0 3mm; color: #0f766e; }
h3 { font-size: 14pt; margin: 4mm 0 1.5mm; break-after: avoid; page-break-after: avoid; }
p { margin: 1.5mm 0; }
p.note { border-left: 4px solid #b91c1c; background: #fef2f2; padding: 2mm 3mm; font-weight: bold; }
p.pagenote { font-size: 10pt; color: #333; margin: 0 0 3mm; }
.steps { list-style: none; margin: 1mm 0 2mm; padding: 0; }
.steps li { display: flex; gap: 3mm; align-items: flex-start; margin: 1.2mm 0; break-inside: avoid; page-break-inside: avoid; }
.tick { flex: none; width: 5mm; height: 5mm; margin-top: 0.8mm; border: 1.5px solid #111; border-radius: 1mm; }
code { font-family: "Courier New", monospace; font-size: 11pt; }
strong { font-weight: bold; }
@media screen { body { background: #e5e7eb; } .role { background: #fff; width: 210mm; min-height: 297mm; margin: 8mm auto; padding: 14mm; box-shadow: 0 1px 4px rgba(0,0,0,.2); } }
`;

/** The whole HTML document. Same input, same output (the committed copy is checked against it). */
export function renderGuide(md) {
  const roles = splitRoles(md);
  const docTitle = roles.docTitle || 'Guide';
  const note = roles.note;
  const pages = roles.map(r => [
    '<section class="role">',
    `<header><span class="doc">${inline(docTitle)}</span>${/DRAFT/.test(note) ? '<span class="draft">DRAFT</span>' : ''}</header>`,
    `<h2>${inline(r.title)}</h2>`,
    note ? `<p class="pagenote">${inline(note.replace(/\s*\n\s*/g, ' '))}</p>` : '',
    blocks(r.body),
    '</section>',
  ].filter(Boolean).join('\n'));
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">',
    `<title>${esc(docTitle)}</title>`,
    `<style>${CSS}</style>`,
    '</head>',
    '<body>',
    `<!-- Made by scripts/teleconsult-print-guide.mjs from the .md of the same name. Do not edit by hand. -->`,
    pages.join('\n'),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
