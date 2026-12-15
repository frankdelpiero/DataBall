/** Partidos ya jugados: ficha del encuentro, nube con ejes a elegir y victorias "con menos peligro". */
import type { AnalysisMatch, Pair } from '../../types';
import { mirror, ranking, scatter, fmt, type MirrorRow } from '../charts';
import { crest } from '../components';
import { h } from '../dom';
import { clearMatchColors } from '../teamColors';
import { block, dayMonth, fullDate, selectField, type LoadedLeague, type Option } from './shared';

type StatKey = 'goals' | 'xg' | 'shots' | 'onTarget' | 'corners' | 'fouls' | 'yellow' | 'red';
const STATS: Record<StatKey, { label: string; group: 'Ofensiva' | 'Miscelánea'; decimals?: number }> = {
  goals: { label: 'Goles', group: 'Ofensiva' },
  xg: { label: 'xG', group: 'Ofensiva', decimals: 2 },
  shots: { label: 'Tiros', group: 'Ofensiva' },
  onTarget: { label: 'Tiros a puerta', group: 'Ofensiva' },
  corners: { label: 'Córners', group: 'Ofensiva' },
  fouls: { label: 'Faltas', group: 'Miscelánea' },
  yellow: { label: 'Amarillas', group: 'Miscelánea' },
  red: { label: 'Rojas', group: 'Miscelánea' },
};
const KEYS = Object.keys(STATS) as StatKey[];
const MAX_OPTIONS = 400;

export interface MatchesState {
  team: string;
  match: string;
  x: StatKey;
  y: StatKey;
}
export const defaultMatches = (): MatchesState => ({ team: '', match: '', x: 'xg', y: 'goals' });

interface Game {
  id: string;
  m: AnalysisMatch;
  league: LoadedLeague;
}
const title = ({ m }: Game) => `${m.home} ${m.goals[0]}–${m.goals[1]} ${m.away}`;
const sum = (p: Pair): number | null => (p[0] === null || p[1] === null ? null : p[0] + p[1]);

function verdict(m: AnalysisMatch): string {
  const [a, b] = m.xg;
  if (a === null || b === null) return 'Sin datos de xG para este partido.';
  if (Math.abs(a - b) < 0.35) return 'El peligro generado estuvo muy igualado.';
  const better = a > b ? m.home : m.away;
  const result = Math.sign(m.goals[0] - m.goals[1]);
  if (result === 0) return `${better} generó más peligro, pero no pasó del empate.`;
  return result === Math.sign(a - b) ? `${better} generó más peligro y lo reflejó en el marcador.` : `${better} generó más peligro y aun así perdió.`;
}

function sheet({ m, league }: Game): HTMLElement {
  const rows = (group: string): MirrorRow[] =>
    KEYS.filter((k) => STATS[k].group === group && sum(m[k]) !== null).map((k) => ({
      label: STATS[k].label,
      a: m[k][0],
      b: m[k][1],
      textA: fmt(m[k][0], STATS[k].decimals),
      textB: fmt(m[k][1], STATS[k].decimals),
      lowerBetter: group === 'Miscelánea',
    }));
  const team = (name: string) => h('div', { class: 'board__team' }, crest(name), h('span', { class: 'board__name' }, name));
  const half = m.halfTime[0] === null ? '' : ` · Al descanso, ${m.halfTime[0]}–${m.halfTime[1]}`;
  return h(
    'section',
    { class: 'card stack' },
    h('p', { class: 'match-head__meta', style: 'margin:0' }, `${league.info.name} · ${fullDate(m.date)}${half}`),
    h(
      'div',
      { class: 'board' },
      team(m.home),
      h(
        'div',
        { class: 'board__center' },
        h('div', { class: 'board__xg' }, h('span', null, String(m.goals[0])), h('span', { class: 'board__xg-dash' }, '–'), h('span', null, String(m.goals[1]))),
        h('span', { class: 'board__label' }, 'Resultado'),
      ),
      team(m.away),
    ),
    h('p', { class: 'an-hint', style: 'text-align:center' }, verdict(m)),
    ...['Ofensiva', 'Miscelánea'].map((g) => h('div', null, h('h3', { class: 'card__title', style: 'margin-bottom:4px' }, g), mirror(rows(g)))),
  );
}

export function matchesView(leagues: LoadedLeague[], st: MatchesState, set: (c: Partial<MatchesState>) => void): HTMLElement[] {
  clearMatchColors();
  const all = leagues
    .flatMap((league) => league.data.matches.map((m): Game => ({ id: `${league.info.id}|${m.date}|${m.home}`, m, league })))
    .sort((a, b) => b.m.date.localeCompare(a.m.date));
  const teams = leagues.flatMap((l) => l.teams).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const chosen = teams.find((t) => t.id === st.team);
  const games = chosen ? all.filter((g) => g.league === chosen.league && (g.m.home === chosen.name || g.m.away === chosen.name)) : all;
  const current = games.find((g) => g.id === st.match) ?? games[0];
  const recent = games.slice(0, MAX_OPTIONS);
  if (!recent.includes(current)) recent.push(current);
  const statOptions: Option[] = KEYS.map((k) => [k, `${STATS[k].label} (${STATS[k].group.toLowerCase()})`]);
  const axis = (k: StatKey) => ({ label: `${STATS[k].label} del partido`, value: (g: Game) => sum(g.m[k]), decimals: STATS[k].decimals ?? 1 });

  const against = games
    .flatMap((g) => {
      const [a, b] = g.m.xg;
      const result = Math.sign(g.m.goals[0] - g.m.goals[1]);
      return a === null || b === null || result === 0 ? [] : [{ g, gap: result * (b - a) }];
    })
    .filter((x) => x.gap > 0)
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 12);

  return [
    h(
      'div',
      { class: 'an-filters' },
      selectField('Equipo', [['', 'Todos'], ...teams.map((t): Option => [t.id, t.name])], st.team, (team) => set({ team, match: '' })),
      selectField('Partido', recent.map((g): Option => [g.id, `${dayMonth(g.m.date)}: ${title(g)}`]), current.id, (match) => set({ match })),
    ),
    sheet(current),
    block(
      'Todos los partidos',
      'Cada punto es un partido, sumando los dos equipos. Pulsa uno para abrirlo arriba.',
      h(
        'div',
        { class: 'an-filters' },
        selectField('Eje horizontal (X)', statOptions, st.x, (x) => set({ x: x as StatKey })),
        selectField('Eje vertical (Y)', statOptions, st.y, (y) => set({ y: y as StatKey })),
      ),
      scatter({
        rows: games,
        x: axis(st.x),
        y: axis(st.y),
        name: title,
        tone: (g) => (g === current ? 'hl' : 'a'),
        tip: (g) => [
          ...[...new Set([st.x, st.y])].map((k): [string, string] => [STATS[k].label, fmt(sum(g.m[k]), STATS[k].decimals)]),
          [fullDate(g.m.date), ''],
        ],
        labels: 9,
        onPick: (g) => set({ match: g.id }),
      }),
    ),
    block(
      'Ganaron con menos peligro',
      'Partidos en los que venció quien generó menos xG, ordenados por la diferencia.',
      ranking({
        rows: against,
        value: (x) => x.gap,
        decimals: 2,
        name: (x) => title(x.g),
        tone: () => 'a',
        tip: (x) => [[`xG ${x.g.m.home}`, fmt(x.g.m.xg[0], 2)], [`xG ${x.g.m.away}`, fmt(x.g.m.xg[1], 2)], [fullDate(x.g.m.date), '']],
      }),
    ),
  ];
}
