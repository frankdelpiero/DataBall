/** Componentes reutilizables de la vista de partido. */
import type { MarketLine, Prediction, TeamSplit } from '../types';
import { recommend, type Recommendation } from '../model/recommend';
import { h, nextId } from './dom';
import { hit, level, line, num2, pct } from './format';
import { shirtSvg } from './kits';

export type Market = 'goals' | 'corners' | 'cards' | 'violet' | 'neutral';

/** Clase CSS que fija las variables de color del mercado (--m, --m2…). */
export function marketClass(m: Market): string {
  return `m-${m}`;
}

/** Fila con barra de probabilidad (degradado del mercado) + porcentaje. */
export function probRow(label: string, p: number, opts: { market?: Market } = {}): HTMLElement {
  const width = Math.max(0, Math.min(1, p)) * 100;
  return h(
    'div',
    { class: `prob lvl-${level(p)}${opts.market ? ` ${marketClass(opts.market)}` : ''}` },
    h('span', { class: 'prob__label' }, label),
    h('span', { class: 'prob__value' }, pct(p)),
    h(
      'div',
      { class: 'prob__track', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(width), 'aria-label': `${label}: ${pct(p)}` },
      h('div', { class: 'prob__fill', style: `width:${width.toFixed(1)}%` }),
    ),
  );
}

export function statTile(label: string, value: string, sub?: string, opts: { total?: boolean } = {}): HTMLElement {
  return h(
    'div',
    { class: opts.total ? 'stat-tile stat-tile--total' : 'stat-tile' },
    h('div', { class: 'stat-tile__label' }, label),
    h('div', { class: 'stat-tile__value' }, value),
    sub ? h('div', { class: 'stat-tile__label' }, sub) : null,
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Indicador circular (anillo SVG) con animación de llenado (CSS, respeta reduced-motion). */
export function ringCard(label: string, p: number | null, market: Market, sub?: string): HTMLElement {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = p === null || !Number.isFinite(p) ? 0 : Math.max(0, Math.min(1, p));
  const gid = nextId('ring-grad');
  const svg = svgEl('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svgEl('defs', {});
  const grad = svgEl('linearGradient', { id: gid, x1: '0', y1: '0', x2: '1', y2: '1' });
  grad.append(svgEl('stop', { offset: '0%', class: 'ring__stop1' }), svgEl('stop', { offset: '100%', class: 'ring__stop2' }));
  defs.append(grad);
  const track = svgEl('circle', { cx: '50', cy: '50', r: String(r), class: 'ring__track', 'stroke-width': '9' });
  const val = svgEl('circle', {
    cx: '50',
    cy: '50',
    r: String(r),
    class: 'ring__val',
    'stroke-width': '9',
    stroke: `url(#${gid})`,
    transform: 'rotate(-90 50 50)',
    'stroke-dasharray': c.toFixed(2),
    'stroke-dashoffset': (c * (1 - v)).toFixed(2),
    style: `--ring-c:${c.toFixed(2)}`,
  });
  svg.append(defs, track);
  if (p !== null) svg.append(val);
  return h(
    'section',
    { class: `card ring-card ${marketClass(market)}`, role: 'img', 'aria-label': `${label}: ${p === null ? 'sin datos' : pct(p)}` },
    h('div', { class: 'ring' }, svg, h('span', { class: 'ring__center' }, p === null ? '—' : pct(p))),
    h('div', { class: 'ring__label' }, label),
    sub ? h('div', { class: 'ring__sub' }, sub) : null,
  );
}

/* ------------------------------- Escudos ------------------------------- */

export { teamColor } from './kits';

/** Camiseta con los colores del equipo (sustituye al escudo). */
export function crest(team: string, size: 'md' | 'sm' | 'xs' = 'md'): HTMLElement {
  const el = h('span', { class: `shirt shirt--${size}`, title: team, 'aria-hidden': 'true' });
  el.append(shirtSvg(team));
  return el;
}

/** Tabla de histórico estilo AdamChoi: local en casa / visitante fuera. */
export function historyTable(m: MarketLine, home: string, away: string, caption: string): HTMLElement {
  const rows: [string, 'last5' | 'last10' | 'season'][] = [
    ['Últimos 5', 'last5'],
    ['Últimos 10', 'last10'],
    ['Temporada', 'season'],
  ];
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'table' },
      h('caption', { class: 'sr-only' }, caption),
      h(
        'thead',
        null,
        h('tr', null, h('th', { scope: 'col', title: 'Partidos que superaron la línea' }, 'Superan la línea'), h('th', { scope: 'col' }, `${home} en casa`), h('th', { scope: 'col' }, `${away} fuera`)),
      ),
      h(
        'tbody',
        null,
        rows.map(([label, key]) =>
          h('tr', null, h('th', { scope: 'row' }, label), h('td', null, hit(m.homeHistory[key])), h('td', null, hit(m.awayHistory[key]))),
        ),
      ),
    ),
  );
}

/** Tarjeta completa de un mercado Over: probabilidad y tabla histórica. */
export function marketCard(title: string, m: MarketLine, pred: Prediction, market: Market = 'goals', unit = ''): HTMLElement {
  return h(
    'div',
    { class: `card stack ${marketClass(market)}` },
    h('h3', { class: 'card__title', style: 'margin:0' }, title),
    ...sideRows(m, unit, market),
    historyTable(m, pred.home, pred.away, title.startsWith('Histórico') ? title : `Histórico ${title}`),
  );
}

/** Filas «Más de» y «Menos de» de una línea; la más probable va primero. */
export function sideRows(m: MarketLine, unit: string, market: Market): HTMLElement[] {
  const u = unit ? ` ${unit}` : '';
  const over = probRow(`Más de ${line(m.line)}${u}`, m.pOver, { market });
  const under = probRow(`Menos de ${line(m.line)}${u}`, 1 - m.pOver, { market });
  return m.pOver >= 0.5 ? [over, under] : [under, over];
}

/** Lado más probable de una línea: Over si P(más de) ≥ 50 %, si no Under. */
export function likelySide(m: MarketLine): { label: 'Más de' | 'Menos de'; p: number } {
  return m.pOver >= 0.5 ? { label: 'Más de', p: m.pOver } : { label: 'Menos de', p: 1 - m.pOver };
}

/**
 * Tarjeta «Recomendación» de un mercado (mismo criterio que la skill: Over en la línea más
 * alta con P ≥ umbral o Under en la más baja con P(menos de) ≥ umbral; gana el más probable).
 */
export function recommendationCard(
  lines: MarketLine[],
  unit: string,
  threshold: number,
  market: Market,
  allowed: readonly number[],
): HTMLElement {
  const usable = lines.filter((l) => allowed.includes(l.line));
  const r: Recommendation | null = recommend(usable, threshold);
  const th = Math.round(threshold * 100);
  if (!r) {
    // Línea más equilibrada para mostrar dónde está la incertidumbre.
    const bal = [...usable].sort((a, b) => Math.abs(a.pOver - 0.5) - Math.abs(b.pOver - 0.5))[0];
    return h(
      'section',
      { class: `card reco reco--none ${marketClass(market)}`, 'aria-label': `Recomendación de ${unit}` },
      h('div', { class: 'reco__head' }, h('h3', { class: 'card__title', style: 'margin:0' }, 'Recomendación'), h('span', { class: 'badge badge--neutral' }, 'Sin recomendación clara')),
      h(
        'p',
        { class: 'reco__text' },
        `Ningún lado llega al ${th} %.`,
        bal ? ` Línea más equilibrada: ${line(bal.line)} ${unit} (más de ${pct(bal.pOver)} · menos de ${pct(1 - bal.pOver)}).` : '',
      ),
    );
  }
  const side = r.side === 'over' ? 'Más de' : 'Menos de';
  // El otro lado, si también llega al umbral (se menciona como alternativa).
  const sorted = [...usable].sort((a, b) => a.line - b.line);
  const otherLine =
    r.side === 'over' ? sorted.find((l) => 1 - l.pOver >= threshold) : [...sorted].reverse().find((l) => l.pOver >= threshold);
  const other = otherLine
    ? { side: r.side === 'over' ? 'under' : 'over', line: otherLine.line, prob: r.side === 'over' ? 1 - otherLine.pOver : otherLine.pOver }
    : null;
  return h(
    'section',
    { class: `card reco ${marketClass(market)}`, 'aria-label': `Recomendación de ${unit}` },
    h('div', { class: 'reco__head' }, h('h3', { class: 'card__title', style: 'margin:0' }, 'Recomendación'), h('span', { class: `badge ${r.side === 'over' ? 'badge--alta' : 'badge--comp'}` }, r.side === 'over' ? 'Over' : 'Under')),
    probRow(`${side} ${line(r.line)} ${unit}`, r.prob, { market }),
    h(
      'p',
      { class: 'reco__text muted small' },
      r.side === 'over'
        ? `Línea más alta con al menos un ${th} % de que se supere: gana con ${Math.ceil(r.line)} o más.`
        : `Línea más baja con al menos un ${th} % de que no se llegue: ${side.toLowerCase()} ${line(r.line)} ${unit} gana si hay ${Math.floor(r.line)} o menos.`,
      other ? ` También cumple: ${other.side === 'over' ? 'más de' : 'menos de'} ${line(other.line)} (${pct(other.prob)}).` : '',
      ` Recuerda: un ${pct(r.prob)} falla aproximadamente ${Math.max(1, Math.round((1 - r.prob) * 10))} de cada 10 veces.`,
    ),
  );
}

/** Mini tabla con todas las líneas de un mercado. */
export function linesTable(lines: MarketLine[], unit: string, selected: number, home: string, away: string): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'table' },
      h('caption', { class: 'sr-only' }, `Todas las líneas de ${unit}`),
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, 'Línea'),
          h('th', { scope: 'col' }, 'Más de'),
          h('th', { scope: 'col' }, 'Menos de'),
          h('th', { scope: 'col', title: `${home} en casa, temporada` }, 'Local casa'),
          h('th', { scope: 'col', title: `${away} fuera, temporada` }, 'Visit. fuera'),
        ),
      ),
      h(
        'tbody',
        null,
        lines.map((m) =>
          h(
            'tr',
            { class: m.line === selected ? 'is-selected' : '' },
            h('th', { scope: 'row' }, line(m.line)),
            h('td', { class: m.pOver >= 0.5 ? 'is-likely' : '' }, pct(m.pOver)),
            h('td', { class: m.pOver < 0.5 ? 'is-likely' : '' }, pct(1 - m.pOver)),
            h('td', null, hit(m.homeHistory.season)),
            h('td', null, hit(m.awayHistory.season)),
          ),
        ),
      ),
    ),
  );
}

/** Desplegable de línea (córners / tarjetas). */
export function lineSelect(label: string, lines: readonly number[], value: number, onChange: (l: number) => void): HTMLElement {
  const id = nextId('line');
  const sel = h(
    'select',
    { id, class: 'select' },
    lines.map((l) => h('option', { value: String(l), selected: l === value }, `Línea ${line(l)}`)),
  );
  sel.addEventListener('change', () => onChange(Number(sel.value)));
  return h('div', { class: 'field' }, h('label', { for: id }, label), sel);
}

export type SplitMode = 'venue' | 'all';

function perGame(total: number | null, played: number): string {
  return total === null || played === 0 ? '—' : num2(total / played);
}

function splitRow(s: TeamSplit, context: string): HTMLElement {
  const pj = s.played;
  return h(
    'tr',
    null,
    h('th', { scope: 'row' }, `${s.team} `, h('span', { class: 'muted small' }, `(${context})`)),
    h('td', null, String(pj)),
    h('td', null, `${s.wins}-${s.draws}-${s.losses}`),
    h('td', null, pj ? num2(s.avgGoalsFor) : '—'),
    h('td', null, pj ? num2(s.avgGoalsAgainst) : '—'),
    h('td', null, s.avgCornersFor !== null ? num2(s.avgCornersFor) : perGame(s.cornersFor, pj)),
    h('td', null, s.avgCornersAgainst !== null ? num2(s.avgCornersAgainst) : perGame(s.cornersAgainst, pj)),
    h('td', null, s.avgYellowFor !== null ? num2(s.avgYellowFor) : perGame(s.yellowFor, pj)),
  );
}

/** Sección de splits con conmutador "Local en casa / Visitante fuera" vs "General". */
export function splitsSection(pred: Prediction, mode: SplitMode, onMode: (m: SplitMode) => void): HTMLElement {
  const titleId = nextId('splits');
  const btn = (m: SplitMode, text: string) =>
    h('button', { type: 'button', 'aria-pressed': m === mode ? 'true' : 'false', onclick: () => m !== mode && onMode(m) }, text);
  const [a, b] =
    mode === 'venue'
      ? [splitRow(pred.splits.homeAtHome, 'en casa'), splitRow(pred.splits.awayAway, 'fuera')]
      : [splitRow(pred.splits.homeAll, 'general'), splitRow(pred.splits.awayAll, 'general')];

  return h(
    'section',
    { class: 'card', 'aria-labelledby': titleId },
    h(
      'div',
      { class: 'splits-head' },
      h('h3', { class: 'card__title', id: titleId, style: 'margin:0' }, 'Rendimiento por contexto'),
      h(
        'div',
        { class: 'segmented', role: 'group', 'aria-label': 'Contexto de las estadísticas' },
        btn('venue', 'Local en casa / Visitante fuera'),
        btn('all', 'General'),
      ),
    ),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Estadísticas por partido de ambos equipos en la temporada'),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col' }, 'Equipo'),
            h('th', { scope: 'col', title: 'Partidos jugados' }, 'PJ'),
            h('th', { scope: 'col', title: 'Ganados-Empatados-Perdidos' }, 'G-E-P'),
            h('th', { scope: 'col', title: 'Goles a favor por partido' }, 'GF/p'),
            h('th', { scope: 'col', title: 'Goles en contra por partido' }, 'GC/p'),
            h('th', { scope: 'col', title: 'Córners a favor por partido' }, 'Cór. F/p'),
            h('th', { scope: 'col', title: 'Córners en contra por partido' }, 'Cór. C/p'),
            h('th', { scope: 'col', title: 'Amarillas propias por partido' }, 'Amar./p'),
          ),
        ),
        h('tbody', null, a, b),
      ),
    ),
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Temporada en curso (o la última disputada por el equipo). PJ: partidos jugados; G-E-P: ganados, empatados, perdidos.'),
  );
}
