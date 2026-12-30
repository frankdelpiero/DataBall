/**
 * Motor genérico de fuerzas multiplicativas con separación local/visitante.
 *
 * Para una estadística con valor del local h y del visitante a (goles, córners,
 * amarillas) se estiman, por equipo:
 *   homeFor      – lo que produce jugando en casa     (relativo a μH)
 *   homeAgainst  – lo que concede/provoca en casa     (relativo a μA)
 *   awayFor      – lo que produce jugando fuera       (relativo a μA)
 *   awayAgainst  – lo que concede/provoca fuera       (relativo a μH)
 * de modo que   E[h] = μH · homeFor(A) · awayAgainst(B)
 *               E[a] = μA · awayFor(B) · homeAgainst(A).
 *
 * Estimación: iteración de punto fijo (ajuste proporcional) que corrige por la
 * fuerza de los rivales, con pesos por recencia y encogimiento jerárquico:
 *   venue-split  →  fuerza global del equipo (casa+fuera)  →  prior (1 o el de ascendido).
 * Coste O(iteraciones × partidos): < 2 ms para 800 partidos.
 */

import type { Match } from '../types';
import { dayValue, recencyWeight } from './shrink';

export interface RatingParams {
  /** Vida media del peso por recencia, en días. */
  halfLifeDays: number;
  /** Encogimiento de la fuerza global del equipo hacia el prior (en partidos ponderados). */
  kTeam: number;
  /** Encogimiento del split casa/fuera hacia la fuerza global del equipo. */
  kVenue: number;
  iterations: number;
}

export interface TeamRating {
  homeFor: number;
  homeAgainst: number;
  awayFor: number;
  awayAgainst: number;
  /** Peso acumulado (Σw) de partidos en casa / fuera. */
  wHome: number;
  wAway: number;
  nHome: number;
  nAway: number;
}

export interface FittedRatings {
  /** Medias ponderadas de la liga (local / visitante), ya calibradas. */
  muH: number;
  muA: number;
  /** Media y varianza ponderadas del total del partido (h + a). */
  totalMean: number;
  totalVar: number;
  /** Partidos usados (con dato). */
  n: number;
  teams: Map<string, TeamRating>;
}

export type StatGetter = (m: Match) => [number, number] | null;

export const goalsGetter: StatGetter = (m) => [m.homeGoals, m.awayGoals];
/**
 * Goles para ajustar las fuerzas: mezcla los goles marcados con los que cabría esperar de los
 * tiros a puerta (tiros × goles por tiro a puerta de la propia liga). Los tiros varían menos de un
 * partido a otro que los goles. Si un partido no tiene el dato, cuentan solo sus goles.
 */
export function blendedGoalsGetter(matches: readonly Match[], weight: number): StatGetter {
  let goals = 0, shots = 0;
  for (const m of matches) {
    if (m.homeShotsOnTarget == null || m.awayShotsOnTarget == null) continue;
    goals += m.homeGoals + m.awayGoals;
    shots += m.homeShotsOnTarget + m.awayShotsOnTarget;
  }
  if (weight <= 0 || shots === 0) return goalsGetter;
  const perShot = goals / shots;
  return (m) =>
    m.homeShotsOnTarget == null || m.awayShotsOnTarget == null
      ? goalsGetter(m)
      : [
          (1 - weight) * m.homeGoals + weight * m.homeShotsOnTarget * perShot,
          (1 - weight) * m.awayGoals + weight * m.awayShotsOnTarget * perShot,
        ];
}

export const cornersGetter: StatGetter = (m) =>
  m.homeCorners === null || m.awayCorners === null ? null : [m.homeCorners, m.awayCorners];
export const yellowGetter: StatGetter = (m) =>
  m.homeYellow === null || m.awayYellow === null ? null : [m.homeYellow, m.awayYellow];

/**
 * @param matches  partidos ya filtrados (anteriores a la fecha de referencia)
 * @param refMs    fecha de referencia para la recencia
 * @param priorFor fuerza a priori (ataque, defensa) por equipo; por defecto 1/1
 */
export function fitRatings(
  matches: readonly Match[],
  get: StatGetter,
  refMs: number,
  p: RatingParams,
  priorFor?: (team: string) => { att: number; def: number },
): FittedRatings | null {
  const idx = new Map<string, number>();
  const names: string[] = [];
  const hi: number[] = [];
  const ai: number[] = [];
  const hv: number[] = [];
  const av: number[] = [];
  const wv: number[] = [];
  for (const m of matches) {
    const v = get(m);
    if (!v) continue;
    let i = idx.get(m.home);
    if (i === undefined) {
      i = names.length;
      idx.set(m.home, i);
      names.push(m.home);
    }
    let j = idx.get(m.away);
    if (j === undefined) {
      j = names.length;
      idx.set(m.away, j);
      names.push(m.away);
    }
    hi.push(i);
    ai.push(j);
    hv.push(v[0]);
    av.push(v[1]);
    wv.push(recencyWeight(dayValue(m.date), refMs, p.halfLifeDays));
  }
  const n = hv.length;
  if (n === 0) return null;

  let sw = 0, sh = 0, sa = 0;
  for (let t = 0; t < n; t++) {
    sw += wv[t];
    sh += wv[t] * hv[t];
    sa += wv[t] * av[t];
  }
  const muH = sh / sw;
  const muA = sa / sw;
  const totalMean = muH + muA;
  let sv = 0;
  for (let t = 0; t < n; t++) sv += wv[t] * (hv[t] + av[t] - totalMean) ** 2;
  const totalVar = sv / sw;

  const T = names.length;
  const priorAtt = new Float64Array(T).fill(1);
  const priorDef = new Float64Array(T).fill(1);
  if (priorFor) {
    for (let i = 0; i < T; i++) {
      const pr = priorFor(names[i]);
      priorAtt[i] = pr.att;
      priorDef[i] = pr.def;
    }
  }
  let hf = Float64Array.from(priorAtt);
  let af = Float64Array.from(priorAtt);
  let ha = Float64Array.from(priorDef);
  let aa = Float64Array.from(priorDef);

  const wHome = new Float64Array(T);
  const wAway = new Float64Array(T);
  const nHome = new Int32Array(T);
  const nAway = new Int32Array(T);
  for (let t = 0; t < n; t++) {
    wHome[hi[t]] += wv[t];
    wAway[ai[t]] += wv[t];
    nHome[hi[t]]++;
    nAway[ai[t]]++;
  }
  const mBar = (muH + muA) / 2;
  const safeMuH = muH > 0 ? muH : 1e-9;
  const safeMuA = muA > 0 ? muA : 1e-9;

  for (let it = 0; it < p.iterations; it++) {
    const Ohf = new Float64Array(T), Ehf = new Float64Array(T);
    const Oaf = new Float64Array(T), Eaf = new Float64Array(T);
    const Oha = new Float64Array(T), Eha = new Float64Array(T);
    const Oaa = new Float64Array(T), Eaa = new Float64Array(T);
    for (let t = 0; t < n; t++) {
      const i = hi[t], j = ai[t], w = wv[t];
      Ohf[i] += w * hv[t];
      Ehf[i] += w * safeMuH * aa[j];
      Oaa[j] += w * hv[t];
      Eaa[j] += w * safeMuH * hf[i];
      Oaf[j] += w * av[t];
      Eaf[j] += w * safeMuA * ha[i];
      Oha[i] += w * av[t];
      Eha[i] += w * safeMuA * af[j];
    }
    const nhf = new Float64Array(T), naf = new Float64Array(T);
    const nha = new Float64Array(T), naa = new Float64Array(T);
    for (let i = 0; i < T; i++) {
      const kT = p.kTeam * mBar;
      const att = (Ohf[i] + Oaf[i] + kT * priorAtt[i]) / (Ehf[i] + Eaf[i] + kT);
      const def = (Oha[i] + Oaa[i] + kT * priorDef[i]) / (Eha[i] + Eaa[i] + kT);
      nhf[i] = (Ohf[i] + p.kVenue * safeMuH * att) / (Ehf[i] + p.kVenue * safeMuH);
      naf[i] = (Oaf[i] + p.kVenue * safeMuA * att) / (Eaf[i] + p.kVenue * safeMuA);
      nha[i] = (Oha[i] + p.kVenue * safeMuA * def) / (Eha[i] + p.kVenue * safeMuA);
      naa[i] = (Oaa[i] + p.kVenue * safeMuH * def) / (Eaa[i] + p.kVenue * safeMuH);
    }
    hf = nhf; af = naf; ha = nha; aa = naa;
  }

  // Calibración: que la media ponderada de las predicciones reproduzca μH y μA.
  let ph = 0, pa = 0;
  for (let t = 0; t < n; t++) {
    ph += wv[t] * safeMuH * hf[hi[t]] * aa[ai[t]];
    pa += wv[t] * safeMuA * af[ai[t]] * ha[hi[t]];
  }
  const cH = ph > 0 ? sh / ph : 1;
  const cA = pa > 0 ? sa / pa : 1;

  const teams = new Map<string, TeamRating>();
  for (let i = 0; i < T; i++) {
    teams.set(names[i], {
      homeFor: hf[i],
      homeAgainst: ha[i],
      awayFor: af[i],
      awayAgainst: aa[i],
      wHome: wHome[i],
      wAway: wAway[i],
      nHome: nHome[i],
      nAway: nAway[i],
    });
  }
  return { muH: muH * cH, muA: muA * cA, totalMean, totalVar, n, teams };
}

/** Rating de un equipo; si no hay datos usa el prior (por defecto neutro). */
export function ratingOf(
  r: FittedRatings,
  team: string,
  prior: { att: number; def: number } = { att: 1, def: 1 },
): TeamRating {
  return (
    r.teams.get(team) ?? {
      homeFor: prior.att,
      awayFor: prior.att,
      homeAgainst: prior.def,
      awayAgainst: prior.def,
      wHome: 0,
      wAway: 0,
      nHome: 0,
      nAway: 0,
    }
  );
}

/** Esperanzas (local, visitante) para un cruce A (casa) vs B (fuera). */
export function expectedPair(r: FittedRatings, a: TeamRating, b: TeamRating): [number, number] {
  return [r.muH * a.homeFor * b.awayAgainst, r.muA * b.awayFor * a.homeAgainst];
}
