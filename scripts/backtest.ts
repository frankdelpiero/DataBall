/**
 * Backtest del modelo sobre los datos de public/data/leagues/{id}.json.
 *
 *   npx tsx scripts/backtest.ts                 → esp-1 y eng-1
 *   npx tsx scripts/backtest.ts ita-1 ger-1     → otras ligas
 *   Opciones:
 *     --season=2024-25   temporada a evaluar (por defecto la más reciente completada;
 *                        "latest" = la más reciente aunque esté en curso, "all" = todas)
 *     --from-round=8     primera jornada evaluada (ambos equipos con ≥ N−1 partidos en la temporada)
 *     --grid             búsqueda por coordenadas de parámetros (vida media, k, rho, dispersión)
 *     --set=clave:valor  fija un parámetro (repetible), p. ej. --set=halfLifeDays:180
 *
 * Para cada partido se predice con asOf = fecha del partido (solo datos anteriores)
 * y se compara con una línea base = frecuencia histórica de la liga hasta esa fecha.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LeagueData, Match } from '../src/types';
import { DEFAULT_PARAMS, predict, type ModelParams } from '../src/model';

type Market = '1X2' | 'O2.5 goles' | 'O9.5 córners' | 'O4.5 amarillas';
const MARKETS: Market[] = ['1X2', 'O2.5 goles', 'O9.5 córners', 'O4.5 amarillas'];

interface Sample {
  /** Probabilidades del modelo y de la base (1X2: [H, D, A]; binario: [pOver]). */
  model: number[];
  base: number[];
  /** Resultado one-hot (1X2) o [0/1]. */
  outcome: number[];
  /** Probabilidad implícita en las cuotas de cierre, sin margen (si el partido las tiene). */
  market?: number[];
}

/** Probabilidades sin margen de unas cuotas decimales (normalización proporcional). */
function implied(odds: number[]): number[] {
  const inv = odds.map((o) => 1 / o);
  const s = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / s);
}

/* ------------------------------ Argumentos ------------------------------ */

const argv = process.argv.slice(2);
const flag = (name: string) => argv.find((a) => a.startsWith(`--${name}`));
const flagValue = (name: string) => flag(name)?.split('=')[1];
const leagues = argv.filter((a) => !a.startsWith('--'));
if (leagues.length === 0) leagues.push('esp-1', 'eng-1');
const fromRound = Number(flagValue('from-round') ?? 8);
const forcedSeason = flagValue('season');
const doGrid = !!flag('grid');
const overrides: Partial<ModelParams> = {};
for (const a of argv.filter((x) => x.startsWith('--set='))) {
  const [k, v] = a.slice(6).split(':');
  (overrides as Record<string, number>)[k] = Number(v);
}

/* ------------------------------- Utilidades ------------------------------- */

function loadLeague(id: string): LeagueData | null {
  const file = resolve(process.cwd(), 'public', 'data', 'leagues', `${id}.json`);
  if (!existsSync(file)) {
    console.warn(`⚠ No existe ${file}`);
    return null;
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as LeagueData;
  data.matches.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return data;
}

function pickSeason(data: LeagueData): string | null {
  if (forcedSeason === 'latest') return [...new Set(data.matches.map((m) => m.season))].sort().pop() ?? null;
  if (forcedSeason) return forcedSeason;
  const bySeason = new Map<string, Match[]>();
  for (const m of data.matches) {
    const arr = bySeason.get(m.season) ?? [];
    arr.push(m);
    bySeason.set(m.season, arr);
  }
  const seasons = [...bySeason.keys()].sort().reverse();
  for (const s of seasons) {
    const ms = bySeason.get(s)!;
    const teams = new Set(ms.flatMap((m) => [m.home, m.away])).size;
    if (ms.length >= 0.95 * teams * (teams - 1)) return s;
  }
  return seasons[0] ?? null;
}

function evalMatches(data: LeagueData, season: string): Match[] {
  const played = new Map<string, number>();
  const out: Match[] = [];
  for (const m of data.matches) {
    if (season !== 'all' && m.season !== season) continue;
    const kh = m.season + '|' + m.home;
    const ka = m.season + '|' + m.away;
    const ph = played.get(kh) ?? 0;
    const pa = played.get(ka) ?? 0;
    if (ph >= fromRound - 1 && pa >= fromRound - 1) out.push(m);
    played.set(kh, ph + 1);
    played.set(ka, pa + 1);
  }
  return out;
}

/** Frecuencias de liga con partidos anteriores a la fecha (línea base). */
function baseline(prior: readonly Match[]) {
  let n = 0, h = 0, d = 0, o25 = 0, cn = 0, c95 = 0, yn = 0, y45 = 0;
  for (const m of prior) {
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
  return {
    x12: n ? [h / n, d / n, (n - h - d) / n] : [0.45, 0.27, 0.28],
    o25: n ? o25 / n : 0.5,
    c95: cn ? c95 / cn : null,
    y45: yn ? y45 / yn : null,
  };
}

function runLeague(data: LeagueData, season: string, params: Partial<ModelParams>): Record<Market, Sample[]> {
  const res: Record<Market, Sample[]> = { '1X2': [], 'O2.5 goles': [], 'O9.5 córners': [], 'O4.5 amarillas': [] };
  let priorIdx = 0;
  const evalSet = evalMatches(data, season);
  for (const m of evalSet) {
    const day = m.date.slice(0, 10);
    while (priorIdx < data.matches.length && data.matches[priorIdx].date.slice(0, 10) < day) priorIdx++;
    const base = baseline(data.matches.slice(0, priorIdx));
    const p = predict(
      data,
      { id: m.id, date: m.date, home: m.home, away: m.away, referee: m.referee, round: null },
      { asOf: day, params },
    );
    const res1x2 = m.homeGoals > m.awayGoals ? [1, 0, 0] : m.homeGoals === m.awayGoals ? [0, 1, 0] : [0, 0, 1];
    const o = m.odds ?? null;
    res['1X2'].push({
      model: [p.pHome, p.pDraw, p.pAway],
      base: base.x12,
      outcome: res1x2,
      market: o ? implied([o.h, o.d, o.a]) : undefined,
    });
    const g25 = p.goals.find((g) => g.line === 2.5)!;
    res['O2.5 goles'].push({
      model: [g25.pOver],
      base: [base.o25],
      outcome: [m.homeGoals + m.awayGoals > 2.5 ? 1 : 0],
      market: o && o.o25 && o.u25 ? [implied([o.o25, o.u25])[0]] : undefined,
    });
    const c95 = p.corners?.find((c) => c.line === 9.5);
    if (c95 && base.c95 !== null && m.homeCorners !== null && m.awayCorners !== null) {
      res['O9.5 córners'].push({
        model: [c95.pOver],
        base: [base.c95],
        outcome: [m.homeCorners + m.awayCorners > 9.5 ? 1 : 0],
      });
    }
    const y45 = p.cards?.find((c) => c.line === 4.5);
    if (y45 && base.y45 !== null && m.homeYellow !== null && m.awayYellow !== null) {
      res['O4.5 amarillas'].push({
        model: [y45.pOver],
        base: [base.y45],
        outcome: [m.homeYellow + m.awayYellow > 4.5 ? 1 : 0],
      });
    }
  }
  return res;
}

/** Brier: Σ_k (p_k − o_k)² promediado (1X2 multiclase, rango 0..2; binario 0..1). */
function brier(samples: Sample[], which: 'model' | 'base' | 'market'): number {
  if (!samples.length) return NaN;
  let s = 0;
  for (const x of samples) {
    const p = x[which]!;
    for (let k = 0; k < p.length; k++) s += (p[k] - x.outcome[k]) ** 2;
  }
  return s / samples.length;
}

function logLoss(samples: Sample[], which: 'model' | 'base'): number {
  if (!samples.length) return NaN;
  let s = 0;
  for (const x of samples) {
    const p = x[which];
    if (p.length === 1) s -= Math.log(Math.max(1e-12, x.outcome[0] ? p[0] : 1 - p[0]));
    else s -= Math.log(Math.max(1e-12, p[x.outcome.indexOf(1)]));
  }
  return s / samples.length;
}

/** Calibración por deciles (1X2: las tres probabilidades agrupadas). */
function calibration(samples: Sample[]): { bin: string; n: number; pred: number; obs: number }[] {
  const bins = Array.from({ length: 10 }, () => ({ n: 0, sp: 0, so: 0 }));
  for (const x of samples) {
    for (let k = 0; k < x.model.length; k++) {
      const b = Math.min(9, Math.floor(x.model[k] * 10));
      bins[b].n++;
      bins[b].sp += x.model[k];
      bins[b].so += x.outcome[k];
    }
  }
  return bins
    .map((b, i) => ({ bin: `${i * 10}-${i * 10 + 10}%`, n: b.n, pred: b.n ? b.sp / b.n : NaN, obs: b.n ? b.so / b.n : NaN }))
    .filter((r) => r.n > 0);
}

const pct = (x: number) => (Number.isFinite(x) ? (100 * x).toFixed(1).padStart(5) + '%' : '   - ');
const f4 = (x: number) => (Number.isFinite(x) ? x.toFixed(4) : '  -   ');

function merge(all: Record<Market, Sample[]>[]): Record<Market, Sample[]> {
  const out = { '1X2': [], 'O2.5 goles': [], 'O9.5 córners': [], 'O4.5 amarillas': [] } as Record<Market, Sample[]>;
  for (const r of all) for (const k of MARKETS) out[k].push(...r[k]);
  return out;
}

function report(title: string, r: Record<Market, Sample[]>, withCalibration: boolean) {
  console.log(`\n=== ${title} ===`);
  console.log('Mercado            n     Brier modelo  Brier base   Δ(%)     LogLoss modelo  LogLoss base');
  for (const k of MARKETS) {
    const s = r[k];
    const bm = brier(s, 'model');
    const bb = brier(s, 'base');
    console.log(
      `${k.padEnd(17)} ${String(s.length).padStart(4)}   ${f4(bm)}        ${f4(bb)}     ${
        Number.isFinite(bm) ? ((100 * (bm - bb)) / bb).toFixed(2).padStart(6) : '   -  '
      }   ${f4(logLoss(s, 'model'))}          ${f4(logLoss(s, 'base'))}`,
    );
  }
  // Referencia de mercado: mismos partidos con cuotas, modelo frente a cuotas de cierre.
  const withOdds = MARKETS.map((k) => [k, r[k].filter((x) => x.market)] as const).filter(([, s]) => s.length);
  if (withOdds.length) {
    console.log('  Frente a las cuotas de cierre (partidos con cuotas):');
    for (const [k, s] of withOdds) {
      const bm = brier(s, 'model');
      const bk = brier(s, 'market');
      console.log(
        `    ${k.padEnd(15)} n=${String(s.length).padStart(4)}  Brier modelo ${f4(bm)}  cuotas ${f4(bk)}  Δ ${((100 * (bm - bk)) / bk).toFixed(2)} %`,
      );
    }
  }
  if (!withCalibration) return;
  for (const k of MARKETS) {
    if (!r[k].length) continue;
    console.log(`\n  Calibración ${k} (predicho vs observado):`);
    for (const row of calibration(r[k])) {
      console.log(`    ${row.bin.padEnd(8)} n=${String(row.n).padStart(4)}  pred ${pct(row.pred)}  obs ${pct(row.obs)}`);
    }
  }
}

/* --------------------------------- Main --------------------------------- */

const datasets: { id: string; data: LeagueData; season: string }[] = [];
for (const id of leagues) {
  const data = loadLeague(id);
  if (!data) continue;
  const season = pickSeason(data);
  if (!season) {
    console.warn(`⚠ ${id}: sin partidos`);
    continue;
  }
  datasets.push({ id, data, season });
}
if (!datasets.length) {
  console.error('No hay datos que evaluar. Genera antes public/data/leagues/*.json (npm run ingest).');
  process.exit(1);
}

const t0 = performance.now();
const base: Partial<ModelParams> = { ...overrides };
const results = datasets.map((d) => runLeague(d.data, d.season, base));
datasets.forEach((d, i) => report(`${d.id} — temporada ${d.season} (desde jornada ${fromRound})`, results[i], true));
if (datasets.length > 1) report('Todas las ligas', merge(results), false);
const nPred = results.reduce((s, r) => s + r['1X2'].length, 0);
console.log(`\n${nPred} predicciones en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
console.log('Parámetros:', JSON.stringify({ ...DEFAULT_PARAMS, ...base }));

if (doGrid) {
  /** Objetivo: suma de Brier relativos (modelo/base) de los cuatro mercados con datos. */
  const score = (p: Partial<ModelParams>) => {
    const r = merge(datasets.map((d) => runLeague(d.data, d.season, p)));
    const per = Object.fromEntries(MARKETS.map((k) => [k, brier(r[k], 'model')])) as Record<Market, number>;
    return per;
  };
  const grid: Partial<Record<keyof ModelParams, number[]>> = {
    halfLifeDays: [60, 90, 120, 180, 270, 400],
    kTeam: [1, 2.5, 5, 10, 20],
    kVenue: [1, 2, 4, 8, 16, 32],
    sotWeight: [0, 0.3, 0.5, 0.7, 1],
    rho: [-0.15, -0.1, -0.05, 0],
    promotedAtt: [0.75, 0.85, 1],
    promotedDef: [1, 1.15, 1.3],
    kScaleCorners: [1, 2, 4, 8, 16],
    kScaleCards: [1, 2, 4, 8, 16],
    cornerSizeMin: [5, 8, 15, 30, 1e4],
    cardSizeMin: [3, 6, 10, 20, 1e4],
  };
  // Qué mercados afecta cada parámetro (para decidir con el Brier pertinente).
  const affects: Partial<Record<keyof ModelParams, Market[]>> = {
    halfLifeDays: MARKETS,
    kTeam: MARKETS,
    kVenue: MARKETS,
    sotWeight: ['1X2', 'O2.5 goles'],
    rho: ['1X2', 'O2.5 goles'],
    promotedAtt: ['1X2', 'O2.5 goles'],
    promotedDef: ['1X2', 'O2.5 goles'],
    kScaleCorners: ['O9.5 córners'],
    kScaleCards: ['O4.5 amarillas'],
    cornerSizeMin: ['O9.5 córners'],
    cardSizeMin: ['O4.5 amarillas'],
  };
  const cur: Partial<ModelParams> = { ...base };
  const objective = (per: Record<Market, number>, ms: Market[]) =>
    ms.reduce((s, k) => s + (Number.isFinite(per[k]) ? per[k] : 0), 0);
  console.log('\n=== Búsqueda por coordenadas (Brier del modelo, menor es mejor) ===');
  for (let pass = 0; pass < 2; pass++) {
    for (const key of Object.keys(grid) as (keyof ModelParams)[]) {
      const ms = affects[key]!;
      let best = { v: (cur[key] ?? DEFAULT_PARAMS[key]) as number, s: Infinity };
      const line: string[] = [];
      for (const v of grid[key]!) {
        const per = score({ ...cur, [key]: v });
        const s = objective(per, ms);
        line.push(`${v}→${s.toFixed(4)}`);
        if (s < best.s - 1e-9) best = { v, s };
      }
      (cur as Record<string, number>)[key] = best.v;
      console.log(`  ${String(key).padEnd(14)} ${line.join('  ')}   ⇒ ${best.v}`);
    }
  }
  console.log('\nMejores parámetros:', JSON.stringify(cur));
  const final = merge(datasets.map((d) => runLeague(d.data, d.season, cur)));
  report('Todas las ligas con parámetros ajustados', final, false);
}
