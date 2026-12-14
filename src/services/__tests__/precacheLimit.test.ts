import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Workbox silently leaves out of the offline precache any file over
// maximumFileSizeToCacheInBytes. The EMR start-up chunk outgrew the old 8 MB
// limit, so the installed app downloaded 13.8 MB before showing anything after
// every release (a white screen) and could not start offline at all.
const config = readFileSync(resolve(__dirname, '../../../vite.config.ts'), 'utf8');
const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');

describe('offline precache size', () => {
  it('uses one named limit for Workbox and the build guard', () => {
    expect(config).toMatch(/maximumFileSizeToCacheInBytes:\s*PRECACHE_LIMIT_BYTES/);
    const m = config.match(/const PRECACHE_LIMIT_BYTES = (\d+) \* 1024 \* 1024;/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(32);
  });

  it('fails the build instead of silently dropping a big file', () => {
    expect(config).toMatch(/function failIfTooBigToPrecache\(\): Plugin/);
    expect(config).toMatch(/this\.error\(/);
    expect(config).toMatch(/react\(\),\s*failIfTooBigToPrecache\(\),/);
  });

  it('shows a loading message, not a white page, while the app code downloads', () => {
    expect(html).toMatch(/<div id="root"><div id="boot-loading"[^>]*>[\s\S]*Loading&hellip;[\s\S]*<\/div><\/div>/);
  });
});
