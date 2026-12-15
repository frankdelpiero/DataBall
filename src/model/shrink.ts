/**
 * Ponderación por recencia y encogimiento bayesiano hacia la media de la liga.
 *
 * Idea: cada partido pesa w = 0.5^(días / vidaMedia). Así la temporada anterior
 * y la forma reciente se mezclan de forma continua (sin cortes arbitrarios) y el
 * tamaño de muestra efectivo n = Σw cae cuando los datos son antiguos, lo que hace
 * que el encogimiento (n·media + k·prior)/(n + k) tire más hacia la liga.
 */

import type { Match } from '../types';

export const DAY_MS = 86_400_000;

/** Fecha ISO → milisegundos (solo la parte YYYY-MM-DD, UTC). */
export function dayValue(iso: string): number {
  return Date.parse(iso.slice(0, 10) + 'T00:00:00Z');
}

/** Peso por recencia: 0.5^(días/vidaMedia). Partidos "futuros" pesan 1. */
export function recencyWeight(dateIso: string | number, refMs: number, halfLifeDays = 120): number {
  const t = typeof dateIso === 'number' ? dateIso : dayValue(dateIso);
  const days = (refMs - t) / DAY_MS;
  if (!(days > 0)) return 1;
  if (!Number.isFinite(halfLifeDays) || halfLifeDays <= 0) return 1;
  return Math.pow(0.5, days / halfLifeDays);
}

/** Media ponderada; NaN si Σw = 0. */
export function weightedMean(values: readonly number[], weights: readonly number[]): number {
  let s = 0;
  let w = 0;
  for (let i = 0; i < values.length; i++) {
    s += values[i] * weights[i];
    w += weights[i];
  }
  return w > 0 ? s / w : NaN;
}

/** Varianza ponderada (con pesos de frecuencia, sin corrección de sesgo). */
export function weightedVariance(values: readonly number[], weights: readonly number[]): number {
  const m = weightedMean(values, weights);
  let s = 0;
  let w = 0;
  for (let i = 0; i < values.length; i++) {
    s += weights[i] * (values[i] - m) ** 2;
    w += weights[i];
  }
  return w > 0 ? s / w : NaN;
}

/** Encogimiento bayesiano: (n·media + k·prior)/(n + k). */
export function shrinkMean(sampleMean: number, n: number, prior: number, k = 5): number {
  if (!(n > 0) || !Number.isFinite(sampleMean)) return prior;
  return (n * sampleMean + k * prior) / (n + k);
}

/** Tamaño de muestra efectivo de Kish: (Σw)²/Σw². */
export function effectiveN(weights: readonly number[]): number {
  let s = 0;
  let s2 = 0;
  for (const w of weights) {
    s += w;
    s2 += w * w;
  }
  return s2 > 0 ? (s * s) / s2 : 0;
}

/** Partidos estrictamente anteriores a asOf (comparando solo el día). */
export function matchesBefore(matches: readonly Match[], asOf?: string | null): Match[] {
  if (!asOf) return matches.slice();
  const cut = asOf.slice(0, 10);
  return matches.filter((m) => m.date.slice(0, 10) < cut);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
