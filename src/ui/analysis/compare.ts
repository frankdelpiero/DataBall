/** Comparación a fondo de dos equipos. La usan la vista de análisis y la pestaña «Análisis» del partido. */
import {
  DUELS,
  PLAYER_METRICS,
  RADAR_METRICS,
  SECTIONS,
  TEAM_METRICS,
  hasData,
  inSection,
  mean,
  standing,
  valueOf,
  type SectionKey,
} from '../../analysis/metrics';
import type { AnalysisMatch, Pair } from '../../types';
import { columns, empty, gauge, legend, lines, mirror, radar, ranking, scatter, withTip, type LineSeries, type MirrorRow, type TipRow, type Tone } from '../charts';
import { h } from '../dom';
import { num1, num2 } from '../format';
import { setMatchColors } from '../teamColors';
import {
  axisOf,
  block,
  dayMonth,
  fitsSection,
  labelOf,
  matchesOf,
  metricOptions,
  ordinal,
  per90Picker,
  sectionPicker,
  seenBy,
  selectField,
  settle,
  textOf,
  tipOf,
  type AxisChoice,
  type Row,
} from './shared';

export interface CompareState extends AxisChoice {
  section: SectionKey;
  per90: boolean;
}
export const defaultCompare = (): CompareState => ({ section: 'ofensiva', per90: true, x: 'tir', y: 'gol', rank: 'gol' });

/** Minutos para entrar en las comparaciones "por 90": con menos rodaje el dato engaña. */
const MIN_MINUTES = 180;
const total = (o: Row, k: string) => o.stats[k] ?? 0;

/* -------------------------------- Equipos ------------------------------- */

/** La temporada de los dos equipos, en una tabla. */
function seasonTable(a: Row, b: Row): HTMLElement {
  const run = (t: Row) =>
    matchesOf(t)
      .slice(-5)
      .map((m) => {
        const [own, rival] = seenBy(m, t.name, m.goals) as [number, number];
        const r = own > rival ? 'G' : own < rival ? 'P' : 'E';
        return h('i', { class: `is-${r.toLowerCase()}`, ...withTip(`${m.home} ${m.goals[0]}–${m.goals[1]} ${m.away}`, [[dayMonth(m.date), '']]) }, r);
      });
  const row = (t: Row, tone: Tone) =>
    h(
      'tr',
      null,
      h('th', { scope: 'row' }, h('i', { class: `swatch is-${tone}` }), t.name, a.league === b.league ? null : h('small', null, t.league.info.name), h('span', { class: 'form-run' }, run(t))),
      [ordinal(t.rank), String(t.points), `${total(t, 'g')}-${total(t, 'e')}-${total(t, 'p')}`, `${total(t, 'gf')}–${total(t, 'gc')}`, `${num1(total(t, 'xgf'))}–${num1(total(t, 'xgc'))}`].map((v) => h('td', null, v)),
    );
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Temporada de los dos equipos y sus últimos cinco partidos'),
      h('thead', null, h('tr', null, ['Equipo y últimos cinco', 'Puesto', 'Puntos', 'G\u2060-\u2060E\u2060-\u2060P', 'Goles', 'xG'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', null, row(a, 'a'), row(b, 'b')),
    ),
  );
}

/** Lo que genera un ataque frente a lo que concede la otra defensa. */
function duels(attack: Row, defence: Row): HTMLElement {
  const rows = DUELS.map(([label, made, allowed]) => {
    const [ma, md] = [TEAM_METRICS[made], TEAM_METRICS[allowed]];
    const x = standing(attack, attack.league.teams, ma);
    const y = standing(defence, defence.league.teams, md);
    if (!x || !y) return null;
    const d = x.percentile - y.percentile;
    const verdict = d > 25 ? h('strong', null, 'Ventaja del ataque') : d < -25 ? h('strong', null, 'Ventaja de la defensa') : 'Igualado';
    return h(
      'tr',
      null,
      h('th', { scope: 'row' }, label),
      h('td', null, `${textOf(attack, ma, true)} (${ordinal(x.rank)})`),
      h('td', null, `${textOf(defence, md, true)} (${ordinal(y.rank)})`),
      h('td', null, verdict),
    );
  });
  return h(
    'div',
    null,
    h('h4', null, `Ataque ${attack.name} contra defensa ${defence.name}`),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'table' },
        h('thead', null, h('tr', null, ['Por partido', 'Genera', 'Concede', 'Lectura'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, rows),
      ),
    ),
  );
}

/** Diferencia de xG, media móvil de cinco partidos. */
function xgForm(t: Row, tone: Tone): LineSeries {
  const games = matchesOf(t).flatMap((m) => {
    const [own, rival] = seenBy(m, t.name, m.xg);
    return own === null || rival === null ? [] : [{ date: m.date, diff: own - rival }];
  });
  const points = games.map((g, i) => ({
    value: mean(games.slice(Math.max(0, i - 4), i + 1).map((x) => x.diff)) ?? 0,
    label: `${t.name}, tras el ${dayMonth(g.date)}`,
  }));
  return { label: t.name, tone, points };
}

function venueRows(t: Row, tone: Tone): HTMLElement[] {
  return ['en casa', 'fuera'].map((place, i) => {
    const ms = matchesOf(t).filter((m) => (i ? m.away : m.home) === t.name);
    const avg = (pick: (m: AnalysisMatch) => number | null) => num2(mean(ms.map(pick)));
    const side = (get: (m: AnalysisMatch) => Pair, k: 0 | 1) => avg((m) => seenBy(m, t.name, get(m))[k]);
    const points = avg((m) => {
      const [own, rival] = seenBy(m, t.name, m.goals) as [number, number];
      return own > rival ? 3 : own === rival ? 1 : 0;
    });
    const cells = [String(ms.length), points, side((m) => m.goals, 0), side((m) => m.goals, 1), side((m) => m.xg, 0), side((m) => m.xg, 1)];
    return h('tr', null, h('th', { scope: 'row' }, h('i', { class: `swatch is-${tone}` }), `${t.name}, ${place}`), cells.map((v) => h('td', null, v)));
  });
}

/* --------------------------------- Vista -------------------------------- */

export function compareView(a: Row, b: Row, st: CompareState, set: (c: Partial<CompareState>) => void): HTMLElement[] {
  setMatchColors(a.name, b.name);
  const both: [string, Tone][] = [
    [a.name, 'a'],
    [b.name, 'b'],
  ];
  const toneOf = (o: Row): Tone => (o.league === a.league && o.team === a.team ? 'a' : 'b');
  const leagues = [...new Set([a.league, b.league])];
  const rivals = leagues.flatMap((l) => l.teams);
  const squad = [a, b].flatMap((t) => t.league.players.filter((p) => p.team === t.name && p.minutes > 0));
  const inView = squad.filter((p) => fitsSection(p, st.section));
  settle(st, 'players', st.section, inView);
  const fielded = inView.filter((p) => !st.per90 || p.minutes >= MIN_MINUTES);
  const [mx, my, mr] = [PLAYER_METRICS[st.x], PLAYER_METRICS[st.y], PLAYER_METRICS[st.rank]];
  const options = metricOptions('players', st.section, inView);
  const section = SECTIONS[st.section].toLowerCase();
  const goTo = (s: SectionKey) => {
    const next = { ...st, section: s };
    settle(next, 'players', s, squad.filter((p) => fitsSection(p, s)), true);
    set(next);
  };

  const mirrorRows = inSection(TEAM_METRICS, st.section)
    .filter((m) => hasData(m, [a, b]))
    .map((m): MirrorRow => {
      const tip = (t: Row, tone: Tone): TipRow => {
        const r = standing(t, t.league.teams, m);
        return [t.name, `${textOf(t, m, st.per90)}${r ? ` (${ordinal(r.rank)} de ${r.of})` : ''}`, tone];
      };
      return {
        label: m.label,
        a: valueOf(a, m, st.per90),
        b: valueOf(b, m, st.per90),
        textA: textOf(a, m, st.per90),
        textB: textOf(b, m, st.per90),
        lowerBetter: m.lowerBetter,
        tip: withTip(labelOf(m, st.per90), [tip(a, 'a'), tip(b, 'b')]),
      };
    });

  const axes = RADAR_METRICS.map((k) => TEAM_METRICS[k]).filter((m) => [a, b].every((t) => valueOf(t, m, true) !== null));
  const profile = (t: Row, tone: Tone) => ({
    label: t.name,
    tone,
    values: axes.map((m) => standing(t, t.league.teams, m)?.percentile ?? 0),
    texts: axes.map((m) => textOf(t, m, true)),
  });

  const saves = TEAM_METRICS.ppar;
  const savePcts = rivals.map((t) => valueOf(t, saves, false)).filter((v): v is number => v !== null);
  const dial = (t: Row, tone: Tone) =>
    gauge({
      title: t.name,
      value: valueOf(t, saves, false),
      tone,
      mean: mean(savePcts) ?? 0,
      min: Math.floor(Math.min(...savePcts) / 10) * 10,
      max: Math.ceil(Math.max(...savePcts) / 10) * 10,
    });
  const best = (t: Row, tone: Tone, k: string) =>
    h(
      'div',
      null,
      h('h4', null, h('i', { class: `swatch is-${tone}` }), t.name),
      h(
        'ol',
        null,
        squad
          .filter((p) => toneOf(p) === tone && total(p, k) > 0)
          .sort((x, y) => total(y, k) - total(x, k) || x.minutes - y.minutes)
          .slice(0, 5)
          .map((p) => h('li', null, p.name, h('b', null, String(total(p, k))))),
      ),
    );

  const foulers = [...squad].sort((x, y) => total(y, 'fal') - total(x, 'fal')).slice(0, window.innerWidth < 560 ? 4 : 7);
  // Donde no hay intercepciones se usan las entradas ganadas
  const second = hasData(PLAYER_METRICS.inter, squad) ? PLAYER_METRICS.inter : PLAYER_METRICS.entOk;
  const ranked = fielded
    .filter((o) => valueOf(o, mr, st.per90) !== null)
    .sort((x, y) => (valueOf(y, mr, st.per90) ?? 0) - (valueOf(x, mr, st.per90) ?? 0))
    .slice(0, 16);
  const direct = a.league === b.league ? matchesOf(a).filter((m) => m.home === b.name || m.away === b.name) : [];
  const directText = direct.length
    ? `Enfrentamientos esta temporada: ${direct
        .map((m) => `${m.home} ${m.goals[0]}–${m.goals[1]} ${m.away} (${dayMonth(m.date)}, xG ${num2(m.xg[0])}–${num2(m.xg[1])})`)
        .join('; ')}.`
    : a.league === b.league
      ? 'Todavía no se han enfrentado en liga esta temporada.'
      : 'Datos de la liga de cada equipo.';

  const index: [string, HTMLElement][] = [];
  /** Bloque que además figura en el índice. */
  const part = (name: string, ...args: Parameters<typeof block>) => {
    const el = block(...args);
    index.push([name, el]);
    return el;
  };
  const content = [
    seasonTable(a, b),
    part(
      'Cara a cara',
      `Cara a cara: ${section}`,
      'En negrita, quién sale mejor. La raya central es el reparto a partes iguales.',
      h('div', { class: 'an-filters' }, sectionPicker(st.section, goTo), per90Picker(st.per90, (per90) => set({ per90 }))),
      mirrorRows.length ? h('div', null, legend(both), mirror(mirrorRows)) : empty('Esta liga no publica datos de esta sección.'),
    ),
    h(
      'div',
      { class: 'cols' },
      part(
        'Perfil',
        'Perfil de juego',
        'Percentil dentro de su liga: en el borde, el mejor. En los datos en contra, cuanto más fuera, menos concede.',
        radar({ axes: axes.map((m) => m.label), series: [profile(a, 'a'), profile(b, 'b')] }),
      ),
      part(
        'Goleadores',
        'Goleadores y asistentes',
        'Totales de la temporada en liga.',
        h('div', { class: 'tops' }, best(a, 'a', 'gol'), best(b, 'b', 'gol')),
        h('h4', null, 'Asistencias'),
        h('div', { class: 'tops' }, best(a, 'a', 'ast'), best(b, 'b', 'ast')),
      ),
    ),
    part(
      'Paradas',
      'Porcentaje de paradas',
      leagues.length > 1 ? 'La raya marca la media de las dos ligas.' : 'La raya marca la media de la liga.',
      h('div', { class: 'gauges' }, dial(a, 'a'), dial(b, 'b')),
    ),
    part(
      'Ataque y defensa',
      'Dónde puede decidirse el partido',
      'Cruza lo que genera cada ataque con lo que concede la defensa rival. Entre paréntesis, el puesto en su liga (1.º es el mejor). Hay ventaja si la diferencia de percentil supera 25 puntos.',
      h('div', { class: 'cols' }, duels(a, b), duels(b, a)),
    ),
    part(
      'Jugadores',
      `Jugadores de ambos equipos: ${section}`,
      st.per90 ? `Elige los dos ejes. Solo jugadores con ${MIN_MINUTES} minutos o más.` : 'Elige los dos ejes.',
      h(
        'div',
        { class: 'an-filters' },
        selectField('Eje horizontal (X)', options, st.x, (x) => set({ x })),
        selectField('Eje vertical (Y)', options, st.y, (y) => set({ y })),
      ),
      h(
        'div',
        null,
        legend(both),
        scatter({
          rows: fielded,
          x: axisOf(mx, st.per90),
          y: axisOf(my, st.per90),
          name: (o) => o.name,
          tone: toneOf,
          tip: tipOf([mx, my], st.per90),
          labels: 16,
        }),
      ),
    ),
    part(
      'Destacados',
      'Los más destacados',
      null,
      h('div', { class: 'an-filters' }, selectField('Métrica', options, st.rank, (rank) => set({ rank }))),
      h(
        'div',
        null,
        legend(both),
        ranking({
          rows: ranked,
          value: (o) => valueOf(o, mr, st.per90) ?? 0,
          decimals: axisOf(mr, st.per90).decimals,
          name: (o) => o.name,
          tone: toneOf,
          tip: tipOf([mr], st.per90),
        }),
      ),
    ),
    part(
      'Faltas',
      second === PLAYER_METRICS.inter ? 'Faltas e intercepciones por jugador' : 'Faltas y entradas ganadas por jugador',
      'Los que más faltas cometen entre los dos equipos, en totales.',
      columns({
        rows: foulers,
        name: (p) => p.name,
        series: [
          { label: 'Faltas cometidas', tone: 'x', value: (p) => total(p, 'fal') },
          { label: second.label, tone: 'y', value: (p) => second.calc(p.stats) ?? 0 },
        ],
      }),
    ),
    part(
      'Forma',
      'Estado de forma',
      'Diferencia de xG (a favor menos en contra), media de los últimos cinco partidos. Por encima de cero, genera más de lo que concede.',
      lines({ series: [xgForm(a, 'a'), xgForm(b, 'b')], xLabel: 'Partido', yLabel: 'Diferencia de xG', decimals: 2 }),
    ),
    part(
      'En su liga',
      'Peligro ofensivo y contención',
      'xG por partido de todos los equipos.',
      scatter({
        rows: rivals,
        x: axisOf(TEAM_METRICS.xgf, true),
        y: axisOf(TEAM_METRICS.xgc, true),
        name: (o) => o.name,
        tone: (o) => (o === a ? 'a' : o === b ? 'b' : 'rest'),
        tip: tipOf([TEAM_METRICS.xgf, TEAM_METRICS.xgc, TEAM_METRICS.gf, TEAM_METRICS.gc], true),
        zones: ['Crea poco, concede mucho', 'Crea y concede', 'Crea poco, concede poco', 'Crea mucho, concede poco'],
        labels: 14,
      }),
    ),
    part(
      'Casa y fuera',
      'En casa y fuera',
      directText,
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            null,
            h('tr', null, ['Medias por partido', 'PJ', 'Puntos', 'Goles', 'Encajados', 'xG', 'xG en contra'].map((t) => h('th', { scope: 'col' }, t))),
          ),
          h('tbody', null, venueRows(a, 'a'), venueRows(b, 'b')),
        ),
      ),
    ),
  ];
  const [season, ...rest] = content;
  return [season, indexNav(index), ...rest];
}

/** Índice fijo de la página: la comparación es larga, sobre todo en el móvil. */
function indexNav(items: [string, HTMLElement][]): HTMLElement {
  return h(
    'nav',
    { class: 'index', 'aria-label': 'Ir a' },
    items.map(([name, el]) => h('button', { type: 'button', onclick: () => el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, name)),
  );
}
