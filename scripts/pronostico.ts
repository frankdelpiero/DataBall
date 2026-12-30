/**
 * Pronóstico de un partido con el modelo de la web (src/model), en JSON por la salida estándar.
 * Lo usa la skill analista-partidos (dossier.py) para que los informes y la web den las mismas cifras.
 *
 *   npx tsx scripts/pronostico.ts "Bayern Munich" "Werder Bremen" --liga ger-1 --fecha 2026-12-18
 *   npx tsx scripts/pronostico.ts "Barcelona" "Arsenal" --liga esp-1 --liga-visitante eng-1
 *   Opciones: --arbitro "Nombre"   (factor de árbitro en tarjetas, si tiene historial)
 *
 * Los nombres deben ser los de los datos (public/data/leagues/{id}.json). Solo se usan partidos
 * anteriores a --fecha (por defecto, hoy).
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LeagueData, MarketLine, Prediction, StyleFile } from '../src/types';
import { DEFAULT_PARAMS, leagueAverages, leagueRates, predict, predictCross } from '../src/model';
import { EDGE_MIN, RECOMMEND_LINES, THRESHOLDS, baseRate, beatsLeague, recommend, type MarketKey } from '../src/model/recommend';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LINES = {
  goals: [0.5, 1.5, 2.5, 3.5, 4.5],
  corners: [7.5, 8.5, 9.5, 10.5, 11.5],
  cards: [1.5, 2.5, 3.5, 4.5, 5.5, 6.5],
};

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flagged = new Set(['--liga', '--liga-visitante', '--fecha', '--arbitro']);
const positional = argv.filter((a, i) => !a.startsWith('--') && !flagged.has(argv[i - 1] ?? ''));

function fail(error: string, extra: Record<string, unknown> = {}): never {
  console.log(JSON.stringify({ error, ...extra }, null, 1));
  process.exit(2);
}

const [homeName, awayName] = positional;
const leagueHome = opt('liga') ?? fail('Falta --liga (id de la liga del local, p. ej. esp-1)');
const leagueAway = opt('liga-visitante') ?? leagueHome;
const date = (opt('fecha') ?? new Date().toISOString()).slice(0, 10);
const referee = opt('arbitro') ?? null;
if (!homeName || !awayName) fail('Uso: pronostico.ts "Local" "Visitante" --liga id [--liga-visitante id] [--fecha AAAA-MM-DD] [--arbitro nombre]');

function load(id: string): { data: LeagueData; styles: StyleFile | null } {
  const file = resolve(ROOT, 'public', 'data', 'leagues', `${id}.json`);
  if (!existsSync(file)) fail(`No existe la liga ${id} en ${file}`);
  const data = JSON.parse(readFileSync(file, 'utf8')) as LeagueData;
  data.matches.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const sf = resolve(ROOT, 'public', 'data', 'styles', `${id}.json`);
  const styles = existsSync(sf) ? (JSON.parse(readFileSync(sf, 'utf8')) as StyleFile) : null;
  return { data, styles };
}

const H = load(leagueHome);
const A = leagueAway === leagueHome ? H : load(leagueAway);
for (const [name, side] of [
  [homeName, H],
  [awayName, A],
] as const) {
  const teams = new Set(side.data.matches.flatMap((m) => [m.home, m.away]));
  if (!teams.has(name)) fail(`El equipo «${name}» no aparece en ${side.data.league.id}`, { equipos: [...teams].sort() });
}

const cross = leagueAway !== leagueHome;
const pred: Prediction = cross
  ? predictCross(
      { data: H.data, team: homeName, styles: H.styles },
      { data: A.data, team: awayName, styles: A.styles },
      { date, referee, lines: LINES },
    )
  : predict(
      H.data,
      { id: 'skill', date, home: homeName, away: awayName, referee, round: null },
      { styles: H.styles, asOf: date, lines: LINES },
    );

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const overMap = (lines: MarketLine[]) => Object.fromEntries(lines.map((l) => [String(l.line), r3(l.pOver)]));
const underMap = (lines: MarketLine[]) => Object.fromEntries(lines.map((l) => [String(l.line), r3(1 - l.pOver)]));

function rec(k: MarketKey, lines: MarketLine[] | null) {
  if (!lines) return null;
  const usable = lines.filter((l) => RECOMMEND_LINES[k].includes(l.line));
  const r = recommend(usable, THRESHOLDS[k]);
  if (!r) return null;
  const base = baseRate(r, rates[k]);
  return {
    lado: r.side === 'over' ? 'Over' : 'Under',
    linea: r.line,
    prob: r3(r.prob),
    media_liga: base === null ? null : r3(base),
    aporta: base === null ? null : beatsLeague(r, base),
  };
}
const rates = leagueRates(H.data, A.data, date);

const avgH = leagueAverages(H.data, { asOf: date });

// Fiabilidad histórica por mercado (scripts/fiabilidad.ts); en cruces, la peor de las dos ligas.
type Rel = { n: number; delta_pct: number; nivel: string };
const relFile = resolve(ROOT, 'public', 'data', 'fiabilidad.json');
const relAll = existsSync(relFile)
  ? (JSON.parse(readFileSync(relFile, 'utf8')) as { ligas: Record<string, { mercados: Record<string, Rel> }> }).ligas
  : {};
const ORDER = ['sin datos', 'baja', 'media', 'alta'];
function reliability(market: string): Rel | null {
  const a = relAll[leagueHome]?.mercados[market] ?? null;
  const b = relAll[leagueAway]?.mercados[market] ?? null;
  if (!a || !b) return a ?? b;
  return ORDER.indexOf(a.nivel) <= ORDER.indexOf(b.nivel) ? a : b;
}
const maxDate = (d: LeagueData) => d.matches.reduce((m, x) => (x.date > m ? x.date : m), '').slice(0, 10);

const out = {
  modelo: {
    nombre: 'DataBall · src/model con tiros a puerta (el mismo que la web)',
    descripcion:
      'Dixon-Coles con fuerzas de ataque y defensa en casa y fuera, ajuste por rivales, ponderación por recencia, tiros a puerta además de goles y encogimiento (ascendidos con prior propio). Córners y amarillas: binomial negativa con factor de árbitro y agresividad de estilo. Cruces entre ligas: ajuste por nivel de liga.',
    parametros: DEFAULT_PARAMS,
    umbrales_recomendacion: THRESHOLDS,
    ventaja_minima_sobre_liga: EDGE_MIN,
    cruce_entre_ligas: cross,
    datos_hasta: { local: maxDate(H.data), visitante: maxDate(A.data) },
    fiabilidad_muestra: pred.reliability,
  },
  goles: {
    goles_esperados: { local: r2(pred.lambdaHome), visitante: r2(pred.lambdaAway), total: r2(pred.lambdaHome + pred.lambdaAway) },
    p_1: r3(pred.pHome),
    p_X: r3(pred.pDraw),
    p_2: r3(pred.pAway),
    ambos_marcan: r3(pred.pBtts),
    p_over: overMap(pred.goals),
    p_under: underMap(pred.goals),
    marcadores_probables: pred.topScores.slice(0, 6).map((s) => ({ marcador: `${s.home}-${s.away}`, p: r3(s.p) })),
  },
  corners:
    pred.corners && pred.expectedCorners
      ? {
          esperado: {
            local: r2(pred.expectedCorners.home),
            visitante: r2(pred.expectedCorners.away),
            total: r2(pred.expectedCorners.total),
          },
          media_liga_temporada: avgH.corners ? r2(avgH.corners.total) : null,
          p_over: overMap(pred.corners),
          p_under: underMap(pred.corners),
        }
      : null,
  tarjetas:
    pred.cards && pred.expectedYellow
      ? {
          esperado: {
            local: r2(pred.expectedYellow.home),
            visitante: r2(pred.expectedYellow.away),
            total: r2(pred.expectedYellow.total),
          },
          media_liga_temporada: avgH.yellow ? r2(avgH.yellow.total) : null,
          factor_arbitro: pred.refereeFactor === null ? null : r3(pred.refereeFactor),
          p_over: overMap(pred.cards),
          p_under: underMap(pred.cards),
        }
      : null,
  liga_temporada: {
    temporada: avgH.season,
    partidos: avgH.matches,
    goles_por_partido: r2(avgH.goals.total),
    corners_por_partido: avgH.corners ? r2(avgH.corners.total) : null,
    amarillas_por_partido: avgH.yellow ? r2(avgH.yellow.total) : null,
  },
  recomendaciones: {
    goles: rec('goals', pred.goals),
    corners: rec('corners', pred.corners),
    tarjetas: rec('cards', pred.cards),
  },
  fiabilidad_historica: {
    criterio: 'Brier del modelo frente a la frecuencia de la liga en las dos últimas temporadas: alta ≥5 % mejor, media 1-5 %, baja <1 % o peor.',
    '1x2': reliability('1x2'),
    goles_o25: reliability('goles_o25'),
    corners_o95: reliability('corners_o95'),
    tarjetas_o45: reliability('tarjetas_o45'),
  },
};

console.log(JSON.stringify(out, null, 1));
