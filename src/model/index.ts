/**
 * API pública del modelo de pronósticos.
 *
 *   predict(data, fixture, { styles, asOf, params })  → Prediction
 *   predictCross(home, away, { date, referee, params }) → Prediction (equipos de ligas distintas)
 *   leagueAverages(data, { season, asOf })            → LeagueAverages
 */

import type { Fixture, LeagueData, Match, Prediction, StyleFile } from '../types';
import { CARD_LINES, CORNER_LINES, GOAL_LINES } from '../types';
import { cardsModel, refereeFactor } from './cards';
import { cornersModel } from './corners';
import { getBundle, marketLines, reliabilityOf, resolveParams, seasonLevel, seasonSplit, type ModelParams } from './core';
import { goalsFromLambdas } from './goals';
import { cornersGetter, expectedPair, goalsGetter, ratingOf, yellowGetter } from './ratings';
import { matchesBefore } from './shrink';
import { totalCorners, totalGoals, totalYellow } from './splits';

export { DEFAULT_PARAMS, type ModelParams } from './core';

export interface PredictOptions {
  styles?: StyleFile | null;
  /** Solo se usan partidos anteriores a esta fecha (backtesting). */
  asOf?: string;
  params?: Partial<ModelParams>;
  /** Líneas a calcular (por defecto GOAL_LINES, CORNER_LINES y CARD_LINES). */
  lines?: { goals?: readonly number[]; corners?: readonly number[]; cards?: readonly number[] };
}

export function predict(data: LeagueData, fixture: Fixture, opts: PredictOptions = {}): Prediction {
  const p = resolveParams(opts.params);
  const cutDay = (opts.asOf ?? fixture.date).slice(0, 10);
  const b = getBundle(data, cutDay, p);
  const { home, away } = fixture;

  // Goles
  let lambdaHome = 1.4;
  let lambdaAway = 1.1;
  if (b.goals) {
    [lambdaHome, lambdaAway] = expectedPair(
      b.goals,
      ratingOf(b.goals, home, b.goalPrior(home)),
      ratingOf(b.goals, away, b.goalPrior(away)),
    );
  }
  const g = goalsFromLambdas(lambdaHome, lambdaAway, p.rho, opts.lines?.goals ?? GOAL_LINES);

  // Córners
  const c = cornersModel(b.corners, home, away, {
    sizeMin: p.cornerSizeMin,
    lines: opts.lines?.corners ?? CORNER_LINES,
    level: b.corners ? seasonLevel(b.matches, b.currentSeason, cornersGetter, b.corners.totalMean, p.levelKCorners) : 1,
  });

  // Amarillas
  const ref = b.cards ? refereeFactor(b.matches, fixture.referee, p.referee) : null;
  const y = cardsModel(b.cards, home, away, {
    refFactor: ref?.factor ?? null,
    styles: opts.styles,
    sizeMin: p.cardSizeMin,
    lines: opts.lines?.cards ?? CARD_LINES,
    level: b.cards ? seasonLevel(b.matches, b.currentSeason, yellowGetter, b.cards.totalMean, p.levelKCards) : 1,
  });

  const splits = {
    homeAtHome: seasonSplit(b.matches, home, 'home', b.currentSeason),
    awayAway: seasonSplit(b.matches, away, 'away', b.currentSeason),
    homeAll: seasonSplit(b.matches, home, 'all', b.currentSeason),
    awayAll: seasonSplit(b.matches, away, 'all', b.currentSeason),
  };
  const minPlayed = Math.min(splits.homeAtHome.played, splits.awayAway.played);

  return {
    home,
    away,
    lambdaHome,
    lambdaAway,
    pHome: g.pHome,
    pDraw: g.pDraw,
    pAway: g.pAway,
    pBtts: g.pBtts,
    topScores: g.topScores,
    goals: marketLines(g.over, b.matches, b.matches, home, away, totalGoals),
    corners: c ? marketLines(c.over, b.matches, b.matches, home, away, totalCorners) : null,
    cards: y ? marketLines(y.over, b.matches, b.matches, home, away, totalYellow) : null,
    expectedCorners: c ? { home: c.home, away: c.away, total: c.total } : null,
    expectedYellow: y ? { home: y.home, away: y.away, total: y.total } : null,
    refereeFactor: y ? (ref?.factor ?? null) : null,
    splits,
    reliability: reliabilityOf(minPlayed),
  };
}

/* ---------------------------- Medias de liga ---------------------------- */

export interface StatAverages {
  /** Partidos con dato. */
  n: number;
  home: number;
  away: number;
  total: number;
  over: { line: number; rate: number }[];
}

export interface LeagueAverages {
  season: string | null;
  matches: number;
  goals: StatAverages;
  corners: StatAverages | null;
  yellow: StatAverages | null;
  pHomeWin: number;
  pDraw: number;
  pAwayWin: number;
  pBtts: number;
}

function statAverages(
  matches: readonly Match[],
  get: (m: Match) => [number, number] | null,
  lines: readonly number[],
): StatAverages | null {
  let n = 0, h = 0, a = 0;
  const hits = lines.map(() => 0);
  for (const m of matches) {
    const v = get(m);
    if (!v) continue;
    n++;
    h += v[0];
    a += v[1];
    lines.forEach((l, i) => {
      if (v[0] + v[1] > l) hits[i]++;
    });
  }
  if (n === 0) return null;
  return {
    n,
    home: h / n,
    away: a / n,
    total: (h + a) / n,
    over: lines.map((line, i) => ({ line, rate: hits[i] / n })),
  };
}

/**
 * Medias de la liga para mostrar en la interfaz.
 * Por defecto: temporada más reciente con partidos; `season: 'all'` usa todo el dataset.
 */
export function leagueAverages(
  data: LeagueData,
  opts: { season?: string | 'all'; asOf?: string } = {},
): LeagueAverages {
  let ms = matchesBefore(data.matches, opts.asOf);
  let season: string | null = null;
  if (opts.season !== 'all') {
    const seasons = [...new Set(ms.map((m) => m.season))].sort();
    season = opts.season ?? (seasons.length ? seasons[seasons.length - 1] : null);
    ms = ms.filter((m) => m.season === season);
  }
  const n = ms.length;
  const goals = statAverages(ms, goalsGetter, GOAL_LINES) ?? {
    n: 0,
    home: 0,
    away: 0,
    total: 0,
    over: GOAL_LINES.map((line) => ({ line, rate: 0 })),
  };
  return {
    season,
    matches: n,
    goals,
    corners: statAverages(ms, cornersGetter, CORNER_LINES),
    yellow: statAverages(ms, yellowGetter, CARD_LINES),
    pHomeWin: n ? ms.filter((m) => m.homeGoals > m.awayGoals).length / n : 0,
    pDraw: n ? ms.filter((m) => m.homeGoals === m.awayGoals).length / n : 0,
    pAwayWin: n ? ms.filter((m) => m.homeGoals < m.awayGoals).length / n : 0,
    pBtts: n ? ms.filter((m) => m.homeGoals > 0 && m.awayGoals > 0).length / n : 0,
  };
}

export interface LeagueRates {
  goals: { line: number; rate: number }[];
  corners: { line: number; rate: number }[] | null;
  cards: { line: number; rate: number }[] | null;
}

/**
 * Frecuencia de cada línea en la liga antes de `asOf`, con todas las temporadas disponibles:
 * la referencia contra la que se compara una recomendación. En un cruce, la media de las dos.
 */
export function leagueRates(home: LeagueData, away: LeagueData = home, asOf?: string): LeagueRates {
  const a = leagueAverages(home, { season: 'all', asOf });
  const b = away === home ? a : leagueAverages(away, { season: 'all', asOf });
  const mix = (x: StatAverages | null, y: StatAverages | null) => {
    if (!x || !x.n || !y || !y.n) return null;
    return x.over.map((o, i) => ({ line: o.line, rate: (o.rate + y.over[i].rate) / 2 }));
  };
  return { goals: mix(a.goals, b.goals) ?? [], corners: mix(a.corners, b.corners), cards: mix(a.yellow, b.yellow) };
}

export { computeSplit, hitRates, totalGoals, totalCorners, totalYellow } from './splits';
export { poissonPmf, poissonCdf, pOver, negBinPmf, negBinPOver } from './poisson';
export { goalsFromLambdas, scoreMatrix } from './goals';
export { refereeFactor, aggressionFactor } from './cards';
export { predictCross, leagueStrength, LEAGUE_STRENGTH, CROSS_DEFAULTS, type CrossSide, type CrossOptions } from './crossLeague';
