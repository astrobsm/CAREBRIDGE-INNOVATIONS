/**
 * Accessibility regressions found by the teleconsult audit (axe-core and a
 * keyboard-only pass, docs/TELECONSULT_ACCESSIBILITY.md). Cheap checks only:
 * the browser audit itself lives outside the repo.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import DeviceCheck from '../video/DeviceCheck';
import CallView from '../video/CallView';
import type { VideoProvider } from '../video/VideoProvider';
import { Input, TextArea } from '../../home-care/public/intakeUi';

const src = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

describe('teleconsult accessibility', () => {
  it('the microphone level is a labelled meter, not a labelled plain div', () => {
    const html = renderToStaticMarkup(<DeviceCheck onReady={() => undefined} onCancel={() => undefined} />);
    expect(html).toMatch(/role="meter"[^>]*aria-label="Microphone level"/);
    expect(html).toMatch(/aria-valuemin="0"[^>]*aria-valuemax="100"/);
    // axe: aria-label is not allowed on a div with no role.
    expect(html).not.toMatch(/<div(?![^>]*role=)[^>]*aria-label=/);
    expect(html).toContain('motion-reduce:transition-none');
  });

  it('call controls: a named group of buttons whose words say what they do (no toolbar, no aria-pressed)', () => {
    const provider = {} as unknown as VideoProvider;
    const html = renderToStaticMarkup(
      <CallView provider={provider} getToken={async () => ({ ok: false, error: 'test' }) as never} audioOnly={false} peerLabel="Dr Test" waitingFor="Waiting for Dr Test to join…"
        onLeave={() => undefined} onEnded={() => undefined} fallback={null} staff />,
    );
    expect(html).toMatch(/role="group" aria-label="Call controls"/);
    expect(html).not.toContain('role="toolbar"');
    expect(html).not.toContain('aria-pressed');
    expect(html).toContain('>Mute<');
    expect(html).toContain('aria-label="Video of Dr Test"');
    expect(html).toContain('aria-label="Your camera"');
    expect(html).toMatch(/class="sr-only" role="status" data-testid="tc-call-announce"/);
  });

  it('chat messages say who wrote them, to a screen reader', () => {
    const s = src('../video/CallView.tsx');
    expect(s).toContain("m.mine ? 'You: ' : `${peerLabel}: `");
    expect(s).toMatch(/new chat message/);
  });

  it('required fields are marked for screen readers, and the star is not read out', () => {
    const req = renderToStaticMarkup(<Input label="Full name" value="" onChange={() => undefined} required testId="x" />);
    expect(req).toContain('aria-required="true"');
    expect(req).toMatch(/<span class="text-red-700" aria-hidden="true"> \*<\/span>/);
    const opt = renderToStaticMarkup(<Input label="Email" value="" onChange={() => undefined} testId="y" />);
    expect(opt).not.toContain('aria-required');
    expect(opt).toContain('(optional)');
    expect(renderToStaticMarkup(<TextArea label="Reason" value="" onChange={() => undefined} required />)).toContain('aria-required="true"');
  });

  it('free times are radio buttons, one group per day (one Tab stop a day, not one per time)', () => {
    const s = src('../public/ui.tsx');
    expect(s).toContain('role="radiogroup" aria-labelledby={`${uid}-${day}`}');
    expect(s).toMatch(/type="radio" name=\{`\$\{uid\}-\$\{day\}`\}/);
    expect(s).toContain('peer-focus-visible:ring-2');
    expect(s).not.toMatch(/data-testid="tc-slot"[^\n]*aria-pressed|aria-pressed=\{value === s\}/);
  });

  it('a booking error is brought into view and takes the focus', () => {
    const s = src('../public/BookApp.tsx');
    expect(s).toMatch(/ref=\{errorBox\} tabIndex=\{-1\}[^\n]*role="alert" data-testid="tc-error"/);
    expect(s).toMatch(/scrollIntoView\(\{ block: 'center' \}\)/);
    expect(s).toMatch(/aria-required="true" data-testid="tc-dob"/);
    // The scrolling consent text is focusable, so it needs a role for its label.
    expect(s).toContain('tabIndex={0} role="region" aria-label="Consent text"');
  });

  it('the notifications bell says whether it is open, and Escape closes it', () => {
    const s = src('../../../components/navigation/Header.tsx');
    expect(s).toContain('aria-expanded={showNotifications}');
    expect(s).toContain('aria-controls="header-notifications-panel"');
    expect(s).toMatch(/e\.key !== 'Escape'[\s\S]{0,120}bellRef\.current\?\.focus\(\)/);
    // The panel heading follows the page's h1 (axe heading-order).
    expect(s).toContain('<h2 className="font-semibold text-gray-900">Notifications</h2>');
  });

  it('the loading screen (seen by patients on a slow connection) has readable text', () => {
    const html = readFileSync(resolve(__dirname, '../../../../index.html'), 'utf8');
    const boot = /<div id="boot-loading"[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? '';
    expect(boot).toContain('The first open after an update');
    // #64748b on #eef2ff is 4.25:1, under the 4.5:1 needed for small text.
    expect(boot).not.toContain('#64748b');
  });
});
