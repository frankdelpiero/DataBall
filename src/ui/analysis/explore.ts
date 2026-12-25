/** Explorar: dispersión con ejes a elegir, ranking y tabla de una sección, por equipos o jugadores. */
import {
  HEADLINES,
  MOST_WANTED,
  SECTIONS,
  hasData,
  inSection,
  mean,
  valueOf,
  type Level,
  type Metric,
  type SectionKey,
} from '../../analysis/metrics';
import { fmt, ranking, scatter, type Tone } from '../charts';
import { crest } from '../components';
import { clearMatchColors, teamPaint } from '../teamColors';
import { h } from '../dom';
import {
  axisOf,
  block,
  catalogOf,
  fitsSection,
  labelOf,
  metricOptions,
  per90Picker,
  readingsFor,
  sectionPicker,
  segmented,
  selectField,
  settle,
  textOf,
  tipOf,
  type AxisChoice,
  type LoadedLeague,
  type Row,
} from './shared';

export interface ExploreState extends AxisChoice {
  level: Level;
  section: SectionKey;
  per90: boolean;
  team: string;
  position: string;
  /** % mínimo de los minutos posibles. */
  minutes: number;
  highlight: string;
  sort: string;
  asc: boolean;
}
export const defaultExplore = (): ExploreState => ({
  level: 'teams',
  section: 'ofensiva',
  per90: true,
  x: 'tir',
  y: 'ptp',
  rank: 'gf',
  team: '',
  position: '',
  minutes: 30,
  highlight: '',
  sort: '',
  asc: false,
});

const POSITIONS: [string, string][] = [
  ['', 'Todas'],
  ['POR', 'Porteros'],
  ['DEF', 'Defensas'],
  ['CEN', 'Centrocampistas'],
  ['DEL', 'Delanteros'],
];
const MAX_ROWS = 150;
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, 'es');

function pickRows(leagues: LoadedLeague[], st: ExploreState): Row[] {
  if (st.level === 'teams') return leagues.flatMap((l) => l.teams);
  return leagues.flatMap((l) => {
    const floor = (Math.max(...l.teams.map((t) => t.n90)) * 90 * st.minutes) / 100;
    const byPosition = st.position && st.section !== 'porteros';
    return l.players.filter(
      (p) =>
        p.minutes >= floor &&
        (!st.team || p.team === st.team) &&
        (byPosition ? p.position === st.position : fitsSection(p, st.section)),
    );
  });
}

/** Ordena por una métrica; `least` pone primero los valores más bajos. */
function sortBy(rows: Row[], m: Metric, per90: boolean, least: boolean): Row[] {
  return rows
    .filter((o) => valueOf(o, m, per90) !== null)
    .sort((a, b) => ((valueOf(b, m, per90) ?? 0) - (valueOf(a, m, per90) ?? 0)) * (least ? -1 : 1));
}

export function exploreView(leagues: LoadedLeague[], st: ExploreState, set: (change: Partial<ExploreState>) => void): HTMLElement[] {
  clearMatchColors();
  const players = st.level === 'players';
  const several = leagues.length > 1;
  const c = catalogOf(st.level);
  const rows = pickRows(leagues, st);
  settle(st, st.level, st.section, rows);
  const [mx, my, mr] = [c[st.x], c[st.y], c[st.rank]];
  const readings = readingsFor(st.level, st.section, rows);
  const reading = readings.find((r) => r.x === st.x && r.y === st.y);
  const goTo = (level: Level, section: SectionKey) => {
    const next = { ...st, level, section, highlight: '', sort: '', asc: false };
    settle(next, level, section, pickRows(leagues, next), true);
    set(next);
  };
  const sub = (o: Row) => (players ? o.team : several ? o.league.info.name : null);
  const tone = (o: Row): Tone => (o.id === st.highlight ? 'hl' : 'a');
  const options = metricOptions(st.level, st.section, rows);

  const sorted = sortBy(rows, mr, st.per90, !!mr.lowerBetter);
  let top = sorted.slice(0, players ? 20 : 24);
  const picked = sorted.find((o) => o.id === st.highlight);
  if (picked && !top.includes(picked)) top = [...top.slice(0, -1), picked];

  const playerFilters = players
    ? [
        h(
          'div',
          { class: 'an-filters' },
          several
            ? null
            : selectField(
                'Equipo',
                [['', 'Todos'], ...[...leagues[0].teams].sort(byName).map((t): [string, string] => [t.name, t.name])],
                st.team,
                (team) => set({ team }),
              ),
          st.section === 'porteros' ? null : selectField('Posición', POSITIONS, st.position, (position) => set({ position })),
          selectField(
            'Minutos mínimos',
            [['0', 'Sin mínimo'], ...[15, 30, 50, 75].map((n): [string, string] => [String(n), `${n} % de los posibles`])],
            String(st.minutes),
            (v) => set({ minutes: Number(v) }),
          ),
        ),
      ]
    : [];
  const hints = [...new Set([mx, my])].filter((m) => m.hint).map((m) => `${m.label}: ${m.hint}`);

  return [
    h(
      'div',
      { class: 'an-filters' },
      segmented('Qué analizar', { teams: 'Equipos', players: 'Jugadores' }, st.level, (v) => goTo(v, st.section)),
      sectionPicker(st.section, (s) => goTo(st.level, s)),
      per90Picker(st.per90, (per90) => set({ per90 })),
    ),
    ...playerFilters,
    headlines(rows, st),
    block(
      reading?.title ?? `${my.label} frente a ${mx.label}`,
      'Las líneas discontinuas son la media.',
      h(
        'div',
        { class: 'chips', role: 'group', 'aria-label': 'Lecturas preparadas' },
        readings.map((r) =>
          h(
            'button',
            { type: 'button', class: 'chip', 'aria-pressed': r === reading ? 'true' : 'false', onclick: () => set({ x: r.x, y: r.y }) },
            r.title,
          ),
        ),
      ),
      h(
        'div',
        { class: 'an-filters' },
        selectField('Eje horizontal (X)', options, st.x, (x) => set({ x })),
        selectField('Eje vertical (Y)', options, st.y, (y) => set({ y })),
        selectField(
          'Destacar',
          [
            ['', 'Ninguno'],
            ...[...rows].sort(byName).map((o): [string, string] => [o.id, players ? `${o.name} (${o.team})` : o.name]),
          ],
          st.highlight,
          (highlight) => set({ highlight }),
        ),
      ),
      scatter({
        rows,
        x: axisOf(mx, st.per90),
        y: axisOf(my, st.per90),
        name: (o) => o.name,
        tone,
        color: (o) => teamPaint(o.team),
        tip: tipOf([mx, my], st.per90),
        zones: reading?.zones,
        labels: players ? 16 : 24,
        onPick: (o) => set({ highlight: o.id === st.highlight ? '' : o.id }),
      }),
      hints.length ? h('p', { class: 'hint' }, hints.join(' ')) : null,
    ),
    block(
      'Clasificación por métrica',
      mr.lowerBetter ? 'Arriba, los valores más bajos.' : 'Arriba, los valores más altos.',
      h('div', { class: 'an-filters' }, selectField('Métrica', options, st.rank, (rank) => set({ rank }))),
      ranking({
        rows: top,
        value: (o) => valueOf(o, mr, st.per90) ?? 0,
        decimals: axisOf(mr, st.per90).decimals,
        name: (o) => o.name,
        sub,
        icon: (o) => crest(o.team, 'xs'),
        tone,
        color: (o) => teamPaint(o.team),
        tip: tipOf([mr, mx, my], st.per90),
        mean: mean(sorted.map((o) => valueOf(o, mr, st.per90))),
      }),
    ),
    table(rows, st, sub, set),
  ];
}

/** Quién encabeza las métricas clave de la sección, en una lista. */
function headlines(rows: Row[], st: ExploreState): HTMLElement {
  const items = HEADLINES[st.level][st.section].flatMap((k) => {
    const m = catalogOf(st.level)[k];
    const least = !!m.lowerBetter && !MOST_WANTED.has(k);
    const sorted = sortBy(rows, m, st.per90, least);
    if (!sorted.length) return [];
    const label = labelOf(m, st.per90);
    const avg = fmt(mean(sorted.map((o) => valueOf(o, m, st.per90))), axisOf(m, st.per90).decimals);
    return [
      h(
        'tr',
        null,
        h('th', { scope: 'row' }, `${least ? 'Menos' : 'Más'} ${/^(x|%)/.test(label) ? label : label[0].toLowerCase() + label.slice(1)}`),
        h('td', { class: 'is-name' }, sorted[0].name),
        h('td', { class: 'is-likely' }, textOf(sorted[0], m, st.per90)),
        h('td', null, avg),
      ),
    ];
  });
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'table table--leaders' },
      h('thead', null, h('tr', null, ['Quién lidera', st.level === 'players' ? 'Jugador' : 'Equipo', 'Valor', 'Media'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', null, items),
    ),
  );
}

function table(rows: Row[], st: ExploreState, sub: (o: Row) => string | null, set: (c: Partial<ExploreState>) => void): HTMLElement {
  const c = catalogOf(st.level);
  const metrics = inSection(c, st.section).filter((m) => hasData(m, rows));
  const by: Metric = metrics.find((m) => m.key === st.sort) ?? c[st.rank];
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [valueOf(a, by, st.per90), valueOf(b, by, st.per90)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return st.asc ? x - y : y - x;
  });
  const more = sorted.length > MAX_ROWS ? ` Se muestran los ${MAX_ROWS} primeros de ${sorted.length}.` : '';
  const players = st.level === 'players';
  const head = metrics.map((m) =>
    h(
      'th',
      { scope: 'col', 'aria-sort': m === by ? (st.asc ? 'ascending' : 'descending') : null },
      h('button', { type: 'button', title: m.hint, onclick: () => set({ sort: m.key, asc: m === by ? !st.asc : false }) }, m.label),
    ),
  );
  const body = sorted.slice(0, MAX_ROWS).map((o) =>
    h(
      'tr',
      null,
      h('th', { scope: 'row' }, o.name, sub(o) ? h('small', null, sub(o)) : null),
      h('td', null, fmt(players ? o.minutes : o.n90)),
      metrics.map((m) => h('td', null, fmt(valueOf(o, m, st.per90), axisOf(m, st.per90).decimals))),
    ),
  );
  return block(
    `Todos los datos: ${SECTIONS[st.section].toLowerCase()}`,
    `Pulsa una columna para ordenar.${more}`,
    h(
      'div',
      { class: 'table-wrap table-wrap--tall', tabindex: 0, role: 'region', 'aria-label': 'Tabla de datos de la sección' },
      h(
        'table',
        { class: 'table table--data' },
        h(
          'thead',
          null,
          h('tr', null, h('th', { scope: 'col' }, players ? 'Jugador' : 'Equipo'), h('th', { scope: 'col' }, players ? 'Min' : 'PJ'), head),
        ),
        h('tbody', null, body),
      ),
    ),
  );
}
