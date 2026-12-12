import { defineConfig } from 'vite';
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
  const pkg = id.replace(/\\/g, '/').match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  if (!pkg) return undefined;
  if (['react', 'react-dom', 'react-router-dom', 'react-router', '@remix-run/router', 'scheduler'].includes(pkg)) return 'vendor';
  if (pkg === 'dexie' || pkg === 'dexie-react-hooks') return 'database';
  if (pkg.startsWith('@tensorflow/')) return 'ai';
  if (pkg === 'jspdf' || pkg.startsWith('@react-pdf/')) return 'pdf';
  if (pkg === 'recharts') return 'charts';
  return undefined;
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024 // 8MB — main app chunk is ~6MB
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
    })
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
      output: {
        manualChunks,
      }
    }
  }
});
