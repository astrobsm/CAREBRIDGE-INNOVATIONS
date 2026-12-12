/**
 * The starter text the website shows until the owner publishes their own
 * (and for any field they never changed). Written from what the home-care
 * module actually does (src/domains/home-care: the care needs on the
 * application form, the team roles, "what happens next", the fees notice
 * and the visit log). No prices, figures, testimonials, names, accreditation
 * or years in business: those are for the owner to add. Contact details are
 * empty on purpose: nothing is shown until the editor fills them in.
 */

import type { MediaRef } from './schema';

export interface IconItem { icon: string; title: string; text: string }
export interface GalleryItem { image: MediaRef | null; video: MediaRef | null; caption: string }

export interface SiteContent {
  brand: { name: string; subname: string; logo: MediaRef | null };
  nav: { services: string; how: string; events: string; team: string; faq: string; contact: string };
  hero: {
    eyebrow: string; headline: string; subheadline: string; highlights: string[];
    whatsappLabel: string; callLabel: string; applyLabel: string; image: MediaRef | null;
  };
  services: { show: boolean; heading: string; intro: string; items: IconItem[] };
  how: { show: boolean; heading: string; intro: string; steps: { title: string; text: string }[] };
  why: { show: boolean; heading: string; intro: string; points: IconItem[] };
  team: { show: boolean; heading: string; text: string; roles: string[]; joinLabel: string; image: MediaRef | null };
  events: { show: boolean; heading: string; intro: string; upcomingHeading: string; pastHeading: string; emptyText: string };
  gallery: { show: boolean; heading: string; intro: string; items: GalleryItem[] };
  faq: { show: boolean; heading: string; items: { q: string; a: string }[] };
  contact: {
    heading: string; intro: string; whatsapp: string; whatsappMessage: string; phone: string; email: string;
    address: string; areaServed: string; hours: string; mapUrl: string;
    formHeading: string; formIntro: string; topics: string[]; thanks: string;
  };
  footer: { text: string; notice: string };
  seo: { title: string; description: string };
}

export const DEFAULT_CONTENT: SiteContent = {
  brand: { name: 'AstroHealth Services', subname: 'Home Care', logo: null },
  nav: { services: 'Services', how: 'How it works', events: 'Events', team: 'Join us', faq: 'FAQs', contact: 'Contact' },
  hero: {
    eyebrow: 'AstroHealth Services · Home Care',
    headline: 'Skilled, caring health care — at home.',
    subheadline: 'Nurses, doctors and therapists who come to you: wound care, care after an operation, nursing, physiotherapy and more, planned around the patient and the family.',
    highlights: ['A written care plan', 'Every visit recorded', 'Family kept informed'],
    whatsappLabel: 'Chat on WhatsApp',
    callLabel: 'Call us',
    applyLabel: 'Apply for home care',
    image: null,
  },
  services: {
    show: true,
    heading: 'Care we bring home',
    intro: 'Tell us what the patient needs. After an assessment, the care plan sets out which of these services they receive, how often, and who gives them.',
    items: [
      { icon: 'bandage', title: 'Wound care and dressings', text: 'Dressing changes and wound checks at home, as set out in the care plan.' },
      { icon: 'scissors', title: 'Care after an operation', text: 'Support at home after surgery or a hospital stay: dressings, medicines, mobility and watching for problems.' },
      { icon: 'stethoscope', title: 'Nursing care', text: 'Skilled nursing at home, from checks of temperature, pulse and blood pressure to everyday personal care.' },
      { icon: 'activity', title: 'Physiotherapy', text: 'Exercises and help to move, walk and regain strength, in the place the patient lives.' },
      { icon: 'apple', title: 'Diet and nutrition support', text: 'Advice and meal planning that fit the patient\'s condition and the family\'s kitchen.' },
      { icon: 'syringe', title: 'Injections and drips', text: 'Prescribed injections and intravenous (drip) medicines given at home.' },
      { icon: 'droplet', title: 'Catheter and stoma care', text: 'Care of urinary catheters and stomas, and teaching the family what to look out for.' },
      { icon: 'heart', title: 'Palliative and comfort care', text: 'Comfort, dignity and support for the patient and the family when that matters most.' },
      { icon: 'user', title: 'Care of older people', text: 'Care and companionship that help older people stay safe and well at home.' },
      { icon: 'baby', title: 'Care of children', text: 'Home care for children, planned with the parents or guardians.' },
    ],
  },
  how: {
    show: true,
    heading: 'How it works',
    intro: 'Four simple steps from your first message to care at home.',
    steps: [
      { title: 'Apply or get in touch', text: 'Fill in the short application form, send us a WhatsApp message or call. We review it and contact you.' },
      { title: 'Assessment', text: 'A clinician assesses the patient\'s needs, at home or in clinic.' },
      { title: 'Your care plan', text: 'We prepare a care plan and the fees for you to read and consider.' },
      { title: 'Care begins', text: 'Care starts after you sign the agreement and pay the agreed fees up front.' },
    ],
  },
  why: {
    show: true,
    heading: 'What you can expect',
    intro: 'Home care should be clear, careful and personal. This is how we work.',
    points: [
      { icon: 'clipboard', title: 'Planned by clinicians', text: 'Care starts from an assessment of the patient\'s needs and a written care plan you can read before you agree.' },
      { icon: 'users', title: 'A team that fits the need', text: 'Nurses, doctors, physiotherapists, dieticians and other professionals, matched to the care plan.' },
      { icon: 'shield', title: 'Registered professionals', text: 'Nurses, doctors and therapists who join the team give us their professional registration details.' },
      { icon: 'file', title: 'A clear agreement', text: 'You see the care plan and the fees before care starts, and you sign an agreement.' },
      { icon: 'clock', title: 'Every visit recorded', text: 'Team members log each visit: when they arrived, what was done and when they left.' },
      { icon: 'message', title: 'Family kept informed', text: 'Families can follow the patient\'s care and receive updates.' },
    ],
  },
  team: {
    show: true,
    heading: 'Join our home-care team',
    text: 'Are you a nurse, doctor, therapist, care assistant or other health professional who cares about people at home? We would like to hear from you.',
    roles: ['Nurses', 'Wound-care nurses', 'Doctors', 'Physiotherapists', 'Dieticians', 'Occupational therapists', 'Pharmacists', 'Phlebotomists', 'Care assistants'],
    joinLabel: 'Join our team',
    image: null,
  },
  events: {
    show: true,
    heading: 'Events & programmes',
    intro: 'Health talks, outreach and programmes from our home-care team.',
    upcomingHeading: 'Coming up',
    pastHeading: 'Past events',
    emptyText: 'No events are listed right now. Check back soon.',
  },
  gallery: { show: true, heading: 'Gallery', intro: '', items: [] },
  faq: {
    show: true,
    heading: 'Questions families ask',
    items: [
      { q: 'Who is home care for?', a: 'Anyone who needs skilled care at home: after an operation or a hospital stay, with a wound, with a long-term condition, an older person, a child, or someone who needs comfort (palliative) care.' },
      { q: 'How do we start?', a: 'Apply online with the "Apply for home care" form, or contact us on WhatsApp or by phone. We review the application and contact you to arrange an assessment.' },
      { q: 'Is there an assessment first?', a: 'Yes. A clinician assesses the patient\'s needs, at home or in clinic, before we prepare a care plan.' },
      { q: 'How are the fees agreed?', a: 'We prepare a care plan and the fees for you to consider. Care starts after you sign the agreement and pay the agreed fees up front.' },
      { q: 'Are medicines and tests included?', a: 'The home care fees cover the visits and services in your plan. Medicines, laboratory tests and other investigations are not included. They are charged separately, only if and when they are needed, and we will tell you before any such charge.' },
      { q: 'Is this an emergency service?', a: 'No. In an emergency, call 112 or go to the nearest hospital now.' },
      { q: 'How is our information used?', a: 'Only to review your application, contact you about it, assess the patient\'s needs and, if care goes ahead, plan and give that care.' },
    ],
  },
  contact: {
    heading: 'Talk to us',
    intro: 'Ask a question, or tell us who needs care. We will get back to you.',
    whatsapp: '',
    whatsappMessage: 'Hello AstroHealth Home Care, I would like to ask about home care.',
    phone: '',
    email: '',
    address: '',
    areaServed: '',
    hours: '',
    mapUrl: '',
    formHeading: 'Send us a message',
    formIntro: 'Tell us a little about who needs care and how to reach you.',
    topics: ['Home care for a family member', 'Wound care', 'Care after an operation', 'Physiotherapy', 'Joining the team', 'Something else'],
    thanks: 'Thank you. We have your message and will contact you.',
  },
  footer: {
    text: 'AstroHealth Services — Home Care.',
    notice: 'This website is not an emergency service. In an emergency, call 112 or go to the nearest hospital now.',
  },
  seo: {
    title: 'AstroHealth Services — Home Care',
    description: 'Skilled home care: wound care, care after an operation, nursing, physiotherapy and more. Apply online, chat on WhatsApp or call.',
  },
};
