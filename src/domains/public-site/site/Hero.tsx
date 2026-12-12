/** The dark top banner: the glowing logo, the headline and the main buttons. */
import { m, useReducedMotion } from 'framer-motion';
import { ArrowRight, MessageCircle, Phone } from 'lucide-react';
import type { SiteContent } from '../content/defaults';
import { callLink, whatsappLink } from '../content/contact';
import { BUILTIN_LOGO } from '../content/schema';
import { APPLY_URL } from './Header';
import { BTN_GREEN, BTN_OUTLINE_DARK, BTN_WHATSAPP, EASE, SiteImage } from './ui';

export default function Hero({ content }: { content: SiteContent }) {
  const reduce = useReducedMotion();
  const h = content.hero;
  const wa = whatsappLink(content.contact.whatsapp, content.contact.whatsappMessage);
  const tel = callLink(content.contact.phone);
  const logo = content.brand.logo ?? BUILTIN_LOGO;
  const up = (d: number) => ({ initial: { opacity: 0, y: 28 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, ease: EASE, delay: d } });

  return (
    <section className="relative isolate overflow-hidden bg-[#02040c] pt-24 pb-16 sm:pt-28 sm:pb-24 text-white" aria-labelledby="site-hero-title">
      {h.image && (
        <div className="absolute inset-0 -z-20 opacity-25" aria-hidden="true">
          <SiteImage media={h.image} className="h-full w-full object-cover" eager alt="" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#02040c]/40 via-[#02040c]/70 to-[#02040c]" />
        </div>
      )}
      {/* The glow: blue above, green below, drifting slowly (still for visitors who ask for less motion). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className={`absolute left-1/2 top-[-12rem] h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-blue-600/40 blur-[120px] ${reduce ? '' : 'site-drift'}`} />
        <div className={`absolute right-[-10rem] bottom-[-12rem] h-[28rem] w-[28rem] rounded-full bg-lime-400/20 blur-[120px] ${reduce ? '' : 'site-drift-slow'}`} />
        <div className={`absolute left-[-10rem] bottom-[-6rem] h-[22rem] w-[22rem] rounded-full bg-blue-500/25 blur-[110px] ${reduce ? '' : 'site-drift-slow'}`} />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.06)_1px,transparent_0)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
      </div>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-12 items-center">
        <div className="order-2 lg:order-1 text-center lg:text-left">
          {h.eyebrow && (
            <m.p {...up(0.05)} className="inline-flex items-center gap-2 rounded-full border border-lime-300/30 bg-lime-300/10 px-4 py-1.5 text-xs sm:text-sm font-semibold text-lime-200">
              <span className="h-2 w-2 rounded-full bg-lime-300 shadow-[0_0_12px_2px_rgba(190,242,100,0.7)]" aria-hidden="true" />
              {h.eyebrow}
            </m.p>
          )}
          {h.headline && (
            <m.h1 id="site-hero-title" {...up(0.15)} className="mt-5 text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.05] tracking-tight">
              <span className="bg-gradient-to-br from-white via-white to-lime-200 bg-clip-text text-transparent">{h.headline}</span>
            </m.h1>
          )}
          {h.subheadline && <m.p {...up(0.25)} className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl mx-auto lg:mx-0 whitespace-pre-line">{h.subheadline}</m.p>}

          <m.div {...up(0.35)} className="mt-8 flex flex-col sm:flex-row gap-3 justify-center lg:justify-start">
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={BTN_WHATSAPP} data-testid="hero-whatsapp"><MessageCircle className="h-5 w-5" aria-hidden="true" />{h.whatsappLabel || 'WhatsApp'}</a>}
            {tel && <a href={tel} className={BTN_OUTLINE_DARK} data-testid="hero-call"><Phone className="h-5 w-5" aria-hidden="true" />{h.callLabel || 'Call'}</a>}
            {h.applyLabel && <a href={APPLY_URL} className={BTN_GREEN} data-testid="hero-apply">{h.applyLabel}<ArrowRight className="h-5 w-5" aria-hidden="true" /></a>}
          </m.div>

          {h.highlights.length > 0 && (
            <m.ul {...up(0.45)} className="mt-8 flex flex-wrap gap-2 justify-center lg:justify-start">
              {h.highlights.filter(Boolean).map(x => (
                <li key={x} className="rounded-full bg-white/5 border border-white/10 px-3 py-1.5 text-xs sm:text-sm text-slate-200">{x}</li>
              ))}
            </m.ul>
          )}
        </div>

        <m.div
          className="order-1 lg:order-2 relative mx-auto w-full max-w-[22rem] sm:max-w-md lg:max-w-none"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1, ease: EASE }}
        >
          <div aria-hidden="true" className="absolute -inset-6 rounded-[2.5rem] bg-gradient-to-tr from-blue-600/50 via-blue-500/10 to-lime-400/40 blur-2xl" />
          <m.div
            className="relative overflow-hidden rounded-[2rem] ring-1 ring-white/15 shadow-[0_0_80px_-10px_rgba(37,99,235,0.7)] bg-black"
            animate={reduce ? undefined : { y: [0, -10, 0] }}
            transition={reduce ? undefined : { duration: 7, repeat: Infinity, ease: 'easeInOut' }}
          >
            <SiteImage media={logo} className="block w-full h-auto" sizes="(min-width: 1024px) 480px, 90vw" eager alt={logo.alt || content.brand.name} />
          </m.div>
        </m.div>
      </div>
    </section>
  );
}
