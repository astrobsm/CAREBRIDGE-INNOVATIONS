/** The website editor's rules and the picture helper. Fictional data only. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { canEditWebsite, EMPTY_EVENT, eventRow, MAX_UPLOAD_BYTES, sectionProblems, uploadProblem, validateEventDraft, WEBSITE_EDITOR_ROLES } from '../admin/rules';
import { anyTransparent, fitWithin, outputType, prepareImage, type Canvas2D, type ResizeDeps } from '../admin/imageResize';
import { SECTION_BY_KEY } from '../content/schema';
import { DEFAULT_CONTENT } from '../content/defaults';
import { canHomeCare } from '../../home-care/permissions';
import { PRACTICE_MENU, visibleMenu } from '../../../components/navigation/menuModel';

describe('who may edit', () => {
  it('the members who may manage home care (as for ID cards), super_admin included', () => {
    for (const r of ['super_admin', 'hospital_admin', 'surgeon', 'consultant', 'doctor', 'nurse']) expect(canEditWebsite(r), r).toBe(true);
    for (const r of ['accountant', 'pharmacist', 'home_care_giver', 'physiotherapist', undefined, null, '']) expect(canEditWebsite(r as string), String(r)).toBe(false);
    for (const r of WEBSITE_EDITOR_ROLES) expect(canHomeCare(r, 'manage'), r).toBe(true);
    expect(WEBSITE_EDITOR_ROLES[0]).toBe('super_admin');
  });

  it('the menu shows Website under Settings only to them', () => {
    const has = (role: string) => visibleMenu({ role, hasPermission: () => true, multiSite: false }).some(g => g.id === 'settings' && g.items.some(i => i.href === '/website'));
    expect(has('super_admin')).toBe(true);
    expect(has('nurse')).toBe(true);
    expect(has('accountant')).toBe(false);
    expect(PRACTICE_MENU.find(g => g.id === 'settings')?.items.find(i => i.href === '/website')?.icon).toBe('globe');
  });

  it('App.tsx routes /website to the editor', () => {
    expect(readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8')).toMatch(/<Route path="website" element=\{<Suspense fallback=\{null\}><WebsiteEditorPage \/><\/Suspense>\} \/>/);
  });
});

describe('uploads', () => {
  it('pictures: JPEG/PNG/WebP', () => {
    expect(uploadProblem({ type: 'image/jpeg', size: 3_000_000 }, 'image')).toBeNull();
    expect(uploadProblem({ type: 'image/gif', size: 1000 }, 'image')).toMatch(/JPEG, PNG or WebP/);
    expect(uploadProblem({ type: 'image/heic', size: 1000 }, 'image')).toMatch(/JPEG, PNG or WebP/);
  });

  it('videos: MP4/WebM/MOV, at most 50 MB, with a clear message', () => {
    expect(MAX_UPLOAD_BYTES).toBe(52428800);
    expect(uploadProblem({ type: 'video/mp4', size: MAX_UPLOAD_BYTES }, 'video')).toBeNull();
    expect(uploadProblem({ type: 'video/mp4', size: MAX_UPLOAD_BYTES + 1 }, 'video')).toMatch(/limit is 50 MB a file/);
    expect(uploadProblem({ type: 'video/mp4', size: 63.2 * 1024 * 1024 }, 'video')).toMatch(/^This video is 63\.2 MB\./);
    expect(uploadProblem({ type: 'video/x-msvideo', size: 1000 }, 'video')).toMatch(/MP4, WebM or MOV/);
    expect(uploadProblem({ type: 'video/mp4', size: 0 }, 'video')).toMatch(/empty/);
  });

  it('matches the bucket limit and types in the migration', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261220100000_public_site.sql'), 'utf8');
    expect(sql).toMatch(/VALUES \('site-media', 'site-media', true, 52428800,/);
    expect(sql).toMatch(/ARRAY\['image\/jpeg', 'image\/png', 'image\/webp', 'video\/mp4', 'video\/webm', 'video\/quicktime'\]/);
  });
});

describe('section checks', () => {
  it('the starter text passes', () => {
    for (const [k, def] of Object.entries(SECTION_BY_KEY)) {
      expect(sectionProblems(def, DEFAULT_CONTENT[k as keyof typeof DEFAULT_CONTENT] as unknown as Record<string, unknown>), k).toEqual([]);
    }
  });

  it('flags long text, bad phone, email and link, in lists too', () => {
    const contact = { ...DEFAULT_CONTENT.contact, whatsapp: 'call me', email: 'nope', mapUrl: 'maps.example.test', heading: 'h'.repeat(81) };
    const p = sectionProblems(SECTION_BY_KEY.contact, contact);
    expect(p.join('\n')).toMatch(/WhatsApp number: not a phone number/);
    expect(p.join('\n')).toMatch(/Email: not an email address/);
    expect(p.join('\n')).toMatch(/Map link \(optional\): must start with https:\/\//);
    expect(p.join('\n')).toMatch(/Heading: at most 80 characters \(now 81\)/);
    expect(sectionProblems(SECTION_BY_KEY.contact, { ...DEFAULT_CONTENT.contact, whatsapp: '0803 123 4567', phone: '+234 803 123 4567' })).toEqual([]);
    const faq = { ...DEFAULT_CONTENT.faq, items: [{ q: 'q'.repeat(161), a: 'ok' }] };
    expect(sectionProblems(SECTION_BY_KEY.faq, faq)).toEqual(['Question 1 — Question: at most 160 characters (now 161).']);
  });
});

describe('events in the editor', () => {
  const good = { ...EMPTY_EVENT, title: 'Free BP check (test)', slug: 'free-bp-check-test', startDate: '2027-01-20', startTime: '09:00', endTime: '13:00' };
  it('a good event passes', () => expect(validateEventDraft(good)).toEqual({}));
  it('says what to fix', () => {
    expect(validateEventDraft({ ...good, title: ' ' }).title).toBeTruthy();
    expect(validateEventDraft({ ...good, slug: 'Bad Slug' }).slug).toBeTruthy();
    expect(validateEventDraft(good, ['free-bp-check-test']).slug).toMatch(/already uses/);
    expect(validateEventDraft({ ...good, startDate: '' }).startDate).toBeTruthy();
    expect(validateEventDraft({ ...good, endDate: '2027-01-19' }).endDate).toMatch(/before the start/);
    expect(validateEventDraft({ ...good, endTime: '08:00' }).endTime).toMatch(/not after/);
    expect(validateEventDraft({ ...good, endDate: '2027-01-21', endTime: '08:00' }).endTime).toBeUndefined();
    expect(validateEventDraft({ ...good, registrationUrl: 'javascript:alert(1)' }).registrationUrl).toBeTruthy();
    expect(validateEventDraft({ ...good, registrationUrl: 'https://example.test/register' }).registrationUrl).toBeUndefined();
    expect(validateEventDraft({ ...good, registrationUrl: 'tel:+2348000000000' }).registrationUrl).toBeUndefined();
  });
  it('the row sent to the server', () => {
    expect(eventRow({ ...good, location: '  ', summary: ' Hi ' }, { id: 'u-test', name: 'Test Editor' })).toEqual({
      slug: 'free-bp-check-test', kind: 'event', title: 'Free BP check (test)', start_date: '2027-01-20', start_time: '09:00', end_date: null, end_time: '13:00',
      location: null, summary: 'Hi', description: null, cover: null, video: null, registration_url: null, registration_label: null, published: false,
      updated_by: 'u-test', updated_by_name: 'Test Editor',
    });
  });
});

describe('the picture helper', () => {
  it('fits within 1920 px, never enlarges', () => {
    expect(fitWithin(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(3000, 4000, 1920)).toEqual({ width: 1440, height: 1920 });
    expect(fitWithin(800, 600, 1920)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 600, 1920)).toEqual({ width: 0, height: 0 });
  });

  it('JPEG for photos, PNG only for see-through PNG/WebP', () => {
    expect(outputType('image/jpeg', false)).toBe('image/jpeg');
    expect(outputType('image/png', false)).toBe('image/jpeg');
    expect(outputType('image/png', true)).toBe('image/png');
    expect(outputType('image/webp', true)).toBe('image/png');
    expect(anyTransparent([0, 0, 0, 255, 1, 1, 1, 255])).toBe(false);
    expect(anyTransparent([0, 0, 0, 255, 1, 1, 1, 10])).toBe(true);
  });

  function fakes(w: number, h: number, alpha = 255) {
    const made: { w: number; h: number; type?: string; q?: number }[] = [];
    let closed = 0;
    const deps: ResizeDeps = {
      decode: async () => ({ source: {} as CanvasImageSource, width: w, height: h, done: () => { closed++; } }),
      makeCanvas: () => {
        const c: Canvas2D = {
          width: 0, height: 0,
          getContext: () => ({ drawImage: () => undefined, fillRect: () => undefined, fillStyle: '', getImageData: (_x, _y, cw, ch) => ({ data: new Array(cw * ch * 4).fill(alpha) }) }),
          toBlob: (cb, type, q) => { made.push({ w: c.width, h: c.height, type, q }); cb(new Blob([new Uint8Array(c.width)], { type })); },
        };
        return c;
      },
    };
    return { deps, made, closed: () => closed };
  }

  it('a large photo: a 1920 px JPEG and a 640 px copy; the source is released', async () => {
    const f = fakes(4032, 3024);
    const r = await prepareImage(new Blob(['x'], { type: 'image/jpeg' }), f.deps);
    expect([r.full.width, r.full.height, r.full.type]).toEqual([1920, 1440, 'image/jpeg']);
    expect([r.small?.width, r.small?.height]).toEqual([640, 480]);
    expect(f.made.map(m => [m.w, m.type, m.q])).toEqual([[1920, 'image/jpeg', 0.82], [640, 'image/jpeg', 0.82]]);
    expect(f.closed()).toBe(1);
  });

  it('a small picture: kept at its size, no phone copy', async () => {
    const r = await prepareImage(new Blob(['x'], { type: 'image/jpeg' }), fakes(600, 400).deps);
    expect([r.full.width, r.full.height, r.small]).toEqual([600, 400, null]);
  });

  it('a see-through PNG logo stays PNG', async () => {
    const r = await prepareImage(new Blob(['x'], { type: 'image/png' }), fakes(1000, 500, 0).deps);
    expect(r.full.type).toBe('image/png');
    const o = await prepareImage(new Blob(['x'], { type: 'image/png' }), fakes(1000, 500, 255).deps);
    expect(o.full.type).toBe('image/jpeg');
  });

  it('a file that cannot be opened gives a plain message', async () => {
    const deps: ResizeDeps = { decode: async () => { throw new Error('boom'); }, makeCanvas: () => { throw new Error('no'); } };
    await expect(prepareImage(new Blob(['x'], { type: 'image/jpeg' }), deps)).rejects.toThrow(/could not be opened/);
  });
});
