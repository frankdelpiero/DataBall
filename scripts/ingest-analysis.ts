/**
 * Análisis de datos por liga: estadísticas de temporada de equipos y jugadores, y xG por partido.
 *
 * Fuentes:
 *  - API pública de ESPN: clasificación, estadísticas por equipo y por jugador.
 *  - CSV de football-data.co.uk ya descargado por ingest-csv (data/raw/csv): xG, tiros, córners…
 *  - API de Fantasy Premier League: xG y xA por jugador (solo Premier).
 *
 * Salida: public/data/analysis/{liga}.json e index.json (solo las ligas con análisis).
 * Si una liga falla se conserva su fichero anterior: nunca bloquea la actualización semanal.
 *
 * Uso: npm run ingest:analysis                  (omite lo generado hace menos de 20 h)
 *      npm run ingest:analysis -- --force esp-1 (fuerza y limita las ligas)
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AnalysisData, AnalysisInfo, AnalysisMatch, AnalysisPlayer, AnalysisTeam, Pair, Stats } from '../src/types';
import { LEAGUES, csvSeasonCode, seasonLabel, splitSeasonStart, type CatalogLeague } from './leagues';
import { TEAM_ALIASES, teamSimilarity } from './team-aliases';
import { dmyToIso, p, parseCsv, readJson, sleep, writeJson } from './lib/util';

/** ESPN rechaza los agentes que se identifican como "fetcher"; este es el nombre del proyecto. */
const USER_AGENT = 'DataBall/1.0';

const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues';
const SITE = 'https://site.api.espn.com/apis';
const THREADS = 6;
const FRESH_MS = 20 * 3600 * 1000;
const CACHE = p('data', 'cache', 'analysis', new Date().toISOString().slice(0, 10));
const OUT = p('public', 'data', 'analysis');

/**
 * Liga del catálogo → código de ESPN. Las demás no tienen análisis porque les falta alguna fuente:
 * xG por partido (CSV) o estadísticas de equipos y jugadores (ESPN).
 */
const ESPN: Record<string, string> = {
  'esp-1': 'esp.1', 'eng-1': 'eng.1', 'ita-1': 'ita.1', 'ger-1': 'ger.1', 'fra-1': 'fra.1', 'ned-1': 'ned.1',
  'por-1': 'por.1', 'eng-2': 'eng.2', 'esp-2': 'esp.2', 'bel-1': 'bel.1', 'tur-1': 'tur.1', 'sco-1': 'sco.1',
  'ita-2': 'ita.2', 'ger-2': 'ger.2', 'fra-2': 'fra.2', 'eng-3': 'eng.3', 'eng-4': 'eng.4', 'gre-1': 'gre.1',
};

/** Nombres de ESPN que no resuelven TEAM_ALIASES ni la similitud. */
const ESPN_ALIASES: Record<string, string> = {
  Internazionale: 'Inter', 'FC Cologne': 'FC Koln', 'Paris Saint-Germain': 'Paris SG', 'Stade Rennais': 'Rennes',
  Deportivo: 'La Coruna', 'RC Celta Fortuna': 'Celta B', Braga: 'Sp Braga', 'Vitória de Guimaraes': 'Guimaraes',
  'Sint-Truidense': 'St Truiden', 'Waasland-Beveren': 'Beveren', 'Union St.-Gilloise': 'St. Gilloise',
  'Zulte-Waregem': 'Waregem', 'Man Utd': 'Man United', Spurs: 'Tottenham',
};

/* Nombre en ESPN → clave propia. "blockedShots" se omite a propósito: mezcla tiros propios y ajenos. */
const TEAM_STATS: Record<string, string> = {
  goalAssists: 'ast', accuratePasses: 'pasOk', totalPasses: 'pas', accurateCrosses: 'cenOk', totalCrosses: 'cen',
  totalLongBalls: 'lar', accurateThroughBalls: 'filOk', shotAssists: 'pasTiro', bigChanceCreated: 'ocCre',
  shotsOnPost: 'palos', penaltyKickGoals: 'pen', offsides: 'fj', headedGoals: 'gCab', interceptions: 'inter',
  totalTackles: 'ent', effectiveTackles: 'entOk', totalClearance: 'desp', recoveries: 'recu', duels: 'due',
  duelsWon: 'dueOk', saves: 'par', crossesCaught: 'cenAt', punches: 'puno', penaltyKicksSaved: 'penPar',
  bigChanceSaves: 'parOc', foulsCommitted: 'fal', foulsSuffered: 'falR', yellowCards: 'ama', redCards: 'roj',
  ownGoals: 'pp', handBalls: 'manos', possessionPct: 'pos',
};
const PLAYER_STATS: Record<string, string> = {
  appearances: 'pj', minutes: 'min', totalGoals: 'gol', goalAssists: 'ast', totalShots: 'tir', shotsOnTarget: 'tp',
  penaltyKickGoals: 'pen', shotsOnPost: 'palos', offsides: 'fj', touchesInOppBox: 'tArea', bigChanceMissed: 'ocFal',
  accuratePasses: 'pasOk', totalPasses: 'pas', shotAssists: 'pasTiro', bigChanceCreated: 'ocCre', accurateCrosses: 'cenOk',
  totalCrosses: 'cen', accurateLongBalls: 'larOk', progressiveCarries: 'cond', touches: 'toq', interceptions: 'inter',
  totalTackles: 'ent', effectiveTackles: 'entOk', totalClearance: 'desp', recoveries: 'recu', duels: 'due', duelsWon: 'dueOk',
  saves: 'par', goalsConceded: 'gc', cleanSheet: 'p0', crossesCaught: 'cenAt', punches: 'puno', penaltyKicksSaved: 'penPar',
  bigChanceSaves: 'parOc', foulsCommitted: 'fal', foulsSuffered: 'falR', yellowCards: 'ama', redCards: 'roj', ownGoals: 'pp',
};
const POSITION: Record<string, AnalysisPlayer['position']> = { G: 'POR', D: 'DEF', M: 'CEN', F: 'DEL' };

/* ---------------- Formas mínimas de las respuestas ---------------- */

interface RawStats { splits: { categories: { stats: { name: string; value?: number }[] }[] } }
interface RawTeams {
  sports: { leagues: { season: { year: number }; teams: { team: { id: string; displayName: string; shortDisplayName: string } }[] }[] }[];
}
interface RawAthlete { id: string; displayName: string; position?: { abbreviation?: string } }
interface RawLeaders { categories: { name: string; leaders: { displayValue: string; athlete: { $ref: string }; team?: { $ref: string } }[] }[] }
interface RawStandings {
  children: { standings: { entries: { team: { id: string }; stats: { name: string; value?: number }[] }[] } }[];
}
interface RawFantasy {
  teams: { id: number; name: string }[];
  elements: {
    team: number; first_name: string; second_name: string; web_name: string; known_name?: string;
    minutes: number; goals_scored: number; expected_goals: string; expected_assists: string;
  }[];
}

/* ---------------- Descarga ---------------- */

/** JSON con caché del día en disco y reintentos; null si la fuente responde 404. */
async function get<T>(url: string, file: string): Promise<T | null> {
  const dest = `${CACHE}/${file}`;
  if (existsSync(dest)) return JSON.parse(readFileSync(dest, 'utf8')) as T;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(40_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const text = await res.text();
      const json = JSON.parse(text) as T;
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(`${dest}.tmp`, text);
      renameSync(`${dest}.tmp`, dest);
      return json;
    } catch (e) {
      if (attempt === 4) throw e;
      await sleep(2000 * attempt);
    }
  }
}
async function must<T>(url: string, file: string): Promise<T> {
  const r = await get<T>(url, file);
  if (r === null) throw new Error(`no encontrado: ${url}`);
  return r;
}
async function pool(jobs: (() => Promise<void>)[]): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: THREADS }, async () => { while (next < jobs.length) await jobs[next++](); }));
}

/* ---------------- Utilidades ---------------- */

const round = (v: number) => Math.round(v * 1000) / 1000;
const refId = (ref: string, kind: string) => new RegExp(`/${kind}/(\\d+)`).exec(ref)?.[1] ?? '';
const csvNum = (v: string | undefined): number | null => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function pickStats(raw: RawStats, map: Record<string, string>): Stats {
  const out: Stats = {};
  for (const c of raw.splits.categories) for (const s of c.stats) if (map[s.name] && s.value !== undefined) out[map[s.name]] = round(s.value);
  return out;
}

/** Si toda la liga tiene 0 en una clave, la fuente no la cubre: se elimina para no confundirla con un cero real. */
function dropUncovered(rows: { stats: Stats }[], keys: string[]): void {
  for (const k of keys) if (!rows.some((r) => r.stats[k])) for (const r of rows) delete r.stats[k];
}

/** Empareja uno a uno los nombres de una fuente con los de football-data, empezando por los más claros. */
function matchNames(ours: string[], theirs: { key: string; names: string[] }[]): Map<string, string> {
  const pairs = theirs.flatMap((t) =>
    ours.map((name) => {
      const alias = t.names.some((n) => n === name || ESPN_ALIASES[n] === name || TEAM_ALIASES[n] === name);
      return { key: t.key, name, score: alias ? 2 : Math.max(...t.names.map((n) => teamSimilarity(n, name))) };
    }),
  );
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const x of pairs.sort((a, b) => b.score - a.score)) {
    if (map.has(x.key) || used.has(x.name) || x.score < 0.35) continue;
    map.set(x.key, x.name);
    used.add(x.name);
  }
  return map;
}

/* ---------------- Construcción ---------------- */

function readMatches(lg: CatalogLeague, start: number): AnalysisMatch[] {
  const file = p('data', 'raw', 'csv', csvSeasonCode(start), `${lg.csvCode}.csv`);
  if (!existsSync(file)) throw new Error('falta el CSV; ejecuta antes npm run ingest:csv');
  const out: AnalysisMatch[] = [];
  for (const r of parseCsv(readFileSync(file, 'utf8'))) {
    const date = dmyToIso(r.Date ?? '');
    const [hg, ag] = [csvNum(r.FTHG), csvNum(r.FTAG)];
    if (!date || !r.HomeTeam || !r.AwayTeam || hg === null || ag === null) continue;
    const pair = (h: string, a: string): Pair => [csvNum(r[h]), csvNum(r[a])];
    out.push({
      date, home: r.HomeTeam, away: r.AwayTeam, goals: [hg, ag], halfTime: pair('HTHG', 'HTAG'), xg: pair('HxG', 'AxG'),
      shots: pair('HS', 'AS'), onTarget: pair('HST', 'AST'), corners: pair('HC', 'AC'), fouls: pair('HF', 'AF'),
      yellow: pair('HY', 'AY'), red: pair('HR', 'AR'),
    });
  }
  if (!out.length) throw new Error('el CSV de la temporada no tiene partidos jugados');
  return out;
}

/** Totales de un equipo a partir de sus partidos (a favor y en contra). */
function teamTotals(matches: AnalysisMatch[], team: string): Stats {
  const s: Record<string, number> = { pj: 0, g: 0, e: 0, p: 0, p0: 0 };
  const add = (k: string, v: number | null) => { if (v !== null) s[k] = round((s[k] ?? 0) + v); };
  for (const m of matches) {
    if (m.home !== team && m.away !== team) continue;
    const [i, j] = m.home === team ? [0, 1] : [1, 0];
    s.pj++;
    s[m.goals[i] > m.goals[j] ? 'g' : m.goals[i] === m.goals[j] ? 'e' : 'p']++;
    if (m.goals[j] === 0) s.p0++;
    for (const [own, against, v] of [['gf', 'gc', m.goals], ['xgf', 'xgc', m.xg], ['tir', 'tirC', m.shots], ['tp', 'tpC', m.onTarget], ['cor', 'corC', m.corners]] as const) {
      add(own, v[i]);
      add(against, v[j]);
    }
  }
  return s;
}

/** xG y xA de Fantasy Premier League, cruzando por equipo, nombre y minutos. Devuelve cuántos jugadores casan. */
function addFantasy(raw: RawFantasy, players: AnalysisPlayer[], teams: string[]): number {
  const byTeam = matchNames(teams, raw.teams.map((t) => ({ key: String(t.id), names: [t.name] })));
  let done = 0;
  for (const pl of players) {
    let best: RawFantasy['elements'][number] | null = null;
    let bestScore = 0;
    for (const f of raw.elements) {
      if (!f.minutes || byTeam.get(String(f.team)) !== pl.team) continue;
      const names = [`${f.first_name} ${f.second_name}`, f.web_name, f.known_name || f.web_name];
      // mismos minutos y goles es prueba casi segura de que es la misma persona
      const same = Math.abs(f.minutes - (pl.stats.min ?? 0)) <= 15 && f.goals_scored === pl.stats.gol;
      const score = Math.max(...names.map((n) => teamSimilarity(n, pl.name))) + (same ? 0.6 : 0);
      if (score > bestScore) [best, bestScore] = [f, score];
    }
    if (!best || bestScore < 0.8) continue;
    pl.stats.xg = Number(best.expected_goals);
    pl.stats.xa = Number(best.expected_assists);
    done++;
  }
  return done;
}

async function buildLeague(lg: CatalogLeague, code: string): Promise<AnalysisData> {
  const start = splitSeasonStart();
  const matches = readMatches(lg, start);
  const names = [...new Set(matches.flatMap((m) => [m.home, m.away]))];

  const info = (await must<RawTeams>(`${SITE}/site/v2/sports/soccer/${code}/teams?limit=100`, `${code}/equipos.json`)).sports[0].leagues[0];
  if (info.season.year !== start) throw new Error(`ESPN sigue en la temporada ${info.season.year}`);
  const base = `${CORE}/${code}/seasons/${start}`;
  const nameOf = matchNames(names, info.teams.map(({ team }) => ({ key: team.id, names: [team.displayName, team.shortDisplayName] })));
  const orphans = info.teams.filter(({ team }) => !nameOf.has(team.id)).map(({ team }) => team.displayName);
  if (orphans.length) throw new Error(`equipos sin equivalencia: ${orphans.join(', ')}`);

  // Equipos y plantillas
  const roster = new Map<string, { athlete: RawAthlete; team: string }>();
  const teams: AnalysisTeam[] = [];
  for (const [id, name] of nameOf) {
    const raw = await must<RawStats>(`${base}/types/1/teams/${id}/statistics`, `${code}/equipo_${id}.json`);
    teams.push({ name, rank: 0, points: 0, stats: { ...pickStats(raw, TEAM_STATS), ...teamTotals(matches, name) } });
    const r = await get<{ athletes?: RawAthlete[] }>(`${SITE}/site/v2/sports/soccer/${code}/teams/${id}/roster`, `${code}/plantilla_${id}.json`);
    for (const a of r?.athletes ?? []) roster.set(a.id, { athlete: a, team: name });
  }

  // Control: la clasificación de ESPN debe coincidir con la suma de partidos del CSV
  const table = await must<RawStandings>(`${SITE}/v2/sports/soccer/${code}/standings`, `${code}/clasificacion.json`);
  for (const x of table.children.flatMap((c) => c.standings.entries)) {
    const t = teams.find((y) => y.name === nameOf.get(x.team.id));
    if (!t) continue;
    const v = Object.fromEntries(x.stats.map((s) => [s.name, s.value ?? 0]));
    t.rank = v.rank;
    t.points = v.points;
    const espn = [v.gamesPlayed, v.wins, v.ties, v.losses, v.pointsFor, v.pointsAgainst].join('/');
    const own = [t.stats.pj, t.stats.g, t.stats.e, t.stats.p, t.stats.gf, t.stats.gc].join('/');
    if (espn !== own) console.warn(`    ! ${t.name}: ESPN ${espn} ≠ partidos ${own} (PJ/G/E/P/GF/GC)`);
  }

  // Jugadores: un traspasado dentro de la liga aparece dos veces con los mismos totales; solo cuenta una
  const leaders = await must<RawLeaders>(`${base}/types/1/leaders?limit=2000`, `${code}/lideres.json`);
  const ids = new Map<string, string | undefined>();
  for (const l of leaders.categories.find((c) => c.name === 'goals')?.leaders ?? []) {
    const id = refId(l.athlete.$ref, 'athletes');
    if (id && !ids.has(id) && !/Matches: 0\b/.test(l.displayValue)) ids.set(id, l.team && nameOf.get(refId(l.team.$ref, 'teams')));
  }
  const players: AnalysisPlayer[] = [];
  await pool([...ids].map(([id, listed]) => async () => {
    const raw = await get<RawStats>(`${base}/types/1/athletes/${id}/statistics`, `${code}/jugador_${id}.json`);
    const known = roster.get(id);
    const athlete = known?.athlete ?? (await get<RawAthlete>(`${base}/athletes/${id}`, `${code}/ficha_${id}.json`));
    const team = known?.team ?? listed; // su club actual
    if (!raw || !athlete || !team) return;
    const stats = pickStats(raw, PLAYER_STATS);
    if (!stats.pj) return;
    players.push({ id, name: athlete.displayName, team, position: POSITION[athlete.position?.abbreviation ?? ''] ?? 'CEN', stats });
  }));
  players.sort((a, b) => Number(a.id) - Number(b.id));
  dropUncovered(teams, Object.values(TEAM_STATS));
  dropUncovered(players, Object.values(PLAYER_STATS));

  let extra = '';
  if (lg.id === 'eng-1') {
    const fantasy = await get<RawFantasy>('https://fantasy.premierleague.com/api/bootstrap-static/', `${code}/fantasy.json`).catch(() => null);
    if (fantasy) extra = ` · xG individual: ${addFantasy(fantasy, players, names)}/${players.length}`;
  }
  const sum = (rows: { stats: Stats }[], k: string) => rows.reduce((a, r) => a + (r.stats[k] ?? 0), 0);
  const gap = sum(teams, 'gf') - sum(players, 'gol') - sum(players, 'pp');
  if (Math.abs(gap) > 2) console.warn(`    ! ${lg.id}: ${gap} goles sin asignar a un jugador`);

  const data: AnalysisData = {
    leagueId: lg.id,
    level: teams.some((t) => t.stats.inter !== undefined) ? 'completo' : 'parcial',
    season: seasonLabel(lg, start),
    until: matches.reduce((a, m) => (m.date > a ? m.date : a), ''),
    updatedAt: new Date().toISOString(),
    teams: teams.sort((a, b) => a.rank - b.rank),
    players,
    matches,
  };
  console.log(`  ✓ ${lg.id}: ${data.level} · ${teams.length} equipos · ${players.length} jugadores · ${matches.length} partidos${extra}`);
  return data;
}

/* ---------------- Main ---------------- */

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const only = args.filter((a) => !a.startsWith('--'));
  let failed = 0;
  console.log('Análisis de datos (ESPN + football-data.co.uk)');
  for (const lg of LEAGUES.filter((l) => ESPN[l.id] && (!only.length || only.includes(l.id)))) {
    const file = `${OUT}/${lg.id}.json`;
    const prev = readJson<AnalysisData>(file);
    if (!force && prev && Date.now() - Date.parse(prev.updatedAt) < FRESH_MS) {
      console.log(`  – ${lg.id}: ya está al día`);
      continue;
    }
    try {
      writeJson(file, await buildLeague(lg, ESPN[lg.id]));
    } catch (e) {
      failed++;
      console.warn(`  ✗ ${lg.id}: ${(e as Error).message}${prev ? ' (se conserva el fichero anterior)' : ''}`);
    }
  }
  const index: AnalysisInfo[] = [];
  for (const lg of LEAGUES) {
    const d = readJson<AnalysisData>(`${OUT}/${lg.id}.json`);
    if (d) index.push({ leagueId: d.leagueId, level: d.level, season: d.season, until: d.until, updatedAt: d.updatedAt });
  }
  writeJson(`${OUT}/index.json`, index, true);
  // La caché solo sirve para reanudar una descarga cortada
  if (!failed && !only.length) rmSync(p('data', 'cache', 'analysis'), { recursive: true, force: true });
  console.log(`${index.length} ligas con análisis → public/data/analysis`);
}

main();
