/** Dirección, nombres visibles y colores de equipo. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSearch, parseRoute } from '../src/ui/route';
import { teamLabel } from '../src/ui/teamNames';
import { contrast, matchPaint, teamPaint } from '../src/ui/teamColors';
import { READINGS } from '../src/analysis/metrics';
import type { LeagueData } from '../src/types';

const leagues = readdirSync('public/data/leagues').map((f) => [f, JSON.parse(readFileSync(`public/data/leagues/${f}`, 'utf8')) as LeagueData] as const);

describe('route', () => {
  it('lo que se escribe se vuelve a leer igual', () => {
    const r = { mode: 'pronosticos', league: 'uefa-cl', homeLeague: 'esp-1', home: 'Atlético de Madrid', awayLeague: 'eng-1', away: 'Brighton & Hove', date: '2027-01-20', referee: "M. O'Neill", tab: 'goles' } as const;
    expect(parseRoute(buildSearch(r))).toEqual(r);
  });
  it('ignora fechas y modos que no valen', () => {
    const r = parseRoute('?modo=otro&fecha=ayer&liga=');
    expect([r.mode, r.date, r.league]).toEqual(['pronosticos', null, null]);
    expect(buildSearch({})).toBe('');
  });
});

describe('teamLabel', () => {
  it('no junta dos equipos distintos de la misma liga', () => {
    // La fuente escribe este club de dos maneras
    const same = new Set(['Din. Bucuresti', 'Dinamo Bucuresti']);
    for (const [file, data] of leagues) {
      const names = [...new Set(data.matches.flatMap((m) => [m.home, m.away]))].filter((n) => !same.has(n));
      expect(new Set(names.map(teamLabel)).size, file).toBe(names.length);
    }
  });
});

describe('colores de equipo', () => {
  const teams = [...new Set(leagues.flatMap(([, d]) => d.matches.slice(-400).flatMap((m) => [m.home, m.away])))].map(teamLabel);
  it('se distinguen del fondo en los dos temas', () => {
    for (const t of teams) {
      const p = teamPaint(t);
      expect(contrast(p.light, '#ffffff'), `${t} claro`).toBeGreaterThanOrEqual(1.7);
      expect(contrast(p.dark, '#18201b'), `${t} oscuro`).toBeGreaterThanOrEqual(2);
    }
  });
  it('local y visitante no comparten color', () => {
    for (const [a, b] of [['Real Madrid', 'Valencia'], ['Barcelona', 'Levante'], ['Sevilla', 'Athletic Club'], ['Betis', 'Elche']]) {
      const [x, y] = matchPaint(a, b);
      expect(x.light).not.toBe(y.light);
      expect(x.dark).not.toBe(y.dark);
    }
  });
});

describe('READINGS', () => {
  it('todas las lecturas rotulan algún cuadrante', () => {
    for (const level of Object.values(READINGS)) for (const list of Object.values(level)) for (const r of list) expect(r.zones.some(Boolean), r.title).toBe(true);
  });
});
