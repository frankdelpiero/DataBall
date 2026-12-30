/**
 * Criterio de mercado Over / Under (el mismo que usan los informes de la skill).
 *
 *   Over recomendable  → la línea más alta con P(más de) ≥ umbral.
 *   Under recomendable → la línea más baja con P(menos de) ≥ umbral.
 *   Si hay los dos, gana el de mayor probabilidad; si ninguno llega, no hay recomendación.
 *
 * Solo se usan líneas x.5 (no hay empate de la apuesta). El 70 % se eligió con
 * scripts/umbrales.ts; subirlo más solo cambia a líneas más fáciles.
 *
 * Muchas recomendaciones aciertan porque la línea es fácil, así que cada una se compara con la
 * frecuencia de esa línea en la liga. Medido en 11 ligas (unos 4.000 partidos de 2025-26 y
 * 2026-27): cuando la supera en EDGE_MIN o más (entre el 16 % y el 26 % de los casos) acierta
 * entre 5 y 7 puntos más que la liga; en el resto no la mejora.
 */

export type Side = 'over' | 'under';

export interface Recommendation {
  side: Side;
  line: number;
  /** Probabilidad del lado recomendado. */
  prob: number;
}

export type MarketKey = 'goals' | 'corners' | 'cards';

/** Umbral mínimo por mercado. */
export const THRESHOLDS: Record<MarketKey, number> = {
  goals: 0.7,
  corners: 0.7,
  cards: 0.7,
};

/** Ventaja mínima sobre la frecuencia de la liga para decir que el modelo aporta algo. */
export const EDGE_MIN = 0.05;

/** Frecuencia en la liga del lado y la línea recomendados; null si no hay dato de esa línea. */
export function baseRate(rec: Recommendation, league: readonly { line: number; rate: number }[] | null | undefined): number | null {
  const l = league?.find((x) => Math.abs(x.line - rec.line) < 1e-9);
  if (!l) return null;
  return rec.side === 'over' ? l.rate : 1 - l.rate;
}

/** true si la probabilidad del modelo se separa claramente de la frecuencia de la liga. */
export function beatsLeague(rec: Recommendation, base: number): boolean {
  return rec.prob - base >= EDGE_MIN - 1e-9;
}

/** Líneas que se consideran al recomendar (Over 0,5 goles no aporta información). */
export const RECOMMEND_LINES: Record<MarketKey, readonly number[]> = {
  goals: [1.5, 2.5, 3.5, 4.5],
  corners: [7.5, 8.5, 9.5, 10.5, 11.5],
  cards: [2.5, 3.5, 4.5, 5.5, 6.5],
};

export function recommend(
  lines: readonly { line: number; pOver: number }[],
  threshold: number,
): Recommendation | null {
  const valid = lines.filter((l) => Math.abs((l.line % 1) - 0.5) < 1e-9).sort((a, b) => a.line - b.line);
  let over: Recommendation | null = null;
  let under: Recommendation | null = null;
  for (const l of valid) {
    if (l.pOver >= threshold) over = { side: 'over', line: l.line, prob: l.pOver };
  }
  for (const l of valid) {
    if (1 - l.pOver >= threshold) {
      under = { side: 'under', line: l.line, prob: 1 - l.pOver };
      break;
    }
  }
  if (over && under) return under.prob > over.prob ? under : over;
  return over ?? under;
}

/** true si la recomendación se cumplió con ese total. */
export function hit(rec: Recommendation, total: number): boolean {
  return rec.side === 'over' ? total > rec.line : total < rec.line;
}
