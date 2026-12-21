/**
 * "Modo europeo": cruce entre equipos de LIGAS DISTINTAS (Champions, Europa League,
 * Conference, amistosos…) a partir de los datos domésticos de cada uno.
 *
 * Idea: ratings.ts da, para cada equipo, fuerzas relativas a la media de SU liga
 * (ataque/defensa separados en casa y fuera). Para compararlas entre ligas se pasan
 * a una escala común (Premier League = 1) con el nivel de la liga, s:
 *
 *   ataque*  = ataque  · s^α          defensa* = defensa / s^α     (defensa = goles concedidos, >1 peor)
 *   λ_local  = baseH · ataqueCasa*(A) · defensaFuera*(B)
 *   λ_visit  = baseA · ataqueFuera*(B) · defensaCasa*(A)
 *
 * con α = 0.8: un equipo medio de una liga s = 0.8 contra uno medio de una liga s = 1
 * en campo neutral pierde ≈ 0.5 goles de diferencia esperada (≈ 0.45 si es local),
 * y uno medio de Portugal (0.72) o Escocia (0.52) frente a uno medio de la Premier,
 * ≈ 0.8 y ≈ 1.5 goles: en línea con las diferencias de Elo de clubelo.com entre medias
 * de liga (~100 Elo ≈ 0.4 goles).
 *
 * Base de goles: mezcla 50/50 de una media UEFA de referencia (2.80 goles por partido,
 * en el orden de las fases de liga/grupos recientes con rivales de nivel parecido) y de
 * la media de goles de las dos ligas (para conservar algo del "ambiente" goleador de cada
 * una). Ventaja de campo algo menor que la doméstica: el local se lleva el 54.5 % de los
 * goles esperados (≈ 1.20 ratio) frente al ~55–56 % de las grandes ligas.
 *
 * Córners: fuerzas propias (a favor / en contra, casa / fuera) relativas a su liga,
 * con base = media de las dos ligas y un ajuste suave por dominio (s_A/s_B)^0.3 (el
 * equipo superior pisa más campo rival). Amarillas: igual, con base mezcla 60/40 de
 * 4.0 amarillas totales (nivel UEFA, parecido a la Premier y por debajo de LaLiga) y la
 * media de las dos ligas; árbitro (si aparece en los datos de alguna de las dos ligas)
 * y agresividad de las fichas de estilo como en predict(). Si a alguno de los dos le
 * faltan datos de córners/tarjetas, ese mercado es null.
 */

import type { Fixture, LeagueData, Match, Prediction, StyleFile } from '../types';
import { CARD_LINES, CORNER_LINES, GOAL_LINES } from '../types';
import { aggressionFactor, refereeFactor } from './cards';
import { getBundle, marketLines, reliabilityOf, resolveParams, seasonSplit, type FitBundle, type ModelParams } from './core';
import { leagueSize } from './corners';
import { goalsFromLambdas } from './goals';
import { predict } from './index';
import { negBinPOver } from './poisson';
import { ratingOf, type FittedRatings, type TeamRating } from './ratings';
import { totalCorners, totalGoals, totalYellow } from './splits';

/**
 * Nivel de cada liga (multiplicador de calidad, Premier League = 1.00).
 *
 * Criterio:
 *  - Primeras divisiones europeas: ranking de coeficientes UEFA por asociación
 *    (suma de las 5 últimas temporadas, el más reciente que conozco: 2021-22 → 2025-26,
 *    aprox. ENG 115, ITA 100, ESP 96, GER 88, FRA 81, NED 69, POR 66, BEL 59, TUR 50,
 *    CZE 49, GRE 47, POL 46, NOR 44, DEN 42, AUT 40, SUI 37, SCO 36, SWE 33, CRO 30,
 *    ROU 26, IRL 18, FIN 16), convertido como s ≈ (coef/coef_ENG)^0.6 (el
 *    coeficiente mide sobre todo a los 4–7 clubes que juegan en Europa y crece más que
 *    proporcionalmente con el nivel; el exponente 0.6 se eligió para que los cruces
 *    reales de prueba —Arsenal–Benfica, Inter–Celtic— den favoritos creíbles: con 0.45
 *    los grandes de ligas medias, muy dominantes en su liga, salían sobrevalorados). Retocado a mano con la media de la liga en los
 *    Power Rankings de Opta / clubelo.com (p. ej. Escocia baja algo: Celtic y Rangers
 *    tiran del coeficiente pero el resto de la liga es flojo; Rusia, excluida de UEFA
 *    desde 2022, por su nivel anterior y Elo).
 *  - Segundas divisiones: 0.62–0.73 de su primera (la Championship y la 2. Bundesliga
 *    en la parte alta); terceras y siguientes, escalonadas por debajo.
 *  - Ligas no europeas: media de liga en Opta Power Rankings / clubelo (Brasil al
 *    nivel de Portugal/Países Bajos; Argentina, MLS, Liga MX, Arabia y Japón en la
 *    franja de Turquía–Suiza; resto por debajo).
 *  - uefa-*: nivel medio aproximado de los participantes (solo por completitud: esas
 *    competiciones no tienen datos domésticos propios).
 */
export const LEAGUE_STRENGTH: Record<string, number> = {
  // España
  'esp-1': 0.92,
  'esp-2': 0.63,
  'esp-3a': 0.45,
  'esp-3b': 0.45,
  // Inglaterra
  'eng-1': 1.0,
  'eng-2': 0.72,
  'eng-3': 0.55,
  'eng-4': 0.45,
  'eng-5': 0.38,
  // Italia
  'ita-1': 0.91,
  'ita-2': 0.6,
  // Alemania
  'ger-1': 0.88,
  'ger-2': 0.64,
  'ger-3': 0.5,
  // Francia
  'fra-1': 0.84,
  'fra-2': 0.58,
  // Resto de Europa
  'ned-1': 0.74,
  'ned-2': 0.47,
  'por-1': 0.72,
  'por-2': 0.46,
  'bel-1': 0.68,
  'sco-1': 0.52,
  'sco-2': 0.37,
  'sco-3': 0.3,
  'sco-4': 0.25,
  'tur-1': 0.64,
  'gre-1': 0.61,
  'aut-1': 0.6,
  'sui-1': 0.58,
  'den-1': 0.6,
  'nor-1': 0.58,
  'swe-1': 0.55,
  'pol-1': 0.59,
  'cze-1': 0.62,
  'cro-1': 0.53,
  'rou-1': 0.48,
  'irl-1': 0.38,
  'fin-1': 0.38,
  'rus-1': 0.6,
  // UEFA (nivel medio de los participantes; no se usan como liga doméstica)
  'uefa-cl': 0.88,
  'uefa-el': 0.72,
  'uefa-ecl': 0.62,
  // América
  'usa-1': 0.62,
  'mex-1': 0.62,
  'bra-1': 0.72,
  'bra-2': 0.5,
  'arg-1': 0.64,
  'col-1': 0.52,
  'chi-1': 0.5,
  // Asia / Oceanía
  'jpn-1': 0.6,
  'kor-1': 0.55,
  'sau-1': 0.6,
  'aus-1': 0.47,
  'chn-1': 0.46,
};

/** Nivel para ligas que no estén en la tabla. */
const UNKNOWN_STRENGTH = 0.5;

export function leagueStrength(leagueId: string): number {
  return LEAGUE_STRENGTH[leagueId] ?? UNKNOWN_STRENGTH;
}

/** Constantes del modo europeo (ver comentario de cabecera). */
export const CROSS_DEFAULTS = {
  /** Exponente del nivel de liga sobre ataque y defensa. */
  alpha: 0.8,
  /** Goles totales de referencia en competición UEFA entre rivales del mismo nivel. */
  uefaGoalsTotal: 2.8,
  /** Peso de la referencia UEFA frente a la media de goles de las dos ligas. */
  uefaGoalsWeight: 0.5,
  /** Cuota del local en los goles esperados (ventaja de campo algo menor que en liga). */
  homeGoalShare: 0.545,
  /** Exponente del ajuste por dominio en córners. */
  cornerAlpha: 0.3,
  /** Amarillas totales de referencia en competición UEFA. */
  uefaYellowTotal: 4.0,
  uefaYellowWeight: 0.6,
} as const;

export interface CrossSide {
  data: LeagueData;
  team: string;
  styles?: StyleFile | null;
}

export interface CrossOptions {
  /** Fecha del partido: solo se usan partidos anteriores a este día. */
  date: string;
  referee?: string | null;
  params?: Partial<ModelParams>;
  /** Líneas a calcular (por defecto GOAL_LINES, CORNER_LINES y CARD_LINES). */
  lines?: { goals?: readonly number[]; corners?: readonly number[]; cards?: readonly number[] };
}

const mean2 = (a: number, b: number) => (a + b) / 2;

/** Rating del equipo solo si tiene datos en ese ajuste (null si no aparece). */
function ownRating(fit: FittedRatings | null, team: string): TeamRating | null {
  if (!fit || fit.n === 0) return null;
  return fit.teams.get(team) ?? null;
}

interface CountOut {
  home: number;
  away: number;
  total: number;
  over: { line: number; pOver: number }[];
}

function countMarket(
  fitH: FittedRatings,
  fitA: FittedRatings,
  rH: TeamRating,
  rA: TeamRating,
  baseH: number,
  baseA: number,
  mulH: number,
  mulA: number,
  sizeMin: number,
  lines: readonly number[],
): CountOut {
  const eh = baseH * rH.homeFor * rA.awayAgainst * mulH;
  const ea = baseA * rA.awayFor * rH.homeAgainst * mulA;
  const total = eh + ea;
  const size = mean2(leagueSize(fitH, sizeMin, 1e4), leagueSize(fitA, sizeMin, 1e4));
  return { home: eh, away: ea, total, over: lines.map((line) => ({ line, pOver: negBinPOver(total, size, line) })) };
}

export function predictCross(home: CrossSide, away: CrossSide, opts: CrossOptions): Prediction {
  const cutDay = opts.date.slice(0, 10);

  // Misma liga → modelo doméstico normal.
  if (home.data === away.data || home.data.league.id === away.data.league.id) {
    const fixture: Fixture = {
      id: `cross-${cutDay}-${home.team}-${away.team}`,
      date: opts.date,
      home: home.team,
      away: away.team,
      referee: opts.referee ?? null,
      round: null,
    };
    return predict(home.data, fixture, {
      styles: home.styles ?? away.styles ?? null,
      asOf: opts.date,
      params: opts.params,
      lines: opts.lines,
    });
  }

  const p = resolveParams(opts.params);
  const K = CROSS_DEFAULTS;
  const bH: FitBundle = getBundle(home.data, cutDay, p);
  const bA: FitBundle = getBundle(away.data, cutDay, p);
  const sH = leagueStrength(home.data.league.id);
  const sA = leagueStrength(away.data.league.id);
  const mH = Math.pow(sH, K.alpha);
  const mA = Math.pow(sA, K.alpha);

  // ---------------- Goles ----------------
  const leagueGoals = (b: FitBundle) => (b.goals ? b.goals.muH + b.goals.muA : K.uefaGoalsTotal);
  const goalsTotal = K.uefaGoalsWeight * K.uefaGoalsTotal + (1 - K.uefaGoalsWeight) * mean2(leagueGoals(bH), leagueGoals(bA));
  const baseH = goalsTotal * K.homeGoalShare;
  const baseA = goalsTotal * (1 - K.homeGoalShare);
  const goalRating = (b: FitBundle, team: string) =>
    b.goals ? ratingOf(b.goals, team, b.goalPrior(team)) : { homeFor: 1, awayFor: 1, homeAgainst: 1, awayAgainst: 1 };
  const gH = goalRating(bH, home.team);
  const gA = goalRating(bA, away.team);
  const lambdaHome = baseH * (gH.homeFor * mH) * (gA.awayAgainst / mA);
  const lambdaAway = baseA * (gA.awayFor * mA) * (gH.homeAgainst / mH);
  const g = goalsFromLambdas(lambdaHome, lambdaAway, p.rho, opts.lines?.goals ?? GOAL_LINES);

  // ---------------- Córners ----------------
  let c: CountOut | null = null;
  const cH = ownRating(bH.corners, home.team);
  const cA = ownRating(bA.corners, away.team);
  if (bH.corners && bA.corners && cH && cA) {
    const dom = Math.pow(sH / sA, K.cornerAlpha);
    c = countMarket(
      bH.corners,
      bA.corners,
      cH,
      cA,
      mean2(bH.corners.muH, bA.corners.muH),
      mean2(bH.corners.muA, bA.corners.muA),
      dom,
      1 / dom,
      p.cornerSizeMin,
      opts.lines?.corners ?? CORNER_LINES,
    );
  }

  // ---------------- Amarillas ----------------
  let y: CountOut | null = null;
  let refF: number | null = null;
  const yH = ownRating(bH.cards, home.team);
  const yA = ownRating(bA.cards, away.team);
  if (bH.cards && bA.cards && yH && yA) {
    const fH = bH.cards;
    const fA = bA.cards;
    const leagueTotal = mean2(fH.muH + fH.muA, fA.muH + fA.muA);
    const homeShare = mean2(fH.muH / (fH.muH + fH.muA), fA.muH / (fA.muH + fA.muA));
    const total = K.uefaYellowWeight * K.uefaYellowTotal + (1 - K.uefaYellowWeight) * leagueTotal;
    const both: Match[] = [...bH.matches, ...bA.matches];
    refF = refereeFactor(both, opts.referee, p.referee)?.factor ?? null;
    const rf = refF ?? 1;
    y = countMarket(
      fH,
      fA,
      yH,
      yA,
      total * homeShare,
      total * (1 - homeShare),
      rf * aggressionFactor(home.styles, home.team),
      rf * aggressionFactor(away.styles, away.team),
      p.cardSizeMin,
      opts.lines?.cards ?? CARD_LINES,
    );
  }

  // ---------------- Splits e históricos (cada uno en su liga) ----------------
  const splits = {
    homeAtHome: seasonSplit(bH.matches, home.team, 'home', bH.currentSeason),
    awayAway: seasonSplit(bA.matches, away.team, 'away', bA.currentSeason),
    homeAll: seasonSplit(bH.matches, home.team, 'all', bH.currentSeason),
    awayAll: seasonSplit(bA.matches, away.team, 'all', bA.currentSeason),
  };
  const minPlayed = Math.min(splits.homeAtHome.played, splits.awayAway.played);

  return {
    home: home.team,
    away: away.team,
    lambdaHome,
    lambdaAway,
    pHome: g.pHome,
    pDraw: g.pDraw,
    pAway: g.pAway,
    pBtts: g.pBtts,
    topScores: g.topScores,
    goals: marketLines(g.over, bH.matches, bA.matches, home.team, away.team, totalGoals),
    corners: c ? marketLines(c.over, bH.matches, bA.matches, home.team, away.team, totalCorners) : null,
    cards: y ? marketLines(y.over, bH.matches, bA.matches, home.team, away.team, totalYellow) : null,
    expectedCorners: c ? { home: c.home, away: c.away, total: c.total } : null,
    expectedYellow: y ? { home: y.home, away: y.away, total: y.total } : null,
    refereeFactor: y ? refF : null,
    splits,
    reliability: reliabilityOf(minPlayed),
  };
}
