import { describe, expect, it } from 'vitest';
import type { Fixture, LeagueData, Match, StyleFile } from '../src/types';
import { CARD_LINES, CORNER_LINES, GOAL_LINES } from '../src/types';
import {
  computeSplit,
  hitRates,
  leagueAverages,
  negBinPmf,
  negBinPOver,
  poissonCdf,
  poissonPmf,
  pOver,
  predict,
  predictCross,
  LEAGUE_STRENGTH,
  totalGoals,
} from '../src/model';
import { LEAGUES } from '../scripts/leagues';
import { logGamma } from '../src/model/poisson';
import { shrinkMean, recencyWeight, dayValue } from '../src/model/shrink';

/* ----------------------- Generador de datos sintéticos ----------------------- */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function samplePoisson(lambda: number, r: () => number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > L);
  return k - 1;
}

interface TeamSpec {
  homeAtt: number;
  awayAtt: number;
  homeDef: number;
  awayDef: number;
}

const TEAMS = Array.from({ length: 10 }, (_, i) => `Team${i}`);

function makeLeague(opts: {
  specs?: Record<string, Partial<TeamSpec>>;
  corners?: boolean;
  cards?: boolean;
  seasons?: string[];
  seed?: number;
}): LeagueData {
  const r = rng(opts.seed ?? 7);
  const seasons = opts.seasons ?? ['2023-24', '2024-25'];
  const spec = (t: string): TeamSpec => ({ homeAtt: 1, awayAtt: 1, homeDef: 1, awayDef: 1, ...(opts.specs?.[t] ?? {}) });
  const matches: Match[] = [];
  let id = 0;
  seasons.forEach((season, si) => {
    const start = Date.UTC(2023 + si, 7, 15);
    let day = 0;
    // Doble vuelta: cada pareja juega en ambos campos.
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < TEAMS.length; i++) {
        for (let j = 0; j < TEAMS.length; j++) {
          if (i === j) continue;
          if ((i + j + round) % 2 !== 0) continue; // reparte en dos vueltas
          const h = TEAMS[i];
          const a = TEAMS[j];
          const lh = 1.5 * spec(h).homeAtt * spec(a).awayDef;
          const la = 1.15 * spec(a).awayAtt * spec(h).homeDef;
          const date = new Date(start + day * 86_400_000 * 1.5).toISOString().slice(0, 10);
          day++;
          matches.push({
            id: String(id++),
            date,
            season,
            home: h,
            away: a,
            homeGoals: samplePoisson(lh, r),
            awayGoals: samplePoisson(la, r),
            homeCorners: opts.corners === false ? null : samplePoisson(5.5, r),
            awayCorners: opts.corners === false ? null : samplePoisson(4.5, r),
            homeYellow: opts.cards === false ? null : samplePoisson(2.1, r),
            awayYellow: opts.cards === false ? null : samplePoisson(2.4, r),
            homeRed: null,
            awayRed: null,
            homeFouls: null,
            awayFouls: null,
            homeShots: null,
            awayShots: null,
            referee: `Ref${id % 4}`,
          });
        }
      }
    }
  });
  matches.sort((x, y) => (x.date < y.date ? -1 : 1));
  return {
    league: {
      id: 'test-1',
      name: 'Test',
      country: 'Test',
      countryCode: 'xx',
      tier: 1,
      apiFootballId: null,
      csvCode: null,
      matchCount: matches.length,
      fixtureCount: 0,
      updatedAt: null,
    },
    matches,
    fixtures: [],
  };
}

const fixture = (home: string, away: string, date = '2025-06-01', referee: string | null = null): Fixture => ({
  id: 'f',
  date: `${date}T18:00:00Z`,
  home,
  away,
  referee,
  round: null,
});

/* ------------------------------- Distribuciones ------------------------------ */

describe('distribuciones', () => {
  it('logGamma coincide con factoriales', () => {
    expect(logGamma(1)).toBeCloseTo(0, 10);
    expect(logGamma(6)).toBeCloseTo(Math.log(120), 10);
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 10);
  });

  it('pmf de Poisson suma ≈ 1 y cdf es coherente', () => {
    for (const l of [0.3, 1.4, 2.7, 10, 60]) {
      let s = 0;
      for (let k = 0; k < 200; k++) s += poissonPmf(k, l);
      expect(s).toBeCloseTo(1, 8);
      expect(poissonCdf(199, l)).toBeCloseTo(1, 8);
    }
  });

  it('pmf de binomial negativa suma ≈ 1 y tiene la media correcta', () => {
    for (const [mu, r] of [[10, 20], [4.5, 6], [2, 1], [9, Infinity]] as const) {
      let s = 0;
      let m = 0;
      for (let k = 0; k < 400; k++) {
        const p = negBinPmf(k, mu, r);
        s += p;
        m += k * p;
      }
      expect(s).toBeCloseTo(1, 8);
      expect(m).toBeCloseTo(mu, 5);
    }
  });

  it('P(Over) decrece con la línea', () => {
    for (let i = 1; i < CORNER_LINES.length; i++) {
      expect(pOver(10, CORNER_LINES[i])).toBeLessThan(pOver(10, CORNER_LINES[i - 1]));
      expect(negBinPOver(10, 15, CORNER_LINES[i])).toBeLessThan(negBinPOver(10, 15, CORNER_LINES[i - 1]));
    }
    // NB más dispersa que Poisson con la misma media: colas más gruesas.
    expect(negBinPOver(10, 5, 15.5)).toBeGreaterThan(pOver(10, 15.5));
  });
});

/* --------------------------------- Shrink --------------------------------- */

describe('shrink', () => {
  it('encoge hacia la liga y pondera por recencia', () => {
    expect(shrinkMean(3, 5, 1, 5)).toBeCloseTo(2);
    expect(shrinkMean(3, 0, 1, 5)).toBe(1);
    const ref = dayValue('2025-01-01');
    expect(recencyWeight('2024-09-03', ref, 120)).toBeCloseTo(0.5, 2);
  });
});

/* ------------------------------ Splits y hits ------------------------------ */

describe('splits', () => {
  const data = makeLeague({});
  it('computeSplit separa casa / fuera / total', () => {
    const h = computeSplit(data.matches, 'Team0', 'home');
    const a = computeSplit(data.matches, 'Team0', 'away');
    const all = computeSplit(data.matches, 'Team0', 'all');
    expect(h.played + a.played).toBe(all.played);
    expect(h.goalsFor + a.goalsFor).toBe(all.goalsFor);
    expect(h.wins + h.draws + h.losses).toBe(h.played);
    expect(h.avgCornersFor).not.toBeNull();
  });

  it('hitRates: last5/last10/season', () => {
    const hr = hitRates(data.matches, 'Team0', 'home', totalGoals, 2.5);
    expect(hr.last5.total).toBe(5);
    expect(hr.last10.total).toBe(10);
    expect(hr.season.total).toBe(computeSplit(data.matches, 'Team0', 'home', { season: '2024-25' }).played);
    expect(hitRates(data.matches, 'Nadie', 'home', totalGoals, 2.5).season.rate).toBeNull();
  });
});

/* -------------------------------- Predicción -------------------------------- */

describe('predict', () => {
  const data = makeLeague({
    specs: {
      Team0: { homeAtt: 2.4, homeDef: 0.45, awayAtt: 1.6, awayDef: 0.7 }, // muy fuerte en casa
      Team1: { homeAtt: 2.2, awayAtt: 0.45 }, // goleador en casa, estéril fuera
    },
  });

  it('probabilidades 1X2 suman 1 y P(Over) decrece', () => {
    const p = predict(data, fixture('Team3', 'Team4'));
    expect(p.pHome + p.pDraw + p.pAway).toBeCloseTo(1, 9);
    expect(p.goals.map((g) => g.line)).toEqual([...GOAL_LINES]);
    for (let i = 1; i < p.goals.length; i++) expect(p.goals[i].pOver).toBeLessThan(p.goals[i - 1].pOver);
    expect(p.topScores).toHaveLength(5);
    expect(p.reliability).toBe('media'); // 9 partidos en casa en la temporada actual
  });

  it('un equipo muy fuerte en casa sale favorito', () => {
    const p = predict(data, fixture('Team0', 'Team5'));
    expect(p.pHome).toBeGreaterThan(0.6);
    expect(p.pHome).toBeGreaterThan(p.pAway * 3);
    expect(p.lambdaHome).toBeGreaterThan(p.lambdaAway * 2);
  });

  it('la separación local/visitante se refleja', () => {
    const atHome = predict(data, fixture('Team1', 'Team5', '2025-01-05'));
    const awayFrom = predict(data, fixture('Team5', 'Team1', '2025-01-05'));
    // Team1 marca mucho más en casa que fuera: su ataque local supera claramente al visitante
    // (más allá del factor campo medio de la liga, ≈ 1.3).
    const ratio = atHome.lambdaHome / awayFrom.lambdaAway;
    expect(ratio).toBeGreaterThan(1.6);
    // Con menos encogimiento casa/fuera la separación crece.
    const loose = { params: { kVenue: 1 } };
    const r2 =
      predict(data, fixture('Team1', 'Team5', '2025-01-05'), loose).lambdaHome /
      predict(data, fixture('Team5', 'Team1', '2025-01-05'), loose).lambdaAway;
    expect(r2).toBeGreaterThan(ratio);
    expect(r2).toBeGreaterThan(2.4);
    expect(atHome.splits.homeAtHome.avgGoalsFor).toBeGreaterThan(awayFrom.splits.awayAway.avgGoalsFor);
  });

  it('córners y tarjetas presentes y coherentes cuando hay datos', () => {
    const p = predict(data, fixture('Team2', 'Team3', '2025-06-01', 'Ref1'));
    expect(p.corners).not.toBeNull();
    expect(p.cards).not.toBeNull();
    expect(p.corners!.map((c) => c.line)).toEqual([...CORNER_LINES]);
    expect(p.cards!.map((c) => c.line)).toEqual([...CARD_LINES]);
    expect(p.expectedCorners!.total).toBeGreaterThan(7);
    expect(p.expectedCorners!.total).toBeLessThan(13);
    expect(p.refereeFactor).not.toBeNull();
    expect(p.refereeFactor!).toBeGreaterThanOrEqual(0.75);
    expect(p.refereeFactor!).toBeLessThanOrEqual(1.35);
    for (let i = 1; i < p.cards!.length; i++) expect(p.cards![i].pOver).toBeLessThan(p.cards![i - 1].pOver);
  });

  it('córners / tarjetas null cuando no hay datos', () => {
    const d = makeLeague({ corners: false, cards: false });
    const p = predict(d, fixture('Team2', 'Team3', '2025-06-01', 'Ref1'));
    expect(p.corners).toBeNull();
    expect(p.cards).toBeNull();
    expect(p.expectedCorners).toBeNull();
    expect(p.expectedYellow).toBeNull();
    expect(p.refereeFactor).toBeNull();
    const avg = leagueAverages(d);
    expect(avg.corners).toBeNull();
    expect(avg.yellow).toBeNull();
  });

  it('la agresividad de la ficha de estilo sube las amarillas', () => {
    const styles: StyleFile = {
      leagueId: 'test-1',
      teams: [{ team: 'Team2', aggression: 5 } as StyleFile['teams'][number]],
    };
    const base = predict(data, fixture('Team2', 'Team3'));
    const agg = predict(data, fixture('Team2', 'Team3'), { styles });
    expect(agg.expectedYellow!.home / base.expectedYellow!.home).toBeCloseTo(1.08, 6);
    expect(agg.expectedYellow!.away).toBeCloseTo(base.expectedYellow!.away, 9);
  });

  it('asOf excluye partidos posteriores', () => {
    const asOf = '2024-10-01';
    const p1 = predict(data, fixture('Team0', 'Team1', '2025-06-01'), { asOf });
    // Mismo resultado aunque se eliminen los partidos posteriores a asOf.
    const truncated: LeagueData = { ...data, matches: data.matches.filter((m) => m.date < asOf) };
    const p2 = predict(truncated, fixture('Team0', 'Team1', '2025-06-01'), { asOf });
    expect(p1.lambdaHome).toBeCloseTo(p2.lambdaHome, 12);
    expect(p1.pHome).toBeCloseTo(p2.pHome, 12);
    expect(p1.splits.homeAll.played).toBe(p2.splits.homeAll.played);
    // Y difiere de usar todos los datos.
    const p3 = predict(data, fixture('Team0', 'Team1', '2025-06-01'));
    expect(p3.splits.homeAll.played).toBeGreaterThan(p1.splits.homeAll.played);
    // Ninguna historia incluye partidos posteriores.
    const total = computeSplit(data.matches, 'Team0', 'home', { asOf }).played;
    expect(p1.goals[0].homeHistory.last10.total).toBeLessThanOrEqual(Math.min(10, total));
  });

  it('es rápido (< 50 ms por predicción con 800 partidos)', () => {
    const big = makeLeague({ seasons: ['2021-22', '2022-23', '2023-24', '2024-25', '2025-26', '2026-27', '2027-28', '2028-29'] });
    expect(big.matches.length).toBeGreaterThanOrEqual(700);
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) predict(big, fixture('Team1', 'Team2'), { asOf: `2029-0${(i % 5) + 1}-01` });
    expect((performance.now() - t0) / 10).toBeLessThan(50);
  });

  it('leagueAverages', () => {
    const avg = leagueAverages(data);
    expect(avg.season).toBe('2024-25');
    expect(avg.pHomeWin + avg.pDraw + avg.pAwayWin).toBeCloseTo(1, 10);
    expect(avg.goals.over).toHaveLength(GOAL_LINES.length);
    expect(avg.corners!.total).toBeGreaterThan(8);
  });
});

/* --------------------------- Modo europeo (cross) --------------------------- */

describe('predictCross', () => {
  const withId = (d: LeagueData, id: string): LeagueData => ({ ...d, league: { ...d.league, id } });
  // Team0 domina su liga; el resto, neutros.
  const strongLeague = withId(makeLeague({ seed: 11, specs: { Team0: { homeAtt: 1.8, awayAtt: 1.7, homeDef: 0.6, awayDef: 0.6 } } }), 'eng-1');
  const weakLeague = withId(makeLeague({ seed: 23 }), 'sco-1');
  const date = '2025-06-01';

  it('todas las ligas del catálogo tienen nivel', () => {
    for (const l of LEAGUES) expect(LEAGUE_STRENGTH[l.id], l.id).toBeGreaterThan(0);
    expect(LEAGUE_STRENGTH['eng-1']).toBe(1);
  });

  it('probabilidades suman 1 y los mercados están completos', () => {
    const p = predictCross({ data: strongLeague, team: 'Team3' }, { data: weakLeague, team: 'Team4' }, { date });
    expect(p.pHome + p.pDraw + p.pAway).toBeCloseTo(1, 6);
    expect(p.goals.map((m) => m.line)).toEqual([...GOAL_LINES]);
    expect(p.corners?.map((m) => m.line)).toEqual([...CORNER_LINES]);
    expect(p.cards?.map((m) => m.line)).toEqual([...CARD_LINES]);
    expect(p.expectedYellow!.total).toBeGreaterThan(3);
    expect(p.expectedYellow!.total).toBeLessThan(5.5);
    // Históricos: local en casa en su liga, visitante fuera en la suya.
    expect(p.goals[0].homeHistory.last10.total).toBe(10);
    expect(p.splits.homeAtHome.team).toBe('Team3');
    expect(p.splits.awayAway.venue).toBe('away');
  });

  it('un equipo top de liga fuerte es claro favorito ante uno medio de liga débil (y en ambos campos)', () => {
    const a = predictCross({ data: strongLeague, team: 'Team0' }, { data: weakLeague, team: 'Team5' }, { date });
    expect(a.pHome).toBeGreaterThan(0.65);
    expect(a.lambdaHome).toBeGreaterThan(a.lambdaAway + 1);
    const b = predictCross({ data: weakLeague, team: 'Team5' }, { data: strongLeague, team: 'Team0' }, { date });
    expect(b.pAway).toBeGreaterThan(b.pHome);
  });

  it('dos equipos medios: la liga más fuerte da ventaja razonable', () => {
    const p = predictCross({ data: strongLeague, team: 'Team3' }, { data: weakLeague, team: 'Team4' }, { date });
    const q = predictCross({ data: weakLeague, team: 'Team4' }, { data: strongLeague, team: 'Team3' }, { date });
    expect(p.pHome).toBeGreaterThan(q.pHome);
    expect(p.lambdaHome - p.lambdaAway).toBeGreaterThan(q.lambdaHome - q.lambdaAway);
  });

  it('misma liga → igual que predict', () => {
    const p = predictCross({ data: strongLeague, team: 'Team0' }, { data: strongLeague, team: 'Team5' }, { date, referee: 'Ref1' });
    const q = predict(strongLeague, fixture('Team0', 'Team5', date, 'Ref1'), { asOf: date });
    expect(p.lambdaHome).toBeCloseTo(q.lambdaHome, 10);
    expect(p.pHome).toBeCloseTo(q.pHome, 10);
    expect(p.expectedYellow?.total).toBeCloseTo(q.expectedYellow!.total, 10);
    expect(p.refereeFactor).toBe(q.refereeFactor);
  });

  it('mercados null si a uno de los dos le faltan córners/tarjetas', () => {
    const noStats = withId(makeLeague({ seed: 5, corners: false, cards: false }), 'usa-1');
    const p = predictCross({ data: strongLeague, team: 'Team1' }, { data: noStats, team: 'Team2' }, { date });
    expect(p.corners).toBeNull();
    expect(p.cards).toBeNull();
    expect(p.expectedCorners).toBeNull();
    expect(p.expectedYellow).toBeNull();
    expect(p.refereeFactor).toBeNull();
    expect(p.pHome + p.pDraw + p.pAway).toBeCloseTo(1, 6);
  });

  it('la agresividad de las fichas de estilo sube las amarillas', () => {
    const styles: StyleFile = {
      leagueId: 'eng-1',
      teams: [{ team: 'Team3', aggression: 5 } as unknown as StyleFile['teams'][number]],
    };
    const base = predictCross({ data: strongLeague, team: 'Team3' }, { data: weakLeague, team: 'Team4' }, { date });
    const agg = predictCross({ data: strongLeague, team: 'Team3', styles }, { data: weakLeague, team: 'Team4' }, { date });
    expect(agg.expectedYellow!.home).toBeGreaterThan(base.expectedYellow!.home);
    expect(agg.expectedYellow!.away).toBeCloseTo(base.expectedYellow!.away, 10);
  });
});
