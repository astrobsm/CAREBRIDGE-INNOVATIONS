/** The website's content rules: merge, events (dates in WAT), contact links and the enquiry form. Fictional data only. */
import { describe, it, expect } from 'vitest';
import { DEFAULT_CONTENT } from '../content/defaults';
import { mergeContent, normaliseMedia, normaliseSection } from '../content/merge';
import { SECTIONS, SECTION_KEYS, ICON_VALUES, BUILTIN_LOGO } from '../content/schema';
import {
  dateBadge, eventFromRow, eventPhase, formatEventDate, formatTime, isValidDate, lagosToday, slugify, splitEvents, uniqueSlug, type SiteEvent,
} from '../content/events';
import { callLink, internationalNumber, mailLink, safeWebLink, whatsappLink } from '../content/contact';
import { EMPTY_ENQUIRY, enquiryErrorText, enquiryPayload, validateEnquiry } from '../content/enquiry';
import { imageSources, storageUrl, videoSources } from '../content/media';
import { isPublicSitePath, parseSitePath, sitePathFor } from '../route';
import { createSiteApi, parsePublicSite } from '../api';

describe('the schema and the starter text', () => {
  it('has a schema entry for every part, and starter text for every field', () => {
    expect(SECTIONS.map(s => s.key)).toEqual([...SECTION_KEYS]);
    for (const s of SECTIONS) {
      const d = DEFAULT_CONTENT[s.key] as unknown as Record<string, unknown>;
      for (const f of s.fields) expect(d, `${s.key}.${f.key}`).toHaveProperty(f.key);
      expect(Object.keys(d).sort(), s.key).toEqual(s.fields.map(f => f.key).sort());
    }
  });

  it('the starter text fits its own limits and uses known icons', () => {
    for (const s of SECTIONS) expect(normaliseSection(s.key, DEFAULT_CONTENT[s.key]), s.key).toEqual(DEFAULT_CONTENT[s.key]);
    for (const i of [...DEFAULT_CONTENT.services.items, ...DEFAULT_CONTENT.why.points]) expect(ICON_VALUES).toContain(i.icon);
  });

  it('invents no contact details, prices or figures', () => {
    const c = DEFAULT_CONTENT.contact;
    expect([c.whatsapp, c.phone, c.email, c.address, c.areaServed, c.hours, c.mapUrl]).toEqual(['', '', '', '', '', '', '']);
    const all = JSON.stringify(DEFAULT_CONTENT);
    expect(all).not.toMatch(/₦|NGN|\bN\d|\d+\s*%|\d{2,}\s*(years|patients|families|clients)|\b0[789]0\d{8}\b|\+234\d|testimonial|accredit|guarantee|award/i);
  });
});

describe('merge: published over the starter text', () => {
  it('nothing published -> the starter text', () => {
    expect(mergeContent({})).toEqual(DEFAULT_CONTENT);
    expect(mergeContent(null)).toEqual(DEFAULT_CONTENT);
    expect(mergeContent('nonsense')).toEqual(DEFAULT_CONTENT);
  });

  it('a published field wins; missing fields keep the starter text', () => {
    const c = mergeContent({ hero: { headline: 'Test headline' } });
    expect(c.hero.headline).toBe('Test headline');
    expect(c.hero.subheadline).toBe(DEFAULT_CONTENT.hero.subheadline);
    expect(c.services).toEqual(DEFAULT_CONTENT.services);
  });

  it('an emptied field stays empty (the editor meant "show nothing")', () => {
    expect(mergeContent({ hero: { eyebrow: '' } }).hero.eyebrow).toBe('');
    expect(mergeContent({ faq: { items: [] } }).faq.items).toEqual([]);
  });

  it('a list replaces the starter list as a whole; items are checked field by field', () => {
    const c = mergeContent({ services: { items: [{ icon: 'heart', title: 'Test service', text: 'x', extra: 1 }, { icon: 'not-an-icon', title: 5 }, 'junk'] } });
    expect(c.services.items).toEqual([
      { icon: 'heart', title: 'Test service', text: 'x' },
      { icon: 'bandage', title: '', text: '' },
    ]);
  });

  it('wrong types fall back, long text is cut, unknown keys and parts are dropped', () => {
    const c = mergeContent({
      hero: { headline: 42, subheadline: 'y'.repeat(1000), highlights: ['a', 7, 'b'], hacked: '<script>' },
      services: { show: 'yes' },
      unknownPart: { a: 1 },
    });
    expect(c.hero.headline).toBe(DEFAULT_CONTENT.hero.headline);
    expect(c.hero.subheadline).toHaveLength(400);
    expect(c.hero.highlights).toEqual(['a', 'b']);
    expect(c.hero).not.toHaveProperty('hacked');
    expect(c.services.show).toBe(true);
    expect(c).not.toHaveProperty('unknownPart');
  });

  it('a section switched off stays off', () => {
    expect(mergeContent({ gallery: { show: false } }).gallery.show).toBe(false);
  });

  it('pictures: valid paths kept, bad ones dropped, removal (null) kept', () => {
    expect(normaliseMedia({ kind: 'image', path: 'images/2026/12/a.jpg', small: 'images/2026/12/a-640.jpg', w: 1920, h: 1080, alt: 'x' }))
      .toEqual({ kind: 'image', path: 'images/2026/12/a.jpg', small: 'images/2026/12/a-640.jpg', w: 1920, h: 1080, alt: 'x' });
    expect(normaliseMedia({ kind: 'image', path: '../secret' })).toBeNull();
    expect(normaliseMedia({ kind: 'image', path: 'https://evil.test/x.jpg' })).toBeNull();
    expect(normaliseMedia({ kind: 'video', path: 'videos/a.mp4' }, 'image')).toBeNull();
    expect(mergeContent({ brand: { logo: null } }).brand.logo).toBeNull();
    expect(mergeContent({ brand: { logo: { kind: 'image', path: 'javascript:alert(1)' } } }).brand.logo).toBeNull();
    expect(mergeContent({ team: { image: { kind: 'image', path: 'images/t.jpg' } } }).team.image?.path).toBe('images/t.jpg');
  });

  it('parsePublicSite keeps published content and drops unusable events', () => {
    const d = parsePublicSite({ ok: true, content: { hero: { headline: 'H' } }, published_at: '2026-12-12T10:00:00Z', events: [
      { slug: 'ok-event', kind: 'event', title: 'OK', start_date: '2027-01-02' },
      { slug: 'Bad Slug', title: 'x', start_date: '2027-01-02' },
      { slug: 'no-date', title: 'x' },
    ] });
    expect(d.content).toEqual({ hero: { headline: 'H' } });
    expect(d.events.map(e => e.slug)).toEqual(['ok-event']);
    expect(parsePublicSite(null)).toEqual({ content: {}, events: [], publishedAt: null });
  });
});

const ev = (o: Partial<SiteEvent> = {}): SiteEvent => ({
  slug: 'test-event', kind: 'event', title: 'Test event', startDate: '2026-12-20', startTime: null, endDate: null, endTime: null,
  location: '', summary: '', description: '', cover: null, video: null, registrationUrl: null, registrationLabel: '', updatedAt: null, ...o,
});

describe('events', () => {
  it('today is Lagos time (WAT = UTC+1), whatever the device', () => {
    expect(lagosToday(new Date('2026-12-12T22:59:59Z'))).toBe('2026-12-12');
    expect(lagosToday(new Date('2026-12-12T23:00:00Z'))).toBe('2026-12-13'); // midnight in Lagos
    expect(lagosToday(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });

  it('upcoming, today, on now, past', () => {
    const today = '2026-12-12';
    expect(eventPhase(ev({ startDate: '2026-12-13' }), today)).toBe('upcoming');
    expect(eventPhase(ev({ startDate: '2026-12-12' }), today)).toBe('today');
    expect(eventPhase(ev({ startDate: '2026-12-11' }), today)).toBe('past');
    expect(eventPhase(ev({ startDate: '2026-12-10', endDate: '2026-12-12' }), today)).toBe('ongoing');
    expect(eventPhase(ev({ startDate: '2026-12-10', endDate: '2026-12-11' }), today)).toBe('past');
    expect(eventPhase(ev({ kind: 'programme', startDate: '2026-01-01' }), today)).toBe('ongoing');
    expect(eventPhase(ev({ kind: 'programme', startDate: '2026-01-01', endDate: '2026-06-30' }), today)).toBe('past');
  });

  it('splits and sorts: on now first then soonest; past most recent first', () => {
    const list = [
      ev({ slug: 'far', startDate: '2027-03-01' }),
      ev({ slug: 'soon', startDate: '2026-12-15' }),
      ev({ slug: 'now', startDate: '2026-12-01', endDate: '2026-12-31' }),
      ev({ slug: 'old', startDate: '2026-01-05' }),
      ev({ slug: 'recent', startDate: '2026-11-30' }),
    ];
    const { upcoming, past } = splitEvents(list, '2026-12-12');
    expect(upcoming.map(e => e.slug)).toEqual(['now', 'soon', 'far']);
    expect(past.map(e => e.slug)).toEqual(['recent', 'old']);
  });

  it('formats dates and times from the calendar date (no time-zone shift)', () => {
    expect(formatEventDate(ev({ startDate: '2027-01-20', startTime: '10:00' }))).toBe('Wed 20 Jan 2027, 10am');
    expect(formatEventDate(ev({ startDate: '2027-01-20', startTime: '09:30', endTime: '13:00' }))).toBe('Wed 20 Jan 2027, 9:30am – 1pm');
    expect(formatEventDate(ev({ startDate: '2027-01-20', endDate: '2027-01-22' }))).toBe('20 – 22 Jan 2027');
    expect(formatEventDate(ev({ startDate: '2027-01-30', endDate: '2027-02-02' }))).toBe('30 Jan – 2 Feb 2027');
    expect(formatEventDate(ev({ startDate: '2026-12-30', endDate: '2027-01-02' }))).toBe('30 Dec 2026 – 2 Jan 2027');
    expect(formatEventDate(ev({ kind: 'programme', startDate: '2027-01-05' }))).toBe('From 5 Jan 2027');
    expect(formatTime('12:00')).toBe('12pm');
    expect(formatTime('00:15')).toBe('12:15am');
    expect(dateBadge('2027-01-20')).toEqual({ day: '20', month: 'JAN', year: '2027' });
  });

  it('slugs: safe, short, unique', () => {
    expect(slugify('Free BP check — Enugu!')).toBe('free-bp-check-enugu');
    expect(slugify('Café & Wellness Day')).toBe('cafe-and-wellness-day');
    expect(slugify('!!!')).toBe('event');
    expect(slugify('word '.repeat(40)).length).toBeLessThanOrEqual(80);
    expect(uniqueSlug('health-talk', ['health-talk', 'health-talk-2'])).toBe('health-talk-3');
    expect(uniqueSlug('health-talk', [])).toBe('health-talk');
    expect(isValidDate('2027-02-29')).toBe(false);
    expect(isValidDate('2028-02-29')).toBe(true);
  });

  it('a row from the server becomes an event; unsafe links are dropped', () => {
    const e = eventFromRow({ slug: 'talk', kind: 'programme', title: ' Talk ', start_date: '2027-01-02', end_date: '2026-01-01', start_time: '25:00', registration_url: 'javascript:alert(1)', cover: { kind: 'image', path: 'images/c.jpg' } });
    expect(e).toMatchObject({ slug: 'talk', kind: 'programme', title: 'Talk', endDate: null, startTime: null, registrationUrl: null });
    expect(e?.cover?.path).toBe('images/c.jpg');
    expect(eventFromRow({ slug: 'x', title: 'x', start_date: '2027-01-02', registration_url: 'https://example.test/r' })?.registrationUrl).toBe('https://example.test/r');
  });
});

describe('contact links (never send anything)', () => {
  it('Nigerian numbers become international', () => {
    expect(internationalNumber('0803 123 4567')).toBe('2348031234567');
    expect(internationalNumber('+234 803 123 4567')).toBe('2348031234567');
    expect(internationalNumber('+234 0803 123 4567')).toBe('2348031234567');
    expect(internationalNumber('002348031234567')).toBe('2348031234567');
    expect(internationalNumber('+44 20 7946 0000')).toBe('442079460000');
    expect(internationalNumber('call us')).toBeNull();
    expect(internationalNumber('123')).toBeNull();
    expect(internationalNumber('')).toBeNull();
  });

  it('builds wa.me, tel:, mailto: and safe web links', () => {
    expect(whatsappLink('0803 123 4567', 'Hello there')).toBe('https://wa.me/2348031234567?text=Hello%20there');
    expect(whatsappLink('0803 123 4567')).toBe('https://wa.me/2348031234567');
    expect(whatsappLink('')).toBeNull();
    expect(callLink('0803 123 4567')).toBe('tel:+2348031234567');
    expect(callLink('nope')).toBeNull();
    expect(mailLink('care@example.test')).toBe('mailto:care@example.test');
    expect(mailLink('not an email')).toBeNull();
    expect(safeWebLink('https://maps.example.test/x')).toBe('https://maps.example.test/x');
    expect(safeWebLink('javascript:alert(1)')).toBeNull();
  });
});

describe('the enquiry form', () => {
  const ok = { ...EMPTY_ENQUIRY, name: 'Ada Testperson', phone: '0803 000 0000', message: 'Please call about home care.' };
  it('accepts a good form; email, topic and area are optional', () => {
    expect(validateEnquiry(ok)).toEqual({});
  });

  it('says what to fix', () => {
    expect(validateEnquiry({ ...ok, name: 'A' }).name).toBeTruthy();
    expect(validateEnquiry({ ...ok, phone: '' }).phone).toBeTruthy();
    expect(validateEnquiry({ ...ok, phone: '12345' }).phone).toBeTruthy();
    expect(validateEnquiry({ ...ok, phone: '0803-abc' }).phone).toBeTruthy();
    expect(validateEnquiry({ ...ok, phone: '+234 (803) 000-0000' }).phone).toBeUndefined();
    expect(validateEnquiry({ ...ok, email: 'nope' }).email).toBeTruthy();
    expect(validateEnquiry({ ...ok, message: 'hi' }).message).toBeTruthy();
    expect(validateEnquiry({ ...ok, message: 'x'.repeat(2001) }).message).toBeTruthy();
    expect(validateEnquiry({ ...ok, area: 'x'.repeat(121) }).area).toBeTruthy();
  });

  it('sends the honeypot and the fill time, and leaves empty optional fields out', () => {
    expect(enquiryPayload({ ...ok, email: '  ' }, 12.4)).toEqual({ name: 'Ada Testperson', phone: '0803 000 0000', message: 'Please call about home care.', website: '', fillSeconds: 12 });
    expect(enquiryPayload({ ...ok, website: 'bot', topic: 'Wound care' }, 1)).toMatchObject({ website: 'bot', fillSeconds: 1, topic: 'Wound care' });
  });

  it('explains the server refusals in plain words', () => {
    expect(enquiryErrorText({ ok: false, error: 'rate_limited' })).toMatch(/call or WhatsApp/);
    expect(enquiryErrorText({ ok: false, error: 'busy' })).toMatch(/try again/);
    expect(enquiryErrorText({ ok: false, error: 'bad_payload', detail: 'phone' })).toBe('Please check the phone number and try again.');
  });

  it('the api posts to the anonymous RPC with the anon key only', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createSiteApi({ url: 'https://fake.supabase.test/', anonKey: 'anon-test', fetchImpl: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: true, reference: 'ENQ-ABC123' }), { status: 200 }); }) as unknown as typeof fetch });
    const r = await api.submitEnquiry(enquiryPayload(ok, 9));
    expect(r).toEqual({ ok: true, reference: 'ENQ-ABC123' });
    expect(calls[0].url).toBe('https://fake.supabase.test/rest/v1/rpc/app_site_enquiry_submit');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_payload: enquiryPayload(ok, 9) });
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('anon-test');
    expect(calls[0].init.credentials).toBe('omit');
  });
});

describe('media addresses', () => {
  it('public storage URLs, responsive copies, the built-in logo', () => {
    expect(storageUrl('https://p.supabase.test/', 'images/2026/12/a b.jpg')).toBe('https://p.supabase.test/storage/v1/object/public/site-media/images/2026/12/a%20b.jpg');
    expect(imageSources(BUILTIN_LOGO, '')?.srcSet).toBe('/astrohealth/logo-480.jpg 480w, /astrohealth/logo-800.jpg 800w, /astrohealth/logo-1200.jpg 1200w');
    const s = imageSources({ kind: 'image', path: 'images/a.jpg', small: 'images/a-640.jpg', w: 1920, h: 1280 }, 'https://p.supabase.test');
    expect(s?.srcSet).toBe('https://p.supabase.test/storage/v1/object/public/site-media/images/a-640.jpg 640w, https://p.supabase.test/storage/v1/object/public/site-media/images/a.jpg 1920w');
    expect(imageSources({ kind: 'image', path: 'images/a.jpg' }, '')).toBeNull();
    expect(videoSources({ kind: 'video', path: 'videos/v.mp4', poster: 'videos/v-poster.jpg' }, 'https://p.supabase.test')?.poster).toMatch(/v-poster\.jpg$/);
  });
});

describe('the route', () => {
  it('matches /astrohealth and below, nothing else', () => {
    for (const p of ['/astrohealth', '/astrohealth/', '/AstroHealth', '/astrohealth/events', '/astrohealth/events/x']) expect(isPublicSitePath(p), p).toBe(true);
    for (const p of ['/', '/astrohealthx', '/home-care', '/login', '']) expect(isPublicSitePath(p), p).toBe(false);
  });
  it('knows its pages', () => {
    expect(parseSitePath('/astrohealth')).toEqual({ name: 'home' });
    expect(parseSitePath('/astrohealth/')).toEqual({ name: 'home' });
    expect(parseSitePath('/astrohealth/events')).toEqual({ name: 'events' });
    expect(parseSitePath('/astrohealth/events/free-bp-check')).toEqual({ name: 'event', slug: 'free-bp-check' });
    expect(parseSitePath('/astrohealth/events/../x')).toEqual({ name: 'not_found' });
    expect(parseSitePath('/astrohealth/other')).toEqual({ name: 'not_found' });
    expect(sitePathFor({ name: 'event', slug: 'a-b' })).toBe('/astrohealth/events/a-b');
  });
});
