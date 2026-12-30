/** One briefing slide drawn on a fixed 1280 × 720 stage (the viewer scales it). */
import type { Briefing, Slide, SlideBlock } from '../types';
import { SECTION_LABEL, briefingKind } from '../types';
import { SECTION_COLOUR, SERIES_COLOURS, TONE } from '../theme';
import type { ChartMarker, ChartSeries } from '../types';

export const STAGE_W = 1280;
export const STAGE_H = 720;

/** Fewer words, bigger type: the font shrinks only when a slide is full. */
function bodySize(blocks: SlideBlock[]): number {
  const chars = blocks.reduce((n, b) => n + (b.kind === 'bullets' || b.kind === 'steps' ? b.items.join(' ').length
    : b.kind === 'kv' ? b.rows.map(r => r.join(' ')).join(' ').length
      : b.kind === 'table' ? b.rows.flat().join(' ').length + b.head.join(' ').length
        : b.kind === 'callout' ? b.text.length : 0)
    // Every line takes room however short it is.
    + 45 * (b.kind === 'bullets' || b.kind === 'steps' ? b.items.length : b.kind === 'kv' || b.kind === 'table' ? b.rows.length : 0), 0);
  return chars > 1100 ? 19 : chars > 800 ? 21 : chars > 500 ? 24 : 27;
}

const shortDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const tick = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));

/** A line graph over time, drawn as SVG (scales with the stage). */
export function ChartView({ heading, unit, series, band, markers, height, colour }: { heading?: string; unit: string; series: ChartSeries[]; band?: { low?: number; high?: number }; markers?: ChartMarker[]; height: number; colour: string }) {
  const marks = markers ?? [];
  const W = 600, H = Math.max(120, height - 34 - (marks.length ? 24 : 0)), L = 58, R = 14, T = 10, Bm = 28;
  const pts = series.flatMap(s => s.points);
  if (!pts.length) return null;
  let t0 = Math.min(...pts.map(p => p.t), ...marks.map(m => m.t)), t1 = Math.max(...pts.map(p => p.t), ...marks.map(m => m.t));
  if (t1 === t0) { t0 -= 3_600_000; t1 += 3_600_000; }
  const vals = [...pts.map(p => p.v), ...(band?.low != null ? [band.low] : []), ...(band?.high != null ? [band.high] : [])];
  let v0 = Math.min(...vals), v1 = Math.max(...vals);
  const pad = (v1 - v0) * 0.12 || Math.abs(v1) * 0.1 || 1;
  v0 -= pad; v1 += pad;
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - v0) / (v1 - v0)) * (H - T - Bm);
  const ticks = [0, 1, 2, 3].map(i => v0 + ((v1 - v0) * (i + 0.5)) / 4);
  const days = t1 - t0 > 2 * 86_400_000 ? [t0, (t0 + t1) / 2, t1] : [t0, t1];
  return (
    <div data-testid="slide-chart" style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <div style={{ fontWeight: 700, color: colour, fontSize: 18, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{heading}{unit ? <span style={{ color: '#667085', textTransform: 'none', fontWeight: 500 }}> ({unit})</span> : null}</div>
        {series.length > 1 && (
          <div style={{ display: 'flex', gap: 14, fontSize: 15, color: '#475467' }}>
            {series.map((s, i) => <span key={s.name}><span style={{ display: 'inline-block', width: 14, height: 4, background: SERIES_COLOURS[i % SERIES_COLOURS.length], marginRight: 6, verticalAlign: 'middle' }} />{s.name}</span>)}
          </div>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }} role="img" aria-label={`${heading ?? ''} graph`}>
        {band && (band.low != null || band.high != null) && (
          <rect x={L} width={W - L - R} y={y(Math.min(v1, band.high ?? v1))} height={Math.max(0, y(Math.max(v0, band.low ?? v0)) - y(Math.min(v1, band.high ?? v1)))} fill="#ecfdf3" />
        )}
        {ticks.map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#eaecf0" />
            <text x={L - 8} y={y(v) + 5} textAnchor="end" fontSize="14" fill="#667085">{tick(v)}</text>
          </g>
        ))}
        {days.map((t, i) => <text key={t} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'} fontSize="14" fill="#667085">{shortDay(t)}</text>)}
        {marks.map(m => <line key={`m${m.t}${m.label}`} data-testid="slide-chart-marker" x1={x(m.t)} x2={x(m.t)} y1={T} y2={H - Bm} stroke="#7c3aed" strokeWidth="2" strokeDasharray="4 5" />)}
        {series.map((s, i) => {
          const c = SERIES_COLOURS[i % SERIES_COLOURS.length];
          const last = s.points[s.points.length - 1];
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={c} strokeWidth="3" strokeLinejoin="round" points={s.points.map(p => `${x(p.t)},${y(p.v)}`).join(' ')} />
              {s.points.length <= 40 && s.points.map((p, j) => <circle key={j} cx={x(p.t)} cy={y(p.v)} r="4" fill={c} />)}
              {last && <text x={Math.min(x(last.t) + 6, W - R)} y={y(last.v) - 8} textAnchor={x(last.t) > W - 80 ? 'end' : 'start'} fontSize="15" fontWeight="700" fill={c}>{tick(last.v)}</text>}
            </g>
          );
        })}
      </svg>
      {marks.length > 0 && <div style={{ fontSize: 14, color: '#5b21b6', marginTop: 2 }}>Dotted line: {marks.map(m => `${m.label} (${shortDay(m.t)})`).join('; ')}</div>}
    </div>
  );
}

function Block({ b, colour, height = 260 }: { b: SlideBlock; colour: string; height?: number }) {
  const heading = 'heading' in b && b.heading
    ? <div style={{ fontWeight: 700, color: colour, fontSize: '0.85em', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>{b.heading}</div> : null;
  switch (b.kind) {
    case 'chart':
      return <ChartView heading={b.heading} unit={b.unit} series={b.series} band={b.band} markers={b.markers} height={height} colour={colour} />;
    case 'photos': {
      const cols = b.photos.length <= 2 ? b.photos.length : 3;
      const rows = Math.ceil(b.photos.length / cols);
      const imgH = Math.floor((height - rows * 30) / rows);
      return (
        <div>{heading}
          <div data-testid="slide-photos" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 16 }}>
            {b.photos.map((p, i) => (
              <figure key={i} style={{ margin: 0, minWidth: 0 }}>
                <img src={p.src} alt={p.caption || 'Clinical photograph'} style={{ width: '100%', height: imgH, objectFit: 'contain', background: '#f2f4f7', borderRadius: 8, display: 'block' }} />
                <figcaption style={{ fontSize: 15, color: '#475467', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      );
    }
    case 'callout': {
      const t = TONE[b.tone];
      return <div data-testid={`callout-${b.tone}`} style={{ background: t.bg, borderLeft: `10px solid ${t.border}`, color: t.text, padding: '18px 24px', borderRadius: 10, fontWeight: 600 }}>{b.text}</div>;
    }
    case 'bullets':
      return <div>{heading}<ul style={{ margin: 0, paddingLeft: 30, lineHeight: 1.35 }}>{b.items.map((x, i) => <li key={i} style={{ marginBottom: 8 }}>{x}</li>)}</ul></div>;
    case 'steps':
      return (
        <div>{heading}
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', lineHeight: 1.3 }}>
            {b.items.map((x, i) => (
              <li key={i} style={{ display: 'flex', gap: 14, marginBottom: 10, alignItems: 'flex-start' }}>
                <span style={{ flex: '0 0 auto', width: '1.6em', height: '1.6em', borderRadius: '50%', background: colour, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8em', fontWeight: 700 }}>{i + 1}</span>
                <span>{x}</span>
              </li>
            ))}
          </ol>
        </div>
      );
    case 'kv':
      return (
        <div>{heading}
          <table style={{ borderCollapse: 'collapse', width: '100%' }}><tbody>
            {b.rows.map(([k, v], i) => (
              <tr key={i} style={{ borderBottom: '1px solid #e4e7ec' }}>
                <td style={{ padding: '8px 16px 8px 0', color: '#475467', fontWeight: 600, whiteSpace: 'nowrap', verticalAlign: 'top', width: '30%' }}>{k}</td>
                <td style={{ padding: '8px 0' }}>{v}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      );
    case 'table':
      return (
        <div>{heading}
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.85em' }}>
            <thead><tr>{b.head.map(h => <th key={h} style={{ textAlign: 'left', background: colour, color: '#fff', padding: '10px 12px' }}>{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => (
              <tr key={i} style={{ background: i % 2 ? '#f9fafb' : '#fff', borderBottom: '1px solid #e4e7ec' }}>
                {r.map((c, j) => <td key={j} style={{ padding: '10px 12px', verticalAlign: 'top', fontWeight: j === 0 ? 600 : 400, color: c === 'ON HOLD' ? '#b42318' : undefined }}>{c}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      );
  }
}

export function SlideView({ slide, index, total, briefing }: { slide: Slide; index: number; total: number; briefing: Briefing }) {
  const colour = SECTION_COLOUR[slide.section];
  const isTitle = slide.section === 'title';
  return (
    <div data-testid="briefing-slide" data-slide-id={slide.id}
      style={{ width: STAGE_W, height: STAGE_H, background: '#fff', color: '#101828', fontFamily: 'Inter, "Segoe UI", Arial, sans-serif', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      {isTitle ? (
        <div style={{ background: `linear-gradient(135deg, ${colour}, #1570ef)`, color: '#fff', padding: '70px 80px 50px' }}>
          <div style={{ fontSize: 22, opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{briefing.audience === 'family' ? 'Briefing for the family' : briefingKind(briefing)}</div>
          <div style={{ fontSize: 60, fontWeight: 800, lineHeight: 1.1, marginTop: 14 }}>{briefing.patientName}</div>
          {slide.subtitle && <div style={{ fontSize: 26, marginTop: 12, opacity: 0.9 }}>{slide.subtitle}</div>}
        </div>
      ) : (
        <div style={{ background: colour, color: '#fff', padding: '26px 56px 22px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 24 }}>
          <div>
            <div style={{ fontSize: 16, opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{SECTION_LABEL[slide.section]}</div>
            <div style={{ fontSize: 38, fontWeight: 800, lineHeight: 1.15 }}>{slide.title}</div>
            {slide.subtitle && <div style={{ fontSize: 20, opacity: 0.9, marginTop: 4 }}>{slide.subtitle}</div>}
          </div>
          {slide.draft && <div data-testid="slide-draft" style={{ background: '#fffaeb', color: '#93370d', fontWeight: 700, fontSize: 16, padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap' }}>Draft wording: awaiting sign-off</div>}
        </div>
      )}
      <div style={{ flex: 1, padding: isTitle ? '36px 80px' : '30px 56px', fontSize: bodySize(slide.blocks), display: 'flex', flexDirection: 'column', gap: 22, overflow: 'hidden' }}>
        {slide.blocks.length > 1 && slide.blocks.every(b => b.kind === 'chart') ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px 36px' }}>
            {slide.blocks.map((b, i) => <Block key={i} b={b} colour={colour} height={slide.blocks.length > 2 ? 230 : 460} />)}
          </div>
        ) : slide.blocks.length === 2 && slide.blocks[1].kind === 'chart' ? (
          // Figures on the left, their graph on the right.
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 36, alignItems: 'start' }}>
            <Block b={slide.blocks[0]} colour={colour} />
            <Block b={slide.blocks[1]} colour={colour} height={400} />
          </div>
        ) : slide.blocks.map((b, i) => (
          <Block key={i} b={b} colour={colour}
            height={b.kind === 'photos' ? (slide.blocks.length > 1 ? 300 : slide.subtitle ? 400 : 440) : b.kind === 'chart' ? (slide.blocks.length > 1 ? 250 : 440) : undefined} />
        ))}
      </div>
      <div style={{ borderTop: '1px solid #e4e7ec', padding: '10px 56px', display: 'flex', justifyContent: 'space-between', fontSize: 15, color: '#667085' }}>
        <span>{briefing.patientName} · {briefing.where} · Confidential</span>
        <span>{index + 1} / {total}</span>
      </div>
    </div>
  );
}
