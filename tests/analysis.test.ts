import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DUELS,
  HEADLINES,
  PLAYER_METRICS,
  RADAR_METRICS,
  READINGS,
  SECTIONS,
  TEAM_METRICS,
  inSection,
  standing,
  valueOf,
  type Level,
  type SectionKey,
  type Subject,
} from '../src/analysis/metrics';
import type { AnalysisData, AnalysisInfo, LeagueData } from '../src/types';

const subject = (stats: Subject['stats'], n90 = 10): Subject => ({ stats, n90 });

describe('métricas', () => {
  it('pasa a por 90 solo los recuentos', () => {
    const o = subject({ tir: 100, tp: 40, gf: 20 });
    expect(valueOf(o, TEAM_METRICS.tir, true)).toBe(10);
    expect(valueOf(o, TEAM_METRICS.tir, false)).toBe(100);
    expect(valueOf(o, TEAM_METRICS.ptp, true)).toBe(40);
    expect(valueOf(o, TEAM_METRICS.gtp, true)).toBe(0.5);
  });

  it('un dato no publicado es null, no cero', () => {
    expect(valueOf(subject({ gf: 3 }), TEAM_METRICS.inter, true)).toBeNull();
    expect(valueOf(subject({ inter: 0 }), TEAM_METRICS.inter, true)).toBe(0);
  });

  it('exige un mínimo de intentos en los porcentajes de jugador', () => {
    expect(valueOf(subject({ tir: 2, tp: 2 }), PLAYER_METRICS.ptp, false)).toBeNull();
    expect(valueOf(subject({ tir: 20, tp: 10 }), PLAYER_METRICS.ptp, false)).toBe(50);
  });

  it('el puesto tiene en cuenta si menos es mejor', () => {
    const league = [10, 20, 30].map((gc) => subject({ gc, gf: gc }));
    expect(standing(league[0], league, TEAM_METRICS.gc)).toEqual({ rank: 1, of: 3, percentile: 100 });
    expect(standing(league[0], league, TEAM_METRICS.gf)).toEqual({ rank: 3, of: 3, percentile: 0 });
  });

  it('lecturas, cabeceras, radar y cruces apuntan a métricas de su sección', () => {
    for (const level of ['teams', 'players'] as Level[]) {
      const c = level === 'teams' ? TEAM_METRICS : PLAYER_METRICS;
      for (const s of Object.keys(SECTIONS) as SectionKey[]) {
        const keys = inSection(c, s).map((m) => m.key);
        for (const r of READINGS[level][s]) expect(keys, `${level}/${s}/${r.title}`).toEqual(expect.arrayContaining([r.x, r.y]));
        expect(keys, `${level}/${s}`).toEqual(expect.arrayContaining(HEADLINES[level][s]));
      }
    }
    for (const k of [...RADAR_METRICS, ...DUELS.flatMap(([, a, b]) => [a, b])]) expect(TEAM_METRICS[k], k).toBeDefined();
  });
});

/* Los datos generados deben ser coherentes entre sí y con los pronósticos. */
const DIR = 'public/data/analysis';
describe.runIf(existsSync(`${DIR}/index.json`))('datos de análisis', () => {
  const read = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
  const index = read<AnalysisInfo[]>(`${DIR}/index.json`);

  it('el índice y los ficheros coinciden', () => {
    expect(readdirSync(DIR).filter((f) => f !== 'index.json').sort()).toEqual(index.map((x) => `${x.leagueId}.json`).sort());
  });

  it.each(index.map((x) => x.leagueId))('%s', (id) => {
    const d = read<AnalysisData>(`${DIR}/${id}.json`);
    const teams = new Set(d.teams.map((t) => t.name));
    const base = read<LeagueData>(`public/data/leagues/${id}.json`);
    const current = new Set(base.matches.filter((m) => m.season === d.season).flatMap((m) => [m.home, m.away]));
    expect([...teams].sort()).toEqual([...current].sort());
    for (const p of d.players) expect(teams.has(p.team), p.name).toBe(true);
    expect(new Set(d.players.map((p) => p.id)).size).toBe(d.players.length);
    // Cada gol a favor es un gol en contra de otro, y cada partido cuenta para dos equipos
    const sum = (k: string) => d.teams.reduce((a, t) => a + (t.stats[k] ?? 0), 0);
    expect(sum('gf')).toBe(sum('gc'));
    expect(sum('pj')).toBe(d.matches.length * 2);
    expect(sum('xgf')).toBeCloseTo(sum('xgc'), 1);
    expect(d.teams.some((t) => t.stats.inter !== undefined)).toBe(d.level === 'completo');
  });
});
