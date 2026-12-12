/** The footer and the floating WhatsApp button. */
import { m, useReducedMotion } from 'framer-motion';
import { MessageCircle } from 'lucide-react';
import type { SiteContent } from '../content/defaults';
import { callLink, mailLink, whatsappLink } from '../content/contact';
import { BUILTIN_LOGO } from '../content/schema';
import { SITE_PATH } from '../route';
import { APPLY_URL, JOIN_URL, navItems } from './Header';
import { SiteImage, SiteLink } from './ui';

export function Footer({ content }: { content: SiteContent }) {
  const c = content.contact;
  const tel = callLink(c.phone);
  const wa = whatsappLink(c.whatsapp, c.whatsappMessage);
  const mail = mailLink(c.email);
  return (
    <footer className="bg-black text-slate-400">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14 grid gap-10 md:grid-cols-[1.2fr_1fr_1fr]">
        <div>
          <SiteLink href={SITE_PATH} className="inline-flex items-center gap-3">
            <span className="block h-12 w-[72px] overflow-hidden rounded-lg ring-1 ring-white/10 bg-black">
              <SiteImage media={content.brand.logo ?? BUILTIN_LOGO} className="h-full w-full object-cover" sizes="72px" alt="" />
            </span>
            <span className="leading-tight">
              <span className="block font-bold text-white">{content.brand.name}</span>
              {content.brand.subname && <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-lime-300">{content.brand.subname}</span>}
            </span>
          </SiteLink>
          {content.footer.text && <p className="mt-4 text-sm leading-relaxed whitespace-pre-line">{content.footer.text}</p>}
        </div>
        <nav aria-label="Footer">
          <ul className="space-y-2 text-sm">
            {navItems(content).map(i => <li key={i.href}><SiteLink href={i.href} className="hover:text-white">{i.label}</SiteLink></li>)}
            {content.hero.applyLabel && <li><a href={APPLY_URL} className="hover:text-white">{content.hero.applyLabel}</a></li>}
            {content.team.show && content.team.joinLabel && <li><a href={JOIN_URL} className="hover:text-white">{content.team.joinLabel}</a></li>}
          </ul>
        </nav>
        <div className="space-y-2 text-sm">
          {tel && <p><a href={tel} className="hover:text-white">{c.phone}</a></p>}
          {wa && <p><a href={wa} target="_blank" rel="noopener noreferrer" className="hover:text-white">WhatsApp: {c.whatsapp}</a></p>}
          {mail && <p><a href={mail} className="hover:text-white break-all">{c.email}</a></p>}
          {c.address.trim() && <p className="whitespace-pre-line">{c.address}</p>}
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 flex flex-col sm:flex-row gap-3 justify-between text-xs">
          {content.footer.notice && <p className="text-amber-200/90 whitespace-pre-line">{content.footer.notice}</p>}
          <p>© {new Date().getFullYear()} {content.brand.name}</p>
        </div>
      </div>
    </footer>
  );
}

export function FloatingWhatsApp({ content }: { content: SiteContent }) {
  const reduce = useReducedMotion();
  const wa = whatsappLink(content.contact.whatsapp, content.contact.whatsappMessage);
  if (!wa) return null;
  return (
    <m.a
      href={wa}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={content.hero.whatsappLabel || 'Chat on WhatsApp'}
      className="fixed bottom-5 right-5 z-30 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-slate-950 shadow-xl shadow-black/40 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#25D366]/40"
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 1, type: 'spring', stiffness: 260, damping: 18 }}
      whileHover={reduce ? undefined : { scale: 1.08 }}
      data-testid="floating-whatsapp"
    >
      {!reduce && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-[#25D366] site-ping" />}
      <MessageCircle className="relative h-7 w-7" aria-hidden="true" />
    </m.a>
  );
}
