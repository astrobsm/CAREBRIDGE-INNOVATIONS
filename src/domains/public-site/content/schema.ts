/**
 * The website's parts and every field in them: what the editor shows, the
 * longest text each field takes, and how a stored value is checked.
 *
 * One schema drives the editor (src/domains/public-site/admin), the merge of
 * published content over the starter text (merge.ts) and the editor's checks,
 * so a field added here is editable, saved and shown with no other change.
 *
 * Pure: no imports beyond types; shared by the public site and the EMR.
 */

export type MediaKind = 'image' | 'video';

/**
 * A picture or video. `path` is the file's path in the site-media bucket, or
 * 'builtin:logo' for the logo that ships with the site.
 */
export interface MediaRef {
  kind: MediaKind;
  path: string;
  /** A smaller copy of a picture (about 640 px), for phones. */
  small?: string;
  /** A video's still picture, shown before it plays. */
  poster?: string;
  w?: number;
  h?: number;
  alt?: string;
}

export interface SelectOption { value: string; label: string }

export type Field =
  | { key: string; label: string; type: 'text'; max: number; help?: string; placeholder?: string; format?: 'phone' | 'email' | 'url' }
  | { key: string; label: string; type: 'textarea'; max: number; help?: string; rows?: number; placeholder?: string }
  | { key: string; label: string; type: 'toggle'; help?: string }
  | { key: string; label: string; type: 'media'; accept: MediaKind; help?: string }
  | { key: string; label: string; type: 'select'; options: SelectOption[]; help?: string }
  | { key: string; label: string; type: 'strings'; maxItems: number; itemMax: number; help?: string; itemLabel?: string }
  | { key: string; label: string; type: 'list'; maxItems: number; itemLabel: string; fields: Field[]; help?: string };

export interface SectionDef {
  key: SectionKey;
  title: string;
  description: string;
  fields: Field[];
}

export const SECTION_KEYS = [
  'brand', 'nav', 'hero', 'services', 'how', 'why', 'team', 'events', 'gallery', 'faq', 'contact', 'footer', 'seo',
] as const;
export type SectionKey = typeof SECTION_KEYS[number];

/** Icons a service or a reason may show (drawn by the site; see site/icons.tsx). */
export const ICON_OPTIONS: SelectOption[] = [
  { value: 'bandage', label: 'Medical cross (wound care)' },
  { value: 'scissors', label: 'Scissors (after an operation)' },
  { value: 'stethoscope', label: 'Stethoscope (nursing / doctor)' },
  { value: 'activity', label: 'Movement (physiotherapy)' },
  { value: 'apple', label: 'Apple (nutrition)' },
  { value: 'syringe', label: 'Syringe (injections / drip)' },
  { value: 'droplet', label: 'Drop (catheter / stoma)' },
  { value: 'heart', label: 'Heart (comfort care)' },
  { value: 'user', label: 'Person (older people)' },
  { value: 'baby', label: 'Baby (children)' },
  { value: 'home', label: 'House' },
  { value: 'clipboard', label: 'Clipboard (plan)' },
  { value: 'users', label: 'People (team)' },
  { value: 'shield', label: 'Shield' },
  { value: 'clock', label: 'Clock' },
  { value: 'message', label: 'Message' },
  { value: 'file', label: 'Document' },
  { value: 'sparkles', label: 'Sparkles' },
];
export const ICON_VALUES = ICON_OPTIONS.map(o => o.value);

const show = (what: string): Field => ({ key: 'show', label: `Show the ${what} section`, type: 'toggle' });

export const SECTIONS: SectionDef[] = [
  {
    key: 'brand', title: 'Name and logo', description: 'The name in the header and footer, and the logo.',
    fields: [
      { key: 'name', label: 'Name', type: 'text', max: 80 },
      { key: 'subname', label: 'Second line (under the name)', type: 'text', max: 60 },
      { key: 'logo', label: 'Logo', type: 'media', accept: 'image', help: 'Leave empty to use the built-in AstroHealth Home Care logo.' },
    ],
  },
  {
    key: 'nav', title: 'Menu', description: 'The words in the menu at the top of the site.',
    fields: [
      { key: 'services', label: 'Services', type: 'text', max: 30 },
      { key: 'how', label: 'How it works', type: 'text', max: 30 },
      { key: 'events', label: 'Events', type: 'text', max: 30 },
      { key: 'team', label: 'Team / careers', type: 'text', max: 30 },
      { key: 'faq', label: 'FAQs', type: 'text', max: 30 },
      { key: 'contact', label: 'Contact', type: 'text', max: 30 },
    ],
  },
  {
    key: 'hero', title: 'Top banner', description: 'The first thing visitors see: the headline and the main buttons.',
    fields: [
      { key: 'eyebrow', label: 'Small line above the headline', type: 'text', max: 80 },
      { key: 'headline', label: 'Headline', type: 'text', max: 120 },
      { key: 'subheadline', label: 'Text under the headline', type: 'textarea', max: 400, rows: 3 },
      { key: 'highlights', label: 'Short highlights (chips)', type: 'strings', maxItems: 4, itemMax: 40, itemLabel: 'Highlight' },
      { key: 'whatsappLabel', label: 'WhatsApp button', type: 'text', max: 40, help: 'Shown only when a WhatsApp number is set under Contact.' },
      { key: 'callLabel', label: 'Call button', type: 'text', max: 40, help: 'Shown only when a phone number is set under Contact.' },
      { key: 'applyLabel', label: '"Apply for home care" button', type: 'text', max: 40, help: 'Opens the application form (/home-care-apply).' },
      { key: 'image', label: 'Background picture (optional)', type: 'media', accept: 'image', help: 'Shown faintly behind the logo. Leave empty for the plain dark background.' },
    ],
  },
  {
    key: 'services', title: 'Services', description: 'What the home-care team does.',
    fields: [
      show('services'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 500 },
      {
        key: 'items', label: 'Services', type: 'list', maxItems: 16, itemLabel: 'Service',
        fields: [
          { key: 'icon', label: 'Icon', type: 'select', options: ICON_OPTIONS },
          { key: 'title', label: 'Title', type: 'text', max: 60 },
          { key: 'text', label: 'Description', type: 'textarea', max: 300 },
        ],
      },
    ],
  },
  {
    key: 'how', title: 'How it works', description: 'The steps from first contact to care starting.',
    fields: [
      show('how it works'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 400 },
      {
        key: 'steps', label: 'Steps', type: 'list', maxItems: 8, itemLabel: 'Step',
        fields: [
          { key: 'title', label: 'Title', type: 'text', max: 60 },
          { key: 'text', label: 'Description', type: 'textarea', max: 300 },
        ],
      },
    ],
  },
  {
    key: 'why', title: 'Why choose us', description: 'What families can expect.',
    fields: [
      show('why choose us'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 400 },
      {
        key: 'points', label: 'Points', type: 'list', maxItems: 9, itemLabel: 'Point',
        fields: [
          { key: 'icon', label: 'Icon', type: 'select', options: ICON_OPTIONS },
          { key: 'title', label: 'Title', type: 'text', max: 60 },
          { key: 'text', label: 'Description', type: 'textarea', max: 300 },
        ],
      },
    ],
  },
  {
    key: 'team', title: 'Team and careers', description: 'Invites professionals to join the team (/home-care-join).',
    fields: [
      show('team'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'text', label: 'Text', type: 'textarea', max: 600 },
      { key: 'roles', label: 'Roles we welcome', type: 'strings', maxItems: 12, itemMax: 40, itemLabel: 'Role' },
      { key: 'joinLabel', label: '"Join our team" button', type: 'text', max: 40 },
      { key: 'image', label: 'Picture (optional)', type: 'media', accept: 'image' },
    ],
  },
  {
    key: 'events', title: 'Events section', description: 'The heading and words around the events and programmes (add the events themselves under Events).',
    fields: [
      show('events'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 400 },
      { key: 'upcomingHeading', label: 'Heading for upcoming events', type: 'text', max: 40 },
      { key: 'pastHeading', label: 'Heading for past events', type: 'text', max: 40 },
      { key: 'emptyText', label: 'When there are no upcoming events', type: 'text', max: 200 },
    ],
  },
  {
    key: 'gallery', title: 'Gallery', description: 'Pictures and videos. The section is hidden while it is empty.',
    fields: [
      show('gallery'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 400 },
      {
        key: 'items', label: 'Pictures and videos', type: 'list', maxItems: 40, itemLabel: 'Item',
        fields: [
          { key: 'image', label: 'Picture', type: 'media', accept: 'image', help: 'A picture, or leave empty and add a video below.' },
          { key: 'video', label: 'Video (instead of a picture)', type: 'media', accept: 'video' },
          { key: 'caption', label: 'Caption', type: 'text', max: 160 },
        ],
      },
    ],
  },
  {
    key: 'faq', title: 'FAQs', description: 'Questions and answers.',
    fields: [
      show('FAQ'),
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      {
        key: 'items', label: 'Questions', type: 'list', maxItems: 30, itemLabel: 'Question',
        fields: [
          { key: 'q', label: 'Question', type: 'text', max: 160 },
          { key: 'a', label: 'Answer', type: 'textarea', max: 1200 },
        ],
      },
    ],
  },
  {
    key: 'contact', title: 'Contact details', description: 'How people reach you. Anything left empty is not shown.',
    fields: [
      { key: 'heading', label: 'Heading', type: 'text', max: 80 },
      { key: 'intro', label: 'Introduction', type: 'textarea', max: 400 },
      { key: 'whatsapp', label: 'WhatsApp number', type: 'text', max: 30, format: 'phone', placeholder: 'e.g. 0803 123 4567', help: 'The WhatsApp buttons appear only when this is set.' },
      { key: 'whatsappMessage', label: 'Message typed for them in WhatsApp', type: 'text', max: 200, help: 'WhatsApp opens with this text ready; the visitor presses Send themselves.' },
      { key: 'phone', label: 'Phone number', type: 'text', max: 30, format: 'phone', placeholder: 'e.g. 0803 123 4567', help: 'The Call buttons appear only when this is set.' },
      { key: 'email', label: 'Email', type: 'text', max: 120, format: 'email' },
      { key: 'address', label: 'Address', type: 'textarea', max: 300, rows: 2 },
      { key: 'areaServed', label: 'Area served', type: 'text', max: 200, placeholder: 'e.g. Enugu and nearby towns' },
      { key: 'hours', label: 'Hours', type: 'textarea', max: 200, rows: 2, placeholder: 'e.g. Enquiries: Monday to Saturday, 8am to 6pm' },
      { key: 'mapUrl', label: 'Map link (optional)', type: 'text', max: 500, format: 'url', placeholder: 'https://maps.google.com/...' },
      { key: 'formHeading', label: 'Enquiry form heading', type: 'text', max: 80 },
      { key: 'formIntro', label: 'Enquiry form introduction', type: 'textarea', max: 300 },
      { key: 'topics', label: 'Topics a visitor can pick', type: 'strings', maxItems: 10, itemMax: 60, itemLabel: 'Topic' },
      { key: 'thanks', label: 'Thank-you message after sending', type: 'textarea', max: 300 },
    ],
  },
  {
    key: 'footer', title: 'Footer', description: 'The bottom of every page.',
    fields: [
      { key: 'text', label: 'Footer text', type: 'textarea', max: 300 },
      { key: 'notice', label: 'Emergency notice', type: 'textarea', max: 300 },
    ],
  },
  {
    key: 'seo', title: 'Search and sharing', description: 'The page title and description search engines and browsers show.',
    fields: [
      { key: 'title', label: 'Page title', type: 'text', max: 70 },
      { key: 'description', label: 'Description', type: 'textarea', max: 200 },
    ],
  },
];

export const SECTION_BY_KEY: Record<SectionKey, SectionDef> = Object.fromEntries(SECTIONS.map(s => [s.key, s])) as Record<SectionKey, SectionDef>;

/** A path in the site-media bucket (or the built-in logo). */
export const MEDIA_PATH_RE = /^(?:builtin:[a-z-]{1,30}|[A-Za-z0-9][A-Za-z0-9/_.-]{0,199})$/;
export const isMediaPath = (p: unknown): p is string => typeof p === 'string' && MEDIA_PATH_RE.test(p) && !p.includes('..');

export const BUILTIN_LOGO: MediaRef = { kind: 'image', path: 'builtin:logo', w: 1536, h: 1024, alt: 'AstroHealth Services Home Care logo' };
