/**
 * Acierto frente a cobertura de las recomendaciones Over / Under según el umbral.
 *
 *   npx tsx scripts/umbrales.ts                          → esp-1 eng-1 ita-1 ger-1, 2025-26 y 2026-27
 *   npx tsx scripts/umbrales.ts fra-1 --season=2026-27
 *   --set=clave:valor   fija un parámetro del modelo (repetible)
 *
 * Para cada partido (desde la jornada 8) se predice solo con datos anteriores, se aplica
 * recommend() con cada umbral y se compara con el resultado. Cobertura = % de partidos
 * con recomendación. IC 95 % de Wilson para el acierto. «Base» es lo que habría acertado
 * esa misma línea y lado con la frecuencia histórica de la liga hasta ese día: la ventaja
 * (acierto − base) mide lo que aporta el modelo por encima de elegir la línea a ciegas.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LeagueData, Match } from '../src/types';
import { predict, type ModelParams } from '../src/model';
import { RECOMMEND_LINES, hit, recommend, type MarketKey } from '../src/model/recommend';

const argv = process.argv.slice(2);
const leagues = argv.filter((a) => !a.startsWith('--'));
if (!leagues.length) leagues.push('esp-1', 'eng-1', 'ita-1', 'ger-1');
const seasonArg = argv.find((a) => a.startsWith('--season='))?.split('=')[1];
const seasons = seasonArg ? [seasonArg] : ['2025-26', '2026-27'];
const overrides: Partial<ModelParams> = {};
for (const a of argv.filter((x) => x.startsWith('--set='))) {
  const [k, v] = a.slice(6).split(':');
  (overrides as Record<string, number>)[k] = Number(v);
}
const THRESHOLDS = [0.55, 0.6, 0.65, 0.7, 0.75, 0.8];
const MARKETS: MarketKey[] = ['goals', 'corners', 'cards'];
const NAMES: Record<MarketKey, string> = { goals: 'Goles', corners: 'Córners', cards: 'Tarjetas' };

function totalOf(m: Match, k: MarketKey): number | null {
  if (k === 'goals') return m.homeGoals + m.awayGoals;
  if (k === 'corners') return m.homeCorners === null || m.awayCorners === null ? null : m.homeCorners + m.awayCorners;
  return m.homeYellow === null || m.awayYellow === null ? null : m.homeYellow + m.awayYellow;
}

function wilson(h: number, n: number): [number, number] {
  if (!n) return [NaN, NaN];
  const z = 1.96, p = h / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(c - r) / d, (c + r) / d];
}

interface Cell {
  n: number;
  picks: number;
  hits: number;
  prob: number;
  base: number;
  lines: Map<string, number>;
}
const cells = new Map<string, Cell>();
const cell = (k: MarketKey, t: number): Cell => {
  const key = `${k}|${t}`;
  let c = cells.get(key);
  if (!c) {
    c = { n: 0, picks: 0, hits: 0, prob: 0, base: 0, lines: new Map() };
    cells.set(key, c);
  }
  return c;
};

let evaluated = 0;
for (const id of leagues) {
  const file = resolve(process.cwd(), 'public', 'data', 'leagues', `${id}.json`);
  if (!existsSync(file)) {
    console.warn(`⚠ No existe ${file}`);
    continue;
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as LeagueData;
  data.matches.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const played = new Map<string, number>();
  // Histograma de totales de partidos anteriores (por mercado), actualizado al cambiar de día.
  const hist: Record<MarketKey, number[]> = { goals: [], corners: [], cards: [] };
  let pending: Match[] = [];
  let curDay = '';
  const flush = () => {
    for (const x of pending) {
      for (const k of MARKETS) {
        const t = totalOf(x, k);
        if (t !== null) hist[k][t] = (hist[k][t] ?? 0) + 1;
      }
    }
    pending = [];
  };
  const baseRate = (k: MarketKey, side: 'over' | 'under', line: number) => {
    let n = 0, over = 0;
    hist[k].forEach((c, t) => {
      if (!c) return;
      n += c;
      if (t > line) over += c;
    });
    if (!n) return NaN;
    return side === 'over' ? over / n : 1 - over / n;
  };
  for (const m of data.matches) {
    const mDay = m.date.slice(0, 10);
    if (mDay !== curDay) {
      flush();
      curDay = mDay;
    }
    pending.push(m);
    const kh = m.season + '|' + m.home;
    const ka = m.season + '|' + m.away;
    const ph = played.get(kh) ?? 0;
    const pa = played.get(ka) ?? 0;
    played.set(kh, ph + 1);
    played.set(ka, pa + 1);
    if (!seasons.includes(m.season) || ph < 7 || pa < 7) continue;
    const day = m.date.slice(0, 10);
    const p = predict(
      data,
      { id: m.id, date: m.date, home: m.home, away: m.away, referee: m.referee, round: null },
      { asOf: day, params: overrides, lines: RECOMMEND_LINES },
    );
    evaluated++;
    const byMarket: Record<MarketKey, { line: number; pOver: number }[] | null> = {
      goals: p.goals,
      corners: p.corners,
      cards: p.cards,
    };
    for (const k of MARKETS) {
      const lines = byMarket[k];
      const tot = totalOf(m, k);
      if (!lines || tot === null) continue;
      for (const t of THRESHOLDS) {
        const c = cell(k, t);
        c.n++;
        const r = recommend(lines, t);
        if (!r) continue;
        c.picks++;
        c.prob += r.prob;
        c.base += baseRate(k, r.side, r.line);
        if (hit(r, tot)) c.hits++;
        const lk = `${r.side === 'over' ? 'O' : 'U'}${r.line}`;
        c.lines.set(lk, (c.lines.get(lk) ?? 0) + 1);
      }
    }
  }
}

console.log(`Ligas: ${leagues.join(', ')} · temporadas: ${seasons.join(', ')} · ${evaluated} partidos evaluados\n`);
for (const k of MARKETS) {
  console.log(`=== ${NAMES[k]} ===`);
  console.log('Umbral  Cobertura   Aciertos         Acierto  IC 95 %        Prob. media  Base    Ventaja  Líneas más usadas');
  for (const t of THRESHOLDS) {
    const c = cell(k, t);
    if (!c.n) continue;
    const [lo, hi] = wilson(c.hits, c.picks);
    const top = [...c.lines.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([l, n]) => `${l} ${Math.round((100 * n) / c.picks)}%`)
      .join(', ');
    console.log(
      `${(100 * t).toFixed(0).padStart(4)} %  ${((100 * c.picks) / c.n).toFixed(0).padStart(5)} %   ${`${c.hits}/${c.picks}`.padEnd(15)}  ${c.picks ? ((100 * c.hits) / c.picks).toFixed(1).padStart(5) : '  -  '} %  ${c.picks ? `${(100 * lo).toFixed(0)}-${(100 * hi).toFixed(0)} %` : '-'}`.padEnd(64) +
        `${c.picks ? ((100 * c.prob) / c.picks).toFixed(1) : '-'} %`.padEnd(13) +
        `${c.picks ? ((100 * c.base) / c.picks).toFixed(1) : '-'} %`.padEnd(8) +
        `${c.picks ? `${(100 * (c.hits - c.base) / c.picks) >= 0 ? '+' : ''}${((100 * (c.hits - c.base)) / c.picks).toFixed(1)}` : '-'}`.padEnd(9) +
        top,
    );
  }
  console.log('');
}
