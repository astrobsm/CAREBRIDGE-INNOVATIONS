/**
 * Is this the error a browser throws when a lazily loaded chunk cannot be
 * fetched? Messages differ per browser:
 * - Chrome/Edge: "Failed to fetch dynamically imported module: …"
 * - Firefox:     "error loading dynamically imported module: …"
 * - Safari:      "Importing a module script failed."
 * - Vercel answers a missing /assets/*.js with index.html, so the browser
 *   may instead report a MIME-type error ("… is not a valid JavaScript MIME type").
 * - Vite's preloader: "Unable to preload CSS for …".
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: unknown; message?: unknown };
  if (e.name === 'ChunkLoadError') return true;
  const msg = typeof e.message === 'string' ? e.message : '';
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|not a valid JavaScript MIME type|Unable to preload CSS/i.test(msg);
}
