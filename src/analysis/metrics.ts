/**
 * Catálogo de métricas del análisis de datos. Cada métrica declara en qué secciones aparece,
 * de modo que los desplegables de una sección nunca mezclan datos de otra.
 * Las claves de `Stats` se definen en scripts/ingest-analysis.ts.
 */
import type { Stats } from '../types';

export type SectionKey = 'ofensiva' | 'creacion' | 'defensiva' | 'porteros' | 'miscelanea';
export type Level = 'teams' | 'players';

export const SECTIONS: Record<SectionKey, string> = {
  ofensiva: 'Ofensiva',
  creacion: 'Creación y pase',
  defensiva: 'Defensiva',
  porteros: 'Porteros',
  miscelanea: 'Miscelánea',
};

type Num = number | null | undefined;

export interface Metric {
  key: string;
  label: string;
  sections: SectionKey[];
  hint?: string;
  decimals?: number;
  /** 'count' se puede pasar a "por 90 minutos"; 'ratio' y 'pct' no. */
  kind: 'count' | 'ratio' | 'pct';
  /** Cuanto más bajo, mejor. */
  lowerBetter?: boolean;
  /** Mínimo de intentos para que el dato sea representativo: [clave, valor]. */
  min?: [string, number];
  calc: (s: Stats) => number | null;
}
type Catalog = Record<string, Metric>;

const ratio = (a: Num, b: Num) => (a == null || !b ? null : a / b);
const pct = (a: Num, b: Num) => (a == null || !b ? null : (100 * a) / b);
const minus = (a: Num, b: Num) => (a == null || b == null ? null : a - b);
const plus = (a: Num, b: Num) => (a == null ? null : a + (b ?? 0));

function define(defs: Record<string, Omit<Metric, 'key' | 'kind' | 'calc'> & Partial<Pick<Metric, 'kind' | 'calc'>>>): Catalog {
  return Object.fromEntries(Object.entries(defs).map(([key, d]) => [key, { kind: 'count', calc: (s: Stats) => s[key] ?? null, ...d, key }]));
}

export const TEAM_METRICS = define({
  gf: { label: 'Goles', sections: ['ofensiva'], hint: 'Goles a favor, incluidos los que marca el rival en propia puerta.' },
  xgf: { label: 'xG a favor', sections: ['ofensiva'], decimals: 2, hint: 'Goles esperados: suma de la probabilidad de gol de cada tiro.' },
  dxg: { label: 'Goles − xG', sections: ['ofensiva'], decimals: 2, calc: (o) => minus(o.gf, o.xgf), hint: 'Positivo: marca más de lo que generan sus ocasiones.' },
  tir: { label: 'Tiros', sections: ['ofensiva'] },
  tp: { label: 'Tiros a puerta', sections: ['ofensiva'] },
  ptp: { label: '% tiros a puerta', sections: ['ofensiva'], kind: 'pct', calc: (o) => pct(o.tp, o.tir), hint: 'Tiros a puerta entre tiros totales.' },
  gtp: { label: 'Goles por tiro a puerta', sections: ['ofensiva'], kind: 'ratio', calc: (o) => ratio(o.gf, o.tp) },
  gt: { label: 'Goles por tiro', sections: ['ofensiva'], kind: 'ratio', calc: (o) => ratio(o.gf, o.tir) },
  xgt: { label: 'xG por tiro', sections: ['ofensiva'], kind: 'ratio', decimals: 3, calc: (o) => ratio(o.xgf, o.tir), hint: 'Calidad media de cada disparo.' },
  gCab: { label: 'Goles de cabeza', sections: ['ofensiva'] },
  pen: { label: 'Goles de penalti', sections: ['ofensiva'] },
  palos: { label: 'Tiros al palo', sections: ['ofensiva'] },
  ast: { label: 'Asistencias', sections: ['ofensiva', 'creacion'] },
  ocCre: { label: 'Ocasiones claras creadas', sections: ['ofensiva', 'creacion'] },
  pasTiro: { label: 'Pases de tiro', sections: ['creacion'], hint: 'Pases que acaban en disparo de un compañero.' },
  pos: { label: 'Posesión', sections: ['creacion'], kind: 'pct' },
  pas: { label: 'Pases', sections: ['creacion'] },
  ppas: { label: '% acierto en el pase', sections: ['creacion'], kind: 'pct', calc: (o) => pct(o.pasOk, o.pas) },
  cen: { label: 'Centros', sections: ['creacion', 'miscelanea'] },
  pcen: { label: '% acierto en centros', sections: ['creacion'], kind: 'pct', calc: (o) => pct(o.cenOk, o.cen) },
  plar: { label: '% pases en largo', sections: ['creacion'], kind: 'pct', calc: (o) => pct(o.lar, o.pas), hint: 'Qué parte de sus pases son en largo: mide lo directo que juega.' },
  filOk: { label: 'Pases al hueco buenos', sections: ['creacion'] },
  cor: { label: 'Córners a favor', sections: ['creacion', 'miscelanea'] },
  gc: { label: 'Goles en contra', sections: ['defensiva', 'porteros'], lowerBetter: true },
  xgc: { label: 'xG en contra', sections: ['defensiva'], decimals: 2, lowerBetter: true, hint: 'Peligro que concede el equipo.' },
  tirC: { label: 'Tiros en contra', sections: ['defensiva'], lowerBetter: true },
  tpC: { label: 'Tiros a puerta en contra', sections: ['defensiva', 'porteros'], lowerBetter: true },
  xgtC: { label: 'xG por tiro en contra', sections: ['defensiva'], kind: 'ratio', decimals: 3, lowerBetter: true, calc: (o) => ratio(o.xgc, o.tirC), hint: 'Calidad media de los tiros que permite.' },
  inter: { label: 'Intercepciones', sections: ['defensiva', 'miscelanea'] },
  ent: { label: 'Entradas', sections: ['defensiva'] },
  entOk: { label: 'Entradas ganadas', sections: ['defensiva', 'miscelanea'] },
  pent: { label: '% entradas ganadas', sections: ['defensiva'], kind: 'pct', calc: (o) => pct(o.entOk, o.ent) },
  recu: { label: 'Recuperaciones', sections: ['defensiva'] },
  desp: { label: 'Despejes', sections: ['defensiva'] },
  pdue: { label: '% duelos ganados', sections: ['defensiva', 'miscelanea'], kind: 'pct', calc: (o) => pct(o.dueOk, o.due) },
  par: { label: 'Paradas', sections: ['porteros'] },
  ppar: { label: '% paradas', sections: ['porteros'], kind: 'pct', calc: (o) => pct(o.par, plus(o.par, o.gc)), hint: 'Paradas / (paradas + goles encajados).' },
  p0: { label: 'Porterías a cero', sections: ['porteros', 'defensiva'] },
  gev: { label: 'Goles evitados', sections: ['porteros', 'defensiva'], decimals: 2, calc: (o) => minus(o.xgc, o.gc), hint: 'xG en contra menos goles encajados. Positivo: encaja menos de lo esperado, por el portero o por el mal tiro rival.' },
  parOc: { label: 'Paradas en ocasión clara', sections: ['porteros'] },
  cenAt: { label: 'Centros atrapados', sections: ['porteros'] },
  puno: { label: 'Despejes de puños', sections: ['porteros'] },
  penPar: { label: 'Penaltis parados', sections: ['porteros'] },
  fal: { label: 'Faltas cometidas', sections: ['miscelanea'], lowerBetter: true },
  falR: { label: 'Faltas recibidas', sections: ['miscelanea'] },
  ama: { label: 'Amarillas', sections: ['miscelanea'], lowerBetter: true },
  roj: { label: 'Rojas', sections: ['miscelanea'], lowerBetter: true },
  fta: { label: 'Faltas por tarjeta', sections: ['miscelanea'], kind: 'ratio', decimals: 1, calc: (o) => ratio(o.fal, plus(o.ama, o.roj)), hint: 'Cuántas faltas comete antes de ver una tarjeta.' },
  intf: { label: 'Intercepciones por falta', sections: ['miscelanea'], kind: 'ratio', calc: (o) => ratio(o.inter, o.fal), hint: 'Robar sin hacer falta: cuanto más alto, defensa más limpia.' },
  fj: { label: 'Fueras de juego', sections: ['miscelanea', 'ofensiva'], lowerBetter: true },
  manos: { label: 'Manos', sections: ['miscelanea'], lowerBetter: true },
  pp: { label: 'Goles en propia puerta', sections: ['miscelanea'], lowerBetter: true },
});

export const PLAYER_METRICS = define({
  gol: { label: 'Goles', sections: ['ofensiva'] },
  ast: { label: 'Asistencias', sections: ['ofensiva', 'creacion'] },
  ga: { label: 'Goles + asistencias', sections: ['ofensiva'], calc: (o) => plus(o.gol, o.ast) },
  gnp: { label: 'Goles sin penaltis', sections: ['ofensiva'], calc: (o) => minus(o.gol, o.pen) },
  xg: { label: 'xG', sections: ['ofensiva'], decimals: 2, hint: 'Goles esperados. Solo disponible para la Premier League.' },
  dxg: { label: 'Goles − xG', sections: ['ofensiva'], decimals: 2, calc: (o) => minus(o.gol, o.xg), hint: 'Solo disponible para la Premier League.' },
  xa: { label: 'xA', sections: ['ofensiva', 'creacion'], decimals: 2, hint: 'Asistencias esperadas. Solo disponible para la Premier League.' },
  tir: { label: 'Tiros', sections: ['ofensiva'] },
  tp: { label: 'Tiros a puerta', sections: ['ofensiva'] },
  ptp: { label: '% tiros a puerta', sections: ['ofensiva'], kind: 'pct', calc: (o) => pct(o.tp, o.tir), min: ['tir', 10] },
  gtp: { label: 'Goles por tiro a puerta', sections: ['ofensiva'], kind: 'ratio', calc: (o) => ratio(o.gol, o.tp), min: ['tp', 5] },
  gt: { label: 'Goles por tiro', sections: ['ofensiva'], kind: 'ratio', calc: (o) => ratio(o.gol, o.tir), min: ['tir', 10] },
  tArea: { label: 'Toques en área rival', sections: ['ofensiva'] },
  ocFal: { label: 'Ocasiones claras falladas', sections: ['ofensiva'], lowerBetter: true },
  pen: { label: 'Goles de penalti', sections: ['ofensiva'] },
  palos: { label: 'Tiros al palo', sections: ['ofensiva'] },
  pasTiro: { label: 'Pases de tiro', sections: ['creacion'], hint: 'Pases que acaban en disparo de un compañero.' },
  ocCre: { label: 'Ocasiones claras creadas', sections: ['creacion'] },
  pas: { label: 'Pases', sections: ['creacion'] },
  ppas: { label: '% acierto en el pase', sections: ['creacion', 'porteros'], kind: 'pct', calc: (o) => pct(o.pasOk, o.pas), min: ['pas', 50] },
  cen: { label: 'Centros', sections: ['creacion', 'miscelanea'] },
  pcen: { label: '% acierto en centros', sections: ['creacion'], kind: 'pct', calc: (o) => pct(o.cenOk, o.cen), min: ['cen', 15] },
  larOk: { label: 'Pases largos buenos', sections: ['creacion', 'porteros'] },
  cond: { label: 'Conducciones progresivas', sections: ['creacion'] },
  toq: { label: 'Toques', sections: ['creacion'] },
  inter: { label: 'Intercepciones', sections: ['defensiva', 'porteros', 'miscelanea'] },
  ent: { label: 'Entradas', sections: ['defensiva'] },
  entOk: { label: 'Entradas ganadas', sections: ['defensiva', 'miscelanea'] },
  pent: { label: '% entradas ganadas', sections: ['defensiva'], kind: 'pct', calc: (o) => pct(o.entOk, o.ent), min: ['ent', 10] },
  recu: { label: 'Recuperaciones', sections: ['defensiva', 'porteros'] },
  desp: { label: 'Despejes', sections: ['defensiva', 'porteros'] },
  dueOk: { label: 'Duelos ganados', sections: ['defensiva'] },
  pdue: { label: '% duelos ganados', sections: ['defensiva', 'miscelanea'], kind: 'pct', calc: (o) => pct(o.dueOk, o.due), min: ['due', 30] },
  par: { label: 'Paradas', sections: ['porteros'] },
  ppar: { label: '% paradas', sections: ['porteros'], kind: 'pct', calc: (o) => pct(o.par, plus(o.par, o.gc)), min: ['par', 5], hint: 'Paradas / (paradas + goles encajados).' },
  gc: { label: 'Goles encajados', sections: ['porteros'], lowerBetter: true },
  p0: { label: 'Porterías a cero', sections: ['porteros'] },
  parOc: { label: 'Paradas en ocasión clara', sections: ['porteros'] },
  cenAt: { label: 'Centros atrapados', sections: ['porteros'] },
  puno: { label: 'Despejes de puños', sections: ['porteros'] },
  penPar: { label: 'Penaltis parados', sections: ['porteros'] },
  fal: { label: 'Faltas cometidas', sections: ['miscelanea'], lowerBetter: true },
  falR: { label: 'Faltas recibidas', sections: ['miscelanea'] },
  ama: { label: 'Amarillas', sections: ['miscelanea'], lowerBetter: true },
  roj: { label: 'Rojas', sections: ['miscelanea'], lowerBetter: true },
  fta: { label: 'Faltas por tarjeta', sections: ['miscelanea'], kind: 'ratio', decimals: 1, calc: (o) => ratio(o.fal, plus(o.ama, o.roj)), min: ['fal', 8] },
  intf: { label: 'Intercepciones por falta', sections: ['miscelanea'], kind: 'ratio', calc: (o) => ratio(o.inter, o.fal), min: ['fal', 5] },
  fj: { label: 'Fueras de juego', sections: ['miscelanea'], lowerBetter: true },
  pp: { label: 'Goles en propia puerta', sections: ['miscelanea'], lowerBetter: true },
});

/** Qué significa cada cuadrante: arriba izquierda, arriba derecha, abajo izquierda, abajo derecha ('' = sin rótulo). */
export type Zones = [string, string, string, string];
export interface Reading {
  title: string;
  x: string;
  y: string;
  zones: Zones;
}

/** Lecturas preparadas: pares de ejes con el rótulo de sus cuadrantes. */
export const READINGS: Record<Level, Record<SectionKey, Reading[]>> = {
  teams: {
    ofensiva: [
      { title: 'Puntería', x: 'tir', y: 'ptp', zones: ['Pocos tiros, buena puntería', 'Muchos y a puerta', '', 'Muchos, pero fuera'] },
      { title: 'Peligrosidad', x: 'tir', y: 'gt', zones: ['Marca con pocos tiros', 'Mucho tiro y gol', '', 'Tira mucho, marca poco'] },
      { title: 'Suerte o pegada', x: 'xgf', y: 'gf', zones: ['Marca más de lo esperado', 'Ataque dominante', 'Ataque pobre', 'Marca menos de lo esperado'] },
      { title: 'Cantidad o calidad', x: 'tir', y: 'xgt', zones: ['Pocos y claros', 'Muchos y claros', 'Pocos y malos', 'Muchos y malos'] },
      { title: 'Remate a puerta', x: 'tp', y: 'gtp', zones: ['Pocos, pero gol', 'Muchos y gol', '', 'Muchos sin premio'] },
    ],
    creacion: [
      { title: 'Posesión con sentido', x: 'pos', y: 'pasTiro', zones: ['Crea sin balón', 'Domina y crea', '', 'Domina sin crear'] },
      { title: 'Estilo de juego', x: 'plar', y: 'pos', zones: ['Toque y control', '', '', 'Juego directo'] },
      { title: 'Juego por bandas', x: 'cen', y: 'pcen', zones: ['Centra poco y bien', 'Centra mucho y bien', '', 'Centra mucho y mal'] },
    ],
    defensiva: [
      { title: 'Solidez defensiva', x: 'inter', y: 'gc', zones: ['Roba poco, encaja mucho', '', '', 'Roba mucho, encaja poco'] },
      { title: 'Lo que concede', x: 'tirC', y: 'xgtC', zones: ['Pocos, pero claros', 'Muchos y claros', 'Pocos y malos', 'Muchos y malos'] },
      { title: 'Merecido o no', x: 'xgc', y: 'gc', zones: ['Encaja más de lo esperado', '', '', 'Encaja menos de lo esperado'] },
      { title: 'Presión y duelo', x: 'recu', y: 'pdue', zones: ['', 'Recupera y gana duelos', '', 'Recupera, pierde duelos'] },
    ],
    porteros: [
      { title: 'Fiabilidad', x: 'tpC', y: 'ppar', zones: ['Poco trabajo, seguro', 'Mucho trabajo, seguro', '', 'Mucho trabajo, inseguro'] },
      { title: 'Puntos que da la portería', x: 'gev', y: 'p0', zones: ['', 'Evita goles y deja a cero', '', ''] },
    ],
    miscelanea: [
      { title: 'Inteligencia', x: 'inter', y: 'fal', zones: ['Falta sin robar', 'Intenso', '', 'Roba sin falta'] },
      { title: 'Caos', x: 'fal', y: 'ama', zones: ['Pocas faltas, muchas tarjetas', '', '', 'Muchas faltas, pocas tarjetas'] },
      { title: 'Faltas: dar y recibir', x: 'fal', y: 'falR', zones: ['Recibe más que comete', '', '', 'Comete más que recibe'] },
    ],
  },
  players: {
    ofensiva: [
      { title: 'Definición', x: 'tir', y: 'gol', zones: ['Marca con pocos tiros', 'Goleador', '', 'Tira mucho, marca poco'] },
      { title: 'xG y xA (Premier)', x: 'xa', y: 'xg', zones: ['Rematador', 'Completo', '', 'Creador'] },
      { title: 'Presencia en el área', x: 'tArea', y: 'gol', zones: ['Letal', 'Goleador de área', '', 'Mucha área, poco gol'] },
      { title: 'Goles y asistencias', x: 'ast', y: 'gol', zones: ['Goleador', 'Completo', '', 'Asistente'] },
    ],
    creacion: [
      { title: 'Creadores', x: 'pasTiro', y: 'ast', zones: ['Asiste con poco', 'Gran creador', '', 'Crea sin premio'] },
      { title: 'Progresión', x: 'cond', y: 'pasTiro', zones: ['Crea sin conducir', 'Conduce y crea', '', 'Conduce sin crear'] },
      { title: 'Seguridad con balón', x: 'pas', y: 'ppas', zones: ['Poco y seguro', 'Mucho y seguro', '', 'Mucho y arriesgado'] },
    ],
    defensiva: [
      { title: 'Robo', x: 'inter', y: 'entOk', zones: ['Gana entradas', 'Corta y gana', '', 'Corta pases'] },
      { title: 'Recuperadores', x: 'recu', y: 'pdue', zones: ['Gana duelos', 'Recupera y gana', '', 'Recupera mucho'] },
    ],
    porteros: [
      { title: 'Fiabilidad', x: 'par', y: 'ppar', zones: ['Poco trabajo, seguro', 'Mucho trabajo, seguro', '', 'Mucho trabajo, inseguro'] },
      { title: 'Portero activo', x: 'inter', y: 'recu', zones: ['', 'Sale a cortar', 'Bajo palos', ''] },
      { title: 'Juego con los pies', x: 'larOk', y: 'ppas', zones: ['Juega en corto', 'Largo y preciso', '', 'Largo y arriesgado'] },
    ],
    miscelanea: [
      { title: 'Inteligencia', x: 'inter', y: 'fal', zones: ['Falta sin robar', 'Intenso', '', 'Roba sin falta'] },
      { title: 'Faltas y amarillas', x: 'fal', y: 'ama', zones: ['Tarjeta fácil', '', '', 'Se libra de tarjetas'] },
      { title: 'Los más castigados', x: 'fal', y: 'falR', zones: ['Recibe muchas', 'Da y recibe', '', 'Comete muchas'] },
    ],
  },
};

/** Métricas de la cabecera de cada sección: se muestra quién las encabeza. */
export const HEADLINES: Record<Level, Record<SectionKey, string[]>> = {
  teams: {
    ofensiva: ['xgf', 'dxg', 'gtp', 'xgt'],
    creacion: ['pasTiro', 'ocCre', 'ppas', 'plar'],
    defensiva: ['xgc', 'gev', 'inter', 'pdue'],
    porteros: ['ppar', 'gev', 'p0', 'parOc'],
    miscelanea: ['fal', 'ama', 'fta', 'intf'],
  },
  players: {
    ofensiva: ['gol', 'ga', 'gt', 'tArea'],
    creacion: ['pasTiro', 'ocCre', 'cond', 'ppas'],
    defensiva: ['inter', 'entOk', 'recu', 'pdue'],
    porteros: ['ppar', 'par', 'inter', 'parOc'],
    miscelanea: ['fal', 'falR', 'ama', 'intf'],
  },
};
/** Métricas "malas" en las que interesa ver quién tiene más. */
export const MOST_WANTED = new Set(['fal', 'ama']);

export const RADAR_METRICS = ['gf', 'xgf', 'tp', 'pasTiro', 'pos', 'inter', 'pdue', 'ppar', 'tirC', 'xgc'];

/** Cruces ataque contra defensa: [etiqueta, lo que genera, lo que concede el rival]. */
export const DUELS: [string, string, string][] = [
  ['Tiros', 'tir', 'tirC'],
  ['Tiros a puerta', 'tp', 'tpC'],
  ['xG', 'xgf', 'xgc'],
  ['Calidad del tiro', 'xgt', 'xgtC'],
  ['Goles', 'gf', 'gc'],
];

/* ---------------- Cálculo ---------------- */

/** Equipo o jugador listo para representar. */
export interface Subject {
  stats: Stats;
  /** Partidos completos jugados (minutos / 90). */
  n90: number;
}

export function valueOf(o: Subject, m: Metric, per90: boolean): number | null {
  const v = m.calc(o.stats);
  if (v === null || !Number.isFinite(v)) return null;
  if (m.min && (o.stats[m.min[0]] ?? 0) < m.min[1]) return null;
  if (!per90 || m.kind !== 'count') return v;
  return o.n90 > 0 ? v / o.n90 : null;
}

export function hasData(m: Metric, rows: readonly Subject[]): boolean {
  return rows.some((o) => m.calc(o.stats) !== null);
}

export function inSection(c: Catalog, s: SectionKey): Metric[] {
  return Object.values(c).filter((m) => m.sections.includes(s));
}

export function mean(values: readonly (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export interface Standing {
  /** 1 = el mejor. */
  rank: number;
  of: number;
  /** 100 = el mejor, 0 = el peor. */
  percentile: number;
}

/** Puesto de un equipo entre sus rivales de liga, siempre por partido. */
export function standing(o: Subject, rivals: readonly Subject[], m: Metric): Standing | null {
  const own = valueOf(o, m, true);
  if (own === null) return null;
  const all = rivals.map((r) => valueOf(r, m, true)).filter((v): v is number => v !== null);
  const better = all.filter((v) => (m.lowerBetter ? v < own - 1e-9 : v > own + 1e-9)).length;
  return { rank: better + 1, of: all.length, percentile: all.length > 1 ? (100 * (all.length - 1 - better)) / (all.length - 1) : 100 };
}
