import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

/**
 * The named library chunks. This was the object form of `manualChunks`, but
 * with it Rollup also put its own small helpers (the dynamic-import preloader,
 * the CommonJS interop) INSIDE the pdf chunk, so the 7 KB entry page imported
 * the pdf chunk (jsPDF, ~1.7 MB) and with it the ai chunk (TensorFlow, ~1.6 MB)
 * on every first load, public links included. Now the helpers get a small
 * chunk of their own and each named chunk holds its own packages.
 * Check after any change here: dist/index.html must not modulepreload ai or pdf.
 */
function manualChunks(id: string): string | undefined {
  if (/vite\/preload-helper|commonjsHelpers|vite\/modulepreload-polyfill/.test(id)) return 'runtime';
  // The public website's path check is read by both pages (main.tsx and astrohealth.html):
  // kept in the runtime chunk the EMR page preloads anyway, not in a chunk of its own.
  if (/src[\\/]domains[\\/]public-site[\\/]route\.ts$/.test(id)) return 'runtime';
  const pkg = id.replace(/\\/g, '/').match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  if (!pkg) return undefined;
  if (['react', 'react-dom', 'react-router-dom', 'react-router', '@remix-run/router', 'scheduler'].includes(pkg)) return 'vendor';
  if (pkg === 'dexie' || pkg === 'dexie-react-hooks') return 'database';
  if (pkg.startsWith('@tensorflow/')) return 'ai';
  if (pkg === 'jspdf' || pkg.startsWith('@react-pdf/')) return 'pdf';
  if (pkg === 'recharts') return 'charts';
  return undefined;
}

/**
 * The public website (astrohealth.html) must not register the EMR's service
 * worker: vite-plugin-pwa adds its register script to every page, and on the
 * website it would download the EMR's precache (megabytes) on a visitor's
 * phone. index.html keeps it.
 */
function noServiceWorkerOnWebsite(): Plugin {
  return {
    name: 'astrohealth-no-service-worker',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!/astrohealth\.html$/.test(ctx.filename.replace(/\\/g, '/'))) return html;
        return html.replace(/<script id="vite-plugin-pwa:register-sw"[^>]*><\/script>/g, '').replace(/<link rel="manifest"[^>]*>/g, '');
      },
    },
  };
}

/**
 * The service worker saves every file of the app for offline use, but Workbox
 * silently leaves out any file over this size (it only prints a warning). The
 * EMR start-up chunk grew past the old 8 MB limit, so it was never saved: after
 * every release the installed app had to download it (13.8 MB) before showing
 * anything, a white screen for minutes on a slow line, and forever offline.
 * The build now fails instead of dropping a file.
 */
const PRECACHE_LIMIT_BYTES = 32 * 1024 * 1024;

/**
 * The EMR start-up chunk (src/bootEmr.tsx and what it imports eagerly). Pages,
 * the dashboard and the background helpers are lazy (src/App.tsx,
 * MainLayout, Header), which took it from 13.8 MB to about 0.7 MB. A static
 * import of a page or an engine into the start-up path puts megabytes back on
 * every first open, so the build fails past this.
 */
const BOOT_CHUNK_LIMIT_BYTES = 3 * 1024 * 1024;

function failIfTooBigToPrecache(): Plugin {
  return {
    name: 'astrohealth-precache-size-guard',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        const size = file.type === 'chunk' ? Buffer.byteLength(file.code) : Buffer.byteLength(file.source as string | Uint8Array);
        if (/^assets\/bootEmr-.*\.js$/.test(file.fileName) && size > BOOT_CHUNK_LIMIT_BYTES) {
          this.error(`${file.fileName} is ${(size / 1048576).toFixed(1)} MB, over the ${BOOT_CHUNK_LIMIT_BYTES / 1048576} MB start-up limit: something heavy is imported statically on the start-up path (App.tsx, MainLayout, Header, bootEmr.tsx). Load it with lazy().`);
        }
        if (/\.(js|css|html)$/.test(file.fileName) && size > PRECACHE_LIMIT_BYTES) {
          this.error(`${file.fileName} is ${(size / 1048576).toFixed(1)} MB, over the ${PRECACHE_LIMIT_BYTES / 1048576} MB precache limit: the installed app would not work offline. Split it (lazy routes) or raise PRECACHE_LIMIT_BYTES.`);
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    failIfTooBigToPrecache(),
    VitePWA({
      // 'prompt': a new version waits for the user (see src/services/pwaUpdateRules.ts)
      registerType: 'prompt',
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: PRECACHE_LIMIT_BYTES,
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        name: 'AstroHEALTH - Innovations in Healthcare',
        short_name: 'AstroHEALTH',
        description: 'Interactive Surgical EMR & Patient Management System for African Clinical Contexts',
        theme_color: '#1800AC',
        background_color: '#eef2ff',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      devOptions: {
        enabled: false
      }
    }),
    noServiceWorkerOnWebsite(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@components': path.resolve(__dirname, './src/components'),
      '@domains': path.resolve(__dirname, './src/domains'),
      '@database': path.resolve(__dirname, './src/database'),
      '@services': path.resolve(__dirname, './src/services'),
      '@hooks': path.resolve(__dirname, './src/hooks'),
      '@utils': path.resolve(__dirname, './src/utils'),
      '@types': path.resolve(__dirname, './src/types'),
      '@assets': path.resolve(__dirname, './src/assets')
    }
  },
  server: {
    port: 3000,
    host: true,
    hmr: {
      protocol: 'ws',
      host: 'localhost',
      port: 3000,
    },
  },
  build: {
    rollupOptions: {
      // Two pages: the EMR (index.html) and the public website (astrohealth.html,
      // served for /astrohealth by vercel.json, with its own title and link-preview tags).
      input: {
        main: path.resolve(__dirname, 'index.html'),
        astrohealth: path.resolve(__dirname, 'astrohealth.html'),
      },
      output: {
        manualChunks,
      }
    }
  }
});
