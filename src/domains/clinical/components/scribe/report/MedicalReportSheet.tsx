/**
 * Write a medical report letter to a set address and individual: report
 * type, addressee (with a saved address book), salutation and Re: line,
 * purpose, sections; the body drafted by the App template or by Claude, then
 * edited; exported as a letterhead PDF and downloaded, shared on WhatsApp,
 * emailed, or saved to the patient's documents.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { BookUser, Download, Mail, MessageCircle, Save, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { AsyncButton, LongTaskProgress, Sheet, useActionStatus } from '../../../../../components/motion';
import {
  buildLetterBody, closingFor, DEFAULT_SECTIONS, emptyAddressee, LETTER_SECTIONS, reLine, REPORT_TYPES, requestClaudeLetter, salutationFor, substitutePlaceholders,
  type Addressee, type LetterSection, type PatientRef, type ReportType,
} from '../../../scribe/report/letter';
import { deleteAddressee, listAddressees, saveAddressee } from '../../../scribe/report/letterStore';
import { buildLetterPdf, letterFileName, letterReference } from '../../../scribe/report/letterPdf';
import type { Letterhead, PdfAuthor } from '../../../scribe/report/casePdf';
import { saveReportToRecord, shareByEmail, shareOnWhatsApp } from '../../../scribe/report/reportActions';
import type { CaseAnalysis } from '../../../scribe/report/types';
import type { Patient } from '../../../../../types';

interface Props {
  open: boolean;
  onClose: () => void;
  analysis: CaseAnalysis;
  patient: Patient;
  patientRef: PatientRef;
  letterhead: Letterhead;
  author: PdfAuthor;
  user: { id: string; name: string };
  online: boolean;
}

const input = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';

export function MedicalReportSheet({ open, onClose, analysis, patient, patientRef, letterhead, author, user, online }: Props) {
  const [type, setType] = useState<ReportType>('medical_report');
  const [addr, setAddr] = useState<Addressee>(emptyAddressee());
  const [book, setBook] = useState<Addressee[]>(() => listAddressees());
  const [salutation, setSalutation] = useState('Dear Sir/Madam,');
  const [salTouched, setSalTouched] = useState(false);
  const [subject, setSubject] = useState(reLine(patientRef));
  const [purpose, setPurpose] = useState('');
  const [sections, setSections] = useState<LetterSection[]>(DEFAULT_SECTIONS.medical_report);
  const [body, setBody] = useState('');
  const [bodySource, setBodySource] = useState<'app' | 'claude' | null>(null);
  const [claudeBusy, setClaudeBusy] = useState(false);
  const [claudeError, setClaudeError] = useState('');
  const saveStatus = useActionStatus();

  useEffect(() => { if (!salTouched) setSalutation(salutationFor(addr)); }, [addr.name, addr.title, salTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSections(DEFAULT_SECTIONS[type]); }, [type]);

  const now = useMemo(() => new Date(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const recipient = addr.name || addr.organisation || 'Recipient';
  const form = { type, addressee: addr, salutation, subject, purpose, sections };

  const writeApp = () => {
    setBody(substitutePlaceholders(buildLetterBody(analysis, form), patientRef));
    setBodySource('app');
    setClaudeError('');
  };
  const writeClaude = async () => {
    if (!online) { setClaudeError('Offline — assisted drafting needs a connection. The App template works offline.'); return; }
    setClaudeBusy(true); setClaudeError('');
    const r = await requestClaudeLetter(analysis, form, patient);
    setClaudeBusy(false);
    if (r.status === 'error') { setClaudeError(r.message); toast.error(r.message); return; }
    setBody(substitutePlaceholders(r.body, patientRef));
    setBodySource('claude');
  };

  const pickAddressee = (id: string) => {
    const a = book.find(x => x.id === id);
    if (a) { setAddr({ ...a, addressLines: [...a.addressLines] }); setSalTouched(false); }
  };
  const remember = () => { if (addr.name.trim() || addr.organisation.trim()) { const saved = saveAddressee(addr); setAddr(saved); setBook(listAddressees()); } };
  const forget = (id: string) => { deleteAddressee(id); setBook(listAddressees()); if (addr.id === id) setAddr({ ...addr, id: '' }); };

  const makePdf = () => {
    if (!body.trim()) { toast.error('Write the letter first (App template or an assisted draft), then export.'); return null; }
    remember();
    return buildLetterPdf({
      letterhead, author, addressee: addr, salutation, subject, body, now,
      reference: letterReference(patientRef.hospitalNumber, now),
      typeLabel: REPORT_TYPES.find(t => t.id === type)?.label,
    });
  };
  const fileName = letterFileName(recipient, patientRef.hospitalNumber, now);

  const download = () => { const d = makePdf(); if (d) { d.save(fileName); toast.success('Letter downloaded'); } };
  const whatsapp = async () => { const d = makePdf(); if (d) await shareOnWhatsApp(d, fileName, addr.phone); };
  const email = async () => {
    const d = makePdf(); if (!d) return;
    await shareByEmail(d, fileName, { to: addr.email, subject: subject.replace(/^Re:\s*/i, 'Medical report: '), text: `${salutation}\n\n${subject}\n\n${body}\n\n${closingFor(salutation)}\n${author.name}${author.qualifications ? `\n${author.qualifications}` : ''}` });
  };
  const save = async () => {
    const d = makePdf(); if (!d) return;
    saveStatus.start();
    try {
      await saveReportToRecord(d, {
        kind: 'letter', title: `Medical report to ${recipient} (${REPORT_TYPES.find(t => t.id === type)?.label})`, text: `${salutation}\n${subject}\n\n${body}`,
        patient: { id: patient.id, name: patientRef.name, hospitalId: patient.hospitalId || patient.registeredHospitalId },
        user, engine: bodySource === 'claude' ? 'claude' : 'app', recipient, fileName, now: new Date(),
      });
      saveStatus.done();
      toast.success("Saved to the patient's documents");
    } catch (e) {
      saveStatus.error();
      toast.error(e instanceof Error ? e.message : 'Could not save the letter');
    }
  };

  const setLine = (i: number, v: string) => { const lines = [...addr.addressLines]; lines[i] = v; setAddr({ ...addr, addressLines: lines }); };

  return (
    <Sheet open={open} onClose={onClose} label="Medical report letter" size="3xl" scroll="panel" hasUnsavedInput={!!body.trim()}>
      {close => (
        <div className="p-4 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Medical report letter</h2>
              <p className="text-xs text-gray-500">On the practice letterhead, signed by {author.name || 'you'}. Nothing is sent until you choose how.</p>
            </div>
            <button type="button" onClick={close} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Close"><X className="w-5 h-5" /></button>
          </div>

          {/* Type */}
          <fieldset>
            <legend className="text-sm font-medium text-gray-800 mb-1.5">Report type</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {REPORT_TYPES.map(t => (
                <label key={t.id} className={`relative rounded-lg border p-2.5 cursor-pointer text-sm ${type === t.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200'}`}>
                  <input type="radio" name="report-type" className="sr-only" checked={type === t.id} onChange={() => setType(t.id)} />
                  <span className="font-medium">{t.label}</span>
                  <span className="block text-xs text-gray-500">{t.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Addressee */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-800 mb-1.5 flex items-center gap-1.5"><BookUser className="w-4 h-4" /> Addressee</legend>
            {book.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {book.slice(0, 8).map(b => (
                  <span key={b.id} className={`inline-flex items-center rounded-full border text-xs ${addr.id === b.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200'}`}>
                    <button type="button" onClick={() => pickAddressee(b.id)} className="pl-2.5 pr-1 py-1">{b.name || b.organisation}{b.organisation && b.name ? ` · ${b.organisation}` : ''}</button>
                    <button type="button" onClick={() => forget(b.id)} className="pr-2 pl-1 py-1 text-gray-400 hover:text-red-600" aria-label={`Delete ${b.name || b.organisation} from the address book`}><Trash2 className="w-3 h-3" /></button>
                  </span>
                ))}
                {book.length > 8 && (
                  <select className="text-xs rounded-full border border-gray-200 px-2 py-1" value="" onChange={e => pickAddressee(e.target.value)} aria-label="More saved addressees">
                    <option value="">More…</option>
                    {book.slice(8).map(b => <option key={b.id} value={b.id}>{b.name || b.organisation}</option>)}
                  </select>
                )}
                <button type="button" onClick={() => { setAddr(emptyAddressee()); setSalTouched(false); }} className="text-xs px-2.5 py-1 rounded-full border border-dashed border-gray-300">New addressee</button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input className={input} placeholder="Name (e.g. Dr Ngozi Okafor)" value={addr.name} onChange={e => setAddr({ ...addr, name: e.target.value })} aria-label="Addressee name" />
              <input className={input} placeholder="Title / role (e.g. Consultant Nephrologist)" value={addr.title} onChange={e => setAddr({ ...addr, title: e.target.value })} aria-label="Addressee title or role" />
              <input className={`${input} sm:col-span-2`} placeholder="Organisation" value={addr.organisation} onChange={e => setAddr({ ...addr, organisation: e.target.value })} aria-label="Organisation" />
              {[0, 1, 2].map(i => (
                <input key={i} className={input} placeholder={`Address line ${i + 1}`} value={addr.addressLines[i] ?? ''} onChange={e => setLine(i, e.target.value)} aria-label={`Address line ${i + 1}`} />
              ))}
              <input className={input} placeholder="City, State" value={addr.cityState} onChange={e => setAddr({ ...addr, cityState: e.target.value })} aria-label="City and state" />
              <input className={input} type="email" placeholder="Email" value={addr.email} onChange={e => setAddr({ ...addr, email: e.target.value })} aria-label="Addressee email" />
              <input className={input} type="tel" placeholder="Phone (for WhatsApp)" value={addr.phone} onChange={e => setAddr({ ...addr, phone: e.target.value })} aria-label="Addressee phone" />
            </div>
            <p className="text-[11px] text-gray-500">Addressees are remembered on this device when you export, most recent first.</p>
          </fieldset>

          {/* Salutation, subject, purpose */}
          <div className="grid grid-cols-1 gap-2">
            <label className="text-sm">Salutation
              <input className={input} value={salutation} onChange={e => { setSalutation(e.target.value); setSalTouched(true); }} />
            </label>
            <label className="text-sm">Subject (Re: line)
              <input className={input} value={subject} onChange={e => setSubject(e.target.value)} />
            </label>
            <label className="text-sm">Purpose / specific questions to answer
              <textarea className={input} rows={2} value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="e.g. assessment and co-management of acute kidney injury; fitness to resume work as a driver" />
            </label>
          </div>

          {/* Sections */}
          <fieldset>
            <legend className="text-sm font-medium text-gray-800 mb-1.5">Sections to include</legend>
            <div className="flex flex-wrap gap-2">
              {LETTER_SECTIONS.map(s => (
                <label key={s.id} className={`relative text-xs px-2.5 py-1.5 rounded-full border cursor-pointer ${sections.includes(s.id) ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-gray-200 text-gray-600'}`}>
                  <input type="checkbox" className="sr-only" checked={sections.includes(s.id)} onChange={() => setSections(sections.includes(s.id) ? sections.filter(x => x !== s.id) : [...sections, s.id])} />
                  {s.label}
                </label>
              ))}
            </div>
          </fieldset>

          {/* Body */}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={writeApp} className="btn btn-secondary text-sm"><Wand2 className="w-4 h-4" /> Write with App template</button>
              <button type="button" onClick={() => void writeClaude()} disabled={!online || claudeBusy} className="btn btn-secondary text-sm disabled:opacity-50" title={online ? 'The body is drafted with assistance; the patient’s name and number are added on this device' : 'Offline — assisted drafting needs a connection'}>
                <Sparkles className="w-4 h-4 text-purple-600" /> Assisted draft
              </button>
            </div>
            {!online && <p className="text-xs text-gray-500">Offline: assisted drafting is unavailable; the App template works offline.</p>}
            {claudeBusy && <LongTaskProgress tone="purple" label="Writing the letter…" hint="This usually takes 10–30 seconds" />}
            {claudeError && <p className="text-sm text-red-700">{claudeError}</p>}
            {bodySource && <p className={`text-xs ${bodySource === 'claude' ? 'text-purple-800' : 'text-gray-600'}`}>{bodySource === 'claude' ? 'Assisted draft — check every statement before sending.' : 'Drafted from the App template.'} Edit freely; bracketed prompts are for you to complete.</p>}
            <textarea className={`${input} font-serif leading-relaxed`} rows={16} value={body} onChange={e => setBody(e.target.value)} placeholder="Write with the App template or an assisted draft, or type the letter here." aria-label="Letter body" />
            {/\[Clinician to state/.test(body) && <p className="text-xs text-amber-800">The letter still contains [Clinician to state …] prompts — complete or remove them before sending.</p>}
          </div>

          {/* Export */}
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <button type="button" onClick={download} className="btn btn-primary text-sm"><Download className="w-4 h-4" /> Download PDF</button>
            <button type="button" onClick={() => void whatsapp()} className="btn btn-secondary text-sm"><MessageCircle className="w-4 h-4 text-green-600" /> WhatsApp{addr.phone ? ' to addressee' : ''}</button>
            <button type="button" onClick={() => void email()} className="btn btn-secondary text-sm"><Mail className="w-4 h-4" /> Email{addr.email ? ' to addressee' : ''}</button>
            <AsyncButton type="button" status={saveStatus.status} onClick={() => void save()} className="btn btn-secondary text-sm" workingLabel="Saving…" doneLabel="Saved">
              <Save className="w-4 h-4" /> Save to patient record
            </AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export default MedicalReportSheet;
