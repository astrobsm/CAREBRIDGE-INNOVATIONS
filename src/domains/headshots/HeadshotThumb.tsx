/** A small 3:4 headshot, or a placeholder when there is none (yet). */
import { UserRound } from 'lucide-react';

export default function HeadshotThumb({ src, name, large, testId }: { src: string | null; name: string; large?: boolean; testId?: string }) {
  const size = large ? 'w-16' : 'w-9';
  return (
    <span className={`${size} flex-none aspect-[3/4] rounded-md overflow-hidden border border-gray-200 bg-gray-50 inline-flex items-center justify-center`} data-testid={testId}>
      {src ? <img src={src} alt={name ? `Photo of ${name}` : 'Photo'} className="w-full h-full object-cover" />
        : <UserRound size={large ? 28 : 18} className="text-gray-400" aria-label="No photo yet" />}
    </span>
  );
}
