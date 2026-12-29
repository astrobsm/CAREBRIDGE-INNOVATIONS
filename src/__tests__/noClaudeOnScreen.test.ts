/**
 * Product rule: the app never says "Claude" or "AI" on screen.
 *
 * Reads every .tsx file under src with the TypeScript parser and checks the
 * text a user can see: JSX text and string / template literals. Comments and
 * code identifiers are not checked (the parser skips them), and the lowercase
 * engine value 'claude' is an identifier-like value, not on-screen text.
 *
 * Allowed on purpose:
 *  - UserAgreementPage.tsx: the legal AI disclaimer stays until the owner or a
 *    lawyer changes it.
 *  - console.* messages, which no user sees.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join, relative, resolve } from 'path';
import * as ts from 'typescript';

const SRC = resolve(__dirname, '..');
const WORDING = /\bClaude\b|\bAI\b|\bAI-/;
const ALLOWED_FILES = new Set(['domains/auth/pages/UserAgreementPage.tsx']);

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') tsxFiles(p, out); }
    else if (e.name.endsWith('.tsx') && !e.name.includes('.test.')) out.push(p);
  }
  return out;
}

function insideConsoleCall(n: ts.Node): boolean {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression)
      && ts.isIdentifier(p.expression.expression) && p.expression.expression.text === 'console') return true;
  }
  return false;
}

function onScreenHits(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  if (!WORDING.test(text)) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    const k = n.kind;
    if (k === ts.SyntaxKind.JsxText || k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral
      || k === ts.SyntaxKind.TemplateHead || k === ts.SyntaxKind.TemplateMiddle || k === ts.SyntaxKind.TemplateTail) {
      const value = k === ts.SyntaxKind.JsxText ? n.getText(sf) : (n as ts.LiteralLikeNode).text;
      if (WORDING.test(value) && !insideConsoleCall(n)) {
        const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
        hits.push(`${relative(SRC, file).replace(/\\/g, '/')}:${line} ${value.trim().slice(0, 80)}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe('no Claude or AI wording on screen', () => {
  it('finds none in .tsx text or string literals', () => {
    const hits = tsxFiles(SRC)
      .filter(f => !ALLOWED_FILES.has(relative(SRC, f).replace(/\\/g, '/')))
      .flatMap(onScreenHits);
    expect(hits).toEqual([]);
  }, 60_000);

  it('still catches the words when they appear (self-check)', () => {
    expect(WORDING.test('Scan with Claude')).toBe(true);
    expect(WORDING.test('AI draft')).toBe(true);
    expect(WORDING.test('Assisted draft')).toBe(false);
    expect(WORDING.test('engine === claude')).toBe(false);
  });
});
