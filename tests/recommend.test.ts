import { describe, expect, it } from 'vitest';
import { hit, recommend } from '../src/model/recommend';
import { seasonLevel } from '../src/model/core';
import type { Match } from '../src/types';

const lines = (ps: [number, number][]) => ps.map(([line, pOver]) => ({ line, pOver }));

describe('recommend', () => {
  it('elige la línea más alta con Over ≥ umbral', () => {
    const r = recommend(lines([[1.5, 0.9], [2.5, 0.72], [3.5, 0.45]]), 0.7);
    expect(r).toEqual({ side: 'over', line: 2.5, prob: 0.72 });
  });

  it('elige la línea más baja con Under ≥ umbral', () => {
    const r = recommend(lines([[1.5, 0.55], [2.5, 0.25], [3.5, 0.1]]), 0.7);
    expect(r?.side).toBe('under');
    expect(r?.line).toBe(2.5);
    expect(r?.prob).toBeCloseTo(0.75);
  });

  it('con Over y Under válidos gana el más probable', () => {
    const r = recommend(lines([[1.5, 0.75], [3.5, 0.15]]), 0.7);
    expect(r).toMatchObject({ side: 'under', line: 3.5 });
  });

  it('devuelve null si ningún lado llega al umbral', () => {
    expect(recommend(lines([[2.5, 0.5], [3.5, 0.35]]), 0.7)).toBeNull();
  });

  it('ignora líneas enteras', () => {
    expect(recommend(lines([[2, 0.95]]), 0.7)).toBeNull();
  });

  it('hit compara el total con la línea', () => {
    expect(hit({ side: 'over', line: 2.5, prob: 0.7 }, 3)).toBe(true);
    expect(hit({ side: 'under', line: 2.5, prob: 0.7 }, 3)).toBe(false);
  });
});

describe('seasonLevel', () => {
  const m = (season: string, c: number): Match => ({
    id: '', date: '2026-10-01', season, home: 'A', away: 'B', homeGoals: 1, awayGoals: 1,
    homeCorners: c / 2, awayCorners: c / 2, homeYellow: null, awayYellow: null, homeRed: null, awayRed: null,
    homeFouls: null, awayFouls: null, homeShots: null, awayShots: null, referee: null,
  });
  const get = (x: Match) => (x.homeCorners === null || x.awayCorners === null ? null : ([x.homeCorners, x.awayCorners] as [number, number]));

  it('es 1 sin peso o sin partidos de la temporada', () => {
    expect(seasonLevel([m('2026-27', 12)], '2026-27', get, 10, 0)).toBe(1);
    expect(seasonLevel([m('2025-26', 12)], '2026-27', get, 10, 50)).toBe(1);
  });

  it('encoge la razón temporada / ajuste hacia 1', () => {
    const ms = Array.from({ length: 50 }, () => m('2026-27', 12));
    expect(seasonLevel(ms, '2026-27', get, 10, 50)).toBeCloseTo(1.1);
  });
});
