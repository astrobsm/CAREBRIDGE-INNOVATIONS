/**
 * One side of the card on screen: the same drawing steps as the PDF
 * (draw.ts), as SVG. Text is stretched to the width the PDF measured, so the
 * preview breaks lines exactly as the print does.
 */
import { useId, type ReactNode } from 'react';
import { CARD_H, CARD_W, type Op, type Seg } from '../draw';

const PT = 0.3528;
const num = (n: number) => Math.round(n * 1000) / 1000;
const d = (segs: Seg[]) => segs.map(s => (s[0] === 'Z' ? 'Z' : `${s[0]}${s.slice(1).map(v => num(v as number)).join(' ')}`)).join(' ');

function qrPath(o: Extract<Op, { t: 'qr' }>): string {
  const m = o.size / o.n;
  const parts: string[] = [];
  for (let r = 0; r < o.n; r++) {
    let c = 0;
    while (c < o.n) {
      if (!o.dark[r * o.n + c]) { c++; continue; }
      let e = c;
      while (e < o.n && o.dark[r * o.n + e]) e++;
      parts.push(`M${num(o.x + c * m)} ${num(o.y + r * m)}h${num((e - c) * m)}v${num(m)}h${num(-(e - c) * m)}Z`);
      c = e;
    }
  }
  return parts.join('');
}

export default function CardSvg({ ops, label, className, testId }: { ops: Op[]; label: string; className?: string; testId?: string }) {
  const uid = useId().replace(/:/g, '');
  const defs: ReactNode[] = [];
  let clipN = 0;
  const clipFor = (x: number, y: number, w: number, h: number, r = 0) => {
    const id = `${uid}c${clipN++}`;
    defs.push(<clipPath key={id} id={id}><rect x={x} y={y} width={w} height={h} rx={r} ry={r} /></clipPath>);
    return `url(#${id})`;
  };

  // Steps between 'clip' and 'unclip' go into one clipped group.
  const render = (o: Op, i: number): ReactNode => {
    switch (o.t) {
      case 'rect': return <rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} rx={o.r} ry={o.r} fill={o.fill ?? 'none'} stroke={o.stroke} strokeWidth={o.stroke ? o.lw ?? 0.2 : undefined} />;
      case 'circle': return <circle key={i} cx={o.x} cy={o.y} r={o.r} fill={o.fill ?? 'none'} stroke={o.stroke} strokeWidth={o.stroke ? o.lw ?? 0.2 : undefined} />;
      case 'path': return <path key={i} d={d(o.d)} fill={o.fill ?? 'none'} stroke={o.stroke} strokeWidth={o.stroke ? o.lw ?? 0.2 : undefined} strokeLinecap={o.round ? 'round' : 'butt'} strokeLinejoin={o.round ? 'round' : 'miter'} />;
      case 'text': return (
        <text key={i} x={o.x} y={o.y} fontSize={o.size * PT} fill={o.color} fontFamily="Helvetica, Arial, sans-serif"
          fontWeight={o.style.includes('bold') ? 700 : 400} fontStyle={o.style.includes('italic') ? 'italic' : 'normal'}
          textAnchor={o.align === 'center' ? 'middle' : o.align === 'right' ? 'end' : 'start'}
          textLength={o.w > 0 ? o.w : undefined} lengthAdjust="spacingAndGlyphs">{o.s}</text>
      );
      case 'image': return (
        <image key={i} href={o.src} x={o.x} y={o.y} width={o.w} height={o.h} clipPath={clipFor(o.x, o.y, o.w, o.h, o.r)}
          preserveAspectRatio={o.fit === 'cover' ? `xMidY${(o.focusY ?? 0.5) < 0.4 ? 'Min' : 'Mid'} slice` : 'xMidYMid meet'} />
      );
      case 'qr': return <path key={i} d={qrPath(o)} fill="#000" shapeRendering="crispEdges" />;
      default: return null;
    }
  };

  const out: ReactNode[] = [];
  let group: { clip: string; items: ReactNode[] } | null = null;
  ops.forEach((o, i) => {
    if (o.t === 'clip') { group = { clip: clipFor(o.x, o.y, o.w, o.h, o.r), items: [] }; return; }
    if (o.t === 'unclip') { if (group) out.push(<g key={`g${i}`} clipPath={group.clip}>{group.items}</g>); group = null; return; }
    const node = render(o, i);
    if (group) (group as { items: ReactNode[] }).items.push(node); else out.push(node);
  });
  if (group) out.push(<g key="g-end" clipPath={(group as { clip: string }).clip}>{(group as { items: ReactNode[] }).items}</g>);

  return (
    <svg viewBox={`0 0 ${CARD_W} ${CARD_H}`} role="img" aria-label={label} className={className} data-testid={testId}
      style={{ aspectRatio: `${CARD_W} / ${CARD_H}`, borderRadius: '6%/4%', boxShadow: '0 1px 4px rgba(15, 23, 42, 0.18)', background: '#fff' }}>
      <defs>{defs}</defs>
      {out}
    </svg>
  );
}
