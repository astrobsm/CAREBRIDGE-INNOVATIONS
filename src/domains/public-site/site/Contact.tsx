/** Contact: WhatsApp, call, email, address, area, hours, and the enquiry form. */
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { CheckCircle2, Clock, Mail, MapPin, MessageCircle, Navigation, Phone, Send } from 'lucide-react';
import type { SiteContent } from '../content/defaults';
import { callLink, mailLink, safeWebLink, whatsappLink } from '../content/contact';
import { EMPTY_ENQUIRY, ENQUIRY_LIMITS, enquiryErrorText, enquiryPayload, validateEnquiry, type EnquiryErrors, type EnquiryForm } from '../content/enquiry';
import type { SiteApi } from '../api';
import { SiteApiError } from '../api';
import { APPLY_URL } from './Header';
import { BTN_GREEN, BTN_OUTLINE_DARK, BTN_WHATSAPP, EASE, Reveal } from './ui';

const input = 'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-base text-white placeholder:text-slate-400 focus:border-lime-300 focus:outline-none focus:ring-2 focus:ring-lime-300/30';

function Field({ id, label, error, optional, children }: { id: string; label: string; error?: string; optional?: boolean; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-200 mb-1.5">{label}{optional && <span className="font-normal text-slate-400"> (optional)</span>}</label>
      {children}
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm text-rose-300" role="alert">{error}</p>}
    </div>
  );
}

export function EnquiryFormCard({ c, api }: { c: SiteContent['contact']; api: SiteApi }) {
  const [f, setF] = useState<EnquiryForm>(EMPTY_ENQUIRY);
  const [errors, setErrors] = useState<EnquiryErrors>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const opened = useRef(Date.now());
  const set = (k: keyof EnquiryForm) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setF(prev => ({ ...prev, [k]: e.target.value }));
    if (k in errors) setErrors(prev => ({ ...prev, [k]: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    const errs = validateEnquiry(f);
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setBusy(true);
    try {
      const r = await api.submitEnquiry(enquiryPayload(f, (Date.now() - opened.current) / 1000));
      if (r.ok) { setDone(r.reference); setF(EMPTY_ENQUIRY); }
      else setProblem(enquiryErrorText(r));
    } catch (err) {
      setProblem(err instanceof SiteApiError
        ? (err.offline ? 'No connection. Your message is still here — check the connection and press Send again.' : err.message)
        : 'Something went wrong. Please try again, or call or WhatsApp us.');
    } finally {
      setBusy(false);
    }
  }

  const err = (k: keyof EnquiryErrors) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `enq-${k}-error` } : {});
  return (
    <div className="relative rounded-3xl bg-white/[0.04] p-6 sm:p-8 ring-1 ring-white/10 backdrop-blur" data-testid="enquiry-card">
      <AnimatePresence mode="wait">
        {done ? (
          <m.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4, ease: EASE }} className="py-8 text-center" role="status" data-testid="enquiry-thanks">
            <CheckCircle2 className="mx-auto h-14 w-14 text-lime-300" aria-hidden="true" />
            <p className="mt-4 text-xl font-bold text-white whitespace-pre-line">{c.thanks || 'Thank you.'}</p>
            <p className="mt-2 text-sm text-slate-400">Reference: <span className="font-mono text-slate-200">{done}</span></p>
            <button type="button" className="mt-6 text-sm font-semibold text-lime-300 hover:text-lime-200" onClick={() => { setDone(null); opened.current = Date.now(); }}>Send another message</button>
          </m.div>
        ) : (
          <m.form key="form" onSubmit={submit} noValidate initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4" data-testid="enquiry-form">
            {c.formHeading && <h3 className="text-xl font-bold text-white">{c.formHeading}</h3>}
            {c.formIntro && <p className="text-sm text-slate-300 whitespace-pre-line">{c.formIntro}</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="enq-name" label="Your name" error={errors.name}>
                <input id="enq-name" className={input} value={f.name} onChange={set('name')} autoComplete="name" maxLength={ENQUIRY_LIMITS.nameMax} {...err('name')} />
              </Field>
              <Field id="enq-phone" label="Phone (call or WhatsApp)" error={errors.phone}>
                <input id="enq-phone" className={input} value={f.phone} onChange={set('phone')} type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" maxLength={ENQUIRY_LIMITS.phoneMaxChars} {...err('phone')} />
              </Field>
              <Field id="enq-email" label="Email" optional error={errors.email}>
                <input id="enq-email" className={input} value={f.email} onChange={set('email')} type="email" inputMode="email" autoComplete="email" maxLength={ENQUIRY_LIMITS.emailMax} {...err('email')} />
              </Field>
              <Field id="enq-area" label="Your area / town" optional error={errors.area}>
                <input id="enq-area" className={input} value={f.area} onChange={set('area')} autoComplete="address-level2" maxLength={ENQUIRY_LIMITS.areaMax} {...err('area')} />
              </Field>
            </div>
            {c.topics.filter(Boolean).length > 0 && (
              <Field id="enq-topic" label="What is it about?" optional error={errors.topic}>
                <select id="enq-topic" className={`${input} [&>option]:text-slate-900`} value={f.topic} onChange={set('topic')}>
                  <option value="">Choose…</option>
                  {c.topics.filter(Boolean).map(t => <option key={t} value={t.slice(0, ENQUIRY_LIMITS.topicMax)}>{t}</option>)}
                </select>
              </Field>
            )}
            <Field id="enq-message" label="Message" error={errors.message}>
              <textarea id="enq-message" className={`${input} min-h-[120px]`} value={f.message} onChange={set('message')} maxLength={ENQUIRY_LIMITS.messageMax} rows={4} {...err('message')} />
            </Field>
            {/* People never see this field; bots fill it in. */}
            <div aria-hidden="true" className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden">
              <label htmlFor="enq-website">Website</label>
              <input id="enq-website" name="website" tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} />
            </div>
            <p className="text-xs text-slate-400">Not for emergencies. We use these details only to reply to you.</p>
            {problem && <p className="rounded-xl bg-rose-500/15 px-4 py-3 text-sm text-rose-200" role="alert" data-testid="enquiry-problem">{problem}</p>}
            <button type="submit" disabled={busy} className={`${BTN_GREEN} w-full disabled:opacity-60`} data-testid="enquiry-send">
              {busy ? 'Sending…' : <>Send message<Send className="h-4 w-4" aria-hidden="true" /></>}
            </button>
          </m.form>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Contact({ content, api }: { content: SiteContent; api: SiteApi }) {
  const c = content.contact;
  const wa = whatsappLink(c.whatsapp, c.whatsappMessage);
  const tel = callLink(c.phone);
  const mail = mailLink(c.email);
  const map = safeWebLink(c.mapUrl);
  const rows: { icon: ReactNode; label: string; value: ReactNode }[] = [];
  if (tel) rows.push({ icon: <Phone className="h-5 w-5" />, label: 'Phone', value: <a href={tel} className="hover:text-lime-200" data-testid="contact-phone">{c.phone}</a> });
  if (wa) rows.push({ icon: <MessageCircle className="h-5 w-5" />, label: 'WhatsApp', value: <a href={wa} target="_blank" rel="noopener noreferrer" className="hover:text-lime-200" data-testid="contact-whatsapp">{c.whatsapp}</a> });
  if (mail) rows.push({ icon: <Mail className="h-5 w-5" />, label: 'Email', value: <a href={mail} className="hover:text-lime-200 break-all">{c.email}</a> });
  if (c.address.trim()) rows.push({ icon: <MapPin className="h-5 w-5" />, label: 'Address', value: <span className="whitespace-pre-line">{c.address}</span> });
  if (c.areaServed.trim()) rows.push({ icon: <Navigation className="h-5 w-5" />, label: 'Area served', value: c.areaServed });
  if (c.hours.trim()) rows.push({ icon: <Clock className="h-5 w-5" />, label: 'Hours', value: <span className="whitespace-pre-line">{c.hours}</span> });

  return (
    <section id="contact" className="scroll-mt-20 relative overflow-hidden bg-[#050b1f] py-20 sm:py-28 text-white">
      <div aria-hidden="true" className="absolute -left-40 bottom-0 h-[28rem] w-[28rem] rounded-full bg-blue-700/25 blur-[120px]" />
      <div aria-hidden="true" className="absolute -right-40 top-0 h-[24rem] w-[24rem] rounded-full bg-lime-400/10 blur-[120px]" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
        <Reveal>
          {c.heading && <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{c.heading}</h2>}
          {c.intro && <p className="mt-4 text-lg text-slate-300 leading-relaxed whitespace-pre-line">{c.intro}</p>}
          <div className="mt-8 flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3">
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={BTN_WHATSAPP}><MessageCircle className="h-5 w-5" aria-hidden="true" />{content.hero.whatsappLabel || 'WhatsApp'}</a>}
            {tel && <a href={tel} className={BTN_OUTLINE_DARK}><Phone className="h-5 w-5" aria-hidden="true" />{content.hero.callLabel || 'Call'}</a>}
            {content.hero.applyLabel && <a href={APPLY_URL} className={BTN_GREEN}>{content.hero.applyLabel}</a>}
          </div>
          {rows.length > 0 && (
            <dl className="mt-10 space-y-5">
              {rows.map(r => (
                <div key={r.label} className="flex gap-4">
                  <dt className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-lime-300 ring-1 ring-white/10" title={r.label}>{r.icon}<span className="sr-only">{r.label}</span></dt>
                  <dd className="pt-2 text-slate-200">{r.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {map && <a href={map} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-lime-300 hover:text-lime-200"><MapPin className="h-4 w-4" aria-hidden="true" />Open the map</a>}
        </Reveal>
        <Reveal delay={0.1}>
          <EnquiryFormCard c={c} api={api} />
        </Reveal>
      </div>
    </section>
  );
}
