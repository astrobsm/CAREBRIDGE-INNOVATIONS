/**
 * The patient help page (/teleconsult/help) and the staff quick guide.
 * Fictional content only; no server calls.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import HelpApp from '../public/HelpApp';
import { PageShell } from '../public/ui';
import { allHelpText, HELP_CONTENT_STATUS, HELP_SECTIONS, helpText } from '../content/help';
import { isPublicTeleconsultPath, isTeleconsultHelpPath, teleconsultTokenFromPath, TELECONSULT_HELP_PATH } from '../route';
type GuideLib = { renderGuide: (md: string) => string; splitRoles: (md: string) => { title: string }[] };
let G: GuideLib | undefined;
const guide = async (): Promise<GuideLib> => (G ??= await import(/* @vite-ignore */ String('../../../../scripts/lib/printGuide.mjs')) as GuideLib);

const ROOT = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('route', () => {
  it('is a public teleconsult page, not a visit token', () => {
    expect(TELECONSULT_HELP_PATH).toBe('/teleconsult/help');
    expect(isTeleconsultHelpPath('/teleconsult/help')).toBe(true);
    expect(isTeleconsultHelpPath('/teleconsult/help/')).toBe(true);
    expect(isTeleconsultHelpPath('/Teleconsult/Help')).toBe(true);
    expect(isTeleconsultHelpPath('/teleconsult/book')).toBe(false);
    expect(isTeleconsultHelpPath('/teleconsult/helpful')).toBe(false);
    expect(isPublicTeleconsultPath('/teleconsult/help')).toBe(true);
    expect(teleconsultTokenFromPath('/teleconsult/help')).toBeNull();
  });

  it('is started by the light boot and by the EMR router', () => {
    expect(read('src/domains/teleconsult/public/boot.tsx')).toMatch(/isHelp \? <HelpApp \/>/);
    expect(read('src/domains/teleconsult/public/PublicTeleconsultApp.tsx')).toMatch(/isTeleconsultHelpPath\(pathname\)\) return <HelpApp \/>/);
  });

  it('gets the same headers as the other patient pages', () => {
    const vercel = JSON.parse(read('vercel.json')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const block = vercel.headers.find(h => h.source === '/teleconsult/(.*)');
    const get = (k: string) => block?.headers.find(h => h.key === k)?.value;
    expect(get('Cache-Control')).toBe('no-store');
    expect(get('X-Robots-Tag')).toMatch(/noindex/);
    expect(get('Referrer-Policy')).toBe('no-referrer');
    expect(get('X-Frame-Options')).toBe('DENY');
  });

  it('opens offline from the saved copy, like the other /teleconsult pages', () => {
    const sw = read('public/sw.js');
    const m = /const PUBLIC_PAGE_PATHS = (\/.+\/i);/.exec(sw);
    expect(m).not.toBeNull();
    // eslint-disable-next-line no-new-func
    const re = new Function(`return ${m![1]}`)() as RegExp;
    expect(re.test('/teleconsult/help')).toBe(true);
  });
});

describe('help link', () => {
  it('is on every PageShell page and opens in a new tab', () => {
    const html = renderToStaticMarkup(<PageShell title="Book a video consultation"><p>x</p></PageShell>);
    expect(html).toContain('href="/teleconsult/help"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('aria-label="Help (opens in a new tab)"');
  });

  it('is left out on the help page itself', () => {
    const html = renderToStaticMarkup(<HelpApp />);
    expect(html).not.toContain('data-testid="tc-help-link"');
  });

  it('reaches the booking, invitation and visit pages (they all use PageShell)', () => {
    expect(read('src/domains/teleconsult/public/BookApp.tsx')).toMatch(/<PageShell title=/);
    expect(read('src/domains/teleconsult/public/VisitApp.tsx')).toMatch(/<PageShell title=/);
  });
});

describe('help content', () => {
  const all = allHelpText();

  it('is marked DRAFT', () => {
    expect(HELP_CONTENT_STATUS).toMatch(/^DRAFT/);
  });

  it('never names the companies behind the call or the notes', () => {
    expect(all).not.toMatch(/claude|anthropic|\bai\b|artificial intelligence|deepgram|livekit/i);
    const html = renderToStaticMarkup(<HelpApp />);
    expect(html).not.toMatch(/claude|anthropic|deepgram|livekit/i);
  });

  it('says it is not an emergency service, first, with the emergency number', () => {
    expect(HELP_SECTIONS[0].urgent).toBe(true);
    expect(helpText(HELP_SECTIONS[0].text![0])).toContain('Call 112');
    expect(helpText(HELP_SECTIONS[0].text![0], '199')).toContain('Call 199');
  });

  it('states the rules the code enforces', () => {
    expect(all).toContain('4-digit PIN');
    expect(all).toContain('After 5 wrong tries it locks for 15 minutes');
    expect(all).toContain('From 15 minutes before your time');
    expect(all).toContain('up to 12 hours before');
    expect(all).toContain('up to 2 times');
    expect(all).toContain('Send the proof of payment');
    expect(all).toContain('Join the video consultation');
    expect(all).toContain('"Captions"');
  });

  it('matches the button names on the patient pages', () => {
    expect(read('src/domains/home-care/public/PaymentProofForm.tsx')).toContain('Send the proof of payment');
    expect(read('src/domains/teleconsult/public/VisitApp.tsx')).toContain('Join the video consultation');
    expect(read('src/domains/teleconsult/video/CallView.tsx')).toContain("'Captions'");
  });

  it('gives the owner\'s keeping periods', () => {
    expect(all).toContain('deleted 90 days after the clinic checks it');
    expect(all).toContain('deleted 30 days after the doctor signs the note');
    expect(all).toContain('deleted after 1 year');
    expect(all).toContain('The video is never recorded');
  });

  it('renders every section with a heading the contents list links to', () => {
    const html = renderToStaticMarkup(<HelpApp />);
    for (const s of HELP_SECTIONS) {
      expect(html).toContain(`id="tc-help-${s.id}"`);
      expect(html).toContain(`href="#tc-help-${s.id}"`);
    }
    expect(html).toContain('href="/teleconsult/book"');
  });
});

describe('staff quick guide', () => {
  const md = read('docs/TELECONSULT_QUICK_GUIDE.md');

  it('has one page per role', async () => {
    const roles = (await guide()).splitRoles(md);
    expect(roles.map(r => r.title)).toEqual([
      'Payments',
      'Front desk',
      'Doctors',
      'Hospital admin',
    ]);
  });

  it('uses button names that exist in the app', () => {
    const src = [
      'src/domains/teleconsult/staff/PaymentsPanel.tsx',
      'src/domains/teleconsult/staff/BookingsPanel.tsx',
      'src/domains/teleconsult/staff/InvitesPanel.tsx',
      'src/domains/teleconsult/staff/SettingsPanel.tsx',
      'src/domains/teleconsult/staff/ReadinessPanel.tsx',
      'src/domains/teleconsult/staff/ReportPanel.tsx',
      'src/domains/teleconsult/staff/ClinicianCallPage.tsx',
      'src/domains/teleconsult/staff/TeleconsultPage.tsx',
      'src/domains/teleconsult/staff/ClinicBoard.tsx',
      'src/domains/teleconsult/staff/RunningLateControls.tsx',
      'src/domains/teleconsult/content/runningLate.ts',
      'src/domains/teleconsult/notes/TeleNotePanel.tsx',
      'src/domains/teleconsult/notes/FollowUpInvite.tsx',
      'src/domains/teleconsult/notes/SummaryHistory.tsx',
      'src/domains/teleconsult/notes/PapersPanel.tsx',
      'src/domains/teleconsult/notes/PaperHistory.tsx',
      'src/domains/teleconsult/video/CallView.tsx',
      'src/domains/teleconsult/video/DeviceCheck.tsx',
      'src/components/navigation/Header.tsx',
    ].map(read).join('\n');
    const buttons = [...md.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1]).filter(b => !b.endsWith(':'));
    expect(buttons.length).toBeGreaterThan(40);
    const missing = buttons.filter(b => !src.includes(b));
    expect(missing).toEqual([]);
  });

  it('is a DRAFT and names no outside company', () => {
    expect(md).toMatch(/DRAFT/);
    expect(md).not.toMatch(/claude|anthropic|deepgram|livekit/i);
  });

  it('prints one role per A4 page with tick boxes, and the committed copy is up to date', async () => {
    const html = (await guide()).renderGuide(md);
    expect(html).toContain('@page { size: A4');
    expect((html.match(/class="role"/g) ?? []).length).toBe(4);
    expect(html).toContain('class="tick"');
    expect(html).not.toMatch(/<script/i);
    const committed = join(ROOT, 'docs/TELECONSULT_QUICK_GUIDE.html');
    expect(existsSync(committed)).toBe(true);
    expect(readFileSync(committed, 'utf8').replace(/\r\n/g, '\n')).toBe(html);
  });

  it('escapes HTML in the text', async () => {
    expect((await guide()).renderGuide('# T\n\n## Role\n\n- a <b> & "c"\n')).toContain('a &lt;b&gt; &amp; &quot;c&quot;');
  });
});
