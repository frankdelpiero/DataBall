/** Componentes reutilizables de la vista de partido. */
import type { MarketLine, Prediction, TeamSplit } from '../types';
import { baseRate, beatsLeague, recommend, type Recommendation } from '../model/recommend';
import { h, nextId, type Child } from './dom';
import { hit, line, num2, pct } from './format';
import { shirtSvg } from './kits';

/** Un solo color para los datos; el amarillo se reserva para las tarjetas amarillas. */
export type Tint = 'dato' | 'amarillas';

/** Bloque de contenido: título y cuerpo, separado del anterior por una línea. */
export function block(title: string, ...children: (Child | Child[])[]): HTMLElement {
  return h('section', { class: 'block' }, h('h3', { class: 'block__title' }, title), ...children);
}

/** Fila con etiqueta, barra y porcentaje. */
export function probRow(label: string, p: number, tint: Tint = 'dato'): HTMLElement {
  const width = Math.max(0, Math.min(1, p)) * 100;
  return h(
    'div',
    { class: `prob is-${tint}` },
    h('span', { class: 'prob__label' }, label),
    h(
      'div',
      { class: 'prob__track', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(width), 'aria-label': `${label}: ${pct(p)}` },
      h('div', { class: 'prob__fill', style: `width:${width.toFixed(1)}%` }),
    ),
    h('span', { class: 'prob__value' }, pct(p)),
  );
}

export function statTile(label: string, value: string): HTMLElement {
  return h('div', { class: 'figure' }, h('dt', null, label), h('dd', null, value));
}

/** Cifras sueltas en línea: etiqueta pequeña y número grande. */
export function figures(items: [string, string][]): HTMLElement {
  return h('dl', { class: 'figures' }, items.map(([l, v]) => statTile(l, v)));
}

/** Camiseta con los colores del equipo (sustituye al escudo). */
export function crest(team: string, size: 'md' | 'sm' | 'xs' = 'md'): HTMLElement {
  const el = h('span', { class: `shirt shirt--${size}`, 'aria-hidden': 'true' });
  el.append(shirtSvg(team));
  return el;
}

/** Marcador: equipos, dos cifras y el rótulo que dice qué son. En móvil, un equipo por fila. */
export function board(o: {
  home: string;
  away: string;
  homeOrigin?: string | null;
  awayOrigin?: string | null;
  values: [string, string];
  label: string;
}): HTMLElement {
  const team = (side: 'home' | 'away', name: string, origin?: string | null) =>
    h(
      'div',
      { class: `board__team board__team--${side}` },
      crest(name),
      h('span', { class: 'board__name' }, name, origin ? h('small', null, origin) : null),
    );
  return h(
    'div',
    { class: 'board' },
    h('p', { class: 'board__label' }, o.label),
    team('home', o.home, o.homeOrigin),
    h('b', { class: 'board__value board__value--home' }, o.values[0]),
    h('span', { class: 'board__dash', 'aria-hidden': 'true' }, '–'),
    h('b', { class: 'board__value board__value--away' }, o.values[1]),
    team('away', o.away, o.awayOrigin),
  );
}

/** Tabla de histórico: local en casa / visitante fuera. */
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
        h('tr', null, h('th', { scope: 'col' }, 'Superan la línea'), h('th', { scope: 'col' }, `${home} en casa`), h('th', { scope: 'col' }, `${away} fuera`)),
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

/** Filas «Más de» y «Menos de» de una línea; la más probable va primero. */
export function sideRows(m: MarketLine, unit: string, tint: Tint): HTMLElement[] {
  const over = probRow(`Más de ${line(m.line)} ${unit}`, m.pOver, tint);
  const under = probRow(`Menos de ${line(m.line)} ${unit}`, 1 - m.pOver, tint);
  return m.pOver >= 0.5 ? [over, under] : [under, over];
}

/** Lado más probable de una línea. */
export function likelySide(m: MarketLine): { label: 'Más de' | 'Menos de'; p: number } {
  return m.pOver >= 0.5 ? { label: 'Más de', p: m.pOver } : { label: 'Menos de', p: 1 - m.pOver };
}

/**
 * «Línea destacada» de un mercado (mismo criterio que la skill: «más de» en la línea más alta
 * con P ≥ umbral o «menos de» en la más baja con P ≥ umbral; gana el lado más probable).
 */
export function highlightedLine(lines: MarketLine[], unit: string, threshold: number, tint: Tint, allowed: readonly number[], league: readonly { line: number; rate: number }[] | null): HTMLElement {
  const usable = lines.filter((l) => allowed.includes(l.line));
  const r: Recommendation | null = recommend(usable, threshold);
  const th = pct(threshold);
  if (!r) {
    // Línea más equilibrada para mostrar dónde está la incertidumbre.
    const bal = [...usable].sort((a, b) => Math.abs(a.pOver - 0.5) - Math.abs(b.pOver - 0.5))[0];
    return block(
      'Sin línea destacada',
      h(
        'p',
        { class: 'hint' },
        `Ninguna línea de ${unit} llega al ${th}.`,
        bal ? ` La más igualada es ${line(bal.line)}: más de, ${pct(bal.pOver)}; menos de, ${pct(1 - bal.pOver)}.` : '',
      ),
    );
  }
  const over = r.side === 'over';
  // El otro lado, si también llega al umbral (se menciona como alternativa).
  const sorted = [...usable].sort((a, b) => a.line - b.line);
  const other = over ? sorted.find((l) => 1 - l.pOver >= threshold) : [...sorted].reverse().find((l) => l.pOver >= threshold);
  const fails = Math.max(1, Math.round((1 - r.prob) * 10));
  const base = baseRate(r, league);
  return h(
    'section',
    { class: `block lead is-${tint}` },
    h('h3', { class: 'block__title' }, 'Línea destacada'),
    h('p', { class: 'lead__value' }, h('b', null, pct(r.prob)), h('span', null, `${over ? 'Más de' : 'Menos de'} ${line(r.line)} ${unit}`)),
    base === null
      ? null
      : h(
          'p',
          { class: 'lead__base' },
          `En la liga pasa el ${pct(base)} de las veces. `,
          h('b', null, beatsLeague(r, base) ? 'El modelo ve este partido por encima de lo normal.' : 'El modelo apenas se separa de lo normal.'),
        ),
    h(
      'p',
      { class: 'hint' },
      over ? `Se cumple con ${Math.ceil(r.line)} o más. ` : `Se cumple con ${Math.floor(r.line)} o menos. `,
      `Es la línea más ${over ? 'alta' : 'baja'} que llega al ${th}.`,
      other ? ` También llega «${over ? 'menos' : 'más'} de ${line(other.line)}» (${pct(over ? 1 - other.pOver : other.pOver)}).` : '',
      ` Un ${pct(r.prob)} falla ${fails} de cada 10 veces.`,
    ),
  );
}

/** Tabla con todas las líneas de un mercado. */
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
        h('tr', null, ['Línea', 'Más de', 'Menos de', `La supera ${home} en casa`, `La supera ${away} fuera`].map((t) => h('th', { scope: 'col' }, t))),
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
    lines.map((l) => h('option', { value: String(l), selected: l === value }, line(l))),
  );
  sel.addEventListener('change', () => onChange(Number(sel.value)));
  return h('div', { class: 'field field--inline' }, h('label', { for: id }, label), sel);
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
    h('th', { scope: 'row' }, s.team, context ? h('small', null, context) : null),
    h('td', null, String(pj)),
    h('td', null, `${s.wins}-${s.draws}-${s.losses}`),
    h('td', null, pj ? num2(s.avgGoalsFor) : '—'),
    h('td', null, pj ? num2(s.avgGoalsAgainst) : '—'),
    h('td', null, s.avgCornersFor !== null ? num2(s.avgCornersFor) : perGame(s.cornersFor, pj)),
    h('td', null, s.avgCornersAgainst !== null ? num2(s.avgCornersAgainst) : perGame(s.cornersAgainst, pj)),
    h('td', null, s.avgYellowFor !== null ? num2(s.avgYellowFor) : perGame(s.yellowFor, pj)),
  );
}

/** Medias por partido de los dos equipos, en su campo o en general. */
export function splitsSection(pred: Prediction, mode: SplitMode, onMode: (m: SplitMode) => void): HTMLElement {
  const btn = (m: SplitMode, text: string) =>
    h('button', { type: 'button', 'aria-pressed': m === mode ? 'true' : 'false', onclick: () => m !== mode && onMode(m) }, text);
  const [a, b] =
    mode === 'venue'
      ? [splitRow(pred.splits.homeAtHome, 'en casa'), splitRow(pred.splits.awayAway, 'fuera')]
      : [splitRow(pred.splits.homeAll, ''), splitRow(pred.splits.awayAll, '')];

  return h(
    'section',
    { class: 'block' },
    h(
      'div',
      { class: 'block__head' },
      h('h3', { class: 'block__title' }, 'Medias por partido'),
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Partidos que cuentan' }, btn('venue', 'En casa y fuera'), btn('all', 'Todos')),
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
            ['Equipo', 'Partidos', 'G\u2060-\u2060E\u2060-\u2060P', 'Goles', 'Encajados', 'Córners', 'Córners en contra', 'Amarillas'].map((t) => h('th', { scope: 'col' }, t)),
          ),
        ),
        h('tbody', null, a, b),
      ),
    ),
    h('p', { class: 'hint' }, 'Temporada en curso, o la última que disputó el equipo. G-E-P: ganados, empatados y perdidos.'),
  );
}
