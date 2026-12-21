/**
 * Córners: mismo esquema multiplicativo que goles (córners a favor de A en casa ×
 * córners concedidos por B fuera, relativos a la media local/visitante de la liga).
 * El total se modela con binomial negativa cuya dispersión se estima con la
 * varianza de los córners totales de la liga.
 */

import { CORNER_LINES } from '../types';
import { negBinPOver, negBinSizeFromMoments } from './poisson';
import { expectedPair, ratingOf, type FittedRatings } from './ratings';
import { clamp } from './shrink';

export interface CountModelOutput {
  home: number;
  away: number;
  total: number;
  /** Parámetro r de la binomial negativa usado para el total. */
  size: number;
  over: { line: number; pOver: number }[];
}

/** r de la NB a partir de los momentos de la liga, limitado a [min, max]. */
export function leagueSize(fit: FittedRatings, min: number, max: number): number {
  const r = negBinSizeFromMoments(fit.totalMean, fit.totalVar);
  return Number.isFinite(r) ? clamp(r, min, max) : max;
}

export function cornersModel(
  fit: FittedRatings | null,
  home: string,
  away: string,
  opts: { sizeMin?: number; sizeMax?: number; lines?: readonly number[]; level?: number } = {},
): CountModelOutput | null {
  if (!fit || fit.n === 0) return null;
  const [bh, ba] = expectedPair(fit, ratingOf(fit, home), ratingOf(fit, away));
  const level = opts.level ?? 1;
  const eh = bh * level;
  const ea = ba * level;
  const total = eh + ea;
  const size = leagueSize(fit, opts.sizeMin ?? 8, opts.sizeMax ?? 1e4);
  const lines = opts.lines ?? CORNER_LINES;
  return {
    home: eh,
    away: ea,
    total,
    size,
    over: lines.map((line) => ({ line, pOver: negBinPOver(total, size, line) })),
  };
}
