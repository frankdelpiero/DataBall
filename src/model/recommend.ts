/**
 * Criterio de mercado Over / Under (el mismo que usan los informes de la skill).
 *
 *   Over recomendable  → la línea más alta con P(más de) ≥ umbral.
 *   Under recomendable → la línea más baja con P(menos de) ≥ umbral.
 *   Si hay los dos, gana el de mayor probabilidad; si ninguno llega, no hay recomendación.
 *
 * Solo se usan líneas x.5 (no hay empate de la apuesta). Los umbrales salen de
 * scripts/umbrales.ts (esp-1, eng-1, ita-1 y ger-1; 1478 partidos de 2025-26 y 2026-27):
 * con el 70 % la ventaja sobre la frecuencia de la liga es máxima o casi en los tres mercados
 * (goles +2,0, córners +1,9, tarjetas +3,6 puntos). Subirlo más solo cambia a líneas más fáciles.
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
