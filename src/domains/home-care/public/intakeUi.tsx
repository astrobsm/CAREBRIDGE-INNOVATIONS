/**
 * Phone-first pieces shared by the two open forms (/home-care-apply and
 * /home-care-join). No EMR imports.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Phone } from 'lucide-react';
import type { PublicInfo } from './intakeApi';

export const field = 'w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base bg-white';
export const h2 = 'text-base font-semibold text-gray-900';

export function Shell({ title, info, children }: { title: string; info: PublicInfo | null; children: ReactNode }) {
  const name = info?.practice_name?.trim() || 'AstroHEALTH';
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-teal-900 text-white px-4 py-3">
        <p className="text-sm font-semibold">{name} · Home care</p>
        <p className="text-xs text-teal-100">{title}</p>
      </header>
      <main className="flex-1 flex justify-center p-3 sm:p-4">
        <div className="w-full max-w-2xl rounded-2xl bg-white border border-gray-200 shadow-sm p-4 sm:p-5">{children}</div>
      </main>
      <footer className="p-4 text-center text-xs text-gray-500 space-y-1">
        {info?.practice_phone && <p>Questions? Call <a className="underline" href={`tel:${info.practice_phone.replace(/[^\d+]/g, '')}`}>{info.practice_phone}</a></p>}
        <p>Your information is sent securely and seen only by the practice.</p>
      </footer>
    </div>
  );
}

export function Card({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-3" data-testid={testId}>
      <h2 className={h2}>{title}</h2>
      {children}
    </section>
  );
}

export function Input({ label, value, onChange, type = 'text', inputMode, autoComplete, placeholder, maxLength, help, required, testId }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; inputMode?: 'tel' | 'email' | 'numeric' | 'decimal' | 'text';
  autoComplete?: string; placeholder?: string; maxLength?: number; help?: string; required?: boolean; testId?: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-gray-800">{label}{required ? <span className="text-red-700" aria-hidden="true"> *</span> : <span className="text-gray-500 font-normal"> (optional)</span>}</span>
      <input className={field} type={type} inputMode={inputMode} autoComplete={autoComplete} placeholder={placeholder} maxLength={maxLength}
        value={value} onChange={e => onChange(e.target.value)} aria-required={required || undefined} data-testid={testId} />
      {help && <span className="block text-xs text-gray-500 mt-0.5">{help}</span>}
    </label>
  );
}

export function TextArea({ label, value, onChange, rows = 3, placeholder, maxLength, required, help }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; maxLength?: number; required?: boolean; help?: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-gray-800">{label}{required ? <span className="text-red-700" aria-hidden="true"> *</span> : <span className="text-gray-500 font-normal"> (optional)</span>}</span>
      <textarea className={field} rows={rows} placeholder={placeholder} maxLength={maxLength} value={value} onChange={e => onChange(e.target.value)} aria-required={required || undefined} />
      {help && <span className="block text-xs text-gray-500 mt-0.5">{help}</span>}
    </label>
  );
}

/** One choice from a few, as big buttons. */
export function Choice<T extends string>({ label, options, value, onChange, required }: {
  label: string; options: readonly { id: T; label: string }[]; value: T | ''; onChange: (v: T) => void; required?: boolean;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-gray-800">{label}{required && <><span className="text-red-700" aria-hidden="true"> *</span><span className="sr-only"> (required)</span></>}</legend>
      <div className="flex flex-wrap gap-2 mt-1">
        {options.map(o => (
          <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={value === o.id}
            className={`min-h-[44px] px-3 rounded-full border text-sm text-left ${value === o.id ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Several choices, as toggle chips. */
export function Chips<T extends string>({ label, options, value, onChange, required, help }: {
  label: string; options: readonly { id: T; label: string }[]; value: T[]; onChange: (v: T[]) => void; required?: boolean; help?: string;
}) {
  const toggle = (id: T) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <fieldset>
      <legend className="text-sm font-medium text-gray-800">{label}{required && <><span className="text-red-700" aria-hidden="true"> *</span><span className="sr-only"> (required)</span></>}</legend>
      {help && <p className="text-xs text-gray-500">{help}</p>}
      <div className="flex flex-wrap gap-2 mt-1">
        {options.map(o => (
          <button key={o.id} type="button" onClick={() => toggle(o.id)} aria-pressed={value.includes(o.id)}
            className={`min-h-[40px] px-3 rounded-full border text-sm ${value.includes(o.id) ? 'bg-teal-700 border-teal-700 text-white' : 'bg-white border-gray-300'}`}>
            {value.includes(o.id) ? '✓ ' : ''}{o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Check({ checked, onChange, children, testId }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; testId?: string }) {
  return (
    <label className="flex items-start gap-3 py-1 cursor-pointer">
      <input type="checkbox" className="mt-0.5 h-5 w-5 flex-none" checked={checked} onChange={e => onChange(e.target.checked)} data-testid={testId} />
      <span className="text-sm text-gray-800">{children}</span>
    </label>
  );
}

export function EmergencyNotice({ text }: { text: string }) {
  return (
    <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="note">
      <AlertTriangle size={18} className="flex-none" aria-hidden="true" /> {text}
    </p>
  );
}

export function NextSteps({ steps, exclusion }: { steps: readonly string[]; exclusion?: string }) {
  return (
    <section className="rounded-xl border border-teal-200 bg-teal-50 p-3 space-y-2" data-testid="hc-next-steps">
      <h2 className={h2}>What happens next</h2>
      <ol className="list-decimal pl-5 space-y-1 text-sm text-gray-900">{steps.map(s => <li key={s}>{s}</li>)}</ol>
      {exclusion && <p className="rounded-lg border-2 border-amber-400 bg-amber-50 p-2.5 text-sm font-medium text-amber-950" data-testid="hc-fees-exclusion">{exclusion}</p>}
    </section>
  );
}

export function PrivacyNotice({ items }: { items: { title: string; text: string }[] }) {
  return (
    <details className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" open>
      <summary className="cursor-pointer font-medium">How we use your information (Nigeria Data Protection Act 2023)</summary>
      <dl className="mt-2 space-y-1.5">
        {items.map(i => <div key={i.title}><dt className="font-semibold text-gray-900">{i.title}</dt><dd className="text-gray-700">{i.text}</dd></div>)}
      </dl>
    </details>
  );
}

/** The honeypot: hidden from people (and from screen readers), irresistible to form-filling bots. */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}>
      <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" value={value} onChange={e => onChange(e.target.value)} /></label>
    </div>
  );
}

export function CallPractice({ info }: { info: PublicInfo | null }) {
  if (!info?.practice_phone) return null;
  return (
    <a href={`tel:${info.practice_phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-teal-700 text-teal-800 font-semibold">
      <Phone size={18} aria-hidden="true" /> Call {info.practice_phone}
    </a>
  );
}

/** A form kept in this tab's sessionStorage until it is sent. */
export function useDraft<T>(key: string, store: Storage | null, initial: () => T): [T, (patch: Partial<T>) => void, () => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try { store?.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  }, [key, store, value]);
  const set = (patch: Partial<T>) => setValue(v => ({ ...v, ...patch }));
  const clear = () => { try { store?.removeItem(key); } catch { /* ignore */ } };
  return [value, set, clear];
}

export const describeDevice = () => (typeof navigator === 'undefined' ? undefined : (navigator.userAgent || '').slice(0, 300) || undefined);

/** Re-draw a signature smaller when its PNG is larger than the server accepts. */
export async function fitSignature(dataUrl: string, maxChars: number): Promise<string> {
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  if (b64.length <= maxChars || typeof document === 'undefined') return dataUrl;
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Unreadable signature')); img.src = dataUrl; });
  const c = document.createElement('canvas');
  const scale = Math.min(1, 600 / img.width);
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
