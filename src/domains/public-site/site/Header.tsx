/** The sticky header (clear over the dark banner, frosted once scrolled) and the phone menu. */
import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { Menu, MessageCircle, Phone, X } from 'lucide-react';
import type { SiteContent } from '../content/defaults';
import { callLink, whatsappLink } from '../content/contact';
import { SITE_PATH } from '../route';
import { BTN_GREEN, BTN_OUTLINE_DARK, BTN_WHATSAPP, EASE, SiteImage, SiteLink } from './ui';
import { BUILTIN_LOGO } from '../content/schema';

export const APPLY_URL = '/home-care-apply';
export const JOIN_URL = '/home-care-join';

export function navItems(c: SiteContent): { href: string; label: string }[] {
  const items = [
    { href: `${SITE_PATH}#services`, label: c.nav.services, on: c.services.show },
    { href: `${SITE_PATH}#how`, label: c.nav.how, on: c.how.show },
    { href: `${SITE_PATH}/events`, label: c.nav.events, on: c.events.show },
    { href: `${SITE_PATH}#team`, label: c.nav.team, on: c.team.show },
    { href: `${SITE_PATH}#faq`, label: c.nav.faq, on: c.faq.show && c.faq.items.length > 0 },
    { href: `${SITE_PATH}#contact`, label: c.nav.contact, on: true },
  ];
  return items.filter(i => i.on && i.label.trim()).map(({ href, label }) => ({ href, label }));
}

export default function Header({ content }: { content: SiteContent }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open]);

  const items = navItems(content);
  const wa = whatsappLink(content.contact.whatsapp, content.contact.whatsappMessage);
  const tel = callLink(content.contact.phone);
  const logo = content.brand.logo ?? BUILTIN_LOGO;

  return (
    <header className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 ${scrolled || open ? 'bg-slate-950/85 backdrop-blur-md shadow-lg shadow-black/30' : 'bg-transparent'}`}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <SiteLink href={SITE_PATH} className="flex items-center gap-3 min-w-0" aria-label={`${content.brand.name} — home`} onClick={() => setOpen(false)}>
          <span className="relative block h-10 w-[60px] shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10 bg-black">
            <SiteImage media={logo} className="h-full w-full object-cover" sizes="60px" eager alt="" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm sm:text-base font-bold text-white">{content.brand.name}</span>
            {content.brand.subname && <span className="block truncate text-[11px] sm:text-xs font-semibold uppercase tracking-[0.18em] text-lime-300">{content.brand.subname}</span>}
          </span>
        </SiteLink>

        <nav className="hidden lg:flex items-center gap-1" aria-label="Main">
          {items.map(i => (
            <SiteLink key={i.href} href={i.href} className="rounded-full px-3 py-2 text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition">{i.label}</SiteLink>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <a href={APPLY_URL} className={`hidden sm:inline-flex ${BTN_GREEN} !min-h-[40px] !px-4 text-sm`}>{content.hero.applyLabel || 'Apply'}</a>
          <button
            type="button"
            className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
            aria-label={open ? 'Close the menu' : 'Open the menu'}
            aria-expanded={open}
            aria-controls="site-mobile-menu"
            onClick={() => setOpen(o => !o)}
            data-testid="site-menu-button"
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <m.div
            id="site-mobile-menu"
            className="lg:hidden absolute inset-x-0 top-16 h-[calc(100dvh-4rem)] bg-slate-950 overflow-y-auto"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25, ease: EASE }}
            data-testid="site-mobile-menu"
          >
            <nav className="px-6 py-6 flex flex-col gap-1" aria-label="Menu">
              {items.map((i, n) => (
                <m.div key={i.href} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * n, duration: 0.3, ease: EASE }}>
                  <SiteLink href={i.href} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-3 text-xl font-semibold text-white hover:bg-white/10">{i.label}</SiteLink>
                </m.div>
              ))}
            </nav>
            <div className="px-6 pb-10 flex flex-col gap-3">
              {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={BTN_WHATSAPP}><MessageCircle className="h-5 w-5" />{content.hero.whatsappLabel || 'WhatsApp'}</a>}
              {tel && <a href={tel} className={BTN_OUTLINE_DARK}><Phone className="h-5 w-5" />{content.hero.callLabel || 'Call'}</a>}
              <a href={APPLY_URL} className={BTN_GREEN}>{content.hero.applyLabel || 'Apply for home care'}</a>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </header>
  );
}
