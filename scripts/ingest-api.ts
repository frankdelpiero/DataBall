/**
 * Ingesta desde API-Football v3 (https://v3.football.api-sports.io).
 *
 * Variables (.env):
 *   API_FOOTBALL_KEY     clave (sin ella el script avisa y sale con código 0)
 *   API_FOOTBALL_BUDGET  peticiones máximas por ejecución (por defecto 90)
 *   API_FOOTBALL_LEAGUES lista opcional de ids internos separados por comas (p.ej. "usa-1,bra-1")
 *
 * Estrategia (por orden, hasta agotar presupuesto; pensada para 1 ejecución semanal ≤ 100 peticiones):
 *   (a) próximos 7 días de TODAS las ligas: /fixtures?date=YYYY-MM-DD (7 peticiones, caché 6 h)
 *   (b) terminados de la temporada, solo ligas sin CSV main: /fixtures?league&season&status (caché 24 h).
 *       Orden: ligas sin ningún dato gratuito → ligas con CSV "extra" (solo goles).
 *   (b2) temporada anterior de las ligas sin ningún dato gratuito (caché permanente: se pide una vez).
 *   (c) estadísticas de terminados sin stats (ligas sin CSV main): /fixtures?ids=… (lotes de 20, incluye
 *       statistics) con respaldo a /fixtures/statistics?fixture=… si el plan no las devuelve.
 *       Prioridad: equipos que juegan en los próximos días, luego los partidos más recientes.
 * Salida: data/cache/api-normalized/{leagueId}.json  { matches: Match[], fixtures: Fixture[] }
 */
import { existsSync, readdirSync } from 'node:fs';
import type { Fixture, Match } from '../src/types';
import { LEAGUES, apiSeason, seasonLabel, type CatalogLeague } from './leagues';
import { loadEnv, p, readJson, sleep, writeJson } from './lib/util';

/* ---------------- Tipos de respuesta ---------------- */

interface ApiEnvelope<T> {
  get: string;
  parameters: Record<string, string>;
  errors: string[] | Record<string, string>;
  results: number;
  paging?: { current: number; total: number };
  response: T[];
}

interface ApiTeamStats {
  team: { id: number; name: string };
  statistics: { type: string; value: number | string | null }[];
}

interface ApiFixture {
  fixture: {
    id: number;
    referee: string | null;
    timezone: string;
    date: string;
    timestamp: number;
    status: { long: string; short: string; elapsed: number | null };
  };
  league: { id: number; name: string; country: string; season: number; round: string | null };
  teams: {
    home: { id: number; name: string; winner: boolean | null };
    away: { id: number; name: string; winner: boolean | null };
  };
  goals: { home: number | null; away: number | null };
  /** Solo presente en /fixtures?id= o ?ids= */
  statistics?: ApiTeamStats[];
}

interface CacheEntry<T> {
  fetchedAt: string;
  data: ApiEnvelope<T>;
}

interface StatsCache {
  fetchedAt: string;
  /** null = la API no tenía estadísticas para el partido cuando se pidió. */
  stats: ApiTeamStats[] | null;
  /** Fecha del partido (para decidir reintentos). */
  date: string;
}

/* ---------------- Config ---------------- */

const BASE = 'https://v3.football.api-sports.io';
const CACHE_DIR = p('data', 'cache', 'api');
const STATS_DIR = p('data', 'cache', 'api', 'stats');
const OUT_DIR = p('data', 'cache', 'api-normalized');
const HOUR = 3600_000;
const TTL_UPCOMING = 6 * HOUR;
const TTL_FINISHED = 24 * HOUR;
const FINISHED = ['FT', 'AET', 'PEN'];
const UPCOMING = new Set(['NS', 'TBD', 'PST']);
const DAILY_SAFETY = 2;

/* ---------------- Cliente con presupuesto y caché ---------------- */

class ApiClient {
  used = 0;
  stopped = false;
  dailyRemaining: number | null = null;
  constructor(
    private key: string,
    private budget: number,
  ) {}

  get canRequest(): boolean {
    return (
      !this.stopped &&
      this.used < this.budget &&
      (this.dailyRemaining === null || this.dailyRemaining > DAILY_SAFETY)
    );
  }

  private cacheFile(path: string, params: Record<string, string | number>): string {
    const q = Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}-${v}`)
      .join('_');
    return p('data', 'cache', 'api', `${path.replace(/^\//, '').replace(/\//g, '_')}__${q}.json`.replace(/[^\w.\-]/g, '_'));
  }

  /** Lee caché (aunque esté caducada) sin gastar presupuesto. */
  cached<T>(path: string, params: Record<string, string | number>): CacheEntry<T> | null {
    return readJson<CacheEntry<T>>(this.cacheFile(path, params));
  }

  /** GET con caché. ttlMs = Infinity → nunca caduca. Devuelve null si no hay datos ni presupuesto. */
  async get<T>(
    path: string,
    params: Record<string, string | number>,
    ttlMs: number,
  ): Promise<{ data: ApiEnvelope<T>; fromCache: boolean } | null> {
    const file = this.cacheFile(path, params);
    const hit = readJson<CacheEntry<T>>(file);
    if (hit && Date.now() - Date.parse(hit.fetchedAt) < ttlMs) return { data: hit.data, fromCache: true };
    const fresh = await this.request<T>(path, params);
    if (fresh) {
      writeJson(file, { fetchedAt: new Date().toISOString(), data: fresh } satisfies CacheEntry<T>);
      return { data: fresh, fromCache: false };
    }
    return hit ? { data: hit.data, fromCache: true } : null; // caché caducada como respaldo
  }

  /** Petición sin caché (respeta presupuesto y límites). */
  async request<T>(path: string, params: Record<string, string | number>): Promise<ApiEnvelope<T> | null> {
    if (!this.canRequest) return null;
    const url = `${BASE}${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
    this.used++;
    let res: Response;
    try {
      res = await fetch(url, { headers: { 'x-apisports-key': this.key } });
    } catch (e) {
      console.warn(`  ✗ red: ${(e as Error).message}`);
      return null;
    }
    const daily = res.headers.get('x-ratelimit-requests-remaining');
    const minute = res.headers.get('x-ratelimit-remaining');
    if (daily !== null && daily !== '') this.dailyRemaining = Number(daily);
    if (res.status === 429) {
      console.warn('  ✗ 429 Too Many Requests: se detiene la ingesta.');
      this.stopped = true;
      return null;
    }
    if (res.status === 401 || res.status === 403) {
      console.warn(`  ✗ HTTP ${res.status}: clave rechazada por API-Football (¿API_FOOTBALL_KEY correcta?). Se detiene.`);
      this.stopped = true;
      return null;
    }
    if (!res.ok) {
      console.warn(`  ✗ HTTP ${res.status} ${path}`);
      return null;
    }
    const body = (await res.json()) as ApiEnvelope<T>;
    const errs = Array.isArray(body.errors) ? body.errors : Object.values(body.errors ?? {});
    if (errs.length) {
      const msg = errs.join(' | ');
      console.warn(`  ✗ API: ${msg} (${path} ${JSON.stringify(params)})`);
      if (/token|key|limit|requests|suspend|subscription/i.test(msg) && !/season/i.test(msg)) this.stopped = true;
      return null;
    }
    if (this.dailyRemaining !== null && this.dailyRemaining <= DAILY_SAFETY) {
      console.warn(`  ! Quedan ${this.dailyRemaining} peticiones diarias: se detiene.`);
      this.stopped = true;
    }
    if (minute !== null && minute !== '' && Number(minute) <= 0) {
      console.log('  … límite por minuto alcanzado, esperando 61 s');
      await sleep(61_000);
    } else await sleep(250);
    return body;
  }
}

/* ---------------- Utilidades ---------------- */

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function selectedLeagues(): CatalogLeague[] {
  const filter = (process.env.API_FOOTBALL_LEAGUES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return LEAGUES.filter((l) => l.apiFootballId !== null && (!filter.length || filter.includes(l.id)));
}

/** 0 = sin ningún dato gratuito, 1 = solo CSV "extra" (goles), 2 = CSV main (córners/tarjetas). */
function tier(lg: CatalogLeague): number {
  return lg.csvCode ? 2 : lg.csvExtraCode ? 1 : 0;
}
function byPriority(a: CatalogLeague, b: CatalogLeague): number {
  return tier(a) - tier(b);
}

/** Días (YYYY-MM-DD) de hoy a hoy+6. */
function upcomingDays(now: Date): string[] {
  return Array.from({ length: 7 }, (_, i) => isoDay(new Date(now.getTime() + i * 24 * HOUR)));
}

function finishedParams(lg: CatalogLeague, now: Date, seasonOffset = 0) {
  return { league: lg.apiFootballId!, season: apiSeason(lg, now) - seasonOffset, status: FINISHED.join('-') };
}

const statsFile = (id: number) => `${STATS_DIR}/${id}.json`;

function needsStats(f: ApiFixture, now: Date): boolean {
  const c = readJson<StatsCache>(statsFile(f.fixture.id));
  if (!c) return true;
  if (c.stats) return false; // terminado con estadísticas: nunca se vuelve a pedir
  // sin stats: reintentar solo si el partido es reciente (≤3 días) y la última consulta tiene >12 h
  const recent = now.getTime() - Date.parse(f.fixture.date) < 3 * 24 * HOUR;
  return recent && now.getTime() - Date.parse(c.fetchedAt) > 12 * HOUR;
}

function saveStats(f: ApiFixture, stats: ApiTeamStats[] | null): void {
  writeJson(statsFile(f.fixture.id), {
    fetchedAt: new Date().toISOString(),
    stats: stats && stats.length ? stats : null,
    date: f.fixture.date,
  } satisfies StatsCache);
}

/* ---------------- Normalización ---------------- */

function statValue(stats: ApiTeamStats[] | null, teamId: number, type: string): number | null {
  if (!stats) return null;
  const block = stats.find((s) => s.team.id === teamId);
  if (!block || !block.statistics.length) return null;
  const v = block.statistics.find((s) => s.type.toLowerCase() === type.toLowerCase())?.value;
  // La API devuelve null cuando el valor es 0 si el bloque de estadísticas existe.
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function toMatch(f: ApiFixture, lg: CatalogLeague): Match | null {
  if (f.goals.home === null || f.goals.away === null) return null;
  const stats = readJson<StatsCache>(statsFile(f.fixture.id))?.stats ?? null;
  const h = f.teams.home.id;
  const a = f.teams.away.id;
  return {
    id: `api-${f.fixture.id}`,
    date: f.fixture.date.slice(0, 10),
    season: seasonLabel(lg, f.league.season),
    home: f.teams.home.name,
    away: f.teams.away.name,
    homeGoals: f.goals.home,
    awayGoals: f.goals.away,
    homeCorners: statValue(stats, h, 'Corner Kicks'),
    awayCorners: statValue(stats, a, 'Corner Kicks'),
    homeYellow: statValue(stats, h, 'Yellow Cards'),
    awayYellow: statValue(stats, a, 'Yellow Cards'),
    homeRed: statValue(stats, h, 'Red Cards'),
    awayRed: statValue(stats, a, 'Red Cards'),
    homeFouls: statValue(stats, h, 'Fouls'),
    awayFouls: statValue(stats, a, 'Fouls'),
    homeShots: statValue(stats, h, 'Total Shots'),
    awayShots: statValue(stats, a, 'Total Shots'),
    homeShotsOnTarget: statValue(stats, h, 'Shots on Goal'),
    awayShotsOnTarget: statValue(stats, a, 'Shots on Goal'),
    referee: f.fixture.referee ? f.fixture.referee.split(',')[0].trim() : null,
  };
}

function toFixture(f: ApiFixture): Fixture {
  return {
    id: `api-${f.fixture.id}`,
    date: new Date(f.fixture.timestamp * 1000).toISOString().replace('.000Z', 'Z'),
    home: f.teams.home.name,
    away: f.teams.away.name,
    referee: f.fixture.referee ? f.fixture.referee.split(',')[0].trim() : null,
    round: f.league.round ?? null,
  };
}

function normalizeAll(client: ApiClient, now: Date): number {
  let written = 0;
  const upcomingAll = upcomingDays(now).flatMap(
    (day) => client.cached<ApiFixture>('/fixtures', { date: day })?.data.response ?? [],
  );
  for (const lg of LEAGUES.filter((l) => l.apiFootballId !== null)) {
    const finished = [0, 1].flatMap(
      (off) => client.cached<ApiFixture>('/fixtures', finishedParams(lg, now, off))?.data.response ?? [],
    );
    const upcoming = upcomingAll.filter(
      (f) => f.league.id === lg.apiFootballId && f.league.season === apiSeason(lg, now),
    );
    const matches = finished
      .filter((f) => FINISHED.includes(f.fixture.status.short))
      .map((f) => toMatch(f, lg))
      .filter((m): m is Match => m !== null)
      .sort((a, b) => a.date.localeCompare(b.date));
    const fixtures = upcoming
      .filter((f) => UPCOMING.has(f.fixture.status.short) && f.fixture.timestamp * 1000 > now.getTime())
      .map(toFixture)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!matches.length && !fixtures.length) continue;
    writeJson(`${OUT_DIR}/${lg.id}.json`, { generatedAt: now.toISOString(), matches, fixtures });
    written++;
  }
  return written;
}

/* ---------------- Main ---------------- */

async function main() {
  loadEnv();
  const now = new Date();
  const key = (process.env.API_FOOTBALL_KEY ?? '').trim();
  const budget = Math.max(0, Number(process.env.API_FOOTBALL_BUDGET ?? 90) || 90);
  const client = new ApiClient(key, key ? budget : 0);

  if (!key) {
    console.warn(
      '⚠ API_FOOTBALL_KEY no está definida (.env). Se omite la ingesta de API-Football.\n' +
        '  Consigue una clave gratuita en https://dashboard.api-football.com y añádela a .env.',
    );
    if (existsSync(CACHE_DIR)) console.log(`  Normalizada caché existente: ${normalizeAll(client, now)} ligas.`);
    return;
  }

  const leagues = selectedLeagues().sort(byPriority);
  console.log(`API-Football · presupuesto ${budget} peticiones · ${leagues.length} ligas`);

  // (a) próximos partidos: una petición por día para todas las ligas
  const wanted = new Set(leagues.map((l) => l.apiFootballId));
  const upcomingTeams = new Set<number>();
  for (const day of upcomingDays(now)) {
    const r = await client.get<ApiFixture>('/fixtures', { date: day }, TTL_UPCOMING);
    if (!r) continue;
    const mine = r.data.response.filter((f) => wanted.has(f.league.id));
    mine.forEach((f) => {
      upcomingTeams.add(f.teams.home.id);
      upcomingTeams.add(f.teams.away.id);
    });
    if (!r.fromCache) console.log(`  (a) ${day}: ${mine.length} partidos de ligas del catálogo`);
  }

  // (b) terminados de la temporada actual (solo ligas sin CSV main)
  const finishedByLeague = new Map<string, ApiFixture[]>();
  const apiLeagues = leagues.filter((l) => !l.csvCode);
  for (const lg of apiLeagues) {
    const r = await client.get<ApiFixture>('/fixtures', finishedParams(lg, now), TTL_FINISHED);
    if (!r) continue;
    finishedByLeague.set(lg.id, r.data.response.filter((f) => FINISHED.includes(f.fixture.status.short)));
    if (!r.fromCache) console.log(`  (b) ${lg.id}: ${r.data.results} terminados`);
  }

  // (b2) temporada anterior de las ligas sin ningún dato gratuito (una sola vez)
  for (const lg of apiLeagues.filter((l) => tier(l) === 0)) {
    const r = await client.get<ApiFixture>('/fixtures', finishedParams(lg, now, 1), Infinity);
    if (r && !r.fromCache) console.log(`  (b2) ${lg.id}: ${r.data.results} terminados temporada anterior`);
  }

  // (c) estadísticas (solo ligas sin CSV main, que ya trae córners/tarjetas)
  const pending: ApiFixture[] = [];
  const tierOf = new Map<number, number>();
  for (const lg of apiLeagues) {
    tierOf.set(lg.apiFootballId!, tier(lg));
    for (const f of finishedByLeague.get(lg.id) ?? []) if (needsStats(f, now)) pending.push(f);
  }
  const plays = (f: ApiFixture) => upcomingTeams.has(f.teams.home.id) || upcomingTeams.has(f.teams.away.id);
  pending.sort(
    (x, y) =>
      (tierOf.get(x.league.id) ?? 9) - (tierOf.get(y.league.id) ?? 9) ||
      Number(plays(y)) - Number(plays(x)) ||
      y.fixture.timestamp - x.fixture.timestamp,
  );
  console.log(`  (c) ${pending.length} partidos sin estadísticas`);

  let batchMode = true;
  let got = 0;
  let i = 0;
  while (i < pending.length && client.canRequest) {
    if (batchMode) {
      const chunk = pending.slice(i, i + 20);
      const r = await client.request<ApiFixture>('/fixtures', { ids: chunk.map((f) => f.fixture.id).join('-') });
      if (!r) break;
      if (r.response.some((f) => f.statistics === undefined)) {
        console.log('  (c) el plan no devuelve statistics en ?ids=, se pasa a /fixtures/statistics');
        batchMode = false;
        continue;
      }
      for (const f of chunk) {
        const item = r.response.find((x) => x.fixture.id === f.fixture.id);
        saveStats(f, item?.statistics ?? null);
        if (item?.statistics?.length) got++;
      }
      i += chunk.length;
    } else {
      const f = pending[i];
      const r = await client.request<ApiTeamStats>('/fixtures/statistics', { fixture: f.fixture.id });
      if (!r) break;
      saveStats(f, r.response);
      if (r.response.length) got++;
      i++;
    }
  }
  console.log(`  (c) estadísticas obtenidas: ${got}`);

  const n = normalizeAll(client, now);
  console.log(
    `\nPeticiones usadas: ${client.used}/${budget}` +
      (client.dailyRemaining !== null ? ` · restantes hoy: ${client.dailyRemaining}` : '') +
      `\nLigas normalizadas: ${n} → ${OUT_DIR}`,
  );
  if (existsSync(STATS_DIR)) console.log(`Partidos con stats en caché: ${readdirSync(STATS_DIR).length}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
