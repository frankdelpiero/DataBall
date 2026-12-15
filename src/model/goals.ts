/**
 * Modelo de goles: Poisson bivariante independiente con corrección de
 * Dixon-Coles en marcadores bajos. Las λ salen de ratings.ts (fuerzas
 * separadas como local / visitante relativas a la media de la liga).
 */

import { GOAL_LINES } from '../types';
import { poissonPmf } from './poisson';

export const MAX_GOALS = 10;

export interface GoalsOutput {
  /** matrix[i][j] = P(local i, visitante j), i,j ∈ 0..MAX_GOALS (normalizada). */
  matrix: number[][];
  pHome: number;
  pDraw: number;
  pAway: number;
  pBtts: number;
  topScores: { home: number; away: number; p: number }[];
  /** Distribución de goles totales 0..2·MAX_GOALS. */
  totalDist: number[];
  over: { line: number; pOver: number }[];
}

/** Factor τ de Dixon-Coles. */
export function dcTau(i: number, j: number, lh: number, la: number, rho: number): number {
  if (i === 0 && j === 0) return 1 - lh * la * rho;
  if (i === 0 && j === 1) return 1 + lh * rho;
  if (i === 1 && j === 0) return 1 + la * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}

/** Limita rho para que todos los τ sean ≥ 0. */
export function clampRho(rho: number, lh: number, la: number): number {
  const lo = Math.max(-1 / Math.max(lh, 1e-9), -1 / Math.max(la, 1e-9));
  const hi = Math.min(1 / Math.max(lh * la, 1e-9), 1);
  return Math.min(hi * 0.999, Math.max(lo * 0.999, rho));
}

export function scoreMatrix(lh: number, la: number, rho = -0.05, max = MAX_GOALS): number[][] {
  const r = clampRho(rho, lh, la);
  const ph: number[] = [];
  const pa: number[] = [];
  for (let k = 0; k <= max; k++) {
    ph.push(poissonPmf(k, lh));
    pa.push(poissonPmf(k, la));
  }
  const m: number[][] = [];
  let s = 0;
  for (let i = 0; i <= max; i++) {
    const row: number[] = [];
    for (let j = 0; j <= max; j++) {
      const v = ph[i] * pa[j] * dcTau(i, j, lh, la, r);
      row.push(v);
      s += v;
    }
    m.push(row);
  }
  for (const row of m) for (let j = 0; j < row.length; j++) row[j] /= s;
  return m;
}

export function goalsFromLambdas(
  lh: number,
  la: number,
  rho = -0.05,
  lines: readonly number[] = GOAL_LINES,
): GoalsOutput {
  const matrix = scoreMatrix(lh, la, rho);
  let pHome = 0, pDraw = 0, pAway = 0, pBtts = 0;
  const totalDist = new Array<number>(2 * MAX_GOALS + 1).fill(0);
  const cells: { home: number; away: number; p: number }[] = [];
  for (let i = 0; i <= MAX_GOALS; i++) {
    for (let j = 0; j <= MAX_GOALS; j++) {
      const p = matrix[i][j];
      if (i > j) pHome += p;
      else if (i === j) pDraw += p;
      else pAway += p;
      if (i > 0 && j > 0) pBtts += p;
      totalDist[i + j] += p;
      cells.push({ home: i, away: j, p });
    }
  }
  cells.sort((a, b) => b.p - a.p);
  const over = lines.map((line) => {
    let under = 0;
    for (let t = 0; t <= Math.floor(line) && t < totalDist.length; t++) under += totalDist[t];
    return { line, pOver: Math.min(1, Math.max(0, 1 - under)) };
  });
  return { matrix, pHome, pDraw, pAway, pBtts, topScores: cells.slice(0, 5), totalDist, over };
}
