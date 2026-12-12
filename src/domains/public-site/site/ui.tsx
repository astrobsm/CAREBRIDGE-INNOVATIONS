/**
 * Small building blocks of the public website: links that move between its
 * pages without reloading, the fade-up reveal, pictures (lazy, responsive)
 * and videos (never autoplay, nothing downloaded until Play).
 */
import { createContext, useContext, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { m } from 'framer-motion';
import { Play } from 'lucide-react';
import { imageSources, videoSources } from '../content/media';
import type { MediaRef } from '../content/schema';

export interface SiteNav {
  go: (href: string) => void;
  supabaseUrl: string;
}
export const SiteNavContext = createContext<SiteNav>({ go: () => undefined, supabaseUrl: '' });
export const useSiteNav = () => useContext(SiteNavContext);

/** A link inside the site: moves without a reload (a new tab still works). */
export function SiteLink({ href, children, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) {
  const { go } = useSiteNav();
  return (
    <a
      href={href}
      {...rest}
      onClick={e => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  );
}

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Fades and lifts its children into view once (motion is reduced for visitors who ask). */
export function Reveal({ children, delay = 0, className, as = 'div' }: { children: ReactNode; delay?: number; className?: string; as?: 'div' | 'li' }) {
  const C = as === 'li' ? m.li : m.div;
  return (
    <C
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -60px 0px' }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </C>
  );
}

export function SectionHeading({ eyebrow, title, intro, dark = false, center = true }: { eyebrow?: string; title: string; intro?: string; dark?: boolean; center?: boolean }) {
  if (!title && !intro) return null;
  return (
    <Reveal className={`max-w-2xl ${center ? 'mx-auto text-center' : ''} mb-10 sm:mb-14`}>
      {eyebrow && <p className={`text-xs font-semibold uppercase tracking-[0.2em] mb-3 ${dark ? 'text-lime-300' : 'text-blue-700'}`}>{eyebrow}</p>}
      {title && <h2 className={`text-3xl sm:text-4xl font-extrabold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</h2>}
      {intro && <p className={`mt-4 text-base sm:text-lg leading-relaxed whitespace-pre-line ${dark ? 'text-slate-300' : 'text-slate-600'}`}>{intro}</p>}
    </Reveal>
  );
}

/** A picture from the site's storage (or the built-in logo), lazy unless `eager`. */
export function SiteImage({ media, className, sizes = '100vw', eager = false, alt }: { media: MediaRef | null | undefined; className?: string; sizes?: string; eager?: boolean; alt?: string }) {
  const { supabaseUrl } = useSiteNav();
  const s = imageSources(media, supabaseUrl);
  if (!s) return null;
  return (
    <img
      src={s.src}
      srcSet={s.srcSet}
      sizes={s.srcSet ? sizes : undefined}
      width={s.width}
      height={s.height}
      alt={alt ?? media?.alt ?? ''}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      // React 18 does not know fetchPriority as a prop name yet; the lower-case attribute works.
      {...(eager ? { fetchpriority: 'high' } : {})}
      className={className}
    />
  );
}

/** A video: shows its still picture (or a play sign) and downloads nothing until the visitor presses Play. */
export function SiteVideo({ media, className, title }: { media: MediaRef | null | undefined; className?: string; title?: string }) {
  const { supabaseUrl } = useSiteNav();
  const v = videoSources(media, supabaseUrl);
  if (!v) return null;
  return (
    <div className={`relative overflow-hidden bg-slate-900 ${className ?? ''}`}>
      {!v.poster && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white/60" aria-hidden="true">
          <Play className="w-12 h-12" />
        </div>
      )}
      <video
        className="relative w-full h-full object-contain"
        src={v.src}
        poster={v.poster}
        controls
        preload="none"
        playsInline
        aria-label={title || media?.alt || 'Video'}
      />
    </div>
  );
}

/** Text with blank-line paragraphs; never rendered as HTML. */
export function Paragraphs({ text, className }: { text: string; className?: string }) {
  const paras = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  return (
    <div className={className}>
      {paras.map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
    </div>
  );
}

export const BTN = 'inline-flex items-center justify-center gap-2 rounded-full px-6 min-h-[48px] text-base font-semibold transition focus:outline-none focus-visible:ring-4';
export const BTN_WHATSAPP = `${BTN} bg-[#25D366] text-slate-950 hover:bg-[#3ee27a] focus-visible:ring-[#25D366]/40 shadow-lg shadow-[#25D366]/20`;
export const BTN_LIGHT = `${BTN} bg-white text-slate-950 hover:bg-lime-100 focus-visible:ring-white/40`;
export const BTN_OUTLINE_DARK = `${BTN} border border-white/30 text-white hover:bg-white/10 focus-visible:ring-white/30`;
export const BTN_BLUE = `${BTN} bg-blue-700 text-white hover:bg-blue-600 focus-visible:ring-blue-500/40 shadow-lg shadow-blue-700/25`;
export const BTN_GREEN = `${BTN} bg-lime-400 text-slate-950 hover:bg-lime-300 focus-visible:ring-lime-400/40 shadow-lg shadow-lime-400/20`;
