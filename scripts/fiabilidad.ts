/**
 * Fiabilidad histórica del modelo por liga y mercado → public/data/fiabilidad.json
 *
 *   npx tsx scripts/fiabilidad.ts            → todas las ligas con datos
 *   npx tsx scripts/fiabilidad.ts esp-1 eng-1
 *
 * Para cada partido de las dos últimas temporadas (desde la jornada 8) se predice solo con
 * datos anteriores y se compara el Brier del modelo con el de la frecuencia histórica de la
 * liga (línea base). Nivel: «alta» si el modelo mejora la base un 5 % o más, «media» entre
 * el 1 % y el 5 %, «baja» si mejora menos del 1 % o empeora, y «sin datos» con menos de 60 partidos.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LeagueData, LeagueInfo, Match } from '../src/types';
import { predict } from '../src/model';

type Market = '1x2' | 'goles_o25' | 'corners_o95' | 'tarjetas_o45';
const MARKETS: Market[] = ['1x2', 'goles_o25', 'corners_o95', 'tarjetas_o45'];
const MIN_N = 60;

export interface Reliability {
  n: number;
  brier_modelo: number;
  brier_base: number;
  /** Mejora relativa del Brier frente a la base, en % (negativo = mejor que la base). */
  delta_pct: number;
  nivel: 'alta' | 'media' | 'baja' | 'sin datos';
}

const root = process.cwd();
const catalog = JSON.parse(readFileSync(resolve(root, 'public', 'data', 'leagues.json'), 'utf8')) as LeagueInfo[];
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ids = (wanted.length ? wanted : catalog.filter((l) => l.matchCount > 0 && l.tier > 0).map((l) => l.id)).sort();

const nivel = (delta: number, n: number): Reliability['nivel'] =>
  n < MIN_N ? 'sin datos' : delta <= -5 ? 'alta' : delta <= -1 ? 'media' : 'baja';

const out: Record<string, { temporadas: string[]; mercados: Record<Market, Reliability> }> = {};
const t0 = performance.now();

for (const id of ids) {
  const file = resolve(root, 'public', 'data', 'leagues', `${id}.json`);
  if (!existsSync(file)) continue;
  const data = JSON.parse(readFileSync(file, 'utf8')) as LeagueData;
  data.matches.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const seasons = [...new Set(data.matches.map((m) => m.season))].sort().slice(-2);

  const acc: Record<Market, { m: number; b: number; n: number }> = {
    '1x2': { m: 0, b: 0, n: 0 },
    goles_o25: { m: 0, b: 0, n: 0 },
    corners_o95: { m: 0, b: 0, n: 0 },
    tarjetas_o45: { m: 0, b: 0, n: 0 },
  };
  const played = new Map<string, number>();
  // Frecuencias de la liga con partidos de días anteriores.
  let n = 0, h = 0, d = 0, o25 = 0, cn = 0, c95 = 0, yn = 0, y45 = 0;
  let pending: Match[] = [];
  let curDay = '';
  const flush = () => {
    for (const m of pending) {
      n++;
      if (m.homeGoals > m.awayGoals) h++;
      else if (m.homeGoals === m.awayGoals) d++;
      if (m.homeGoals + m.awayGoals > 2.5) o25++;
      if (m.homeCorners !== null && m.awayCorners !== null) {
        cn++;
        if (m.homeCorners + m.awayCorners > 9.5) c95++;
      }
      if (m.homeYellow !== null && m.awayYellow !== null) {
        yn++;
        if (m.homeYellow + m.awayYellow > 4.5) y45++;
      }
    }
    pending = [];
  };

  for (const m of data.matches) {
    const day = m.date.slice(0, 10);
    if (day !== curDay) {
      flush();
      curDay = day;
    }
    pending.push(m);
    const kh = m.season + '|' + m.home;
    const ka = m.season + '|' + m.away;
    const ph = played.get(kh) ?? 0;
    const pa = played.get(ka) ?? 0;
    played.set(kh, ph + 1);
    played.set(ka, pa + 1);
    if (!seasons.includes(m.season) || ph < 7 || pa < 7 || n === 0) continue;

    const p = predict(data, { id: m.id, date: m.date, home: m.home, away: m.away, referee: m.referee, round: null }, { asOf: day });
    const res = m.homeGoals > m.awayGoals ? [1, 0, 0] : m.homeGoals === m.awayGoals ? [0, 1, 0] : [0, 0, 1];
    const base = [h / n, d / n, (n - h - d) / n];
    const model = [p.pHome, p.pDraw, p.pAway];
    acc['1x2'].m += model.reduce((s, x, i) => s + (x - res[i]) ** 2, 0);
    acc['1x2'].b += base.reduce((s, x, i) => s + (x - res[i]) ** 2, 0);
    acc['1x2'].n++;

    const og = m.homeGoals + m.awayGoals > 2.5 ? 1 : 0;
    const g25 = p.goals.find((g) => g.line === 2.5);
    if (g25) {
      acc.goles_o25.m += (g25.pOver - og) ** 2;
      acc.goles_o25.b += (o25 / n - og) ** 2;
      acc.goles_o25.n++;
    }
    const c = p.corners?.find((x) => x.line === 9.5);
    if (c && cn && m.homeCorners !== null && m.awayCorners !== null) {
      const oc = m.homeCorners + m.awayCorners > 9.5 ? 1 : 0;
      acc.corners_o95.m += (c.pOver - oc) ** 2;
      acc.corners_o95.b += (c95 / cn - oc) ** 2;
      acc.corners_o95.n++;
    }
    const y = p.cards?.find((x) => x.line === 4.5);
    if (y && yn && m.homeYellow !== null && m.awayYellow !== null) {
      const oy = m.homeYellow + m.awayYellow > 4.5 ? 1 : 0;
      acc.tarjetas_o45.m += (y.pOver - oy) ** 2;
      acc.tarjetas_o45.b += (y45 / yn - oy) ** 2;
      acc.tarjetas_o45.n++;
    }
  }

  const mercados = {} as Record<Market, Reliability>;
  for (const k of MARKETS) {
    const a = acc[k];
    const bm = a.n ? a.m / a.n : NaN;
    const bb = a.n ? a.b / a.n : NaN;
    const delta = a.n ? (100 * (bm - bb)) / bb : NaN;
    mercados[k] = {
      n: a.n,
      brier_modelo: Math.round(bm * 10000) / 10000,
      brier_base: Math.round(bb * 10000) / 10000,
      delta_pct: Math.round(delta * 10) / 10,
      nivel: a.n ? nivel(delta, a.n) : 'sin datos',
    };
  }
  out[id] = { temporadas: seasons, mercados };
  console.log(
    `${id.padEnd(7)} ${MARKETS.map((k) => `${k} ${mercados[k].nivel} (${Number.isFinite(mercados[k].delta_pct) ? mercados[k].delta_pct : '-'} %, n=${mercados[k].n})`).join(' · ')}`,
  );
}

writeFileSync(
  resolve(root, 'public', 'data', 'fiabilidad.json'),
  JSON.stringify({ generado: new Date().toISOString(), criterio: 'alta: Brier ≥5 % mejor que la frecuencia de la liga; media: 1-5 %; baja: <1 % o peor; sin datos: <60 partidos', ligas: out }, null, 1) + '\n',
);
console.log(`\n${Object.keys(out).length} ligas en ${((performance.now() - t0) / 1000).toFixed(1)} s → public/data/fiabilidad.json`);
