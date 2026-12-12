/** The icons a service or a point may show (ICON_OPTIONS in content/schema.ts). */
import {
  Activity, Apple, Baby, ClipboardList, Clock, Cross, Droplet, FileText, Heart, Home, MessageCircle,
  Scissors, ShieldCheck, Sparkles, Stethoscope, Syringe, User, Users, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  bandage: Cross, scissors: Scissors, stethoscope: Stethoscope, activity: Activity, apple: Apple,
  syringe: Syringe, droplet: Droplet, heart: Heart, user: User, baby: Baby, home: Home,
  clipboard: ClipboardList, users: Users, shield: ShieldCheck, clock: Clock, message: MessageCircle,
  file: FileText, sparkles: Sparkles,
};

export function SiteIcon({ name, className }: { name: string; className?: string }) {
  const I = ICONS[name] ?? Sparkles;
  return <I className={className} aria-hidden="true" />;
}
