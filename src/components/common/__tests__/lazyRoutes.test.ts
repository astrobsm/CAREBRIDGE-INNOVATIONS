import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isChunkLoadError } from '../chunkLoadError';

const src = (p: string) => readFileSync(resolve(__dirname, '../../../../', p), 'utf8');

describe('isChunkLoadError', () => {
  it('recognises each browser\'s failed-chunk message', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/assets/Page-abc.js',
      'error loading dynamically imported module: https://x/assets/Page-abc.js',
      'Importing a module script failed.',
      "Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of \"text/html\". Strict MIME type checking is enforced for module scripts per HTML spec. 'text/html' is not a valid JavaScript MIME type.",
      'Unable to preload CSS for /assets/Page-abc.css',
    ]) expect(isChunkLoadError(new TypeError(message))).toBe(true);
    const named = new Error('x'); named.name = 'ChunkLoadError';
    expect(isChunkLoadError(named)).toBe(true);
  });

  it('leaves ordinary errors to the app\'s error screen', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
  });
});

describe('the EMR start-up path stays light', () => {
  it('App.tsx imports only the shell statically; every page is lazy', () => {
    const app = src('src/App.tsx');
    const statics = [...app.matchAll(/^import (\w+) from '(\.\/(?:domains|pages)\/[^']+)';/gm)].map(m => m[1]).sort();
    expect(statics).toEqual(['LoginPage', 'NotFoundPage']);
    expect(app).toMatch(/const DashboardPage = lazy\(\(\) => import\('\.\/domains\/dashboard\/pages\/DashboardPage'\)\);/);
    expect((app.match(/= lazy\(\(\) => import\(/g) ?? []).length).toBeGreaterThan(120);
    expect(app).toMatch(/<PageSuspense>\s*<Routes>/);
  });

  it('the layouts wrap their page area in PageSuspense', () => {
    expect(src('src/components/layouts/MainLayout.tsx')).toMatch(/<PageSuspense><Outlet \/><\/PageSuspense>/);
    expect(src('src/components/layouts/AuthLayout.tsx')).toMatch(/<PageSuspense><Outlet \/><\/PageSuspense>/);
    expect(src('src/domains/finance/components/FinanceLayout.tsx')).toMatch(/<PageSuspense><Outlet \/><\/PageSuspense>/);
    expect(src('src/domains/family/pages/FamilyShell.tsx')).toMatch(/<PageSuspense><Outlet context=\{\{ parent \}\} \/><\/PageSuspense>/);
    expect(src('src/domains/family/pages/child/ChildShell.tsx')).toMatch(/<PageSuspense><Outlet context=\{\{ session \}\}\/><\/PageSuspense>/);
  });

  it('the background helpers and the scan tray are lazy (they reach the clerking engine)', () => {
    const layout = src('src/components/layouts/MainLayout.tsx');
    for (const name of ['AdmittedChartKeeper', 'AppHeadshotPrompt', 'ScanQueueKeeper']) {
      expect(layout).not.toMatch(new RegExp(`^import ${name} from`, 'm'));
      expect(layout).toMatch(new RegExp(`const ${name} = lazy\\(`));
      expect(layout).toMatch(new RegExp(`<Suspense fallback=\\{null\\}><${name} /></Suspense>`));
    }
    const header = src('src/components/navigation/Header.tsx');
    expect(header).not.toMatch(/^import ScanTray from/m);
    expect(header).toMatch(/<Suspense fallback=\{null\}><ScanTray \/><\/Suspense>/);
  });

  it('the build fails if the start-up chunk grows back', () => {
    const config = src('vite.config.ts');
    const m = config.match(/const BOOT_CHUNK_LIMIT_BYTES = (\d+) \* 1024 \* 1024;/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThanOrEqual(3);
    expect(config).toMatch(/assets\\\/bootEmr-\.\*\\\.js\$\/\.test\(file\.fileName\) && size > BOOT_CHUNK_LIMIT_BYTES/);
  });
});
