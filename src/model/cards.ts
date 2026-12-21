/**
 * Amarillas: esquema multiplicativo (amarillas recibidas por A en casa ×
 * amarillas que B "provoca" al rival jugando fuera), factor árbitro encogido y
 * ajuste opcional por agresividad de la ficha de estilo. Total con binomial negativa.
 */

import type { Match, StyleFile } from '../types';
import { CARD_LINES } from '../types';
import { negBinPOver } from './poisson';
import { expectedPair, ratingOf, type FittedRatings } from './ratings';
import { leagueSize, type CountModelOutput } from './corners';
import { clamp } from './shrink';

export interface RefereeParams {
  /** Encogimiento hacia 1 (en partidos). */
  k: number;
  /** Mínimo de partidos del árbitro para aplicar el factor. */
  minMatches: number;
  lo: number;
  hi: number;
}

export const DEFAULT_REFEREE: RefereeParams = { k: 8, minMatches: 3, lo: 0.75, hi: 1.35 };

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Factor de árbitro = media de amarillas totales en sus partidos / media de liga,
 * encogido hacia 1 con k y limitado a [lo, hi]. null si no hay árbitro o < minMatches.
 * `matches` debe estar ya filtrado por fecha.
 */
export function refereeFactor(
  matches: readonly Match[],
  referee: string | null | undefined,
  p: RefereeParams = DEFAULT_REFEREE,
): { factor: number; n: number } | null {
  if (!referee) return null;
  const ref = norm(referee);
  let leagueSum = 0, leagueN = 0, refSum = 0, refN = 0;
  for (const m of matches) {
    if (m.homeYellow === null || m.awayYellow === null) continue;
    const t = m.homeYellow + m.awayYellow;
    leagueSum += t;
    leagueN++;
    if (m.referee && norm(m.referee) === ref) {
      refSum += t;
      refN++;
    }
  }
  if (refN < p.minMatches || leagueN === 0 || leagueSum === 0) return null;
  const raw = refSum / refN / (leagueSum / leagueN);
  const shrunk = (refN * raw + p.k) / (refN + p.k);
  return { factor: clamp(shrunk, p.lo, p.hi), n: refN };
}

/** Multiplicador por agresividad: ±4 % por punto respecto a 3. 1 si no hay ficha. */
export function aggressionFactor(styles: StyleFile | null | undefined, team: string, perPoint = 0.04): number {
  if (!styles) return 1;
  const t = norm(team);
  const card = styles.teams.find((c) => norm(c.team) === t);
  if (!card || typeof card.aggression !== 'number') return 1;
  return 1 + perPoint * (card.aggression - 3);
}

export function cardsModel(
  fit: FittedRatings | null,
  home: string,
  away: string,
  opts: {
    refFactor?: number | null;
    styles?: StyleFile | null;
    sizeMin?: number;
    sizeMax?: number;
    lines?: readonly number[];
    level?: number;
  } = {},
): CountModelOutput | null {
  if (!fit || fit.n === 0) return null;
  const [bh, ba] = expectedPair(fit, ratingOf(fit, home), ratingOf(fit, away));
  const rf = (opts.refFactor ?? 1) * (opts.level ?? 1);
  const eh = bh * rf * aggressionFactor(opts.styles, home);
  const ea = ba * rf * aggressionFactor(opts.styles, away);
  const total = eh + ea;
  const size = leagueSize(fit, opts.sizeMin ?? 6, opts.sizeMax ?? 1e4);
  const lines = opts.lines ?? CARD_LINES;
  return {
    home: eh,
    away: ea,
    total,
    size,
    over: lines.map((line) => ({ line, pOver: negBinPOver(total, size, line) })),
  };
}
