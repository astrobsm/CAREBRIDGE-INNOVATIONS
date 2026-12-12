/**
 * The website's enquiry form: the same checks the server makes
 * (app_site_enquiry_submit in supabase/migrations/20261220100000_public_site.sql),
 * so a visitor is told what to fix before sending.
 *
 * Spam limits (server side): a hidden "website" field that people never see
 * (bots fill it), a form sent less than 4 seconds after it opened (both are
 * thanked but not stored), 3 enquiries a day from one phone number, 10
 * attempts an hour from one internet address, 30 enquiries an hour in total.
 *
 * Pure; shared by the public site and the tests.
 */

import { digitsOf, EMAIL_RE } from './contact';

export const ENQUIRY_LIMITS = {
  nameMin: 2, nameMax: 100,
  phoneMaxChars: 30, phoneDigitsMin: 7, phoneDigitsMax: 15,
  emailMax: 254, topicMax: 60, areaMax: 120,
  messageMin: 5, messageMax: 2000,
  minFillSeconds: 4,
} as const;

export interface EnquiryForm {
  name: string;
  phone: string;
  email: string;
  topic: string;
  area: string;
  message: string;
  /** The hidden field: must stay empty. */
  website: string;
}

export const EMPTY_ENQUIRY: EnquiryForm = { name: '', phone: '', email: '', topic: '', area: '', message: '', website: '' };

export type EnquiryField = 'name' | 'phone' | 'email' | 'topic' | 'area' | 'message';
export type EnquiryErrors = Partial<Record<EnquiryField, string>>;

export function validateEnquiry(f: EnquiryForm): EnquiryErrors {
  const L = ENQUIRY_LIMITS;
  const e: EnquiryErrors = {};
  const name = f.name.trim();
  if (name.length < L.nameMin) e.name = 'Please enter your name.';
  else if (name.length > L.nameMax) e.name = `Please keep the name under ${L.nameMax} characters.`;
  const phone = f.phone.trim();
  const digits = digitsOf(phone).length;
  if (!phone) e.phone = 'Please enter a phone number we can call or WhatsApp.';
  else if (phone.length > L.phoneMaxChars || !/^\+?[0-9 ()-]+$/.test(phone) || digits < L.phoneDigitsMin || digits > L.phoneDigitsMax) {
    e.phone = 'Please enter a valid phone number, e.g. 0803 123 4567.';
  }
  const email = f.email.trim();
  if (email && (email.length > L.emailMax || !EMAIL_RE.test(email))) e.email = 'Please check the email address, or leave it empty.';
  if (f.topic.trim().length > L.topicMax) e.topic = 'Please choose a shorter topic.';
  if (f.area.trim().length > L.areaMax) e.area = `Please keep the area under ${L.areaMax} characters.`;
  const msg = f.message.trim();
  if (msg.length < L.messageMin) e.message = 'Please tell us a little about what you need.';
  else if (msg.length > L.messageMax) e.message = `Please keep the message under ${L.messageMax} characters.`;
  return e;
}

/** What is sent to app_site_enquiry_submit (empty optional fields left out). */
export function enquiryPayload(f: EnquiryForm, fillSeconds: number): Record<string, string | number> {
  const p: Record<string, string | number> = {
    name: f.name.trim(),
    phone: f.phone.trim(),
    message: f.message.trim(),
    website: f.website,
    fillSeconds: Math.max(0, Math.round(fillSeconds)),
  };
  if (f.email.trim()) p.email = f.email.trim();
  if (f.topic.trim()) p.topic = f.topic.trim();
  if (f.area.trim()) p.area = f.area.trim();
  return p;
}

export type EnquiryResult =
  | { ok: true; reference: string; submitted_at?: string }
  | { ok: false; error: 'rate_limited' | 'busy' | 'bad_payload'; detail?: string };

/** What the visitor reads when the server says no. */
export function enquiryErrorText(r: Extract<EnquiryResult, { ok: false }>): string {
  if (r.error === 'rate_limited') return 'We have already received several messages from this number or connection today. Please call or WhatsApp us instead, or try again tomorrow.';
  if (r.error === 'busy') return 'We are receiving a lot of messages right now. Please try again in an hour, or call or WhatsApp us.';
  const field: Record<string, string> = { name: 'your name', phone: 'the phone number', email: 'the email address', message: 'the message', topic: 'the topic', area: 'the area' };
  return r.detail && field[r.detail] ? `Please check ${field[r.detail]} and try again.` : 'Please check the form and try again.';
}
