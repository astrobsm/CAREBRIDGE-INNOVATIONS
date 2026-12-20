/** One briefing slide drawn on a fixed 1280 × 720 stage (the viewer scales it). */
import type { Briefing, BriefingSection, Slide, SlideBlock } from '../types';
import { SECTION_LABEL } from '../types';

export const STAGE_W = 1280;
export const STAGE_H = 720;

/** Band colour per section (so the team can tell where they are at a glance). */
const SECTION_COLOUR: Record<BriefingSection, string> = {
  title: '#0f3d5e', glance: '#0f3d5e', safety: '#b42318', diagnosis: '#1d4ed8', problems: '#7c3aed', aims: '#047857',
  team: '#0e7490', medicines: '#9333ea', drug_info: '#9333ea', investigations: '#b45309', monitoring: '#0369a1',
  wounds: '#be123c', feeding: '#15803d', tasks: '#0f766e', physio: '#4d7c0f', procedures: '#334155',
  escalation: '#b42318', summary: '#0f3d5e',
};

const TONE: Record<string, { bg: string; border: string; text: string }> = {
  danger: { bg: '#fef3f2', border: '#d92d20', text: '#7a271a' },
  warn: { bg: '#fffaeb', border: '#dc6803', text: '#7a2e0e' },
  info: { bg: '#eff8ff', border: '#1570ef', text: '#194185' },
  ok: { bg: '#ecfdf3', border: '#039855', text: '#054f31' },
};

/** Fewer words, bigger type: the font shrinks only when a slide is full. */
function bodySize(blocks: SlideBlock[]): number {
  const chars = blocks.reduce((n, b) => n + (b.kind === 'bullets' || b.kind === 'steps' ? b.items.join(' ').length
    : b.kind === 'kv' ? b.rows.map(r => r.join(' ')).join(' ').length
      : b.kind === 'table' ? b.rows.flat().join(' ').length + b.head.join(' ').length : b.text.length), 0);
  return chars > 1100 ? 19 : chars > 800 ? 21 : chars > 500 ? 24 : 27;
}

function Block({ b, colour }: { b: SlideBlock; colour: string }) {
  const heading = 'heading' in b && b.heading
    ? <div style={{ fontWeight: 700, color: colour, fontSize: '0.85em', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>{b.heading}</div> : null;
  switch (b.kind) {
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
          <div style={{ fontSize: 22, opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{briefing.setting === 'home_care' ? 'Home care team briefing' : 'Ward team briefing'}</div>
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
        {slide.blocks.map((b, i) => <Block key={i} b={b} colour={colour} />)}
      </div>
      <div style={{ borderTop: '1px solid #e4e7ec', padding: '10px 56px', display: 'flex', justifyContent: 'space-between', fontSize: 15, color: '#667085' }}>
        <span>{briefing.patientName} · {briefing.where} · Confidential</span>
        <span>{index + 1} / {total}</span>
      </div>
    </div>
  );
}
