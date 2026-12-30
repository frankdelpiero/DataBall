/**
 * Piezas internas compartidas por predict() (index.ts) y predictCross() (crossLeague.ts):
 * parámetros, ajuste cacheado de ratings por liga, splits de temporada y líneas de mercado.
 */

import type { LeagueData, Match, MarketLine, TeamSplit, Venue } from '../types';
import { DEFAULT_REFEREE, type RefereeParams } from './cards';
import { blendedGoalsGetter, cornersGetter, fitRatings, yellowGetter, type FittedRatings, type RatingParams } from './ratings';
import { dayValue, matchesBefore } from './shrink';
import { computeSplit, hitRates } from './splits';

export interface ModelParams {
  /** Vida media de la ponderación por recencia (días). */
  halfLifeDays: number;
  /** Encogimiento de la fuerza global de cada equipo hacia su prior (partidos ponderados). */
  kTeam: number;
  /** Encogimiento del split casa/fuera hacia la fuerza global del equipo. */
  kVenue: number;
  /** Iteraciones del ajuste por fuerza de rivales. */
  iterations: number;
  /** Peso de los tiros a puerta frente a los goles al ajustar ataque y defensa (0 = solo goles). */
  sotWeight: number;
  /** Parámetro de Dixon-Coles (negativo = más 0-0/1-1). */
  rho: number;
  /** Prior de ataque/defensa (goles) para equipos sin datos en la temporada anterior (ascendidos). */
  promotedAtt: number;
  promotedDef: number;
  /** Multiplicador de kTeam y kVenue para córners y amarillas (más ruido por partido que señal por equipo). */
  kScaleCorners: number;
  kScaleCards: number;
  /** Mínimo del parámetro r de la binomial negativa (córners / amarillas). */
  cornerSizeMin: number;
  cardSizeMin: number;
  /**
   * Ajuste al nivel de la temporada en curso (córners / amarillas): el total esperado se
   * multiplica por (media de la temporada / media ponderada del ajuste), encogido hacia 1
   * con este peso en partidos. 0 = sin ajuste.
   */
  levelKCorners: number;
  levelKCards: number;
  referee: RefereeParams;
}

/**
 * Valores ajustados con scripts/backtest.ts (11 ligas europeas, 2025-26 y 2026-27,
 * ~3800 partidos desde la jornada 8). El encogimiento casa/fuera alto (kVenue) indica
 * que la mayor parte de la diferencia entre splits es ruido; con muestras grandes el
 * split sigue pesando.
 */
export const DEFAULT_PARAMS: ModelParams = {
  halfLifeDays: 180,
  kTeam: 15,
  kVenue: 24,
  iterations: 10,
  sotWeight: 0.5,
  rho: -0.05,
  promotedAtt: 0.9,
  promotedDef: 1.2,
  kScaleCorners: 4,
  kScaleCards: 2,
  cornerSizeMin: 8,
  cardSizeMin: 6,
  levelKCorners: 0,
  levelKCards: 0,
  referee: DEFAULT_REFEREE,
};

export interface FitBundle {
  matches: Match[];
  currentSeason: string | null;
  goals: FittedRatings | null;
  corners: FittedRatings | null;
  cards: FittedRatings | null;
  goalPrior: (team: string) => { att: number; def: number };
}

/** Caché por array de partidos de la liga → (fecha de corte + parámetros). */
const CACHE = new WeakMap<readonly Match[], Map<string, FitBundle>>();
const CACHE_MAX = 64;

export function resolveParams(p?: Partial<ModelParams>): ModelParams {
  return { ...DEFAULT_PARAMS, ...p, referee: { ...DEFAULT_PARAMS.referee, ...(p?.referee ?? {}) } };
}

function scaleK(rp: RatingParams, m: number): RatingParams {
  return { ...rp, kTeam: rp.kTeam * m, kVenue: rp.kVenue * m };
}

export function getBundle(data: LeagueData, cutDay: string, p: ModelParams): FitBundle {
  const key = `${cutDay}|${p.halfLifeDays}|${p.kTeam}|${p.kVenue}|${p.iterations}|${p.sotWeight}|${p.promotedAtt}|${p.promotedDef}|${p.kScaleCorners}|${p.kScaleCards}`;
  let byKey = CACHE.get(data.matches);
  if (!byKey) {
    byKey = new Map();
    CACHE.set(data.matches, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;

  const matches = matchesBefore(data.matches, cutDay);
  const seasons = [...new Set(matches.map((m) => m.season))].sort();
  const currentSeason = seasons.length ? seasons[seasons.length - 1] : null;
  const prevSeason = seasons.length > 1 ? seasons[seasons.length - 2] : null;
  const prevTeams = new Set<string>();
  if (prevSeason) for (const m of matches) if (m.season === prevSeason) prevTeams.add(m.home).add(m.away);
  const goalPrior = (team: string) =>
    prevSeason && !prevTeams.has(team) ? { att: p.promotedAtt, def: p.promotedDef } : { att: 1, def: 1 };

  const refMs = dayValue(cutDay);
  const rp = { halfLifeDays: p.halfLifeDays, kTeam: p.kTeam, kVenue: p.kVenue, iterations: p.iterations };
  const bundle: FitBundle = {
    matches,
    currentSeason,
    goals: fitRatings(matches, blendedGoalsGetter(matches, p.sotWeight), refMs, rp, goalPrior),
    corners: fitRatings(matches, cornersGetter, refMs, scaleK(rp, p.kScaleCorners)),
    cards: fitRatings(matches, yellowGetter, refMs, scaleK(rp, p.kScaleCards)),
    goalPrior,
  };
  if (byKey.size >= CACHE_MAX) byKey.delete(byKey.keys().next().value as string);
  byKey.set(key, bundle);
  return bundle;
}

export function seasonSplit(matches: readonly Match[], team: string, venue: Venue, season: string | null): TeamSplit {
  if (season !== null) {
    const s = computeSplit(matches, team, venue, { season });
    if (s.played > 0) return s;
  }
  // Sin partidos en la temporada actual: última temporada del equipo en ese contexto.
  const all = computeSplit(matches, team, venue);
  if (all.played === 0) return all;
  const own = matches.filter((m) => (venue === 'home' ? m.home === team : venue === 'away' ? m.away === team : m.home === team || m.away === team));
  return computeSplit(matches, team, venue, { season: own[own.length - 1].season });
}

/**
 * Líneas de mercado con histórico estilo AdamChoi: local en casa (homeMatches) y
 * visitante fuera (awayMatches). En predict() ambos son la misma liga; en el modo
 * europeo cada equipo usa los partidos de su propia liga.
 */
export function marketLines(
  over: { line: number; pOver: number }[],
  homeMatches: readonly Match[],
  awayMatches: readonly Match[],
  home: string,
  away: string,
  statFn: (m: Match) => number | null,
): MarketLine[] {
  return over.map(({ line, pOver }) => ({
    line,
    pOver,
    homeHistory: hitRates(homeMatches, home, 'home', statFn, line),
    awayHistory: hitRates(awayMatches, away, 'away', statFn, line),
  }));
}

/**
 * Factor de nivel de la temporada en curso para un total (córners o amarillas).
 * Devuelve 1 si k ≤ 0 o no hay partidos de la temporada con dato.
 */
export function seasonLevel(
  matches: readonly Match[],
  season: string | null,
  get: (m: Match) => [number, number] | null,
  fitMean: number,
  k: number,
): number {
  if (k <= 0 || !season || fitMean <= 0) return 1;
  let n = 0, sum = 0;
  for (const m of matches) {
    if (m.season !== season) continue;
    const v = get(m);
    if (!v) continue;
    n++;
    sum += v[0] + v[1];
  }
  if (n === 0) return 1;
  const ratio = sum / n / fitMean;
  return (n * ratio + k) / (n + k);
}

export function reliabilityOf(minPlayed: number): 'alta' | 'media' | 'baja' {
  return minPlayed >= 10 ? 'alta' : minPlayed >= 5 ? 'media' : 'baja';
}
