/** Piezas comunes de las vistas de análisis: filas, controles y textos. */
import type { AnalysisData, AnalysisLevel, AnalysisMatch, AnalysisPlayer, LeagueInfo, Pair } from '../../types';
import {
  PLAYER_METRICS,
  READINGS,
  SECTIONS,
  TEAM_METRICS,
  hasData,
  inSection,
  valueOf,
  type Level,
  type Metric,
  type SectionKey,
  type Subject,
} from '../../analysis/metrics';
import { fmt, type Axis, type TipRow } from '../charts';
import { h, nextId, type Child } from '../dom';

/** Equipo o jugador con lo necesario para pintarlo. */
export interface Row extends Subject {
  id: string;
  name: string;
  /** En un equipo coincide con name. */
  team: string;
  position: AnalysisPlayer['position'] | null;
  minutes: number;
  rank: number;
  points: number;
  league: LoadedLeague;
}
export interface LoadedLeague {
  info: LeagueInfo;
  data: AnalysisData;
  teams: Row[];
  players: Row[];
}

export function toLoaded(info: LeagueInfo, data: AnalysisData): LoadedLeague {
  const league: LoadedLeague = { info, data, teams: [], players: [] };
  league.teams = data.teams.map((t) => ({
    id: `${info.id}|${t.name}`,
    name: t.name,
    team: t.name,
    position: null,
    minutes: 0,
    rank: t.rank,
    points: t.points,
    stats: t.stats,
    n90: t.stats.pj ?? 0,
    league,
  }));
  league.players = data.players.map((p) => ({
    id: `${info.id}|${p.id}`,
    name: p.name,
    team: p.team,
    position: p.position,
    minutes: p.stats.min ?? 0,
    rank: 0,
    points: 0,
    stats: p.stats,
    n90: (p.stats.min ?? 0) / 90,
    league,
  }));
  return league;
}

export const COVERAGE: Record<AnalysisLevel | 'no', { badge: string; text: string; detail: string }> = {
  completo: { badge: 'badge badge--alta', text: 'Análisis completo', detail: 'Todas las métricas de equipos, jugadores y partidos.' },
  parcial: {
    badge: 'badge badge--media',
    text: 'Análisis parcial',
    detail: 'La fuente no publica intercepciones, duelos, centros ni otras métricas avanzadas de esta liga.',
  },
  no: { badge: 'badge badge--baja', text: 'Sin análisis de datos', detail: 'Solo pronósticos: faltan xG por partido o estadísticas de jugadores en nuestras fuentes.' },
};

/* ------------------------------- Valores -------------------------------- */

const decimalsOf = (m: Metric, per90: boolean) =>
  m.kind === 'pct' ? 1 : m.kind === 'ratio' ? (m.decimals ?? 2) : per90 ? 2 : (m.decimals ?? 0);
export const labelOf = (m: Metric, per90: boolean) => (per90 && m.kind === 'count' ? `${m.label} por 90` : m.label);
export function textOf(o: Subject, m: Metric, per90: boolean): string {
  const v = valueOf(o, m, per90);
  return fmt(v, decimalsOf(m, per90)) + (m.kind === 'pct' && v !== null ? ' %' : '');
}
export const axisOf = (m: Metric, per90: boolean): Axis<Row> => ({
  label: labelOf(m, per90),
  value: (o) => valueOf(o, m, per90),
  decimals: decimalsOf(m, per90),
});
export const tipOf =
  (metrics: Metric[], per90: boolean) =>
  (o: Row): TipRow[] => [
    ...[...new Set(metrics)].map((m): TipRow => [labelOf(m, per90), textOf(o, m, per90)]),
    [o.position ? `${o.team}, ${fmt(o.minutes)} min` : `${o.league.info.name}, ${o.points} puntos`, ''],
  ];
export const ordinal = (n: number) => `${n}.º`;

const shortDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const longDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
export const dayMonth = (iso: string) => shortDate.format(new Date(`${iso}T12:00`));
export const fullDate = (iso: string) => longDate.format(new Date(`${iso}T12:00`));

export const matchesOf = (t: Row): AnalysisMatch[] =>
  t.league.data.matches.filter((m) => m.home === t.name || m.away === t.name).sort((a, b) => a.date.localeCompare(b.date));
/** Par [propio, rival] visto desde un equipo. */
export const seenBy = (m: AnalysisMatch, team: string, p: Pair): Pair => (m.home === team ? p : [p[1], p[0]]);

/* ------------------------------- Métricas ------------------------------- */

export const catalogOf = (level: Level) => (level === 'teams' ? TEAM_METRICS : PLAYER_METRICS);
export interface AxisChoice {
  x: string;
  y: string;
  rank: string;
}
/** Lecturas que esta liga permite pintar. */
export const readingsFor = (level: Level, s: SectionKey, rows: Row[]) =>
  READINGS[level][s].filter((r) => [r.x, r.y].every((k) => hasData(catalogOf(level)[k], rows)));

/** Deja en `choice` métricas de la sección que esta liga sí publica (con `reset`, las de partida). */
export function settle(choice: AxisChoice, level: Level, s: SectionKey, rows: Row[], reset = false): void {
  const available = inSection(catalogOf(level), s).filter((m) => hasData(m, rows));
  if (!available.length) return;
  const ok = (k: string) => !reset && available.some((m) => m.key === k);
  if (!ok(choice.x) || !ok(choice.y)) {
    const r = readingsFor(level, s, rows)[0];
    choice.x = r?.x ?? available[0].key;
    choice.y = r?.y ?? (available[1] ?? available[0]).key;
  }
  if (!ok(choice.rank)) choice.rank = available[0].key;
}
/** Jugadores que tienen sentido en una sección: porteros en la suya y de campo en el resto. */
export const fitsSection = (o: Row, s: SectionKey) =>
  s === 'porteros' ? o.position === 'POR' : s === 'miscelanea' || o.position !== 'POR';

/* ------------------------------- Controles ------------------------------ */

export type Option = [value: string, label: string, disabled?: boolean];
export function selectField(label: string, options: Option[], value: string, onChange: (v: string) => void): HTMLElement {
  const id = nextId('an');
  const sel = h(
    'select',
    { id, class: 'select' },
    options.map(([v, t, off]) => h('option', { value: v, selected: v === value, disabled: off }, t)),
  );
  sel.addEventListener('change', () => onChange(sel.value));
  return h('div', { class: 'field' }, h('label', { for: id }, label), sel);
}
export const metricOptions = (level: Level, s: SectionKey, rows: Row[]): Option[] =>
  inSection(catalogOf(level), s).map((m) => {
    const ok = hasData(m, rows);
    return [m.key, ok ? m.label : `${m.label} (sin datos aquí)`, !ok];
  });
export function segmented<K extends string>(label: string, options: Record<K, string>, value: K, onChange: (v: K) => void): HTMLElement {
  return h(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': label },
    (Object.keys(options) as K[]).map((k) =>
      h('button', { type: 'button', 'aria-pressed': k === value ? 'true' : 'false', onclick: () => onChange(k) }, options[k]),
    ),
  );
}
export const sectionPicker = (value: SectionKey, onChange: (s: SectionKey) => void) => segmented('Sección', SECTIONS, value, onChange);
export const per90Picker = (per90: boolean, onChange: (v: boolean) => void) =>
  segmented('Valores', { si: 'Por 90 min', no: 'Totales' }, per90 ? 'si' : 'no', (v) => onChange(v === 'si'));

/** Tarjeta con título y explicación. */
export function block(title: string, hint: string | null, ...children: (Child | Child[])[]): HTMLElement {
  return h(
    'section',
    { class: 'card stack' },
    h(
      'div',
      null,
      h('h3', { class: 'card__title', style: 'margin:0' }, title),
      hint ? h('p', { class: 'an-hint', style: 'margin-top:6px' }, hint) : null,
    ),
    ...children,
  );
}
